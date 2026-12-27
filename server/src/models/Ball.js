import mongoose from "mongoose";

const schema = new mongoose.Schema({
  matchId: { type: String, required: true },
  sequence: { type: Number, required: true },
  event: { type: mongoose.Schema.Types.Mixed, required: true },
  state: { type: mongoose.Schema.Types.Mixed, required: true }
}, { versionKey: false, timestamps: true });
schema.index({ matchId: 1, sequence: 1 }, { unique: true });
export default mongoose.models.Ball || mongoose.model("Ball", schema);
