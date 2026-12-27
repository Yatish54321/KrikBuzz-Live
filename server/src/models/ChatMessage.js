import mongoose from "mongoose";
const schema = new mongoose.Schema({
  matchId: { type: String, required: true, index: true },
  matchNumber: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  userId: { type: String, required: true },
  name: { type: String, required: true },
  text: { type: String, required: true, maxlength: 300 }
}, { timestamps: true });
schema.index({ matchId: 1, createdAt: -1 });
schema.index({ matchId: 1, matchNumber: 1, createdAt: -1, _id: -1 });
export default mongoose.model("ChatMessage", schema);
