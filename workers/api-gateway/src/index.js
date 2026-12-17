const MAX_BODY_BYTES = 700_000;
const DAILY_LIMIT = 20;
const FIREBASE_CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certificateCache = { expiresAt: 0, keys: null };

const json = (payload, status = 200) => new Response(JSON.stringify(payload), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function decodeJwtPart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}
function pemToDer(pem) {
  const base64 = pem.replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "").replace(/\s/g, "");
  const binary = atob(base64);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function readDerElement(bytes, offset) {
  if (offset + 2 > bytes.length) throw new Error("INVALID_CERTIFICATE");
  const tag = bytes[offset];
  let length = bytes[offset + 1];
  let headerLength = 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (!count || count > 4 || offset + 2 + count > bytes.length) throw new Error("INVALID_CERTIFICATE");
    length = 0;
    for (let i = 0; i < count; i++) length = (length * 256) + bytes[offset + 2 + i];
    headerLength += count;
  }
  const contentStart = offset + headerLength;
  const end = contentStart + length;
  if (end > bytes.length) throw new Error("INVALID_CERTIFICATE");
  return { tag, start: offset, contentStart, end };
}
function extractSubjectPublicKeyInfo(certificateDer) {
  const certificate = readDerElement(certificateDer, 0);
  if (certificate.tag !== 0x30) throw new Error("INVALID_CERTIFICATE");
  const tbs = readDerElement(certificateDer, certificate.contentStart);
  if (tbs.tag !== 0x30) throw new Error("INVALID_CERTIFICATE");
  let cursor = tbs.contentStart;
  let element = readDerElement(certificateDer, cursor);
  if (element.tag === 0xa0) cursor = element.end;
  // TBSCertificate: serial, signature, issuer, validity, subject, then SPKI.
  for (let i = 0; i < 5; i++) cursor = readDerElement(certificateDer, cursor).end;
  const spki = readDerElement(certificateDer, cursor);
  if (spki.tag !== 0x30) throw new Error("INVALID_CERTIFICATE");
  return certificateDer.slice(spki.start, spki.end);
}
async function getFirebaseCertificates(fetchImpl, now = Date.now()) {
  if (certificateCache.keys && certificateCache.expiresAt > now) return certificateCache.keys;
  const response = await fetchImpl(FIREBASE_CERT_URL);
  if (!response.ok) throw new Error("CERTIFICATE_FETCH_FAILED");
  const certs = await response.json();
  const cacheControl = response.headers.get("Cache-Control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 300);
  certificateCache = { keys: certs, expiresAt: now + Math.max(60, maxAge) * 1000 };
  return certs;
}
export async function verifyFirebaseIdToken(token, projectId, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const cryptoImpl = options.cryptoImpl || crypto;
  const nowSeconds = Math.floor((options.now ?? Date.now()) / 1000);
  if (!projectId || typeof token !== "string" || token.length > 10_000) throw new Error("INVALID_TOKEN");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("INVALID_TOKEN");
  const header = decodeJwtPart(parts[0]);
  const claims = decodeJwtPart(parts[1]);
  if (header.alg !== "RS256" || !header.kid) throw new Error("INVALID_TOKEN");
  if (claims.aud !== projectId || claims.iss !== "https://securetoken.google.com/" + projectId ||
      typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128 ||
      !Number.isFinite(claims.exp) || claims.exp <= nowSeconds ||
      !Number.isFinite(claims.iat) || claims.iat > nowSeconds + 300 ||
      !Number.isFinite(claims.auth_time) || claims.auth_time > nowSeconds + 300) {
    throw new Error("INVALID_TOKEN");
  }
  const certs = await getFirebaseCertificates(fetchImpl, options.now ?? Date.now());
  const pem = certs[header.kid];
  if (!pem) throw new Error("INVALID_TOKEN");
  const key = await cryptoImpl.subtle.importKey("spki", extractSubjectPublicKeyInfo(pemToDer(pem)), {
    name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"
  }, false, ["verify"]);
  const signed = new TextEncoder().encode(parts[0] + "." + parts[1]);
  const valid = await cryptoImpl.subtle.verify("RSASSA-PKCS1-v1_5", key, base64UrlToBytes(parts[2]), signed);
  if (!valid) throw new Error("INVALID_TOKEN");
  return { uid: claims.sub };
}
function validateAnalysisBody(body) {
  if (!body || !Array.isArray(body.segments) || body.segments.length < 1 || body.segments.length > 500) {
    throw new Error("عدد مقاطع التفريغ غير صالح (1–500).");
  }
  const segments = body.segments.map(segment => ({
    start: Number(segment?.start), end: Number(segment?.end), text: String(segment?.text ?? "").trim()
  }));
  if (segments.some(item => !Number.isFinite(item.start) || !Number.isFinite(item.end) ||
      item.start < 0 || item.end <= item.start || !item.text) ||
      segments.reduce((sum, item) => sum + item.text.length, 0) > 120000) {
    throw new Error("التفريغ يحتوي على توقيت أو نص غير صالح.");
  }
  const scenes = Array.isArray(body.scenes) ? body.scenes.slice(0, 300).map(scene => ({
    time: Number(scene?.time),
    visualChangeScore: Math.max(0, Math.min(1, Number(scene?.visualChangeScore) || 0))
  })).filter(scene => Number.isFinite(scene.time) && scene.time >= 0) : [];
  const frames = Array.isArray(body.frames) ? body.frames.slice(0, 6).map(frame => ({
    time: Number(frame?.time), mimeType: String(frame?.mimeType || "image/jpeg"), data: String(frame?.data || "")
  })).filter(frame => Number.isFinite(frame.time) && frame.time >= 0 &&
    ["image/jpeg", "image/png", "image/webp"].includes(frame.mimeType) &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(frame.data) && frame.data.length <= 100000) : [];
  if (frames.reduce((sum, frame) => sum + frame.data.length, 0) > 450000) {
    throw new Error("إجمالي صور التحليل أكبر من الحد المسموح.");
  }
  return { segments, scenes, frames };
}
function buildPrompt({ segments, scenes, frames }) {
  return [
    "You are CLIP AI Brain, an editorial assistant for finding strong short-form video moments.",
    "Analyze the timestamped transcript and local visual-change measurements. If supplied, inspect attached still frames. You have NOT heard the audio; transcript is the only speech evidence.",
    "Scene visualChangeScore is a rough frame-difference signal, not an object/action/emotion label. Use it only as weak timing context.",
    "Return JSON only: {moments:[{start:number,end:number,hook:string,summary:string,reason:string,confidence:number,signals:string[],visualEvidence:string}],editorialGuidance:{hookStrategy:string,pacing:string,sequence:string,framing:string,subtitles:string,audio:string,effects:string},overallSummary:string,limitations:string[]}.",
    "Find up to 8 self-contained, context-complete moments. Prefer clear hooks, meaningful turns, useful explanations, humor explicitly present in words, and strong conclusions. Keep original spoken audio; do not recommend dubbing.",
    "Use only evidence in transcript or supplied frames. Never infer events between frames. Keep timestamps within transcript range. Confidence is 0 to 1. Write explanations in Arabic.",
    "TRANSCRIPT: " + JSON.stringify(segments),
    "SCENE MARKERS: " + JSON.stringify(scenes),
    "FRAME TIMESTAMPS: " + JSON.stringify(frames.map(frame => ({ time: frame.time })))
  ].join("\n\n");
}
function normalizeAnalysis(data, segments) {
  if (!data || !Array.isArray(data.moments)) throw new Error("استجابة AI لا تحتوي على moments.");
  const min = Math.min(...segments.map(item => item.start));
  const max = Math.max(...segments.map(item => item.end));
  const clean = (value, limit = 400) => String(value ?? "").trim().slice(0, limit);
  const moments = data.moments.slice(0, 8).map((item, index) => {
    const start = Number(item?.start), end = Number(item?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < min || end > max || end <= start) return null;
    return {
      id: "ai-moment-" + (index + 1), start, end, hook: clean(item.hook, 240),
      summary: clean(item.summary, 700), reason: clean(item.reason, 500),
      visualEvidence: clean(item.visualEvidence, 500),
      confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0)),
      signals: Array.isArray(item.signals) ? item.signals.map(value => clean(value)).filter(Boolean).slice(0, 8) : [],
      source: "provider-analysis"
    };
  }).filter(Boolean).sort((a, b) => a.start - b.start);
  if (!moments.length) throw new Error("لم يرجع مزود AI أي لحظات صالحة ضمن توقيت الفيديو.");
  return {
    moments, overallSummary: clean(data.overallSummary, 1200),
    editorialGuidance: {
      hookStrategy: clean(data.editorialGuidance?.hookStrategy),
      pacing: clean(data.editorialGuidance?.pacing), sequence: clean(data.editorialGuidance?.sequence),
      framing: clean(data.editorialGuidance?.framing), subtitles: clean(data.editorialGuidance?.subtitles),
      audio: clean(data.editorialGuidance?.audio), effects: clean(data.editorialGuidance?.effects)
    },
    limitations: Array.isArray(data.limitations) ? data.limitations.map(value => clean(value)).filter(Boolean).slice(0, 8) : []
  };
}
async function callGemini(input, env, fetchImpl) {
  if (!env.GEMINI_API_KEY) throw new Error("لم يتم إعداد مفتاح Gemini في Cloudflare Secrets.");
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(env.GEMINI_API_KEY);
  const parts = [{ text: buildPrompt(input) }, ...input.frames.map(frame => ({
    inline_data: { mime_type: frame.mimeType, data: frame.data }
  }))];
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55_000);
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
        contents: [{ role: "user", parts }]
      }), signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Gemini تعذر إكمال الطلب (" + response.status + ").");
    const raw = payload.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("\n") || "";
    let parsed;
    try { parsed = JSON.parse(raw); }
    catch {
      const start = raw.indexOf("{"), end = raw.lastIndexOf("}");
      if (start < 0 || end <= start) throw new Error("استجابة Gemini غير صالحة.");
      parsed = JSON.parse(raw.slice(start, end + 1));
    }
    return { provider: "gemini", model, analysis: normalizeAnalysis(parsed, input.segments), fallbackUsed: false, warnings: [] };
  } finally { clearTimeout(timeout); }
}
async function consumeQuota(uid, env) {
  if (!env.USAGE_KV) return { enforced: false, dailyLimit: DAILY_LIMIT };
  const key = "daily:" + new Date().toISOString().slice(0, 10) + ":" + uid;
  const count = Number(await env.USAGE_KV.get(key) || 0);
  if (count >= DAILY_LIMIT) throw new Error("DAILY_LIMIT");
  await env.USAGE_KV.put(key, String(count + 1), { expirationTtl: 172800 });
  return { enforced: true, dailyLimit: DAILY_LIMIT };
}
async function handleRequestCore(request, env = {}, deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204 });
  if (request.method === "GET" && url.pathname === "/health") {
    return json({ ok: true, service: "clip-ai-api-gateway", phase: "private-preview" });
  }
  if (url.pathname !== "/api/analyze") return json({ ok: false, error: "Not found." }, 404);
  if (request.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);
  const origin = request.headers.get("Origin") || "";
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  if (origin && (!allowedOrigins.length || !allowedOrigins.includes(origin))) return json({ ok: false, error: "Origin not allowed." }, 403);
  if (env.ENABLE_ANALYZE !== "true") return json({ ok: false, error: "بوابة التحليل غير مفعلة بعد." }, 503);
  if (!env.USAGE_KV) return json({ ok: false, error: "لم يتم إعداد حصة الاستخدام الآمنة بعد." }, 503);
  const authorization = request.headers.get("Authorization") || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return json({ ok: false, error: "سجّل الدخول أولاً لاستخدام AI السحابي." }, 401);
  let user;
  try {
    user = await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID, { fetchImpl, cryptoImpl: deps.cryptoImpl });
  } catch { return json({ ok: false, error: "جلسة الدخول غير صالحة. سجّل الدخول مجددًا." }, 401); }
  const length = Number(request.headers.get("Content-Length") || 0);
  if (length > MAX_BODY_BYTES) return json({ ok: false, error: "حجم بيانات التحليل كبير جدًا." }, 413);
  let raw;
  try { raw = await request.text(); }
  catch { return json({ ok: false, error: "تعذر قراءة بيانات التحليل." }, 400); }
  if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ ok: false, error: "حجم بيانات التحليل كبير جدًا." }, 413);
  let input;
  try { input = validateAnalysisBody(JSON.parse(raw)); }
  catch (error) { return json({ ok: false, error: String(error.message || "بيانات غير صالحة.") }, 400); }
  let quota;
  try { quota = await consumeQuota(user.uid, env); }
  catch (error) {
    return json({ ok: false, error: error.message === "DAILY_LIMIT" ? "وصلت إلى الحد اليومي لتحليل AI. حاول غدًا." : "تعذر التحقق من حصة الاستخدام." }, 429);
  }
  try {
    const result = await callGemini(input, env, fetchImpl);
    return json({ ok: true, ...result, quota: { dailyLimit: quota.dailyLimit, enforced: quota.enforced } });
  } catch (error) {
    return json({ ok: false, error: String(error.message || "تعذر تحليل AI.") }, 502);
  }
}
export async function handleRequest(request, env = {}, deps = {}) {
  const response = await handleRequestCore(request, env, deps);
  const origin = request.headers.get("Origin") || "";
  const allowedOrigins = String(env.ALLOWED_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean);
  const headers = new Headers(response.headers);
  if (origin && allowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
    headers.append("Vary", "Origin");
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
export default { fetch(request, env) { return handleRequest(request, env); } };
