import test from "node:test";
import assert from "node:assert/strict";
import { configuredProviders, parseProviderOrder, buildAnalysisPrompt, normalizeAnalysis } from "./netlify/functions/ai-provider-api.mjs";

test("provider discovery exposes only providers with server keys", () => {
  assert.deepEqual(configuredProviders({ OPENAI_API_KEY: "x", GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "y" }), ["openai", "anthropic"]);
});
test("provider order filters unknown, unavailable and duplicate providers", () => {
  assert.deepEqual(parseProviderOrder("gemini,openai,gemini,unknown", ["openai", "gemini"]), ["gemini", "openai"]);
});
test("prompt clearly limits model to transcript and sparse scene markers", () => {
  const prompt = buildAnalysisPrompt({ segments: [{ start: 0, end: 2, text: "hello" }], scenes: [] });
  assert.match(prompt, /Do not claim to have watched the video/);
  assert.match(prompt, /Do not invent actions/);
});
test("analysis output is bounded to transcript timestamps and normalized", () => {
  const segments = [{ start: 0, end: 10, text: "sample" }];
  const result = normalizeAnalysis({ moments: [
    { start: 2, end: 6, hook: "hook", summary: "summary", confidence: 1.4 },
    { start: -2, end: 4, hook: "invalid" }
  ] }, segments);
  assert.equal(result.moments.length, 1);
  assert.equal(result.moments[0].confidence, 1);
  assert.equal(result.moments[0].source, "provider-analysis");
});
