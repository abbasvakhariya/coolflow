import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, Snowflake, UserRound, UsersRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { LoadingText } from "../components/Loading";

type Role = "Owner" | "Worker";
type Session = { id: string; role: Role; name: string; email: string; title: string };

export default function Login() {
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>("Owner");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    api<{ user: Session }>("/api/auth/me")
      .then(({ user }) => { if (active) navigate("/dashboard", { replace: true, state: { user } }); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [navigate]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      // Start the browser prompt from the sign-in gesture, but don't hold login open for it.
      if ("Notification" in window && "serviceWorker" in navigator && Notification.permission === "default") {
        void Notification.requestPermission().catch(() => undefined);
      }
      const { user } = await api<{ user: { id: string; role: Role; name: string; email: string; title: string } }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ role, email: form.get("email"), password: form.get("password") }),
      });
      navigate("/dashboard", { replace: true, state: { user } });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not sign in. Try again."); }
    finally { setBusy(false); }
  };

  return <main className="login-page">
    <section className="login-visual" aria-label="Coolflow service management">
      <div className="login-brand"><span className="brand-mark"><Snowflake size={23} strokeWidth={2.2} /></span><span>cool<span className="brand-accent">flow</span><small>SERVICE MANAGEMENT</small></span></div>
      <div className="login-story"><span className="login-eyebrow"><i /> BUILT FOR THE WAY YOU WORK</span><h1>Keep your service business <span>running cool.</span></h1><p>One clear place to manage jobs, support your team, and keep customers comfortable.</p></div>
      <div className="login-art" aria-hidden="true"><span className="login-orbit login-orbit-one" /><span className="login-orbit login-orbit-two" /><div className="login-air-card"><div className="login-air-top"><span>COOLFLOW SYSTEM</span><Snowflake size={17} /></div><div className="login-air-display">22<span>°</span><small>C</small></div><div className="login-air-lines"><i /><i /><i /></div></div><span className="login-spark login-spark-one">✳</span><span className="login-spark login-spark-two">✦</span></div>
      <div className="login-visual-footer"><span>MADE FOR THE WORK THAT KEEPS THINGS COMFORTABLE</span><span>01 — 03</span></div>
    </section>

    <section className="login-panel-wrap">
      <form className="login-card" onSubmit={signIn}>
        <div className="login-mobile-brand"><span className="brand-mark"><Snowflake size={21} /></span><span>cool<span className="brand-accent">flow</span></span></div>
        <div className="login-heading"><span className="login-eyebrow">WELCOME BACK</span><h2>Sign in to your workspace</h2><p>Choose how you use Coolflow to continue.</p></div>
        <div className="login-role-picker" role="group" aria-label="Choose account type">
          <button type="button" className={role === "Owner" ? "selected" : ""} onClick={() => setRole("Owner")} aria-pressed={role === "Owner"}><UserRound size={17} /><span><strong>Owner</strong><small>Manage your business</small></span></button>
          <button type="button" className={role === "Worker" ? "selected" : ""} onClick={() => setRole("Worker")} aria-pressed={role === "Worker"}><UsersRound size={17} /><span><strong>Worker</strong><small>View your assigned jobs</small></span></button>
        </div>
        <label className="login-label">Email address<input type="email" name="email" autoComplete="username" placeholder={role === "Owner" ? "owner@yourbusiness.com" : "worker@yourbusiness.com"} required /></label>
        <label className="login-label">Password<span className="login-password"><input type={showPassword ? "text" : "password"} name="password" autoComplete="current-password" placeholder="Enter your password" required /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
        {error && <p className="login-error" role="alert">{error}</p>}
        <div className="login-options"><span className="login-text-button">Secure 7-day session</span></div>
        <button type="submit" className="login-submit" disabled={busy}>{busy ? <LoadingText label="Signing in…" /> : <>Sign in as {role}<ArrowRight size={17} /></>}</button>
        <div className="login-security"><span>PRIVATE TEAM WORKSPACE</span><span>COOLFLOW © {new Date().getFullYear()}</span></div>
      </form>
    </section>
  </main>;
}
