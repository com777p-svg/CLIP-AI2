const MAX_BODY = 8192;
const headers = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (statusCode, payload) => ({ statusCode, headers, body: JSON.stringify(payload) });
const config = () => ({
  url: String(process.env.SUPABASE_URL || "").replace(/\/$/, ""),
  anon: process.env.SUPABASE_ANON_KEY || "",
  service: process.env.SUPABASE_SERVICE_ROLE_KEY || ""
});
async function supabase(path, { method = "GET", key, token, body } = {}) {
  const c = config();
  const response = await fetch(c.url + path, {
    method,
    headers: {
      apikey: key || c.anon,
      Authorization: "Bearer " + (token || key || c.anon),
      ...(body ? { "Content-Type": "application/json" } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.msg || data.message || data.error_description || data.error || "Supabase request failed");
  return data;
}
function bearer(event) {
  const value = event.headers.authorization || event.headers.Authorization || "";
  return value.startsWith("Bearer ") ? value.slice(7) : "";
}
async function currentUser(token) {
  if (!token) throw new Error("سجّل الدخول أولاً.");
  return supabase("/auth/v1/user", { token });
}
export const handler = async (event) => {
  if (event.httpMethod === "OPTIONS") return reply(204, {});
  const c = config();
  const route = event.queryStringParameters?.action || "/health";
  if (event.httpMethod === "GET" && route === "/health") {
    return reply(200, { ok: true, configured: Boolean(c.url && c.anon && c.service), auth: "Supabase Auth", wallet: "Postgres ledger RPC", payments: "not enabled" });
  }
  if (!c.url || !c.anon || !c.service) return reply(503, { ok: false, configured: false, error: "خادم الحسابات غير مربوط بعد. يلزم إعداد SUPABASE_URL وSUPABASE_ANON_KEY وSUPABASE_SERVICE_ROLE_KEY." });
  if (!event.body || event.body.length > MAX_BODY) {
    if (event.httpMethod !== "GET") return reply(413, { ok: false, error: "حجم الطلب أكبر من المسموح." });
  }
  let body = {};
  if (event.body) {
    try { body = JSON.parse(event.body); } catch { return reply(400, { ok: false, error: "بيانات JSON غير صالحة." }); }
  }
  try {
    if (event.httpMethod === "POST" && (route === "/auth/signup" || route === "/auth/login")) {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 10 || password.length > 128) {
        return reply(400, { ok: false, error: "أدخل بريدًا صحيحًا وكلمة مرور من 10 أحرف على الأقل." });
      }
      const endpoint = route === "/auth/signup" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
      const result = await supabase(endpoint, { method: "POST", body: { email, password } });
      return reply(200, { ok: true, access_token: result.access_token || null, expires_in: result.expires_in || null, user: result.user || result, confirmation_required: !result.access_token });
    }
    if (event.httpMethod === "POST" && route === "/auth/logout") {
      const token = bearer(event);
      if (token) await supabase("/auth/v1/logout", { method: "POST", token });
      return reply(200, { ok: true });
    }
    if (event.httpMethod === "GET" && route === "/me") {
      const token = bearer(event);
      const user = await currentUser(token);
      const wallet = await supabase("/rest/v1/rpc/clipai_wallet_snapshot", { method: "POST", token, body: {} });
      return reply(200, { ok: true, user: { id: user.id, email: user.email }, wallet });
    }
    if (event.httpMethod === "POST" && route === "/wallet/spend") {
      const token = bearer(event);
      await currentUser(token);
      const action = String(body.action || "");
      const duration = Number(body.duration_seconds || 10);
      if (!Number.isInteger(duration) || duration < 1 || duration > 900 || !["create_clip", "remove_watermark"].includes(action)) {
        return reply(400, { ok: false, error: "طلب استهلاك الكوينز غير صالح." });
      }
      const result = await supabase("/rest/v1/rpc/clipai_spend_coins", {
        method: "POST", token, body: { p_action: action, p_duration_seconds: duration, p_idempotency_key: String(body.idempotency_key || "") }
      });
      return reply(200, { ok: true, wallet: result });
    }
    return reply(404, { ok: false, error: "المسار غير موجود." });
  } catch (error) {
    const message = String(error.message || "");
    const status = /Invalid login|Email not confirmed|already registered|Password should/i.test(message) ? 400 : 401;
    return reply(status, { ok: false, error: message.slice(0, 240) || "تعذر إكمال الطلب." });
  }
};
