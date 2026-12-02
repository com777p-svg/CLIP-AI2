const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "mov", "m4v", "ogv", "ogg", "avi", "mkv", "3gp", "mpeg", "mpg"]);
const MAX_DIRECT_IMPORT_BYTES = 500 * 1024 * 1024;

export function isDirectMediaUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && VIDEO_EXTENSIONS.has(url.pathname.split(".").pop().toLowerCase());
  } catch {
    return false;
  }
}

/** Fetch a public direct-media URL from the browser, subject to source CORS policy. */
export async function fetchDirectMediaFile(value, { fetchImpl = fetch, maxBytes = MAX_DIRECT_IMPORT_BYTES } = {}) {
  const url = new URL(value);
  if (url.protocol !== "https:" || !isDirectMediaUrl(value)) throw new Error("هذا ليس رابط ملف فيديو HTTPS مباشرًا.");
  const response = await fetchImpl(url.href, { method: "GET", mode: "cors", credentials: "omit", redirect: "follow" });
  if (!response.ok) throw new Error("رفض مصدر الفيديو الطلب (HTTP " + response.status + ").");
  const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (type && !type.startsWith("video/") && type !== "application/octet-stream") {
    throw new Error("الرابط لا يعيد ملف فيديو؛ يبدو أنه يعيد صفحة ويب أو نوع ملف آخر.");
  }
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > maxBytes) throw new Error("حجم الفيديو أكبر من الحد الحالي للاستيراد المباشر (500 MB).");
  const blob = await response.blob();
  if (!blob.size) throw new Error("ملف الفيديو فارغ.");
  if (blob.size > maxBytes) throw new Error("حجم الفيديو أكبر من الحد الحالي للاستيراد المباشر (500 MB).");
  if (type && !type.startsWith("video/") && type !== "application/octet-stream") throw new Error("نوع الملف الذي أعاده المصدر غير مدعوم.");
  const name = decodeURIComponent(url.pathname.split("/").pop() || "video.mp4").replace(/[^\p{L}\p{N}._-]+/gu, "_");
  return new File([blob], name, { type: type.startsWith("video/") ? type : "video/mp4", lastModified: Date.now() });
}
