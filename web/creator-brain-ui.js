import { buildBrainReview, buildCreatorPackageDraft } from './brain-workflow.js';
import { fuseBrainAnalyses } from './ai-pipeline.js';
import { controlHealth, controlSignIn, controlSignInWithGoogle, controlSignUp, controlGetMe, controlSignOut, controlAnalyzeWithAI } from './control-client.js';

const byId = id => document.getElementById(id);
const brainState = { review: null, localReview: null, packageDraft: null, segments: [], scenes: [] };
const formatTime = value => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
};
function setStatus(id, message, bad = false) {
  const node = byId(id); if (!node) return;
  node.textContent = message; node.dataset.state = bad ? 'error' : 'ok';
}
function renderMoments() {
  const host = byId('brainMoments'); if (!host) return;
  host.replaceChildren();
  if (!brainState.review?.moments.length) {
    host.textContent = 'لم نعثر على اقتراحات كافية بعد. جرّب تفريغ فيديو آخر أو راجع النص يدويًا.';
    return;
  }
  brainState.review.moments.forEach((moment, index) => {
    const card = document.createElement('article'); card.className = 'brain-moment';
    const head = document.createElement('label'); head.className = 'brain-moment-head';
    const check = document.createElement('input'); check.type = 'checkbox'; check.checked = true; check.dataset.momentIndex = String(index);
    const title = document.createElement('b'); title.textContent = 'لحظة مقترحة ' + (index + 1);
    const time = document.createElement('span'); time.textContent = formatTime(moment.start) + ' – ' + formatTime(moment.end);
    head.append(check, title, time);
    const excerpt = document.createElement('p'); excerpt.textContent = moment.excerpt || 'لا يوجد نص واضح لهذه اللحظة.';
    const note = document.createElement('small'); note.textContent = 'درجة إشارات: ' + moment.score + '/100 — ' + moment.reason;
    card.append(head, excerpt, note); host.append(card);
  });
  setStatus('brainStatus', brainState.review.warning);
}
function buildPackage() {
  const selected = [...document.querySelectorAll('[data-moment-index]:checked')]
    .map(input => brainState.review?.moments[Number(input.dataset.momentIndex)])
    .filter(Boolean);
  if (!selected.length) { setStatus('brainStatus', 'اختر لحظة واحدة على الأقل.', true); return; }
  const platform = byId('brainPlatform')?.value || 'tiktok';
  brainState.packageDraft = buildCreatorPackageDraft({
    projectTitle: byId('projectName')?.value || 'مشروعي',
    moments: selected,
    platform
  });
  const host = byId('brainPackage'); host.replaceChildren();
  brainState.packageDraft.clips.forEach((clip, index) => {
    const card = document.createElement('article'); card.className = 'brain-package-card';
    const heading = document.createElement('b'); heading.textContent = 'حزمة المقطع ' + (index + 1) + ' · ' + clip.aspectRatio;
    card.append(heading);
    for (const language of ['arabic', 'english']) {
      const section = document.createElement('section');
      const label = document.createElement('label'); label.textContent = language === 'arabic' ? 'النص العربي — قابل للتحرير' : 'English copy — editable';
      const title = document.createElement('input'); title.value = clip[language].title; title.maxLength = 180; title.dataset.copyField = language + '.title'; title.setAttribute('aria-label', label.textContent + ' title');
      const description = document.createElement('textarea'); description.value = clip[language].description; description.rows = 2; description.dataset.copyField = language + '.description'; description.setAttribute('aria-label', label.textContent + ' description');
      section.append(label, title, description); card.append(section);
    }
    host.append(card);
  });
  byId('downloadBrainPackage').disabled = false;
  setStatus('brainStatus', 'جهزنا مسودة قابلة للتحرير لـ ' + selected.length + ' مقطع. راجع النصوص قبل استخدامها.');
}
function downloadPackage() {
  if (!brainState.packageDraft) return;
  for (const field of document.querySelectorAll('[data-copy-field]')) {
    const [language, key] = field.dataset.copyField.split('.');
    const clip = brainState.packageDraft.clips[Number(field.closest('.brain-package-card').querySelector('b').textContent.match(/\d+/)?.[0] || 1) - 1];
    if (clip) clip[language][key] = field.value;
  }
  const blob = new Blob([JSON.stringify(brainState.packageDraft, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'clip-ai-creator-package.json'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
window.addEventListener('clipai:scene-scan-ready', event => {
  brainState.scenes = Array.isArray(event.detail?.scenes) ? event.detail.scenes : [];
  if (brainState.segments.length) {
    try { brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 }); brainState.review = brainState.localReview; renderMoments(); setStatus('brainStatus', 'أُعيد ترتيب اللحظات بعد إضافة ' + brainState.scenes.length + ' إشارة تغيّر بصري إلى محرك CLIP AI المحلي.'); }
    catch (error) { setStatus('brainStatus', error.message, true); }
  }
});

window.addEventListener('clipai:transcript-ready', event => {
  try {
    brainState.segments = event.detail?.segments || [];
    brainState.scenes = event.detail?.scenes || brainState.scenes;
    brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 });
    brainState.review = brainState.localReview;
    brainState.packageDraft = null;
    byId('downloadBrainPackage').disabled = true;
    byId('brainPackage').replaceChildren();
    renderMoments();
    setStatus('brainStatus', 'اكتمل التحليل الأولي. ' + brainState.review.moments.length + ' اقتراحات للمراجعة · إشارات المشاهد: ' + brainState.review.sceneSignals);
  } catch (error) { setStatus('brainStatus', error.message || 'تعذر تحليل التفريغ.', true); }
});
byId('buildBrainPackage')?.addEventListener('click', () => {
  try { buildPackage(); } catch (error) { setStatus('brainStatus', error.message, true); }
});
byId('downloadBrainPackage')?.addEventListener('click', downloadPackage);
byId('brainAnalyzeBtn')?.addEventListener('click', () => {
  if (!brainState.segments.length) {
    setStatus('brainStatus', 'استورد فيديو ثم نفّذ التفريغ المحلي من المحرر أولاً.', true);
    document.querySelector('[data-tab="editor"]')?.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  try { brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 }); brainState.review = brainState.localReview; renderMoments(); setStatus('brainStatus', 'تم تحديث محركنا المحلي من ' + brainState.review.sourceSegments + ' مقاطع تفريغ و' + brainState.review.sceneSignals + ' إشارات مشهد. ' + brainState.review.methodology); }
  catch (error) { setStatus('brainStatus', error.message, true); }
});

