import { useState } from "react";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock3, FileText, MapPin, MessageCircle, Pencil, Phone, Send, Trash2, UserRound, WalletCards } from "lucide-react";

type Customer = { id: string; name: string; email: string; phone: string; address: string; lastService: string };
type CustomerOrder = { id: string; orderNumber?: string; customerId: string; service: string; date: string; time: string; amount: number; status: "Open" | "In progress" | "Completed"; worker: string; completedOn?: string; completedAt?: string | null };
const money = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const statusColor = (status: CustomerOrder["status"]) => status === "Completed" ? "completed" : status === "In progress" ? "progress" : "open";

function whatsappUrl(phone: string, message: string) {
  const digits = phone.replace(/\D/g, "");
  const number = digits.length === 10 ? `91${digits}` : digits;
  return number.length >= 7 && number.length <= 15 ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "";
}

export default function CustomerProfile({ customer, orders, reminderMessage, companyName, onBack, onEdit, onDelete, onSendPdf, onNotice }: {
  customer: Customer;
  orders: CustomerOrder[];
  reminderMessage: string;
  companyName: string;
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSendPdf: (order: CustomerOrder) => void;
  onNotice: (message: string) => void;
}) {
  const [messageOpen, setMessageOpen] = useState(false);
  const [messageDraft, setMessageDraft] = useState("");
  const completed = orders.filter(order => order.status === "Completed");
  const revenue = completed.reduce((sum, order) => sum + order.amount, 0);
  const openBalance = orders.filter(order => order.status !== "Completed").reduce((sum, order) => sum + order.amount, 0);
  const latestOrder = [...orders].sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date) || b.time.localeCompare(a.time))[0];
  const expandMessage = (template: string, order = latestOrder) => template
    .split("{customer}").join(customer.name)
    .split("{company}").join(companyName || "our service team")
    .split("{orderId}").join(order?.id || "")
    .split("{amount}").join(order ? money(order.amount) : "")
    .split("{lastService}").join(customer.lastService);
  const sendReminder = () => {
    const url = whatsappUrl(customer.phone, expandMessage(reminderMessage));
    if (!url) { onNotice("Add a valid customer phone number to open WhatsApp."); return; }
    window.open(url, "_blank", "noopener,noreferrer");
  };
  const sendMessage = () => {
    if (!messageDraft.trim()) { onNotice("Write a message first."); return; }
    const url = whatsappUrl(customer.phone, messageDraft.trim());
    if (!url) { onNotice("Add a valid customer phone number to open WhatsApp."); return; }
    window.open(url, "_blank", "noopener,noreferrer");
    setMessageOpen(false); setMessageDraft("");
  };

  return <div className="customer-profile-page">
    <div className="customer-profile-toolbar"><button type="button" className="button button-quiet" onClick={onBack}><ArrowLeft size={16} /> Customers</button><div className="customer-profile-top-actions"><button type="button" className="button button-outline" onClick={onEdit}><Pencil size={15} /> Edit</button><button type="button" className="button button-danger" onClick={onDelete}><Trash2 size={15} /> Delete</button></div></div>
    <section className="customer-profile-hero"><div className="customer-profile-identity"><span className="customer-profile-avatar"><UserRound size={25} /></span><div><span className="eyebrow">CUSTOMER PROFILE</span><h2>{customer.name}</h2><p>{customer.phone || "No phone saved"}{customer.email ? ` · ${customer.email}` : ""}</p></div></div><div className="customer-profile-contact"><div><MapPin size={15} /><span>{customer.address}</span></div>{customer.phone && <a href={`tel:${customer.phone}`}><Phone size={15} /> Call client</a>}</div></section>

    <section className="customer-metrics-grid" aria-label="Customer order summary"><article className="customer-metric-card customer-metric-revenue"><span><WalletCards size={17} /> Completed revenue</span><strong>{money(revenue)}</strong><small>From {completed.length} completed {completed.length === 1 ? "order" : "orders"}</small></article><article className="customer-metric-card"><span><FileText size={17} /> All orders</span><strong>{orders.length}</strong><small>{orders.filter(order => order.status !== "Completed").length} still active</small></article><article className="customer-metric-card"><span><Clock3 size={17} /> Open order value</span><strong>{money(openBalance)}</strong><small>Orders not completed yet</small></article></section>

    <section className="panel customer-history-panel"><div className="panel-heading"><div><h2>Order history</h2><p>Every order connected to this customer.</p></div><span className="count-pill">{orders.length} total</span></div>{orders.length ? <div className="customer-order-list">{orders.map(order => <article className="customer-order-card" key={order.id}><div className="customer-order-main"><span className={`customer-order-icon ${statusColor(order.status)}`}>{order.status === "Completed" ? <CheckCircle2 size={17} /> : <CalendarDays size={17} />}</span><div><div className="customer-order-title"><h3>{order.service}</h3><span className={`customer-order-status ${statusColor(order.status)}`}>{order.status}</span></div><p>Order #{order.orderNumber || order.id.slice(-2).padStart(2, "0")} · {order.date ? dateLabel(order.date) : "Date unavailable"}{order.worker ? ` · ${order.worker}` : ""}</p></div></div><div className="customer-order-end"><strong>{money(order.amount)}</strong><button type="button" className="button button-outline customer-order-pdf" onClick={() => onSendPdf(order)}><FileText size={14} /> PDF</button></div></article>)}</div> : <div className="customer-history-empty"><FileText size={24} /><strong>No orders yet</strong><span>Orders created for this customer will appear here.</span></div>}</section>

    <section className="customer-contact-panel"><div className="customer-contact-heading"><div><h2>Contact {customer.name.split(" ")[0]}</h2><p>WhatsApp will open with your message ready. Review it and tap Send.</p></div></div><div className="customer-contact-actions"><button type="button" className="button button-primary" disabled={!latestOrder} onClick={() => latestOrder && onSendPdf(latestOrder)}><FileText size={16} /> Send PDF</button><button type="button" className="button button-outline" onClick={sendReminder}><CalendarDays size={16} /> Send reminder</button><button type="button" className={`button button-outline ${messageOpen ? "active" : ""}`} onClick={() => setMessageOpen(value => !value)}><MessageCircle size={16} /> Send message</button></div>{!latestOrder && <p className="customer-action-hint">Create an order first to make a PDF bill.</p>}{messageOpen && <div className="customer-message-composer"><label htmlFor="customer-message-text">Message to {customer.name}<textarea id="customer-message-text" rows={3} maxLength={1200} value={messageDraft} onChange={event => setMessageDraft(event.target.value)} placeholder="Write a message for this customer..." /></label><button type="button" className="button button-primary" onClick={sendMessage}><Send size={15} /> Open WhatsApp message</button></div>}
      <p className="customer-reminder-preview"><MessageCircle size={13} /> Reminder message: “{expandMessage(reminderMessage) || "No reminder text set. Add one in Settings."}”</p>
    </section>
  </div>;
}
