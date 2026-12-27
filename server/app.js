import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import { brotliCompressSync, constants as zlibConstants } from "node:zlib";
import * as webpush from "web-push";
import { Business, Customer, Order, PushSubscription, User } from "./models.js";
import { invalidateBusinessCache, readVersionedCache, writeVersionedCache } from "./cache.js";

const app = express();
const COOKIE_NAME = "coolflow_session";
const DEVELOPER_COOKIE_NAME = "coolflow_developer_session";
const TOKEN_LIFETIME = 7 * 24 * 60 * 60;
const isProduction = process.env.NODE_ENV === "production";
const pushReady = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

async function sendPushToSubscriptions(subscriptions, payload) {
  if (!pushReady() || !subscriptions.length) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "https://ac-service-dispatch-c16.vercel.app/",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY,
  );
  const message = JSON.stringify(payload);
  await Promise.all(subscriptions.map(async subscription => {
    try {
      await webpush.sendNotification({ endpoint: subscription.endpoint, keys: subscription.keys }, message, { TTL: 60 * 60, urgency: "high" });
    } catch (error) {
      const status = Number(error?.statusCode);
      if (status === 404 || status === 410) await PushSubscription.deleteOne({ _id: subscription._id });
      else console.error("Could not send Coolflow push notification:", error?.message || error);
    }
  }));
}

async function notifyWorkersOfOrder(order) {
  if (!pushReady()) return;
  const workers = await User.find({ businessId: order.businessId, role: "Worker", active: true }).select("_id").lean();
  const subscriptions = await PushSubscription.find({ businessId: order.businessId, userId: { $in: workers.map(worker => worker._id) } }).lean();
  await sendPushToSubscriptions(subscriptions, {
    title: "New AC service order",
    body: `${order.service} for ${order.customer} · ${order.date} at ${order.time}`,
    url: "/dashboard",
    tag: `coolflow-order-${order._id}`,
  });
}

async function notifyOwnerOrderAccepted(order) {
  if (!pushReady()) return;
  const business = await Business.findById(order.businessId).select("ownerId").lean();
  const owner = business?.ownerId
    ? await User.findOne({ _id: business.ownerId, businessId: order.businessId, role: "Owner", active: true }).select("_id").lean()
    : null;
  if (!owner) return;
  const subscriptions = await PushSubscription.find({ businessId: order.businessId, userId: owner._id }).lean();
  await sendPushToSubscriptions(subscriptions, {
    title: "Order accepted",
    body: `${order.service} for ${order.customer} was accepted by ${order.worker}.`,
    url: `/dashboard?order=${order._id}`,
    tag: `coolflow-accepted-${order._id}`,
  });
}

async function notifyOwnerExtraWork(order, request) {
  if (!pushReady()) return;
  const business = await Business.findById(order.businessId).select("ownerId").lean();
  if (!business?.ownerId) return;
  const subscriptions = await PushSubscription.find({ businessId: order.businessId, userId: business.ownerId }).lean();
  await sendPushToSubscriptions(subscriptions, {
    title: "Extra work needs approval",
    body: `${order.customer}: ${request.reason} · ${request.total.toLocaleString("en-IN")}`,
    url: `/dashboard?order=${order._id}`,
    tag: `coolflow-extra-work-${request._id}`,
  });
}

app.disable("x-powered-by");
// Two compressed photos (each at most 500 KB) are sent as base64 data URLs.
app.use(express.json({ limit: "2mb" }));

// Brotli-compress JSON API responses for clients that advertise support.
app.use("/api", (req, res, next) => {
  if (!String(req.headers["accept-encoding"] || "").includes("br")) return next();
  const send = res.end;
  res.end = function (chunk, encoding, callback) {
    const type = String(res.getHeader("content-type") || "");
    if (chunk && type.includes("application/json") && !res.getHeader("content-encoding") && res.statusCode !== 204) {
      const body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === "string" ? encoding : undefined);
      const compressed = brotliCompressSync(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } });
      res.setHeader("Content-Encoding", "br");
      res.vary("Accept-Encoding");
      res.setHeader("Content-Length", compressed.length);
      return send.call(this, compressed, callback);
    }
    return send.call(this, chunk, encoding, callback);
  };
  next();
});

// Invalidate versioned Redis entries after a successful write. Redis is optional;
// requests continue normally if it is not configured or temporarily unavailable.
app.use("/api", (req, res, next) => {
  res.on("finish", () => {
    if (req.method !== "GET" && res.statusCode < 400 && req.user?.businessId) {
      void invalidateBusinessCache(String(req.user.businessId));
    }
  });
  next();
});

const cacheRead = (seconds = 30) => async (req, res, next) => {
  const businessId = String(req.user.businessId);
  const key = `${req.method}:${req.originalUrl}:${req.user.role}:${req.user._id}`;
  const cached = await readVersionedCache(businessId, key);
  if (cached) return res.json(cached);
  const sendJson = res.json.bind(res);
  res.json = payload => {
    if (res.statusCode === 200) void writeVersionedCache(businessId, key, payload, seconds);
    return sendJson(payload);
  };
  next();
};

// Vercel's rewrite sends API requests to this single function and forwards their path here.
app.use((req, _res, next) => {
  const forwardedPath = req.query.__path;
  if (typeof forwardedPath === "string") req.url = `/api/${forwardedPath.replace(/^\/+/, "")}`;
  next();
});

let connectionPromise;
async function connectDatabase() {
  if (!process.env.MONGODB_URI) throw Object.assign(new Error("MongoDB is not configured. Set MONGODB_URI."), { status: 503 });
  if (mongoose.connection.readyState === 1) return;
  connectionPromise ||= mongoose.connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000,
    maxPoolSize: isProduction ? 10 : 5,
  }).catch(error => { connectionPromise = undefined; throw error; });
  await connectionPromise;
}

export async function deleteExpiredOrderPhotos() {
  await connectDatabase();
  const cutoff = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000);
  const result = await Order.updateMany(
    {
      status: "Completed",
      completedAt: { $lte: cutoff },
      $or: [
        { beforePhoto: { $exists: true, $ne: "" } },
        { afterPhoto: { $exists: true, $ne: "" } },
        { photo: { $exists: true, $ne: "" } },
      ],
    },
    { $unset: { beforePhoto: 1, afterPhoto: 1, photo: 1 } },
  );
  return result.modifiedCount || 0;
}

