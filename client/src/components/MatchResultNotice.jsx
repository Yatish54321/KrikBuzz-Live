import { useEffect, useState } from "react";
const RESULT_HOLD_MS = 10000;
export function useMatchResult(balls) {
  const latest = [...balls].reverse().find(ball => ball.result && ball.inningsComplete);
  const [result, setResult] = useState(null);
  const [prominent, setProminent] = useState(false);
  useEffect(() => {
    if (latest) setResult(previous => !previous || latest.sequence > previous.sequence ? latest : previous);
  }, [latest?.sequence]);
  useEffect(() => {
    if (!result) return;
    const recent = Date.now() - Date.parse(result.timestamp) < RESULT_HOLD_MS;
    setProminent(recent);
    if (!recent) return;
    const timer = setTimeout(() => setProminent(false), RESULT_HOLD_MS);
    return () => clearTimeout(timer);
  }, [result?.sequence]);
  return { result, prominent };
}
export default function MatchResultNotice({ result, prominent = false, currentMatchNumber }) {
  if (!result) return null;
  const nextMatch = currentMatchNumber > result.matchNumber;
  const winner = result.result.startsWith("India won") ? "india" : result.result.startsWith("Australia won") ? "australia" : "neutral";
  const summary = result.result.replace(/\b1 wickets\b/g, "1 wicket").replace(/\b1 runs\b/g, "1 run");
  return <section className={"match-result-notice winner-"+winner + (prominent ? " match-result-prominent" : "")} aria-label="Completed match result" role="status">
    <div><span className="match-result-kicker">{prominent ? "MATCH COMPLETE" : "LAST MATCH RESULT"} / MATCH {result.matchNumber}</span><strong>{summary}</strong></div>
    <span className="match-result-meta">Final chase: {result.scoreboard.runs}/{result.scoreboard.wickets} ({result.scoreboard.overs} overs){nextMatch ? " | Match " + currentMatchNumber + " now live" : ""}</span>
  </section>;
}
