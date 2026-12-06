import crypto from "node:crypto";
import { store } from "./db.mjs";

const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const randomId = (bytes = 12) => crypto.randomBytes(bytes).toString("base64url");

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("base64");
  const hash = crypto.scryptSync(password, salt, 64, SCRYPT).toString("base64");
  return { salt, hash, alg: "scrypt-16384-8-1" };
}

// Used when the account doesn't exist, so an unknown email costs the same scrypt work as a wrong password.
let DUMMY = null;

export function verifyPassword(password, pw) {
  const real = !!pw;
  if (!real) pw = DUMMY || (DUMMY = hashPassword(crypto.randomBytes(16).toString("hex")));
  const a = crypto.scryptSync(String(password), pw.salt, 64, SCRYPT);
  const b = Buffer.from(pw.hash, "base64");
  return real && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** ver = the user's sessionVer at login; bumping it (password change) invalidates every older session. */
export async function createSession(uid, ver = 0) {
  const token = crypto.randomBytes(32).toString("base64url");
  const sessions = await store("sessions");
  await sessions.setJSON(sha256(token), { uid, ver, exp: Date.now() + SESSION_DAYS * 864e5 });
  return token;
}

export async function getSession(token) {
  if (!token || token.length > 100) return null;
  const sessions = await store("sessions");
  const s = await sessions.get(sha256(token));
  if (!s) return null;
  if (s.exp < Date.now()) { await sessions.delete(sha256(token)); return null; }
  return s;
}

export async function deleteSession(token) {
  if (!token) return;
  await (await store("sessions")).delete(sha256(token));
}

export function sessionCookie(token, secure) {
  const parts = [`sid=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${token ? SESSION_DAYS * 86400 : 0}`];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function readCookie(req, name) {
  const header = req.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

/** Fixed-window rate limit. Returns true when the action is allowed. */
export async function rateLimit(key, max, windowMs) {
  const rl = await store("ratelimit");
  const now = Date.now();
  const cur = (await rl.get(key)) || { count: 0, since: now };
  if (now - cur.since > windowMs) { cur.count = 0; cur.since = now; }
  cur.count++;
  await rl.setJSON(key, cur);
  return cur.count <= max;
}
export async function clearRateLimit(key) { await (await store("ratelimit")).delete(key); }
