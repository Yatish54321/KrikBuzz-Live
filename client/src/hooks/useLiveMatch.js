import { useEffect, useRef, useState } from "react";
import { getJSON } from "../services/api.js";
import { mergeInningsSummaries } from "../services/inningsSummaries.js";
import { readPublicScorecard, savePublicScorecard } from "../services/offlineScorecard.js";
export function useLiveMatch(attempt) {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [inningsSummaries, setInningsSummaries] = useState([]);
  const [status, setStatus] = useState("connecting");
  const [error, setError] = useState("");
  const [leaderboardVersion, setLeaderboardVersion] = useState(0);
  const [liveMessages, setLiveMessages] = useState([]);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [cachedAt, setCachedAt] = useState(null);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => { window.removeEventListener("online", update); window.removeEventListener("offline", update); };
  }, []);
  useEffect(() => { if (online && status === "live" && match) savePublicScorecard(match); }, [match, online, status]);
  const last = useRef(0);
  useEffect(() => {
    const ctrl = new AbortController();
    let socket, retry, stopped = false;
    let delay = 500;
    function showCachedScore() {
      const cached = readPublicScorecard();
      setMatch(cached?.scorecard || null);
      setCachedAt(cached?.savedAt ?? null);
      setBalls([]); setInningsSummaries([]); setLiveMessages([]);
      setError(""); setStatus("offline");
      return Boolean(cached);
    }
    if (!online) { showCachedScore(); return () => ctrl.abort(); }
    last.current = 0; setCachedAt(null); setMatch(null); setBalls([]); setInningsSummaries([]); setError(""); setStatus("connecting");
    function recoverSummaries() {
      getJSON("/api/matches/demo/innings-summaries", ctrl.signal).then(data=>{
        if (!stopped && Array.isArray(data.summaries)) setInningsSummaries(items=>mergeInningsSummaries(items,data.summaries));
      }).catch(()=>{});
    }
    function connect() {
      if (stopped) return;
      const protocol = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(protocol + "//" + location.host + "/ws?matchId=demo&since=" + last.current);
      socket.onopen = () => {
        delay = 500; setStatus("live"); recoverSummaries();
        // Catch commentary completed for previously seen balls while disconnected.
        getJSON("/api/matches/demo/balls?since=" + Math.max(0,last.current-80), ctrl.signal)
          .then(data => {
            if (stopped) return;
            const recovered = new Map(data.balls.map(item => [item.sequence,item]));
            setBalls(items => items.map(item => {
              const patch = recovered.get(item.sequence);
              return patch?.commentary && patch.commentaryMode !== "awaiting-ai" &&
                (item.commentaryMode !== "gemini" || patch.commentaryMode === "gemini")
                ? {...item,commentary:patch.commentary,commentaryMode:patch.commentaryMode} : item;
            }));
          }).catch(() => {});
      };
      socket.onmessage = event => {
        let ball; try { ball = JSON.parse(event.data); } catch { return; }
        if (ball.type === "chat") { setLiveMessages(old=>[...old,ball.message].slice(-100)); return; }
        if (ball.type === "commentary") {
          setBalls(items => items.map(item => item.sequence === ball.sequence
            ? {...item,commentary:ball.commentary,commentaryMode:ball.commentaryMode} : item)); return;
        }
        if (ball.type === "innings-summary") { setInningsSummaries(items=>mergeInningsSummaries(items,[ball.inningsSummary])); return; }
        if (ball.type === "leaderboard") { setLeaderboardVersion(value=>value+1); return; }
        if (ball.type !== "ball" || !Number.isSafeInteger(ball.sequence) || ball.sequence <= last.current) return;
        last.current = ball.sequence;
        setBalls(items => [...items, ball].slice(-80));
        if (ball.inningsSummary) setInningsSummaries(items=>mergeInningsSummaries(items,[ball.inningsSummary]));
        setMatch(prev => ({ ...prev, sequence: ball.sequence, innings: ball.innings,
          battingTeam: ball.battingTeam, scoreboard: ball.scoreboard, matchNumber: ball.matchNumber, target: ball.target, result: ball.result, striker: ball.striker, nonStriker: ball.nonStriker }));
      };
      socket.onclose = () => { if (!stopped) { setStatus("reconnecting"); retry = setTimeout(connect, delay); delay = Math.min(delay * 2, 8000); } };
      socket.onerror = () => socket.close();
    }
    (async () => {
      try {
        const data = await getJSON("/api/matches", ctrl.signal);
        if (stopped) return;
        const initial = data.matches[0];
        if (!initial) { setMatch(false); setStatus("offline"); return; }
        const history = await getJSON("/api/matches/demo/balls?since=" + Math.max(0, initial.sequence - 80), ctrl.signal);
        if (stopped) return;
        const events = history.balls;
        const latest = events.at(-1);
        last.current = latest?.sequence || initial.sequence || 0;
        setBalls(events.slice(-80));
        setInningsSummaries(items=>mergeInningsSummaries(items,events.map(event=>event.inningsSummary)));
        recoverSummaries();
        setMatch(latest ? { ...initial, sequence: latest.sequence, innings: latest.innings, battingTeam: latest.battingTeam, scoreboard: latest.scoreboard, matchNumber: latest.matchNumber, target: latest.target, result: latest.result, striker: latest.striker, nonStriker: latest.nonStriker } : initial);
        connect();
      } catch (err) { if (!stopped && err.name !== "AbortError") { if (!showCachedScore()) setError("Could not load the match. Check the backend and retry."); } }
    })();
    return () => { stopped = true; ctrl.abort(); clearTimeout(retry); if (socket) socket.close(); };
  }, [attempt, online]);
  return { match, balls, status, error, leaderboardVersion, liveMessages, inningsSummaries, offlineReadOnly: !online || cachedAt !== null, cachedAt };
}




