import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { authRateLimit } from "../middleware/authRateLimit.js";
import { publicPushConfig, registerPushSubscription, removePushSubscription, listUserPushEndpoints } from "./wicketPush.js";
const router=Router();
router.get("/config",(_req,res)=>res.set("Cache-Control","no-store").json(publicPushConfig()));
router.get("/subscriptions",requireAuth,authRateLimit(20),async(req,res,next)=>{
  try{res.set("Cache-Control","no-store").json({endpoints:await listUserPushEndpoints(req.user.id)})}catch{next(Error("Could not read push subscriptions"))}
});
router.post("/subscriptions",requireAuth,authRateLimit(8),async(req,res,next)=>{
  if(!publicPushConfig().enabled)return res.status(503).json({error:"Wicket alerts are not configured"});
  try{const result=await registerPushSubscription(req.user.id,req.body);res.status(result.status).json(result.error?{error:result.error}:{subscribed:result.subscribed})}catch{next(Error("Could not store push subscription"))}
});
router.delete("/subscriptions",requireAuth,authRateLimit(8),async(req,res,next)=>{
  try{const result=await removePushSubscription(req.user.id,req.body);res.status(result.status).json(result.error?{error:result.error}:{subscribed:false})}catch{next(Error("Could not remove push subscription"))}
});
export default router;
