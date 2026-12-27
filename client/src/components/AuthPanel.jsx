import { useState } from "react";
import { requestJSON } from "../services/api.js";
import "./authPresentation.css";

export default function AuthPanel({ mode, onModeChange, onSuccess, onClose }) {
  const signup = mode === "signup";
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const data = await requestJSON("/api/auth/" + (signup ? "signup" : "login"), {
        method: "POST", body: { ...(signup ? { name } : {}), email, password }
      });
      onSuccess(data);
    } catch (err) { setError(!signup && err.message === "Invalid email or password" ? "Check your email and password. New here? Create an account below." : err.message); }
    finally { setBusy(false); }
  }
  return <section className="auth-panel" aria-labelledby="auth-title">
    <div className="auth-heading">
      <span className="auth-kicker"><i aria-hidden="true" />FAN ACCOUNT</span>
      <button type="button" onClick={onClose} className="auth-close" aria-label="Close and return to live match">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>
        Close
      </button>
    </div>
    <h2 id="auth-title">{signup ? "Create an account" : "Sign in"}</h2>
    <p className="auth-intro">{signup ? "Make your picks, earn points and join the match conversation." : "Your predictions, points and match conversation are waiting."}</p>
    <form onSubmit={submit} aria-busy={busy}>
      {signup && <label>Name<input autoComplete="name" required maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Your name" /></label>}
      <label>Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" /></label>
      <label>Password<input type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={signup ? 8 : undefined} required value={password} onChange={e => setPassword(e.target.value)} aria-describedby={signup ? "auth-password-hint" : undefined} placeholder="Enter your password" />
        {signup && <small className="auth-field-hint" id="auth-password-hint">At least 8 characters.</small>}
      </label>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <button className="auth-primary" disabled={busy}>
        <span>{busy ? "Please wait..." : signup ? "Join the Match" : "Sign in"}</span>
        {!busy && <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>}
      </button>
    </form>
    <button className="auth-switch" onClick={() => {onModeChange(signup ? "login" : "signup"); setError("");}}>{signup ? "Already registered? Sign in" : "New here? Create an account"}</button>
    <div className="auth-guest"><span aria-hidden="true" />Live scores remain available without an account.</div>
  </section>;
}
