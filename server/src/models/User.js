import mongoose from "mongoose";
const schema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["fan", "admin"], default: "fan" }
}, { timestamps: true });
export default mongoose.model("User", schema);
