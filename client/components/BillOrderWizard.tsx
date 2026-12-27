import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, FileText, Plus, UserRound } from "lucide-react";
import { LoadingText } from "./Loading";

type Customer = { id: string; name: string; email: string; phone: string; address: string; lastService: string };
type CompanyProfile = { name: string; phone: string; address: string };
type ServiceLine = { service: string; quantity: number; unitPrice: number };
export type OrderDraft = {
  customerName: string;
  customerPhone: string;
  address: string;
  workItems: ServiceLine[];
  date: string;
  time: string;
  billToWhatsapp: boolean;
  companyOrder: boolean;
  companyName: string;
  companyAmount: number;
  commission: number;
};

const services = [
  { id: "ac-service", label: "AC service" },
  { id: "ac-repair", label: "AC repair" },
  { id: "gas-charging", label: "Gas charging" },
  { id: "new-fitting", label: "New fitting" },
  { id: "relocation", label: "Remove AC + install at another place" },
  { id: "remove-ac", label: "Remove AC" },
  { id: "copper-piping", label: "Copper piping" },
];
const localDay = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const normalizePhone = (value: string) => value.replace(/\D/g, "");
const normalizeAddress = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);

export default function BillOrderWizard({ customers, companyProfile, saving, onCreate, onOpenSettings }: {
  customers: Customer[];
  companyProfile: CompanyProfile;
  saving: boolean;
  onCreate: (draft: OrderDraft) => Promise<void>;
  onOpenSettings: () => void;
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [items, setItems] = useState<ServiceLine[]>([{ service: "", quantity: 1, unitPrice: 0 }]);
  const [date, setDate] = useState(localDay);
  const [time, setTime] = useState("09:00");
  const [billToWhatsapp, setBillToWhatsapp] = useState(false);
  const [companyOrder, setCompanyOrder] = useState(false);
  const [companyName, setCompanyName] = useState("");
  const [companyAmount, setCompanyAmount] = useState("");
  const [commission, setCommission] = useState("");
  const [error, setError] = useState("");

  const matchedCustomer = useMemo(() => {
    const digits = normalizePhone(phone);
    const normalizedAddress = normalizeAddress(address);
    if (digits.length < 7 || normalizedAddress.length < 4) return null;
    return customers.find(customer => normalizePhone(customer.phone) === digits
      && normalizeAddress(customer.address) === normalizedAddress) || null;
  }, [customers, phone, address]);
  const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);
  const orderTotal = companyOrder ? (Number(companyAmount) || 0) + (Number(commission) || 0) : total;

  const next = () => {
    if (name.trim().length < 2) return setError("Enter the client's name.");
    if (normalizePhone(phone).length < 7 || normalizePhone(phone).length > 15) return setError("Enter a valid client phone number.");
    if (address.trim().length < 4) return setError("Enter the service address.");
    setError(""); setStep(2);
  };
  const setItem = (index: number, changes: Partial<ServiceLine>) => setItems(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item));
  const create = async () => {
    if (items.length === 0 || items.some(item => !item.service || item.quantity < 1 || item.unitPrice < 0)) {
      setError("Choose a service and enter its quantity and price.");
      return;
    }
    const baseAmount = companyOrder ? Number(companyAmount) : total;
    const commissionAmount = companyOrder ? Number(commission || 0) : 0;
    if (!Number.isFinite(baseAmount) || baseAmount < 0 || !Number.isFinite(commissionAmount) || commissionAmount < 0 || baseAmount + commissionAmount > 10000000) {
      setError("Check the total bill amount.");
      return;
    }
    if (!date || !time) {
      setError("Enter the order date and time.");
      return;
    }
    if (billToWhatsapp && (companyProfile.name.trim().length < 2 || normalizePhone(companyProfile.phone).length < 7 || companyProfile.address.trim().length < 4)) {
      setError("Add your company details in Settings before creating a PDF bill.");
      return;
    }
    setError("");
    try {
      await onCreate({
        customerName: name.trim(),
        customerPhone: phone.trim(),
        address: address.trim(),
        workItems: items,
        date,
        time,
        billToWhatsapp,
        companyOrder,
        companyName: companyName.trim(),
        companyAmount: companyOrder ? baseAmount : 0,
        commission: companyOrder ? commissionAmount : 0,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this order.");
    }
  };

  return <div className="create-order-wizard">
    <div className="wizard-progress two-steps" aria-label={`Step ${step} of 2`}>
      {[["Client", 1], ["Services & bill", 2]].map(([label, number]) => <div key={number} className={step >= Number(number) ? "wizard-step active" : "wizard-step"}><span>{step > Number(number) ? <Check size={13} /> : number}</span><small>{label}</small></div>)}
    </div>
    {step === 1 && <section className="wizard-section">
      <div className="wizard-section-heading"><span>STEP 1</span><h3>Client details</h3><p>Enter where the AC work will be done.</p></div>
      <label>Client name<input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Abbas Vakhariya" /></label>
      <label>Phone number<input type="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="e.g. +91 98765 43210" /></label>
      <label>Service address<input autoComplete="street-address" value={address} onChange={event => setAddress(event.target.value)} placeholder="Full address for this order" /></label>
      {matchedCustomer && <div className="matched-customer"><UserRound size={16} /><span><strong>Saved client found</strong><small>This order will use {matchedCustomer.name}'s existing client record.</small></span></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button button-primary full-button" onClick={next}>Continue <ArrowRight size={16} /></button>
    </section>}
    {step === 2 && <section className="wizard-section">
      <div className="wizard-section-heading"><span>STEP 2</span><h3>Services, quantities & bill</h3><p>Add each service with the number of ACs and its price per AC. The total updates automatically.</p></div>
      <div className="bill-service-lines">{items.map((item, index) => <div className="bill-service-line" key={index}>
        <label>Service<select value={item.service} onChange={event => setItem(index, { service: event.target.value })}><option value="">Choose service</option>{services.map(service => <option key={service.id} value={service.id}>{service.label}</option>)}</select></label>
        <label>Qty<input type="number" min="1" max="100" value={item.quantity} onChange={event => setItem(index, { quantity: Math.max(1, Number(event.target.value) || 1) })} /></label>
        <label>Rate / AC<input type="number" min="0" step="0.01" value={item.unitPrice || ""} placeholder="₹" onChange={event => setItem(index, { unitPrice: Math.max(0, Number(event.target.value) || 0) })} /></label>
        <strong className="bill-line-total">{money(item.quantity * item.unitPrice)}</strong>
        {item.service === "relocation" && <small className="relocation-note">Includes AC removal and fitting at the new place.</small>}
        {items.length > 1 && <button type="button" className="bill-remove-line" onClick={() => setItems(current => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>}
      </div>)}</div>
      <button type="button" className="bill-add-line" onClick={() => setItems(current => [...current, { service: "", quantity: 1, unitPrice: 0 }])}><Plus size={15} /> Add another service</button>
      <label className="company-order-toggle"><input type="checkbox" checked={companyOrder} onChange={event => {
        const enabled = event.target.checked;
        setCompanyOrder(enabled);
        if (enabled && !companyAmount) setCompanyAmount(total.toFixed(2));
      }} /><span><strong>Order received from a company</strong><small>Add the company amount and your commission separately.</small></span></label>
      {companyOrder && <div className="company-order-fields">
        <label>Company name (optional)<input value={companyName} onChange={event => setCompanyName(event.target.value)} maxLength={120} placeholder="e.g. CoolCare Services" /></label>
        <div className="form-grid"><label>Company amount<input type="number" min="0" step="0.01" value={companyAmount} onChange={event => setCompanyAmount(event.target.value)} placeholder="1000" /></label><label>Your commission<input type="number" min="0" step="0.01" value={commission} onChange={event => setCommission(event.target.value)} placeholder="300" /></label></div>
        <p>The client invoice includes this breakdown. Workers see only the total.</p>
      </div>}
      <div className="bill-total"><span>{companyOrder ? "Total amount (company + commission)" : "Total amount"}</span><strong>{money(orderTotal)}</strong></div>
      <div className="form-grid"><label>Order date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label><label>Time<input type="time" value={time} onChange={event => setTime(event.target.value)} /></label></div>
      <div className="bill-choice">
        <strong>How do you want to finish?</strong>
        <button type="button" className={!billToWhatsapp ? "bill-choice-card selected" : "bill-choice-card"} aria-pressed={!billToWhatsapp} onClick={() => setBillToWhatsapp(false)}><span>{!billToWhatsapp ? <Check size={14} /> : null}</span><div><b>Create order only</b><small>Save the job without making a bill.</small></div></button>
        <button type="button" className={billToWhatsapp ? "bill-choice-card selected" : "bill-choice-card"} aria-pressed={billToWhatsapp} onClick={() => setBillToWhatsapp(true)}><span>{billToWhatsapp ? <Check size={14} /> : null}</span><FileText size={17} /><div><b>Create order + share PDF bill</b><small>Make a bill and share it using WhatsApp.</small></div></button>
      </div>
      {billToWhatsapp && <div className="bill-company-saved"><strong>Bill details from Settings</strong>{companyProfile.name && companyProfile.phone && companyProfile.address ? <p>{companyProfile.name} · {companyProfile.phone}<br />{companyProfile.address}</p> : <p>Add your company name, phone, and address once in Settings before creating a PDF bill.</p>}<button type="button" className="text-button" onClick={onOpenSettings}>Open company settings <ArrowRight size={14} /></button></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="wizard-buttons"><button type="button" className="button button-outline" disabled={saving} onClick={() => { setError(""); setStep(1); }}><ArrowLeft size={15} /> Back</button><button type="button" className="button button-primary" disabled={saving} onClick={create}>{saving ? <LoadingText label="Creating order" /> : billToWhatsapp ? <>Create order & bill <ArrowRight size={16} /></> : <>Create order <Check size={16} /></>}</button></div>
    </section>}
  </div>;
}