app.use("/api", async (req, res, next) => {
  try { await connectDatabase(); next(); }
  catch (error) { next(error); }
});

const cookieValue = (req, name) => {
  const header = req.headers.cookie || "";
  const part = header.split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : "";
};
const base64url = value => Buffer.from(value).toString("base64url");
function sessionSecret() {
  const secret = process.env.SESSION_SECRET || (!isProduction ? "local-development-only-change-before-deploy" : "");
  if (!secret || secret.length < 32) throw Object.assign(new Error("Set SESSION_SECRET to a random value of at least 32 characters."), { status: 503 });
  return secret;
}
function createToken(user) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64url(JSON.stringify({ sub: String(user._id), businessId: String(user.businessId), role: user.role, iat: now, exp: now + TOKEN_LIFETIME }));
  const signature = crypto.createHmac("sha256", sessionSecret()).update(`${header}.${payload}`).digest("base64url");
  return `${header}.${payload}.${signature}`;
}
function readToken(token) {
  try {
    const [header, payload, signature] = token.split(".");
    if (!header || !payload || !signature) return null;
    const body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const expected = crypto.createHmac("sha256", sessionSecret()).update(`${header}.${payload}`).digest();
    const supplied = Buffer.from(signature, "base64url");
    if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied) || body.exp < Date.now() / 1000) return null;
    return body;
  } catch { return null; }
}
function setSession(res, user, cookieName = COOKIE_NAME) {
  res.cookie(cookieName, createToken(user), {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: TOKEN_LIFETIME * 1000,
  });
}
function clearSession(res, cookieName = COOKIE_NAME) {
  res.clearCookie(cookieName, { httpOnly: true, secure: isProduction, sameSite: "lax", path: "/" });
}
async function authenticate(req, res, next) {
  try {
    const claims = readToken(cookieValue(req, COOKIE_NAME));
    if (!claims) return res.status(401).json({ error: "Please sign in to continue." });
    const user = await User.findOne({ _id: claims.sub, businessId: claims.businessId, active: true }).select("name email role title businessId");
    if (!user) return res.status(401).json({ error: "This account is inactive or no longer exists." });
    req.user = user;
    next();
  } catch (error) { next(error); }
}
const ownerOnly = (req, res, next) => req.user.role === "Owner" ? next() : res.status(403).json({ error: "Only the owner can do that." });
async function authenticateDeveloper(req, res, next) {
  const claims = readToken(cookieValue(req, DEVELOPER_COOKIE_NAME));
  if (!claims || claims.role !== "Developer" || claims.sub !== "developer") return res.status(401).json({ error: "Developer sign-in required." });
  req.developer = { email: process.env.DEVELOPER_EMAIL };
  next();
}
const publicUser = user => ({ id: String(user._id), name: user.name, email: user.email, role: user.role, title: user.title || "" });
const publicOrder = (order, user, includePhotos = false) => ({
  id: String(order._id), orderNumber: order.orderNumber == null ? "" : String(order.orderNumber).padStart(2, "0"), customerId: String(order.customerId), customer: order.customer, service: order.service,
  workItems: user?.role === "Worker" && order.companyOrder ? [] : order.workItems || [],
  address: order.address, date: order.date, time: order.time, amount: order.amount, status: order.status,
  worker: order.worker || "", workerId: order.workerId ? String(order.workerId) : "",
  customerPhone: user?.role === "Owner" || (user?.role === "Worker" && String(order.workerId) === String(user._id)) ? order.customerPhone || "" : "",
  createdBy: String(order.createdBy),
  ...(user?.role === "Owner" ? { companyOrder: Boolean(order.companyOrder), companyName: order.companyName || "", companyAmount: order.companyAmount || 0, commission: order.commission || 0 } : {}),
  extraWorkRequests: (order.extraWorkRequests || []).map(request => ({
    id: String(request._id), workerId: String(request.workerId), workerName: request.workerName,
    reason: request.reason, items: request.items.map(item => ({ description: item.description, quantity: item.quantity, unitPrice: item.unitPrice })),
    total: request.total, customerApprovalName: request.customerApprovalName, customerApprovedAt: request.customerApprovedAt,
    status: request.status, createdAt: request.createdAt, reviewedAt: request.reviewedAt,
    reviewedBy: request.reviewedBy ? String(request.reviewedBy) : "", reviewNote: request.reviewNote || "",
  })),
  ...(includePhotos ? { beforePhoto: order.beforePhoto || "", afterPhoto: order.afterPhoto || order.photo || "", photo: order.photo || "" } : {}),
  createdAt: order.createdAt || null, acceptedAt: order.acceptedAt || null,
  completedAt: order.completedAt || null, completedOn: order.completedOn || "",
});
async function ensureOrderNumbers(businessId) {
  const missing = await Order.find({ businessId, orderNumber: { $exists: false } }).sort({ createdAt: 1, _id: 1 }).select("_id").lean();
  if (!missing.length) return;
  const latest = await Order.findOne({ businessId, orderNumber: { $gt: 0 } }).sort({ orderNumber: -1 }).select("orderNumber").lean();
  const firstNumber = (latest?.orderNumber || 0) + 1;
  await Order.bulkWrite(missing.map((order, index) => ({
    updateOne: {
      filter: { _id: order._id, businessId, orderNumber: { $exists: false } },
      update: { $set: { orderNumber: firstNumber + index } },
    },
  })));
  await Business.updateOne({ _id: businessId }, { $max: { nextOrderNumber: firstNumber + missing.length } });
}
async function allocateOrderNumber(businessId) {
  const initialized = await Business.findOneAndUpdate(
    { _id: businessId, $or: [{ nextOrderNumber: { $exists: false } }, { nextOrderNumber: null }] },
    { $set: { nextOrderNumber: 2 } },
    { new: false, upsert: false },
  ).select("nextOrderNumber");
  if (initialized) return 1;
  const allocated = await Business.findOneAndUpdate(
    { _id: businessId, nextOrderNumber: { $gte: 1 } },
    { $inc: { nextOrderNumber: 1 } },
    { new: false, upsert: false },
  ).select("nextOrderNumber");
  if (!allocated) throw Object.assign(new Error("The order number sequence could not be allocated."), { status: 503 });
  return allocated.nextOrderNumber;
}
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
const validPhone = value => {
  const phone = String(value || "").trim();
  const digits = phone.match(/\d/g) || [];
  return /^\+?[-().\s\d]{7,30}$/.test(phone) && digits.length >= 7 && digits.length <= 15;
};
const orderServiceLabels = {
  "ac-service": "AC service",
  "ac-repair": "AC repair",
  "gas-charging": "Gas charging",
  "new-fitting": "New fitting",
  relocation: "Remove AC + install at another place",
  "remove-ac": "Remove AC",
  "copper-piping": "Copper piping",
};
const validWorkItems = value => Array.isArray(value) && value.length > 0 && value.length <= 30
  && value.every(item => Object.hasOwn(orderServiceLabels, item?.service)
    && Number.isInteger(Number(item?.quantity)) && Number(item.quantity) >= 1 && Number(item.quantity) <= 100
    && Number.isFinite(Number(item?.unitPrice)) && Number(item.unitPrice) >= 0 && Number(item.unitPrice) <= 10000000);
