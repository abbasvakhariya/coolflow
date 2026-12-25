import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Check, UserRound } from "lucide-react";
import { LoadingText } from "./Loading";

type Customer = { id: string; name: string; email: string; phone: string; address: string; lastService: string };
export type OrderDraft = {
  customerName: string;
  customerPhone: string;
  address: string;
  workItems: { unitNumber: number; service: string }[];
  date: string;
  time: string;
  amount: number;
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

export default function CreateOrderWizard({ customers, saving, onCreate }: {
  customers: Customer[];
  saving: boolean;
  onCreate: (draft: OrderDraft) => Promise<void>;
}) {
  const [step, setStep] = useState(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [unitCount, setUnitCount] = useState(1);
  const [unitServices, setUnitServices] = useState<string[]>([]);
  const [date, setDate] = useState(localDay);
  const [time, setTime] = useState("09:00");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");

  const matchedCustomer = useMemo(() => {
    const digits = normalizePhone(phone);
    const normalizedAddress = normalizeAddress(address);
    if (digits.length < 7 || normalizedAddress.length < 4) return null;
    return customers.find(customer => normalizePhone(customer.phone) === digits
      && normalizeAddress(customer.address) === normalizedAddress) || null;
  }, [customers, phone, address]);

  const goToServices = () => {
    if (name.trim().length < 2) return setError("Enter the client's name.");
    if (normalizePhone(phone).length < 7 || normalizePhone(phone).length > 15) return setError("Enter a valid client phone number.");
    if (address.trim().length < 4) return setError("Enter the service address.");
    setError(""); setStep(2);
  };
  const goToUnits = () => {
    if (!selectedServices.length) return setError("Choose at least one service.");
    const firstService = selectedServices[0];
    setUnitServices(current => Array.from({ length: unitCount }, (_, index) => selectedServices.includes(current[index]) ? current[index] : firstService));
    setError(""); setStep(3);
  };
  const changeUnitCount = (count: number) => {
    const safeCount = Math.max(1, Math.min(30, count || 1));
    setUnitCount(safeCount);
    setUnitServices(current => Array.from({ length: safeCount }, (_, index) => current[index] || selectedServices[0] || ""));
  };
  const create = async () => {
    if (unitServices.length !== unitCount || unitServices.some(service => !selectedServices.includes(service))) {
      setError("Choose a service for each AC unit.");
      return;
    }
    if (!date || !time || amount === "" || !Number.isFinite(Number(amount)) || Number(amount) < 0) {
      setError("Enter the order date, time, and total amount.");
      return;
    }
    setError("");
    try {
      await onCreate({
        customerName: name.trim(),
        customerPhone: phone.trim(),
        address: address.trim(),
        workItems: unitServices.map((service, index) => ({ unitNumber: index + 1, service })),
        date,
        time,
        amount: Number(amount),
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this order.");
    }
  };

  return <div className="create-order-wizard">
    <div className="wizard-progress" aria-label={`Step ${step} of 3`}>
      {[["Client", 1], ["Services", 2], ["AC units", 3]].map(([label, number]) => <div key={number} className={step >= Number(number) ? "wizard-step active" : "wizard-step"}><span>{step > Number(number) ? <Check size={13} /> : number}</span><small>{label}</small></div>)}
    </div>

    {step === 1 && <section className="wizard-section">
      <div className="wizard-section-heading"><span>STEP 1</span><h3>Client details</h3><p>Enter where the AC work will be done.</p></div>
      <label>Client name<input autoFocus value={name} onChange={event => setName(event.target.value)} placeholder="e.g. Abbas Vakhariya" /></label>
      <label>Phone number<input type="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="e.g. +91 98765 43210" /></label>
      <label>Service address<input autoComplete="street-address" value={address} onChange={event => setAddress(event.target.value)} placeholder="Full address for this order" /></label>
      {matchedCustomer && <div className="matched-customer"><UserRound size={16} /><span><strong>Saved client found</strong><small>This order will use {matchedCustomer.name}'s existing client record.</small></span></div>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button button-primary full-button" onClick={goToServices}>Continue to services <ArrowRight size={16} /></button>
    </section>}

    {step === 2 && <section className="wizard-section">
      <div className="wizard-section-heading"><span>STEP 2</span><h3>Choose the services</h3><p>Select every service needed. You’ll assign them to AC units next.</p></div>
      <div className="service-options">{services.map(service => <button key={service.id} type="button" className={selectedServices.includes(service.id) ? "service-option selected" : "service-option"} aria-pressed={selectedServices.includes(service.id)} onClick={() => setSelectedServices(current => current.includes(service.id) ? current.filter(item => item !== service.id) : [...current, service.id])}><span>{selectedServices.includes(service.id) ? <Check size={15} /> : <span />}</span><strong>{service.label}</strong></button>)}</div>
      {selectedServices.includes("relocation") && <p className="wizard-hint">Relocation includes both removing the AC and fitting it at the new place.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="wizard-buttons"><button type="button" className="button button-outline" onClick={() => { setError(""); setStep(1); }}><ArrowLeft size={15} /> Back</button><button type="button" className="button button-primary" onClick={goToUnits}>Continue to AC units <ArrowRight size={16} /></button></div>
    </section>}

    {step === 3 && <section className="wizard-section">
      <div className="wizard-section-heading"><span>STEP 3</span><h3>Assign work to each AC</h3><p>Choose how many units are at this home, then select each unit’s service.</p></div>
      <label>Number of AC units<input type="number" min="1" max="30" value={unitCount} onChange={event => changeUnitCount(Number(event.target.value))} /></label>
      <div className="unit-service-list">{Array.from({ length: unitCount }, (_, index) => <label className="unit-service-row" key={index}><span>AC unit {index + 1}</span><select value={unitServices[index] || selectedServices[0] || ""} onChange={event => setUnitServices(current => current.map((service, itemIndex) => itemIndex === index ? event.target.value : service))}>{selectedServices.map(serviceId => <option key={serviceId} value={serviceId}>{services.find(service => service.id === serviceId)?.label}</option>)}</select></label>)}</div>
      <div className="form-grid"><label>Order date<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label><label>Time<input type="time" value={time} onChange={event => setTime(event.target.value)} /></label></div>
      <label>Total order amount (₹)<input type="number" min="0" step="0.01" value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" /></label>
      <div className="wizard-buttons"><button type="button" className="button button-outline" onClick={() => { setError(""); setStep(2); }}><ArrowLeft size={15} /> Back</button><button type="button" className="button button-primary" disabled={saving} onClick={create}>{saving ? <LoadingText label="Creating order" /> : <>Create order <Check size={16} /></>}</button></div>
      {error && <p className="form-error" role="alert">{error}</p>}
    </section>}
  </div>;
}
