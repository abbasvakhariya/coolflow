import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Bell, CalendarDays, Camera, Check, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, Clock3, Image as ImageIcon, LayoutDashboard, LogOut, Mail, MapPin, MessageCircle, MoreHorizontal, Pencil, Phone, Plus, Search, Send, Snowflake, Sparkles, Trash2, TrendingUp, UserRound, UsersRound, WalletCards, X } from "lucide-react";
import { api } from "../lib/api";
import { LoadingScreen, LoadingText } from "../components/Loading";
import { compressPhoto } from "../lib/compress-photo";

type Status = "Open" | "In progress" | "Completed";
type Order = { id: string; customerId: string; customer: string; customerPhone?: string; service: string; address: string; date: string; time: string; amount: number; status: Status; worker: string; workerId?: string; createdBy: string; beforePhoto?: string; afterPhoto?: string; photo?: string; completedAt?: string };
type Worker = { id: string; name: string; role: string; email: string; phone: string; color: string };
type Customer = { id: string; name: string; email: string; phone: string; address: string; lastService: string };
type Session = { id: string; role: "Owner" | "Worker"; name: string; email: string; title: string };
type Section = "Overview" | "Orders" | "Workers" | "Customers" | "Earnings";
type Modal = "order" | "worker" | "customer" | "edit-order" | "edit-worker" | "edit-customer" | "photo" | null;
type PushState = "checking" | "unsupported" | "unavailable" | "denied" | "off" | "on";

