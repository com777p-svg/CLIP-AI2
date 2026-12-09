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
  const frames = Array.isArray(body.frames) ? body.frames.slice(0, 6).map(frame => ({
    time: Number(frame?.time), mimeType: clean(frame?.mimeType || "image/jpeg"), data: clean(frame?.data)
  })).filter(frame => Number.isFinite(frame.time) && frame.time >= 0 &&
    ["image/jpeg", "image/png", "image/webp"].includes(frame.mimeType) &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(frame.data) && frame.data.length <= 100000) : [];
  if (frames.reduce((sum, frame) => sum + frame.data.length, 0) > 450000) throw new Error("إجمالي صور التحليل أكبر من الحد المسموح.");
  const localMoments = Array.isArray(body.localMoments) ? body.localMoments.slice(0, 12).map(item => ({
    start: Number(item?.start), end: Number(item?.end), score: Math.max(0, Math.min(100, Number(item?.score) || 0)),
    excerpt: clean(item?.excerpt || item?.summary || "").slice(0, 500),
    reason: clean(item?.reason || "").slice(0, 300)
  })).filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.start >= 0 && item.end > item.start) : [];
  const editorialExamples = Array.isArray(body.editorialExamples) ? body.editorialExamples.slice(-8).map(example => ({
    rating: ["strong", "average", "weak"].includes(example?.rating) ? example.rating : "average",
    note: clean(example?.note).slice(0, 240),
    moments: Array.isArray(example?.moments) ? example.moments.slice(0, 6).map(moment => ({
      excerpt: clean(moment?.excerpt).slice(0, 240),
      visualEvidence: clean(moment?.visualEvidence).slice(0, 240),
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
      clipRanges: Array.isArray(example?.edit?.clipRanges) ? example.edit.clipRanges.slice(0, 12).map(clip => ({ order: Math.max(1, Math.min(12, Number(clip.order) || 1)), duration: Math.max(0, Math.min(600, Number(clip.end) - Number(clip.start))) })).filter(clip => clip.duration > 0) : []
    }
  })).filter(example => example.moments.length) : [];
  const collectiveGuidance = Array.isArray(body.collectiveGuidance) ? body.collectiveGuidance.slice(0, 30).map(pattern => ({
    pattern: clean(pattern?.pattern).slice(0, 100),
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

export function buildAnalysisPrompt({ segments, scenes, frames = [], localMoments = [], editorialExamples = [], collectiveGuidance = [] }) {
  return [
    "You are CLIP AI Brain, an editorial assistant for finding strong short-form video moments.",
    "Analyze the timestamped transcript and local visual-change measurements. If supplied, inspect the attached still frames as visual evidence. You have NOT heard the audio; transcript is the only speech evidence.",
    "Scene visualChangeScore is a rough frame-difference signal from CLIP AI local pre-scan, not an object/action/emotion label. Use it only as weak timing context.",
    "Return JSON only: {moments:[{start:number,end:number,hook:string,summary:string,reason:string,confidence:number,signals:string[],visualEvidence:string}],editorialGuidance:{hookStrategy:string,pacing:string,sequence:string,framing:string,subtitles:string,audio:string,effects:string},overallSummary:string,limitations:string[]}.",
    "Use CLIP AI local candidate moments below as proposals and weak priors, not unquestionable truth. Re-evaluate them against transcript and attached images; improve boundaries, merge duplicates, and add strong missed moments. Find up to 8 self-contained, context-complete moments. Prefer clear hooks, meaningful turns, useful explanations, humor explicitly present in the words, and strong conclusions.",
    "EDITORIAL EXPERIENCE: The following are user-rated examples from previous completed edits. Learn patterns from strong vs weak examples, including selected moment characteristics, pacing/duration, clip order, aspect ratio, framing, color and music choices. Apply these as soft preferences, not rigid rules. Do not claim engagement or view metrics unless explicitly supplied.",
    "Also return practical editorial guidance: hook strategy, pacing, clip sequence, framing/crop, subtitle treatment, audio mix and effects. Base recommendations on the supplied evidence and learned examples. Do not claim a feature was applied; these are suggestions for the editor to review. Keep the original spoken audio; do not recommend dubbing.",
    "Use attached still frames to describe only visible subjects, actions, setting and visual context. Do not infer audio or events between frames. Never invent anything unsupported by transcript or images. Scene markers alone are not visual proof.",
    "Each reason must refer to evidence in the supplied transcript or attached still frames; identify which kind of evidence supports the claim. Keep every timestamp within the transcript's overall time range. Confidence must be between 0 and 1.",
    "Write hook, summary, reason, overallSummary and limitations in Arabic. Preserve any quoted source text in its original language.",
    "TRANSCRIPT: " + JSON.stringify(segments),
    "SCENE MARKERS: " + JSON.stringify(scenes),
    "LOCAL CLIP AI CANDIDATES: " + JSON.stringify(localMoments),
    "USER-RATED EDITORIAL EXAMPLES: " + JSON.stringify(editorialExamples),
    "ANONYMIZED COLLECTIVE EDITORIAL PATTERNS: Use only as weak population-level priors. A pattern with few samples is uncertain; never treat it as a universal rule. " + JSON.stringify(collectiveGuidance),
    "ATTACHED FRAME TIMESTAMPS (images attached separately): " + JSON.stringify(frames.map(frame => ({ time: frame.time })))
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
      visualEvidence: clean(item.visualEvidence).slice(0, 500),
      confidence: Math.max(0, Math.min(1, Number(item.confidence) || 0)),
      signals: Array.isArray(item.signals) ? item.signals.map(clean).filter(Boolean).slice(0, 8) : [],
      source: "provider-analysis"
    };
  }).filter(Boolean).sort((a, b) => a.start - b.start);
  if (!moments.length) throw new Error("لم يرجع مزود AI أي لحظات صالحة ضمن توقيت الفيديو.");
  return {
    moments,
    overallSummary: clean(data.overallSummary).slice(0, 1200),
    editorialGuidance: {
      hookStrategy: clean(data.editorialGuidance?.hookStrategy).slice(0, 400),
      pacing: clean(data.editorialGuidance?.pacing).slice(0, 400),
      sequence: clean(data.editorialGuidance?.sequence).slice(0, 400),
      framing: clean(data.editorialGuidance?.framing).slice(0, 400),
      subtitles: clean(data.editorialGuidance?.subtitles).slice(0, 400),
      audio: clean(data.editorialGuidance?.audio).slice(0, 400),
      effects: clean(data.editorialGuidance?.effects).slice(0, 400)
    },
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

async function callProvider(provider, prompt, env, fetchImpl, frames = []) {
  let payload, text, model;
  if (provider === "openai") {
    model = clean(env.OPENAI_MODEL) || "gpt-4o-mini";
    payload = await requestJson("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: "Bearer " + env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, temperature: 0.2, response_format: { type: "json_object" },
        messages: [{ role: "system", content: "Return valid JSON only." }, { role: "user", content: [{ type: "text", text: prompt }, ...frames.map(frame => ({ type: "image_url", image_url: { url: "data:" + frame.mimeType + ";base64," + frame.data, detail: "low" } }))] }]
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
        messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...frames.map(frame => ({ type: "image", source: { type: "base64", media_type: frame.mimeType, data: frame.data } }))] }]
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
        contents: [{ role: "user", parts: [{ text: prompt }, ...frames.map(frame => ({ inline_data: { mime_type: frame.mimeType, data: frame.data } }))] }]
      })
    }, provider, fetchImpl);
    text = payload.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("\n");
  }
  if (!text) throw new Error(provider + " returned an empty response.");
  return { data: extractJson(text), model };
}

export async function analyzeWithProviders({ segments, scenes, frames = [], localMoments = [], editorialExamples = [], collectiveGuidance = [] }, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const { order, configured } = getProviderOrder(env);
  if (!order.length) throw new Error("لم يتم إعداد أي مفتاح API لمزود AI في الخادم.");
  const prompt = buildAnalysisPrompt({ segments, scenes, frames, localMoments, editorialExamples, collectiveGuidance });
  const failures = [];
  for (const provider of order) {
    try {
      const result = await callProvider(provider, prompt, env, fetchImpl, frames);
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
