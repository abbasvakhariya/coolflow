import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, Clock3, ImagePlus, LayoutDashboard, LogOut, Mail, MapPin, MoreHorizontal, Plus, Search, Send, Snowflake, Sparkles, TrendingUp, UserRound, UsersRound, WalletCards, X } from "lucide-react";
import { api } from "../lib/api";

type Status = "Open" | "In progress" | "Completed";
type Order = { id: string; customerId: string; customer: string; service: string; address: string; date: string; time: string; amount: number; status: Status; worker: string; workerId?: string; createdBy: string; photo?: string; completedAt?: string };
type Worker = { id: string; name: string; role: string; email: string; color: string };
type Customer = { id: string; name: string; email: string; address: string; lastService: string };
type Session = { id: string; role: "Owner" | "Worker"; name: string; email: string; title: string };
type Section = "Overview" | "Orders" | "Workers" | "Customers" | "Earnings";
type Modal = "order" | "worker" | "customer" | "photo" | null;

const today = new Date();
const day = (offset = 0) => { const d = new Date(today); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
function Avatar({ name, color = "blue", small = false }: { name: string; color?: string; small?: boolean }) {
  return <span className={`avatar avatar-${color} ${small ? "avatar-small" : ""}`}>{name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span>;
}
function StatusPill({ status }: { status: Status }) { return <span className={`status status-${status.toLowerCase().replace(" ", "-")}`}><i />{status}</span>; }
function IconButton({ children, onClick, label }: { children: React.ReactNode; onClick?: () => void; label: string }) { return <button type="button" className="icon-button" onClick={onClick} aria-label={label}>{children}</button>; }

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
  const [filter, setFilter] = useState("All orders");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [photo, setPhoto] = useState("");
  const [dataReady, setDataReady] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ user: Session }>("/api/auth/me").then(async ({ user }) => {
      if (!active) return;
      setSession(user);
      setLoading(false);
      const tasks: Promise<any>[] = [api<{ orders: Order[] }>("/api/orders")];
      if (user.role === "Owner") tasks.push(api<{ workers: Omit<Worker, "color">[] }>("/api/workers"), api<{ customers: Customer[] }>("/api/customers"));
      const results = await Promise.all(tasks);
      if (!active) return;
      setOrders(results[0].orders);
      if (user.role === "Owner") {
        setWorkers(results[1].workers.map((item: Worker, index: number) => ({ ...item, color: ["peach", "lavender", "mint"][index % 3] })));
        setCustomers(results[2].customers);
      }
      setDataReady(true);
    }).catch(() => { if (active) navigateTo("/login", { replace: true }); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [navigateTo]);
  useEffect(() => { if (notice) { const timeout = window.setTimeout(() => setNotice(""), 4000); return () => window.clearTimeout(timeout); } }, [notice]);
  useEffect(() => {
    if (modal !== "photo" || !selectedOrder || selectedOrder.status !== "Completed") return;
    let active = true;
    const orderId = selectedOrder.id;
    api<{ photo: string }>(`/api/orders/${orderId}/photo`)
      .then(({ photo: loaded }) => { if (active) setSelectedOrder(current => current?.id === orderId ? { ...current, photo: loaded } : current); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [modal, selectedOrder?.id]);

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
    try {
      const path = changes.status === "Completed" ? `/api/orders/${id}/complete` : `/api/orders/${id}/accept`;
      const body = changes.status === "Completed" ? { photo: changes.photo, completedOn: day() } : {};
      const { order } = await api<{ order: Order }>(path, { method: "POST", body: JSON.stringify(body) });
      setOrders(current => current.map(item => item.id === id ? order : item));
      setSelectedOrder(order);
      setNotice(changes.status === "Completed" ? "Job completed and photo saved." : "Order accepted and added to your jobs.");
      return true;
    } catch (e) { setNotice(e instanceof Error ? e.message : "Could not update this order."); return false; }
  };
  const closeModal = () => { setModal(null); setSelectedOrder(null); setPhoto(""); };
  const navigate = (value: Section) => { setSection(value); setFilter("All orders"); setSearch(""); };
  const signOut = async () => { try { await api("/api/auth/logout", { method: "POST" }); } finally { navigateTo("/login", { replace: true }); } };
  const remind = async () => {
    try { const result = await api<{ sent: number }>("/api/reminders", { method: "POST", body: "{}" }); setNotice(`AC service reminder sent to ${result.sent} customers.`); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Could not send reminders."); }
  };
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    if (modal === "order") {
      try {
        const { order } = await api<{ order: Order }>("/api/orders", { method: "POST", body: JSON.stringify({ customerId: form.get("customerId"), service: form.get("service"), date: form.get("date"), time: form.get("time"), amount: Number(form.get("amount")) }) });
        setOrders(current => [order, ...current]); setNotice("Order created and available to your team.");
      } catch (e) { setNotice(e instanceof Error ? e.message : "Could not create the order."); return; }
    } else if (modal === "worker") {
      try {
        const { worker: newWorker } = await api<{ worker: Omit<Worker, "color"> }>("/api/workers", { method: "POST", body: JSON.stringify({ name: form.get("name"), title: form.get("role"), email: form.get("email"), password: form.get("password") }) });
        setWorkers(current => [...current, { ...newWorker, color: ["peach", "lavender", "mint"][current.length % 3] }]); setNotice(`${newWorker.name} was added to your team.`);
      } catch (e) { setNotice(e instanceof Error ? e.message : "Could not add worker."); return; }
    } else if (modal === "customer") {
      try {
        const { customer } = await api<{ customer: Customer }>("/api/customers", { method: "POST", body: JSON.stringify({ name: form.get("name"), email: form.get("email"), address: form.get("address") }) });
        setCustomers(current => [...current, customer]); setNotice(`${customer.name} was added to your customers.`);
      } catch (e) { setNotice(e instanceof Error ? e.message : "Could not add customer."); return; }
    } else if (modal === "photo" && selectedOrder && photo) {
      if (await updateOrder(selectedOrder.id, { status: "Completed", photo })) closeModal();
      return;
    }
    closeModal();
  };
  const handlePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 500000) { setNotice("Choose a JPG, PNG, or WebP image smaller than 500 KB."); event.target.value = ""; return; }
    const reader = new FileReader(); reader.onload = () => setPhoto(String(reader.result)); reader.readAsDataURL(file);
  };
  const title = section === "Overview" ? (isOwner ? `Good morning, ${worker.split(" ")[0]}` : `Hello, ${worker.split(" ")[0]}`) : section;
  const subtitle = section === "Overview" ? (isOwner ? "Here's what's happening with your business today." : "Here's what's happening with your jobs today.") : ({ Orders: "Keep track of every job, from request to completion.", Workers: "Your people, all in one place.", Customers: "Keep your customer relationships running smoothly.", Earnings: "A closer look at the work paying off.", Overview: "" }[section]);
  const nav = [{ label: "Overview" as Section, icon: LayoutDashboard }, { label: "Orders" as Section, icon: ClipboardList }, ...(isOwner ? [{ label: "Workers" as Section, icon: UsersRound }, { label: "Customers" as Section, icon: UserRound }] : []), { label: "Earnings" as Section, icon: WalletCards }];
  const orderList = section === "Overview" ? visibleOrders.slice(0, 4) : visibleOrders;

  if (loading) return <div className="dashboard-loading">Loading your workspace…</div>;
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
        <div className="page-heading"><div><div className="eyebrow"><span /> {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div><h1>{title}<span className="heading-spark">✳</span></h1><p>{subtitle}</p></div><div className="heading-actions">{isOwner && <button className="button button-primary" disabled={!dataReady} onClick={() => { if (section === "Workers") setModal("worker"); else if (section === "Customers") setModal("customer"); else if (!customers.length) { setSection("Customers"); setNotice("Add a customer before creating an order."); } else setModal("order"); }}><Plus size={17} /> {section === "Workers" ? "Add worker" : section === "Customers" ? "Add customer" : "Create order"}</button>}</div></div>
        {section === "Overview" && <>
          <div className="welcome-banner"><div className="banner-copy"><div className="banner-kicker"><Sparkles size={14} /> YOUR BUSINESS, IN SYNC</div><h2>{isOwner ? <>A cooler way to<br />manage your day.</> : <>Good work starts<br />right here.</>}</h2><p>{isOwner ? "From first request to the finishing touch, keep everything flowing." : "Find your next job and keep your work moving."}</p><button onClick={() => navigate("Orders")}>Explore orders <ArrowRight size={15} /></button></div><div className="banner-art" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="orbit orbit-three" /><div className="air-card"><div className="air-top"><span>COOLFLOW</span><Snowflake size={15} /></div><div className="air-display">22<span>°</span><small>c</small></div><div className="air-lines"><i /><i /><i /></div></div><span className="art-spark spark-one">✳</span><span className="art-spark spark-two">✧</span><span className="art-spark spark-three">✦</span></div><div className="banner-index">01 / 03</div></div>
          <div className="section-title stats-heading"><div><h2>At a glance</h2><p>A quick look at your business today.</p></div><span className="updated"><span /> Live overview</span></div>
          <div className="stats-grid">
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-blue"><ClipboardList size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">{isOwner ? "Total orders" : "My orders"}</span><div className="stat-value">{relevant.length.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> All time</span> <span>across your workspace</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-orange"><Clock3 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">In progress</span><div className="stat-value">{inProgressCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="orange-text">● Active</span> <span>jobs being worked on</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Completed</span><div className="stat-value">{completeCount.toString().padStart(2, "0")}</div><div className="stat-foot"><span className="positive">✓ All done</span> <span>jobs completed</span></div></div>
            <div className="stat-card"><div className="stat-top"><span className="stat-icon stat-purple"><CircleDollarSign size={19} /></span><ArrowUpRight size={16} /></div><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot"><span className="positive"><TrendingUp size={13} /> Completed</span> <span>jobs today</span></div></div>
          </div>
        </>}
        {(section === "Overview" || section === "Orders") && <div className={`dashboard-grid ${section === "Orders" ? "single-grid" : ""}`}><section className="panel orders-panel"><div className="panel-heading"><div><h2>{section === "Overview" ? "Recent orders" : "All orders"}</h2><p>{isOwner ? "A little look at the work in motion." : "Owner-posted open jobs and orders you accepted."}</p></div>{section === "Overview" ? <button className="text-button" onClick={() => navigate("Orders")}>View all <ArrowRight size={15} /></button> : <div className="order-controls"><div className="search-wrap"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search orders" aria-label="Search orders" /></div><select aria-label="Filter orders" value={filter} onChange={e => setFilter(e.target.value)}><option>All orders</option><option>Open</option><option>In progress</option><option>Completed</option></select></div>}</div><div className="table-scroll"><table><thead><tr><th>ORDER / CUSTOMER</th><th>SERVICE</th><th>DATE</th><th>STATUS</th><th>ASSIGNED TO</th><th></th></tr></thead><tbody>{orderList.map(order => <tr key={order.id}><td><div className="customer-cell"><Avatar name={order.customer} color={colorFor(order.customer) === "blue" ? ["peach", "mint", "lavender"][Number(order.id) % 3] : colorFor(order.customer)} small /><span><strong>{order.customer}</strong><small>#{order.id}</small></span></div></td><td><strong className="service-name">{order.service}</strong><small className="cell-sub">{order.address}</small></td><td><strong className="service-name">{order.date === day() ? "Today" : dateLabel(order.date)}</strong><small className="cell-sub">{order.time}</small></td><td><StatusPill status={order.status} /></td><td>{order.worker ? <div className="assignee"><Avatar name={order.worker} color={colorFor(order.worker)} small /><span>{order.worker.split(" ")[0]} {order.worker.split(" ")[1]?.[0]}.</span></div> : <span className="unassigned">Unassigned</span>}</td><td><button className={!isOwner && order.status !== "Completed" ? "table-action" : "row-action"} onClick={() => { setSelectedOrder(order); setModal("photo"); }} aria-label={`View order ${order.id}`}>{!isOwner && order.status === "Open" ? "Accept" : !isOwner && order.status === "In progress" ? "Complete" : <MoreHorizontal size={18} />}</button></td></tr>)}</tbody></table>{orderList.length === 0 && <div className="empty-state">No orders found. {isOwner ? "Create an order to get started." : "Check back for available jobs."}</div>}</div></section>
          {section === "Overview" && <aside className="right-column"><section className="panel earnings-panel"><div className="panel-heading compact"><div><h2>Earnings overview</h2><p>Your hard work, in numbers.</p></div><span className="period">This month <ChevronDown size={13} /></span></div><div className="earnings-total">{money(monthlyEarnings)}</div><div className="earnings-caption"><span className="positive"><TrendingUp size={13} /> This month</span> from completed jobs</div><div className="chart" aria-label="Completed earnings over the last seven days">{Array.from({ length: 7 }, (_, i) => { const value = completed.filter(o => completedDate(o) === day(i - 6)).reduce((sum, o) => sum + o.amount, 0); const max = Math.max(1, ...Array.from({ length: 7 }, (_, j) => completed.filter(o => completedDate(o) === day(j - 6)).reduce((sum, o) => sum + o.amount, 0))); return <div className="chart-col" key={i}><div className="chart-bar-track"><div className={`chart-bar ${i === 6 ? "current" : ""}`} style={{ height: `${Math.max(5, value / max * 100)}%` }} title={`${money(value)}`} /></div><span>{new Date(`${day(i - 6)}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" }).slice(0, 1)}</span></div>; })}</div></section><section className="team-strip"><div><div className="team-icon"><UsersRound size={18} /></div><strong>{isOwner ? "Your team" : "Ready for your next job?"}</strong><p>{isOwner ? `${workers.length} people keeping things cool` : `${openCount} open ${openCount === 1 ? "order" : "orders"} available`}</p></div>{isOwner ? <button onClick={() => navigate("Workers")} aria-label="View team"><ArrowRight size={17} /></button> : <button onClick={() => navigate("Orders")} aria-label="View orders"><ArrowRight size={17} /></button>}</section></aside>}
        </div>}
        {section === "Workers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Meet your team</h2><p>The people behind great service.</p></div><span className="count-pill">{workers.length} workers</span></div><div className="people-list">{workers.map(w => <div className="person-row" key={w.name}><Avatar name={w.name} color={w.color} /><div><strong>{w.name}</strong><small>{w.role}</small></div><span className="person-meta">{orders.filter(o => o.worker === w.name && o.status === "In progress").length} active jobs</span><span className="availability"><i /> On the team</span></div>)}</div></section>}
        {section === "Customers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Customer directory</h2><p>Good service starts with great relationships.</p></div><button className="button button-outline" onClick={remind}><Send size={15} /> Send AC reminders</button></div><div className="people-list">{customers.map((c, i) => <div className="person-row" key={`${c.id}-${i}`}><Avatar name={c.name} color={["peach", "mint", "lavender"][i % 3]} /><div><strong>{c.name}</strong><small>{c.email || "No email added"}</small></div><span className="person-meta"><MapPin size={14} /> {c.address}</span><span className="last-service">Last service: {c.lastService}</span></div>)}</div><div className="list-note"><Mail size={16} /> Reminders are emailed to customers with an email address on file.</div></section>}
        {section === "Earnings" && <><div className="stats-grid earnings-stats"><div className="stat-card"><span className="stat-icon stat-blue"><CircleDollarSign size={19} /></span><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot">From completed jobs today</div></div><div className="stat-card"><span className="stat-icon stat-purple"><WalletCards size={19} /></span><span className="stat-label">This month's earnings</span><div className="stat-value">{money(monthlyEarnings)}</div><div className="stat-foot">From completed jobs this month</div></div><div className="stat-card"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><span className="stat-label">Jobs completed today</span><div className="stat-value">{completed.filter(o => completedDate(o) === day()).length.toString().padStart(2, "0")}</div><div className="stat-foot">Nice work, keep it up</div></div><div className="stat-card"><span className="stat-icon stat-orange"><CalendarDays size={19} /></span><span className="stat-label">Jobs completed this month</span><div className="stat-value">{completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).length.toString().padStart(2, "0")}</div><div className="stat-foot">A month of great service</div></div></div><section className="panel list-panel"><div className="panel-heading"><div><h2>Completed work</h2><p>Earnings are calculated from completed order values.</p></div><span className="count-pill">{money(totalEarnings)} total earned</span></div><div className="people-list">{completed.map(o => <div className="person-row" key={o.id}><span className="stat-icon stat-green"><Check size={18} /></span><div><strong>{o.service}</strong><small>{o.customer} · #{o.id}</small></div><span className="person-meta">{dateLabel(completedDate(o))}</span><strong>{money(o.amount)}</strong></div>)}{!completed.length && <div className="empty-state">Completed jobs will show up here.</div>}</div></section></>}
        <footer><span>Made for the work that keeps things comfortable.</span><span>COOLFLOW © {today.getFullYear()}</span></footer>
      </div>
    </main>
    {notice && <div className="toast-message" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
    {modal && (modal !== "photo" || selectedOrder && canViewOrder(selectedOrder)) && <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="modal-kicker">COOLFLOW WORKSPACE</span><h2 id="modal-title">{modal === "order" ? "Create an order" : modal === "worker" ? "Add a worker" : modal === "customer" ? "Add a customer" : `Order #${selectedOrder?.id}`}</h2></div><IconButton label="Close dialog" onClick={closeModal}><X size={19} /></IconButton></div>
      {modal === "photo" && selectedOrder ? <div className="order-detail"><div className="detail-summary"><div><strong>{selectedOrder.service}</strong><span>{selectedOrder.customer} · {selectedOrder.address}</span></div><StatusPill status={selectedOrder.status} /></div><div className="detail-row"><span>Scheduled</span><strong>{dateLabel(selectedOrder.date)} · {selectedOrder.time}</strong></div><div className="detail-row"><span>Assigned to</span><strong>{selectedOrder.worker || "Not yet assigned"}</strong></div><div className="detail-row"><span>Order value</span><strong>{money(selectedOrder.amount)}</strong></div>{selectedOrder.photo && <div className="uploaded-photo"><span>Completion photo</span><img src={selectedOrder.photo} alt={`Completed ${selectedOrder.service} for ${selectedOrder.customer}`} /></div>}{!isOwner && selectedOrder.status === "Open" && <button className="button button-primary full-button" onClick={async () => { if (await updateOrder(selectedOrder.id, { status: "In progress" })) closeModal(); }}>Accept order <ArrowRight size={16} /></button>}{!isOwner && selectedOrder.status === "In progress" && selectedOrder.workerId === session?.id && <form onSubmit={submit}><label className="upload-box"><ImagePlus size={23} /><strong>{photo ? "Photo ready to upload" : "Add a completion photo"}</strong><span>Choose a JPG, PNG, or WebP image under 500 KB</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhoto} required /></label><button className="button button-primary full-button" type="submit">Complete job <Check size={16} /></button></form>}{isOwner && selectedOrder.status === "Open" && <p className="detail-note">This order is available for any worker to accept.</p>}</div> : <form className="modal-form" onSubmit={submit}>{modal === "order" ? <><label>Customer<select name="customerId" required defaultValue=""><option value="" disabled>Select a customer</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name} · {customer.address}</option>)}</select></label><label>Service<input name="service" required placeholder="e.g. AC maintenance" /></label><div className="form-grid"><label>Date<input name="date" type="date" defaultValue={day()} required /></label><label>Time<input name="time" type="time" defaultValue="09:00" required /></label></div><label>Order value ($)<input name="amount" type="number" min="0" step="0.01" required placeholder="0.00" /></label></> : modal === "worker" ? <><label>Full name<input name="name" required placeholder="e.g. Jamie Smith" /></label><label>Job title<input name="role" required placeholder="e.g. AC technician" /></label><label>Worker email<input name="email" type="email" autoComplete="off" required placeholder="jamie@yourbusiness.com" /></label><label>Temporary password<input name="password" type="password" autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" /></label><p className="detail-note">Share this temporary password with the worker so they can sign in.</p></> : <><label>Full name<input name="name" required placeholder="e.g. Jamie Smith" /></label><label>Email address<input name="email" type="email" placeholder="jamie@example.com" /></label><label>Address<input name="address" required placeholder="e.g. 124 Maple Street" /></label></>}<button type="submit" className="button button-primary full-button">{modal === "order" ? "Create order" : modal === "worker" ? "Add worker" : "Add customer"} <ArrowRight size={16} /></button></form>}
    </div></div>}
  </div>;
}
