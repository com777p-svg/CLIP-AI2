import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/index.js";

const fakeKv = {
  values: new Map(),
  async get(key) { return this.values.get(key) || null; },
  async put(key, value) { this.values.set(key, value); }
};

test("health endpoint reports private preview", async () => {
  const response = await handleRequest(new Request("https://gateway.example/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "clip-ai-api-gateway", phase: "private-preview" });
});

test("unknown routes are rejected", async () => {
  const response = await handleRequest(new Request("https://gateway.example/other"), {});
  assert.equal(response.status, 404);
});

test("analysis rejects missing bearer token before provider access", async () => {
  let providerCalled = false;
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments: [{ start: 0, end: 1, text: "test" }] })
  }), {
    FIREBASE_PROJECT_ID: "demo-project", GEMINI_API_KEY: "not-a-real-key",
    ENABLE_ANALYZE: "true", USAGE_KV: fakeKv
  }, {
    fetchImpl: async () => { providerCalled = true; throw new Error("should not be called"); }
  });
  assert.equal(response.status, 401);
  assert.equal(providerCalled, false);
});

test("analysis rejects an unapproved origin", async () => {
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "POST", headers: { Origin: "https://evil.example" }, body: "{}"
  }), { ALLOWED_ORIGINS: "https://clipai.example" });
  assert.equal(response.status, 403);
});

test("preflight returns CORS headers only for an approved origin", async () => {
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "OPTIONS", headers: { Origin: "https://clipai.example" }
  }), { ALLOWED_ORIGINS: "https://clipai.example" });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"), "https://clipai.example");
  assert.match(response.headers.get("Access-Control-Allow-Headers"), /Authorization/);
});

test("invalid Firebase token is rejected without provider access", async () => {
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "POST", headers: { Authorization: "Bearer not-a-jwt" }, body: "{}"
  }), {
    FIREBASE_PROJECT_ID: "demo-project", ENABLE_ANALYZE: "true", USAGE_KV: fakeKv
  }, {
    fetchImpl: async () => { throw new Error("certificate fetch should not be reached"); }
  });
  assert.equal(response.status, 401);
});
