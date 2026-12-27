import MatchResultNotice from "./MatchResultNotice.jsx";

const abbreviation = name => name === "India" ? "IND" : name === "Australia" ? "AUS" : (name || "").slice(0, 3).toUpperCase();
function starPoints(cx, cy, outer, inner, points = 7) {
  return Array.from({length: points*2}, (_, i) => {
    const angle = -Math.PI/2 + i*Math.PI/points, radius = i%2 ? inner : outer;
    return (cx+Math.cos(angle)*radius)+","+(cy+Math.sin(angle)*radius);
  }).join(" ");
}
function TeamFlag({team}) {
  if (team === "India") return <svg className="team-flag" viewBox="0 0 90 60" preserveAspectRatio="none" aria-hidden="true">
    <path fill="#ff9933" d="M0 0h90v20H0z"/><path fill="#fff" d="M0 20h90v20H0z"/><path fill="#138808" d="M0 40h90v20H0z"/>
    <g stroke="#000080" strokeWidth=".75" fill="none"><circle cx="45" cy="30" r="8.3"/><circle cx="45" cy="30" r="1.25" fill="#000080"/>{Array.from({length:24},(_,i)=><path key={i} d="M45 30v-8" transform={"rotate("+i*15+" 45 30)"}/>)}</g>
  </svg>;
  if (team === "Australia") return <svg className="team-flag" viewBox="0 0 120 60" preserveAspectRatio="none" aria-hidden="true">
    <path fill="#012169" d="M0 0h120v60H0z"/>
    <svg width="60" height="30" viewBox="0 0 60 30" overflow="hidden"><path stroke="#fff" strokeWidth="6" d="M0 0l60 30M60 0L0 30"/><path stroke="#c8102e" strokeWidth="2.5" d="M0 0l60 30M60 0L0 30"/><path stroke="#fff" strokeWidth="10" d="M30 0v30M0 15h60"/><path stroke="#c8102e" strokeWidth="6" d="M30 0v30M0 15h60"/></svg>
    <g fill="#fff">{[[30,45,7.5,7],[90,9,4,7],[77,26,4,7],[90,50,4,7],[103,23,4,7],[96,33,2.6,5]].map(([x,y,r,n])=><polygon key={x+"-"+y} points={starPoints(x,y,r,r*.39,n)}/>)}</g>
  </svg>;
  return <span className="team-fallback">{abbreviation(team)}</span>;
}
function deliveryInfo(ball) {
  const label = ball.wicket ? "W" : ball.extraType === "wide" ? "WD" : ball.extraType === "no-ball" ? "NB" : String(ball.totalRuns);
  return { label, kind: ball.wicket ? "wicket" : ball.extraType ? "extra" : ball.runs >= 4 ? "boundary" : "" };
}

