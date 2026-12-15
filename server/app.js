import "dotenv/config";
import crypto from "node:crypto";
import express from "express";
import mongoose from "mongoose";
import * as webpush from "web-push";
import { Business, Customer, Order, PushSubscription, User } from "./models.js";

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

app.disable("x-powered-by");
// Two compressed photos (each at most 500 KB) are sent as base64 data URLs.
app.use(express.json({ limit: "2mb" }));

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
const publicOrder = (order, user) => ({
  id: String(order._id), customerId: String(order.customerId), customer: order.customer, service: order.service,
  address: order.address, date: order.date, time: order.time, amount: order.amount, status: order.status,
  worker: order.worker || "", workerId: order.workerId ? String(order.workerId) : "",
  customerPhone: user?.role === "Owner" || (user?.role === "Worker" && String(order.workerId) === String(user._id)) ? order.customerPhone || "" : "",
  createdBy: String(order.createdBy), beforePhoto: order.beforePhoto || "",
  afterPhoto: order.afterPhoto || order.photo || "", photo: order.photo || "",
  completedAt: order.completedOn || "",
});
const validEmail = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || ""));
const validPhone = value => {
  const phone = String(value || "").trim();
  const digits = phone.match(/\d/g) || [];
  return /^\+?[-().\s\d]{7,30}$/.test(phone) && digits.length >= 7 && digits.length <= 15;
};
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

app.post("/api/auth/register-owner", asyncRoute(async (req, res) => {
  const name = String(req.body.name || "").trim();
  const businessName = String(req.body.businessName || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (name.length < 2 || businessName.length < 2 || !validEmail(email) || password.length < 8) {
    return res.status(400).json({ error: "Enter your name, business name, valid email, and a password of at least 8 characters." });
  }
  const business = await Business.create({ name: businessName, ownerId: new mongoose.Types.ObjectId() });
  try {
    const user = await User.create({ businessId: business._id, role: "Owner", name, email, title: "Business owner", passwordHash: await passwordHash(password) });
    business.ownerId = user._id;
    await business.save();
    setSession(res, user);
    res.status(201).json({ user: publicUser(user) });
  } catch (error) {
    await Business.deleteOne({ _id: business._id });
    if (error?.code === 11000) return res.status(409).json({ error: "An account already uses this email." });
    throw error;
  }
}));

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

app.get("/api/workers", authenticate, ownerOnly, asyncRoute(async (req, res) => {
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
  await Order.updateMany({ businessId: req.user.businessId, workerId: worker._id, status: "In progress" }, { $set: { status: "Open", workerId: null, worker: "" } });
  res.json({ ok: true });
}));

app.get("/api/customers", authenticate, ownerOnly, asyncRoute(async (req, res) => {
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

app.get("/api/orders", authenticate, asyncRoute(async (req, res) => {
  const filter = { businessId: req.user.businessId };
  if (req.user.role === "Worker") filter.$or = [{ status: "Open" }, { workerId: req.user._id }];
  const orders = await Order.find(filter).sort({ createdAt: -1 }).lean();
  res.json({ orders: orders.map(order => publicOrder(order, req.user)) });
}));
app.post("/api/orders", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  const customer = await Customer.findOne({ _id: req.body.customerId, businessId: req.user.businessId });
  const service = String(req.body.service || "").trim();
  const date = String(req.body.date || "");
  const time = String(req.body.time || "");
  const amount = Number(req.body.amount);
  if (!customer) return res.status(400).json({ error: "Choose a customer from your directory." });
  if (service.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !time || !Number.isFinite(amount) || amount < 0) return res.status(400).json({ error: "Check the service, date, time, and order amount." });
  const order = await Order.create({ businessId: req.user.businessId, customerId: customer._id, customer: customer.name, customerPhone: customer.phone || "", service, address: customer.address, date, time, amount, createdBy: req.user._id });
  await notifyWorkersOfOrder(order).catch(error => console.error("New order saved, but worker alerts could not be sent:", error?.message || error));
  res.status(201).json({ order: publicOrder(order, req.user) });
}));
app.put("/api/orders/:id", authenticate, ownerOnly, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Order not found." });
  const customer = await Customer.findOne({ _id: req.body.customerId, businessId: req.user.businessId });
  const service = String(req.body.service || "").trim();
  const date = String(req.body.date || "");
  const time = String(req.body.time || "");
  const amount = Number(req.body.amount);
  if (!customer) return res.status(400).json({ error: "Choose a customer from your directory." });
  if (service.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || !Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: "Check the service, date, time, and order amount." });
  }
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId },
    { $set: { customerId: customer._id, customer: customer.name, customerPhone: customer.phone || "", address: customer.address, service, date, time, amount } },
    { new: true, runValidators: true },
  );
  if (!order) return res.status(404).json({ error: "Order not found." });
  if (order.status === "Open") await notifyWorkersOfOrder(order).catch(error => console.error("Order updated, but worker alerts could not be sent:", error?.message || error));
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
    { $set: { status: "In progress", workerId: req.user._id, worker: req.user.name } },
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
app.post("/api/orders/:id/complete", authenticate, asyncRoute(async (req, res) => {
  if (req.user.role !== "Worker") return res.status(403).json({ error: "Only workers can complete orders." });
  const beforePhoto = String(req.body.beforePhoto || "");
  const afterPhoto = String(req.body.afterPhoto || "");
  const completedOn = String(req.body.completedOn || "");
  const validPhoto = photo => /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) && photo.length <= 700000;
  if (!validPhoto(beforePhoto) || !validPhoto(afterPhoto)) return res.status(400).json({ error: "Add both before and after photos. Each photo must be under 500 KB." });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(completedOn)) return res.status(400).json({ error: "A completion date is required." });
  const order = await Order.findOneAndUpdate(
    { _id: req.params.id, businessId: req.user.businessId, workerId: req.user._id, status: "In progress" },
    { $set: { status: "Completed", beforePhoto, afterPhoto, photo: afterPhoto, completedAt: new Date(), completedOn } },
    { new: true },
  );
  if (!order) return res.status(409).json({ error: "This job is not assigned to you or is already complete." });
  res.json({ order: publicOrder(order, req.user) });
}));

app.get("/api/summary", authenticate, asyncRoute(async (req, res) => {
  const today = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.today || "")) ? String(req.query.today) : new Date().toISOString().slice(0, 10);
  const month = /^\d{4}-\d{2}$/.test(String(req.query.month || "")) ? String(req.query.month) : today.slice(0, 7);
  const match = { businessId: req.user.businessId, status: "Completed" };
  if (req.user.role === "Worker") match.workerId = req.user._id;
  const orders = await Order.find(match).select("amount completedOn").lean();
  const daily = orders.filter(order => order.completedOn === today);
  const monthly = orders.filter(order => String(order.completedOn || "").startsWith(month));
  res.json({ daily: { completed: daily.length, earnings: daily.reduce((sum, order) => sum + order.amount, 0) }, monthly: { completed: monthly.length, earnings: monthly.reduce((sum, order) => sum + order.amount, 0) }, total: { completed: orders.length, earnings: orders.reduce((sum, order) => sum + order.amount, 0) } });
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