const normalizeWorkItems = value => {
  const items = [];
  for (const item of value) {
    const service = item.service === "relocation" ? "Remove AC + new fitting at another place" : orderServiceLabels[item.service];
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    items.push({ service, quantity, unitPrice, lineTotal: quantity * unitPrice });
  }
  const service = items.map(item => `${item.quantity} × ${item.service}`).join("; ");
  const amount = items.reduce((sum, item) => sum + item.lineTotal, 0);
  return { items, service, amount };
};
const normalizePhone = value => String(value || "").replace(/\D/g, "");
const normalizeAddress = value => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
const passwordHash = async password => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key.toString("hex"))));
  return `${salt}:${hash}`;
};
const verifyPassword = async (password, saved) => {
  const [salt, hash] = String(saved || "").split(":");
  if (!salt || !hash) return false;
  const actual = await new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key)));
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

app.get("/api/health", asyncRoute(async (_req, res) => res.json({ status: "ok", database: "connected" })));

const developerAttempts = new Map();
app.post("/api/developer/login", asyncRoute(async (req, res) => {
  const now = Date.now();
  const address = req.ip || "unknown";
  const attempts = developerAttempts.get(address);
  if (attempts && attempts.until > now && attempts.count >= 8) return res.status(429).json({ error: "Too many sign-in attempts. Try again in 15 minutes." });

  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const expectedEmail = String(process.env.DEVELOPER_EMAIL || "").trim().toLowerCase();
  const expectedHash = process.env.DEVELOPER_PASSWORD_HASH || "";
  const valid = expectedEmail && expectedHash && email === expectedEmail && await verifyPassword(password, expectedHash);
  if (!valid) {
    const previous = attempts?.until > now ? attempts : { count: 0, until: now + 15 * 60 * 1000 };
    developerAttempts.set(address, { count: previous.count + 1, until: previous.until });
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  developerAttempts.delete(address);
  setSession(res, { _id: "developer", businessId: "developer", role: "Developer" }, DEVELOPER_COOKIE_NAME);
  res.json({ developer: { email: expectedEmail } });
}));
app.post("/api/developer/logout", (_req, res) => { clearSession(res, DEVELOPER_COOKIE_NAME); res.json({ ok: true }); });
app.get("/api/developer/me", authenticateDeveloper, (req, res) => res.json({ developer: req.developer }));

app.get("/api/developer/owners", authenticateDeveloper, asyncRoute(async (_req, res) => {
  const businesses = await Business.find().select("name ownerId createdAt").sort({ createdAt: -1 }).lean();
  if (!businesses.length) return res.json({ owners: [] });
  const businessIds = businesses.map(business => business._id);
  const [users, customerCounts, orderStats] = await Promise.all([
    User.find({ businessId: { $in: businessIds } }).select("businessId name email role active").lean(),
    Customer.aggregate([{ $match: { businessId: { $in: businessIds } } }, { $group: { _id: "$businessId", count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { businessId: { $in: businessIds } } },
      { $group: {
        _id: "$businessId",
        orders: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, 1, 0] } },
        earnings: { $sum: { $cond: [{ $eq: ["$status", "Completed"] }, "$amount", 0] } },
      } },
    ]),
  ]);
  const ownersByBusiness = new Map(users.filter(user => user.role === "Owner").map(user => [String(user.businessId), user]));
  const workersByBusiness = new Map();
  for (const user of users) if (user.role === "Worker") workersByBusiness.set(String(user.businessId), (workersByBusiness.get(String(user.businessId)) || 0) + 1);
  const customersByBusiness = new Map(customerCounts.map(item => [String(item._id), item.count]));
  const ordersByBusiness = new Map(orderStats.map(item => [String(item._id), item]));
  res.json({ owners: businesses.map(business => {
    const id = String(business._id);
    const owner = ownersByBusiness.get(id);
    const stats = ordersByBusiness.get(id);
    return {
      businessId: id, businessName: business.name, ownerName: owner?.name || "Owner account missing",
      email: owner?.email || "", active: owner?.active ?? false,
      workers: workersByBusiness.get(id) || 0, customers: customersByBusiness.get(id) || 0,
      orders: stats?.orders || 0, completed: stats?.completed || 0, earnings: stats?.earnings || 0,
      createdAt: business.createdAt,
    };
  }) });
}));

app.post("/api/developer/owners", authenticateDeveloper, asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const businessName = String(req.body.businessName || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2 || businessName.length < 2 || !validEmail(email) || password.length < 8) {
    return res.status(400).json({ error: "Enter the owner's name, business name, valid email, and a temporary password of at least 8 characters." });
  }
  const business = await Business.create({ name: businessName, ownerId: new mongoose.Types.ObjectId() });
  try {
    const owner = await User.create({ businessId: business._id, role: "Owner", name, email, title: "Business owner", passwordHash: await passwordHash(password) });
    business.ownerId = owner._id;
    await business.save();
    res.status(201).json({ owner: { businessId: String(business._id), businessName, name, email } });
  } catch (error) {
    await Business.deleteOne({ _id: business._id });
    if (error?.code === 11000) return res.status(409).json({ error: "An account already uses this email." });
    throw error;
  }
}));

