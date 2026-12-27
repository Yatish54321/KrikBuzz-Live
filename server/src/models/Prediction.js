import mongoose from "mongoose";
const schema = new mongoose.Schema({
  matchId: { type: String, required: true },
  userId: { type: String, required: true },
  name: { type: String, required: true },
  innings: { type: Number, required: true },
  over: { type: Number, required: true },
  bucket: { type: String, enum: ["0-5", "6-10", "11+"], required: true },
  status: { type: String, enum: ["pending", "scored", "void"], default: "pending" },
  points: { type: Number, default: 0 },
  actualRuns: Number
}, { timestamps: true });
schema.index({ matchId: 1, userId: 1, innings: 1, over: 1 }, { unique: true });
export default mongoose.model("Prediction", schema);
