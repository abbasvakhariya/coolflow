import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BellRing, Check, ChevronRight, FileText, Image as ImageIcon, LogOut, MessageCircle, Store, Trash2 } from "lucide-react";
import { LoadingText } from "./Loading";

export type InvoiceTheme = "ocean" | "emerald" | "sunset" | "royal" | "slate";
export type BusinessProfile = {
  name: string;
  phone: string;
  address: string;
  gstin: string;
  invoiceTheme: InvoiceTheme;
  invoiceLogo: string;
  bankDetails: string;
  paymentQr: string;
  termsAndConditions: string;
  digitalSignature: string;
  whatsappMessage: string;
  reminderMessage: string;
};

type SettingsTab = "home" | "company" | "pdf" | "messages" | "reminders";
const settingsTabs: { id: Exclude<SettingsTab, "home">; title: string; detail: string; icon: typeof Store }[] = [
  { id: "company", title: "Company details", detail: "Business name, phone, and address", icon: Store },
  { id: "pdf", title: "PDF settings", detail: "Logo, theme, bank details, terms, and signature", icon: FileText },
  { id: "messages", title: "Messages", detail: "The message shared with invoices and quotations", icon: MessageCircle },
  { id: "reminders", title: "Reminders", detail: "The message used for customer reminders", icon: BellRing },
];

async function prepareImage(file: File, maxDimension: number) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error("Choose a PNG, JPG, or WebP image.");
  const imageUrl = URL.createObjectURL(file);
  try {
    const image = new Image(); image.src = imageUrl; await image.decode();
    const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not prepare this image.");
    context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    if (dataUrl.length > 580000) throw new Error("Choose a smaller or simpler image.");
    return dataUrl;
  } finally { URL.revokeObjectURL(imageUrl); }
}

