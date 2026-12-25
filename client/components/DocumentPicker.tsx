import { FileText, X } from "lucide-react";
import type { DocumentKind } from "../lib/invoice";

type PickableOrder = { id: string; orderNumber?: string; customer: string; service: string; date: string; amount: number };

export default function DocumentPicker({ kind, orders, onSelect, onClose }: {
  kind: DocumentKind;
  orders: PickableOrder[];
  onSelect: (order: PickableOrder) => void;
  onClose: () => void;
}) {
  const title = kind === "invoice" ? "Choose an order for invoice" : "Choose an order for quotation";
  return <div className="document-picker">
    <div className="document-picker-heading"><div><h3>{title}</h3><p>Select a client order to continue.</p></div><button type="button" className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="document-picker-list">{orders.map(order => <button type="button" className="document-picker-row" key={order.id} onClick={() => onSelect(order)}><span className="document-picker-icon"><FileText size={17} /></span><span className="document-picker-copy"><strong>{order.customer}</strong><small>Order #{order.orderNumber || order.id.slice(-2).padStart(2, "0")} · {order.service}</small></span><span className="document-picker-amount">{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(order.amount)}</span></button>)}</div>
    {!orders.length && <div className="document-picker-empty">Create an order before making an invoice or quotation.</div>}
  </div>;
}
