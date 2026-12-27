import { randomUUID, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { storageMode } from "./matchStore.js";
const previewUsers = new Map();
const dummyHash = bcrypt.hashSync(randomBytes(16).toString("hex"), 12);
const secret = process.env.JWT_SECRET || (process.env.NODE_ENV !== "production" ? randomBytes(32).toString("hex") : null);
if (!secret || secret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters");
const byEmail = email => storageMode() === "mongodb" ? User.findOne({ email }).lean() : previewUsers.get(email);
export async function findUser(id) {
  if (storageMode() === "mongodb") return User.findById(id).lean();
  return [...previewUsers.values()].find(user => user._id === id);
}
function publicUser(user) { return { id: String(user._id), name: user.name, email: user.email, role: user.role }; }
function response(user) { return { token: jwt.sign({ sub: String(user._id) }, secret, { algorithm: "HS256", expiresIn: "12h" }), user: publicUser(user) }; }
export function readToken(token) { return jwt.verify(token, secret, { algorithms: ["HS256"] }); }
export function validateAccount(body, signup) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const password = body?.password;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 ||
      typeof password !== "string" || Buffer.byteLength(password) > 72 ||
      (signup && (password.length < 8 || !name || name.length > 80))) return null;
  return { email, name, password };
}
async function createUser({ name, email, password }, role) {
  const passwordHash = await bcrypt.hash(password, 12);
  if (storageMode() === "mongodb") return User.create({ name, email, passwordHash, role });
  if (previewUsers.has(email)) return null;
  const user = { _id: randomUUID(), name, email, passwordHash, role };
  previewUsers.set(email, user);
  return user;
}
export async function signup(req, res, next) {
  const account = validateAccount(req.body, true);
  if (!account) return res.status(400).json({ error: "Valid name, email and password (8+ characters) required" });
  try {
    if (await byEmail(account.email)) return res.status(409).json({ error: "Email already registered" });
    const user = await createUser(account, "fan"); // Never accept a role from a signup request.
    if (!user) return res.status(409).json({ error: "Email already registered" });
    res.status(201).json(response(user));
  } catch (err) { if (err.code === 11000) return res.status(409).json({ error: "Email already registered" }); next(err); }
}
export async function login(req, res, next) {
  const account = validateAccount(req.body, false);
  if (!account) return res.status(400).json({ error: "Valid email and password required" });
  try {
    const user = await byEmail(account.email);
    const matches = await bcrypt.compare(account.password, user?.passwordHash || dummyHash);
    if (!user || !matches) return res.status(401).json({ error: "Invalid email or password" });
    res.json(response(user));
  } catch (err) { next(err); }
}
export async function initAuth() {
  if (storageMode() === "mongodb") await User.init();
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_EMAIL && !ADMIN_PASSWORD) return;
  const account = validateAccount({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD, name: "Admin" }, true);
  if (!account) throw new Error("Valid ADMIN_EMAIL and ADMIN_PASSWORD both required");
  const existing = await byEmail(account.email);
  if (existing && existing.role !== "admin") throw new Error("Admin email already belongs to a fan; use a dedicated admin email");
  if (!existing) await createUser(account, "admin");
}