app.post("/api/auth/register-owner", (_req, res) => {
  res.status(403).json({ error: "New owner accounts are created in the developer panel." });
});

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  const role = String(req.body.role || "");
  if (!validEmail(email) || !password) return res.status(400).json({ error: "Enter your email and password." });
  const user = await User.findOne({ email, active: true }).select("+passwordHash");
  if (!user || (role && user.role !== role) || !(await verifyPassword(password, user.passwordHash))) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  setSession(res, user);
  res.json({ user: publicUser(user) });
}));
app.post("/api/auth/logout", (_req, res) => { clearSession(res); res.json({ ok: true }); });
app.get("/api/auth/me", authenticate, (req, res) => res.json({ user: publicUser(req.user) }));

app.get("/api/business/profile", authenticate, ownerOnly, cacheRead(60), asyncRoute(async (req, res) => {
  const business = await Business.findById(req.user.businessId).select("name phone address gstin invoiceTheme invoiceLogo bankDetails paymentQr termsAndConditions digitalSignature whatsappMessage reminderMessage").lean();
  if (!business) return res.status(404).json({ error: "Business profile not found." });
  res.json({ profile: { name: business.name, phone: business.phone || "", address: business.address || "", gstin: business.gstin || "", invoiceTheme: business.invoiceTheme || "ocean", invoiceLogo: business.invoiceLogo || "", bankDetails: business.bankDetails || "GPay Number - 93139 60763", paymentQr: business.paymentQr || "", termsAndConditions: business.termsAndConditions || "1. Advance - 50% Payment & Remaining Payment After Work Completion\n2. Including nitrogen charging in piping", digitalSignature: business.digitalSignature || "", whatsappMessage: business.whatsappMessage ?? "Hello {customer}, please find the service {documentType} for Order #{orderId}. Total: {amount}. Thank you.", reminderMessage: business.reminderMessage ?? "Hello {customer}, this is {company}. Your AC service is due. Reply to this message to book a convenient time." } });
}));
app.put("/api/business/profile", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim();
  const address = String(req.body.address || "").trim();
  const gstin = String(req.body.gstin || "").trim();
  const invoiceTheme = String(req.body.invoiceTheme || "ocean");
  const invoiceLogo = String(req.body.invoiceLogo || "");
  const bankDetails = String(req.body.bankDetails || "").trim();
  const paymentQr = String(req.body.paymentQr || "");
  const termsAndConditions = String(req.body.termsAndConditions || "").trim();
  const digitalSignature = String(req.body.digitalSignature || "");
  const whatsappMessage = String(req.body.whatsappMessage || "").trim();
  const reminderMessage = String(req.body.reminderMessage || "").trim();
  if (name.length < 2 || !validPhone(phone) || address.length < 4) {
    return res.status(400).json({ error: "Enter a business name, valid phone number, and business address for the bill." });
  }
  if (!["ocean", "emerald", "sunset", "royal", "slate"].includes(invoiceTheme)) return res.status(400).json({ error: "Choose one of the available PDF themes." });
  if (invoiceLogo && (!/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+=*$/i.test(invoiceLogo) || invoiceLogo.length > 600000)) return res.status(400).json({ error: "Choose a PNG, JPG, or WebP logo under 450 KB." });
  if (paymentQr && (!/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+=*$/i.test(paymentQr) || paymentQr.length > 600000)) return res.status(400).json({ error: "Choose a PNG, JPG, or WebP payment QR image under 450 KB." });
  if (digitalSignature && (!/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/]+=*$/i.test(digitalSignature) || digitalSignature.length > 600000)) return res.status(400).json({ error: "Choose a PNG, JPG, or WebP signature image under 450 KB." });
  if (gstin.length > 30 || bankDetails.length > 1200 || termsAndConditions.length > 3000) return res.status(400).json({ error: "GSTIN, payment details, or document terms exceed their character limit." });
  if (whatsappMessage.length > 1000) return res.status(400).json({ error: "The WhatsApp message must be 1,000 characters or fewer." });
  if (reminderMessage.length > 1000) return res.status(400).json({ error: "The reminder message must be 1,000 characters or fewer." });
  const business = await Business.findOneAndUpdate(
    { _id: req.user.businessId },
    { $set: { name, phone, address, gstin, invoiceTheme, invoiceLogo, bankDetails, paymentQr, termsAndConditions, digitalSignature, whatsappMessage, reminderMessage } },
    { new: true, runValidators: true },
  );
  if (!business) return res.status(404).json({ error: "Business profile not found." });
  res.json({ profile: { name: business.name, phone: business.phone || "", address: business.address || "", gstin: business.gstin || "", invoiceTheme: business.invoiceTheme || "ocean", invoiceLogo: business.invoiceLogo || "", bankDetails: business.bankDetails || "GPay Number - 93139 60763", paymentQr: business.paymentQr || "", termsAndConditions: business.termsAndConditions || "1. Advance - 50% Payment & Remaining Payment After Work Completion\n2. Including nitrogen charging in piping", digitalSignature: business.digitalSignature || "", whatsappMessage: business.whatsappMessage || "", reminderMessage: business.reminderMessage || "" } });
}));

app.post("/api/business/document-number", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const type = String(req.body.type || "");
  if (type !== "invoice" && type !== "quotation") return res.status(400).json({ error: "Choose an invoice or quotation number." });
  const field = type === "invoice" ? "nextInvoiceNumber" : "nextQuotationNumber";
  const filter = { _id: req.user.businessId };
  const initialized = await Business.findOneAndUpdate(
    { ...filter, $or: [{ [field]: { $exists: false } }, { [field]: null }] },
    { $set: { [field]: 2 } },
    { new: false, upsert: false },
  ).select(field);
  let number;
  if (initialized) {
    number = 1;
  } else {
    const allocated = await Business.findOneAndUpdate(
      { ...filter, [field]: { $gte: 1 } },
      { $inc: { [field]: 1 } },
      { new: false, upsert: false },
    ).select(field);
    if (!allocated) return res.status(404).json({ error: "Business profile or document sequence was not found." });
    number = allocated[field];
  }
  res.json({ number: String(number).padStart(2, "0") });
}));

