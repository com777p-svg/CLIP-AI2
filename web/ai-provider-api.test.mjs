import test from "node:test";
import assert from "node:assert/strict";
import { handler } from "./netlify/functions/ai-provider-api.mjs";

test("health endpoint reports Gemini gateway without exposing secrets", async () => {
  const result = await handler({ httpMethod: "GET", headers: {} });
  assert.equal(result.statusCode, 200);
  const body = JSON.parse(result.body);
  assert.equal(body.ok, true);
  assert.equal(body.provider, "Gemini");
  assert.equal(body.authenticationRequired, true);
  assert.equal(body.mediaUpload, false);
  assert.equal(JSON.stringify(body).includes("API_KEY"), false);
});

test("gateway rejects unsupported methods", async () => {
  const result = await handler({ httpMethod: "PUT", headers: {} });
  assert.equal(result.statusCode, 405);
});

test("gateway rejects malformed JSON before attempting authentication", async () => {
  const result = await handler({ httpMethod: "POST", body: "{", headers: {} });
  assert.equal(result.statusCode, 400);
  assert.equal(JSON.parse(result.body).ok, false);
});

test("gateway requires a Firebase bearer token", async () => {
  const result = await handler({
    httpMethod: "POST",
    body: JSON.stringify({ segments: [{ start: 0, end: 2, text: "test" }] }),
    headers: {}
  });
  assert.equal(result.statusCode, 401);
  assert.match(JSON.parse(result.body).error, /سجّل الدخول/);
});

test("gateway handles preflight without invoking analysis", async () => {
  const result = await handler({ httpMethod: "OPTIONS", headers: {} });
  assert.equal(result.statusCode, 204);
});
