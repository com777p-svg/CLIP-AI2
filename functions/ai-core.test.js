import test from "node:test";
import assert from "node:assert/strict";
import { getProviderOrder, validateAnalysisInput, normalizeAnalysis, analyzeWithProviders, buildAnalysisPrompt } from "./ai-core.js";

test("provider order includes only configured providers and removes duplicates", () => {
  const result = getProviderOrder({
    GEMINI_API_KEY: "g", OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "",
    CLIPAI_AI_PROVIDER_ORDER: "openai,gemini,openai,unknown"
  });
  assert.deepEqual(result.order, ["openai", "gemini"]);
  assert.deepEqual(result.configured, ["gemini", "openai"]);
});

test("input validation rejects invalid timestamps and oversized segment arrays", () => {
  assert.throws(() => validateAnalysisInput({ segments: [{ start: 3, end: 2, text: "bad" }] }));
  assert.throws(() => validateAnalysisInput({ segments: Array.from({ length: 501 }, () => ({ start: 0, end: 1, text: "x" })) }));
  const result = validateAnalysisInput({ segments: [{ start: 0, end: 2, text: "hello" }], scenes: [{ time: 1 }, { time: -1 }] });
  assert.equal(result.segments.length, 1);
  assert.deepEqual(result.scenes, [{ time: 1, visualChangeScore: 0 }]);
});

test("normalization bounds model output to supplied media timestamps", () => {
  const segments = [{ start: 5, end: 20, text: "evidence" }];
  const result = normalizeAnalysis({ moments: [
    { start: 7, end: 12, confidence: 1.5, summary: "ok" },
    { start: 1, end: 4, summary: "outside" }
  ] }, segments);
  assert.equal(result.moments.length, 1);
  assert.equal(result.moments[0].confidence, 1);
  assert.equal(result.moments[0].source, "provider-analysis");
});

test("gateway falls back to the next provider after a provider error", async () => {
  const env = {
    OPENAI_API_KEY: "openai-test-key",
    ANTHROPIC_API_KEY: "anthropic-test-key",
    CLIPAI_AI_PROVIDER_ORDER: "openai,anthropic",
    ANTHROPIC_MODEL: "claude-test"
  };
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("api.openai.com")) {
      return { ok: false, status: 503, json: async () => ({ error: { message: "temporarily unavailable" } }) };
    }
    return {
      ok: true, status: 200,
      json: async () => ({ content: [{ type: "text", text: JSON.stringify({
        moments: [{ start: 1, end: 4, hook: "هوك", summary: "ملخص", reason: "دليل من النص", confidence: 0.8 }],
        overallSummary: "ملخص عام", limitations: []
      }) }] })
    };
  };
  const result = await analyzeWithProviders({
    segments: [{ start: 0, end: 10, text: "transcript evidence" }],
    scenes: []
  }, { env, fetchImpl });
  assert.equal(result.provider, "anthropic");
  assert.equal(result.fallbackUsed, true);
  assert.equal(result.analysis.moments.length, 1);
  assert.equal(calls.length, 2);
});


test("preserves local visual-change scores for provider context", () => {
  const result = validateAnalysisInput({
    segments: [{ start: 0, end: 2, text: "hello" }],
    scenes: [{ time: 1.5, visualChangeScore: 0.72 }, { time: 2, visualChangeScore: 9 }]
  });
  assert.deepEqual(result.scenes, [
    { time: 1.5, visualChangeScore: 0.72 },
    { time: 2, visualChangeScore: 1 }
  ]);
});


test("validates bounded visual evidence frames", () => {
  const result = validateAnalysisInput({
    segments: [{ start: 0, end: 2, text: "hello" }],
    frames: [{ time: 1, mimeType: "image/jpeg", data: "aGVsbG8=" }]
  });
  assert.equal(result.frames.length, 1);
  assert.equal(result.frames[0].time, 1);
  const rejected = validateAnalysisInput({
    segments: [{ start: 0, end: 2, text: "hello" }],
    frames: [{ time: 1, mimeType: "image/svg+xml", data: "PHN2Zz4=" }]
  });
  assert.equal(rejected.frames.length, 0);
});


