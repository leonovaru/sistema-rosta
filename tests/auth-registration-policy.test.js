import test from "node:test";
import assert from "node:assert/strict";
import { isBootstrapAuthorized } from "../functions/api/auth/register.js";

test("first-account registration is denied when bootstrap secret is absent", () => {
  assert.equal(isBootstrapAuthorized({}, { bootstrapToken: "anything" }), false);
});

test("bootstrap secret must be at least 32 characters", () => {
  assert.equal(isBootstrapAuthorized({ BOOTSTRAP_TOKEN: "short" }, { bootstrapToken: "short" }), false);
});

test("first-account registration accepts the configured secret", () => {
  const secret = "a".repeat(48);
  assert.equal(isBootstrapAuthorized({ BOOTSTRAP_TOKEN: secret }, { bootstrapToken: secret }), true);
});

test("ALLOW_REGISTRATION cannot bypass the one-time bootstrap secret", () => {
  assert.equal(isBootstrapAuthorized({ ALLOW_REGISTRATION: "true" }, {}), false);
  assert.equal(isBootstrapAuthorized({ ALLOW_REGISTRATION: "true", BOOTSTRAP_TOKEN: "b".repeat(48) }, {}), false);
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
