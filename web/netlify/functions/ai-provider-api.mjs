const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const reply = (statusCode, payload) => ({ statusCode, headers: JSON_HEADERS, body: JSON.stringify(payload) });
const MAX_SEGMENTS = 500;
const MAX_TEXT = 120000;
const PROVIDERS = Object.freeze({
  openai: { key: "OPENAI_API_KEY", model: process.env.OPENAI_MODEL || "gpt-4o-mini" },
  anthropic: { key: "ANTHROPIC_API_KEY", model: process.env.ANTHROPIC_MODEL || "claude-3-5-haiku-latest" },
  gemini: { key: "GEMINI_API_KEY", model: process.env.GEMINI_MODEL || "gemini-2.5-flash" }
});
const clean = value => String(value ?? "").trim();
export function configuredProviders(env = process.env) {
  return Object.keys(PROVIDERS).filter(name => Boolean(clean(env[PROVIDERS[name].key])));
}
export function parseProviderOrder(value, available) {
  const requested = clean(value).split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const order = (requested.length ? requested : ["gemini", "openai", "anthropic"])
    .filter((name, index, all) => Object.hasOwn(PROVIDERS, name) && all.indexOf(name) === index && available.includes(name));
  return order;
}
export function buildAnalysisPrompt({ segments, scenes }) {
  return [
    "You are CLIP AI's video-editorial analysis engine.",
    "Analyze only the supplied timestamped transcript and sparse scene-change markers. Do not claim to have watched the video.",
    "Return JSON only with this schema: {moments:[{start:number,end:number,hook:string,summary:string,reason:string,confidence:number,signals:string[]}],overallSummary:string,limitations:string[]}.",
    "Find up to 8 self-contained, context-complete moments. Avoid overlapping or repetitive moments. Prefer clear hooks, meaningful turns, useful explanations, humor explicitly present in the text, and strong conclusions.",
    "Do not invent actions, emotions, jokes, visuals, or facts absent from the supplied data. Scene markers are only edit-change hints, not semantic labels.",
    "Each moment must cite transcript evidence in its summary/reason. Timestamps must stay within supplied segment bounds. confidence is 0..1.",
    "Write hook, summary, reason, overallSummary, and limitations in Arabic. Keep the source excerpt language unchanged when quoting.",
    "TRANSCRIPT: " + JSON.stringify(segments),
    "SCENE MARKERS: " + JSON.stringify(scenes)
  ].join("\n\n");
}
function extractJson(text) {
  const value = clean(text).replace(/^\uFEFF/, "");
  try { return JSON.parse(value); } catch {}
  const start = value.indexOf("{"), end = value.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(value.slice(start, end + 1));
  throw new Error("AI provider returned invalid JSON.");
}
export function normalizeAnalysis(data, segments) {
  if (!data || !Array.isArray(data.moments)) throw new Error("AI response is missing moments.");
  const min = Math.min(...segments.map(s => Number(s.start)));
  const max = Math.max(...segments.map(s => Number(s.end)));
  const moments = data.moments.slice(0, 8).map((item, i) => {
    const start = Number(item.start), end = Number(item.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < min || end > max || end <= start) return null;
    return {
      id: "ai-moment-" + (i + 1), start, end,
      hook: clean(item.hook).slice(0, 240),
      summary: clean(item.summary).slice(0, 700),
      reason: clean(item.reason).slice(0, 500),
      confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0)),
      signals: Array.isArray(item.signals) ? item.signals.map(clean).filter(Boolean).slice(0, 8) : [],
      source: "provider-analysis"
    };
  }).filter(Boolean).sort((a,b) => a.start-b.start);
  return { moments, overallSummary: clean(data.overallSummary).slice(0, 1200), limitations: Array.isArray(data.limitations) ? data.limitations.map(clean).filter(Boolean).slice(0, 8) : [] };
}
async function callProvider(name, prompt, env = process.env) {
  const spec = PROVIDERS[name], key = clean(env[spec.key]);
  if (!key) throw new Error(name + " is not configured.");
  const model = clean(env[name.toUpperCase() + "_MODEL"]) || spec.model;
  let url, headers, body, read;
  if (name === "openai") {
    url = "https://api.openai.com/v1/chat/completions";
    headers = { Authorization: "Bearer " + key, "Content-Type": "application/json" };
    body = { model, temperature: 0.2, response_format: { type: "json_object" }, messages: [{ role: "system", content: "Return valid JSON only." }, { role: "user", content: prompt }] };
    read = data => data.choices?.[0]?.message?.content;
  } else if (name === "anthropic") {
    url = "https://api.anthropic.com/v1/messages";
    headers = { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" };
    body = { model, max_tokens: 3000, temperature: 0.2, system: "Return valid JSON only.", messages: [{ role: "user", content: prompt }] };
    read = data => data.content?.filter(x => x.type === "text").map(x => x.text).join("\n");
  } else {
    url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=" + encodeURIComponent(key);
    headers = { "Content-Type": "application/json" };
    body = { generationConfig: { temperature: 0.2, responseMimeType: "application/json" }, contents: [{ role: "user", parts: [{ text: prompt }] }] };
    read = data => data.candidates?.[0]?.content?.parts?.map(x => x.text || "").join("\n");
  }
  const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(name + " request failed (" + response.status + "): " + clean(payload.error?.message || payload.message || "provider error").slice(0, 180));
  const text = read(payload);
  if (!text) throw new Error(name + " returned an empty response.");
  return { data: extractJson(text), model };
}
async function validateUser(token, env = process.env) {
  const base = clean(env.SUPABASE_URL).replace(/\/$/, "");
  const anon = clean(env.SUPABASE_ANON_KEY);
  if (!base || !anon) throw new Error("Authentication service is not configured.");
  const response = await fetch(base + "/auth/v1/user", { headers: { apikey: anon, Authorization: "Bearer " + token } });
  if (!response.ok) throw new Error("سجّل الدخول بحساب CLIP AI أولاً.");
  return response.json();
}
export const handler = async event => {
  if (event.httpMethod === "OPTIONS") return reply(204, {});
  if (event.httpMethod === "GET") return reply(200, { ok: true, configuredProviders: configuredProviders(), authenticationRequired: true, mediaUpload: false });
  if (event.httpMethod !== "POST") return reply(405, { ok: false, error: "Method not allowed." });
  if (!event.body || event.body.length > 180000) return reply(413, { ok: false, error: "الطلب كبير جدًا." });
  let body;
  try { body = JSON.parse(event.body); } catch { return reply(400, { ok: false, error: "بيانات الطلب غير صالحة." }); }
  const auth = event.headers?.authorization || event.headers?.Authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  try {
    if (!token) return reply(401, { ok: false, error: "سجّل الدخول أولاً." });
    await validateUser(token);
    if (!Array.isArray(body.segments) || !body.segments.length || body.segments.length > MAX_SEGMENTS) return reply(400, { ok: false, error: "عدد مقاطع التفريغ غير صالح." });
    const segments = body.segments.map(s => ({ start: Number(s.start), end: Number(s.end), text: clean(s.text) }));
    if (segments.some(s => !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end <= s.start || !s.text) || segments.reduce((n,s)=>n+s.text.length,0) > MAX_TEXT) return reply(400, { ok: false, error: "التفريغ يحتوي على توقيت أو نص غير صالح." });
    const scenes = Array.isArray(body.scenes) ? body.scenes.slice(0, 300).map(s => ({ time: Number(s.time) })).filter(s => Number.isFinite(s.time) && s.time >= 0) : [];
    const available = configuredProviders();
    const order = parseProviderOrder(clean(process.env.CLIPAI_AI_PROVIDER_ORDER), available);
    if (!order.length) return reply(503, { ok: false, error: "لم يتم إعداد أي مزود AI في إعدادات الخادم." });
    const prompt = buildAnalysisPrompt({ segments, scenes });
    const failures = [];
    for (const provider of order) {
      try {
        const result = await callProvider(provider, prompt);
        const analysis = normalizeAnalysis(result.data, segments);
        return reply(200, { ok: true, provider, model: result.model, analysis, fallbackUsed: failures.length > 0, warnings: failures });
      } catch (error) { failures.push({ provider, error: clean(error.message).slice(0, 220) }); }
    }
    return reply(502, { ok: false, error: "تعذر على مزودي AI إكمال التحليل.", providerErrors: failures });
  } catch (error) {
    const status = /سجّل الدخول/.test(error.message) ? 401 : /غير صالح|كبير جدًا/.test(error.message) ? 400 : 503;
    return reply(status, { ok: false, error: clean(error.message).slice(0, 240) });
  }
};
