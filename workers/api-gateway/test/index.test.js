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

import { validateAnalysisBody, buildPrompt, analyzeWithProviders } from "../src/index.js";

test("analysis validation preserves local candidates, rated edits and collective guidance", () => {
  const input = validateAnalysisBody({
    segments: [{ start: 0, end: 4, text: "A useful opening" }],
    localMoments: [{ start: 0, end: 2, score: 88, excerpt: "opening hook" }],
    editorialExamples: [{
      rating: "strong", note: "good pacing",
      moments: [{ start: 0, end: 5, excerpt: "strong hook", visualEvidence: "speaker close-up", localScore: 90 }],
      edit: { aspectRatio: "9:16", framing: "cover", quality: 720, fps: 30, brightness: 0.1, contrast: 1.1, saturation: 1.2, hasMusic: true, musicVolume: 0.2, watermark: true, clipCount: 2, totalDuration: 10, clipRanges: [{ order: 1, start: 0, end: 5 }] }
    }],
    collectiveGuidance: [{ pattern: "clear hook", sampleCount: 12, strongRate: 0.8, weakRate: 0.1, preferred: { averageClipDuration: 20 } }]
  });
  assert.equal(input.localMoments.length, 1);
  assert.equal(input.editorialExamples[0].rating, "strong");
  assert.equal(input.editorialExamples[0].edit.aspectRatio, "9:16");
  assert.equal(input.collectiveGuidance[0].sampleCount, 12);
  const prompt = buildPrompt(input);
  assert.match(prompt, /strong hook/);
  assert.match(prompt, /clear hook/);
  assert.match(prompt, /opening hook/);
});

test("provider chain falls back from Gemini to OpenAI", async () => {
  const calls = [];
  const input = validateAnalysisBody({ segments: [{ start: 0, end: 4, text: "A useful opening" }] });
  const result = await analyzeWithProviders(input, {
    GEMINI_API_KEY: "test-gemini",
    OPENAI_API_KEY: "test-openai",
    CLIPAI_AI_PROVIDER_ORDER: "gemini,openai"
  }, async (url, options) => {
    calls.push({ url: String(url), headers: options.headers });
    if (String(url).includes("generativelanguage")) {
      return new Response(JSON.stringify({ error: { message: "temporary failure" } }), { status: 503 });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        moments: [{ start: 0, end: 3, hook: "بداية قوية", summary: "ملخص", reason: "سبب", confidence: 0.9 }],
        overallSummary: "ملخص عام"
      }) } }]
    }), { status: 200 });
  });
  assert.equal(result.provider, "openai");
  assert.equal(result.fallbackUsed, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].headers.Authorization, "Bearer test-openai");
});

test("provider chain refuses to run without configured secrets", async () => {
  const input = validateAnalysisBody({ segments: [{ start: 0, end: 1, text: "test" }] });
  await assert.rejects(() => analyzeWithProviders(input, {}, fetch), /لم يتم إعداد أي مفتاح/);
});
