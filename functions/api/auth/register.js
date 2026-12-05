import { json, newId, hashPassword } from "../../_lib/auth.js";

const INCOME_BUCKETS = [
  ["Жильё",30,"spending"],["Питание",20,"spending"],["Долги и обязательства",20,"spending"],["Капитал",10,"capital"],["Коты",5,"spending"],["Транспорт",5,"spending"],["Здоровье и уход",5,"spending"],["Свободные расходы",5,"spending"]
];

export function isValidRegistrationEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value);
}

export function isBootstrapAuthorized(env, body) {
  if (env.ALLOW_REGISTRATION === "true") return true;
  return typeof env.BOOTSTRAP_TOKEN === "string"
    && env.BOOTSTRAP_TOKEN.length >= 32
    && typeof body?.bootstrapToken === "string"
    && body.bootstrapToken === env.BOOTSTRAP_TOKEN;
}

const DIRECTIONS = [
  "Операционный аудит бизнеса",
  "Google Таблицы и автоматизация",
  "Репетиторство и Решай360",
  "Коучинг и стратегические сессии",
  "Бизнес-аналитика",
  "Обучение Google Таблицам",
  "AI и автоматизация процессов",
  "Внешнее операционное управление"
];

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => null);
  const email = String(body?.email || "").trim().toLowerCase();
  const password = String(body?.password || "");
  if (!isValidRegistrationEmail(email)) return json({ error: "Проверьте email" }, 400);
  if (password.length < 10 || password.length > 200) return json({ error: "Пароль должен содержать от 10 до 200 символов" }, 400);
  if (!isBootstrapAuthorized(env, body)) {
    return json({ error: "Первичная регистрация закрыта. Проверьте ключ доступа." }, 403);
  }

  const id = newId();
  const salt = crypto.randomUUID() + crypto.randomUUID();
  const passwordHash = await hashPassword(password, salt);
  const allowMultiple = env.ALLOW_REGISTRATION === "true" ? 1 : 0;

  try {
    // The first user insert is conditional. Every dependent row is inserted
    // only if that exact user exists, preventing orphan rows during races.
    const results = await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id,email,password_hash,password_salt) SELECT ?,?,?,? WHERE ?=1 OR NOT EXISTS (SELECT 1 FROM users)")
        .bind(id, email, passwordHash, salt, allowMultiple),
      env.DB.prepare("INSERT INTO settings (user_id,monthly_target,timezone) SELECT ?,300000,'Europe/Moscow' WHERE EXISTS (SELECT 1 FROM users WHERE id=?)").bind(id, id),
      ...DIRECTIONS.map((title, i) => env.DB.prepare("INSERT INTO directions (id,user_id,title,sort_order) SELECT ?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=?)").bind(newId(), id, title, i, id)),
      ...INCOME_BUCKETS.map(([title, percentage, type], i) => env.DB.prepare("INSERT INTO income_buckets (id,user_id,title,percentage,bucket_type,sort_order) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM users WHERE id=?)").bind(newId(), id, title, percentage, type, i, id))
    ]);
    if (!results[0]?.meta?.changes) {
      return json({ error: "Личный аккаунт уже создан. Регистрация закрыта." }, 403);
    }
  } catch {
    return json({ error: "Не удалось создать аккаунт. Возможно, email уже зарегистрирован." }, 400);
  }
  return json({ ok: true, message: "Аккаунт создан. Теперь войдите." }, 201);
}