async function refreshAccount() {
  try {
    const health = await controlHealth();
    setStatus('accountServerStatus', health.configured ? 'Firebase Auth وFirestore جاهزان بعد إعداد المشروع.' : 'Firebase غير مربوط بعد. أضف إعدادات VITE_FIREBASE_* ثم أعد البناء.');
  } catch (error) { setStatus('accountServerStatus', error.message, true); }
}
byId('accountForm')?.addEventListener('submit', async event => {
  event.preventDefault();
  const email = byId('accountEmail').value.trim();
  const password = byId('accountPassword').value;
  const mode = byId('accountMode').value;
  const button = byId('accountSubmit'); button.disabled = true;
  try {
    const result = mode === 'signup' ? await controlSignUp(email, password) : await controlSignIn(email, password);
    if (result.confirmation_required) {
      setStatus('accountStatus', 'تم إنشاء الطلب. افتح رسالة تأكيد البريد ثم سجّل الدخول.');
    } else {
      const me = await controlGetMe();
      setStatus('accountStatus', me.wallet ? ('تم تسجيل الدخول: ' + me.user.email + ' · الأصفر: ' + me.wallet.yellow + ' · الأزرق: ' + me.wallet.blue) : ('تم تسجيل الدخول: ' + me.user.email + ' · المحفظة ستُفعّل بعد تجهيز خادم النقاط الآمن.'));
      byId('accountLogout').hidden = false;
    }
  } catch (error) { setStatus('accountStatus', error.message, true); }
  finally { button.disabled = false; }
});
byId('accountGoogleSignIn')?.addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await controlSignInWithGoogle();
    const me = await controlGetMe();
    setStatus('accountStatus', 'تم تسجيل الدخول باستخدام Google: ' + (me.user.email || result.user.email || 'حساب Google') + (me.wallet ? (' · الأصفر: ' + me.wallet.yellow + ' · الأزرق: ' + me.wallet.blue) : ' · المحفظة ستُفعّل بعد تجهيز خادم النقاط الآمن.'));
    byId('accountLogout').hidden = false;
  } catch (error) {
    setStatus('accountStatus', error.message || 'تعذر تسجيل الدخول باستخدام Google.', true);
  } finally {
    button.disabled = false;
  }
});
byId('accountLogout')?.addEventListener('click', async () => {
  try { await controlSignOut(); setStatus('accountStatus', 'تم إنهاء الجلسة.'); byId('accountLogout').hidden = true; }
  catch (error) { setStatus('accountStatus', error.message, true); }
});
byId('accountMode')?.addEventListener('change', event => {
  byId('accountSubmit').textContent = event.target.value === 'signup' ? 'إنشاء حساب' : 'تسجيل الدخول';
});
refreshAccount();

byId('brainAiAnalyzeBtn')?.addEventListener('click', async event => {
  if (!brainState.segments.length) {
    setStatus('brainStatus', 'نفّذ التفريغ المحلي أولاً، ثم أعد المحاولة.', true);
    return;
  }
  const button = event.currentTarget;
  button.disabled = true;
  button.textContent = 'جارٍ تحليل المحتوى...';
  setStatus('brainStatus', 'يرسل CLIP AI نص التفريغ والتوقيتات فقط إلى مزوّد AI المختار؛ لا يتم رفع الفيديو أو الصوت.');
  try {
    const segments = brainState.segments.map(s => ({ start: Number(s.start), end: Number(s.end), text: String(s.text || '') }));
    const result = await controlAnalyzeWithAI(segments, brainState.scenes);
    const fusion = fuseBrainAnalyses({
      localMoments: brainState.localReview?.moments || [],
      providerMoments: result.analysis.moments.map(moment => ({
        ...moment,
        reason: moment.reason + ' · ' + result.provider
      })),
      maxClips: 12
    });
    brainState.review = {
      ...fusion,
      sourceSegments: segments.length,
      sceneSignals: brainState.scenes.length,
      methodology: fusion.methodology,
      warning: fusion.warning
    };
    brainState.packageDraft = null;
    byId('downloadBrainPackage').disabled = true;
    byId('brainPackage').replaceChildren();
    renderMoments();
    setStatus('brainStatus', 'اكتمل الدمج: ' + brainState.review.corroboratedMoments + ' لحظات دعمها محركنا المحلي، و' + brainState.review.localOnlyMoments + ' اقتراحات محلية إضافية، عبر ' + result.provider + ' (' + result.model + '). راجع النتائج قبل اعتمادها.');
  } catch (error) {
    setStatus('brainStatus', error.message || 'تعذر تحليل AI.', true);
  } finally {
    button.disabled = false;
    button.textContent = 'تحليل ذكي عبر مزوّد AI';
  }
});
