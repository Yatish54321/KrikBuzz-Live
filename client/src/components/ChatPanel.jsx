import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { requestJSON } from "../services/api.js";
function merge(previous, incoming, matchNumber) {
  const scoped = Number.isSafeInteger(matchNumber) ? [...previous,...incoming].filter(row=>row?.matchNumber===matchNumber) : [];
  const map = new Map(scoped.map(row=>[row.id,row]));
  return [...map.values()].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)).slice(-100);
}
export default function ChatPanel({session,liveMessages,status,onSignIn,matchNumber}) {
  const [messages,setMessages]=useState([]);
  const [text,setText]=useState("");
  const [loading,setLoading]=useState(true);
  const [roomReady,setRoomReady]=useState(false);
  const [moderation,setModeration]=useState("preview");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const listRef=useRef(null);
  const followLatest=useRef(true);
  const [showLatest,setShowLatest]=useState(false);
  function scrollToLatest() {
    followLatest.current=true;
    if(listRef.current) listRef.current.scrollTop=listRef.current.scrollHeight;
    setShowLatest(false);
  }
  function onChatScroll() {
    const box=listRef.current;
    if(!box)return;
    followLatest.current=box.scrollHeight-box.scrollTop-box.clientHeight<55;
    setShowLatest(!followLatest.current);
  }
  useLayoutEffect(()=>{
    if(followLatest.current && listRef.current) listRef.current.scrollTop=listRef.current.scrollHeight;
  },[messages.at(-1)?.id]);
  useEffect(()=>{
    if(!Number.isSafeInteger(matchNumber))return;
    let active=true;
    requestJSON("/api/matches/demo/chat").then(data=>{
      if(!active)return;
      if(data.matchNumber!==matchNumber){setRoomReady(false);setLoading(false);return;}
      setMessages(old=>merge(old,data.messages,matchNumber));
      setModeration(data.moderation || "preview");
      setRoomReady(true);setLoading(false);setError("");
    }).catch(err=>{if(active){setError(err.message);setLoading(false);}});
    return ()=>{active=false;};
  },[status,matchNumber]);
  useEffect(()=>{setMessages(old=>merge(old,liveMessages,matchNumber));},[liveMessages,matchNumber]);
  async function submit(event) {
    event.preventDefault(); if(!text.trim() || busy || !session || !roomReady)return;
    setBusy(true);setError("");
    try {
      const response=await requestJSON("/api/matches/demo/chat",{method:"POST",token:session.token,body:{text,matchNumber}});
      if(response.message?.matchNumber!==matchNumber)return;
      followLatest.current=true;setShowLatest(false);setMessages(old=>merge(old,[response.message],matchNumber));setText("");
    } catch(err){setError(err.message);}
    finally{setBusy(false);}
  }
  return <>
    <div className="panel-context"><span className={"room-indicator "+(status === "live" ? "is-live" : "")} aria-hidden="true"></span><strong>Match room{Number.isSafeInteger(matchNumber) ? " "+matchNumber : ""}</strong><span className="context-subtitle">India vs Australia</span></div>
    <p className="chat-note">Keep it respectful. Up to five messages every ten seconds. {moderation === "gemini" ? "Messages are moderated." : moderation === "unavailable" ? "Posting is temporarily unavailable." : "Messages are checked."}</p>
    {loading?(session?<p className="empty" role="status">Loading chat...</p>:null):!messages.length?(session?<div className="chat-list chat-empty"><strong>{roomReady ? "No messages yet" : "Chat is getting ready"}</strong><span>{roomReady ? "Start the match conversation." : "Try again shortly."}</span></div>:null):<ul ref={listRef} onScroll={onChatScroll} className="chat-list" role="log" aria-label="Fan messages">{messages.map(msg=><li key={msg.id} className={session?.user.id === msg.authorId ? "chat-own" : "chat-other"}><div className="chat-bubble"><strong>{session?.user.id === msg.authorId ? "You" : msg.name}</strong><time dateTime={msg.createdAt}>{new Date(msg.createdAt).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</time><p>{msg.text}</p></div></li>)}</ul>}
    {showLatest && <button type="button" className="latest-message" onClick={scrollToLatest}>Jump to latest messages</button>}
    {error&&<p role="alert" className="auth-error">{error}</p>}
    {session?<form className="chat-form" onSubmit={submit}><label htmlFor="chat-text">Your message <span className="character-count">{text.length}/300</span></label><div><input id="chat-text" placeholder="Cheer for your team..." value={text} maxLength={300} onChange={event=>setText(event.target.value)} /><button disabled={busy||!roomReady||!text.trim()||moderation==="unavailable"}>{busy?"Sending...":"Send"}</button></div></form>:<div className="participation-card chat-guest"><div><h3>Join the conversation</h3><p>Sign in to chat with other fans.</p></div><button className="participation-button" onClick={onSignIn}>Sign in</button></div>}
  </>;
}