export default function InvoiceSettings({ profile, setProfile, saving, onSave, onSignOut }: {
  profile: BusinessProfile;
  setProfile: React.Dispatch<React.SetStateAction<BusinessProfile>>;
  saving: boolean;
  onSave: (event: React.FormEvent<HTMLFormElement>) => void;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<SettingsTab>("home");
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  const logoInput = useRef<HTMLInputElement>(null);
  const qrInput = useRef<HTMLInputElement>(null);
  const signatureCanvas = useRef<HTMLCanvasElement>(null);
  const drawingSignature = useRef(false);
  const update = (changes: Partial<BusinessProfile>) => setProfile(current => ({ ...current, ...changes }));
  const selectImage = async (file: File | undefined, target: "invoiceLogo" | "paymentQr") => {
    if (!file) return;
    setImageBusy(true); setImageError("");
    try { update({ [target]: await prepareImage(file, 512) }); }
    catch (cause) { setImageError(cause instanceof Error ? cause.message : "Could not load this image."); }
    finally {
      setImageBusy(false);
      if (target === "invoiceLogo" && logoInput.current) logoInput.current.value = "";
      if (target === "paymentQr" && qrInput.current) qrInput.current.value = "";
    }
  };
  useEffect(() => {
    const canvas = signatureCanvas.current;
    if (!canvas || !profile.digitalSignature) return;
    const image = new Image();
    image.onload = () => {
      const context = canvas.getContext("2d");
      if (!context) return;
      context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
      const width = image.naturalWidth * scale; const height = image.naturalHeight * scale;
      context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    };
    image.src = profile.digitalSignature;
  }, [profile.digitalSignature, tab]);
  const signaturePoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * event.currentTarget.width / rect.width, y: (event.clientY - rect.top) * event.currentTarget.height / rect.height };
  };
  const startSignature = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget; const context = canvas.getContext("2d");
    if (!context) return;
    canvas.setPointerCapture(event.pointerId); drawingSignature.current = true;
    const point = signaturePoint(event); context.beginPath(); context.moveTo(point.x, point.y);
  };
  const drawSignature = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingSignature.current) return;
    const context = event.currentTarget.getContext("2d"); if (!context) return;
    const point = signaturePoint(event); context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = "#17264b"; context.lineWidth = 5; context.lineTo(point.x, point.y); context.stroke();
  };
  const finishSignature = () => {
    if (!drawingSignature.current) return;
    drawingSignature.current = false;
    const canvas = signatureCanvas.current;
    if (canvas) update({ digitalSignature: canvas.toDataURL("image/jpeg", 0.9) });
  };
  const clearSignature = () => {
    const canvas = signatureCanvas.current; const context = canvas?.getContext("2d");
    if (canvas && context) { context.clearRect(0, 0, canvas.width, canvas.height); context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
    update({ digitalSignature: "" });
  };
  const current = settingsTabs.find(item => item.id === tab);

  return <section className="panel company-settings-card">
    <div className="panel-heading"><div><h2>{current?.title || "Settings"}</h2><p>{current?.detail || "Choose what you want to update."}</p></div>{tab !== "home" && <button type="button" className="button button-quiet settings-back" onClick={() => { setTab("home"); setImageError(""); }}><ArrowLeft size={15} /> All settings</button>}</div>
    {tab === "home" ? <div className="settings-menu">{settingsTabs.map(({ id, title, detail, icon: Icon }) => <button type="button" className="settings-menu-item" key={id} onClick={() => { setTab(id); setImageError(""); }}><span className="settings-menu-icon"><Icon size={18} /></span><span className="settings-menu-copy"><strong>{title}</strong><small>{detail}</small></span><ChevronRight size={18} /></button>)}<button type="button" className="settings-menu-item settings-signout-item" onClick={() => setConfirmSignOut(true)}><span className="settings-menu-icon"><LogOut size={18} /></span><span className="settings-menu-copy"><strong>Sign out</strong><small>Sign out of your Coolflow account</small></span><ChevronRight size={18} /></button>{confirmSignOut && <div className="settings-signout-confirm" role="alertdialog" aria-labelledby="signout-title" aria-describedby="signout-description"><div><strong id="signout-title">Sign out of Coolflow?</strong><p id="signout-description">You will need to sign in again to access your workspace.</p></div><div><button type="button" className="button button-quiet" onClick={() => setConfirmSignOut(false)}>Cancel</button><button type="button" className="button button-danger" onClick={onSignOut}><LogOut size={15} /> Sign out</button></div></div>}</div> : <form className="company-settings-form" onSubmit={onSave}>
      {tab === "company" && <>
        <label>Company name<input value={profile.name} onChange={event => update({ name: event.target.value })} required minLength={2} maxLength={120} placeholder="Your AC service company" /></label>
        <label>Company phone<input type="tel" autoComplete="tel" value={profile.phone} onChange={event => update({ phone: event.target.value })} required placeholder="+91 98765 43210" /></label>
        <label>Company address<textarea value={profile.address} onChange={event => update({ address: event.target.value })} required minLength={4} maxLength={300} rows={3} placeholder="Business address shown on customer bills" /></label>
        <label>GSTIN number<input value={profile.gstin} onChange={event => update({ gstin: event.target.value })} maxLength={30} placeholder="GSTIN (optional)" /></label>
      </>}
      {tab === "pdf" && <>
        <div className="invoice-setting-group"><div><h3>Company logo</h3><p>Printed in the PDF header. PNG, JPG, or WebP.</p></div><div className="invoice-logo-editor">{profile.invoiceLogo ? <img src={profile.invoiceLogo} alt="Company logo preview" width="76" height="76" loading="lazy" decoding="async" /> : <div className="invoice-logo-placeholder"><ImageIcon size={22} /><span>No logo selected</span></div>}<div className="invoice-logo-actions"><input ref={logoInput} className="photo-source-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void selectImage(event.target.files?.[0], "invoiceLogo")} aria-label="Upload company logo" /><button type="button" className="button button-outline" onClick={() => logoInput.current?.click()} disabled={imageBusy}>{imageBusy ? <LoadingText label="Preparing image" /> : profile.invoiceLogo ? "Replace logo" : "Upload logo"}</button>{profile.invoiceLogo && <button type="button" className="button button-danger" onClick={() => update({ invoiceLogo: "" })}><Trash2 size={15} /> Remove</button>}</div></div></div>
        <label>Payment info<textarea value={profile.bankDetails} onChange={event => update({ bankDetails: event.target.value })} maxLength={1200} rows={3} placeholder="GPay number, bank details, or UPI ID" /></label>
        <div className="invoice-setting-group"><div><h3>Payment QR code</h3><p>Upload the QR image shown beside payment information.</p></div><div className="invoice-logo-editor">{profile.paymentQr ? <img src={profile.paymentQr} alt="Payment QR code preview" width="76" height="76" loading="lazy" decoding="async" /> : <div className="invoice-logo-placeholder"><ImageIcon size={22} /><span>No QR uploaded</span></div>}<div className="invoice-logo-actions"><input ref={qrInput} className="photo-source-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={event => void selectImage(event.target.files?.[0], "paymentQr")} aria-label="Upload payment QR code" /><button type="button" className="button button-outline" onClick={() => qrInput.current?.click()} disabled={imageBusy}>{imageBusy ? <LoadingText label="Preparing image" /> : profile.paymentQr ? "Replace QR code" : "Upload QR code"}</button>{profile.paymentQr && <button type="button" className="button button-danger" onClick={() => update({ paymentQr: "" })}><Trash2 size={15} /> Remove</button>}</div></div></div>
        <label>Terms and conditions<textarea value={profile.termsAndConditions} onChange={event => update({ termsAndConditions: event.target.value })} maxLength={3000} rows={5} placeholder="Payment terms, warranty, validity, and service conditions" /></label>
        <div className="invoice-setting-group"><div><h3>Digital signature</h3><p>Sign with your finger or mouse. Save settings to use it on your PDFs.</p></div><div className="signature-editor"><canvas ref={signatureCanvas} width={600} height={180} className="signature-canvas" aria-label="Draw your digital signature" onPointerDown={startSignature} onPointerMove={drawSignature} onPointerUp={finishSignature} onPointerCancel={finishSignature} /><div className="invoice-logo-actions"><span className="signature-status">{profile.digitalSignature ? "Signature saved in settings" : "Draw your signature above"}</span><button type="button" className="button button-outline" onClick={clearSignature}><Trash2 size={15} /> Clear signature</button></div></div></div>
      </>}
      {tab === "messages" && <label>Invoice and quotation message<textarea value={profile.whatsappMessage} onChange={event => update({ whatsappMessage: event.target.value })} maxLength={1000} rows={5} placeholder="Hello {customer}, your {documentType}..." /><small className="invoice-message-hint">Available: <code>{"{customer}"}</code>, <code>{"{documentType}"}</code>, <code>{"{orderId}"}</code>, <code>{"{amount}"}</code>, <code>{"{company}"}</code></small></label>}
      {tab === "reminders" && <label>Customer reminder message<textarea value={profile.reminderMessage} onChange={event => update({ reminderMessage: event.target.value })} maxLength={1000} rows={5} placeholder="Hello {customer}, your AC service is due..." /><small className="invoice-message-hint">Available: <code>{"{customer}"}</code>, <code>{"{company}"}</code>, <code>{"{lastService}"}</code>, <code>{"{orderId}"}</code>, <code>{"{amount}"}</code></small></label>}
      {imageError && <p className="form-error" role="alert">{imageError}</p>}
      <div className="company-settings-actions"><p>Save {current?.title.toLowerCase()} for future use.</p><button type="submit" className="button button-primary" disabled={saving || imageBusy}>{saving ? <LoadingText label="Saving settings" /> : <><Check size={16} /> Save settings</>}</button></div>
    </form>}
  </section>;
}
