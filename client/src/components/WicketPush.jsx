import { useEffect, useState } from "react";
import { getJSON, requestJSON } from "../services/api.js";
import "./wicketPush.css";

const supported = () => typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
function applicationKey(value) {
  const padded=(value+"=".repeat((4-value.length%4)%4)).replace(/-/g,"+").replace(/_/g,"/");
  return Uint8Array.from(atob(padded),ch=>ch.charCodeAt(0));
}
async function workerRegistration() {
  const current=await navigator.serviceWorker.getRegistration();
  if(current?.active)return current;
  return Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(()=>resolve(null),6000))]);
}
export default function WicketPush({ session, online=true }) {
  const [state,setState]=useState({loading:true,config:null,registration:null,subscription:null,owned:false});
  const [busy,setBusy]=useState(false),[note,setNote]=useState("");
  const token=session?.token;
  useEffect(()=>{
    let cancelled=false;const ctrl=new AbortController();
    setNote("");setState({loading:true,config:null,registration:null,subscription:null,owned:false});
    if(!supported()||!online||!token){setState(old=>({...old,loading:false}));return()=>ctrl.abort()}
    (async()=>{
      try{
        const config=await getJSON("/api/push/config",ctrl.signal);
        const registration=await workerRegistration();
        const subscription=registration?await registration.pushManager.getSubscription():null;
        const endpoints=subscription?(await requestJSON("/api/push/subscriptions",{token})).endpoints:[];
        if(!cancelled)setState({loading:false,config,registration,subscription,owned:Boolean(subscription&&endpoints.includes(subscription.endpoint))});
      }catch{if(!cancelled){setState(old=>({...old,loading:false}));setNote("Could not check wicket alerts. Try again when connected.")}}
    })();return()=>{cancelled=true;ctrl.abort()};
  },[token,online]);
  async function enable(){
    if(busy||!state.config?.enabled||!state.registration||!token)return;
    setBusy(true);setNote("");let created=null;
    try{
      // The browser prompts only in direct response to this explicit button click.
      const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();
      if(permission!=="granted"){setNote("Notification permission was not granted. You can change it in browser settings.");return}
      let subscription=await state.registration.pushManager.getSubscription();
      if(!subscription){subscription=await state.registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationKey(state.config.publicKey)});created=subscription;}
      await requestJSON("/api/push/subscriptions",{method:"POST",body:subscription.toJSON(),token});
      setState(old=>({...old,subscription,owned:true}));setNote("Wicket alerts enabled for this browser.");
    }catch(err){if(created)try{await created.unsubscribe()}catch{/* browser can revoke permission */}setNote(err?.status===409?"This browser has an existing alert subscription. Disable it first.":"Could not enable wicket alerts. Try again later.");}
    finally{setBusy(false)}
  }
  async function disable(){
    if(busy||!state.subscription)return;
    setBusy(true);setNote("");let serverRemoved=false;
    try{
      try{await requestJSON("/api/push/subscriptions",{method:"DELETE",body:{endpoint:state.subscription.endpoint},token});serverRemoved=true}catch{/* browser can still revoke its endpoint */}
      const removed=await state.subscription.unsubscribe();
      if(!removed){const current=await state.registration.pushManager.getSubscription();if(current)throw Error("subscription still active")}
      setState(old=>({...old,subscription:null,owned:false}));setNote(serverRemoved?"Wicket alerts disabled.":"Alerts disabled in this browser; the expired server registration will be cleaned up.");
    }catch{setNote("Could not disable this browser subscription. Check notification settings.")}
    finally{setBusy(false)}
  }
  let description="Get a browser notification when a wicket falls, even with the match page closed.";
  if(!token)description="Sign in to get wicket notifications.";
  else if(!online)description="Connect to the match to manage wicket alerts.";
  else if(!supported())description="Browser notifications are unavailable on this device or connection.";
  else if(state.loading)description="Checking browser notification support…";
  else if(state.subscription&&!state.owned)description="This browser has an existing alert subscription. Turn it off before enabling for this account.";
  else if(!state.config?.enabled)description="Wicket notifications are not available right now.";
  else if(!state.registration)description=import.meta.env.DEV ? "Wicket notifications are available in the built preview." : "Wicket alerts are not ready yet. Try again shortly.";
  return <section className="wicket-push" aria-label="Wicket alerts"><div><div className="rail-card-heading"><span className="rail-icon notification-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg></span><h2>Wicket alerts</h2></div><p>{description}</p>{note&&<p className="wicket-push-note" role="status">{note}</p>}</div>{token&&online&&supported()&&!state.loading&&(state.subscription?<button type="button" className="wicket-push-off" onClick={disable} disabled={busy}>{busy?"Updating…":"Turn off alerts"}</button>:state.config?.enabled&&state.registration&&<button type="button" onClick={enable} disabled={busy}>{busy?"Enabling…":"Enable alerts"}</button>)}</section>;
}
