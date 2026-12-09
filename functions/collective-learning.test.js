import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCollectiveFeedback, collectiveBucketUpdate, presentCollectiveGuidance } from "./collective-learning.js";

const sample = (rating = "strong") => ({
  rating,
  edit: { aspectRatio: "9:16", framing: "cover", quality: 720, fps: 30, clipCount: 3,
    totalDuration: 30, brightness: 0.1, contrast: 1.1, saturation: 1.2,
    hasMusic: true, musicVolume: 0.2, watermark: false }
});

test("collective feedback requires explicit consent", () => {
  assert.throws(() => normalizeCollectiveFeedback({ examples: [sample()] }), /الموافقة/);
});

test("collective feedback stores only validated edit features, not transcript or notes", () => {
  const [item] = normalizeCollectiveFeedback({ consent: true, examples: [{ ...sample(), note: "private note", transcript: "private words" }] });
  assert.equal(item.rating, "strong");
  assert.equal(item.averageClipDuration, 10);
  assert.equal("note" in item, false);
  assert.equal("transcript" in item, false);
});

test("collective bucket aggregates ratings and numeric edit preferences", () => {
  const [item] = normalizeCollectiveFeedback({ consent: true, examples: [sample()] });
  const result = collectiveBucketUpdate(collectiveBucketUpdate({}, item), { ...item, rating: "weak" });
  assert.equal(result.total, 2);
  assert.equal(result.strong, 1);
  assert.equal(result.weak, 1);
  assert.equal(result.musicVolumeSum, 0.4);
});

test("collective guidance computes rates and averages", () => {
  const rows = presentCollectiveGuidance([{ id: "pattern-a", data: {
    total: 4, strong: 3, weak: 1, averageClipDurationSum: 40, brightnessSum: 0.4,
    contrastSum: 4, saturationSum: 4, musicVolumeSum: 0.8
  }}]);
  assert.equal(rows[0].strongRate, 0.75);
  assert.equal(rows[0].preferred.averageClipDuration, 10);
});
