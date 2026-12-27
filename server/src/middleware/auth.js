import { readToken, findUser } from "../services/auth.js";
export async function requireAuth(req, res, next) {
  const header = req.get("Authorization") || "";
  if (!header.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in required" });
  let claims;
  try { claims = readToken(header.slice(7)); } catch { return res.status(401).json({ error: "Invalid or expired token" }); }
  try {
    const user = await findUser(claims.sub);
    if (!user) return res.status(401).json({ error: "Sign in again" });
    req.user = { id: String(user._id), name: user.name, email: user.email, role: user.role };
    next();
  } catch (err) { next(err); }
}
export function requireAdmin(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Admin access required" });
  next();
}