app.get("/api/push/config", authenticate, asyncRoute(async (req, res) => {
  if (!['Worker', 'Owner'].includes(req.user.role)) return res.status(403).json({ error: "This account cannot enable order notifications." });
  res.json({ enabled: pushReady(), publicKey: pushReady() ? process.env.VAPID_PUBLIC_KEY : "" });
}));
app.get("/api/push/status", authenticate, asyncRoute(async (req, res) => {
  const endpoint = String(req.query.endpoint || "");
  if (!endpoint || endpoint.length > 2048) return res.json({ subscribed: false });
  const subscription = await PushSubscription.exists({
    businessId: req.user.businessId,
    userId: req.user._id,
    endpoint,
  });
  res.json({ subscribed: Boolean(subscription) });
}));
app.post("/api/push/subscribe", authenticate, asyncRoute(async (req, res) => {
  if (!['Worker', 'Owner'].includes(req.user.role)) return res.status(403).json({ error: "This account cannot enable order notifications." });
  if (!pushReady()) return res.status(503).json({ error: "Phone notifications are not configured yet." });
  const subscription = req.body.subscription || {};
  const endpoint = String(subscription.endpoint || "");
  const p256dh = String(subscription.keys?.p256dh || "");
  const auth = String(subscription.keys?.auth || "");
  let validEndpoint = false;
  try { validEndpoint = new URL(endpoint).protocol === "https:"; } catch { /* invalid endpoint */ }
  if (!validEndpoint || endpoint.length > 2048 || !p256dh || !auth) return res.status(400).json({ error: "The phone did not provide a valid notification subscription." });
  await PushSubscription.findOneAndUpdate(
    { endpoint },
    { $set: { businessId: req.user.businessId, userId: req.user._id, endpoint, keys: { p256dh, auth } } },
    { upsert: true, new: true, runValidators: true },
  );
  res.json({ ok: true });
}));
app.delete("/api/push/subscribe", authenticate, asyncRoute(async (req, res) => {
  if (!['Worker', 'Owner'].includes(req.user.role)) return res.status(403).json({ error: "This account cannot manage order notifications." });
  const endpoint = String(req.body.endpoint || "");
  await PushSubscription.deleteOne({ endpoint, userId: req.user._id });
  res.json({ ok: true });
}));

app.get("/api/workers", authenticate, ownerOnly, cacheRead(30), asyncRoute(async (req, res) => {
  const workers = await User.find({ businessId: req.user.businessId, role: "Worker", active: true }).select("name email role title phone").sort({ name: 1 });
  res.json({ workers: workers.map(user => ({ id: String(user._id), name: user.name, email: user.email, role: user.title || "AC technician", phone: user.phone || "" })) });
}));
app.post("/api/workers", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const title = String(req.body.title || "AC technician").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");
  if (name.length < 2 || !validEmail(email) || !validPhone(phone) || password.length < 8) return res.status(400).json({ error: "Enter the worker's name, valid email, phone number, and a temporary password of at least 8 characters." });
  try {
    const worker = await User.create({ businessId: req.user.businessId, role: "Worker", name, title, email, phone, passwordHash: await passwordHash(password) });
    res.status(201).json({ worker: { id: String(worker._id), name: worker.name, email: worker.email, role: worker.title, phone: worker.phone } });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: "An account already uses this email." });
    throw error;
  }
}));
app.put("/api/workers/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Worker not found." });
  const name = String(req.body.name || "").trim();
  const title = String(req.body.title || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");
  if (name.length < 2 || title.length < 2 || !validEmail(email) || !validPhone(phone) || (password && password.length < 8)) {
    return res.status(400).json({ error: "Enter a valid name, job title, email, phone number, and an optional password of at least 8 characters." });
  }
  try {
    const update = { name, title, email, phone };
    if (password) update.passwordHash = await passwordHash(password);
    const worker = await User.findOneAndUpdate(
      { _id: req.params.id, businessId: req.user.businessId, role: "Worker", active: true },
      { $set: update }, { new: true, runValidators: true },
    );
    if (!worker) return res.status(404).json({ error: "Worker not found." });
    await Order.updateMany({ businessId: req.user.businessId, workerId: worker._id, status: "In progress" }, { $set: { worker: worker.name } });
    res.json({ worker: { id: String(worker._id), name: worker.name, email: worker.email, role: worker.title, phone: worker.phone || "" } });
  } catch (error) {
    if (error?.code === 11000) return res.status(409).json({ error: "An account already uses this email." });
    throw error;
  }
}));
app.delete("/api/workers/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Worker not found." });
  const worker = await User.findOneAndDelete({ _id: req.params.id, businessId: req.user.businessId, role: "Worker" });
  if (!worker) return res.status(404).json({ error: "Worker not found." });
  await PushSubscription.deleteMany({ userId: worker._id });
  await Order.updateMany({ businessId: req.user.businessId, workerId: worker._id, status: "In progress" }, { $set: { status: "Open", workerId: null, worker: "", acceptedAt: null } });
  res.json({ ok: true });
}));

