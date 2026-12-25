import { useState } from "react";
import { Download, FileText, MessageCircle, Share2, X } from "lucide-react";
import { LoadingText } from "./Loading";
import { api } from "../lib/api";
import { createInvoiceFile, type DocumentKind, type InvoiceCompany, type InvoiceOrder } from "../lib/invoice";

export default function InvoiceShare({ order, company, documentKind, onClose }: {
  order: InvoiceOrder;
  company: InvoiceCompany;
  documentKind: DocumentKind;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const displayOrderNumber = order.orderNumber || order.id.slice(-2).padStart(2, "0");
  const makeFile = async () => {
    const { number } = await api<{ number: string }>("/api/business/document-number", { method: "POST", body: JSON.stringify({ type: documentKind }) });
    return createInvoiceFile(order, company, documentKind, number);
  };
  const customerWhatsAppNumber = (order.customerPhone || "").replace(/\D/g, "");
  const internationalWhatsAppNumber = customerWhatsAppNumber.length === 10 ? `91${customerWhatsAppNumber}` : customerWhatsAppNumber;
  const billMessage = (company.whatsappMessage ?? "Hello {customer}, please find the service document for Order #{orderId}. Total: {amount}. Thank you.")
    .split("{customer}").join(order.customer)
    .split("{orderId}").join(displayOrderNumber)
    .split("{amount}").join(`INR ${order.amount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`)
    .split("{documentType}").join(documentKind)
    .split("{company}").join(company.name);
  const customerChatUrl = internationalWhatsAppNumber.length >= 7 && internationalWhatsAppNumber.length <= 15
    ? `https://wa.me/${internationalWhatsAppNumber}?text=${encodeURIComponent(billMessage)}` : "";
  const download = async (file?: File) => {
    file ||= await makeFile();
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url; link.download = file.name; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    return file;
  };
  const share = async () => {
    setBusy(true); setMessage("");
    try {
      const file = await makeFile();
      const supportedNavigator = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      const shareData: ShareData = { files: [file], title: `AC service ${documentKind} for ${order.customer}`, text: billMessage };
      if (Boolean(supportedNavigator.canShare?.({ files: [file] }))) {
        await navigator.share(shareData);
        setMessage("Choose WhatsApp and the customer chat, then tap Send to share the PDF and saved message together.");
      } else {
        await download(file);
        setMessage("This browser cannot share PDF files directly. The document was downloaded. Attach it in WhatsApp and tap Send.");
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setMessage(cause instanceof Error ? cause.message : "Could not share the document. Try downloading the PDF.");
    } finally { setBusy(false); }
  };
  const openCustomerChat = async () => {
    if (!customerChatUrl) { setMessage("Add the customer's phone number with its country code to open their WhatsApp chat."); return; }
    window.open(customerChatUrl, "_blank", "noopener,noreferrer");
    setBusy(true); setMessage("");
    try {
      const file = await makeFile();
      await download(file);
      setMessage("WhatsApp opened with the document message. Attach the downloaded PDF, then tap Send.");
    } catch (cause) {
      setMessage(cause instanceof Error ? `WhatsApp opened, but the PDF could not be prepared: ${cause.message}` : "WhatsApp opened, but the PDF could not be prepared.");
    } finally { setBusy(false); }
  };
  const downloadCurrent = async () => {
    setBusy(true); setMessage("");
    try { await download(); }
    catch (cause) { setMessage(cause instanceof Error ? cause.message : "Could not prepare the PDF."); }
    finally { setBusy(false); }
  };

  return <div className="invoice-share-panel">
    <div className="invoice-share-banner"><span>COOLFLOW · SERVICE DOCUMENT</span><h3>Your {documentKind} is ready</h3><p>Order #{displayOrderNumber} for {order.customer}</p></div>
    <div className="invoice-share-summary"><span>{order.customerPhone || "No customer phone saved"}</span><strong>{new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2 }).format(order.amount)}</strong></div>
    <p className="invoice-share-note">Your saved logo, bank details, terms, and signature are included in the PDF. Downloaded names use the document number and client name.</p>
    {message && <p className="invoice-share-message" role="status">{message}</p>}
    <button type="button" className="button button-primary full-button" disabled={busy} onClick={share}>{busy ? <LoadingText label="Preparing PDF" /> : <><Share2 size={15} /> Share {documentKind} PDF and message</>}</button>
    <button type="button" className="button button-outline full-button" disabled={busy || !customerChatUrl} onClick={openCustomerChat}>{busy ? <LoadingText label="Preparing PDF" /> : <><MessageCircle size={16} /> Open customer WhatsApp</>}</button>
    <button type="button" className="button button-outline full-button" disabled={busy} onClick={downloadCurrent}><Download size={15} /> Download {documentKind} PDF</button>
    <button type="button" className="invoice-close-button" onClick={onClose}><X size={15} /> Close</button>
  </div>;
}