const today = new Date();
const day = (offset = 0) => { const d = new Date(today); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(value);
function Avatar({ name, color = "blue", small = false }: { name: string; color?: string; small?: boolean }) {
  return <span className={`avatar avatar-${color} ${small ? "avatar-small" : ""}`}>{name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span>;
}
function StatusPill({ status }: { status: Status }) { return <span className={`status status-${status.toLowerCase().replace(" ", "-")}`}><i />{status}</span>; }
function IconButton({ children, onClick, label }: { children: React.ReactNode; onClick?: () => void; label: string }) { return <button type="button" className="icon-button" onClick={onClick} aria-label={label}>{children}</button>; }
function workerWhatsAppUrl(phone: string, order: Order) {
  const number = phone.replace(/\D/g, "");
  const message = `New AC service order #${order.id}\nService: ${order.service}\nCustomer: ${order.customer}\nAddress: ${order.address}\nDate: ${order.date} at ${order.time}\nOpen Coolflow to accept: ${window.location.origin}/dashboard?order=${order.id}`;
  return `https://wa.me/${number}?text=${encodeURIComponent(message)}`;
}
function vapidKeyBytes(value: string): Uint8Array {
  const padded = value + "=".repeat((4 - value.length % 4) % 4);
  const decoded = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(decoded, character => character.charCodeAt(0));
}

export default function Index() {
  const navigateTo = useNavigate();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const role = session?.role || "Owner";
  const worker = session?.name || "";
  const [section, setSection] = useState<Section>("Overview");
  const [modal, setModal] = useState<Modal>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [filter, setFilter] = useState("All orders");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [formError, setFormError] = useState("");
  const [beforePhoto, setBeforePhoto] = useState("");
  const [afterPhoto, setAfterPhoto] = useState("");
  const [compressingPhoto, setCompressingPhoto] = useState<"before" | "after" | null>(null);
  const [photoMessage, setPhotoMessage] = useState("");
  const beforeCameraInput = useRef<HTMLInputElement>(null);
  const beforeGalleryInput = useRef<HTMLInputElement>(null);
  const afterCameraInput = useRef<HTMLInputElement>(null);
  const afterGalleryInput = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [workingOrderId, setWorkingOrderId] = useState<string | null>(null);
  const [reminding, setReminding] = useState(false);
  const [pushState, setPushState] = useState<PushState>("checking");
  useEffect(() => {
    let active = true;
    api<{ user: Session }>("/api/auth/me").then(async ({ user }) => {
      if (!active) return;
      setSession(user);
      const tasks: Promise<any>[] = [api<{ orders: Order[] }>("/api/orders")];
      if (user.role === "Owner") tasks.push(api<{ workers: Omit<Worker, "color">[] }>("/api/workers"), api<{ customers: Customer[] }>("/api/customers"));
      const results = await Promise.all(tasks);
      if (!active) return;
      setOrders(results[0].orders);
      if (user.role === "Owner") {
        setWorkers(results[1].workers.map((item: Worker, index: number) => ({ ...item, color: ["peach", "lavender", "mint"][index % 3] })));
        setCustomers(results[2].customers);
      }
    }).catch(() => { if (active) navigateTo("/login", { replace: true }); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigateTo]);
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
    api<{ enabled: boolean }>("/api/push/config").then(async config => {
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
  const visibleOrders = useMemo(() => orders.filter(o => canViewOrder(o) && (filter === "All orders" || o.status === filter) && `${o.customer} ${o.service} ${o.id} ${o.worker}`.toLowerCase().includes(search.toLowerCase())), [orders, isOwner, session?.id, filter, search]);
  const relevant = isOwner ? orders : orders.filter(o => o.worker === worker);
  const completed = relevant.filter(o => o.status === "Completed");
  const completedDate = (order: Order) => order.completedAt || order.date;
  const dailyEarnings = completed.filter(o => completedDate(o) === day()).reduce((sum, o) => sum + o.amount, 0);
  const monthlyEarnings = completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).reduce((sum, o) => sum + o.amount, 0);
  const totalEarnings = completed.reduce((sum, o) => sum + o.amount, 0);
  const openCount = orders.filter(o => o.status === "Open").length;
  const inProgressCount = relevant.filter(o => o.status === "In progress").length;
  const completeCount = completed.length;
  const colorFor = (name: string) => workers.find(w => w.name === name)?.color || "blue";
  const refreshOrders = async () => setOrders((await api<{ orders: Order[] }>("/api/orders")).orders);
  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => { refreshOrders().catch(() => undefined); }, 12000);
    return () => window.clearInterval(timer);
  }, [session?.id]);
  const updateOrder = async (id: string, changes: Partial<Order>): Promise<boolean> => {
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
      const message = e instanceof Error ? e.message : "Could not update this order.";
      setNotice(message);
      if (changes.status === "Completed") setPhotoMessage(message);
      return false;
    }
    finally { setWorkingOrderId(null); }
  };
  const closeModal = () => {
    window.history.replaceState({ coolflowSection: section }, "", window.location.pathname);
    setModal(null); setSelectedOrder(null); setEditingWorker(null); setEditingCustomer(null); setBeforePhoto(""); setAfterPhoto(""); setCompressingPhoto(null); setPhotoMessage(""); setFormError("");
  };
  const openModal = (value: Exclude<Modal, null>) => {
    window.history.pushState({ coolflowModal: true }, "", window.location.pathname);
    setFormError(""); setModal(value);
  };
  const openOrderModal = (order: Order) => { setSelectedOrder(order); openModal("photo"); };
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
  const navigate = (value: Section) => {
    if (value === section) return;
    window.history.pushState({ coolflowSection: value }, "", window.location.pathname);
    setSection(value); setFilter("All orders"); setSearch("");
  };
  useEffect(() => {
    if (!session) return;
    const onPopState = (event: PopStateEvent) => {
      if (modal) {
        setModal(null); setSelectedOrder(null); setEditingWorker(null); setEditingCustomer(null); setBeforePhoto(""); setAfterPhoto(""); setCompressingPhoto(null); setPhotoMessage(""); setFormError("");
      }
      const historyState = event.state as { coolflowRoot?: boolean; coolflowSection?: Section } | null;
      if (historyState?.coolflowSection) {
        setSection(historyState.coolflowSection); setFilter("All orders"); setSearch("");
      } else {
        setSection("Overview"); setFilter("All orders"); setSearch("");
        window.history.pushState({ coolflowRoot: true }, "", window.location.pathname);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [session?.id, modal]);
  const deleteOrder = async (order: Order) => {
    if (!window.confirm(`Delete order #${order.id} for ${order.customer}?`)) return;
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
      setNotice(`${item.name} was deleted.`);
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not delete customer."); }
  };
  const signOut = async () => { try { await api("/api/auth/logout", { method: "POST" }); } finally { navigateTo("/login", { replace: true }); } };
  const remind = async () => {
    setReminding(true);
    try { const result = await api<{ sent: number }>("/api/reminders", { method: "POST", body: "{}" }); setNotice(`AC service reminder sent to ${result.sent} customers.`); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Could not send reminders."); }
    finally { setReminding(false); }
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget); setSaving(true);
    try {
      const orderBody = JSON.stringify({ customerId: form.get("customerId"), service: form.get("service"), date: form.get("date"), time: form.get("time"), amount: Number(form.get("amount")) });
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
  const title = section === "Overview" ? (isOwner ? `Good morning, ${worker.split(" ")[0]}` : `Hello, ${worker.split(" ")[0]}`) : section;
  const subtitle = section === "Overview" ? (isOwner ? "Here's what's happening with your business today." : "Here's what's happening with your jobs today.") : ({ Orders: "Keep track of every job, from request to completion.", Workers: "Your people, all in one place.", Customers: "Keep your customer relationships running smoothly.", Earnings: "A closer look at the work paying off.", Overview: "" }[section]);
  const nav = [{ label: "Overview" as Section, icon: LayoutDashboard }, { label: "Orders" as Section, icon: ClipboardList }, ...(isOwner ? [{ label: "Workers" as Section, icon: UsersRound }, { label: "Customers" as Section, icon: UserRound }] : []), { label: "Earnings" as Section, icon: WalletCards }];
  const orderList = section === "Overview" ? visibleOrders.slice(0, 4) : visibleOrders;

  if (loading) return <LoadingScreen label="Loading your workspace" />;
  if (!session) return null;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Snowflake size={23} strokeWidth={2.2} /></span><span>cool<span className="brand-accent">flow</span><small>SERVICE MANAGEMENT</small></span></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">{nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "Orders" && openCount > 0 && <em>{openCount}</em>}</button>)}</nav>
      <div className="side-bottom"><div className="help-card"><div className="help-icon"><Sparkles size={17} /></div><strong>A little more clarity.</strong><p>Everything your service business needs, in one place.</p><span>MADE FOR YOUR TEAM <ArrowRight size={13} /></span></div><div className="side-profile"><Avatar name={worker} color="peach" /><span><strong>{worker}</strong><small>{isOwner ? "Business owner" : session?.title || "Technician"}</small></span><ChevronDown size={15} /></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{section}</strong></div><div className="top-actions"><span className="demo-label"><i /> Live workspace</span><IconButton label="Notifications" onClick={() => setNotice("You're all caught up. No new notifications.")}><Bell size={19} /></IconButton><Avatar name={worker} color="peach" small /><button className="sign-out-button" onClick={signOut}><LogOut size={15} /><span>Sign out</span></button></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><span /> {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div><h1>{title}<span className="heading-spark">✳</span></h1><p>{subtitle}</p></div><div className="heading-actions">{isOwner && <button className="button button-primary" onClick={() => { if (section === "Workers") openModal("worker"); else if (section === "Customers") openModal("customer"); else if (!customers.length) { navigate("Customers"); setNotice("Add a customer before creating an order."); } else openModal("order"); }}><Plus size={17} /> {section === "Workers" ? "Add worker" : section === "Customers" ? "Add customer" : "Create order"}</button>}</div></div>
        {section === "Overview" && <>
          <section className="notification-settings" aria-label="Phone notification status"><div className="notification-settings-copy"><span className="notification-settings-icon"><Bell size={18} /></span><div><strong>{isOwner ? "Owner acceptance alerts" : "Worker new order alerts"}</strong><p>{pushState === "on" ? "Alerts are enabled on this phone." : pushState === "denied" ? "Notifications are blocked in phone settings. Allow them for Coolflow there." : pushState === "unsupported" ? "This phone or browser does not support notifications." : pushState === "unavailable" ? "Notifications are temporarily unavailable." : pushState === "checking" ? "Checking notification status." : "Allow notifications when your browser asks during sign in."}</p></div></div><div className="notification-settings-status">{pushState === "on" ? "ON" : pushState === "checking" ? "CHECKING" : pushState === "off" ? "OFF" : ""}</div></section><div className="welcome-banner"><div className="banner-copy"><div className="banner-kicker"><Sparkles size={14} /> YOUR BUSINESS, IN SYNC</div><h2>{isOwner ? <>A cooler way to<br />manage your day.</> : <>Good work starts<br />right here.</>}</h2><p>{isOwner ? "From first request to the finishing touch, keep everything flowing." : "Find your next job and keep your work moving."}</p><button onClick={() => navigate("Orders")}>Explore orders <ArrowRight size={15} /></button></div><div className="banner-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /><div className="air-card"><div className="air-top"><span>COOLFLOW</span><Snowflake size={15} /></div><div className="air-display">22<span>°</span><small>c</small></div><div className="air-lines"><i /><i /><i /></div></div><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✧</span><span className="art-spark spark-three">✦</span></div><div className="banner-index">01 / 03</div></div>
          <div className="section-title stats-heading"><div><h2>At a glance</h2><p>A quick look at your business today.</p></div><span className="updated"><span /> Live overview</span></div>
          <div className="stats-grid">
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-blue"><ClipboardList size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">{isOwner ? "Total orders" : "My orders"}</span><div className="stat-value">{relevant.length.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> All time</span> <span>across your workspace</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-orange"><Clock3 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">In progress</span><div className="stat-value">{inProgressCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="orange-text">● Active</span> <span>jobs being worked on</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Completed</span><div className="stat-value">{completeCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive">✓ All done</span> <span>jobs completed</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-purple"><CircleDollarSign size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> Completed</span> <span>jobs today</span></div></div>
          </div>
        </>}
        {(section === "Overview" || section === "Orders") && <div className={`dashboard-grid ${section === "Orders" ? "single-grid" : ""}`}><section className="panel orders-panel"><div className="panel-heading"><div><h2>{section === "Overview" ? "Recent orders" : "All orders"}</h2><p>{isOwner ? "A little look at the work in motion." : "Owner-posted open jobs and orders you accepted."}</p></div>{section === "Overview" ? <button className="text-button" onClick={() => navigate("Orders")}>View all <ArrowRight size={15} /></button> : <div className="order-controls"><div className="search-wrap"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search orders" aria-label="Search orders" /></div><select aria-label="Filter orders" value={filter} onChange={e => setFilter(e.target.value)}><option>All orders</option><option>Open</option><option>In progress</option><option>Completed</option></select></div>}</div><div className="table-scroll"><table><thead><tr><th>ORDER / CUSTOMER</th><th>SERVICE</th><th>DATE</th><th>STATUS</th><th>ASSIGNED TO</th><th></th></tr></thead><tbody>{orderList.map(order => <tr key={order.id}><td><div className="customer-cell"><Avatar name={order.customer} color={colorFor(order.customer) === "blue" ? ["peach", "mint", "lavender"][Number(order.id) % 3] : colorFor(order.customer)} small /><span><strong>{order.customer}</strong><small>#{order.id}</small></span></div></td><td><strong className="service-name">{order.service}</strong><small className="cell-sub">{order.address}</small></td><td><strong className="service-name">{order.date === day() ? "Today" : dateLabel(order.date)}</strong><small className="cell-sub">{order.time}</small></td><td><StatusPill status={order.status} /></td><td>{order.worker ? <div className="assignee"><Avatar name={order.worker} color={colorFor(order.worker)} small /><span>{order.worker.split(" ")[0]} {order.worker.split(" ")[1]?.[0]}.</span></div> : <span className="unassigned">Unassigned</span>}</td><td><button className={!isOwner && order.status !== "Completed" ? "table-action" : "row-action"} onClick={() => { openOrderModal(order); }} aria-label={`View order ${order.id}`}>{!isOwner && order.status === "Open" ? "Accept" : !isOwner && order.status === "In progress" ? "Complete" : <MoreHorizontal size={18} />}</button></td></tr>)}</tbody></table>{orderList.length === 0 && <div className="empty-state">No orders found. {isOwner ? "Create an order to get started." : "Check back for available jobs."}</div>}</div><div className="mobile-order-list">{orderList.length ? orderList.map(order => <article className="mobile-order-card" key={`mobile-${order.id}`}><div className="mobile-order-head"><div className="mobile-order-customer"><Avatar name={order.customer} color={colorFor(order.customer) === "blue" ? "peach" : colorFor(order.customer)} /><span><strong>{order.customer}</strong><small>Order #{order.id}</small></span></div><StatusPill status={order.status} /></div><div className="mobile-order-service"><strong>{order.service}</strong><span><MapPin size={13} /> {order.address}</span></div><div className="mobile-order-meta"><span><CalendarDays size={14} /> {order.date === day() ? "Today" : dateLabel(order.date)} · {order.time}</span><span>{order.worker ? <><UsersRound size={14} /> {order.worker}</> : <><UsersRound size={14} /> Unassigned</>}</span></div><div className="mobile-order-footer"><strong>{money(order.amount)}</strong><button className="mobile-order-action" onClick={() => { openOrderModal(order); }}>{!isOwner && order.status === "Open" ? "Accept job" : !isOwner && order.status === "In progress" ? "Complete job" : "View details"}<ArrowRight size={15} /></button></div></article>) : <div className="empty-state">No orders found. {isOwner ? "Create an order to get started." : "Check back for available jobs."}</div>}</div></section>
          {section === "Overview" && <aside className="right-column"><section className="panel earnings-panel"><div className="panel-heading compact"><div><h2>Earnings overview</h2><p>Your hard work, in numbers.</p></div><span className="period">This month <ChevronDown size={13} /></span></div><div className="earnings-total">{money(monthlyEarnings)}</div><div className="earnings-caption"><span className="positive"><TrendingUp size={13} /> This month</span> from completed jobs</div><div className="chart" aria-label="Completed earnings over the last seven days">{Array.from({ length: 7 }, (_, i) => { const value = completed.filter(o => completedDate(o) === day(i - 6)).reduce((sum, o) => sum + o.amount, 0); const max = Math.max(1, ...Array.from({ length: 7 }, (_, j) => completed.filter(o => completedDate(o) === day(j - 6)).reduce((sum, o) => sum + o.amount, 0))); return <div className="chart-col" key={i}><div className="chart-bar-track"><div className={`chart-bar ${i === 6 ? "current" : ""}`} style={{ height: `${Math.max(5, value / max * 100)}%` }} title={`${money(value)}`} /></div><span>{new Date(`${day(i - 6)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 1)}</span></div>; })}</div></section><section className="team-strip"><div><div className="team-icon"><UsersRound size={18} /></div><strong>{isOwner ? "Your team" : "Ready for your next job?"}</strong><p>{isOwner ? `${workers.length} people keeping things cool` : `${openCount} open ${openCount === 1 ? "order" : "orders"} available`}</p></div>{isOwner ? <button onClick={() => navigate("Workers")} aria-label="View team"><ArrowRight size={17} /></button> : <button onClick={() => navigate("Orders")} aria-label="View orders"><ArrowRight size={17} /></button>}</section></aside>}
        </div>}
{section === "Workers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Meet your team</h2><p>The people behind great service.</p></div><span className="count-pill">{workers.length} workers</span></div><div className="people-list">{workers.map(w => <div className="person-row" key={w.id}><Avatar name={w.name} color={w.color} /><div><strong>{w.name}</strong><small>{w.role}</small><small>{w.email}</small><small>{w.phone || "No phone added"}</small></div><span className="person-meta">{orders.filter(o => o.workerId === w.id && o.status === "In progress").length} active jobs</span><span className="availability"><i /> On the team</span><div className="person-actions"><button type="button" onClick={() => openWorkerEditor(w)} aria-label={`Edit ${w.name}`}><Pencil size={15} /></button><button type="button" onClick={() => deleteWorker(w)} aria-label={`Delete ${w.name}`}><Trash2 size={15} /></button></div></div>)}</div></section>}
{section === "Customers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Customer directory</h2><p>Good service starts with great relationships.</p></div><button className="button button-outline" onClick={remind} disabled={reminding}>{reminding ? <LoadingText label="Sending reminders" /> : <><Send size={15} /> Send AC reminders</>}</button></div><div className="people-list">{customers.map((c, i) => <div className="person-row" key={c.id}><Avatar name={c.name} color={["peach", "mint", "lavender"][i % 3]} /><div><strong>{c.name}</strong><small>{c.email || "No email added"}</small><small>{c.phone || "No phone added"}</small></div><span className="person-meta"><MapPin size={14} /> {c.address}</span><span className="last-service">Last service: {c.lastService}</span><div className="person-actions"><button type="button" onClick={() => openCustomerEditor(c)} aria-label={`Edit ${c.name}`}><Pencil size={15} /></button><button type="button" onClick={() => deleteCustomer(c)} aria-label={`Delete ${c.name}`}><Trash2 size={15} /></button></div></div>)}</div><div className="list-note"><Mail size={16} /> Reminders are emailed to customers with an email address on file.</div></section>}
        {section === "Earnings" && <><div className="stats-grid earnings-stats"><div className="stat-card"><span className="stat-icon stat-blue"><CircleDollarSign size={19} /></span><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot">From completed jobs today</div></div><div className="stat-card"><span className="stat-icon stat-purple"><WalletCards size={19} /></span><span className="stat-label">This month's earnings</span><div className="stat-value">{money(monthlyEarnings)}</div><div className="stat-foot">From completed jobs this month</div></div><div className="stat-card"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><span className="stat-label">Jobs completed today</span><div className="stat-value">{completed.filter(o => completedDate(o) === day()).length.toString().padStart(2, "0")}</div><div className="stat-foot">Nice work, keep it up</div></div><div className="stat-card"><span className="stat-icon stat-orange"><CalendarDays size={19} /></span><span className="stat-label">Jobs completed this month</span><div className="stat-value">{completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).length.toString().padStart(2, "0")}</div><div className="stat-foot">A month of great service</div></div></div><section className="panel list-panel"><div className="panel-heading"><div><h2>Completed work</h2><p>Earnings are calculated from completed order values.</p></div><span className="count-pill">{money(totalEarnings)} total earned</span></div><div className="people-list">{completed.map(o => <div className="person-row" key={o.id}><span className="stat-icon stat-green"><Check size={18} /></span><div><strong>{o.service}</strong><small>{o.customer} · #{o.id}</small></div><span className="person-meta">{dateLabel(completedDate(o))}</span><strong>{money(o.amount)}</strong></div>)}{!completed.length && <div className="empty-state">Completed jobs will show up here.</div>}</div></section></>}
        <footer><span>Made for the work that keeps things comfortable.</span><span>COOLFLOW © {today.getFullYear()}</span></footer>
      </div>
    </main>
    <nav className={`mobile-bottom-nav ${isOwner ? "mobile-nav-owner" : "mobile-nav-worker"}`} aria-label="Main navigation">{nav.map(({ label, icon: Icon }) => <button key={`mobile-${label}`} className={`mobile-nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)} aria-current={section === label ? "page" : undefined}><Icon size={20} strokeWidth={section === label ? 2.2 : 1.8} /><span>{label === "Overview" ? "Home" : label === "Customers" ? "Clients" : label === "Workers" ? "Team" : label}</span>{label === "Orders" && openCount > 0 && <i>{openCount > 9 ? "9+" : openCount}</i>}</button>)}</nav>
    {notice && <div className="toast-message" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
    {modal && (modal !== "photo" || selectedOrder && canViewOrder(selectedOrder)) && <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="modal-kicker">COOLFLOW WORKSPACE</span><h2 id="modal-title">{modal === "order" ? "Create an order" : modal === "edit-order" ? "Edit order" : modal === "worker" ? "Add a worker" : modal === "edit-worker" ? "Edit worker" : modal === "customer" ? "Add a customer" : modal === "edit-customer" ? "Edit customer" : `Order #${selectedOrder?.id}`}</h2></div><IconButton label="Close dialog" onClick={closeModal}><X size={19} /></IconButton></div>{formError && <p className="form-error" role="alert">{formError}</p>}
      {modal === "photo" && selectedOrder ? <div className="order-detail"><div className="detail-summary"><div><strong>{selectedOrder.service}</strong><span>{selectedOrder.customer} · {selectedOrder.address}</span></div><StatusPill status={selectedOrder.status} /></div><div className="detail-row"><span>Scheduled</span><strong>{dateLabel(selectedOrder.date)} · {selectedOrder.time}</strong></div><div className="detail-row"><span>Assigned to</span><strong>{selectedOrder.worker || "Not yet assigned"}</strong></div><div className="detail-row"><span>Order value</span><strong>{money(selectedOrder.amount)}</strong></div>{selectedOrder.customerPhone && (isOwner || selectedOrder.workerId === session?.id) && <div className="detail-row"><span>Customer phone</span><strong><a className="customer-phone-link" href={`tel:${selectedOrder.customerPhone}`}>{selectedOrder.customerPhone}</a></strong></div>}{isOwner && <div className="detail-actions"><button type="button" className="button button-outline" onClick={() => openOrderEditor(selectedOrder)}><Pencil size={15} /> Edit order</button><button type="button" className="button button-danger" onClick={() => deleteOrder(selectedOrder)}><Trash2 size={15} /> Delete order</button></div>}{(selectedOrder.beforePhoto || selectedOrder.afterPhoto || selectedOrder.photo) && <div className="order-photos">{selectedOrder.beforePhoto && <figure className="uploaded-photo"><figcaption>Before service</figcaption><img src={selectedOrder.beforePhoto} alt={`Before ${selectedOrder.service} for ${selectedOrder.customer}`} /></figure>}{(selectedOrder.afterPhoto || selectedOrder.photo) && <figure className="uploaded-photo"><figcaption>After service</figcaption><img src={selectedOrder.afterPhoto || selectedOrder.photo} alt={`After ${selectedOrder.service} for ${selectedOrder.customer}`} /></figure>}</div>}{!isOwner && selectedOrder.status === "Open" && <button className="button button-primary full-button" disabled={workingOrderId === selectedOrder.id} onClick={async () => { if (await updateOrder(selectedOrder.id, { status: "In progress" })) closeModal(); }}>{workingOrderId === selectedOrder.id ? <LoadingText label="Accepting order" /> : <>Accept order <ArrowRight size={16} /></>}</button>}{!isOwner && selectedOrder.status === "In progress" && selectedOrder.workerId === session?.id && <form onSubmit={submit}><div className="photo-upload-grid"><div className={"upload-box photo-upload " + (beforePhoto ? "photo-ready" : "")}><Camera size={22} /><strong>{compressingPhoto === "before" ? "Preparing before photo" : beforePhoto ? "Before photo ready" : "Add before photo"}</strong><span>{beforePhoto ? <><img src={beforePhoto} alt="Before service preview" /><small>Tap to replace</small></> : "Take a new photo or choose one from your gallery"}</span><div className="photo-source-actions"><button type="button" className="photo-source-button" onClick={() => beforeCameraInput.current?.click()}><Camera size={15} /> Camera</button><button type="button" className="photo-source-button" onClick={() => beforeGalleryInput.current?.click()}><ImageIcon size={15} /> Gallery</button></div><input ref={beforeCameraInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => handlePhoto(event, "before")} aria-label="Take before photo" /><input ref={beforeGalleryInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => handlePhoto(event, "before")} aria-label="Choose before photo from gallery" /></div><div className={"upload-box photo-upload " + (afterPhoto ? "photo-ready" : "")}><Camera size={22} /><strong>{compressingPhoto === "after" ? "Preparing after photo" : afterPhoto ? "After photo ready" : "Add after photo"}</strong><span>{afterPhoto ? <><img src={afterPhoto} alt="After service preview" /><small>Tap to replace</small></> : "Take a new photo or choose one from your gallery"}</span><div className="photo-source-actions"><button type="button" className="photo-source-button" onClick={() => afterCameraInput.current?.click()}><Camera size={15} /> Camera</button><button type="button" className="photo-source-button" onClick={() => afterGalleryInput.current?.click()}><ImageIcon size={15} /> Gallery</button></div><input ref={afterCameraInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => handlePhoto(event, "after")} aria-label="Take after photo" /><input ref={afterGalleryInput} className="photo-source-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => handlePhoto(event, "after")} aria-label="Choose after photo from gallery" /></div></div><p className="photo-compression-note" role="status">{compressingPhoto ? "Preparing photo on this phone" : photoMessage || "Photos are automatically resized and compressed to under 500 KB each."}</p><button className="button button-primary full-button" type="submit" disabled={saving || !beforePhoto || !afterPhoto || Boolean(compressingPhoto)}>{saving ? <LoadingText label="Saving photos" /> : compressingPhoto ? <LoadingText label="Preparing photos" /> : <>Complete job <Check size={16} /></>}</button></form>}{isOwner && selectedOrder.status === "Open" && <><p className="detail-note">This order is available for any worker to accept. You can also message workers on WhatsApp.</p><div className="order-whatsapp-list"><strong>Send order on WhatsApp</strong>{workers.map(item => item.phone ? <a key={item.id} href={workerWhatsAppUrl(item.phone, selectedOrder)} target="_blank" rel="noreferrer"><MessageCircle size={15} /> Message {item.name}</a> : <span key={item.id} className="whatsapp-missing">Add a phone number for {item.name} to message them</span>)}</div></>}</div> : <form className="modal-form" onSubmit={submit}>{modal === "order" || modal === "edit-order" ? <><label>Customer<select name="customerId" required defaultValue={modal === "edit-order" ? selectedOrder?.customerId || "" : ""}><option value="" disabled>Select a customer</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name} | {customer.address}</option>)}</select></label><label>Service<input name="service" required defaultValue={modal === "edit-order" ? selectedOrder?.service || "" : ""} placeholder="e.g. AC maintenance" /></label><div className="form-grid"><label>Date<input name="date" type="date" defaultValue={modal === "edit-order" ? selectedOrder?.date || day() : day()} required /></label><label>Time<input name="time" type="time" defaultValue={modal === "edit-order" ? selectedOrder?.time || "09:00" : "09:00"} required /></label></div><label>Order value (?)<input name="amount" type="number" min="0" step="0.01" required defaultValue={modal === "edit-order" ? selectedOrder?.amount ?? "" : ""} placeholder="0.00" /></label></> : modal === "worker" || modal === "edit-worker" ? <><label>Full name<input name="name" required defaultValue={editingWorker?.name || ""} placeholder="e.g. Jamie Smith" /></label><label>Job title<input name="role" required defaultValue={editingWorker?.role || ""} placeholder="e.g. AC technician" /></label><label>Worker email<input name="email" type="email" autoComplete="off" required defaultValue={editingWorker?.email || ""} placeholder="jamie@yourbusiness.com" /></label><label>Worker WhatsApp phone<input name="phone" type="tel" autoComplete="tel" required defaultValue={editingWorker?.phone || ""} placeholder="e.g. +91 98765 43210" /></label><label>{modal === "worker" ? "Temporary password" : "New password (optional)"}<input name="password" type="password" autoComplete="new-password" required={modal === "worker"} minLength={modal === "worker" ? 8 : undefined} placeholder={modal === "worker" ? "At least 8 characters" : "Leave blank to keep current password"} /></label>{modal === "worker" && <p className="detail-note">Share this temporary password with the worker so they can sign in.</p>}</> : <><label>Full name<input name="name" required defaultValue={editingCustomer?.name || ""} placeholder="e.g. Jamie Smith" /></label><label>Email address<input name="email" type="email" defaultValue={editingCustomer?.email || ""} placeholder="jamie@example.com" /></label><label>Phone number<input name="phone" type="tel" autoComplete="tel" required defaultValue={editingCustomer?.phone || ""} placeholder="e.g. +91 98765 43210" /></label><label>Address<input name="address" required defaultValue={editingCustomer?.address || ""} placeholder="e.g. 124 Maple Street" /></label></>}<button type="submit" className="button button-primary full-button" disabled={saving}>{saving ? <LoadingText label="Saving" /> : modal === "edit-order" ? "Save order changes" : modal === "edit-worker" ? "Save worker changes" : modal === "edit-customer" ? "Save customer changes" : modal === "order" ? "Create order" : modal === "worker" ? "Add worker" : "Add customer"} <ArrowRight size={16} /></button></form>}
    </div></div>}
  </div>;
}
