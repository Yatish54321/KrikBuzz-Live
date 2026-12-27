import { useState } from "react";
function deliveryLabel(ball) {
  return ball.wicket ? "W" : ball.extraType === "wide" ? "WD" : ball.extraType === "no-ball" ? "NB" : String(ball.totalRuns);
}
function deliveryText(ball) {
  return ball.wicket ? ball.batter + " is out." : ball.extraType ? ball.totalRuns + " extra run" + (ball.totalRuns !== 1 ? "s" : "") + ", " + ball.extraType + "." : ball.batter + " scores " + ball.runs + (ball.runs === 1 ? " run." : " runs.");
}
function deliveryClass(ball) {
  return "ball-result " + (ball.wicket ? "wicket" : ball.runs >= 4 ? "boundary" : "");
}
export function LatestCommentary({ balls, placement, status }) {
  const ball = balls.at(-1);
  return <section className={"latest-commentary latest-"+placement} aria-label="Latest commentary">
    <div className="latest-commentary-heading"><div className="rail-card-heading"><span className="rail-icon commentary-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 12h3m3-5v10m4-14v18m4-14v10m3-5h1"/></svg></span><h2>Live commentary</h2></div><span className={"commentary-live-tag "+(status === "live" ? "is-live" : "")}>{status === "live" ? "Live" : "Connecting"}</span></div>
    {ball ? <div className="latest-commentary-body" aria-live="polite">
      <span className={deliveryClass(ball)}>{deliveryLabel(ball)}</span>
      <div><div className="latest-commentary-meta">{ball.over-1}.{ball.ball} &middot; {ball.scoreboard.runs}/{ball.scoreboard.wickets}</div>
      {ball.commentaryMode === "gemini" && <span className="ai-generated-badge">AI-generated commentary</span>}
      <p>{ball.commentary || deliveryText(ball)}</p></div>
    </div> : <p className="empty">Waiting for the next delivery...</p>}
  </section>;
}
export default function BallFeed({ balls }) {
  const [visible, setVisible] = useState(20);
  if (!balls.length) return <p className="empty" role="status">Awaiting the first delivery...</p>;
  return <><ol className="ball-feed" aria-label="Latest balls">
    {[...balls].reverse().slice(0,visible).map(ball => <li key={ball.sequence}>
      <span className="ball-number">{ball.over - 1}.{ball.ball}</span>
      <span className={deliveryClass(ball)}>{deliveryLabel(ball)}</span>
      <div>{ball.commentaryMode === "gemini" && <span className="ai-generated-badge">AI-generated commentary</span>}<strong>{ball.commentary || deliveryText(ball)}</strong><small>Score: {ball.scoreboard.runs}/{ball.scoreboard.wickets}</small></div>
    </li>)}
  </ol>{visible < balls.length && <div className="feed-more"><button type="button" onClick={()=>setVisible(count=>count+20)}>Show more</button></div>}</>;
}