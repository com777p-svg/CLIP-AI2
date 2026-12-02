import test from "node:test";
import assert from "node:assert/strict";
import { isDirectMediaUrl, fetchDirectMediaFile } from "./direct-media-import.js";

test("recognizes only public HTTPS direct video URLs", () => {
  assert.equal(isDirectMediaUrl("https://cdn.example/video.mp4?token=abc"), true);
  assert.equal(isDirectMediaUrl("https://youtube.com/watch?v=abc"), false);
  assert.equal(isDirectMediaUrl("http://cdn.example/video.mp4"), false);
  assert.equal(isDirectMediaUrl("https://localhost/video.mp4"), false);
  assert.equal(isDirectMediaUrl("https://192.168.1.10/video.mp4"), false);
  assert.equal(isDirectMediaUrl("https://user:pass@cdn.example/video.mp4"), false);
  assert.equal(isDirectMediaUrl("not a URL"), false);
});

test("rejects HTML responses and enforces the streaming size limit", async () => {
  const htmlFetch = async () => new Response("<html></html>", { headers: { "content-type": "text/html" } });
  await assert.rejects(fetchDirectMediaFile("https://cdn.example/video.mp4", { fetchImpl: htmlFetch }), /لا يعيد ملف فيديو/);
  const largeFetch = async () => new Response(new Blob(["12345"], { type: "video/mp4" }), { headers: { "content-type": "video/mp4", "content-length": "5" } });
  await assert.rejects(fetchDirectMediaFile("https://cdn.example/video.mp4", { fetchImpl: largeFetch, maxBytes: 4 }), /أكبر من الحد/);
});

test("rejects redirects to local or non-HTTPS destinations", async () => {
  const redirectFetch = async () => {
    const response = new Response(new Blob(["video"]), { headers: { "content-type": "video/mp4" } });
    Object.defineProperty(response, "url", { value: "https://127.0.0.1/video.mp4" });
    return response;
  };
  await assert.rejects(fetchDirectMediaFile("https://cdn.example/video.mp4", { fetchImpl: redirectFetch }), /توجيه الرابط/);
});
