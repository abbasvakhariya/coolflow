import mongoose from "mongoose";

const { Schema } = mongoose;

const businessSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  phone: { type: String, trim: true, maxlength: 30, default: "" },
  address: { type: String, trim: true, maxlength: 300, default: "" },
  gstin: { type: String, trim: true, maxlength: 30, default: "" },
  invoiceTheme: { type: String, enum: ["ocean", "emerald", "sunset", "royal", "slate"], default: "ocean" },
  invoiceLogo: { type: String, default: "", maxlength: 600000 },
  bankDetails: { type: String, trim: true, maxlength: 1200, default: "" },
  paymentQr: { type: String, default: "", maxlength: 600000 },
  termsAndConditions: { type: String, trim: true, maxlength: 3000, default: "" },
  digitalSignature: { type: String, default: "", maxlength: 600000 },
  nextInvoiceNumber: { type: Number, min: 1, default: 1 },
  nextQuotationNumber: { type: Number, min: 1, default: 1 },
  nextOrderNumber: { type: Number, min: 1, default: 1 },
  whatsappMessage: { type: String, trim: true, maxlength: 1000, default: "Hello {customer}, please find the service {documentType} for Order #{orderId}. Total: {amount}. Thank you." },
  reminderMessage: { type: String, trim: true, maxlength: 1000, default: "Hello {customer}, this is {company}. Your AC service is due. Reply to this message to book a convenient time." },
  ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
}, { timestamps: true });

const userSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, index: true },
  role: { type: String, enum: ["Owner", "Worker"], required: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  title: { type: String, default: "AC technician", trim: true, maxlength: 100 },
  phone: { type: String, trim: true, maxlength: 30, default: "" },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  active: { type: Boolean, default: true },
}, { timestamps: true });

const customerSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, trim: true, lowercase: true, maxlength: 254, default: "" },
  phone: { type: String, trim: true, maxlength: 30, default: "" },
  address: { type: String, required: true, trim: true, maxlength: 300 },
}, { timestamps: true });

const extraWorkItemSchema = new Schema({
  description: { type: String, required: true, trim: true, maxlength: 120 },
  quantity: { type: Number, required: true, min: 1, max: 100 },
  unitPrice: { type: Number, required: true, min: 0, max: 10000000 },
}, { _id: false });

const extraWorkRequestSchema = new Schema({
  workerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  workerName: { type: String, required: true, trim: true, maxlength: 120 },
  reason: { type: String, required: true, trim: true, maxlength: 500 },
  items: { type: [extraWorkItemSchema], required: true },
  total: { type: Number, required: true, min: 0, max: 10000000 },
  customerApprovalName: { type: String, required: true, trim: true, maxlength: 120 },
  customerApprovedAt: { type: Date, required: true },
  status: { type: String, enum: ["pending", "approved", "rejected"], default: "pending", required: true },
  createdAt: { type: Date, default: Date.now, required: true },
  reviewedAt: { type: Date, default: null },
  reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  reviewNote: { type: String, trim: true, maxlength: 300, default: "" },
});

const orderSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, index: true },
  customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
  orderNumber: { type: Number, min: 1, index: true },
  customer: { type: String, required: true },
  customerPhone: { type: String, default: "" },
  service: { type: String, required: true, trim: true, maxlength: 3000 },
  workItems: { type: [{ unitNumber: { type: Number }, service: { type: String, required: true, trim: true, maxlength: 100 }, quantity: { type: Number, default: 1 }, unitPrice: { type: Number, default: 0 }, lineTotal: { type: Number, default: 0 } }], default: [] },
  companyOrder: { type: Boolean, default: false },
  companyName: { type: String, trim: true, maxlength: 120, default: "" },
  companyAmount: { type: Number, min: 0, max: 10000000, default: 0 },
  commission: { type: Number, min: 0, max: 10000000, default: 0 },
  extraWorkRequests: { type: [extraWorkRequestSchema], default: [] },
  address: { type: String, required: true, trim: true, maxlength: 300 },
  date: { type: String, required: true },
  time: { type: String, required: true },
  amount: { type: Number, required: true, min: 0, max: 10000000 },
  status: { type: String, enum: ["Open", "In progress", "Completed"], default: "Open", index: true },
  workerId: { type: Schema.Types.ObjectId, ref: "User", default: null, index: true },
  worker: { type: String, default: "" },
  acceptedAt: { type: Date, default: null },
  createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  beforePhoto: { type: String, default: "" },
  afterPhoto: { type: String, default: "" },
  // Kept for orders completed by older versions of the app.
  photo: { type: String, default: "" },
  completedAt: { type: Date, default: null },
  completedOn: { type: String, default: "" },
}, { timestamps: true });
orderSchema.index({ businessId: 1, createdAt: -1, _id: -1 });
orderSchema.index({ businessId: 1, status: 1, completedOn: 1 });
orderSchema.index({ businessId: 1, orderNumber: 1 });

const pushSubscriptionSchema = new Schema({
  businessId: { type: Schema.Types.ObjectId, ref: "Business", required: true, index: true },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
}, { timestamps: true });

export const Business = mongoose.models.Business || mongoose.model("Business", businessSchema);
export const User = mongoose.models.User || mongoose.model("User", userSchema);
export const Customer = mongoose.models.Customer || mongoose.model("Customer", customerSchema);
export const Order = mongoose.models.Order || mongoose.model("Order", orderSchema);
export const PushSubscription = mongoose.models.PushSubscription || mongoose.model("PushSubscription", pushSubscriptionSchema);
