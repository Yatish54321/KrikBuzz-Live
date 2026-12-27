import assert from "node:assert/strict";
import {createServer} from "node:http";
import app from "../src/app.js";
const server=createServer(app);
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
try{
 for(const route of ["/","/signup","/signin","/login"]){
  const res=await fetch(origin+route);assert.equal(res.status,200);assert.match(await res.text(),/<div id="root">/);
 }
 const html=await fetch(origin).then(r=>r.text()); const script=html.match(/src="([^"]+\.js)"/)[1];
 assert.equal((await fetch(origin+script)).status,200);
 const health=await fetch(origin+"/api/health").then(r=>r.json());assert.deepEqual(health,{status:"ok"});
 assert.equal((await fetch(origin+"/api/nonexistent")).status,404);
 console.log("PASS same-origin built React, auth deep links, JS asset, health and JSON API 404");
}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