app.get("/api/customers", authenticate, ownerOnly, cacheRead(30), asyncRoute(async (req, res) => {
  const customers = await Customer.find({ businessId: req.user.businessId }).sort({ name: 1 }).lean();
  const lastServices = await Order.aggregate([
    { $match: { businessId: req.user.businessId, status: "Completed" } },
    { $sort: { completedAt: -1 } },
    { $group: { _id: "$customerId", completedAt: { $first: "$completedAt" } } },
  ]);
  const dates = new Map(lastServices.map(item => [String(item._id), item.completedAt]));
  res.json({ customers: customers.map(customer => ({
    id: String(customer._id), name: customer.name, email: customer.email, phone: customer.phone || "", address: customer.address,
    lastService: dates.get(String(customer._id)) ? new Date(dates.get(String(customer._id))).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "Not yet serviced",
  })) });
}));
app.post("/api/customers", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const address = String(req.body.address || "").trim();
  if (name.length < 2 || address.length < 4 || (email && !validEmail(email)) || !validPhone(phone)) return res.status(400).json({ error: "Enter a customer name, address, a valid phone number, and a valid email if available." });
  const customer = await Customer.create({ businessId: req.user.businessId, name, email, phone, address });
  res.status(201).json({ customer: { id: String(customer._id), name: customer.name, email: customer.email, phone: customer.phone || "", address: customer.address, lastService: "Not yet serviced" } });
}));
app.put("/api/customers/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Customer not found." });
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const address = String(req.body.address || "").trim();
  if (name.length < 2 || address.length < 4 || (email && !validEmail(email)) || !validPhone(phone)) return res.status(400).json({ error: "Enter a customer name, address, a valid phone number, and a valid email if available." });
  const customer = await Customer.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId },
    { $set: { name, email, phone, address } }, { new: true, runValidators: true },
  );
  if (!customer) return res.status(404).json({ error: "Customer not found." });
  await Order.updateMany(
    { businessId: req.user.businessId, customerId: customer._id, status: "Open" },
    { $set: { customerPhone: customer.phone || "" } },
  );
  res.json({ customer: { id: String(customer._id), name: customer.name, email: customer.email, phone: customer.phone || "", address: customer.address } });
}));
app.delete("/api/customers/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Customer not found." });
  const customer = await Customer.findOneAndDelete({ _id: req.params.id, businessId: req.user.businessId });
  if (!customer) return res.status(404).json({ error: "Customer not found." });
  res.json({ ok: true });
}));

