import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, Snowflake, UserRound, UsersRound } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { LoadingScreen, LoadingText } from "../components/Loading";

type Role = "Owner" | "Worker";

export default function Login() {
  const navigate = useNavigate();
  const [role, setRole] = useState<Role>("Owner");
  const [showPassword, setShowPassword] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;
    api("/api/auth/me")
      .then(() => { if (active) navigate("/dashboard", { replace: true }); })
      .catch(() => { if (active) setCheckingSession(false); });
    return () => { active = false; };
  }, [navigate]);

  const signIn = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(""); setBusy(true);
    try {
      // Ask from the sign-in button gesture; browsers require the user to allow once.
      if ("Notification" in window && "serviceWorker" in navigator && Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch { /* Sign-in must still work if permission is unavailable. */ }
      }
      const path = registering ? "/api/auth/register-owner" : "/api/auth/login";
      const body = registering
        ? { businessName: form.get("businessName"), name: form.get("name"), email: form.get("email"), password: form.get("password") }
        : { role, email: form.get("email"), password: form.get("password") };
      await api(path, { method: "POST", body: JSON.stringify(body) });
      navigate("/dashboard", { replace: true });
    } catch (e) { setError(e instanceof Error ? e.message : "Could not sign in. Try again."); }
    finally { setBusy(false); }
  };

  if (checkingSession) return <LoadingScreen label="Checking your session" />;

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
        <div className="login-heading"><span className="login-eyebrow">{registering ? "GET STARTED" : "WELCOME BACK"}</span><h2>{registering ? "Create your business account" : "Sign in to your workspace"}</h2><p>{registering ? "Set up your owner account to get started." : "Choose how you use Coolflow to continue."}</p></div>
        {!registering && <div className="login-role-picker" role="group" aria-label="Choose account type">
          <button type="button" className={role === "Owner" ? "selected" : ""} onClick={() => setRole("Owner")} aria-pressed={role === "Owner"}><UserRound size={17} /><span><strong>Owner</strong><small>Manage your business</small></span></button>
          <button type="button" className={role === "Worker" ? "selected" : ""} onClick={() => setRole("Worker")} aria-pressed={role === "Worker"}><UsersRound size={17} /><span><strong>Worker</strong><small>View your assigned jobs</small></span></button>
        </div>}
        {registering && <label className="login-label">Business name<input name="businessName" autoComplete="organization" placeholder="e.g. Coolflow Services" required minLength={2} /></label>}
        {registering && <label className="login-label">Your name<input name="name" autoComplete="name" placeholder="Full name" required minLength={2} /></label>}
        <label className="login-label">Email address<input type="email" name="email" autoComplete="username" placeholder={registering ? "you@yourbusiness.com" : role === "Owner" ? "owner@yourbusiness.com" : "worker@yourbusiness.com"} required /></label>
        <label className="login-label">Password<span className="login-password"><input type={showPassword ? "text" : "password"} name="password" autoComplete={registering ? "new-password" : "current-password"} placeholder={registering ? "At least 8 characters" : "Enter your password"} required minLength={registering ? 8 : 1} /><button type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span></label>
        {error && <p className="login-error" role="alert">{error}</p>}
        {!registering && <div className="login-options"><span className="login-text-button">Secure 7-day session</span></div>}
        <button type="submit" className="login-submit" disabled={busy}>{busy ? <LoadingText label={registering ? "Creating account…" : "Signing in…"} /> : <>{registering ? "Create owner account" : `Sign in as ${role}`}<ArrowRight size={17} /></>}</button>
        <button type="button" className="login-switch" disabled={busy} onClick={() => { setRegistering(value => !value); setError(""); }}>{registering ? "Already have an account? Sign in" : "New to Coolflow? Create an owner account"}</button>
        <div className="login-security"><span>PRIVATE TEAM WORKSPACE</span><span>COOLFLOW © {new Date().getFullYear()}</span></div>
      </form>
    </section>
  </main>;
}
