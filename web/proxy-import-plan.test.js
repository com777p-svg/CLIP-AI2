import test from "node:test";
import assert from "node:assert/strict";
import { buildSelectiveRenditionPlan, DEFAULT_MEDIA_BUDGET_BYTES } from "./proxy-import-plan.js";

test("plans 144p analysis and selected higher-quality source ranges", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 3600,
    candidates: [
      { id: "a", start: 100, end: 120, editorialScore: 91 },
      { id: "b", start: 119, end: 140, editorialScore: 88 },
      { id: "c", start: 900, end: 930, editorialScore: 84 }
    ],
    sourceSupportsRangedRenditions: true
  });
  assert.equal(plan.analysisRendition.label, "144p");
  assert.equal(plan.exportRendition.label, "720p");
  assert.equal(plan.selectedSourceRanges.length, 2);
  assert.deepEqual(plan.selectedSourceRanges[0].candidateIds, ["a", "b"]);
  assert.equal(plan.executable, true);
  assert.equal(plan.estimateFitsBudget, true);
});

test("does not claim savings when source cannot provide selected ranges", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 600,
    candidates: [{ start: 10, end: 20 }]
  });
  assert.equal(plan.strategy, "proxy-analysis-await-source-capability");
  assert.match(plan.estimatedSavings, /Not measurable/);
  assert.equal(plan.executable, false);
});

test("uses 500 MB default and clamps padded ranges to duration", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 30,
    candidates: [{ id: "last", start: 28, end: 30 }]
  });
  assert.equal(plan.budgetBytes, DEFAULT_MEDIA_BUDGET_BYTES);
  assert.equal(plan.selectedSourceRanges[0].end, 30);
  assert.equal(plan.selectedSourceRanges[0].start, 26);
});

test("rejects invalid duration and candidate timestamps", () => {
  assert.throws(() => buildSelectiveRenditionPlan({ durationSeconds: -1, candidates: [] }), TypeError);
  assert.throws(() => buildSelectiveRenditionPlan({
    durationSeconds: 100,
    candidates: [{ start: -1, end: 10 }]
  }), TypeError);
});

test("respects a small byte budget and prioritizes stronger moments", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 3600,
    maxSourceBytes: 2_000_000,
    reserveBytes: 100_000,
    proxyBitrateBps: 10_000,
    sourceBitrateBps: 1_000_000,
    contextPadSeconds: 0,
    candidates: [
      { id: "long-low", start: 10, end: 300, editorialScore: 20 },
      { id: "short-high", start: 600, end: 605, editorialScore: 99 }
    ],
    sourceSupportsRangedRenditions: true
  });
  assert.deepEqual(plan.selectedSourceRanges.map(r => r.candidateIds), [["short-high"]]);
  assert.equal(plan.estimateFitsBudget, true);
  assert.ok(plan.estimatedTotalBytes <= plan.budgetBytes);
});

test("reports no selected range when even the shortest candidate exceeds budget", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 3600,
    maxSourceBytes: 100_000,
    reserveBytes: 50_000,
    proxyBitrateBps: 100,
    sourceBitrateBps: 10_000_000,
    contextPadSeconds: 0,
    candidates: [{ start: 10, end: 100, editorialScore: 99 }],
    sourceSupportsRangedRenditions: true
  });
  assert.equal(plan.selectedSourceRanges.length, 0);
  assert.equal(plan.executable, false);
});
