import mongoose from "mongoose";
const schema = new mongoose.Schema({
  endpoint: { type: String, required: true, unique: true },
  userId: { type: String, required: true, index: true },
  matchId: { type: String, required: true, enum: ["demo"], default: "demo" },
  keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
  expiresAt: { type: Date, default: null }
}, { versionKey:false, timestamps:true });
schema.index({ expiresAt:1 }, { expireAfterSeconds:0 });
export default mongoose.models.PushSubscription || mongoose.model("PushSubscription",schema);