app.get("/api/orders", authenticate, cacheRead(20), asyncRoute(async (req, res) => {
  const filter = { businessId: req.user.businessId };
  if (req.user.role === "Worker") filter.$or = [{ status: "Open" }, { workerId: req.user._id }];
  const requestedLimit = Number(req.query.limit);
  if (Number.isInteger(requestedLimit) && requestedLimit > 0) {
    const limit = Math.min(requestedLimit, 100);
    if (typeof req.query.cursor === "string") {
      try {
        const [createdAt, id] = Buffer.from(req.query.cursor, "base64url").toString().split("|");
        if (!createdAt || !mongoose.isValidObjectId(id) || Number.isNaN(Date.parse(createdAt))) return res.status(400).json({ error: "Invalid order page cursor." });
        const before = { $or: [{ createdAt: { $lt: new Date(createdAt) } }, { createdAt: new Date(createdAt), _id: { $lt: id } }] };
        filter.$and = [...(filter.$and || []), before];
      } catch { return res.status(400).json({ error: "Invalid order page cursor." }); }
    }
    const page = await Order.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
    const hasMore = page.length > limit;
    const orders = page.slice(0, limit);
    const last = orders.at(-1);
    const nextCursor = hasMore && last ? Buffer.from(`${new Date(last.createdAt).toISOString()}|${last._id}`).toString("base64url") : null;
    return res.json({ orders: orders.map(order => publicOrder(order, req.user)), pagination: { limit, hasMore, nextCursor } });
  }
  const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();
  res.json({ orders: orders.map(order => publicOrder(order, req.user)) });
}));
app.get("/api/orders/:id", authenticate, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  const filter = { _id: req.params.id, businessId: req.user.businessId };
  if (req.user.role === "Worker") filter.$or = [{ status: "Open" }, { workerId: req.user._id }];
  const order = await Order.findOne(filter).lean();
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.json({ order: publicOrder(order, req.user, true) });
}));
app.post("/api/orders", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const customerName = String(req.body.customerName || "").trim();
  const customerPhone = String(req.body.customerPhone || "").trim();
  const address = String(req.body.address || "").trim();
  const requestedWorkItems = req.body.workItems;
  const hasWorkItems = validWorkItems(requestedWorkItems);
  const normalizedWork = hasWorkItems ? normalizeWorkItems(requestedWorkItems) : null;
  const service = normalizedWork?.service || String(req.body.service || "").trim();
  const date = String(req.body.date || "");
  const time = String(req.body.time || "");
  const companyOrder = req.body.companyOrder === true;
  const companyName = String(req.body.companyName || "").trim();
  const companyAmount = Number(req.body.companyAmount);
  const commission = Number(req.body.commission ?? 0);
  const amount = companyOrder ? companyAmount + commission : normalizedWork?.amount ?? Number(req.body.amount);
  if ((requestedWorkItems && !hasWorkItems) || service.length < 2 || service.length > 3000 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(amount) || amount < 0 || amount > 10000000 || (companyOrder && (!Number.isFinite(companyAmount) || companyAmount < 0 || !Number.isFinite(commission) || commission < 0 || companyName.length > 120))) {
    return res.status(400).json({ error: "Check the AC unit services, date, time, and order amount." });
  }
  let customer = req.body.customerId
    ? await Customer.findOne({ _id: req.body.customerId, businessId: req.user.businessId })
    : null;
  if (!customer && customerName.length >= 2 && validPhone(customerPhone) && address.length >= 4) {
    const candidates = await Customer.find({ businessId: req.user.businessId, phone: { $ne: "" } });
    customer = candidates.find(item => normalizePhone(item.phone) === normalizePhone(customerPhone)
      && normalizeAddress(item.address) === normalizeAddress(address)) || null;
    if (customer) {
      customer.name = customerName;
      customer.phone = customerPhone;
      await customer.save();
    } else {
      customer = await Customer.create({ businessId: req.user.businessId, name: customerName, phone: customerPhone, address });
    }
  }
  if (!customer) return res.status(400).json({ error: "Enter valid customer name, phone, and address." });
  await ensureOrderNumbers(req.user.businessId);
  const orderNumber = await allocateOrderNumber(req.user.businessId);
  const order = await Order.create({ businessId: req.user.businessId, orderNumber, customerId: customer._id, customer: customer.name, customerPhone: customer.phone || "", service, workItems: normalizedWork?.items || [], companyOrder, companyName: companyOrder ? companyName : "", companyAmount: companyOrder ? companyAmount : 0, commission: companyOrder ? commission : 0, address: customer.address, date, time, amount, createdBy: req.user._id });
  await notifyWorkersOfOrder(order).catch(error => console.error("New order saved, but worker alerts could not be sent:", error?.message || error));
  res.status(201).json({ order: publicOrder(order, req.user), customer: { id: String(customer._id), name: customer.name, email: customer.email || "", phone: customer.phone || "", address: customer.address, lastService: "Not yet serviced" } });
}));
app.put("/api/orders/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  const customer = await Customer.findOne({ _id: req.body.customerId, businessId: req.user.businessId });
  const service = String(req.body.service || "").trim();
  const date = String(req.body.date || "");
  const time = String(req.body.time || "");
  const companyOrder = req.body.companyOrder === true;
  const companyName = String(req.body.companyName || "").trim();
  const companyAmount = Number(req.body.companyAmount);
  const commission = Number(req.body.commission ?? 0);
  const amount = companyOrder ? companyAmount + commission : Number(req.body.amount);
  if (!customer) return res.status(400).json({ error: "Choose a customer from your directory." });
  if (service.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(amount) || amount < 0 || amount > 10000000 || (companyOrder && (!Number.isFinite(companyAmount) || companyAmount < 0 || !Number.isFinite(commission) || commission < 0 || companyName.length > 120))) {
    return res.status(400).json({ error: "Check the service, date, time, and order amount." });
  }
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId },
    { $set: { customerId: customer._id, customer: customer.name, customerPhone: customer.phone || "", address: customer.address, service, workItems: [], companyOrder, companyName: companyOrder ? companyName : "", companyAmount: companyOrder ? companyAmount : 0, commission: companyOrder ? commission : 0, date, time, amount } },
    { new: true, runValidators: true },
  );
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status === "Open") await notifyWorkersOfOrder(order).catch(error => console.error("Order updated, but worker alerts could not be sent:", error?.message || error));
  res.json({ order: publicOrder(order, req.user) });
}));
app.post("/api/orders/:id/assign", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  if (!mongoose.isValidObjectId(req.body.workerId)) return res.status(400).json({ error: "Choose a worker to assign." });
  const worker = await User.findOne({ _id: req.body.workerId, businessId: req.user.businessId, role: "Worker", active: true }).select("name").lean();
  if (!worker) return res.status(400).json({ error: "Choose an active worker from your team." });
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, status: "Open", workerId: null },
    { $set: { status: "In progress", workerId: worker._id, worker: worker.name, acceptedAt: new Date() } },
    { new: true, runValidators: true },
  );
  if (!order) return res.status(409).json({ error: "This order has already been assigned or is no longer open." });
  res.json({ order: publicOrder(order, req.user) });
}));
app.delete("/api/orders/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  const order = await Order.findOneAndDelete({ _id: req.params.id, businessId: req.user.businessId });
  if (!order) return res.status(404).json({ error: "Order not found." });
  res.json({ ok: true });
}));
app.post("/api/orders/:id/accept", authenticate, asyncRoute(async (req, res) => {
  if (req.user.role !== "Worker") return res.status(403).json({ error: "Only workers can accept orders." });
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, status: "Open", workerId: null },
    { $set: { status: "In progress", workerId: req.user._id, worker: req.user.name, acceptedAt: new Date() } },
    { new: true },
  );
  if (!order) return res.status(409).json({ error: "This order has already been accepted or is no longer available." });
  const customer = await Customer.findOne({ _id: order.customerId, businessId: req.user.businessId }).select("phone").lean();
  if (customer?.phone) {
    order.customerPhone = customer.phone;
    await order.save();
  }
  await notifyOwnerOrderAccepted(order).catch(error => console.error("Order accepted, but owner alert could not be sent:", error?.message || error));
  res.json({ order: publicOrder(order, req.user) });
}));
app.post("/api/orders/:id/extra-work", authenticate, asyncRoute(async (req, res) => {
  if (req.user.role !== "Worker") return res.status(403).json({ error: "Only the assigned worker can propose extra work." });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  const reason = String(req.body.reason || "").trim();
  const customerApprovalName = String(req.body.customerApprovalName || "").trim();
  const items = Array.isArray(req.body.items) ? req.body.items : [];
  const customerConfirmed = req.body.customerConfirmed === true;
  const validItems = items.length > 0 && items.length <= 10 && items.every(item => {
    const description = String(item?.description || "").trim();
    const quantity = Number(item?.quantity);
    const unitPrice = Number(item?.unitPrice);
    return description.length >= 2 && description.length <= 120 && Number.isInteger(quantity) && quantity >= 1 && quantity <= 100 && Number.isFinite(unitPrice) && unitPrice >= 0 && unitPrice <= 10000000;
  });
  const normalizedItems = validItems ? items.map(item => ({ description: String(item.description).trim(), quantity: Number(item.quantity), unitPrice: Number(item.unitPrice) })) : [];
  const total = normalizedItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  if (reason.length < 3 || reason.length > 500 || !customerConfirmed || customerApprovalName.length < 2 || customerApprovalName.length > 120 || !validItems || !Number.isFinite(total) || total <= 0 || total > 10000000) {
    return res.status(400).json({ error: "Enter the extra work and price, then confirm the customer agreed to the total." });
  }
  const extraWork = {
    workerId: req.user._id, workerName: req.user.name, reason, items: normalizedItems, total,
    customerApprovalName, customerApprovedAt: new Date(), status: "pending", createdAt: new Date(),
  };
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, workerId: req.user._id, status: "In progress" },
    { $push: { extraWorkRequests: extraWork } },
    { new: true, runValidators: true },
  );
  if (!order) return res.status(409).json({ error: "Only an active job assigned to you can have extra work proposed." });
  const request = order.extraWorkRequests[order.extraWorkRequests.length - 1];
  void notifyOwnerExtraWork(order, request).catch(error => console.error("Extra work saved, but owner alert could not be sent:", error?.message || error));
  res.status(201).json({ order: publicOrder(order, req.user) });
}));
app.post("/api/orders/:id/extra-work/:requestId/review", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.requestId)) return res.status(404).json({ error: "Extra work request not found." });
  const approve = req.body.approve === true;
  const reviewNote = String(req.body.reviewNote || "").trim().slice(0, 300);
  const order = await Order.findOne({ _id: req.params.id, businessId: req.user.businessId, status: "In progress", extraWorkRequests: { $elemMatch: { _id: req.params.requestId, status: "pending" } } }).select("amount extraWorkRequests").lean();
  const request = order?.extraWorkRequests.find(item => String(item._id) === req.params.requestId);
  if (!request) return res.status(409).json({ error: "This request has already been reviewed or the job is no longer active." });
  if (approve && order.amount + request.total > 10000000) return res.status(400).json({ error: "Approving this request would exceed the order amount limit." });
  const update = {
    $set: {
      "extraWorkRequests.$.status": approve ? "approved" : "rejected",
      "extraWorkRequests.$.reviewedAt": new Date(),
      "extraWorkRequests.$.reviewedBy": req.user._id,
      "extraWorkRequests.$.reviewNote": reviewNote,
    },
  };
  if (approve) update.$inc = { amount: request.total };
  const reviewedOrder = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, status: "In progress", ...(approve ? { amount: { $lte: 10000000 - request.total } } : {}), extraWorkRequests: { $elemMatch: { _id: req.params.requestId, status: "pending" } } },
    update,
    { new: true, runValidators: true },
  );
  if (!reviewedOrder) return res.status(409).json({ error: "This request was already reviewed. Refresh the order and try again." });
  res.json({ order: publicOrder(reviewedOrder, req.user) });
}));
app.post("/api/orders/:id/complete", authenticate, asyncRoute(async (req, res) => {
  if (req.user.role !== "Worker") return res.status(403).json({ error: "Only workers can complete orders." });
  const beforePhoto = String(req.body.beforePhoto || "");
  const afterPhoto = String(req.body.afterPhoto || "");
  const completedOn = String(req.body.completedOn || "");
  const validPhoto = photo => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) && photo.length <= 700000;
  if (!validPhoto(beforePhoto) || !validPhoto(afterPhoto)) return res.status(400).json({ error: "Add both before and after photos. Each photo must be under 500 KB." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(completedOn)) return res.status(400).json({ error: "A completion date is required." });
  const pendingExtraWork = await Order.exists({ _id: req.params.id, businessId: req.user.businessId, workerId: req.user._id, status: "In progress", extraWorkRequests: { $elemMatch: { status: "pending" } } });
  if (pendingExtraWork) return res.status(409).json({ error: "Wait for the owner to review extra work before completing this job." });
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, workerId: req.user._id, status: "In progress", extraWorkRequests: { $not: { $elemMatch: { status: "pending" } } } },
    { $set: { status: "Completed", beforePhoto, afterPhoto, photo: afterPhoto, completedAt: new Date(), completedOn } },
    { new: true },
  );
  if (!order) return res.status(409).json({ error: "This job is not assigned to you or is already complete." });
  res.json({ order: publicOrder(order, req.user) });
}));

