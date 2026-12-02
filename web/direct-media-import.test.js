import test from "node:test";
import assert from "node:assert/strict";
import { isDirectMediaUrl, fetchDirectMediaFile } from "./direct-media-import.js";

test("recognizes HTTPS direct video file URLs, including query strings", () => {
  assert.equal(isDirectMediaUrl("https://cdn.example/video.mp4?token=abc"), true);
  assert.equal(isDirectMediaUrl("https://youtube.com/watch?v=abc"), false);
  assert.equal(isDirectMediaUrl("http://cdn.example/video.mp4"), false);
  assert.equal(isDirectMediaUrl("not a URL"), false);
});

test("rejects non-video responses and oversized responses", async () => {
  const htmlFetch = async () => new Response("<html></html>", { headers: { "content-type": "text/html" } });
  await assert.rejects(fetchDirectMediaFile("https://cdn.example/video.mp4", { fetchImpl: htmlFetch }), /لا يعيد ملف فيديو/);
  const largeFetch = async () => new Response(new Blob(["12345"], { type: "video/mp4" }), { headers: { "content-type": "video/mp4", "content-length": "5" } });
  await assert.rejects(fetchDirectMediaFile("https://cdn.example/video.mp4", { fetchImpl: largeFetch, maxBytes: 4 }), /أكبر من الحد/);
});