export default function Scoreboard({ match, balls = [], status = "connecting", offline = false, lastResult = null }) {
  const score = match.scoreboard;
  const teams = match.teams || [match.battingTeam];
  const inningsBalls = balls.filter(ball => ball.innings === match.innings && ball.sequence <= match.sequence);
  const recent = inningsBalls.slice(-6);
  const lastBall = inningsBalls.at(-1);
  const overBalls = lastBall ? inningsBalls.filter(ball => ball.over === lastBall.over) : [];
  const live = !offline && status === "live";
  const progress = Math.max(0, Math.min(100, score.legalBalls / 120 * 100));
  return <section className={"scorecard broadcast-card broadcast-"+(match.battingTeam === "Australia" ? "aus" : "ind")} aria-labelledby="score-title">
    <div className="match-meta"><span>T20 · Match {match.matchNumber || 1} · Innings {(match.innings - 1) % 2 + 1}</span><span className={"waiting "+(live ? "is-live" : "")}>{live && <i aria-hidden="true" />}{offline ? "Last saved score" : live ? "Live" : status === "reconnecting" ? "Reconnecting" : "Connecting"}</span></div>
    <h2 id="score-title">{match.title}</h2>
    <div className="score-teams" aria-label="Match teams">{teams.map((team,index) => <div key={team} className={"score-team score-team-"+abbreviation(team).toLowerCase()+" "+(team === match.battingTeam ? "batting" : "")} style={{gridColumn:index===1?3:1}}><span className={"team-emblem team-"+abbreviation(team).toLowerCase()}><TeamFlag team={team} /></span><span><strong>{team}</strong><small>{team === match.battingTeam ? "Batting now" : "Bowling"}</small></span>{team===match.battingTeam&&<i className="batting-dot" aria-hidden="true"/>}</div>)}{teams.length===2&&<span className="team-versus" aria-hidden="true">VS</span>}</div>
    {!offline && lastResult?.prominent && <MatchResultNotice result={lastResult.result} prominent currentMatchNumber={match.matchNumber} />}
    <div className="score-main">
      <div className="score-value-stack"><div className="team"><span className="score-side-name">{match.battingTeam}</span><span>LIVE SCORE</span></div>
        <div className="score" aria-live={offline ? "off" : "polite"}><span key={score.runs+"-"+score.wickets} className="score-tick">{score.runs}<span className="score-divider">/</span>{score.wickets}</span></div></div>
      <div className="score-overs"><strong>{score.overs}</strong><span>OF 20 OVERS</span></div>
    </div>
    <div className="innings-meter" role="progressbar" aria-label="Innings progress" aria-valuemin={0} aria-valuemax={120} aria-valuenow={score.legalBalls}><span style={{width: progress+"%"}} /></div>
    <div className="score-rates"><span>Run rate <strong>{score.runRate.toFixed(2)}</strong></span>{match.target != null && score.legalBalls < 120 && match.target > score.runs && <span>Required rate <strong>{(6 * (match.target - score.runs) / (120 - score.legalBalls)).toFixed(2)}</strong></span>}</div>
    {match.striker && <div className="batting-line"><span className="score-label">BATTING NOW</span><div><strong>{match.striker}</strong><small> facing next ball</small></div><div>{match.nonStriker}</div></div>}
    {match.target != null && <p className="chase-line">Target {match.target} <span>Need <strong>{Math.max(0, match.target - score.runs)}</strong> from <strong>{Math.max(0,120 - score.legalBalls)}</strong> balls</span></p>}
    {!offline && <div className="delivery-overview">
      <div className="recent-deliveries"><span className="score-label">RECENT DELIVERIES</span>{recent.length ? <div className="delivery-chips" aria-label="Recent deliveries, latest last">{recent.map(ball=>{const {label,kind}=deliveryInfo(ball);return <span className={"delivery-chip "+kind} key={ball.sequence} title={"Ball "+(ball.over-1)+"."+ball.ball+": "+label}>{label}</span>})}</div> : <span className="recent-empty">Waiting for deliveries</span>}</div>
      <div className="current-over" data-sequence={lastBall?.sequence} data-over={lastBall?.over}>
        <div className="over-heading"><span className="score-label">{lastBall ? (lastBall.overComplete || lastBall.inningsComplete ? "LAST OVER" : "CURRENT OVER") + " " + lastBall.over : "CURRENT OVER"}</span>{Number.isFinite(lastBall?.overRuns) && <strong>{lastBall.overRuns} {lastBall.overRuns === 1 ? "run" : "runs"}</strong>}</div>
        {overBalls.length ? <div className="delivery-chips" aria-label={"Over "+lastBall.over+" deliveries, latest last"}>{overBalls.map(ball=>{const {label,kind}=deliveryInfo(ball); const value=ball.extraType ? label+"+"+ball.totalRuns : ball.wicket && ball.totalRuns>0 ? label+"+"+ball.totalRuns : label;return <span className={"delivery-chip "+kind} key={ball.sequence} title={"Ball "+(ball.over-1)+"."+ball.ball+": "+ball.totalRuns+" runs"+(ball.extraType?", "+ball.extraType:"")+(ball.wicket?", wicket":"")}>{value}</span>})}</div> : <span className="recent-empty">Waiting for the next ball</span>}
      </div>
    </div>}
    {offline && match.result && <p role="status"><strong>{match.result}</strong></p>}
  </section>;
}