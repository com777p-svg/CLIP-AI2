import test from "node:test";
import assert from "node:assert/strict";
import { resolvePlatformPlayer, createPlatformPlayerFrame } from "./platform-player.js";

test("resolves standard YouTube watch, short and Shorts links to official embed URLs", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=AbCdEf12345",
    "https://youtu.be/AbCdEf12345",
    "https://youtube.com/shorts/AbCdEf12345"
  ]) {
    const player = resolvePlatformPlayer(url);
    assert.equal(player.platform, "YouTube");
    assert.equal(player.embedUrl, "https://www.youtube-nocookie.com/embed/AbCdEf12345");
  }
});

test("resolves Vimeo links to the official player", () => {
  const player = resolvePlatformPlayer("https://vimeo.com/123456789");
  assert.equal(player.platform, "Vimeo");
  assert.equal(player.embedUrl, "https://player.vimeo.com/video/123456789");
});

test("rejects unknown, malformed and non-HTTPS links", () => {
  assert.equal(resolvePlatformPlayer("https://example.com/video"), null);
  assert.equal(resolvePlatformPlayer("http://youtube.com/watch?v=AbCdEf12345"), null);
  assert.equal(resolvePlatformPlayer("https://youtube.com/watch?v=short"), null);
});

test("creates a privacy-conscious iframe for an official embed", () => {
  const attributes = {};
  const frame = {
    set title(v) { attributes.title = v; },
    set src(v) { attributes.src = v; },
    set allow(v) { attributes.allow = v; },
    set allowFullscreen(v) { attributes.allowFullscreen = v; },
    set referrerPolicy(v) { attributes.referrerPolicy = v; },
    set loading(v) { attributes.loading = v; },
    set className(v) { attributes.className = v; }
  };
  const doc = { createElement: name => { assert.equal(name, "iframe"); return frame; } };
  createPlatformPlayerFrame(resolvePlatformPlayer("https://youtu.be/AbCdEf12345"), doc);
  assert.equal(attributes.src, "https://www.youtube-nocookie.com/embed/AbCdEf12345");
  assert.equal(attributes.referrerPolicy, "strict-origin-when-cross-origin");
  assert.equal(attributes.allowFullscreen, true);
});