test("sends attached frame data to a vision-capable Gemini provider", async () => {
  const env = { GEMINI_API_KEY: "gemini-test-key", CLIPAI_AI_PROVIDER_ORDER: "gemini", GEMINI_MODEL: "gemini-test" };
  let sentBody;
  const fetchImpl = async (_url, options) => {
    sentBody = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      moments: [{ start: 0, end: 2, hook: "مشهد", summary: "ملخص", reason: "دليل", visualEvidence: "شخص أمام شاشة", confidence: 0.9 }],
      overallSummary: "ملخص", limitations: []
    }) }] } }] }) };
  };
  const result = await analyzeWithProviders({
    segments: [{ start: 0, end: 2, text: "hello" }],
    scenes: [],
    frames: [{ time: 1, mimeType: "image/jpeg", data: "aGVsbG8=" }]
  }, { env, fetchImpl });
  assert.equal(sentBody.contents[0].parts[1].inline_data.mime_type, "image/jpeg");
  assert.equal(result.analysis.moments[0].visualEvidence, "شخص أمام شاشة");
});


test("passes local CLIP AI candidate moments into the provider prompt", () => {
  const input = validateAnalysisInput({
    segments: [{ start: 0, end: 5, text: "A dramatic turn" }],
    localMoments: [{ start: 1, end: 4, score: 88, excerpt: "dramatic turn", reason: "local signal" }]
  });
  const prompt = buildAnalysisPrompt(input);
  assert.match(prompt, /LOCAL CLIP AI CANDIDATES/);
  assert.match(prompt, /dramatic turn/);
});


test("validates and includes user-rated editorial examples in the provider prompt", () => {
  const input = validateAnalysisInput({
    segments: [{ start: 0, end: 5, text: "A dramatic turn" }],
    editorialExamples: [{
      rating: "strong",
      note: "good pacing",
      moments: [{ start: 1, end: 19, excerpt: "dramatic turn" }],
      edit: { aspectRatio: "9:16", framing: "cover", fps: 30, hasMusic: true }
    }]
  });
  assert.equal(input.editorialExamples.length, 1);
  const prompt = buildAnalysisPrompt(input);
  assert.match(prompt, /USER-RATED EDITORIAL EXAMPLES/);
  assert.match(prompt, /good pacing/);
});


test("keeps clip order and pacing from editorial examples", () => {
  const input = validateAnalysisInput({
    segments: [{ start: 0, end: 5, text: "test" }],
    editorialExamples: [{ rating: "strong", moments: [{ start: 0, end: 10, excerpt: "good cut", visualEvidence: "clear action in foreground", localScore: 87 }], edit: { clipRanges: [{ order: 1, start: 0, end: 8 }, { order: 2, start: 30, end: 42 }] } }]
  });
  assert.equal(input.editorialExamples[0].moments[0].visualEvidence, "clear action in foreground");
  assert.equal(input.editorialExamples[0].moments[0].localScore, 87);
  assert.deepEqual(input.editorialExamples[0].edit.clipRanges, [{ order: 1, duration: 8 }, { order: 2, duration: 12 }]);
});


test("normalizes practical editorial guidance separately from selected moments", () => {
  const result = normalizeAnalysis({
    moments: [{ start: 1, end: 3, hook: "hook", summary: "summary", confidence: 0.8 }],
    editorialGuidance: { pacing: "احذف التوقفات الطويلة", framing: "قص عمودي مع إبقاء العنصر المهم" }
  }, [{ start: 0, end: 5, text: "hello" }]);
  assert.equal(result.editorialGuidance.pacing, "احذف التوقفات الطويلة");
  assert.equal(result.editorialGuidance.framing, "قص عمودي مع إبقاء العنصر المهم");
});


test("validates and passes anonymized collective editorial patterns into the AI prompt", () => {
  const input = validateAnalysisInput({
    segments: [{ start: 0, end: 8, text: "A strong moment" }],
    collectiveGuidance: [{
      pattern: "9:16_cover_medium_standard_short_music_clean",
      sampleCount: 24,
      strongRate: 0.75,
      weakRate: 0.08,
      preferred: { averageClipDuration: 12, brightness: 0.1, contrast: 1.1, saturation: 1.2, musicVolume: 0.2 }
    }]
  });
  assert.equal(input.collectiveGuidance.length, 1);
  assert.equal(input.collectiveGuidance[0].sampleCount, 24);
  const prompt = buildAnalysisPrompt(input);
  assert.match(prompt, /ANONYMIZED COLLECTIVE EDITORIAL PATTERNS/);
  assert.match(prompt, /9:16_cover_medium_standard_short_music_clean/);
});
