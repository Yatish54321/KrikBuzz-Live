import { useEffect, useRef, useState } from "react";
import { requestJSON } from "../services/api.js";
const examples=["Who is the top scorer?","What is the current score?","What is the current run rate?","What is the target?"];
export default function AskPanel() {
  const [question,setQuestion]=useState("");
  const [answers,setAnswers]=useState([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [listening,setListening]=useState(false);
  const [voiceStatus,setVoiceStatus]=useState("");
  const recognition=useRef(null);
  const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
  useEffect(()=>()=>{const active=recognition.current;recognition.current=null;if(active){active.onresult=active.onerror=active.onend=null;try{active.abort();}catch{}}},[]);
  function toggleVoice() {
    if (!Recognition || busy) return;
    if (recognition.current) { try { recognition.current.stop(); } catch {} return; }
    try {
      const recorder=new Recognition();
      recognition.current=recorder;
      recorder.lang=navigator.language || "en-IN";
      recorder.continuous=false;
      recorder.interimResults=false;
      recorder.onstart=()=>{setListening(true);setVoiceStatus("Listening… speak your cricket question.");};
      recorder.onresult=event=>{
        const transcript=Array.from(event.results).map(result=>result[0]?.transcript || "").join(" ").trim();
        if(transcript){setQuestion(transcript.slice(0,300));setVoiceStatus("Transcribed. Review the question, then press Ask.");}
        else setVoiceStatus("No words heard. Try again or type your question.");
      };
      recorder.onerror=event=>{
        setVoiceStatus(event.error==="not-allowed" || event.error==="service-not-allowed" ? "Microphone permission was denied. You can type your question." :
          event.error==="no-speech" ? "No speech detected. Try again or type." :
          event.error==="audio-capture" ? "No microphone is available. You can type instead." :
          "Voice recognition is unavailable. Type your question instead.");
      };
      recorder.onend=()=>{recognition.current=null;setListening(false);setVoiceStatus(previous=>previous.startsWith("Listening")?"Listening stopped. You can type or try again.":previous);};
      setListening(true);setVoiceStatus("Starting microphone…");recorder.start();
    } catch {recognition.current=null;setListening(false);setVoiceStatus("Could not start voice recognition. You can type your question.");}
  }
  async function ask(value) {
    if(busy||listening||!value.trim())return;
    setBusy(true);setError("");
    try {
      const result=await requestJSON("/api/matches/demo/ask",{method:"POST",body:{question:value}});
      setAnswers(old=>[{question:value,answer:result.answer,mode:result.mode},...old].slice(0,10));setQuestion("");
    } catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  return <>
    <p className="eyebrow">MATCH QUESTIONS</p>
    <p>Ask about the match. Answers use only recorded match data.</p>
    <p className="ask-suggestions-label">Try a question</p><div className="ask-examples">{examples.map(value=><button key={value} disabled={busy||listening} onClick={()=>ask(value)}>{value}</button>)}</div>
    <form className="chat-form" onSubmit={event=>{event.preventDefault();ask(question);}}>
      <label htmlFor="ask-question">Your question</label><div><input id="ask-question" value={question} maxLength={300} onChange={event=>setQuestion(event.target.value)} placeholder="Ask about the live match..." /><button disabled={busy||listening||!question.trim()}>{busy?"Checking...":"Ask"}</button></div>
    </form>
    <div className="ask-voice">
      {Recognition ? <button type="button" className="ask-voice-button" aria-pressed={listening} disabled={busy} onClick={toggleVoice}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M9 22h6"/></svg>
        {listening ? "Stop listening" : "Speak your question"}
      </button> : <span className="voice-unavailable">Voice input is not supported in this browser. You can type your question.</span>}
      <p role="status" aria-live="polite">{voiceStatus}</p>
    </div>
    {error&&<p className="auth-error" role="alert">{error}</p>}
    <div aria-live="polite">{answers.map((item,index)=><article className="ask-answer" key={index}>{item.mode === "gemini" && <span className="ai-generated-badge">AI-assisted answer</span>}<strong>{item.question}</strong><p>{item.answer}</p><small>{item.mode === "gemini" ? "AI-assisted, recorded facts" : item.mode === "grounded-refusal" ? "Not available in match data" : "Recorded facts"}</small></article>)}</div>
  </>;
}
