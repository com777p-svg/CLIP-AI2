import test from "node:test";
import assert from "node:assert/strict";
import { getVideoUrlImportGuidance } from "./video-url-policy.js";

test("accepts public direct video URLs for local browser import", () => {
  const result = getVideoUrlImportGuidance("https://cdn.example.com/video.mp4?token=123");
  assert.equal(result.valid, true);
  assert.equal(result.directMedia, true);
  assert.equal(result.kind, "direct-media");
});

test("explains that social page URLs are not direct video files", () => {
  for (const [url, platform] of [
    ["https://www.youtube.com/watch?v=abc", "YouTube"],
    ["https://www.tiktok.com/@creator/video/123", "TikTok"],
    ["https://www.instagram.com/reel/abc/", "Instagram"],
    ["https://www.facebook.com/watch/?v=123", "Facebook"]
  ]) {
    const result = getVideoUrlImportGuidance(url);
    assert.equal(result.valid, true);
    assert.equal(result.directMedia, false);
    assert.equal(result.platform, platform);
    assert.match(result.message, /أدوات المنصة الرسمية/);
  }
});

test("rejects invalid, non-HTTPS and private URLs", () => {
  for (const url of ["not a url", "http://cdn.example.com/video.mp4", "https://localhost/video.mp4", "https://192.168.1.2/video.mp4"]) {
    assert.equal(getVideoUrlImportGuidance(url).valid, false);
  }
});
