export type InvoiceOrder = {
  id: string;
  orderNumber?: string;
  customer: string;
  customerPhone?: string;
  address: string;
  service: string;
  date: string;
  time: string;
  amount: number;
  companyOrder?: boolean;
  companyName?: string;
  companyAmount?: number;
  commission?: number;
  extraWorkRequests?: { status: "pending" | "approved" | "rejected"; items: { description: string; quantity: number; unitPrice: number }[] }[];
  workItems?: { service: string; quantity?: number; unitPrice?: number; lineTotal?: number }[];
};
export type InvoiceCompany = {
  name: string;
  phone: string;
  address: string;
  gstin?: string;
  invoiceLogo?: string;
  bankDetails?: string;
  paymentQr?: string;
  termsAndConditions?: string;
  digitalSignature?: string;
  whatsappMessage?: string;
};
export type DocumentKind = "invoice" | "quotation";

const money = (value: number) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
const fileSafe = (value: string) => value.replace(/[^a-z0-9-]+/gi, "-").replace(/^-|-$/g, "").slice(0, 50) || "client";
const dateLabel = (value: string) => {
  const parsed = new Date(`${value}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString("en-GB");
};

export async function createInvoiceFile(order: InvoiceOrder, company: InvoiceCompany, documentKind: DocumentKind = "invoice", documentNumber = order.id) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const gold: [number, number, number] = [137, 105, 0];
  const lightGold: [number, number, number] = [255, 235, 155];
  const black: [number, number, number] = [20, 20, 20];
  const gray: [number, number, number] = [244, 244, 244];
  const textScale = 1.4;
  const left = 11;
  const right = 199;
  const width = right - left;
  const documentTitle = documentKind === "quotation" ? "Quotation" : "Invoice";
  const line = (x1: number, y1: number, x2: number, y2: number, color: [number, number, number] = black, weight = 0.25) => {
    doc.setDrawColor(...color); doc.setLineWidth(weight); doc.line(x1, y1, x2, y2);
  };
  const box = (x: number, y: number, w: number, h: number, color: [number, number, number] = black, weight = 0.3) => {
    doc.setDrawColor(...color); doc.setLineWidth(weight); doc.rect(x, y, w, h);
  };
  const addImageFit = (data: string | undefined, x: number, y: number, maxWidth: number, maxHeight: number) => {
    if (!data) return;
    try {
      const image = doc.getImageProperties(data);
      const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
      doc.addImage(data, image.fileType || "JPEG", x + (maxWidth - image.width * scale) / 2, y + (maxHeight - image.height * scale) / 2, image.width * scale, image.height * scale, undefined, "FAST");
    } catch { /* Ignore an unavailable image and keep the document printable. */ }
  };

  // Double frame and the fixed gold ruled paper layout from the reference.
  box(7, 10, 196, 276, [115, 115, 115], 0.55);
  box(left, 14, width, 264, black, 0.65);

  // Header: company details, centered document title, and fixed-size logo area.
  doc.setTextColor(...black); doc.setFont("times", "normal");
  const companyName = company.name.toLocaleUpperCase();
  let companyNameSize = 19 * textScale;
  doc.setFontSize(companyNameSize);
  while (companyNameSize > 14 && doc.getTextWidth(companyName) > 69) {
    companyNameSize -= 0.5;
    doc.setFontSize(companyNameSize);
  }
  doc.text(companyName, 12, 31);
  line(12, 36, 67, 36, black, 0.35);
  doc.setFontSize(10.5 * textScale); doc.text(doc.splitTextToSize(company.address, 64) as string[], 12, 42);
  doc.setFontSize(10 * textScale); doc.text(`Contact Number : ${company.phone}`, 12, 57);
  doc.setTextColor(...gold); doc.setFont("times", "normal"); doc.setFontSize(27 * textScale);
  doc.text(documentTitle, 105, 29, { align: "center" });
  addImageFit(company.invoiceLogo, 148, 15.5, 47, 46);
  if (company.gstin) {
    doc.setTextColor(...black); doc.setFontSize(8 * textScale); doc.text(`GSTIN : ${company.gstin}`, 151, 59, { align: "right" });
  }
  doc.setFillColor(...lightGold); doc.rect(left, 62, width, 1.7, "F");
  line(left, 64, right, 64, black, 0.35);

  // Number and date row.
  const docDate = dateLabel(new Date().toISOString().slice(0, 10));
  doc.setFont("times", "normal"); doc.setFontSize(10.5 * textScale); doc.setTextColor(...black);
  doc.text(`${documentTitle}  NO :  ${String(documentNumber).padStart(2, "0")}`, 12, 73);
  doc.text(`${documentTitle}  Date:   ${docDate}`, 136, 73);
  line(110, 64, 110, 78, black, 0.3);
  doc.setFillColor(...lightGold); doc.rect(left, 76, width, 1.7, "F");
  line(left, 78, right, 78, black, 0.3);

  // Bill to and terms block.
  line(110, 78, 110, 123, black, 0.3);
  doc.setTextColor(...gold); doc.setFont("times", "normal"); doc.setFontSize(11 * textScale); doc.text("BILL TO", 12, 86);
  doc.setTextColor(...black); doc.setFontSize(9.7 * textScale);
  doc.text(`Business Name -  ${order.customer}`, 12, 95);
  const addressLines = doc.splitTextToSize(`Address -  ${order.address}`, 94) as string[];
  doc.text(addressLines.slice(0, 2), 12, 103);
  doc.text(`GSTIN NO : ${company.gstin || ""}`, 12, 117);
  doc.setTextColor(...gold); doc.setFontSize(11 * textScale); doc.text("Terms  and  Conditions", 111, 86);
  doc.setTextColor(...black); doc.setFontSize(9.2 * textScale);
  const terms = (company.termsAndConditions || "").split(/\r?\n/).filter(Boolean);
  let termY = 95;
  terms.slice(0, 6).forEach(term => {
    const termLines = doc.splitTextToSize(term, 85) as string[];
    doc.text(termLines, 111, termY);
    termY += termLines.length * 5.4 + 0.8;
  });
  line(left, 123, right, 123, black, 0.3);

  // Fixed four-column service table with ruled empty rows like the sample.
  const tableTop = 124;
  const headingHeight = 8;
  const rowHeight = 6.8;
  const columns = [left, 80, 110, 165, right];
  doc.setFillColor(...gold); doc.rect(left, tableTop, width, headingHeight, "F");
  doc.setTextColor(255, 255, 255); doc.setFont("times", "normal"); doc.setFontSize(9 * textScale);
  doc.text("DESCRIPTION", 45, tableTop + 5.5, { align: "center" });
  doc.text("QTY", 95, tableTop + 5.5, { align: "center" });
  doc.text("UNIT PRICE", 137.5, tableTop + 5.5, { align: "center" });
  doc.text("TOTAL", 182, tableTop + 5.5, { align: "center" });
  const baseRows = order.companyOrder ? [
    { service: order.companyName ? `${order.companyName} order amount` : "Company order amount", quantity: 1, unitPrice: order.companyAmount || 0, lineTotal: order.companyAmount || 0 },
    ...(order.commission ? [{ service: "Commission", quantity: 1, unitPrice: order.commission, lineTotal: order.commission }] : []),
  ] : order.workItems?.length ? order.workItems.map(item => ({
    service: item.service, quantity: item.quantity || 1, unitPrice: item.unitPrice || 0,
    lineTotal: item.lineTotal ?? (item.quantity || 1) * (item.unitPrice || 0),
  })) : [{ service: order.service, quantity: 1, unitPrice: order.amount, lineTotal: order.amount }];
  const approvedExtraRows = (order.extraWorkRequests || []).filter(request => request.status === "approved").flatMap(request => request.items.map(item => ({ service: item.description, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.quantity * item.unitPrice })));
  const rows = [...baseRows, ...approvedExtraRows];
  const visibleRows = 13;
  for (let index = 0; index < visibleRows; index += 1) {
    const y = tableTop + headingHeight + index * rowHeight;
    if (index % 2 === 0) { doc.setFillColor(...gray); doc.rect(left, y, width, rowHeight, "F"); }
    line(left, y + rowHeight, right, y + rowHeight, [165, 165, 165], 0.18);
    const item = rows[index];
    if (item) {
      doc.setTextColor(...black); doc.setFont("times", "normal"); doc.setFontSize(8.8 * textScale);
      doc.text(doc.splitTextToSize(item.service, 66).slice(0, 1) as string[], 12, y + 4.7);
      doc.text(String(item.quantity), 95, y + 4.7, { align: "center" });
      doc.text(money(item.unitPrice), 160, y + 4.7, { align: "right" });
      doc.text(money(item.lineTotal), 197, y + 4.7, { align: "right" });
    }
  }
  const tableBottom = tableTop + headingHeight + visibleRows * rowHeight;
  for (const x of columns) line(x, tableTop, x, tableBottom, [130, 130, 130], 0.2);
  line(left, tableBottom, right, tableBottom, black, 0.35);

  // Payment information, QR/signature area, and right-aligned summary.
  const bottomTop = tableBottom;
  const summaryLeft = 110;
  line(summaryLeft, bottomTop, summaryLeft, 278, black, 0.3);
  doc.setTextColor(...gold); doc.setFont("times", "normal"); doc.setFontSize(9.3 * textScale);
  doc.text(`Payment Info : ${company.bankDetails || ""}`, 12, bottomTop + 5.5);
  line(left, bottomTop + 7, summaryLeft, bottomTop + 7, black, 0.25);
  addImageFit(company.paymentQr, 14, bottomTop + 9, 35, 35);
  line(50, bottomTop + 7, 50, 278, black, 0.25);
  addImageFit(company.digitalSignature, 51, bottomTop + 9, 57, 35);
  box(left, bottomTop + 7, summaryLeft - left, 278 - (bottomTop + 7), black, 0.25);

  const subtotal = rows.reduce((sum, item) => sum + item.lineTotal, 0);
  const discount = 0;
  const received = 0;
  const netTotal = Math.max(0, subtotal - discount);
  const balance = Math.max(0, netTotal - received);
  const summaryRows = [
    ["SUBTOTAL", money(subtotal)],
    ["DISCOUNT", money(discount)],
    ["SUBTOTAL LESS DISCOUNT", money(netTotal)],
    ["Received  Balance:", money(balance)],
  ];
  const summaryRowHeight = 7.1;
  summaryRows.forEach(([label, value], index) => {
    const y = bottomTop + index * summaryRowHeight;
    line(summaryLeft, y + summaryRowHeight, right, y + summaryRowHeight, [130, 130, 130], 0.2);
    line(165, y, 165, y + summaryRowHeight, [130, 130, 130], 0.2);
    doc.setTextColor(35, 48, 74); doc.setFont("times", "normal"); doc.setFontSize(8.4 * textScale);
    doc.text(label, 162, y + 4.7, { align: "right" });
    doc.text(value, 197, y + 4.7, { align: "right" });
  });
  const grandY = bottomTop + summaryRows.length * summaryRowHeight;
  doc.setFillColor(...lightGold); doc.rect(165, grandY, right - 165, 278 - grandY, "F");
  line(summaryLeft, grandY, right, grandY, black, 0.3);
  line(165, grandY, 165, 278, black, 0.25);
  doc.setTextColor(...gold); doc.setFont("times", "normal"); doc.setFontSize(13 * textScale);
  doc.text("GRAND TOTAL", 162, grandY + 9, { align: "right" });
  doc.setTextColor(...black); doc.setFontSize(11.5 * textScale);
  doc.text(`Rs. ${money(netTotal)}`, 197, grandY + 9, { align: "right" });
  box(left, bottomTop, width, 278 - bottomTop, black, 0.35);

  return new File([doc.output("blob")], `${documentTitle}-${String(documentNumber).padStart(2, "0")}-${fileSafe(order.customer)}.pdf`, { type: "application/pdf" });
}