app.get("/api/summary", authenticate, cacheRead(30), asyncRoute(async (req, res) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.today || "")) ? String(req.query.today) : new Date().toISOString().slice(0, 10);
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || "")) ? String(req.query.month) : today.slice(0, 7);
  const match = { businessId: req.user.businessId, status: "Completed" };
  if (req.user.role === "Worker") match.workerId = req.user._id;
  const [summary] = await Order.aggregate([
    { $match: match },
    { $group: {
      _id: null,
      totalCount: { $sum: 1 }, totalEarnings: { $sum: "$amount" },
      dailyCount: { $sum: { $cond: [{ $eq: ["$completedOn", today] }, 1, 0] } },
      dailyEarnings: { $sum: { $cond: [{ $eq: ["$completedOn", today] }, "$amount", 0] } },
      monthlyCount: { $sum: { $cond: [{ $regexMatch: { input: { $ifNull: ["$completedOn", ""] }, regex: `^${month}` } }, 1, 0] } },
      monthlyEarnings: { $sum: { $cond: [{ $regexMatch: { input: { $ifNull: ["$completedOn", ""] }, regex: `^${month}` } }, "$amount", 0] } },
    } },
  ]);
  res.json({ daily: { completed: summary?.dailyCount || 0, earnings: summary?.dailyEarnings || 0 }, monthly: { completed: summary?.monthlyCount || 0, earnings: summary?.monthlyEarnings || 0 }, total: { completed: summary?.totalCount || 0, earnings: summary?.totalEarnings || 0 } });
}));

app.get("/api/cron/delete-expired-order-photos", asyncRoute(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(503).json({ error: "Photo cleanup is not configured." });
  const authorization = req.headers.authorization || "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(authorization);
  if (expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
    return res.status(401).json({ error: "Unauthorized." });
  }
  const deletedPhotos = await deleteExpiredOrderPhotos();
  res.json({ deletedPhotos });
}));

app.post("/api/reminders", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) return res.status(503).json({ error: "Email reminders need RESEND_API_KEY and EMAIL_FROM configured on the server." });
  const customers = await Customer.find({ businessId: req.user.businessId, email: { $ne: "" } }).select("email").lean();
  const recipients = [...new Set(customers.map(customer => customer.email))];
  if (!recipients.length) return res.status(400).json({ error: "Add email addresses to customers before sending reminders." });
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [process.env.EMAIL_FROM], bcc: recipients, subject: "Time for your AC service", text: "Hello,\n\nIt's time to schedule your next AC service. Reply to this email and we'll help find a convenient time.\n\nThank you!" }),
  });
  if (!response.ok) return res.status(502).json({ error: "The email provider could not send reminders. Check the email configuration." });
  res.json({ sent: recipients.length });
}));

app.use((error, _req, res, _next) => {
  if (error?.name === "CastError") return res.status(400).json({ error: "That record could not be found." });
  if (error?.code === 11000) return res.status(409).json({ error: "A record with those details already exists." });
  const status = Number(error?.status) || 500;
  if (status >= 500) console.error("API request failed:", error?.message || error);
  res.status(status).json({ error: status === 500 ? "The server could not complete the request." : error.message });
});

export default app;
