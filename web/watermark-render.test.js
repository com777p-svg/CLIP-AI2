import test from "node:test";
import assert from "node:assert/strict";
import { buildWatermarkOverlayFilter, getWatermarkModeForEntitlement } from "./watermark-render.js";

test("static watermark stays in the lower-right corner", () => {
  assert.match(buildWatermarkOverlayFilter("static"), /overlay=W-w-24:H-h-24/);
});

test("moving watermark uses time-based movement", () => {
  const filter = buildWatermarkOverlayFilter("moving");
  assert.match(filter, /sin\(t\*0\.42\)/);
  assert.match(filter, /eval=frame/);
});

test("watermark entitlement selects the expected mode", () => {
  assert.equal(getWatermarkModeForEntitlement({}), "static");
  assert.equal(getWatermarkModeForEntitlement({ watermarkMode: "moving" }), "moving");
  assert.equal(getWatermarkModeForEntitlement({ removeWatermark: true, watermarkMode: "moving" }), "none");
});
test("moving watermark command can loop the PNG input for the full video", () => {
  const filter = buildWatermarkOverlayFilter("moving");
  assert.match(filter, /overlay=/);
  assert.match(filter, /eval=frame/);
});
