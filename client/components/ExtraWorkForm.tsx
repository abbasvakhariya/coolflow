import { useState } from "react";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { LoadingText } from "./Loading";

export type ExtraWorkItem = { description: string; quantity: number; unitPrice: number };
export type ExtraWorkRequest = {
  id: string;
  workerId: string;
  workerName: string;
  reason: string;
  items: ExtraWorkItem[];
  total: number;
  customerApprovalName: string;
  customerApprovedAt: string;
  status: "pending" | "approved" | "rejected";
  createdAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
};

export default function ExtraWorkForm({ customer, saving, onCancel, onSubmit }: {
  customer: string;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (value: { reason: string; items: ExtraWorkItem[]; customerApprovalName: string; customerConfirmed: boolean }) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [items, setItems] = useState<ExtraWorkItem[]>([{ description: "", quantity: 1, unitPrice: 0 }]);
  const [customerApprovalName, setCustomerApprovalName] = useState(customer);
  const [customerConfirmed, setCustomerConfirmed] = useState(false);
  const [error, setError] = useState("");
  const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const update = (index: number, changes: Partial<ExtraWorkItem>) => setItems(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item));
  const submit = async () => {
    if (reason.trim().length < 3) return setError("Explain what extra work is needed.");
    if (items.some(item => item.description.trim().length < 2 || item.quantity < 1 || item.unitPrice < 0)) return setError("Enter a description, quantity, and valid price for each item.");
    if (!Number.isFinite(total) || total <= 0 || total > 10000000) return setError("The extra work total must be greater than zero and under ₹10,000,000.");
    if (customerApprovalName.trim().length < 2 || !customerConfirmed) return setError("Record the customer’s name and confirm they agreed to this price.");
    setError("");
    try { await onSubmit({ reason: reason.trim(), items: items.map(item => ({ ...item, description: item.description.trim() })), customerApprovalName: customerApprovalName.trim(), customerConfirmed }); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not submit the extra work request."); }
  };

  return <div className="extra-work-form">
    <p className="detail-note">Add the work found at the customer’s location. The owner reviews the price before it changes the order total.</p>
    <label>Why is extra work needed?<textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={500} rows={3} placeholder="Describe the fault or work discovered" /></label>
    <div className="extra-work-items">{items.map((item, index) => <div className="extra-work-item" key={index}>
      <label>Work or part<input value={item.description} onChange={event => update(index, { description: event.target.value })} maxLength={120} placeholder="e.g. Replace capacitor" /></label>
      <div className="form-grid"><label>Qty<input type="number" min="1" max="100" value={item.quantity} onChange={event => update(index, { quantity: Math.max(1, Number(event.target.value) || 1) })} /></label><label>Price each<input type="number" min="0" step="0.01" value={item.unitPrice || ""} onChange={event => update(index, { unitPrice: Math.max(0, Number(event.target.value) || 0) })} placeholder="0.00" /></label></div>
      {items.length > 1 && <button type="button" className="button button-quiet" onClick={() => setItems(current => current.filter((_, itemIndex) => itemIndex !== index))}><Trash2 size={14} /> Remove item</button>}
    </div>)}</div>
    <button type="button" className="button button-outline" disabled={items.length >= 10} onClick={() => setItems(current => [...current, { description: "", quantity: 1, unitPrice: 0 }])}><Plus size={15} /> Add another item</button>
    <div className="extra-work-total"><span>Proposed extra charge</span><strong>{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(total)}</strong></div>
    <label>Customer who agreed to this price<input value={customerApprovalName} onChange={event => setCustomerApprovalName(event.target.value)} maxLength={120} /></label>
    <label className="extra-work-consent"><input type="checkbox" checked={customerConfirmed} onChange={event => setCustomerConfirmed(event.target.checked)} /><span>I confirmed the listed extra work and total price with the customer.</span></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="wizard-buttons"><button type="button" className="button button-outline" disabled={saving} onClick={onCancel}><ArrowLeft size={15} /> Back to order</button><button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()}>{saving ? <LoadingText label="Sending for approval" /> : "Send to owner for approval"}</button></div>
  </div>;
}

export function ExtraWorkHistory({ requests, isOwner, saving, onReview }: {
  requests: ExtraWorkRequest[];
  isOwner: boolean;
  saving: boolean;
  onReview: (requestId: string, approve: boolean) => void;
}) {
  if (!requests.length) return null;
  return <section className="extra-work-history" aria-label="Extra work requests">
    <strong>Extra work requests</strong>
    {requests.map(request => <article className="extra-work-request" key={request.id}>
      <div className="extra-work-request-top"><b>{request.workerName}</b><span className={`extra-work-status ${request.status}`}>{request.status === "pending" ? "Awaiting owner" : request.status === "approved" ? "Approved" : "Declined"}</span></div>
      <p>{request.reason}</p>
      <ul>{request.items.map((item, index) => <li key={`${request.id}-${index}`}><span>{item.quantity} × {item.description}</span><b>{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(item.quantity * item.unitPrice)}</b></li>)}</ul>
      <div className="extra-work-request-total"><span>Extra charge</span><strong>{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(request.total)}</strong></div>
      <small>Customer price agreement recorded for {request.customerApprovalName}.</small>
      {request.reviewNote && <small>Owner note: {request.reviewNote}</small>}
      {isOwner && request.status === "pending" && <div className="extra-work-review-actions"><button type="button" className="button button-primary" disabled={saving} onClick={() => onReview(request.id, true)}>Approve and add charge</button><button type="button" className="button button-outline" disabled={saving} onClick={() => onReview(request.id, false)}>Decline</button></div>}
    </article>)}
  </section>;
}
