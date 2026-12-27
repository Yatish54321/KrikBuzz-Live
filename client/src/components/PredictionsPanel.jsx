import { useEffect, useState } from "react";
import { requestJSON } from "../services/api.js";
const choices = ["0-5", "6-10", "11+"];
export default function PredictionsPanel({ session, sequence, version, onSignIn }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [visibleHistory, setVisibleHistory] = useState(12);
  useEffect(() => {
    if (!session || session.user.role === "admin") return;
    let active = true;
    requestJSON("/api/matches/demo/predictions", { token: session.token })
      .then(value => { if (active) { setData(value); setError(""); } })
      .catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [session, sequence, version, reload]);
  if (!session) return <div className="participation-card prediction-guest"><div><span className="eyebrow">NEXT OVER</span><h3>Predict the next over</h3><p>Pick the runs and earn points.</p></div><div className="guest-picks" aria-label="Prediction choices preview">{choices.map(bucket=><span key={bucket}><strong>{bucket}</strong><small>runs</small></span>)}</div><button className="participation-button" onClick={onSignIn}>Sign in</button></div>;
  if (session.user.role === "admin") return <div className="participation-card"><span className="eyebrow">FAIR PLAY</span><h3>Fan predictions</h3><p>As a score operator, you can view the leaderboard but cannot submit predictions.</p></div>;
  const window = data?.window;
  const current = data?.predictions.find(row => row.innings === window?.innings && row.over === window?.over);
  async function vote(bucket) {
    if (!window || busy || current) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await requestJSON("/api/matches/demo/predictions", { method: "POST", token: session.token, body: { ...window, bucket } });
      setMessage("Prediction submitted. Your pick is locked in.");
    } catch (err) { setError(err.message); }
    finally { setReload(n=>n+1); setBusy(false); }
  }
  return <>
    <div className="prediction-summary"><div><span>Total points</span><strong aria-live="polite">{data ? data.predictions.reduce((sum,row)=>sum+row.points,0) : "--"}</strong></div><div><span>Completed predictions</span><strong>{data?.predictions.filter(row=>row.status==="scored").length ?? "--"}</strong></div></div>
    <div className="prediction-game"><p className="eyebrow">NEXT OVER CHALLENGE</p>
    <h3>{window ? "Innings " + ((window.innings-1)%2+1) + " / Over " + window.over : data ? "Waiting for the next over" : "Loading next over..."}</h3>
    <p className="panel-description">Pick the total runs before the over begins.</p><div className="point-rules"><span><strong>10</strong> points · correct range</span><span><strong>3</strong> points · adjacent range</span></div>
    <div className="prediction-options">{choices.map(bucket=><button key={bucket} className={current?.bucket===bucket?"picked":""} disabled={!window || busy || !!current} onClick={()=>vote(bucket)}><strong>{bucket}</strong><small>runs</small></button>)}</div>
    {current && <p role="status">Your pick: {current.bucket} runs. Waiting for the over to finish.</p>}
    {message && <p role="status">{message}</p>}
    {error && <p className="auth-error" role="alert">{error}</p>}
    </div><h3 className="panel-subheading">My predictions</h3>
    {data?.predictions.length ? <><ul className="prediction-history">{data.predictions.slice(0,visibleHistory).map(row=><li key={row.innings+"-"+row.over}><strong>Match {Math.ceil(row.innings/2)} / Innings {(row.innings-1)%2+1} / Over {row.over}</strong><span>{row.bucket} runs</span><span>{row.status === "scored" ? row.actualRuns+" actual / +"+row.points+" pts" : row.status==="void" ? "Over not played" : "Pending"}</span></li>)}</ul>{data.predictions.length > visibleHistory && <div className="feed-more"><button type="button" onClick={()=>setVisibleHistory(count=>count+12)}>Show more</button></div>}</> : <p className="empty" role="status">{data ? "No predictions yet." : "Loading your predictions..."}</p>}
  </>;
}


