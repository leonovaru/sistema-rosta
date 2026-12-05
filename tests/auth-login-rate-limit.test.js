import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost } from "../functions/api/auth/login.js";

function createEnv() {
  let attempts = 0;
  const statements = [];
  return {
    statements,
    get attempts() { return attempts; },
    DB: {
      prepare(sql) {
        statements.push(sql);
        return {
          bind() {
            return {
              async run() {
                if (sql.startsWith("INSERT INTO auth_login_attempts")) attempts += 1;
                return { success: true };
              },
              async first() {
                if (sql.startsWith("SELECT attempt_count")) return { attempt_count: attempts };
                if (sql.startsWith("SELECT id,password_hash,password_salt")) return null;
                return null;
              }
            };
          }
        };
      }
    }
  };
}

function request() {
  return new Request("https://app.example.test/api/auth/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "CF-Connecting-IP": "203.0.113.10"
    },
    body: JSON.stringify({ email: "User@example.test", password: "wrong-password" })
  });
}

test("login allows ten attempts for one email and IP pair", async () => {
  const env = createEnv();
  let response;
  for (let i = 0; i < 10; i += 1) {
    response = await onRequestPost({ request: request(), env });
    assert.equal(response.status, 401);
  }
  assert.equal(env.attempts, 10);
});

test("login blocks the eleventh attempt for one email and IP pair", async () => {
  const env = createEnv();
  for (let i = 0; i < 10; i += 1) {
    await onRequestPost({ request: request(), env });
  }
  const response = await onRequestPost({ request: request(), env });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("retry-after"), "900");
  assert.equal(env.attempts, 11);
});

test("login throttle query uses a rolling fifteen-minute window", async () => {
  const env = createEnv();
  await onRequestPost({ request: request(), env });
  const upsert = env.statements.find(sql => sql.startsWith("INSERT INTO auth_login_attempts"));
  assert.match(upsert, /datetime\('now', '-15 minutes'\)/);
});
