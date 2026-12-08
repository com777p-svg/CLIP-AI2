import test from "node:test";
import assert from "node:assert/strict";
import { buildSrt, formatSrtTimestamp } from "./subtitle-export.js";

test("formats SRT timestamps", () => {
  assert.equal(formatSrtTimestamp(65.25), "00:01:05,250");
});

test("exports Arabic and English transcript segments without changing text", () => {
  const srt = buildSrt([
    { start: 0, end: 2.5, text: "مرحبا بالعالم" },
    { start: 3, end: 4, text: "Hello world" }
  ]);
  assert.match(srt, /00:00:00,000 --> 00:00:02,500/);
  assert.match(srt, /مرحبا بالعالم/);
  assert.match(srt, /Hello world/);
});

test("rejects invalid subtitle timing", () => {
  assert.throws(() => buildSrt([{ start: 3, end: 2, text: "bad" }]));
});
