import { useRef, useState } from "react";
import { requestJSON } from "../services/api.js";
import "./adminPresentation.css";

const outcomes = [
  ["0", "Dot ball"], ["1", "1 run"], ["2", "2 runs"], ["3", "3 runs"],
  ["4", "Four"], ["6", "Six"], ["wide", "Wide"], ["no-ball", "No-ball"], ["wicket", "Wicket"]
];

function AdminChatHistory({ session, matchNumber }) {
  const lastMatch = Number.isSafeInteger(matchNumber) ? matchNumber - 1 : 0;
  const [selected, setSelected] = useState("");
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const valid = /^\d+$/.test(selected) && Number.isSafeInteger(Number(selected)) && Number(selected) >= 1 && Number(selected) <= lastMatch;

  async function load(page = 1) {
    if (!valid || active.current) return;
    active.current = true;
    setBusy(true); setError("");
    try {
      const data = await requestJSON("/api/matches/demo/chat-history?matchNumber=" + Number(selected) + "&page=" + page, { token: session.token });
      setHistory(data);
    } catch (err) { setError(err.message || "Unable to load chat history. Try again."); }
    finally { setBusy(false); active.current = false; }
  }

  return <details className="operator-history">
    <summary>
      <span className="operator-action-heading"><span className="operator-action-tag">03</span><strong>Fan chat history</strong></span>
      <span className="operator-history-meta">Read only <span className="operator-history-chevron" aria-hidden="true">⌄</span></span>
    </summary>
    <div className="operator-history-body">
      {lastMatch < 1 ? <p>No completed matches yet. History will appear after this match.</p> : <>
        <p>Review messages from a completed match. Earlier unassigned chats are not included.</p>
        <form className="operator-history-form" onSubmit={event => { event.preventDefault(); load(); }}>
          <label htmlFor="history-match">Match number <small>1–{lastMatch}</small></label>
          <div><input id="history-match" type="number" min="1" max={lastMatch} step="1" required placeholder={String(lastMatch)} value={selected} disabled={busy} onChange={event => {setSelected(event.target.value);setHistory(null);setError("");}} />
          <button type="submit" disabled={busy || !valid}>{busy ? "Loading..." : "View history"}</button></div>
        </form>
      </>}
      {error && <p className="admin-error" role="alert">{error}</p>}
      {history && <section className="operator-history-result" aria-label={"Fan chat from match " + history.matchNumber} aria-live="polite">
        <div className="operator-history-result-heading"><strong>Match {history.matchNumber}</strong><span>Newest first</span></div>
        {!history.messages.length ? <p>No chat messages for this match.</p> : <ul className="operator-history-list">
          {history.messages.map(message => <li key={message.id}>
            <div><strong>{message.name}</strong><time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleString([], {month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</time></div>
            <p>{message.text}</p>
          </li>)}
        </ul>}
        <div className="operator-history-pages"><button type="button" disabled={busy || history.page<=1} onClick={()=>load(history.page-1)}>Previous</button><span>Page {history.page}</span><button type="button" disabled={busy || !history.hasMore || history.page>=1000} onClick={()=>load(history.page+1)}>Next</button></div>
      </section>}
    </div>
  </details>;
}

export default function AdminMatchControls({ session, online, matchNumber, scoreboard, sequence }) {
  const [outcome, setOutcome] = useState("0");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const active = useRef(false);

  async function submit(manual) {
    if (!online || active.current) return;
    active.current = true;
    setBusy(true); setNotice(""); setError("");
    try {
      const { ball } = await requestJSON("/api/matches/demo/" + (manual ? "record-delivery" : "simulate"), {
        token: session.token, ...(manual ? { method: "POST", body: { outcome } } : {})
      });
      const result = ball.wicket ? "Wicket" : ball.extraType === "wide" ? "Wide" : ball.extraType === "no-ball" ? "No-ball" : ball.runs + (ball.runs === 1 ? " run" : " runs");
      setNotice("Ball #" + ball.sequence + " recorded: " + result + (manual && outcome === "wicket" && !ball.wicket && ball.freeHit ? " (wicket not counted on a free hit)" : "") + " | " + ball.scoreboard.runs + "/" + ball.scoreboard.wickets);
    } catch (err) { setError(err.message || "Unable to record the delivery. Try again."); }
    finally { active.current = false; setBusy(false); }
  }

  return <section className="admin-controls admin-operator-panel" aria-label="Admin match controls">
    <div className="admin-controls-heading">
      <div className="operator-title">
        <span className="operator-emblem" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M5 5h14M5 12h14M5 19h14"/><circle cx="9" cy="5" r="2.5" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="2.5" fill="currentColor" stroke="none"/><circle cx="10" cy="19" r="2.5" fill="currentColor" stroke="none"/></svg>
        </span>
        <div><p className="eyebrow">ADMIN ONLY</p><h2>Match controls</h2></div>
      </div>
      <span className={"admin-status" + (online ? " operator-online" : " operator-offline")}><span aria-hidden="true" />{online ? "Live simulator" : "Reconnecting"}</span>
    </div>
    <p className="operator-description">The match continues automatically. Add a delivery or review completed match chats.</p>{scoreboard && <div className="operator-stats"><div><span>Legal balls</span><strong>{scoreboard.legalBalls} / 120</strong></div><div><span>Delivery sequence</span><strong>{sequence}</strong></div></div>}

    <div className="admin-actions">
      <div className="operator-action operator-simulate">
        <div className="operator-action-heading"><span className="operator-action-tag">01</span><h3>Simulate a delivery</h3></div>
        <p>Let the simulator choose the next ball.</p>
        <button type="button" className="admin-trigger" disabled={!online || busy} onClick={() => submit(false)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 12 7-12 7V5Z" fill="currentColor"/></svg>
          Trigger next ball
        </button>
      </div>

      <form className="admin-record operator-action" onSubmit={event => { event.preventDefault(); submit(true); }}>
        <div className="operator-action-heading"><span className="operator-action-tag">02</span><h3>Record delivery</h3></div>
        <p>Choose the outcome of the next ball.</p>
        <div className="operator-record-fields">
          <label htmlFor="admin-delivery" className="operator-field-label">Ball outcome</label>
          <select id="admin-delivery" value={outcome} onChange={event => setOutcome(event.target.value)} disabled={!online || busy}>
            {outcomes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <button type="submit" disabled={!online || busy}>Record ball</button>
        </div>
      </form>
    </div>

    <AdminChatHistory session={session} matchNumber={matchNumber} />
    <div aria-live="polite" className={"admin-feedback" + (busy ? " operator-pending" : "")}>{busy ? "Recording delivery..." : notice}</div>
    {error && <p className="admin-error" role="alert">{error}</p>}
  </section>;
}
