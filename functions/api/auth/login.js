import { json, hashPassword, sha256 } from "../../_lib/auth.js";

const LOGIN_WINDOW_MINUTES = 15;
const MAX_LOGIN_ATTEMPTS = 10;

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");
  if (!email || !password || email.length > 254 || password.length > 200) {
    return json({ error: "Неверный email или пароль" }, 401);
  }

  // Store only a hash of the normalized email and source IP.
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const identifierHash = await sha256(email + ":" + ip);
  await env.DB.prepare(
    "INSERT INTO auth_login_attempts (identifier_hash, window_started_at, attempt_count, updated_at) " +
    "VALUES (?, datetime('now'), 1, datetime('now')) " +
    "ON CONFLICT(identifier_hash) DO UPDATE SET " +
    "attempt_count = CASE WHEN window_started_at <= datetime('now', '-15 minutes') THEN 1 ELSE attempt_count + 1 END, " +
    "window_started_at = CASE WHEN window_started_at <= datetime('now', '-15 minutes') THEN datetime('now') ELSE window_started_at END, " +
    "updated_at = datetime('now')"
  ).bind(identifierHash).run();
  const attempt = await env.DB.prepare("SELECT attempt_count FROM auth_login_attempts WHERE identifier_hash=?").bind(identifierHash).first();
  if ((attempt?.attempt_count || 0) > MAX_LOGIN_ATTEMPTS) {
    return json({ error: "Слишком много попыток. Повторите вход через 15 минут." }, 429, { "retry-after": "900" });
  }

  const user = await env.DB.prepare("SELECT id,password_hash,password_salt FROM users WHERE email=?").bind(email).first();
  if (!user) return json({ error: "Неверный email или пароль" }, 401);
  const candidate = await hashPassword(password, user.password_salt);
  if (candidate !== user.password_hash) return json({ error: "Неверный email или пароль" }, 401);

  await env.DB.prepare("DELETE FROM auth_login_attempts WHERE identifier_hash=?").bind(identifierHash).run();
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map(x => x.toString(16).padStart(2, "0")).join("");
  const expires = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 19).replace("T", " ");
  await env.DB.prepare("INSERT INTO sessions (id_hash,user_id,expires_at) VALUES (?,?,?)").bind(await sha256(token), user.id, expires).run();
  return json({ ok: true }, 200, { "set-cookie": "sr_session=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=1209600" });
}
