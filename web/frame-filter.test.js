import test from "node:test";
import assert from "node:assert/strict";
import { buildFrameFilter } from "./frame-filter.js";

test("contain preserves the full frame with letterboxing", () => {
  const filter = buildFrameFilter({ width: 720, height: 1280, fit: "contain" });
  assert.match(filter, /force_original_aspect_ratio=decrease/);
  assert.match(filter, /pad=720:1280/);
});

test("cover fills the target frame with a centered crop", () => {
  const filter = buildFrameFilter({ width: 720, height: 1280, fit: "cover" });
  assert.match(filter, /force_original_aspect_ratio=increase/);
  assert.match(filter, /crop=720:1280/);
});

test("filter values are clamped and output dimensions are even", () => {
  const filter = buildFrameFilter({ width: 719, height: 1279, brightness: 8, contrast: -1, saturation: 9, fps: 200 });
  assert.match(filter, /eq=brightness=1:contrast=0:saturation=3/);
  assert.match(filter, /scale=718:1278/);
  assert.match(filter, /fps=120/);
});
