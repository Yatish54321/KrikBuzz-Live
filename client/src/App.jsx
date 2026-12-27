import { useEffect, useState } from "react";
import Scoreboard from "./components/Scoreboard.jsx";
import MatchResultNotice, { useMatchResult } from "./components/MatchResultNotice.jsx";
import AdminMatchControls from "./components/AdminMatchControls.jsx";
import InningsSummary from "./components/InningsSummary.jsx";
import WicketPush from "./components/WicketPush.jsx";
import BallFeed, { LatestCommentary } from "./components/BallFeed.jsx";
import AuthPanel from "./components/AuthPanel.jsx";
import PredictionsPanel from "./components/PredictionsPanel.jsx";
import Leaderboard from "./components/Leaderboard.jsx";
import ChatPanel from "./components/ChatPanel.jsx";
import AskPanel from "./components/AskPanel.jsx";
import { useLiveMatch } from "./hooks/useLiveMatch.js";
import { requestJSON } from "./services/api.js";

const tabs = ["Ball-by-ball", "Predictions", "Leaderboard", "Fan chat", "Ask the Match"];
const compactTabs = ["Balls", "Predict", "Ranks", "Chat", "Ask"];
function TabIcon({ index }) {
  const shapes = [
    <><path d="M4 6h16M4 12h16M4 18h16"/><circle cx="5" cy="6" r="1.5" fill="currentColor"/><circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="5" cy="18" r="1.5" fill="currentColor"/></>,
    <><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><path d="M12 12l7-7"/></>,
    <><path d="M5 20V12h4v8M10 20V4h4v16M15 20v-5h4v5M3 20h18"/></>,
    <path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 3v-5H3V7a2 2 0 0 1 2-2z"/>,
    <><path d="M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3zM19 15l1 2.5 2 1-2 1-1 2.5-1-2.5-2-1 2-1 1-2.5z"/></>
  ];
  return <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{shapes[index]}</svg>;
}
export default function App() {
  const [tab, setTab] = useState(tabs[0]);
  const [session, setSession] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem("cb-session")); } catch { return null; }
  });
  const modeFromPath = () => location.pathname === "/signup" ? "signup" : ["/signin", "/login"].includes(location.pathname) ? "login" : null;
  const [authMode, setAuthModeState] = useState(modeFromPath);
  function setAuthMode(mode) {
    const path = mode === "signup" ? "/signup" : mode === "login" ? "/signin" : "/";
    if (location.pathname !== path) history.pushState(null, "", path);
    setAuthModeState(mode);
  }
  useEffect(() => {
    const syncRoute = () => setAuthModeState(modeFromPath());
    window.addEventListener("popstate", syncRoute);
    return () => window.removeEventListener("popstate", syncRoute);
  }, []);
  const [attempt, setAttempt] = useState(0);
  const { match, balls, status, error, leaderboardVersion, liveMessages, inningsSummaries, offlineReadOnly, cachedAt } = useLiveMatch(attempt);
  const lastResult = useMatchResult(balls);
  useEffect(() => {
    if (!session?.token || offlineReadOnly) return;
    let active = true;
    requestJSON("/api/auth/me", { token: session.token }).catch(error => {
      if (active && error.status === 401) {
        sessionStorage.removeItem("cb-session"); setSession(null);
      }
    });
    return () => { active = false; };
  }, [session,status,offlineReadOnly]);
  function signIn(data) {
    sessionStorage.setItem("cb-session", JSON.stringify(data)); setSession(data); setAuthMode(null);
  }
  function signOut() { sessionStorage.removeItem("cb-session"); setSession(null); }
  return <>
    <header className="topbar">
      <div className="brand"><span className="brand-mark">KB</span><span>KrikBuzz <b>Live</b></span></div>
      <span className="connection-status-sr" role="status">{status === "live" ? "Live" : status === "reconnecting" ? "Reconnecting..." : status === "offline" ? "Offline" : "Connecting..."}</span>
      <div className="account-actions">{offlineReadOnly ? <span>Read-only</span> : session ? <div className="signed-account-control" aria-label="Signed-in account"><span className="account-profile"><span className="account-avatar" aria-hidden="true">{session.user.name?.charAt(0).toUpperCase() || "F"}</span><span><strong>{session.user.name}</strong><small>{session.user.role === "admin" ? "Admin" : "Fan"}</small></span></span><button className="signout-button account-signin" onClick={signOut}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 17l5-5-5-5m5 5H3m12-8h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5"/></svg>Sign out</button></div> : <><button className="account-signin" onClick={() => setAuthMode("login")}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-2a7 7 0 0 1 14 0v2"/></svg>Sign in</button><button className="account-signup" onClick={() => setAuthMode("signup")}>Sign up<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg></button></>}</div>
    </header>
    {offlineReadOnly ? <main className="container offline-scorecard">
      <div className="intro"><p className="eyebrow">OFFLINE / SAVED SCORECARD</p><h1>Last known match score</h1></div>
      <div className="offline-notice" role="status">
        <strong>Not live. You are viewing a saved scorecard.</strong>
        {cachedAt ? <span>Last updated: <time dateTime={new Date(cachedAt).toISOString()}>{new Date(cachedAt).toLocaleString()}</time></span> : <span>No score has been saved yet. Connect once to load the match.</span>}
        <span>Live updates, sign-in, predictions, chat and Ask return when you reconnect.</span>
      </div>
      {match ? <Scoreboard match={match} offline /> : <p className="empty">No saved scorecard available.</p>}
      {navigator.onLine && <button className="offline-retry" type="button" onClick={() => setAttempt(x => x + 1)}>Try reconnecting</button>}
    </main> : authMode ? <main className="auth-page login-page">
      <div className="auth-layout">
        <AuthPanel key={authMode} mode={authMode} onModeChange={setAuthMode} onSuccess={signIn} onClose={() => setAuthMode(null)} />
        <aside className="login-score" aria-label="Live match score">
          <span className={"live-pill "+(status === "live" ? "is-live" : "")}><i aria-hidden="true" />{status === "live" ? "LIVE DEMO T20" : "CONNECTING"}</span>
          {match ? <><h2>{match.title}</h2><p>{match.battingTeam} batting</p>
            <div className="mini-score" aria-live="polite">{match.scoreboard.runs}/{match.scoreboard.wickets}</div>
            <p>{match.scoreboard.overs} / 20 overs</p>
            {match.target != null && <p>Target: {match.target}</p>}
          </> : <p>Loading score...</p>}
          <div className="join-invite">
            <span className="join-kicker">YOUR NEXT MOVE</span>
            <h3>Don&apos;t just watch the match. Play along.</h3>
            <p>How many runs will the next over bring?</p>
            <div className="prediction-preview" aria-label="Prediction options preview"><span>0-5 <small>runs</small></span><span>6-10 <small>runs</small></span><span>11+ <small>runs</small></span></div>
            <small className="preview-note">Earn points for correct predictions and climb the leaderboard.</small>
            {authMode === "login" && <button className="join-cta" onClick={() => setAuthMode("signup")}>Join the Match</button>}
          </div>
        </aside>
      </div>
    </main> : <main className="container">
      <div className="intro match-intro"><div className="match-intro-copy"><p className="eyebrow">T20 cricket simulation</p><h1>Live <span>Cricket</span><svg className="heading-wicket" viewBox="0 0 52 48" fill="none" aria-hidden="true" focusable="false"><path className="wicket-ground" d="M16 42h32" stroke="#d2e2f7" strokeWidth="2" strokeLinecap="round"/><g stroke="#356bb5" strokeWidth="3.2" strokeLinecap="round"><path d="M26 10v30M34 10v30M42 10v30M25 8h9M34 8h9"/></g><g className="heading-ball"><circle cx="9" cy="34" r="5" fill="#ce534a"/><path d="m6 31 6 6" stroke="#fff" strokeWidth=".8" strokeLinecap="round"/></g></svg></h1><p>Live scores, ball-by-ball commentary and fan predictions.</p></div></div>
      {match && match.storage === "memory" && <p className="dev-notice">Temporary demo: live match data may not be saved.</p>}
      <div className="match-shell"><div className="match-primary">{error ? <section className="empty" role="alert">{error}<button onClick={() => setAttempt(x => x + 1)}>Retry</button></section> : match === null ? <p className="empty" role="status">Loading match...</p> : match === false ? <p className="empty">No matches available.</p> : <Scoreboard match={match} balls={balls} status={status} lastResult={lastResult} />}
      </div><aside className="match-rail" aria-label="Match extras">{match && !error && <><LatestCommentary balls={balls} status={status} placement="rail" /><InningsSummary summaries={inningsSummaries} /><WicketPush session={session} online={status === "live"} /></>}</aside><div className="match-content">
      {match && !error && lastResult.result && !lastResult.prominent && <MatchResultNotice result={lastResult.result} currentMatchNumber={match.matchNumber} />}
      {match && !error && session?.user?.role === "admin" && <AdminMatchControls session={session} online={status === "live"} matchNumber={match.matchNumber} scoreboard={match.scoreboard} sequence={match.sequence} />}


      <nav className="tabs" aria-label="Match details">{tabs.map((item,index) => <button key={item} className={tab === item ? "selected" : ""} aria-pressed={tab === item} aria-label={item} data-short={compactTabs[index]} onClick={() => setTab(item)}><TabIcon index={index} /><span>{item}</span></button>)}</nav>
      <section className="panel" aria-label={tab}><div className="panel-heading"><div className="panel-title"><TabIcon index={tabs.indexOf(tab)} /><h2>{tab}</h2></div>{tab === tabs[0] && <span className="panel-meta">LATEST FIRST</span>}</div>{tab === tabs[0] ? <BallFeed balls={balls} /> : tab === "Predictions" ? <PredictionsPanel session={session} sequence={match?.sequence} version={leaderboardVersion} onSignIn={()=>setAuthMode("login")} /> : tab === "Leaderboard" ? <Leaderboard version={leaderboardVersion} status={status} /> : tab === "Fan chat" ? <ChatPanel key={match?.matchNumber ?? "waiting"} matchNumber={match?.matchNumber} session={session} liveMessages={liveMessages} status={status} onSignIn={()=>setAuthMode("login")} /> : tab === "Ask the Match" ? <AskPanel /> : <p className="empty">This feature will be implemented in the next mandatory development stages.</p>}</section>
      </div></div>  </main>}
  </>;
}







