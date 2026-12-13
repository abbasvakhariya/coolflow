import { useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Bell, CalendarDays, Check, CheckCircle2, ChevronDown, CircleDollarSign, ClipboardList, Clock3, ImagePlus, LayoutDashboard, Mail, MapPin, MoreHorizontal, Plus, Search, Send, Snowflake, Sparkles, TrendingUp, UserRound, UsersRound, WalletCards, X } from "lucide-react";

type Status = "Open" | "In progress" | "Completed";
type Order = { id: string; customer: string; service: string; address: string; date: string; time: string; amount: number; status: Status; worker: string; createdBy: "owner"; photo?: string; completedAt?: string };
type Worker = { name: string; role: string; color: string };
type Customer = { name: string; email: string; address: string; lastService: string };
type Section = "Overview" | "Orders" | "Workers" | "Customers" | "Earnings";
type Modal = "order" | "worker" | "customer" | "photo" | null;

const today = new Date();
const demoOwnerId = "owner";
const day = (offset = 0) => { const d = new Date(today); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const money = (value: number) => `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const initialWorkers: Worker[] = [
  { name: "Marcus Lee", role: "Senior technician", color: "peach" },
  { name: "Daniel Brooks", role: "AC technician", color: "lavender" },
  { name: "Sofia Martinez", role: "AC technician", color: "mint" },
];
const initialCustomers: Customer[] = [
  { name: "Sarah Johnson", email: "sarah@example.com", address: "124 Maple Street", lastService: "6 months ago" },
  { name: "Michael Chen", email: "michael@example.com", address: "85 Pine Avenue", lastService: "4 months ago" },
  { name: "Emily Parker", email: "emily@example.com", address: "32 Oak Boulevard", lastService: "8 months ago" },
  { name: "David Wilson", email: "david@example.com", address: "210 Cedar Lane", lastService: "2 months ago" },
];
const initialOrders: Order[] = [
  { id: "1048", customer: "Sarah Johnson", service: "AC maintenance", address: "124 Maple Street", date: day(), time: "09:00 AM", amount: 180, status: "In progress", worker: "Marcus Lee", createdBy: demoOwnerId },
  { id: "1047", customer: "Michael Chen", service: "AC installation", address: "85 Pine Avenue", date: day(), time: "10:30 AM", amount: 450, status: "Open", worker: "", createdBy: demoOwnerId },
  { id: "1046", customer: "Emily Parker", service: "Cooling repair", address: "32 Oak Boulevard", date: day(), time: "11:00 AM", amount: 220, status: "Completed", worker: "Sofia Martinez", createdBy: demoOwnerId },
  { id: "1045", customer: "David Wilson", service: "AC maintenance", address: "210 Cedar Lane", date: day(-1), time: "02:00 PM", amount: 160, status: "Completed", worker: "Daniel Brooks", createdBy: demoOwnerId },
  { id: "1044", customer: "Olivia Davis", service: "AC repair", address: "17 Willow Road", date: day(-3), time: "09:30 AM", amount: 280, status: "Completed", worker: "Marcus Lee", createdBy: demoOwnerId },
  { id: "1043", customer: "James Carter", service: "AC maintenance", address: "46 Park Avenue", date: day(-6), time: "01:00 PM", amount: 190, status: "Completed", worker: "Marcus Lee", createdBy: demoOwnerId },
];

function stored<T,>(key: string, fallback: T): T {
  try { const value = localStorage.getItem(`coolflow-${key}`); return value ? JSON.parse(value) as T : fallback; } catch { return fallback; }
}
function Avatar({ name, color = "blue", small = false }: { name: string; color?: string; small?: boolean }) {
  return <span className={`avatar avatar-${color} ${small ? "avatar-small" : ""}`}>{name.split(" ").map(part => part[0]).slice(0, 2).join("")}</span>;
}
function StatusPill({ status }: { status: Status }) { return <span className={`status status-${status.toLowerCase().replace(" ", "-")}`}><i />{status}</span>; }
function IconButton({ children, onClick, label }: { children: React.ReactNode; onClick?: () => void; label: string }) { return <button type="button" className="icon-button" onClick={onClick} aria-label={label}>{children}</button>; }

export default function Index() {
  const [orders, setOrders] = useState<Order[]>(() => stored<Order[]>("orders", initialOrders).map(order => ({ ...order, createdBy: order.createdBy || demoOwnerId })));
  const [workers, setWorkers] = useState<Worker[]>(() => stored("workers", initialWorkers));
  const [customers, setCustomers] = useState<Customer[]>(() => stored("customers", initialCustomers));
  const [role, setRole] = useState<"Owner" | "Worker">("Owner");
  const [worker, setWorker] = useState("Marcus Lee");
  const [section, setSection] = useState<Section>("Overview");
  const [modal, setModal] = useState<Modal>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [filter, setFilter] = useState("All orders");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [photo, setPhoto] = useState("");
  useEffect(() => { localStorage.setItem("coolflow-orders", JSON.stringify(orders)); }, [orders]);
  useEffect(() => { localStorage.setItem("coolflow-workers", JSON.stringify(workers)); }, [workers]);
  useEffect(() => { localStorage.setItem("coolflow-customers", JSON.stringify(customers)); }, [customers]);
  useEffect(() => { if (notice) { const timeout = window.setTimeout(() => setNotice(""), 4000); return () => window.clearTimeout(timeout); } }, [notice]);

  const isOwner = role === "Owner";
  const canViewOrder = (order: Order) => isOwner || (order.createdBy === demoOwnerId && order.status === "Open") || order.worker === worker;
  const visibleOrders = useMemo(() => orders.filter(o => canViewOrder(o) && (filter === "All orders" || o.status === filter) && `${o.customer} ${o.service} ${o.id} ${o.worker}`.toLowerCase().includes(search.toLowerCase())), [orders, isOwner, worker, filter, search]);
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
  const updateOrder = (id: string, changes: Partial<Order>) => setOrders(current => current.map(o => {
    if (o.id !== id || !canViewOrder(o)) return o;
    if (!isOwner && o.status === "Open" && (changes.status !== "In progress" || changes.worker !== worker)) return o;
    if (!isOwner && o.status === "In progress" && o.worker === worker && changes.status !== "Completed") return o;
    if (!isOwner && (changes.worker !== undefined && changes.worker !== worker || changes.createdBy !== undefined)) return o;
    return { ...o, ...changes };
  }));
  const closeModal = () => { setModal(null); setSelectedOrder(null); setPhoto(""); };
  const navigate = (value: Section) => { setSection(value); setFilter("All orders"); setSearch(""); };
  const switchRole = (value: "Owner" | "Worker") => { setRole(value); setSection("Overview"); setFilter("All orders"); setSearch(""); setModal(null); setSelectedOrder(null); };
  const remind = () => {
    const emails = customers.map(c => c.email).filter(Boolean);
    if (!emails.length) { setNotice("Add a customer email before preparing reminders."); return; }
    window.location.href = `mailto:?bcc=${encodeURIComponent(emails.join(","))}&subject=${encodeURIComponent("Time for your AC service")}&body=${encodeURIComponent("Hi there,\n\nIt's time to schedule your next AC service. Get in touch with us to book a convenient time.\n\nThank you!")}`;
    setNotice("Your email app will open with a reminder draft. Review it before sending.");
  };
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    if (modal === "order") {
      const customer = String(form.get("customer")).trim();
      setOrders(current => [{ id: String(Math.max(1048, ...current.map(o => Number(o.id) || 0)) + 1), customer, service: String(form.get("service")).trim(), address: String(form.get("address")).trim(), date: String(form.get("date")), time: String(form.get("time")) || "09:00", amount: Number(form.get("amount")), status: "Open", worker: "", createdBy: demoOwnerId }, ...current]);
      setNotice("Order created and available to your team.");
    } else if (modal === "worker") {
      const name = String(form.get("name")).trim(); setWorkers(current => [...current, { name, role: String(form.get("role")).trim(), color: ["peach", "lavender", "mint"][current.length % 3] }]); setNotice(`${name} was added to your team.`);
    } else if (modal === "customer") {
      const name = String(form.get("name")).trim(); setCustomers(current => [...current, { name, email: String(form.get("email")).trim(), address: String(form.get("address")).trim(), lastService: "Not yet serviced" }]); setNotice(`${name} was added to your customers.`);
    } else if (modal === "photo" && selectedOrder && photo) {
      updateOrder(selectedOrder.id, { status: "Completed", photo, completedAt: day() }); setNotice("Job completed and photo added.");
    }
    closeModal();
  };
  const handlePhoto = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 500000) { setNotice("Choose an image smaller than 500 KB for this demo."); event.target.value = ""; return; }
    const reader = new FileReader(); reader.onload = () => setPhoto(String(reader.result)); reader.readAsDataURL(file);
  };
  const title = section === "Overview" ? (isOwner ? "Good morning, Alex" : `Hello, ${worker.split(" ")[0]}`) : section;
  const subtitle = section === "Overview" ? (isOwner ? "Here's what's happening with your business today." : "Here's what's happening with your jobs today.") : ({ Orders: "Keep track of every job, from request to completion.", Workers: "Your people, all in one place.", Customers: "Keep your customer relationships running smoothly.", Earnings: "A closer look at the work paying off.", Overview: "" }[section]);
  const nav = [{ label: "Overview" as Section, icon: LayoutDashboard }, { label: "Orders" as Section, icon: ClipboardList }, ...(isOwner ? [{ label: "Workers" as Section, icon: UsersRound }, { label: "Customers" as Section, icon: UserRound }] : []), { label: "Earnings" as Section, icon: WalletCards }];
  const orderList = section === "Overview" ? visibleOrders.slice(0, 4) : visibleOrders;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Snowflake size={23} strokeWidth={2.2} /></span><span>cool<span className="brand-accent">flow</span><small>SERVICE MANAGEMENT</small></span></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav className="side-nav" aria-label="Main navigation">{nav.map(({ label, icon: Icon }) => <button key={label} className={`nav-item ${section === label ? "active" : ""}`} onClick={() => navigate(label)}><Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "Orders" && openCount > 0 && <em>{openCount}</em>}</button>)}</nav>
      <div className="side-bottom"><div className="help-card"><div className="help-icon"><Sparkles size={17} /></div><strong>A little more clarity.</strong><p>Everything your service business needs, in one place.</p><span>MADE FOR YOUR TEAM <ArrowRight size={13} /></span></div><div className="side-profile"><Avatar name={isOwner ? "Alex Morgan" : worker} color="peach" /><span><strong>{isOwner ? "Alex Morgan" : worker}</strong><small>{isOwner ? "Business owner" : "Technician"}</small></span><ChevronDown size={15} /></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <strong>{section}</strong></div><div className="top-actions"><span className="demo-label"><i /> Demo workspace</span><div className="role-select"><span>View as</span><select aria-label="Switch panel" value={role} onChange={e => switchRole(e.target.value as "Owner" | "Worker")}><option>Owner</option><option>Worker</option></select><ChevronDown size={14} /></div><IconButton label="Notifications" onClick={() => setNotice("You're all caught up. No new notifications.")}><Bell size={19} /></IconButton><Avatar name={isOwner ? "Alex Morgan" : worker} color="peach" small /></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow"><span /> {new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</div><h1>{title}<span className="heading-spark">✳</span></h1><p>{subtitle}</p></div><div className="heading-actions">{!isOwner && <label className="worker-select"><span>Technician</span><select value={worker} onChange={e => setWorker(e.target.value)}>{workers.map(w => <option key={w.name}>{w.name}</option>)}</select></label>}{isOwner && <button className="button button-primary" onClick={() => setModal(section === "Workers" ? "worker" : section === "Customers" ? "customer" : "order")}><Plus size={17} /> {section === "Workers" ? "Add worker" : section === "Customers" ? "Add customer" : "Create order"}</button>}</div></div>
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
        {section === "Customers" && isOwner && <section className="panel list-panel"><div className="panel-heading"><div><h2>Customer directory</h2><p>Good service starts with great relationships.</p></div><button className="button button-outline" onClick={remind}><Send size={15} /> Prepare reminders</button></div><div className="people-list">{customers.map((c, i) => <div className="person-row" key={`${c.name}-${i}`}><Avatar name={c.name} color={["peach", "mint", "lavender"][i % 3]} /><div><strong>{c.name}</strong><small>{c.email}</small></div><span className="person-meta"><MapPin size={14} /> {c.address}</span><span className="last-service">Last service: {c.lastService}</span></div>)}</div><div className="list-note"><Mail size={16} /> Reminders open as an email draft in your email app. Review before sending.</div></section>}
        {section === "Earnings" && <><div className="stats-grid earnings-stats"><div className="stat-card"><span className="stat-icon stat-blue"><CircleDollarSign size={19} /></span><span className="stat-label">Today's earnings</span><div className="stat-value">{money(dailyEarnings)}</div><div className="stat-foot">From completed jobs today</div></div><div className="stat-card"><span className="stat-icon stat-purple"><WalletCards size={19} /></span><span className="stat-label">This month's earnings</span><div className="stat-value">{money(monthlyEarnings)}</div><div className="stat-foot">From completed jobs this month</div></div><div className="stat-card"><span className="stat-icon stat-green"><CheckCircle2 size={19} /></span><span className="stat-label">Jobs completed today</span><div className="stat-value">{completed.filter(o => completedDate(o) === day()).length.toString().padStart(2, "0")}</div><div className="stat-foot">Nice work, keep it up</div></div><div className="stat-card"><span className="stat-icon stat-orange"><CalendarDays size={19} /></span><span className="stat-label">Jobs completed this month</span><div className="stat-value">{completed.filter(o => completedDate(o).slice(0, 7) === day().slice(0, 7)).length.toString().padStart(2, "0")}</div><div className="stat-foot">A month of great service</div></div></div><section className="panel list-panel"><div className="panel-heading"><div><h2>Completed work</h2><p>Earnings are calculated from completed order values.</p></div><span className="count-pill">{money(totalEarnings)} total earned</span></div><div className="people-list">{completed.map(o => <div className="person-row" key={o.id}><span className="stat-icon stat-green"><Check size={18} /></span><div><strong>{o.service}</strong><small>{o.customer} · #{o.id}</small></div><span className="person-meta">{dateLabel(completedDate(o))}</span><strong>{money(o.amount)}</strong></div>)}{!completed.length && <div className="empty-state">Completed jobs will show up here.</div>}</div></section></>}
        <footer><span>Made for the work that keeps things comfortable.</span><span>COOLFLOW © {today.getFullYear()}</span></footer>
      </div>
    </main>
    {notice && <div className="toast-message" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss"><X size={15} /></button></div>}
    {modal && (modal !== "photo" || selectedOrder && canViewOrder(selectedOrder)) && <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) closeModal(); }}><div className="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title"><div className="modal-head"><div><span className="modal-kicker">COOLFLOW WORKSPACE</span><h2 id="modal-title">{modal === "order" ? "Create an order" : modal === "worker" ? "Add a worker" : modal === "customer" ? "Add a customer" : `Order #${selectedOrder?.id}`}</h2></div><IconButton label="Close dialog" onClick={closeModal}><X size={19} /></IconButton></div>
      {modal === "photo" && selectedOrder ? <div className="order-detail"><div className="detail-summary"><div><strong>{selectedOrder.service}</strong><span>{selectedOrder.customer} · {selectedOrder.address}</span></div><StatusPill status={selectedOrder.status} /></div><div className="detail-row"><span>Scheduled</span><strong>{dateLabel(selectedOrder.date)} · {selectedOrder.time}</strong></div><div className="detail-row"><span>Assigned to</span><strong>{selectedOrder.worker || "Not yet assigned"}</strong></div><div className="detail-row"><span>Order value</span><strong>{money(selectedOrder.amount)}</strong></div>{selectedOrder.photo && <div className="uploaded-photo"><span>Completion photo</span><img src={selectedOrder.photo} alt={`Completed ${selectedOrder.service} for ${selectedOrder.customer}`} /></div>}{!isOwner && selectedOrder.status === "Open" && <button className="button button-primary full-button" onClick={() => { updateOrder(selectedOrder.id, { status: "In progress", worker }); closeModal(); setNotice("Order accepted and added to your jobs."); }}>Accept order <ArrowRight size={16} /></button>}{!isOwner && selectedOrder.status === "In progress" && selectedOrder.worker === worker && <form onSubmit={submit}><label className="upload-box"><ImagePlus size={23} /><strong>{photo ? "Photo ready to upload" : "Add a completion photo"}</strong><span>Choose an image under 500 KB</span><input type="file" accept="image/*" onChange={handlePhoto} required /></label><button className="button button-primary full-button" type="submit">Complete job <Check size={16} /></button></form>}{isOwner && selectedOrder.status === "Open" && <p className="detail-note">This order is available for any worker to accept.</p>}</div> : <form className="modal-form" onSubmit={submit}>{modal === "order" ? <><label>Customer name<input name="customer" required placeholder="e.g. Sarah Johnson" /></label><label>Service<input name="service" required placeholder="e.g. AC maintenance" /></label><label>Service address<input name="address" required placeholder="e.g. 124 Maple Street" /></label><div className="form-grid"><label>Date<input name="date" type="date" defaultValue={day()} required /></label><label>Time<input name="time" type="time" defaultValue="09:00" required /></label></div><label>Order value ($)<input name="amount" type="number" min="0" step="0.01" required placeholder="0.00" /></label></> : modal === "worker" ? <><label>Full name<input name="name" required placeholder="e.g. Jamie Smith" /></label><label>Job title<input name="role" required placeholder="e.g. AC technician" /></label></> : <><label>Full name<input name="name" required placeholder="e.g. Jamie Smith" /></label><label>Email address<input name="email" type="email" required placeholder="jamie@example.com" /></label><label>Address<input name="address" required placeholder="e.g. 124 Maple Street" /></label></>}<button type="submit" className="button button-primary full-button">{modal === "order" ? "Create order" : modal === "worker" ? "Add worker" : "Add customer"} <ArrowRight size={16} /></button></form>}
    </div></div>}
  </div>;
}
