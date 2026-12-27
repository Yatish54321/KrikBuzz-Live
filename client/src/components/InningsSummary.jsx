function SummaryHighlights({ summary }) {
  const mode = summary.mode === "gemini" ? "AI-generated highlights" : "Scorecard highlights";
  return <div className="innings-highlight-block">
    <div className="innings-summary-meta"><span>Match {summary.matchNumber} · Innings {summary.innings % 2 === 0 ? 2 : 1}</span><span className={"innings-summary-mode"+(summary.mode === "gemini" ? " summary-ai" : "")}>{mode}</span></div>
    <h3>{summary.battingTeam} <span>innings complete</span></h3>
    <ol className="innings-highlights">{summary.highlights.map((line, index) => <li key={index}><span aria-hidden="true">{index + 1}</span>{line.replace(/\b1 wickets\b/g,"1 wicket").replace(/\b1 runs\b/g,"1 run")}</li>)}</ol>
  </div>;
}
export default function InningsSummary({ summaries }) {
  const latest = summaries.at(-1);
  const earlier = summaries.length > 1 ? summaries[0] : null;
  return <section className="innings-summary" aria-labelledby="innings-summary-title">
    <div className="rail-card-heading"><span className="rail-icon innings-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 19h16M6 15v-4m6 4V6m6 9V9"/><circle cx="6" cy="11" r="1"/><circle cx="12" cy="6" r="1"/><circle cx="18" cy="9" r="1"/></svg></span><h2 id="innings-summary-title">Innings summary</h2></div>
    {latest ? <><div aria-live="polite"><SummaryHighlights summary={latest} /></div>{earlier && <details className="previous-innings"><summary><span><strong>Previous innings</strong><small>{earlier.battingTeam} · Match {earlier.matchNumber}</small></span><svg className="innings-chevron" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary><SummaryHighlights summary={earlier} /></details>}</> : <p className="innings-summary-empty">Three highlights will appear when an innings ends.</p>}
  </section>;
}