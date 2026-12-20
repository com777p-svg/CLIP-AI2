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
export function validateAnalysisBody(body) {
  if (!body || !Array.isArray(body.segments) || body.segments.length < 1 || body.segments.length > 500) {
    throw new Error("عدد مقاطع التفريغ غير صالح (1–500).");
  }
  const clean = (value, max = 500) => String(value ?? "").trim().slice(0, max);
  const segments = body.segments.map(segment => ({
    start: Number(segment?.start), end: Number(segment?.end), text: clean(segment?.text, 12000)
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
    time: Number(frame?.time), mimeType: clean(frame?.mimeType || "image/jpeg", 40), data: clean(frame?.data, 100000)
  })).filter(frame => Number.isFinite(frame.time) && frame.time >= 0 &&
    ["image/jpeg", "image/png", "image/webp"].includes(frame.mimeType) &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(frame.data) && frame.data.length <= 100000) : [];
  if (frames.reduce((sum, frame) => sum + frame.data.length, 0) > 450000) {
    throw new Error("إجمالي صور التحليل أكبر من الحد المسموح.");
  }
  const localMoments = Array.isArray(body.localMoments) ? body.localMoments.slice(0, 12).map(item => ({
    start: Number(item?.start), end: Number(item?.end),
    score: Math.max(0, Math.min(100, Number(item?.score) || 0)),
    excerpt: clean(item?.excerpt || item?.summary || "", 500),
    reason: clean(item?.reason || "", 300)
  })).filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.start >= 0 && item.end > item.start) : [];
  const editorialExamples = Array.isArray(body.editorialExamples) ? body.editorialExamples.slice(-8).map(example => ({
    rating: ["strong", "average", "weak"].includes(example?.rating) ? example.rating : "average",
    note: clean(example?.note, 240),
    moments: Array.isArray(example?.moments) ? example.moments.slice(0, 6).map(moment => ({
      excerpt: clean(moment?.excerpt, 240),
      visualEvidence: clean(moment?.visualEvidence, 240),
      localScore: Math.max(0, Math.min(100, Number(moment?.localScore) || 0)),
      duration: Math.max(0, Math.min(600, Number(moment?.end) - Number(moment?.start)))
    })).filter(moment => moment.duration > 0) : [],
    edit: {
      aspectRatio: ["9:16", "16:9", "1:1"].includes(example?.edit?.aspectRatio) ? example.edit.aspectRatio : "unknown",
      framing: ["contain", "cover", "blur"].includes(example?.edit?.framing) ? example.edit.framing : "unknown",
      quality: Math.max(144, Math.min(2160, Number(example?.edit?.quality) || 720)),
      fps: Math.max(1, Math.min(120, Number(example?.edit?.fps) || 30)),
      brightness: Math.max(-1, Math.min(1, Number(example?.edit?.brightness) || 0)),
      contrast: Math.max(0, Math.min(3, Number(example?.edit?.contrast) || 1)),
      saturation: Math.max(0, Math.min(3, Number(example?.edit?.saturation) || 1)),
      hasMusic: Boolean(example?.edit?.hasMusic),
      musicVolume: Math.max(0, Math.min(1, Number(example?.edit?.musicVolume) || 0)),
      watermark: Boolean(example?.edit?.watermark),
      clipCount: Math.max(1, Math.min(100, Number(example?.edit?.clipCount) || 1)),
      totalDuration: Math.max(0, Math.min(3600, Number(example?.edit?.totalDuration) || 0)),
      clipRanges: Array.isArray(example?.edit?.clipRanges) ? example.edit.clipRanges.slice(0, 12).map(clip => ({
        order: Math.max(1, Math.min(12, Number(clip?.order) || 1)),
        duration: Math.max(0, Math.min(600, Number(clip?.end) - Number(clip?.start)))
      })).filter(clip => clip.duration > 0) : []
    }
  })).filter(example => example.moments.length) : [];
  const collectiveGuidance = Array.isArray(body.collectiveGuidance) ? body.collectiveGuidance.slice(0, 30).map(pattern => ({
    pattern: clean(pattern?.pattern, 100),
    sampleCount: Math.max(0, Math.min(1000000, Number(pattern?.sampleCount) || 0)),
    strongRate: Math.max(0, Math.min(1, Number(pattern?.strongRate) || 0)),
    weakRate: Math.max(0, Math.min(1, Number(pattern?.weakRate) || 0)),
    preferred: {
      averageClipDuration: Math.max(0, Math.min(600, Number(pattern?.preferred?.averageClipDuration) || 0)),
      brightness: Math.max(-1, Math.min(1, Number(pattern?.preferred?.brightness) || 0)),
      contrast: Math.max(0, Math.min(3, Number(pattern?.preferred?.contrast) || 1)),
      saturation: Math.max(0, Math.min(3, Number(pattern?.preferred?.saturation) || 1)),
      musicVolume: Math.max(0, Math.min(1, Number(pattern?.preferred?.musicVolume) || 0))
    }
  })).filter(pattern => pattern.pattern && pattern.sampleCount > 0) : [];
  return { segments, scenes, frames, localMoments, editorialExamples, collectiveGuidance };
}
export function buildPrompt({ segments, scenes, frames = [], localMoments = [], editorialExamples = [], collectiveGuidance = [] }) {
  return [
    "You are CLIP AI Brain, an editorial assistant for finding strong short-form video moments.",
    "Analyze the timestamped transcript and local visual-change measurements. If supplied, inspect attached still frames. You have NOT heard the audio; transcript is the only speech evidence.",
    "Scene visualChangeScore is a rough frame-difference signal, not an object/action/emotion label. Use it only as weak timing context.",
    "Return JSON only: {moments:[{start:number,end:number,hook:string,summary:string,reason:string,confidence:number,signals:string[],visualEvidence:string}],editorialGuidance:{hookStrategy:string,pacing:string,sequence:string,framing:string,subtitles:string,audio:string,effects:string},overallSummary:string,limitations:string[]}.",
    "Use CLIP AI local candidate moments as proposals and weak priors, not unquestionable truth. Re-evaluate against transcript and images; improve boundaries, merge duplicates, and add strong missed moments. Find up to 8 self-contained moments.",
    "EDITORIAL EXPERIENCE: Learn softly from user-rated examples from completed edits, comparing strong, average and weak ratings. Consider selected moment characteristics, pacing, duration, clip order, aspect ratio, framing, color and music choices. Do not claim engagement or view metrics unless supplied.",
    "COLLECTIVE PATTERNS: Use anonymized aggregate patterns only as weak population-level priors. Low sample counts are uncertain; never treat them as universal rules.",
    "Return practical suggestions for hook strategy, pacing, sequence, framing, subtitles, audio and effects. These are suggestions, not applied edits. Preserve original spoken audio; never recommend dubbing.",
    "Use attached still frames only for visible subjects/actions/setting. Do not infer audio or events between frames. Never invent evidence. Keep timestamps within transcript range. Confidence is 0 to 1. Write explanations in Arabic.",
    "TRANSCRIPT: " + JSON.stringify(segments),
    "SCENE MARKERS: " + JSON.stringify(scenes),
    "LOCAL CLIP AI CANDIDATES: " + JSON.stringify(localMoments),
    "USER-RATED EDITORIAL EXAMPLES: " + JSON.stringify(editorialExamples),
    "ANONYMIZED COLLECTIVE EDITORIAL PATTERNS: " + JSON.stringify(collectiveGuidance),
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
async function requestProviderJson(url, options, provider, fetchImpl) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);
  try {
    const response = await fetchImpl(url, { ...options, signal: controller.signal });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(provider + " failed (" + response.status + ").");
    return payload;
  } finally { clearTimeout(timeout); }
}
function extractProviderJson(raw) {
  const value = String(raw || "").trim().replace(/^\uFEFF/, "");
  try { return JSON.parse(value); } catch {}
  const start = value.indexOf("{"), end = value.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("استجابة مزود AI غير صالحة.");
  return JSON.parse(value.slice(start, end + 1));
}
async function callProvider(provider, input, env, fetchImpl) {
  const prompt = buildPrompt(input);
  let payload, raw, model;
  if (provider === "openai") {
    model = env.OPENAI_MODEL || "gpt-4o-mini";
    payload = await requestProviderJson("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.2, response_format: { type: "json_object" },
        messages: [{ role: "system", content: "Return valid JSON only." }, { role: "user", content: [
          { type: "text", text: prompt },
          ...input.frames.map(frame => ({ type: "image_url", image_url: { url: "data:" + frame.mimeType + ";base64," + frame.data, detail: "low" } }))
        ] }]
      })
    }, provider, fetchImpl);
    raw = payload.choices?.[0]?.message?.content;
  } else if (provider === "anthropic") {
    model = env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest";
    payload = await requestProviderJson("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({
        model, max_tokens: 3000, temperature: 0.2, system: "Return valid JSON only.",
        messages: [{ role: "user", content: [
          { type: "text", text: prompt },
          ...input.frames.map(frame => ({ type: "image", source: { type: "base64", media_type: frame.mimeType, data: frame.data } }))
        ] }]
      })
    }, provider, fetchImpl);
    raw = payload.content?.filter(part => part.type === "text").map(part => part.text).join("\n");
  } else {
    model = env.GEMINI_MODEL || "gemini-2.5-flash";
    payload = await requestProviderJson("https://generativelanguage.googleapis.com/v1beta/models/" +
      encodeURIComponent(model) + ":generateContent", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
        contents: [{ role: "user", parts: [
          { text: prompt },
          ...input.frames.map(frame => ({ inline_data: { mime_type: frame.mimeType, data: frame.data } }))
        ] }]
      })
    }, provider, fetchImpl);
    raw = payload.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("\n");
  }
  if (!raw) throw new Error(provider + " returned an empty response.");
  return { model, data: extractProviderJson(raw) };
}
export async function analyzeWithProviders(input, env, fetchImpl) {
  const available = {
    gemini: Boolean(env.GEMINI_API_KEY),
    openai: Boolean(env.OPENAI_API_KEY),
    anthropic: Boolean(env.ANTHROPIC_API_KEY)
  };
  const requested = String(env.CLIPAI_AI_PROVIDER_ORDER || "gemini,openai,anthropic")
    .split(",").map(value => value.trim().toLowerCase()).filter(Boolean);
  const order = requested.filter((name, index, all) =>
    Object.hasOwn(available, name) && available[name] && all.indexOf(name) === index);
  if (!order.length) throw new Error("لم يتم إعداد أي مفتاح API لمزود AI في Cloudflare Secrets.");
  const failures = [];
  for (const provider of order) {
    try {
      const result = await callProvider(provider, input, env, fetchImpl);
      return {
        provider, model: result.model,
        analysis: normalizeAnalysis(result.data, input.segments),
        fallbackUsed: failures.length > 0,
        warnings: failures
      };
    } catch (error) {
      failures.push({ provider, error: String(error?.message || "provider error").slice(0, 220) });
    }
  }
  throw new Error("تعذر على مزودي AI إكمال التحليل: " + failures.map(item => item.provider).join(", "));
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
    const result = await analyzeWithProviders(input, env, fetchImpl);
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
