import { useEffect, useMemo, useState } from "react";
import { Building2, Check, CircleDollarSign, LogOut, Plus, RefreshCw, ShieldCheck, Snowflake, Users, Wrench } from "lucide-react";
import { api } from "../lib/api";
import { LoadingScreen, LoadingText } from "../components/Loading";

type OwnerRow = {
  businessId: string;
  businessName: string;
  ownerName: string;
  email: string;
  active: boolean;
  workers: number;
  customers: number;
  orders: number;
  completed: number;
  earnings: number;
  createdAt: string;
};

const money = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(value || 0));

export default function Developer() {
  const [view, setView] = useState<"loading" | "login" | "panel">("loading");
  const [email, setEmail] = useState("");
  const [owners, setOwners] = useState<OwnerRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  const loadOwners = async () => {
    const result = await api<{ owners: OwnerRow[] }>("/api/developer/owners");
    setOwners(result.owners);
  };

  useEffect(() => {
    let active = true;
    api<{ developer: { email: string } }>("/api/developer/me")
      .then(async result => {
        if (!active) return;
        setEmail(result.developer.email);
        await loadOwners();
        if (active) setView("panel");
      })
      .catch(() => { if (active) setView("login"); });
    return () => { active = false; };
  }, []);

  const totals = useMemo(() => owners.reduce((sum, owner) => ({
    workers: sum.workers + owner.workers,
    customers: sum.customers + owner.customers,
    earnings: sum.earnings + owner.earnings,
  }), { workers: 0, customers: 0, earnings: 0 }), [owners]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const result = await api<{ developer: { email: string } }>("/api/developer/login", {
        method: "POST",
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      setEmail(result.developer.email);
      await loadOwners();
      setView("panel");
    } catch (e) { setError(e instanceof Error ? e.message : "Could not sign in."); }
    finally { setBusy(false); }
  };

  const createOwner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api<{ owner: { name: string; businessName: string; email: string } }>("/api/developer/owners", {
        method: "POST",
        body: JSON.stringify({ name: form.get("name"), businessName: form.get("businessName"), email: form.get("email"), password: form.get("password") }),
      });
      await loadOwners();
      setShowCreate(false);
      setNotice(`${result.owner.businessName} was added. Share the email and temporary password with ${result.owner.name}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not create owner account."); }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    await api("/api/developer/logout", { method: "POST", body: "{}" }).catch(() => undefined);
    setOwners([]); setEmail(""); setView("login");
  };

  if (view === "loading") return <LoadingScreen label="Loading developer workspace" />;

  if (view === "login") return <main className="developer-login-page">
    <form className="developer-login-card" onSubmit={signIn}>
      <div className="developer-mark"><Snowflake size={21} /></div>
      <span className="developer-eyebrow">COOLFLOW • PRIVATE ACCESS</span>
      <h1>Developer sign in</h1>
      <p>Manage business owners and review workspace activity.</p>
      <label className="developer-field">Email<input type="email" name="email" autoComplete="username" required /></label>
      <label className="developer-field">Password<input type="password" name="password" autoComplete="current-password" required /></label>
      {error && <div className="developer-error" role="alert">{error}</div>}
      <button className="developer-button" disabled={busy}>{busy ? <LoadingText label="Signing in…" /> : "Sign in"}</button>
      <div className="developer-private"><ShieldCheck size={14} /> Authorized developer access only</div>
    </form>
  </main>;

  return <main className="developer-page">
    <header className="developer-topbar">
      <div className="developer-brand"><span className="developer-mark"><Snowflake size={19} /></span><span>cool<span>flow</span><small>DEVELOPER CONSOLE</small></span></div>
      <div className="developer-account"><span>{email}</span><button onClick={signOut}><LogOut size={15} /> Sign out</button></div>
    </header>
    <section className="developer-content">
      <div className="developer-heading">
        <div><span className="developer-eyebrow">PLATFORM OVERVIEW</span><h1>Business owners</h1><p>Manage owner accounts and see activity across all workspaces.</p></div>
        <div className="developer-actions"><button className="developer-secondary" disabled={refreshing} onClick={async () => { setRefreshing(true); try { await loadOwners(); } catch (e) { setError(e instanceof Error ? e.message : "Could not refresh owners."); } finally { setRefreshing(false); } }}>{refreshing ? <LoadingText label="Refreshing…" /> : <><RefreshCw size={15} /> Refresh</>}</button><button className="developer-button developer-add" onClick={() => { setError(""); setShowCreate(true); }}><Plus size={16} /> Add owner</button></div>
      </div>

      {notice && <div className="developer-notice"><Check size={16} /> {notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
      {error && <div className="developer-error developer-page-error" role="alert">{error}<button onClick={() => setError("")} aria-label="Dismiss">×</button></div>}

      <div className="developer-stats">
        <article><span className="developer-stat-icon"><Building2 size={18} /></span><div><small>BUSINESSES</small><strong>{owners.length}</strong></div></article>
        <article><span className="developer-stat-icon green"><Wrench size={18} /></span><div><small>WORKERS</small><strong>{totals.workers}</strong></div></article>
        <article><span className="developer-stat-icon violet"><Users size={18} /></span><div><small>CUSTOMERS</small><strong>{totals.customers}</strong></div></article>
        <article><span className="developer-stat-icon amber"><CircleDollarSign size={18} /></span><div><small>COMPLETED JOB EARNINGS</small><strong>{money(totals.earnings)}</strong></div></article>
      </div>

      <section className="developer-table-card">
        <div className="developer-table-heading"><div><h2>Owner accounts</h2><p>{owners.length} {owners.length === 1 ? "business" : "businesses"} on Coolflow</p></div><span className="developer-live"><i /> LIVE DATA</span></div>
        {owners.length ? <div className="developer-table-scroll"><table className="developer-table"><thead><tr><th>BUSINESS / OWNER</th><th>OWNER EMAIL</th><th>TEAM</th><th>CUSTOMERS</th><th>ORDERS</th><th>EARNINGS</th><th>STATUS</th></tr></thead><tbody>{owners.map(owner => <tr key={owner.businessId}>
          <td><strong>{owner.businessName}</strong><small>{owner.ownerName} · added {new Date(owner.createdAt).toLocaleDateString()}</small></td>
          <td>{owner.email || "—"}</td><td>{owner.workers} workers</td><td>{owner.customers}</td><td>{owner.completed}/{owner.orders} completed</td><td className="developer-money">{money(owner.earnings)}</td>
          <td><span className={`developer-status ${owner.active ? "active" : "inactive"}`}><i />{owner.active ? "Active" : "Inactive"}</span></td>
        </tr>)}</tbody></table></div> : <div className="developer-empty"><Building2 size={24} /><strong>No owner accounts yet</strong><span>Add the first business owner to get started.</span><button className="developer-button" onClick={() => setShowCreate(true)}><Plus size={15} /> Add owner</button></div>}
      </section>
    </section>

    {showCreate && <div className="developer-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShowCreate(false); }}><form className="developer-modal" onSubmit={createOwner}>
      <div className="developer-modal-heading"><div><span className="developer-eyebrow">NEW WORKSPACE</span><h2>Add a business owner</h2></div><button type="button" aria-label="Close" onClick={() => setShowCreate(false)}>×</button></div>
      <p>Create the owner login and business workspace. Give the owner their email and temporary password securely.</p>
      <label className="developer-field">Business name<input name="businessName" required minLength={2} placeholder="e.g. Coolflow Services" /></label>
      <label className="developer-field">Owner full name<input name="name" required minLength={2} placeholder="Full name" /></label>
      <label className="developer-field">Owner email<input name="email" type="email" required placeholder="owner@example.com" /></label>
      <label className="developer-field">Temporary password<input name="password" type="password" required minLength={8} placeholder="At least 8 characters" /></label>
      <button className="developer-button developer-modal-submit" disabled={busy}>{busy ? <LoadingText label="Creating owner…" /> : "Create owner account"}</button>
    </form></div>}
  </main>;
}
