import { createPublicKey, verify as verifySignature } from "node:crypto";
import { analyzeWithProviders, validateAnalysisInput } from "../../../functions/ai-core.js";

const JSON_HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff"
};
const reply = (statusCode, payload) => ({
  statusCode,
  headers: JSON_HEADERS,
  body: JSON.stringify(payload)
});
const MAX_BODY_BYTES = 700000;
const FIREBASE_CERTS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
let cachedJwks = null;
let jwksExpiresAt = 0;

async function getFirebaseJwks() {
  if (cachedJwks && Date.now() < jwksExpiresAt) return cachedJwks;
  const response = await fetch(FIREBASE_CERTS_URL, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("تعذر التحقق من جلسة Firebase حاليًا.");
  const data = await response.json();
  if (!Array.isArray(data.keys) || !data.keys.length) throw new Error("تعذر تحميل مفاتيح التحقق من Firebase.");
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 3600);
  cachedJwks = data.keys;
  jwksExpiresAt = Date.now() + Math.max(60, Math.min(maxAge, 21600)) * 1000;
  return cachedJwks;
}

async function validateFirebaseToken(token, env = process.env) {
  const projectId = String(env.FIREBASE_PROJECT_ID || env.VITE_FIREBASE_PROJECT_ID || "sopprt-plyer").trim();
  if (!projectId) throw new Error("إعداد Firebase Project ID مفقود في Netlify.");
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("جلسة الدخول غير صالحة. سجّل الدخول مجددًا.");
  let header, claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new Error("جلسة الدخول غير صالحة. سجّل الدخول مجددًا.");
  }
  if (header.alg !== "RS256" || !header.kid || typeof claims.sub !== "string" || !claims.sub) {
    throw new Error("جلسة الدخول غير صالحة. سجّل الدخول مجددًا.");
  }
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== "https://securetoken.google.com/" + projectId ||
      !Number.isFinite(claims.exp) || claims.exp <= now ||
      !Number.isFinite(claims.iat) || claims.iat > now + 300 ||
      !Number.isFinite(claims.auth_time) || claims.auth_time > now + 300 ||
      now - claims.iat > 3600 * 24 * 7) {
    throw new Error("جلسة الدخول غير صالحة أو انتهت. سجّل الدخول مجددًا.");
  }
  const jwks = await getFirebaseJwks();
  const jwk = jwks.find(key => key.kid === header.kid && key.kty === "RSA");
  if (!jwk) {
    cachedJwks = null;
    jwksExpiresAt = 0;
    throw new Error("مفتاح جلسة Firebase غير معروف. أعد تسجيل الدخول.");
  }
  const publicKey = createPublicKey({ key: jwk, format: "jwk" });
  const signed = Buffer.from(parts[0] + "." + parts[1]);
  const signature = Buffer.from(parts[2], "base64url");
  if (!verifySignature("RSA-SHA256", signed, publicKey, signature)) {
    throw new Error("جلسة الدخول غير صالحة. سجّل الدخول مجددًا.");
  }
  return { uid: claims.sub, email: claims.email || "" };
}

export const handler = async event => {
  if (event.httpMethod === "OPTIONS") return { statusCode: 204, headers: JSON_HEADERS, body: "" };
  if (event.httpMethod === "GET") {
    return reply(200, { ok: true, provider: "Gemini", authenticationRequired: true, mediaUpload: false });
  }
  if (event.httpMethod !== "POST") return reply(405, { ok: false, error: "Method not allowed." });
  if (!event.body || Buffer.byteLength(event.body, "utf8") > MAX_BODY_BYTES) {
    return reply(413, { ok: false, error: "حجم بيانات التحليل كبير جدًا." });
  }
  let body;
  try {
    body = JSON.parse(event.body);
  } catch {
    return reply(400, { ok: false, error: "بيانات الطلب غير صالحة." });
  }
  const headers = event.headers || {};
  const authorization = headers.authorization || headers.Authorization || "";
  const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!token) return reply(401, { ok: false, error: "سجّل الدخول أولاً لاستخدام تحليل AI السحابي." });

  try {
    await validateFirebaseToken(token);
  } catch (error) {
    const message = String(error?.message || "");
    const status = message.includes("تعذر") ? 503 : 401;
    return reply(status, { ok: false, error: message || "جلسة الدخول غير صالحة." });
  }

  let input;
  try {
    input = validateAnalysisInput(body);
  } catch (error) {
    return reply(400, { ok: false, error: String(error?.message || "بيانات التحليل غير صالحة.") });
  }

  try {
    const env = {
      ...process.env,
      CLIPAI_AI_PROVIDER_ORDER: "gemini"
    };
    const result = await analyzeWithProviders(input, { env });
    return reply(200, { ok: true, ...result });
  } catch (error) {
    return reply(502, {
      ok: false,
      error: String(error?.message || "تعذر تحليل AI."),
      providerErrors: Array.isArray(error?.providerErrors) ? error.providerErrors : []
    });
  }
};
