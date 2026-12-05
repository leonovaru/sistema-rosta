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

test("open registration is controlled only by explicit ALLOW_REGISTRATION=true", () => {
  assert.equal(isBootstrapAuthorized({ ALLOW_REGISTRATION: "true" }, {}), true);
  assert.equal(isBootstrapAuthorized({ ALLOW_REGISTRATION: "false" }, {}), false);
});
