import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, Clock3, FileText, Image as ImageIcon, LayoutDashboard, LogOut, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, Search, Send, Settings2, Snowflake, Sparkles, Trash2, TrendingUp, UserRound, UsersRound, WalletCards, X } from "lucide-react";
import { api } from "../lib/api";
import { DashboardSkeleton, LoadingScreen, LoadingText } from "../components/Loading";
import { compressPhoto } from "../lib/compress-photo";
import BillOrderWizard, { type OrderDraft } from "../components/BillOrderWizard";
import InvoiceShare from "../components/InvoiceShare";
import DocumentPicker from "../components/DocumentPicker";
import InvoiceSettings from "../components/InvoiceSettings";
import CustomerProfile from "../components/CustomerProfile";
import ExtraWorkForm, { ExtraWorkHistory, type ExtraWorkRequest } from "../components/ExtraWorkForm";
import type { DocumentKind } from "../lib/invoice";

type Status = "Open" | "In progress" | "Completed";
type Order = { id: string; orderNumber?: string; customerId: string; customer: string; customerPhone?: string; service: string; workItems?: { unitNumber?: number; service: string; quantity?: number; unitPrice?: number; lineTotal?: number }[]; companyOrder?: boolean; companyName?: string; companyAmount?: number; commission?: number; extraWorkRequests?: ExtraWorkRequest[]; address: string; date: string; time: string; amount: number; status: Status; worker: string; workerId?: string; createdBy: string; beforePhoto?: string; afterPhoto?: string; photo?: string; createdAt?: string | null; acceptedAt?: string | null; completedAt?: string | null; completedOn?: string };
type BusinessProfile = { name: string; phone: string; address: string; gstin: string; invoiceTheme: "ocean" | "emerald" | "sunset" | "royal" | "slate"; invoiceLogo: string; bankDetails: string; paymentQr: string; termsAndConditions: string; digitalSignature: string; whatsappMessage: string; reminderMessage: string };
type Worker = { id: string; name: string; role: string; email: string; phone: string; color: string };
type Customer = { id: string; name: string; email: string; phone: string; address: string; lastService: string };
type Session = { id: string; role: "Owner" | "Worker"; name: string; email: string; title: string };
type Section = "Overview" | "Orders" | "Workers" | "Customers" | "Earnings" | "Settings";
type Modal = "order" | "bill" | "document-picker" | "worker" | "customer" | "edit-order" | "edit-worker" | "edit-customer" | "photo" | "extra-work" | null;
type PushState = "checking" | "unsupported" | "unavailable" | "denied" | "off" | "on";
type OrderSchedule = "today" | "three-days" | "fifteen-days" | "history";
type OwnerOrderCategory = "pending" | "unassigned" | "completed";
type WorkerOrderCategory = "unaccepted" | "accepted";
type OrderDetailLoadState = { orderId: string; state: "loading" | "loaded" | "error"; message?: string };

