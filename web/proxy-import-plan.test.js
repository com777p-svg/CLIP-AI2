import test from "node:test";
import assert from "node:assert/strict";
import { buildSelectiveRenditionPlan, DEFAULT_MEDIA_BUDGET_BYTES } from "./proxy-import-plan.js";

test("plans low-resolution analysis and selected high-quality ranges", () => {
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
  assert.equal(plan.executable, false);
});

test("does not claim savings when source cannot provide selected ranges", () => {
  const plan = buildSelectiveRenditionPlan({
    durationSeconds: 600,
    candidates: [{ start: 10, end: 20 }]
  });
  assert.equal(plan.strategy, "proxy-analysis-await-source-capability");
  assert.match(plan.estimatedSavings, /Not measurable/);
  assert.equal(plan.executionBlocker.includes("adapter"), true);
});

test("uses the 500 MB default budget and clamps padded ranges to duration", () => {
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
    candidates: [{ start: 20, end: 10 }]
  }), TypeError);
});
