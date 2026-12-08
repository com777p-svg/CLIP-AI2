const PROVIDER_ORDER = ["gemini", "openai", "anthropic"];
const clean = value => String(value ?? "").trim();

export function getProviderOrder(env = process.env) {
  const enabledKey = value => {
    const key = clean(value);
    return key && !["DISABLED", "NOT_CONFIGURED"].includes(key.toUpperCase()) ? key : "";
  };
  const configured = {
    openai: enabledKey(env.OPENAI_API_KEY),
    anthropic: enabledKey(env.ANTHROPIC_API_KEY),
    gemini: enabledKey(env.GEMINI_API_KEY)
  };
  const requested = clean(env.CLIPAI_AI_PROVIDER_ORDER).split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  const order = (requested.length ? requested : PROVIDER_ORDER)
    .filter((name, index, all) => Object.hasOwn(configured, name) && configured[name] && all.indexOf(name) === index);
  return { order, configured: PROVIDER_ORDER.filter(name => configured[name]) };
}

export function validateAnalysisInput(body) {
  if (!body || !Array.isArray(body.segments) || body.segments.length < 1 || body.segments.length > 500) {
    throw new Error("عدد مقاطع التفريغ غير صالح (1–500).");
  }
  const segments = body.segments.map(segment => ({
    start: Number(segment?.start),
    end: Number(segment?.end),
    text: clean(segment?.text)
  }));
  if (segments.some(s => !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.start < 0 || s.end <= s.start || !s.text) ||
      segments.reduce((sum, s) => sum + s.text.length, 0) > 120000) {
    throw new Error("التفريغ يحتوي على توقيت أو نص غير صالح.");
  }
  const scenes = Array.isArray(body.scenes)
    ? body.scenes.slice(0, 300).map(s => ({
        time: Number(s?.time),
        visualChangeScore: Math.max(0, Math.min(1, Number(s?.visualChangeScore) || 0))
      })).filter(s => Number.isFinite(s.time) && s.time >= 0)
    : [];
  return { segments, scenes };
}

export function buildAnalysisPrompt({ segments, scenes }) {
  return [
    "You are CLIP AI Brain, an editorial assistant for finding strong short-form video moments.",
    "Analyze ONLY the timestamped transcript and local visual-change measurements below. You have NOT watched the video or heard the audio.",
    "Scene visualChangeScore is a rough frame-difference signal from CLIP AI local pre-scan, not an object/action/emotion label. Use it only as weak timing context.",
    "Return JSON only: {moments:[{start:number,end:number,hook:string,summary:string,reason:string,confidence:number,signals:string[]}],overallSummary:string,limitations:string[]}.",
    "Find up to 8 self-contained, context-complete moments. Prefer clear hooks, meaningful turns, useful explanations, humor explicitly present in the words, and strong conclusions. Avoid repetition and overlapping ranges.",
    "Never invent actions, visuals, emotions, jokes, dialogue, or facts. Scene markers are edit-change hints only, not evidence of meaning.",
    "Each reason must refer to evidence in the supplied transcript. Keep every timestamp within the transcript's overall time range. Confidence must be between 0 and 1.",
    "Write hook, summary, reason, overallSummary and limitations in Arabic. Preserve any quoted source text in its original language.",
    "TRANSCRIPT: " + JSON.stringify(segments),
    "SCENE MARKERS: " + JSON.stringify(scenes)
  ].join("\n\n");
}

function extractJson(text) {
  const value = clean(text).replace(/^\uFEFF/, "");
  try { return JSON.parse(value); } catch {}
  const start = value.indexOf("{");
  const end = value.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(value.slice(start, end + 1));
  throw new Error("مزود AI أعاد استجابة غير صالحة.");
}

export function normalizeAnalysis(data, segments) {
  if (!data || !Array.isArray(data.moments)) throw new Error("استجابة AI لا تحتوي على moments.");
  const min = Math.min(...segments.map(s => s.start));
  const max = Math.max(...segments.map(s => s.end));
  const moments = data.moments.slice(0, 8).map((item, index) => {
    const start = Number(item?.start), end = Number(item?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < min || end > max || end <= start) return null;
    return {
      id: "ai-moment-" + (index + 1), start, end,
      hook: clean(item.hook).slice(0, 240),
      summary: clean(item.summary).slice(0, 700),
      reason: clean(item.reason).slice(0, 500),
      confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0)),
      signals: Array.isArray(item.signals) ? item.signals.map(clean).filter(Boolean).slice(0, 8) : [],
      source: "provider-analysis"
    };
  }).filter(Boolean).sort((a, b) => a.start - b.start);
  if (!moments.length) throw new Error("لم يرجع مزود AI أي لحظات صالحة ضمن توقيت الفيديو.");
  return {
    moments,
    overallSummary: clean(data.overallSummary).slice(0, 1200),
    limitations: Array.isArray(data.limitations) ? data.limitations.map(clean).filter(Boolean).slice(0, 8) : []
  };
}

async function requestJson(url, options, provider, fetchImpl) {
  const response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(60000) });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = clean(payload.error?.message || payload.message || "provider error").slice(0, 180);
    throw new Error(provider + " failed (" + response.status + "): " + detail);
  }
  return payload;
}

async function callProvider(provider, prompt, env, fetchImpl) {
  let payload, text, model;
  if (provider === "openai") {
    model = clean(env.OPENAI_MODEL) || "gpt-4o-mini";
    payload = await requestJson("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.2, response_format: { type: "json_object" },
        messages: [{ role: "system", content: "Return valid JSON only." }, { role: "user", content: prompt }]
      })
    }, provider, fetchImpl);
    text = payload.choices?.[0]?.message?.content;
  } else if (provider === "anthropic") {
    model = clean(env.ANTHROPIC_MODEL) || "claude-3-5-haiku-latest";
    payload = await requestJson("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
      body: JSON.stringify({
        model, max_tokens: 3000, temperature: 0.2, system: "Return valid JSON only.",
        messages: [{ role: "user", content: prompt }]
      })
    }, provider, fetchImpl);
    text = payload.content?.filter(part => part.type === "text").map(part => part.text).join("\n");
  } else {
    model = clean(env.GEMINI_MODEL) || "gemini-2.5-flash";
    const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) +
      ":generateContent?key=" + encodeURIComponent(env.GEMINI_API_KEY);
    payload = await requestJson(url, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
        contents: [{ role: "user", parts: [{ text: prompt }] }]
      })
    }, provider, fetchImpl);
    text = payload.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("\n");
  }
  if (!text) throw new Error(provider + " returned an empty response.");
  return { data: extractJson(text), model };
}

export async function analyzeWithProviders({ segments, scenes }, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const { order, configured } = getProviderOrder(env);
  if (!order.length) throw new Error("لم يتم إعداد أي مفتاح API لمزود AI في الخادم.");
  const prompt = buildAnalysisPrompt({ segments, scenes });
  const failures = [];
  for (const provider of order) {
    try {
      const result = await callProvider(provider, prompt, env, fetchImpl);
      return {
        provider, model: result.model,
        analysis: normalizeAnalysis(result.data, segments),
        fallbackUsed: failures.length > 0,
        warnings: failures
      };
    } catch (error) {
      failures.push({ provider, error: clean(error?.message || "provider error").slice(0, 220) });
    }
  }
  const error = new Error("تعذر على مزودي AI إكمال التحليل.");
  error.providerErrors = failures;
  error.configuredProviders = configured;
  throw error;
}
