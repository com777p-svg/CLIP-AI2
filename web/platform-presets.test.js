import test from "node:test";
import assert from "node:assert/strict";
import { getPlatformExportPreset, listPlatformExportPresets } from "./platform-presets.js";

test("vertical short-form platforms use a 9:16 export preset", () => {
  const preset = getPlatformExportPreset("vertical-short");
  assert.equal(preset.aspect, "9:16");
  assert.equal(preset.quality, "720");
  assert.equal(preset.fps, "30");
  assert.match(preset.label, /TikTok/);
  assert.match(preset.label, /YouTube Shorts/);
});

test("YouTube landscape and square feed presets keep their intended aspect ratios", () => {
  assert.equal(getPlatformExportPreset("youtube-landscape").aspect, "16:9");
  assert.equal(getPlatformExportPreset("square-feed").aspect, "1:1");
});

test("unknown or manual presets do not return a preset", () => {
  assert.equal(getPlatformExportPreset("custom"), null);
  assert.equal(getPlatformExportPreset("unknown"), null);
});

test("preset listing returns independent objects", () => {
  const presets = listPlatformExportPresets();
  assert.equal(presets.length, 3);
  presets[0].aspect = "broken";
  assert.equal(getPlatformExportPreset("vertical-short").aspect, "9:16");
});
