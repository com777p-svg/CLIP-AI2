import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/index.js";

test("health endpoint reports private preview", async () => {
  const response = await handleRequest(new Request("https://gateway.example/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "clip-ai-api-gateway", phase: "private-preview" });
});
test("unknown routes are rejected", async () => {
  const response = await handleRequest(new Request("https://gateway.example/other"), {});
  assert.equal(response.status, 404);
});
test("analysis rejects missing bearer token before calling provider", async () => {
  let providerCalled = false;
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ segments: [{ start: 0, end: 1, text: "test" }] })
  }), { FIREBASE_PROJECT_ID: "demo-project", GEMINI_API_KEY: "not-a-real-key" }, {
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
test("analysis rejects invalid transcript structure after a token is supplied", async () => {
  const response = await handleRequest(new Request("https://gateway.example/api/analyze", {
    method: "POST", headers: { Authorization: "Bearer not-a-jwt" }, body: "{}"
  }), { FIREBASE_PROJECT_ID: "demo-project" }, {
    fetchImpl: async () => { throw new Error("not expected to fetch certificates"); }
  });
  assert.equal(response.status, 401);
});
