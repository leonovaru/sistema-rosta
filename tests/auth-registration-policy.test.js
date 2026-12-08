import test from "node:test";
import assert from "node:assert/strict";
import { onRequestPost, isValidRegistrationEmail } from "../functions/api/auth/register.js";

function mockEnv(firstInsertChanges) {
  let statements = [];
  return {
    DB: {
      prepare(sql) {
        return {
          sql,
          bind(...values) { return { sql, values }; }
        };
      },
      async batch(batchStatements) {
        statements = batchStatements;
        return batchStatements.map((_, index) => ({
          meta: { changes: index === 0 ? firstInsertChanges : 1 }
        }));
      }
    },
    get statements() { return statements; }
  };
}

function registrationRequest(email = "owner@example.com") {
  return new Request("https://app.example.test/api/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "StrongPassword123!" })
  });
}

test("registration accepts a valid email", () => {
  assert.equal(isValidRegistrationEmail("owner@example.com"), true);
  assert.equal(isValidRegistrationEmail("not-an-email"), false);
});

test("first account can be created without a bootstrap token", async () => {
  const env = mockEnv(1);
  const response = await onRequestPost({ request: registrationRequest(), env });
  assert.equal(response.status, 201);
  assert.equal((await response.json()).ok, true);
  assert.equal(env.statements.length, 18);
  assert.match(env.statements[0].sql, /WHERE NOT EXISTS \(SELECT 1 FROM users\)/);
  assert.match(env.statements[1].sql, /WHERE EXISTS \(SELECT 1 FROM users WHERE id=\?\)/);
});

test("registration is closed after the first account exists", async () => {
  const env = mockEnv(0);
  const response = await onRequestPost({ request: registrationRequest("second@example.com"), env });
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Личный аккаунт уже создан/);
});

import { isCrossOriginMutation } from "../functions/_middleware.js";

test("same-origin JSON mutation is allowed", () => {
  const request = new Request("https://app.example.test/api/auth/login", {
    method: "POST",
    headers: { Origin: "https://app.example.test", "Sec-Fetch-Site": "same-origin" }
  });
  assert.equal(isCrossOriginMutation(request), false);
});

test("cross-origin mutation is blocked", () => {
  const request = new Request("https://app.example.test/api/auth/logout", {
    method: "POST",
    headers: { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" }
  });
  assert.equal(isCrossOriginMutation(request), true);
});

test("opaque null origin mutation is blocked", () => {
  const request = new Request("https://app.example.test/api/auth/logout", {
    method: "POST",
    headers: { Origin: "null" }
  });
  assert.equal(isCrossOriginMutation(request), true);
});

test("cross-origin GET requests are not blocked by the mutation guard", () => {
  const request = new Request("https://app.example.test/api/auth/me", {
    method: "GET",
    headers: { Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" }
  });
  assert.equal(isCrossOriginMutation(request), false);
});
