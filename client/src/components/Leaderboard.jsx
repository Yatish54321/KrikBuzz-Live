import { useEffect, useState } from "react";
import { requestJSON } from "../services/api.js";
export default function Leaderboard({ version, status }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    requestJSON("/api/matches/demo/leaderboard").then(value => { if(active) {setRows(value.leaderboard);setError("");} }).catch(err => {if(active)setError(err.message);});
    return () => {active=false;};
  }, [version,status]);
  if(error) return <p role="alert" className="auth-error">{error}</p>;
  if(!rows) return <p className="empty">Loading leaderboard...</p>;
  if(!rows.length) return <div className="participation-card empty"><h3>Be the first to score</h3><p>No scored predictions yet. Rankings update as overs finish.</p></div>;
  return <div className="leaderboard-board"><div className="leaderboard-caption"><span>FAN RANKINGS</span><span className="score-label-light">Updated live</span></div><ol className="prediction-history leaderboard-list">{rows.map(row=><li key={row.userId} className={row.rank<=3?"rank-top rank-"+row.rank:""}><span className="rank-number" aria-label={"Rank "+row.rank}>{row.rank}</span><div className="rank-fan"><strong>{row.name}</strong><small>{row.predictions} {row.predictions===1?"prediction":"predictions"}</small></div><span className="rank-points"><strong>{row.points}</strong><small>pts</small></span></li>)}</ol></div>;
}