const today = new Date();
const day = (offset = 0) => { const d = new Date(today); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const dateTimeLabel = (value?: string | null) => value ? new Date(value).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }) : "Not recorded";
const timeLabel = (value: string) => { const [hours, minutes] = value.split(":").map(Number); if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return value; const date = new Date(2000, 0, 1, hours, minutes); return date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }); };
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
const orderTag = (order: Pick<Order, "id" | "orderNumber">) => order.orderNumber || order.id.slice(-2).padStart(2, "0");
function Avatar({ name, color = "blue", small = false }: { name: string; color?: string; small?: boolean }) {
  return <span className={`avatar avatar-${color} ${small ? "avatar-small" : ""}`}>{name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span>;
}
function IconButton({ children, onClick, label }: { children: React.ReactNode; onClick?: () => void; label: string }) { return <button type="button" className="icon-button" onClick={onClick} aria-label={label}>{children}</button>; }
function StatusPill({ status }: { status: Status }) { return <span className={`status status-${status.toLowerCase().replace(" ", "-")}`}><i />{status}</span>; }
function workerWhatsAppUrl(phone: string, order: Order) {
  const number = phone.replace(/\D/g, "");
  const message = `New AC service order #${orderTag(order)}\nService: ${order.service}\nCustomer: ${order.customer}\nAddress: ${order.address}\nDate: ${order.date} at ${timeLabel(order.time)}\nOpen Coolflow to accept: ${window.location.origin}/dashboard?order=${order.id}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
function vapidKeyBytes(value: string): Uint8Array {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  const decoded = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

export default function Index() {
  const navigateTo = useNavigate();
  const location = useLocation();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>({ name: "", phone: "", address: "", gstin: "", invoiceTheme: "ocean", invoiceLogo: "", bankDetails: "GPay Number - 93139 60763", paymentQr: "", termsAndConditions: "1. Advance - 50% Payment & Remaining Payment After Work Completion\n2. Including nitrogen charging in piping", digitalSignature: "", whatsappMessage: "Hello {customer}, please find the service {documentType} for Order #{orderId}. Total: {amount}. Thank you.", reminderMessage: "Hello {customer}, this is {company}. Your AC service is due. Reply to this message to book a convenient time." });
  const [billData, setBillData] = useState<{ order: Order; company: BusinessProfile } | null>(null);
  const role = session?.role || "Owner";
  const worker = session?.name || "";
  const [section, setSection] = useState<Section>("Overview");
  const [calendarDate, setCalendarDate] = useState(day());
  const [modal, setModal] = useState<Modal>(null);
  const [documentKind, setDocumentKind] = useState<DocumentKind>("invoice");
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [orderDetailLoadState, setOrderDetailLoadState] = useState<OrderDetailLoadState | null>(null);
  const [assignWorkerId, setAssignWorkerId] = useState("");
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [orderSchedule, setOrderSchedule] = useState<OrderSchedule>("today");
  const [ownerOrderCategory, setOwnerOrderCategory] = useState<OwnerOrderCategory>("pending");
  const [workerOrderCategory, setWorkerOrderCategory] = useState<WorkerOrderCategory>("unaccepted");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [beforePhoto, setBeforePhoto] = useState("");
  const [afterPhoto, setAfterPhoto] = useState("");
  const [compressingPhoto, setCompressingPhoto] = useState<"before" | "after" | null>(null);
  const [photoMessage, setPhotoMessage] = useState("");
  const beforeCameraInput = useRef<HTMLInputElement>(null);
  const beforeGalleryInput = useRef<HTMLInputElement>(null);
  const afterCameraInput = useRef<HTMLInputElement>(null);
  const orderDetailsRequest = useRef(0);
  const afterGalleryInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [extraWorkSaving, setExtraWorkSaving] = useState(false);
  const [workingOrderId, setWorkingOrderId] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const [pushState, setPushState] = useState<PushState>("checking");
  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim().toLowerCase()), 180);
    return () => window.clearTimeout(timeout);
  }, [search]);
  useEffect(() => {
    let active = true;
    const routedUser = (location.state as { user?: Session } | null)?.user;
    const sessionRequest = routedUser ? Promise.resolve({ user: routedUser }) : api<{ user: Session }>("/api/auth/me");
    sessionRequest.then(async ({ user }) => {
      if (!active) return;
      setSession(user);
      if (user.role === "Owner") {
        void Promise.allSettled([
          api<{ workers: Omit<Worker, "color">[] }>("/api/workers"),
          api<{ customers: Customer[] }>("/api/customers"),
          api<{ profile: BusinessProfile }>("/api/business/profile"),
        ]).then(([workerResult, customerResult, profileResult]) => {
          if (!active) return;
          if (workerResult.status === "fulfilled") setWorkers(workerResult.value.workers.map((item: Omit<Worker, "color">, index: number) => ({ ...item, color: ["peach", "lavender", "mint"][index % 3] })));
          if (customerResult.status === "fulfilled") setCustomers(customerResult.value.customers);
          if (profileResult.status === "fulfilled") setBusinessProfile(profileResult.value.profile);
        });
      }
      const firstPage = await api<{ orders: Order[]; pagination?: { nextCursor: string | null } }>("/api/orders?limit=100");
      if (active) {
        setOrders(firstPage.orders);
        setLoading(false);
      }
      void (async () => {
        let cursor = firstPage.pagination?.nextCursor || null;
        while (active && cursor) {
          const nextPage = await api<{ orders: Order[]; pagination?: { nextCursor: string | null } }>(`/api/orders?limit=100&cursor=${encodeURIComponent(cursor)}`);
          if (!active) break;
          setOrders(current => {
            const known = new Set(current.map(order => order.id));
            return [...current, ...nextPage.orders.filter(order => !known.has(order.id))];
          });
          cursor = nextPage.pagination?.nextCursor || null;
        }
      })().catch(() => undefined);
    }).catch(() => { if (active) navigateTo("/login", { replace: true }); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [location.state, navigateTo]);
  useEffect(() => {
    if (!session) return;
    const rootState = { coolflowRoot: true };
    window.history.replaceState(rootState, "", window.location.pathname);
    window.history.pushState(rootState, "", window.location.pathname);
  }, [session?.id]);
  useEffect(() => { if (notice) { const timeout = window.setTimeout(() => setNotice(""), 4000); return () => window.clearTimeout(timeout); } }, [notice]);
  useEffect(() => {
    if (!session) return;
    let active = true;
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPushState("unsupported");
      return () => { active = false; };
    }
    if (Notification.permission === "denied") {
      setPushState("denied");
      return () => { active = false; };
    }
    api<{ enabled: boolean; publicKey: string }>("/api/push/config").then(async config => {
      if (!config.enabled) { if (active) setPushState("unavailable"); return; }
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription && Notification.permission === "granted") {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidKeyBytes(config.publicKey) as BufferSource,
        });
      }
      if (!subscription) { if (active) setPushState("off"); return; }
      const accountStatus = await api<{ subscribed: boolean }>(`/api/push/status?endpoint=${encodeURIComponent(subscription.endpoint)}`);
      if (!accountStatus.subscribed) {
        await api("/api/push/subscribe", { method: "POST", body: JSON.stringify({ subscription: subscription.toJSON() }) });
      }
      if (active) setPushState("on");
    }).catch(() => { if (active) setPushState("unavailable"); });
    return () => { active = false; };
  }, [session?.id, session?.role]);

  const isOwner = role === "Owner";
  const canViewOrder = (order: Order) => isOwner || order.status === "Open" || order.workerId === session?.id;
  const visibleOrders = useMemo(() => orders.filter(o => canViewOrder(o) && `${o.customer} ${o.service} ${orderTag(o)} ${o.worker}`.toLowerCase().includes(debouncedSearch)), [orders, isOwner, session?.id, debouncedSearch]);
  const relevant = isOwner ? orders : orders.filter(o => o.workerId === session?.id);
  const completed = relevant.filter(o => o.status === "Completed");
  const completedDate = (order: Order) => order.completedOn || order.date;
  const dailyEarnings = completed.filter(o => completedDate(o) === day()).reduce((sum, o) => sum + o.amount, 0);
  const monthlyEarnings = completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).reduce((sum, o) => sum + o.amount, 0);
  const totalEarnings = completed.reduce((sum, o) => sum + o.amount, 0);
  const openCount = orders.filter(o => o.status === "Open").length;
  const inProgressCount = relevant.filter(o => o.status === "In progress").length;
  const completeCount = completed.length;
  const colorFor = (name: string) => workers.find(w => w.name === name)?.color || "blue";
  const refreshOrders = async () => {
    const { orders: latestOrders } = await api<{ orders: Order[] }>("/api/orders?limit=100");
    setOrders(current => {
      const latestIds = new Set(latestOrders.map(order => order.id));
      return [...latestOrders, ...current.filter(order => !latestIds.has(order.id))];
    });
    setSelectedOrder(current => {
      const updated = current && latestOrders.find(order => order.id === current.id);
      return updated ? { ...current!, ...updated } : current;
    });
  };
  const assignOrder = async (order: Order, workerId: string) => {
    if (!workerId) { setNotice("Choose a worker first."); return; }
    setWorkingOrderId(order.id);
    try {
      const { order: assigned } = await api<{ order: Order }>(`/api/orders/${order.id}/assign`, { method: "POST", body: JSON.stringify({ workerId }) });
      setOrders(current => current.map(item => item.id === assigned.id ? assigned : item));
      setSelectedOrder(assigned);
      setAssignWorkerId("");
      setNotice(`${assigned.worker} was assigned to this order.`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not assign this order.");
    } finally { setWorkingOrderId(null); }
  };
  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshOrders().catch(() => undefined);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [session?.id]);
  const updateOrder = async (id: string, changes: Partial<Order>): Promise<boolean> => {
    const original = changes.status === "Completed" ? null : orders.find(item => item.id === id) || null;
    if (original && session) {
      const optimistic = { ...original, status: "In progress" as const, workerId: session.id, worker: session.name, acceptedAt: new Date().toISOString() };
      setOrders(current => current.map(item => item.id === id ? optimistic : item));
      setSelectedOrder(optimistic);
    }
    setWorkingOrderId(id);
    try {
      const path = changes.status === "Completed" ? `/api/orders/${id}/complete` : `/api/orders/${id}/accept`;
      const body = changes.status === "Completed" ? { beforePhoto: changes.beforePhoto, afterPhoto: changes.afterPhoto, completedOn: day() } : {};
      const { order } = await api<{ order: Order }>(path, { method: "POST", body: JSON.stringify(body) });
      setOrders(current => current.map(item => item.id === id ? order : item));
      setSelectedOrder(order);
      setNotice(changes.status === "Completed" ? "Job completed and photo saved." : "Order accepted and added to your jobs.");
      return true;
    } catch (e) {
      if (original) {
        setOrders(current => current.map(item => item.id === id ? original : item));
        setSelectedOrder(current => current?.id === id ? original : current);
      }
      const message = e instanceof Error ? e.message : "Could not update this order.";
      setNotice(message);
      if (changes.status === "Completed") setPhotoMessage(message);
      return false;
    }
    finally { setWorkingOrderId(null); }
  };
  const submitExtraWork = async (value: { reason: string; items: { description: string; quantity: number; unitPrice: number }[]; customerApprovalName: string; customerConfirmed: boolean }) => {
    if (!selectedOrder) return;
    setExtraWorkSaving(true);
    try {
      const { order } = await api<{ order: Order }>(`/api/orders/${selectedOrder.id}/extra-work`, { method: "POST", body: JSON.stringify(value) });
      setOrders(current => current.map(item => item.id === order.id ? order : item));
      setSelectedOrder(order);
      setModal("photo");
      setNotice("Extra work sent to the owner. The order total will update after approval.");
    } finally { setExtraWorkSaving(false); }
  };
  const reviewExtraWork = async (requestId: string, approve: boolean) => {
    if (!selectedOrder) return;
    setExtraWorkSaving(true);
    try {
      const { order } = await api<{ order: Order }>(`/api/orders/${selectedOrder.id}/extra-work/${requestId}/review`, { method: "POST", body: JSON.stringify({ approve }) });
      setOrders(current => current.map(item => item.id === order.id ? order : item));
      setSelectedOrder(order);
      setNotice(approve ? "Extra work approved and added to the order total." : "Extra work declined.");
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Could not review this request."); }
    finally { setExtraWorkSaving(false); }
  };
  const closeModal = () => {
    window.history.replaceState({ coolflowSection: section }, "", window.location.pathname);
    setModal(null); setSelectedOrder(null); setEditingWorker(null); setEditingCustomer(null); setBeforePhoto(""); setAfterPhoto(""); setCompressingPhoto(null); setPhotoMessage(""); setFormError("");
  };
  const openModal = (value: Exclude<Modal, null>) => {
    if (!isOwner && (value === "order" || value === "document-picker" || value === "bill")) return;
    window.history.pushState({ coolflowModal: true }, "", window.location.pathname);
    setFormError(""); setModal(value);
  };
  const openDocumentPicker = (kind: DocumentKind) => {
    setQuickActionsOpen(false);
    if (!isOwner) return;
    setDocumentKind(kind);
    if (!orders.length) { setNotice("Create an order first, then you can make an invoice or quotation."); return; }
    openModal("document-picker");
  };
  const openOrderModal = (order: Order) => {
    const requestId = ++orderDetailsRequest.current;
    setSelectedOrder(order); setAssignWorkerId(""); openModal("photo");
    setOrderDetailLoadState({ orderId: order.id, state: "loading" });
    api<{ order: Order }>(`/api/orders/${order.id}`).then(({ order: details }) => {
      if (orderDetailsRequest.current !== requestId) return;
      setSelectedOrder(current => current?.id === details.id ? details : current);
      setOrderDetailLoadState({ orderId: details.id, state: "loaded" });
    }).catch(cause => {
      if (orderDetailsRequest.current !== requestId) return;
      setOrderDetailLoadState({ orderId: order.id, state: "error", message: cause instanceof Error ? cause.message : "Could not load order details." });
    });
  };
  useEffect(() => {
    if (loading || !orders.length) return;
    const orderId = new URLSearchParams(window.location.search).get("order");
    if (!orderId) return;
    const order = orders.find(item => item.id === orderId);
    const url = new URL(window.location.href);
    url.searchParams.delete("order");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    if (order) openOrderModal(order);
  }, [loading, orders]);
  const openOrderEditor = (order: Order) => {
    window.history.replaceState({ coolflowModal: true }, "", window.location.pathname);
    setFormError(""); setSelectedOrder(order); setModal("edit-order");
  };
  const openWorkerEditor = (item: Worker) => { setEditingWorker(item); openModal("edit-worker"); };
  const openCustomerEditor = (item: Customer) => { setEditingCustomer(item); openModal("edit-customer"); };
  const openCustomerProfile = (item: Customer) => {
    window.history.pushState({ coolflowSection: "Customers", coolflowCustomerId: item.id }, "", window.location.pathname);
    setSection("Customers"); setSelectedCustomerId(item.id); setSearch("");
  };
  const navigate = (value: Section) => {
    if (value === section) return;
    window.history.pushState({ coolflowSection: value }, "", window.location.pathname);
    setSection(value); setSelectedCustomerId(null); setSearch("");
  };
  useEffect(() => {
    if (!session) return;
    const onPopState = (event: PopStateEvent) => {
      if (modal) {
        setModal(null); setSelectedOrder(null); setEditingWorker(null); setEditingCustomer(null); setBeforePhoto(""); setAfterPhoto(""); setCompressingPhoto(null); setPhotoMessage(""); setFormError("");
      }
      const historyState = event.state as { coolflowRoot?: boolean; coolflowSection?: Section; coolflowCustomerId?: string } | null;
      if (historyState?.coolflowCustomerId) {
        setSection("Customers"); setSelectedCustomerId(historyState.coolflowCustomerId); setSearch("");
      } else if (historyState?.coolflowSection) {
        setSelectedCustomerId(null);
        setSection(historyState.coolflowSection); setSearch("");
      } else {
        setSelectedCustomerId(null);
        setSection("Overview"); setSearch("");
        window.history.pushState({ coolflowRoot: true }, "", window.location.pathname);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [session?.id, modal]);
  const deleteOrder = async (order: Order) => {
    if (!window.confirm(`Delete order #${orderTag(order)} for ${order.customer}?`)) return;
    try {
      await api(`/api/orders/${order.id}`, { method: "DELETE" });
      setOrders(current => current.filter(item => item.id !== order.id));
      closeModal(); setNotice("Order deleted.");
    } catch (e) { const message = e instanceof Error ? e.message : "Could not delete order."; setNotice(message); setFormError(message); }
  };
  const deleteWorker = async (item: Worker) => {
    if (!window.confirm(`Delete ${item.name}? Any active orders will become open again.`)) return;
    try {
      await api(`/api/workers/${item.id}`, { method: "DELETE" });
      setWorkers(current => current.filter(workerItem => workerItem.id !== item.id));
      setOrders(current => current.map(order => order.workerId === item.id && order.status === "In progress" ? { ...order, worker: "", workerId: "", status: "Open" } : order));
      setNotice(`${item.name} was deleted. Their active orders are open again.`);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not delete worker."); }
  };
  const deleteCustomer = async (item: Customer) => {
    if (!window.confirm(`Delete ${item.name}? Existing orders will keep their saved customer details.`)) return;
    try {
      await api(`/api/customers/${item.id}`, { method: "DELETE" });
      setCustomers(current => current.filter(customer => customer.id !== item.id));
      setSelectedCustomerId(null);
      setNotice(`${item.name} was deleted.`);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not delete customer."); }
  };
  const sendCustomerPdf = (order: Order) => {
    setDocumentKind("invoice");
    setBillData({ order, company: businessProfile });
    setModal("bill");
  };
  const remind = async () => {
    setReminding(true);
    try { const result = await api<{ sent: number }>("/api/reminders", { method: "POST", body: "{}" }); setNotice(`AC service reminder sent to ${result.sent} customers.`); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Could not send reminders."); }
    finally { setReminding(false); }
  };
  const createOrder = async (draft: OrderDraft) => {
    setSaving(true); setFormError("");
    try {
      const company = businessProfile;
      if (draft.billToWhatsapp && (!company.name || !company.phone || !company.address)) throw new Error("Add your company details in Settings before creating a PDF bill.");
      const { order, customer } = await api<{ order: Order; customer: Customer }>("/api/orders", { method: "POST", body: JSON.stringify({ customerName: draft.customerName, customerPhone: draft.customerPhone, address: draft.address, workItems: draft.workItems, date: draft.date, time: draft.time, companyOrder: draft.companyOrder, companyName: draft.companyName, companyAmount: draft.companyAmount, commission: draft.commission }) });
      setOrders(current => [order, ...current]);
      setCustomers(current => {
        const existing = current.some(item => item.id === customer.id);
        return existing
          ? current.map(item => item.id === customer.id ? { ...item, ...customer } : item)
          : [...current, customer];
      });
      if (draft.billToWhatsapp) {
        setDocumentKind("invoice");
        setBillData({ order, company });
        setNotice("Order created. Your PDF bill is ready to share.");
        setModal("bill");
      } else {
        setNotice("Order created and available to your team.");
        closeModal();
      }
    } catch (cause) {
      throw new Error(cause instanceof Error ? cause.message : "Could not create this order.");
    } finally { setSaving(false); }
  };
  const saveBusinessSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true);
    try {
      const { profile } = await api<{ profile: BusinessProfile }>("/api/business/profile", { method: "PUT", body: JSON.stringify(businessProfile) });
      setBusinessProfile(profile);
      setNotice("Company bill details saved.");
    } catch (cause) { setNotice(cause instanceof Error ? cause.message : "Could not save company details."); }
    finally { setSaving(false); }
  };
  const signOut = async () => {
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
      navigateTo("/login", { replace: true });
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Could not sign out. Please try again.");
    }
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); setSaving(true);
    try {
      const orderBody = JSON.stringify({ customerId: form.get("customerId"), service: form.get("service"), date: form.get("date"), time: form.get("time"), amount: Number(form.get("amount")), companyOrder: form.get("companyOrder") === "true", companyName: form.get("companyName"), companyAmount: Number(form.get("companyAmount")), commission: Number(form.get("commission")) });
      if (modal === "order" || modal === "edit-order") {
        const editing = modal === "edit-order";
        if (editing && !selectedOrder) return;
        const { order } = await api<{ order: Order }>(editing ? `/api/orders/${selectedOrder!.id}` : "/api/orders", { method: editing ? "PUT" : "POST", body: orderBody });
        setOrders(current => editing ? current.map(item => item.id === order.id ? order : item) : [order, ...current]);
        setNotice(editing ? "Order updated." : "Order created and available to your team.");
      } else if (modal === "worker" || modal === "edit-worker") {
        const editing = modal === "edit-worker";
        if (editing && !editingWorker) return;
        const workerBody = JSON.stringify({ name: form.get("name"), title: form.get("role"), email: form.get("email"), phone: form.get("phone"), password: form.get("password") });
        const { worker: savedWorker } = await api<{ worker: Omit<Worker, "color"> }>(editing ? `/api/workers/${editingWorker!.id}` : "/api/workers", { method: editing ? "PUT" : "POST", body: workerBody });
        if (editing) {
          setWorkers(current => current.map(item => item.id === savedWorker.id ? { ...savedWorker, color: item.color } : item));
          setOrders(current => current.map(order => order.workerId === savedWorker.id ? { ...order, worker: savedWorker.name } : order));
          setNotice(`${savedWorker.name} was updated.`);
        } else {
          setWorkers(current => [...current, { ...savedWorker, color: ["peach", "lavender", "mint"][current.length % 3] }]);
          setNotice(`${savedWorker.name} was added to your team.`);
        }
      } else if (modal === "customer" || modal === "edit-customer") {
        const editing = modal === "edit-customer";
        if (editing && !editingCustomer) return;
        const customerBody = JSON.stringify({ name: form.get("name"), email: form.get("email"), phone: form.get("phone"), address: form.get("address") });
        const { customer } = await api<{ customer: Customer }>(editing ? `/api/customers/${editingCustomer!.id}` : "/api/customers", { method: editing ? "PUT" : "POST", body: customerBody });
        if (editing) {
          setCustomers(current => current.map(item => item.id === customer.id ? { ...customer, lastService: item.lastService } : item));
          setNotice(`${customer.name} was updated.`);
        } else {
          setCustomers(current => [...current, customer]); setNotice(`${customer.name} was added to your customers.`);
        }
      } else if (modal === "photo" && selectedOrder && beforePhoto && afterPhoto) {
        if (await updateOrder(selectedOrder.id, { status: "Completed", beforePhoto, afterPhoto, photo: afterPhoto })) closeModal();
        return;
      }
      closeModal();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Could not save changes.";
      setNotice(message); setFormError(message);
    } finally { setSaving(false); }
  };
  const handlePhoto = async (event: React.ChangeEvent<HTMLInputElement>, kind: "before" | "after") => {
    const file = event.target.files?.[0]; if (!file) return;
    setCompressingPhoto(kind); setPhotoMessage("");
    try {
      const compressed = await compressPhoto(file);
      if (kind === "before") setBeforePhoto(compressed); else setAfterPhoto(compressed);
      const reducedTo = Math.max(1, Math.round((compressed.length * 3 / 4) / 1024));
      setPhotoMessage(`${kind === "before" ? "Before" : "After"} photo prepared (${reducedTo} KB).`);
      event.target.value = "";
    } catch (e) { setPhotoMessage(e instanceof Error ? e.message : "Could not prepare the photo."); event.target.value = ""; }
    finally { setCompressingPhoto(null); }
  };
  const title = section === "Overview" ? worker : section;
  const subtitle = "";
  const nav = [{ label: "Overview" as Section, icon: LayoutDashboard }, { label: "Orders" as Section, icon: ClipboardList }, ...(isOwner ? [{ label: "Workers" as Section, icon: UsersRound }, { label: "Customers" as Section, icon: UserRound }] : []), { label: "Earnings" as Section, icon: WalletCards }, ...(isOwner ? [{ label: "Settings" as Section, icon: Settings2 }] : [])];
  const mobileNav = nav.filter(item => item.label !== "Settings" && item.label !== "Earnings");
  const weekStart = new Date(); weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, index) => { const date = new Date(weekStart); date.setDate(weekStart.getDate() + index); return { label: date.toLocaleDateString("en-US", { weekday: "short" }), day: date.getDate(), value: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`, today: date.toDateString() === new Date().toDateString() }; });
  const orderList = section === "Overview"
    ? visibleOrders.filter(order => order.date === calendarDate && (isOwner || order.workerId === session?.id)).sort((a, b) => a.time.localeCompare(b.time))
    : visibleOrders.filter(order => {
        if (isOwner) {
          if (ownerOrderCategory === "pending") {
            if (order.status !== "In progress" || !order.workerId) return false;
            if (orderSchedule === "today") return order.date === day();
            if (orderSchedule === "three-days") return order.date > day() && order.date <= day(3);
            return order.date >= day() && order.date <= day(14);
          }
          if (ownerOrderCategory === "unassigned") return order.status === "Open" && !order.workerId;
          return order.status === "Completed";
        }
        if (orderSchedule === "history") return order.status !== "Open" && order.workerId === session?.id;
        const inSelectedSchedule = orderSchedule === "today"
          ? order.date === day()
          : orderSchedule === "three-days"
            ? order.date > day() && order.date <= day(3)
            : orderSchedule === "fifteen-days"
              ? order.date >= day() && order.date <= day(14)
              : order.status === "Completed" || order.date < day();
        if (!inSelectedSchedule) return false;
        return workerOrderCategory === "unaccepted"
          ? order.status === "Open"
          : order.workerId === session?.id;
      }).sort((a, b) => isOwner && ownerOrderCategory === "completed" || !isOwner && orderSchedule === "history"
        ? (b.completedAt || b.date).localeCompare(a.completedAt || a.date) || b.time.localeCompare(a.time)
        : a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

  const orderEmptyMessage = section === "Overview" ? `No orders scheduled for ${calendarDate === day() ? "today" : dateLabel(calendarDate)}.` : isOwner ? ownerOrderCategory === "pending" ? "No assigned pending orders in this date range." : ownerOrderCategory === "unassigned" ? "No unassigned orders." : "No completed orders yet." : orderSchedule === "history" ? "No order history yet. Completed and past scheduled orders will appear here." : orderSchedule === "today" ? "No work scheduled for today." : orderSchedule === "three-days" ? "No upcoming work in the next three days." : "No work scheduled in the next 15 days.";

  if (loading) return <DashboardSkeleton />;
  if (!session) return null;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Snowflake size={23} strokeWidth={2.2} /></span><span>cool<span className="brand-accent">flow</span><small>SERVICE MANAGEMENT</small></span></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">{nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "Orders" && openCount > 0 && <em>{openCount}</em>}</button>)}</nav>
      <div className="side-bottom"><div className="side-profile"><Avatar name={worker} color="peach" /><span><strong>{worker}</strong><small>{isOwner ? "Business owner" : session?.title || "Technician"}</small></span></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{section === "Overview" ? worker : section}</strong></div><div className="top-actions"><span className="demo-label"><i /> Live workspace</span><Avatar name={worker} color="peach" small /><IconButton label="Earnings" onClick={() => navigate("Earnings")}><WalletCards size={18} /></IconButton>{isOwner && <IconButton label="Settings" onClick={() => navigate("Settings")}><Settings2 size={18} /></IconButton>}{!isOwner && <button type="button" className="sign-out-button" onClick={() => void signOut()} aria-label="Sign out"><LogOut size={16} /><span>Sign out</span></button>}</div></header>
      <div className="content" key={section}>
        <div className={`page-heading ${isOwner && section === "Orders" ? "owner-orders-heading" : ""}`}><div><div className="eyebrow"><span /> {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div><div className="heading-actions">{isOwner && section !== "Settings" && <button className="button button-primary" onClick={() => { if (section === "Workers") openModal("worker"); else if (section === "Customers") openModal("customer"); else openModal("order"); }}><Plus size={17} /> {section === "Workers" ? "Add worker" : section === "Customers" ? "Add customer" : "Create order"}</button>}{isOwner && section === "Orders" && <div className="owner-order-categories" role="group" aria-label="Filter owner orders"><button type="button" className={`owner-order-category ${ownerOrderCategory === "pending" ? "active" : ""}`} aria-pressed={ownerOrderCategory === "pending"} onClick={() => setOwnerOrderCategory("pending")}>Pending order <span>{visibleOrders.filter(order => order.status === "In progress" && Boolean(order.workerId)).length}</span></button><button type="button" className={`owner-order-category ${ownerOrderCategory === "unassigned" ? "active" : ""}`} aria-pressed={ownerOrderCategory === "unassigned"} onClick={() => setOwnerOrderCategory("unassigned")}>Not assigned <span>{visibleOrders.filter(order => order.status === "Open" && !order.workerId).length}</span></button><button type="button" className={`owner-order-category ${ownerOrderCategory === "completed" ? "active" : ""}`} aria-pressed={ownerOrderCategory === "completed"} onClick={() => setOwnerOrderCategory("completed")}>Completed order <span>{visibleOrders.filter(order => order.status === "Completed").length}</span></button></div>}</div></div>
        {section === "Overview" && <div className="mobile-week-strip" role="group" aria-label="Choose a date">{weekDays.map(item => <button type="button" key={item.value} className={`${item.today ? "today " : ""}${calendarDate === item.value ? "selected" : ""}`} aria-pressed={calendarDate === item.value} onClick={() => setCalendarDate(item.value)}><span>{item.label}</span><strong>{item.day}</strong></button>)}</div>}
        {section === "Overview" && <>
          <div className="stats-grid overview-stats-grid">
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-blue"><ClipboardList size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">{isOwner ? "Total orders" : "My orders"}</span><div className="stat-value">{relevant.length.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> All time</span> <span>across your workspace</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-orange"><Clock3 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">In progress</span><div className="stat-value">{inProgressCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="orange-text">● Active</span> <span>jobs being worked on</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Completed</span><div className="stat-value">{completeCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive">✓ All done</span> <span>jobs completed</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-purple"><CircleDollarSign size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> Completed</span> <span>jobs today</span></div></div>
          </div>
        </>}
        {(section === "Overview" || section === "Orders") && <div className={`dashboard-grid ${section === "Orders" ? "single-grid" : ""}`}><section className="panel orders-panel"><div className="panel-heading"><div><h2>{section === "Overview" ? calendarDate === day() ? "Orders for today" : `Orders for ${dateLabel(calendarDate)}` : isOwner ? ownerOrderCategory === "pending" ? "Pending orders" : ownerOrderCategory === "unassigned" ? "Not assigned" : "Completed orders" : orderSchedule === "today" ? "Orders for today" : orderSchedule === "three-days" ? "Upcoming 3 days" : orderSchedule === "fifteen-days" ? "Next 15 days" : "Order history"}</h2><p>{section === "Overview" ? `Orders scheduled for ${dateLabel(calendarDate)}.` : isOwner ? ownerOrderCategory === "pending" ? "Assigned work that is not complete yet." : ownerOrderCategory === "unassigned" ? "Open orders waiting for a worker." : "Jobs completed by your team." : orderSchedule === "today" ? "Work scheduled for today." : orderSchedule === "three-days" ? "Upcoming work for the next three days." : orderSchedule === "fifteen-days" ? "All work scheduled for the next 15 days." : "Completed jobs and past scheduled work."}</p></div>{section === "Overview" ? <button className="text-button" onClick={() => navigate("Orders")}>View all <ArrowRight size={15} /></button> : <div className="order-controls"><div className="search-wrap"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search orders" aria-label="Search orders" /></div></div>}</div>{section === "Orders" && (!isOwner || ownerOrderCategory === "pending") && <div className="order-schedule-tabs" role="group" aria-label="Filter orders by scheduled date"><button type="button" className={`order-schedule-tab ${orderSchedule === "today" ? "active" : ""}`} aria-pressed={orderSchedule === "today"} onClick={() => setOrderSchedule("today")}>Today <span>{visibleOrders.filter(order => order.date === day() && (!isOwner || order.status === "In progress" && Boolean(order.workerId))).length}</span></button><button type="button" className={`order-schedule-tab ${orderSchedule === "three-days" ? "active" : ""}`} aria-pressed={orderSchedule === "three-days"} onClick={() => setOrderSchedule("three-days")}>Next 3 days <span>{visibleOrders.filter(order => order.date > day() && order.date <= day(3) && (!isOwner || order.status === "In progress" && Boolean(order.workerId))).length}</span></button><button type="button" className={`order-schedule-tab ${orderSchedule === "fifteen-days" ? "active" : ""}`} aria-pressed={orderSchedule === "fifteen-days"} onClick={() => setOrderSchedule("fifteen-days")}>Next 15 days <span>{visibleOrders.filter(order => order.date >= day() && order.date <= day(14) && (!isOwner || order.status === "In progress" && Boolean(order.workerId))).length}</span></button>{!isOwner && <button type="button" className={`order-schedule-tab ${orderSchedule === "history" ? "active" : ""}`} aria-pressed={orderSchedule === "history"} onClick={() => setOrderSchedule("history")}>History <span>{visibleOrders.filter(order => order.status === "Completed" || order.date < day()).length}</span></button>}</div>}
{section === "Orders" && !isOwner && <div className="worker-order-categories" role="group" aria-label="Filter your orders"><button type="button" className={`worker-order-category ${workerOrderCategory === "unaccepted" ? "active" : ""}`} aria-pressed={workerOrderCategory === "unaccepted"} onClick={() => setWorkerOrderCategory("unaccepted")}>Unaccepted orders <span>{visibleOrders.filter(order => order.status === "Open" && (orderSchedule === "today" ? order.date === day() : orderSchedule === "three-days" ? order.date > day() && order.date <= day(3) : orderSchedule === "fifteen-days" ? order.date >= day() && order.date <= day(14) : order.date < day())).length}</span></button><button type="button" className={`worker-order-category ${workerOrderCategory === "accepted" ? "active" : ""}`} aria-pressed={workerOrderCategory === "accepted"} onClick={() => setWorkerOrderCategory("accepted")}>My accepted orders <span>{visibleOrders.filter(order => order.workerId === session?.id && (orderSchedule === "today" ? order.date === day() : orderSchedule === "three-days" ? order.date > day() && order.date <= day(3) : orderSchedule === "fifteen-days" ? order.date >= day() && order.date <= day(14) : order.status === "Completed" || order.date < day())).length}</span></button></div>}
<div className="table-scroll"><table><thead><tr><th>ORDER / CUSTOMER</th><th>SERVICE</th><th>DATE</th><th>STATUS</th><th>ASSIGNED TO</th><th></th></tr></thead><tbody>{orderList.map(order => <tr key={order.id}><td><div className="customer-cell"><Avatar name={order.customer} color={colorFor(order.customer) === "blue" ? ["peach", "mint", "lavender"][Number(orderTag(order)) % 3] : colorFor(order.customer)} small /><span><strong>{order.customer}</strong><small>#{orderTag(order)}</small></span></div></td><td><strong className="service-name">{order.service}</strong><small className="cell-sub">{order.address}</small></td><td><strong className="service-name">{order.date === day() ? "Today" : dateLabel(order.date)}</strong><small className="cell-sub">{timeLabel(order.time)}</small></td><td><StatusPill status={order.status} /></td><td>{order.worker ? <div className="assignee"><Avatar name={order.worker} color={colorFor(order.worker)} small /><span>{order.worker.split(" ")[0]} {order.worker.split(" ")[1]?.[0]}.</span></div> : <span className="unassigned">Unassigned</span>}</td><td><button className={!isOwner && order.status !== "Completed" || isOwner && order.status === "Open" && !order.workerId ? "table-action" : "row-action"} onClick={() => { openOrderModal(order); }} aria-label={`View order ${orderTag(order)}`}>{!isOwner && order.status === "Open" ? "Accept" : !isOwner && order.status === "In progress" ? "Complete" : isOwner && order.status === "Open" && !order.workerId ? "Assign" : <MoreHorizontal size={18} />}</button></td></tr>)}</tbody></table>{orderList.length === 0 && <div className="empty-state">{orderEmptyMessage}</div>}</div><div className="mobile-order-list">{orderList.length ? orderList.map(order => <article className="mobile-order-card" key={`mobile-${order.id}`}><div className="mobile-order-head"><div className="mobile-order-customer"><Avatar name={order.customer} color={colorFor(order.customer) === "blue" ? "peach" : colorFor(order.customer)} /><span><strong>{order.customer}</strong><small>Order #{orderTag(order)}</small></span></div><StatusPill status={order.status} /></div><div className="mobile-order-service"><strong>{order.service}</strong><span><MapPin size={13} /> {order.address}</span></div><div className="mobile-order-meta"><span><CalendarDays size={14} /> {order.date === day() ? "Today" : dateLabel(order.date)} at {timeLabel(order.time)}</span><span>{order.worker ? <><UsersRound size={14} /> {order.worker}</> : <><UsersRound size={14} /> Unassigned</>}</span></div><div className="mobile-order-footer"><strong>{money(order.amount)}</strong><button className="mobile-order-action" onClick={() => { openOrderModal(order); }}>{!isOwner && order.status === "Open" ? "Accept job" : !isOwner && order.status === "In progress" ? "Complete job" : isOwner && order.status === "Open" && !order.workerId ? "Assign worker" : "View details"}<ArrowRight size={15} /></button></div></article>) : <div className="empty-state">{orderEmptyMessage}</div>}</div></section>
          {section === "Overview" && <aside className="right-column"><section className="team-strip"><div><div className="team-icon"><UsersRound size={18} /></div><strong>{isOwner ? "Your team" : "Ready for your next job?"}</strong><p>{isOwner ? `${workers.length} people keeping things cool` : `${openCount} open ${openCount === 1 ? "order" : "orders"} available`}</p></div>{isOwner ? <button onClick={() => navigate("Workers")} aria-label="View team"><ArrowRight size={17} /></button> : <button onClick={() => navigate("Orders")} aria-label="View orders"><ArrowRight size={17} /></button>}</section></aside>}
        </div>}
{section === "Workers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Meet your team</h2><p>The people behind great service.</p></div><span className="count-pill">{workers.length} workers</span></div><div className="people-list">{workers.map(w => <div className="person-row" key={w.id}><Avatar name={w.name} color={w.color} /><div><strong>{w.name}</strong><small>{w.role}</small><small>{w.email}</small><small>{w.phone || "No phone added"}</small></div><span className="person-meta">{orders.filter(o => o.workerId === w.id && o.status === "In progress").length} active jobs</span><span className="availability"><i /> On the team</span><div className="person-actions"><button type="button" onClick={() => openWorkerEditor(w)} aria-label={`Edit ${w.name}`}><Pencil size={15} /></button><button type="button" onClick={() => deleteWorker(w)} aria-label={`Delete ${w.name}`}><Trash2 size={15} /></button></div></div>)}</div></section>}
{section === "Customers" && isOwner && (() => { const profileCustomer = customers.find(item => item.id === selectedCustomerId); if (profileCustomer) { const profileOrders = orders.filter(order => order.customerId === profileCustomer.id).sort((a, b) => (b.completedAt || b.date).localeCompare(a.completedAt || a.date) || b.time.localeCompare(a.time)); return <CustomerProfile customer={profileCustomer} orders={profileOrders} reminderMessage={businessProfile.reminderMessage} companyName={businessProfile.name} onBack={() => window.history.back()} onEdit={() => openCustomerEditor(profileCustomer)} onDelete={() => void deleteCustomer(profileCustomer)} onSendPdf={item => { const fullOrder = orders.find(order => order.id === item.id); if (fullOrder) sendCustomerPdf(fullOrder); }} onNotice={setNotice} />; } return <section className="panel list-panel"><div className="panel-heading"><div><h2>Customer directory</h2><p>Customer details, service history, and follow-up actions in one place.</p></div><span className="count-pill">{customers.length} clients</span></div><div className="people-list customer-directory-list">{customers.map((customer, index) => <div className="person-row customer-person-row" role="button" tabIndex={0} key={customer.id} onClick={() => openCustomerProfile(customer)} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openCustomerProfile(customer); } }}><Avatar name={customer.name} color={["peach", "mint", "lavender"][index % 3]} /><div><strong>{customer.name}</strong><small>{customer.email || "No email added"}</small><small>{customer.phone || "No phone added"}</small></div><span className="person-meta"><MapPin size={14} /> {customer.address}</span><span className="last-service">Last service: {customer.lastService}</span><span className="customer-open-hint">Open profile <ArrowRight size={14} /></span><div className="person-actions"><button type="button" onClick={event => { event.stopPropagation(); openCustomerEditor(customer); }} aria-label={`Edit ${customer.name}`}><Pencil size={15} /></button><button type="button" onClick={event => { event.stopPropagation(); void deleteCustomer(customer); }} aria-label={`Delete ${customer.name}`}><Trash2 size={15} /></button></div></div>)}</div>{customers.length === 0 && <div className="empty-state">Add a customer to keep their orders and contact details together.</div>}</section>; })()}
        {section === "Settings" && isOwner && <InvoiceSettings profile={businessProfile} setProfile={setBusinessProfile} saving={saving} onSave={saveBusinessSettings} onSignOut={signOut} />}
        {section === "Earnings" && <><div className="stats-grid earnings-stats"><div className="stat-card"><span className="stat-icon stat-blue"><CircleDollarSign size={19} /></span><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot">From completed jobs today</div></div><div className="stat-card"><span className="stat-icon stat-purple"><WalletCards size={19} /></span><span className="stat-label">This month's earnings</span><div className="stat-value">{money(monthlyEarnings)}</div><div className="stat-foot">From completed jobs this month</div></div><div className="stat-card"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><span className="stat-label">Jobs completed today</span><div className="stat-value">{completed.filter(o => completedDate(o) === day()).length.toString().padStart(2, "0")}</div><div className="stat-foot">Nice work, keep it up</div></div><div className="stat-card"><span className="stat-icon stat-orange"><CalendarDays size={19} /></span><span className="stat-label">Jobs completed this month</span><div className="stat-value">{completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).length.toString().padStart(2, "0")}</div><div className="stat-foot">A month of great service</div></div></div><section className="panel earnings-panel"><div className="panel-heading compact"><div><h2>Earnings overview</h2><p>Your hard work, in numbers.</p></div><span className="period">This month <ChevronDown size={13} /></span></div><div className="earnings-total">{money(monthlyEarnings)}</div><div className="earnings-caption"><span className="positive"><TrendingUp size={13} /> This month</span> from completed jobs</div><div className="chart" aria-label="Completed earnings over the last seven days">{Array.from({ length: 7 }, (_, i) => { const value = completed.filter(o => completedDate(o) === day(i - 6)).reduce((sum, o) => sum + o.amount, 0); const max = Math.max(1, ...Array.from({ length: 7 }, (_, j) => completed.filter(o => completedDate(o) === day(j - 6)).reduce((sum, o) => sum + o.amount, 0))); return <div className="chart-col" key={i}><div className="chart-bar-track"><div className={`chart-bar ${i === 6 ? "current" : ""}`} style={{ height: `${Math.max(5, value / max * 100)}%` }} title={`${money(value)}`} /></div><span>{new Date(`${day(i - 6)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 1)}</span></div>; })}</div></section><section className="panel list-panel"><div className="panel-heading"><div><h2>Completed work</h2><p>Earnings are calculated from completed order values.</p></div><span className="count-pill">{money(totalEarnings)} total earned</span></div><div className="people-list">{completed.map(o => <div className="person-row" key={o.id}><span className="stat-icon stat-green"><Check size={18} /></span><div><strong>{o.service}</strong><small>{o.customer} · #{orderTag(o)}</small></div><span className="person-meta">{dateLabel(completedDate(o))}</span><strong>{money(o.amount)}</strong></div>)}{!completed.length && <div className="empty-state">Completed jobs will show up here.</div>}</div></section></>}
        <footer><span>Made for the work that keeps things comfortable.</span><span>COOLFLOW © {today.getFullYear()}</span></footer>
      </div>
    </main>
    <nav className={`mobile-bottom-nav ${isOwner ? "mobile-nav-owner" : "mobile-nav-worker"}`} aria-label="Main navigation">{mobileNav.map(({ label, icon: Icon }, index) => <Fragment key={`mobile-${label}`}><button className={`mobile-nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)} aria-current={section === label ? "page" : undefined}><Icon size={20} strokeWidth={section === label ? 2.2 : 1.8} /><span>{label === "Overview" ? "Home" : label === "Customers" ? "Clients" : label === "Workers" ? "Team" : label}</span>{label === "Orders" && openCount > 0 && <i>{openCount > 9 ? "9+" : openCount}</i>}</button>{isOwner && index === 1 && <button type="button" className="mobile-nav-add" onClick={() => setQuickActionsOpen(true)} aria-label="Open quick actions"><Plus size={24} /></button>}</Fragment>)}</nav>
    {isOwner && quickActionsOpen && <div className="quick-action-scrim" onClick={() => setQuickActionsOpen(false)}><section className="quick-action-sheet" role="dialog" aria-modal="true" aria-label="Quick actions" onClick={event => event.stopPropagation()}><div className="quick-action-heading"><div><strong>Quick actions</strong><span>What would you like to create?</span></div><button type="button" className="icon-button" onClick={() => setQuickActionsOpen(false)} aria-label="Close quick actions"><X size={19} /></button></div><div className="quick-action-list"><button type="button" onClick={() => { setQuickActionsOpen(false); openModal("order"); }}><span><ClipboardList size={20} /></span><strong>New order</strong><small>Schedule a service job</small></button><button type="button" onClick={() => openDocumentPicker("invoice")}><span><FileText size={20} /></span><strong>Invoice</strong><small>Create from an order</small></button><button type="button" onClick={() => openDocumentPicker("quotation")}><span><FileText size={20} /></span><strong>Quotation</strong><small>Prepare an estimate</small></button></div></section></div>}
    {notice && <div className="toast-message" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
    {modal && (modal !== "photo" || selectedOrder && canViewOrder(selectedOrder)) && <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="modal-kicker">COOLFLOW WORKSPACE</span><h2 id="modal-title">{modal === "order" ? "Create an order" : modal === "edit-order" ? "Edit order" : modal === "worker" ? "Add a worker" : modal === "edit-worker" ? "Edit worker" : modal === "customer" ? "Add a customer" : modal === "edit-customer" ? "Edit customer" : modal === "bill" ? "PDF document" : modal === "extra-work" ? "Propose extra work" : modal === "document-picker" ? (documentKind === "invoice" ? "New invoice" : "New quotation") : `Order #${selectedOrder ? orderTag(selectedOrder) : ""}`}</h2></div><IconButton label="Close dialog" onClick={closeModal}><X size={19} /></IconButton></div>{formError && <p className="form-error" role="alert">{formError}</p>}
      {modal === "extra-work" && selectedOrder ? <ExtraWorkForm customer={selectedOrder.customer} saving={extraWorkSaving} onCancel={() => setModal("photo")} onSubmit={submitExtraWork} /> : modal === "photo" && selectedOrder ? <div className="order-detail"><div className="detail-summary"><div><strong>{selectedOrder.service}</strong><span>{selectedOrder.customer} · {selectedOrder.address}</span></div><StatusPill status={selectedOrder.status} /></div>{isOwner && <div className="order-event-times"><div><span>Created</span><strong>{dateTimeLabel(selectedOrder.createdAt)}</strong></div><div><span>Accepted</span><strong>{dateTimeLabel(selectedOrder.acceptedAt)}</strong></div><div><span>Completed</span><strong>{dateTimeLabel(selectedOrder.completedAt)}</strong></div></div>}<div className="detail-row"><span>Scheduled</span><strong>{dateLabel(selectedOrder.date)} · {timeLabel(selectedOrder.time)}</strong></div><div className="detail-row"><span>Assigned to</span><strong>{selectedOrder.worker || "Not yet assigned"}</strong></div>{selectedOrder.workItems?.length ? <div className="order-work-breakdown"><strong>Services</strong>{selectedOrder.workItems.map((item, index) => <div key={`${item.service}-${index}`}><span>{item.quantity || 1} ×</span><b>{item.service} · {money(item.lineTotal ?? (item.quantity || 1) * (item.unitPrice || 0))}</b></div>)}</div> : null}{isOwner && selectedOrder.companyOrder && <div className="company-order-breakdown"><strong>{selectedOrder.companyName || "Company order"}</strong><div><span>Company amount</span><b>{money(selectedOrder.companyAmount || 0)}</b></div><div><span>Commission</span><b>{money(selectedOrder.commission || 0)}</b></div></div>}{isOwner && selectedOrder.companyOrder && <div className="company-order-breakdown"><strong>{selectedOrder.companyName || "Company order"}</strong><div><span>Company amount</span><b>{money(selectedOrder.companyAmount || 0)}</b></div><div><span>Commission</span><b>{money(selectedOrder.commission || 0)}</b></div></div>}<ExtraWorkHistory requests={selectedOrder.extraWorkRequests || []} isOwner={isOwner} saving={extraWorkSaving} onReview={(requestId, approve) => { if (approve && !window.confirm("Approve this extra charge and add it to the order total?")) return; void reviewExtraWork(requestId, approve); }} />{!isOwner && selectedOrder.status === "In progress" && <button type="button" className="button button-outline full-button" onClick={() => setModal("extra-work")}>Add extra work found at customer site</button>}<div className="detail-row"><span>Order value</span><strong>{money(selectedOrder.amount)}</strong></div>{selectedOrder.customerPhone && (isOwner || selectedOrder.workerId === session?.id) && <div className="detail-row"><span>Customer phone</span><strong><a className="customer-phone-link" href={`tel:${selectedOrder.customerPhone}`}>{selectedOrder.customerPhone}</a></strong></div>}{isOwner && selectedOrder.status === "Open" && <div className="owner-assign-order"><label htmlFor="assign-worker-select">Assign worker<select id="assign-worker-select" value={assignWorkerId} onChange={event => setAssignWorkerId(event.target.value)}><option value="">Choose a worker</option>{workers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button type="button" className="button button-primary" disabled={!assignWorkerId || workingOrderId === selectedOrder.id || workers.length === 0} onClick={() => void assignOrder(selectedOrder, assignWorkerId)}>{workingOrderId === selectedOrder.id ? <LoadingText label="Assigning" /> : "Assign worker"}</button></div>}{isOwner && <div className="detail-actions"><button type="button" className="button button-outline" onClick={() => openOrderEditor(selectedOrder)}><Pencil size={15} /> Edit order</button><button type="button" className="button button-danger" onClick={() => deleteOrder(selectedOrder)}><Trash2 size={15} /> Delete order</button></div>}{orderDetailLoadState?.orderId === selectedOrder.id && orderDetailLoadState.state === "loading" && <p className="photo-compression-note" role="status">Loading job photos...</p>}{orderDetailLoadState?.orderId === selectedOrder.id && orderDetailLoadState.state === "error" && <p className="form-error" role="alert">{orderDetailLoadState.message} Close and reopen this order to retry.</p>}{orderDetailLoadState?.orderId === selectedOrder.id && orderDetailLoadState.state === "loaded" && (selectedOrder.beforePhoto || selectedOrder.afterPhoto || selectedOrder.photo) && <div className="order-photos">{selectedOrder.beforePhoto && <figure className="uploaded-photo"><figcaption>Before service</figcaption><img src={selectedOrder.beforePhoto} alt={`Before ${selectedOrder.service} for ${selectedOrder.customer}`} loading="lazy" /></figure>}{(selectedOrder.afterPhoto || selectedOrder.photo) && <figure className="uploaded-photo"><figcaption>After service</figcaption><img src={selectedOrder.afterPhoto || selectedOrder.photo} alt={`After ${selectedOrder.service} for ${selectedOrder.customer}`} loading="lazy" /></figure>}</div>}{!isOwner && selectedOrder.status === "Open" && <button className="button button-primary full-button" disabled={workingOrderId === selectedOrder.id} onClick={async () => { if (await updateOrder(selectedOrder.id, { status: "In progress" })) closeModal(); }}>{workingOrderId === selectedOrder.id ? <LoadingText label="Accepting order" /> : <>Accept order <ArrowRight size={16} /></>}</button>}{!isOwner && selectedOrder.status === "In progress" && selectedOrder.workerId === session?.id && <form onSubmit={submit}><div className="photo-upload-grid"><div className={"upload-box photo-upload " + (beforePhoto ? "photo-ready" : "")}><Camera size={22} /><strong>{compressingPhoto === "before" ? "Preparing before photo" : beforePhoto ? "Before photo ready" : "Add before photo"}</strong><span>{beforePhoto ? <><img src={beforePhoto} alt="Before service preview" /><small>Tap to replace</small></> : "Take a new photo or choose one from your gallery"}</span><div className="photo-source-actions"><button type="button" className="photo-source-button" onClick={() => beforeCameraInput.current?.click()}><Camera size={15} /> Camera</button><button type="button" className="photo-source-button" onClick={() => beforeGalleryInput.current?.click()}><ImageIcon size={15} /> Gallery</button></div><input ref={beforeCameraInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => handlePhoto(event, "before")} aria-label="Take before photo" /><input ref={beforeGalleryInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => handlePhoto(event, "before")} aria-label="Choose before photo from gallery" /></div><div className={"upload-box photo-upload " + (afterPhoto ? "photo-ready" : "")}><Camera size={22} /><strong>{compressingPhoto === "after" ? "Preparing after photo" : afterPhoto ? "After photo ready" : "Add after photo"}</strong><span>{afterPhoto ? <><img src={afterPhoto} alt="After service preview" /><small>Tap to replace</small></> : "Take a new photo or choose one from your gallery"}</span><div className="photo-source-actions"><button type="button" className="photo-source-button" onClick={() => afterCameraInput.current?.click()}><Camera size={15} /> Camera</button><button type="button" className="photo-source-button" onClick={() => afterGalleryInput.current?.click()}><ImageIcon size={15} /> Gallery</button></div><input ref={afterCameraInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => handlePhoto(event, "after")} aria-label="Take after photo" /><input ref={afterGalleryInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => handlePhoto(event, "after")} aria-label="Choose after photo from gallery" /></div></div><p className="photo-compression-note" role="status">{compressingPhoto ? "Preparing photo on this phone" : photoMessage || "Photos are automatically resized and compressed to under 500 KB each. They are deleted 15 days after the order is completed."}</p><button className="button button-primary full-button" type="submit" disabled={saving || !beforePhoto || !afterPhoto || Boolean(compressingPhoto) || Boolean(selectedOrder.extraWorkRequests?.some(request => request.status === "pending"))}>{saving ? <LoadingText label="Saving photos" /> : compressingPhoto ? <LoadingText label="Preparing photos" /> : selectedOrder.extraWorkRequests?.some(request => request.status === "pending") ? "Waiting for owner approval" : <>Complete job <Check size={16} /></>}</button></form>}{isOwner && selectedOrder.status === "Open" && <><p className="detail-note">This order is available for any worker to accept. You can also message workers on WhatsApp.</p><div className="order-whatsapp-list"><strong>Send order on WhatsApp</strong>{workers.map(item => item.phone ? <a key={item.id} href={workerWhatsAppUrl(item.phone, selectedOrder)} target="_blank" rel="noreferrer"><MessageCircle size={15} /> Message {item.name}</a> : <span key={item.id} className="whatsapp-missing">Add a phone number for {item.name} to message them</span>)}</div></>}</div> : modal === "document-picker" ? <DocumentPicker kind={documentKind} orders={orders} onClose={closeModal} onSelect={picked => { const order = orders.find(item => item.id === picked.id); if (!order) return; setBillData({ order, company: businessProfile }); setModal("bill"); }} /> : modal === "bill" && billData ? <InvoiceShare order={billData.order} company={billData.company} documentKind={documentKind} onClose={closeModal} /> : modal === "order" ? <BillOrderWizard customers={customers} companyProfile={businessProfile} saving={saving} onCreate={createOrder} onOpenSettings={() => { closeModal(); navigate("Settings"); }} /> : <form className="modal-form" onSubmit={submit}>{modal === "edit-order" ? <><label>Customer<select name="customerId" required defaultValue={modal === "edit-order" ? selectedOrder?.customerId || "" : ""}><option value="" disabled>Select a customer</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name} | {customer.address}</option>)}</select></label><label>Service<input name="service" required defaultValue={modal === "edit-order" ? selectedOrder?.service || "" : ""} placeholder="e.g. AC maintenance" /></label><div className="form-grid"><label>Date<input name="date" type="date" defaultValue={modal === "edit-order" ? selectedOrder?.date || day() : day()} required /></label><label>Time<input name="time" type="time" defaultValue={modal === "edit-order" ? selectedOrder?.time || "09:00" : "09:00"} required /></label></div><label>Order value (?)<input name="amount" type="number" min="0" step="0.01" required defaultValue={modal === "edit-order" ? selectedOrder?.amount ?? "" : ""} placeholder="0.00" /></label><label className="company-order-toggle"><input type="checkbox" name="companyOrder" value="true" defaultChecked={selectedOrder?.companyOrder || false} /><span><strong>Company order</strong><small>Worker amount is company amount plus commission.</small></span></label><label>Company name<input name="companyName" defaultValue={selectedOrder?.companyName || ""} /></label><div className="form-grid"><label>Company amount<input name="companyAmount" type="number" min="0" step="0.01" defaultValue={selectedOrder?.companyAmount || 0} /></label><label>Your commission<input name="commission" type="number" min="0" step="0.01" defaultValue={selectedOrder?.commission || 0} /></label></div></> : modal === "worker" || modal === "edit-worker" ? <><label>Full name<input name="name" required defaultValue={editingWorker?.name || ""} placeholder="e.g. Jamie Smith" /></label><label>Job title<input name="role" required defaultValue={editingWorker?.role || ""} placeholder="e.g. AC technician" /></label><label>Worker email<input name="email" type="email" autoComplete="off" required defaultValue={editingWorker?.email || ""} placeholder="jamie@yourbusiness.com" /></label><label>Worker WhatsApp phone<input name="phone" type="tel" autoComplete="tel" required defaultValue={editingWorker?.phone || ""} placeholder="e.g. +91 98765 43210" /></label><label>{modal === "worker" ? "Temporary password" : "New password (optional)"}<input name="password" type="password" autoComplete="new-password" required={modal === "worker"} minLength={modal === "worker" ? 8 : undefined} placeholder={modal === "worker" ? "At least 8 characters" : "Leave blank to keep current password"} /></label>{modal === "worker" && <p className="detail-note">Share this temporary password with the worker so they can sign in.</p>}</> : <><label>Full name<input name="name" required defaultValue={editingCustomer?.name || ""} placeholder="e.g. Jamie Smith" /></label><label>Email address<input name="email" type="email" defaultValue={editingCustomer?.email || ""} placeholder="jamie@example.com" /></label><label>Phone number<input name="phone" type="tel" autoComplete="tel" required defaultValue={editingCustomer?.phone || ""} placeholder="e.g. +91 98765 43210" /></label><label>Address<input name="address" required defaultValue={editingCustomer?.address || ""} placeholder="e.g. 124 Maple Street" /></label></>}<button type="submit" className="button button-primary full-button" disabled={saving}>{saving ? <LoadingText label="Saving" /> : modal === "edit-order" ? "Save order changes" : modal === "edit-worker" ? "Save worker changes" : modal === "edit-customer" ? "Save customer changes" : modal === "worker" ? "Add worker" : "Add customer"} <ArrowRight size={16} /></button></form>}
    </div></div>}
  </div>;
}
