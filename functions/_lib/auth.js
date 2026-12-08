import { pbkdf2 } from "node:crypto";

const COOKIE = "sr_session";
const SESSION_DAYS = 14;

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}

export function cookieOptions(maxAge) {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function newId() {
  return crypto.randomUUID();
}

export async function sha256(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}

export async function hashPassword(password, salt) {
  const derived = await new Promise((resolve, reject) => {
    pbkdf2(password, salt, 310000, 32, "sha256", (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
  return derived.toString("base64");
}
export function getCookie(request, name = COOKIE) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : null;
}

export async function requireUser(request, env) {
  const token = getCookie(request);
  if (!token) return null;
  const idHash = await sha256(token);
  const row = await env.DB.prepare(
    "SELECT u.id, u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id_hash=? AND s.expires_at > datetime('now')"
  ).bind(idHash).first();
  return row || null;
}

export async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}
