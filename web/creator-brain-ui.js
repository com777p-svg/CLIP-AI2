import { buildBrainReview, buildCreatorPackageDraft } from './brain-workflow.js';
import { fuseBrainAnalyses } from './ai-pipeline.js';
import { extractVisualEvidenceFrames } from './visual-evidence.js';
import { createEditorialExample, applyEditorialLearning, summarizeEditorialExperience } from './editorial-learning.js';
import { controlHealth, controlSignIn, controlSignInWithGoogle, controlSignUp, controlGetMe, controlSignOut, controlAnalyzeWithAI, controlSubmitCollectiveEditorialFeedback, controlGetCollectiveEditorialGuidance, controlWithdrawCollectiveEditorialParticipation, controlSubmitTrainingVideo, controlPublishVideoViaUploadPost, controlGetUploadPostPublishStatus } from './control-client.js';

const byId = id => document.getElementById(id);
const brainState = { review: null, localReview: null, packageDraft: null, segments: [], scenes: [], pendingExport: null, pendingTrainingMoments: [], editorialGuidance: null, pendingPublishBlob: null };
const FEEDBACK_KEY = 'clipai-editorial-feedback-v1';
const EDITORIAL_KEY = 'clipai-editorial-examples-v1';
function readEditorialExamples() { try { const value = JSON.parse(localStorage.getItem(EDITORIAL_KEY) || '[]'); return Array.isArray(value) ? value.slice(-60) : []; } catch { return []; } }
function applyAllLearning(moments) { return applyEditorialLearning(learnFromFeedback(moments), readEditorialExamples()); }
function selectedTrainingMoments(exportDetail = null) {
  const checked = [...document.querySelectorAll('[data-moment-index]:checked')].map(input => brainState.review?.moments[Number(input.dataset.momentIndex)]).filter(Boolean);
  const exported = Array.isArray(exportDetail?.clips) ? exportDetail.clips : [];
  if (!exported.length) return checked;
  const selected = checked.filter(moment => exported.some(clip => {
    const overlap = Math.max(0, Math.min(Number(moment.end), Number(clip.end)) - Math.max(Number(moment.start), Number(clip.start)));
    const shorter = Math.min(Number(moment.end) - Number(moment.start), Number(clip.end) - Number(clip.start));
    return shorter > 0 && overlap / shorter >= 0.35;
  }));
  if (selected.length) return selected;
  return exported.map((clip, index) => {
    const words = brainState.segments.filter(segment => Number(segment.start) < Number(clip.end) && Number(segment.end) > Number(clip.start)).map(segment => segment.text).join(' ').slice(0, 500);
    return { id: 'exported-edit-' + index, start: Number(clip.start), end: Number(clip.end), excerpt: words, score: 50, reason: 'اختيار فعلي من خط المونتاج قبل التصدير.' };
  }).filter(moment => moment.end > moment.start);
}
function refreshEditorialStatus() { const examples = readEditorialExamples(); const summary = summarizeEditorialExperience(examples); const node = byId('editorialLearningStatus'); if (node) node.textContent = summary ? 'ذاكرة المونتاج: ' + examples.length + ' أمثلة محفوظة · ' + summary.examples + ' ناجحة · النمط الأكثر نجاحًا: ' + summary.preferredAspectRatio + ' / ' + summary.preferredFraming + ' · ' + summary.preferredFps + 'fps. ستؤثر في ترتيب الترشيحات التالية.' : 'لم تُسجل أمثلة مونتاج نهائية بعد. صدّر مقطعًا ثم قيّم النتيجة كي يبدأ CLIP AI بالتعلم من طريقة تحريرك.';
  const applyButton = byId('applyLearnedStyle'); if (applyButton) applyButton.disabled = !summary;
  if (summary) window.clipAiLearnedStyle = summary; }
async function saveEditorialExample() { const rating = byId('editorialRating')?.value; if (!brainState.pendingExport || !brainState.pendingTrainingMoments.length) { setStatus('editorialLearningStatus', 'صدّر فيديو بعد اختيار اللحظات التي تريد اعتمادها في قسم CLIP AI Brain.', true); return; } if (!rating) { setStatus('editorialLearningStatus', 'قيّم نتيجة المونتاج أولاً.', true); return; } try { const example = createEditorialExample({ moments: brainState.pendingTrainingMoments, edit: brainState.pendingExport, rating, note: byId('editorialNote')?.value || '' }); const examples = readEditorialExamples(); examples.push(example); localStorage.setItem(EDITORIAL_KEY, JSON.stringify(examples.slice(-60))); brainState.pendingExport = null; brainState.pendingTrainingMoments = []; byId('editorialRating').value = ''; byId('editorialNote').value = ''; setStatus('editorialLearningStatus', 'تم حفظ التجربة محليًا. سيستخدم CLIP AI تقييمك وإعدادات التحرير لتحسين الترشيحات القادمة.'); refreshEditorialStatus();
    if (byId('collectiveLearningConsent')?.checked === true) {
      const approved = window.confirm('ستشارك تقييمك وإعدادات المونتاج فقط ضمن إحصاءات مجمّعة. لن نرسل الفيديو أو نص التفريغ أو ملاحظتك الخاصة. هل توافق على إرسال هذه الخبرة؟');
      if (approved) {
        try { const shared = await controlSubmitCollectiveEditorialFeedback([{ rating: example.rating, edit: example.edit }]); setStatus('editorialLearningStatus', 'حُفظت تجربتك محليًا وأُضيفت خبرتك إلى التعلم الجماعي بنجاح (' + shared.accepted + ' مثال).'); }
        catch (shareError) { setStatus('editorialLearningStatus', 'حُفظت تجربتك محليًا، لكن تعذرت المشاركة الجماعية: ' + shareError.message, true); }
      }
    } } catch (error) { setStatus('editorialLearningStatus', error.message, true); } }
function readFeedback() { try { const value = JSON.parse(localStorage.getItem(FEEDBACK_KEY) || '[]'); return Array.isArray(value) ? value.slice(-100) : []; } catch { return []; } }
function learnFromFeedback(moments) {
  const feedback = readFeedback();
  const tokens = value => new Set(String(value || '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').split(/\s+/).filter(word => word.length > 2));
  return moments.map(moment => {
    const currentTokens = tokens(moment.excerpt || moment.summary || moment.hook);
    const candidates = feedback.map(item => {
      const pastTokens = tokens(item.excerpt);
      const common = [...currentTokens].filter(word => pastTokens.has(word)).length;
      const similarity = common / Math.max(1, Math.min(currentTokens.size, pastTokens.size));
      const sameRange = Math.abs(Number(item.start) - Number(moment.start)) <= 12 && Math.abs(Number(item.end) - Number(moment.end)) <= 18;
      return { ...item, similarity, matched: sameRange || (similarity >= 0.45 && common >= 2) };
    }).filter(item => item.matched).sort((a, b) => Number(a.at || 0) - Number(b.at || 0));
    const match = candidates.at(-1);
    if (!match) return moment;
    const adjustment = match.decision === 'approved' ? 8 : -18;
    return { ...moment, score: Math.max(0, Math.min(100, Number(moment.score || 0) + adjustment)), feedbackSignal: match.decision, feedbackAdjustment: adjustment };
  });
}
const formatTime = value => {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  return String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
};
function setStatus(id, message, bad = false) {
  const node = byId(id); if (!node) return;
  node.textContent = message; node.dataset.state = bad ? 'error' : 'ok';
}
function renderEditorialGuidance(guidance) { const host = byId('editorialGuidance'); if (!host) return; host.replaceChildren(); if (!guidance || !Object.values(guidance).some(Boolean)) { host.textContent = 'ستظهر هنا توصيات الهوك والإيقاع وترتيب اللقطات والتأطير والترجمة والصوت بعد التحليل السحابي.'; return; } const labels = { hookStrategy: 'بداية المقطع والهوك', pacing: 'الإيقاع والسرعة', sequence: 'ترتيب اللقطات', framing: 'الأبعاد والتأطير', subtitles: 'الترجمة المكتوبة', audio: 'الصوت', effects: 'الألوان والمؤثرات' }; for (const [key, label] of Object.entries(labels)) { if (!guidance[key]) continue; const row = document.createElement('p'); const title = document.createElement('b'); title.textContent = label + ': '; const value = document.createElement('span'); value.textContent = guidance[key]; row.append(title, value); host.append(row); } }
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
    const feedback = document.createElement('div'); feedback.className = 'brain-actions';
    for (const [decision, label] of [['approved', 'هذه لحظة جيدة'], ['rejected', 'ليست مناسبة']]) { const action = document.createElement('button'); action.type = 'button'; action.className = 'secondary-btn'; action.textContent = label; action.addEventListener('click', () => { const records = readFeedback(); records.push({ start: Number(moment.start), end: Number(moment.end), decision, excerpt: String(moment.excerpt || moment.summary || '').slice(0, 180), at: Date.now() }); localStorage.setItem(FEEDBACK_KEY, JSON.stringify(records.slice(-100))); action.textContent = decision === 'approved' ? 'تم حفظ تفضيلك ✓' : 'تم حفظ الملاحظة ✓'; setStatus('brainStatus', 'حُفظ تقييم هذه اللحظة كإشارة محلية لترتيب الترشيحات المشابهة. لتعليم CLIP AI أسلوب المونتاج الكامل، صدّر النتيجة ثم قيّمها في قسم ذاكرة خبرة المونتاج.'); }); feedback.append(action); }
    card.append(head, excerpt, note, feedback); host.append(card);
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
window.addEventListener('clipai:export-complete', event => {
  brainState.pendingPublishBlob = event.detail?.blob instanceof Blob ? event.detail.blob : null;
  const publishButton = byId('publishWithUploadPost'); if (publishButton) publishButton.disabled = !brainState.pendingPublishBlob;
  setStatus('uploadPostStatus', brainState.pendingPublishBlob ? 'اكتمل تصدير MP4. راجع الوصف والمنصات ثم اضغط النشر.' : 'لم نستلم ملف MP4 من عملية التصدير؛ أعد التصدير قبل النشر.');
  brainState.pendingExport = event.detail || null;
  brainState.pendingTrainingMoments = selectedTrainingMoments(brainState.pendingExport);
  const panel = byId('editorialLearningPanel'); if (panel) panel.hidden = false;
  setStatus('editorialLearningStatus', 'تم تصدير المونتاج. قيّم النتيجة النهائية الآن؛ سنحفظ اللحظات المختارة وإعدادات القص والألوان والصوت والأبعاد مع تقييمك.');
});
byId('saveEditorialLearning')?.addEventListener('click', saveEditorialExample);

byId('checkUploadPostStatus')?.addEventListener('click', async event => {
  const requestId = brainState.lastUploadPostRequestId;
  if (!requestId) { setStatus('uploadPostStatus', 'لا يوجد طلب نشر للتحقق منه.', true); return; }
  const button = event.currentTarget; button.disabled = true;
  try {
    const status = await controlGetUploadPostPublishStatus(requestId);
    setStatus('uploadPostStatus', 'آخر حالة من Upload-Post: ' + JSON.stringify(status).slice(0, 1600));
  } catch (error) {
    setStatus('uploadPostStatus', error.message || 'تعذر التحقق من حالة النشر.', true);
  } finally { button.disabled = false; }
});

byId('publishWithUploadPost')?.addEventListener('click', async event => {
  const blob = brainState.pendingPublishBlob;
  if (!(blob instanceof Blob)) { setStatus('uploadPostStatus', 'صدّر MP4 أولاً.', true); return; }
  const title = byId('uploadPostTitle')?.value.trim() || '';
  const platforms = [...document.querySelectorAll('input[name="uploadPostPlatform"]:checked')].map(input => input.value);
  if (!title) { setStatus('uploadPostStatus', 'اكتب وصف المنشور أولاً.', true); return; }
  if (!platforms.length) { setStatus('uploadPostStatus', 'اختر منصة واحدة على الأقل.', true); return; }
  if (!window.confirm('سيُرسل الفيديو الآن إلى Upload-Post للنشر على: ' + platforms.join('، ') + '. تأكد من امتلاكك حقوق الفيديو والوصف. هل تريد المتابعة؟')) return;
  const button = event.currentTarget; button.disabled = true; button.textContent = 'جارٍ الإرسال إلى Upload-Post...';
  try {
    const result = await controlPublishVideoViaUploadPost(blob, title, platforms);
    brainState.lastUploadPostRequestId = result.requestId || null;
    const statusButton = byId('checkUploadPostStatus'); if (statusButton) statusButton.disabled = !brainState.lastUploadPostRequestId;
    setStatus('uploadPostStatus', result.message + (result.requestId ? ' رقم الطلب: ' + result.requestId : ''));
  } catch (error) {
    setStatus('uploadPostStatus', error.message || 'تعذر النشر عبر Upload-Post.', true);
  } finally {
    button.disabled = false; button.textContent = 'انشر آخر فيديو مصدّر عبر Upload-Post';
  }
});


const TRAINING_UPLOAD_RECEIPT_KEY = 'clipai-training-upload-receipts-v1';
function readTrainingUploadReceipts() { try { const value = JSON.parse(localStorage.getItem(TRAINING_UPLOAD_RECEIPT_KEY) || '[]'); return Array.isArray(value) ? value.filter(id => typeof id === 'string').slice(-20) : []; } catch { return []; } }
function refreshTrainingWithdrawButton() { const button = byId('withdrawTrainingVideo'); if (button) button.hidden = readTrainingUploadReceipts().length === 0; }
refreshTrainingWithdrawButton();

byId('submitTrainingVideo')?.addEventListener('click', () => {
  if (byId('trainingVideoConsent')?.checked !== true) {
    setStatus('trainingUploadStatus', 'فعّل موافقة التدريب الاختيارية أولاً.', true);
    return;
  }
  const approved = window.confirm('سيُرفع الفيديو الأصلي الذي اخترته إلى مساحة تخزين خاصة في CLIP AI. سيُستخدم لمراجعة إمكانية إدخاله في بيانات تدريب نموذجنا، وليس لتدريب الأوزان تلقائيًا. يمكنك طلب حذفه قبل إدخاله في مجموعة تدريب معتمدة. هل تؤكد الرفع وامتلاكك الأذونات اللازمة؟');
  if (!approved) return;
  setStatus('trainingUploadStatus', 'جارٍ تجهيز رفع آمن للفيديو...');
  window.dispatchEvent(new CustomEvent('clipai:request-training-upload'));
});

window.addEventListener('clipai:training-source-ready', async event => {
  if (event.detail?.error) {
    setStatus('trainingUploadStatus', event.detail.error, true);
    return;
  }
  const file = event.detail?.file;
  if (!(file instanceof File)) {
    setStatus('trainingUploadStatus', 'لم يتم العثور على ملف فيديو صالح في الخط الزمني.', true);
    return;
  }
  const button = byId('submitTrainingVideo');
  if (button) button.disabled = true;
  try {
    const result = await controlSubmitTrainingVideo(file);
    const receipts = readTrainingUploadReceipts(); receipts.push(result.uploadId); localStorage.setItem(TRAINING_UPLOAD_RECEIPT_KEY, JSON.stringify(receipts.slice(-20))); refreshTrainingWithdrawButton();
    setStatus('trainingUploadStatus', result.message || 'وصل الفيديو إلى مساحة التدريب الخاصة وينتظر المراجعة البشرية. لم يبدأ تدريب النموذج بعد.');
  } catch (error) {
    setStatus('trainingUploadStatus', error.message || 'تعذر رفع فيديو التدريب.', true);
  } finally {
    if (button) button.disabled = false;
  }
});

byId('withdrawTrainingVideo')?.addEventListener('click', async event => {
  const receipts = readTrainingUploadReceipts();
  if (!receipts.length) { refreshTrainingWithdrawButton(); return; }
  if (!window.confirm('سيتم حذف آخر فيديو تدريب رفعته من مساحة CLIP AI الخاصة. هل تريد المتابعة؟')) return;
  const button = event.currentTarget; button.disabled = true;
  try {
    await controlWithdrawTrainingVideo(receipts[receipts.length - 1]);
    receipts.pop(); localStorage.setItem(TRAINING_UPLOAD_RECEIPT_KEY, JSON.stringify(receipts));
    refreshTrainingWithdrawButton();
    setStatus('trainingUploadStatus', 'تم حذف الفيديو الذي اخترته من مساحة التدريب الخاصة.');
  } catch (error) { setStatus('trainingUploadStatus', error.message, true); }
  finally { button.disabled = false; }
});

byId('withdrawCollectiveLearning')?.addEventListener('click', async event => {
  if (!window.confirm('سيتم إيقاف المشاركة الجماعية وحذف المساهمات التي أرسلتها سابقًا من إحصاءات التعلم. هل تريد المتابعة؟')) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const result = await controlWithdrawCollectiveEditorialParticipation();
    if (byId('collectiveLearningConsent')) byId('collectiveLearningConsent').checked = false;
    setStatus('editorialLearningStatus', 'تم إيقاف المشاركة وحذف ' + result.withdrawn + ' مساهمة سابقة من التعلم الجماعي. تبقى ذاكرتك المحلية على هذا الجهاز.');
  } catch (error) {
    setStatus('editorialLearningStatus', error.message, true);
  } finally {
    button.disabled = false;
  }
});
byId('applyLearnedStyle')?.addEventListener('click', () => { const summary = summarizeEditorialExperience(readEditorialExamples()); if (!summary) return; window.dispatchEvent(new CustomEvent('clipai:apply-learned-style', { detail: summary })); setStatus('editorialLearningStatus', 'أرسلنا إعدادات أسلوبك الناجح إلى المحرر لتطبيقها على المشروع الحالي.'); });
refreshEditorialStatus();

window.addEventListener('clipai:scene-scan-ready', event => {
  brainState.scenes = Array.isArray(event.detail?.scenes) ? event.detail.scenes : [];
  if (brainState.segments.length) {
    try { brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 }); brainState.localReview.moments = applyAllLearning(brainState.localReview.moments); brainState.review = brainState.localReview; renderMoments(); setStatus('brainStatus', 'أُعيد ترتيب اللحظات بعد إضافة ' + brainState.scenes.length + ' إشارة تغيّر بصري إلى محرك CLIP AI المحلي.'); }
    catch (error) { setStatus('brainStatus', error.message, true); }
  }
});

window.addEventListener('clipai:transcript-ready', event => {
  try {
    brainState.segments = event.detail?.segments || [];
    brainState.scenes = event.detail?.scenes || brainState.scenes;
    brainState.editorialGuidance = null;
    renderEditorialGuidance(null);
    brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 });
    brainState.localReview.moments = learnFromFeedback(brainState.localReview.moments);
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
async function requireAccountForVideoCreation() {
  try {
    const me = await controlGetMe();
    if (me?.user) return true;
  } catch {}
  setStatus('brainStatus', 'إنشاء المقاطع والتصدير يتطلبان تسجيل الدخول أولاً. افتح قسم الحساب لتسجيل الدخول أو إنشاء حساب.', true);
  const settingsTab = document.querySelector('[data-tab="settings"]');
  if (settingsTab) settingsTab.click();
  setTimeout(() => byId('accountPanel')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 120);
  return false;
}
byId('createAiClipsBtn')?.addEventListener('click', async () => {
  if (!(await requireAccountForVideoCreation())) return;
  const moments = [...document.querySelectorAll('[data-moment-index]:checked')]
    .map(input => brainState.review?.moments[Number(input.dataset.momentIndex)])
    .filter(moment => moment && Number.isFinite(Number(moment.start)) && Number.isFinite(Number(moment.end)) && Number(moment.end) > Number(moment.start))
    .map(moment => ({ start: Number(moment.start), end: Number(moment.end), score: Number(moment.score) || 0 }));
  if (!moments.length) { setStatus('brainStatus', 'اختر لحظة AI واحدة على الأقل قبل إنشاء المقاطع.', true); return; }
  window.dispatchEvent(new CustomEvent('clipai:create-clips-from-ai', { detail: { moments } }));
});
window.addEventListener('clipai:ai-clips-created', event => {
  const count = Number(event.detail?.created) || 0;
  if (count) setStatus('brainStatus', 'أُضيفت ' + count + ' مقاطع AI إلى الخط الزمني. راجعها ثم صدّر المقطع الذي تريد اختباره.');
  else setStatus('brainStatus', event.detail?.error || 'لم نتمكن من إنشاء مقاطع من الاختيارات الحالية.', true);
});

byId('brainAnalyzeBtn')?.addEventListener('click', () => {
  if (!brainState.segments.length) {
    setStatus('brainStatus', 'استورد فيديو ثم نفّذ التفريغ المحلي من المحرر أولاً.', true);
    document.querySelector('[data-tab="editor"]')?.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  try { brainState.localReview = buildBrainReview({ segments: brainState.segments, scenes: brainState.scenes, maxClips: 8 }); brainState.localReview.moments = learnFromFeedback(brainState.localReview.moments); brainState.review = brainState.localReview; renderMoments(); setStatus('brainStatus', 'تم تحديث محركنا المحلي من ' + brainState.review.sourceSegments + ' مقاطع تفريغ و' + brainState.review.sceneSignals + ' إشارات مشهد. ' + brainState.review.methodology); }
  catch (error) { setStatus('brainStatus', error.message, true); }
});

async function refreshAccount() {
  try {
    const health = await controlHealth();
    setStatus('accountServerStatus', health.configured ? 'Firebase Auth وFirestore جاهزان بعد إعداد المشروع.' : 'Firebase غير مربوط بعد. أضف إعدادات VITE_FIREBASE_* ثم أعد البناء.');
  } catch (error) { setStatus('accountServerStatus', error.message, true); }
}
// Require an authenticated account before any MP4 export starts.
let exportGateReplay = false;
document.addEventListener('click', async event => {
  const button = event.target.closest?.('#exportBtn');
  if (!button || exportGateReplay) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (!(await requireAccountForVideoCreation())) return;
  exportGateReplay = true;
  button.click();
  exportGateReplay = false;
}, true);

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
  const wantsVision = byId('brainVisualConsent')?.checked === true;
  if (wantsVision && !window.confirm('ستُرسل حتى 6 صور ثابتة صغيرة مستخرجة من الفيديو مع نص التفريغ إلى مزوّد AI خارجي لفهم المشاهد. لن نرسل ملف الفيديو أو الصوت كاملًا. هل توافق؟')) { button.disabled = false; button.textContent = 'تحليل ذكي عبر مزوّد AI'; return; }
  setStatus('brainStatus', wantsVision ? 'يستخرج CLIP AI إطارات صغيرة من المشاهد المحددة ثم يرسلها مع التفريغ بعد موافقتك.' : 'يرسل CLIP AI نص التفريغ والتوقيتات فقط؛ لم توافق على إرسال صور من الفيديو.');
  try {
    const segments = brainState.segments.map(s => ({ start: Number(s.start), end: Number(s.end), text: String(s.text || '') }));
    let visualFrames = [];
    if (wantsVision) { const video = document.getElementById('videoPreview'); const localCandidates = brainState.localReview?.moments || []; const times = [...localCandidates.map(item => (Number(item.start) + Number(item.end)) / 2), ...brainState.scenes.map(item => Number(item.time))]; visualFrames = await extractVisualEvidenceFrames(video, times, { maxFrames: 6, maxDimension: 384, quality: 0.48 }); if (!visualFrames.length) throw new Error('لم نتمكن من استخراج صور صالحة. تأكد من اختيار الفيديو نفسه في المعاينة.'); }
    const editorialExamples = byId('brainLearningConsent')?.checked ? readEditorialExamples().slice(-8) : [];
    const collectiveGuidance = await controlGetCollectiveEditorialGuidance().catch(() => []);
    const result = await controlAnalyzeWithAI(segments, brainState.scenes, visualFrames, brainState.localReview?.moments || [], editorialExamples, collectiveGuidance);
    const fusion = fuseBrainAnalyses({
      localMoments: brainState.localReview?.moments || [],
      providerMoments: result.analysis.moments.map(moment => ({
        ...moment,
        reason: moment.reason + ' · ' + result.provider + (moment.visualEvidence ? ' · دليل بصري: ' + moment.visualEvidence : '')
      })),
      maxClips: 12,
      visualFrames
    });
    brainState.editorialGuidance = result.analysis.editorialGuidance || null;
    renderEditorialGuidance(brainState.editorialGuidance);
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
    setStatus('brainStatus', 'اكتمل التحليل' + (visualFrames.length ? ' مع ' + visualFrames.length + ' إطار بصري' : ' دون إرسال صور') + ': ' + brainState.review.corroboratedMoments + ' لحظات دعمها محركنا المحلي، و' + brainState.review.localOnlyMoments + ' اقتراحات محلية إضافية، عبر ' + result.provider + ' (' + result.model + '). راجع النتائج قبل اعتمادها.');
  } catch (error) {
    setStatus('brainStatus', error.message || 'تعذر تحليل AI.', true);
  } finally {
    button.disabled = false;
    button.textContent = 'تحليل ذكي عبر مزوّد AI';
  }
});


// First-run creator assistant: collect optional AI sharing choices before the workspace.
const FIRST_RUN_KEY = 'clipai-first-run-assistant-v1';
function syncConsentControls(visual, learning) {
  if (byId('brainVisualConsent')) byId('brainVisualConsent').checked = visual;
  if (byId('brainLearningConsent')) byId('brainLearningConsent').checked = learning;
  if (byId('settingsVisualConsent')) byId('settingsVisualConsent').checked = visual;
  if (byId('settingsLearningConsent')) byId('settingsLearningConsent').checked = learning;
}
try {
  const saved = JSON.parse(localStorage.getItem(FIRST_RUN_KEY) || 'null');
  const assistant = byId('firstRunAssistant');
  if (assistant) assistant.hidden = saved?.completed === true;
  if (saved?.completed) syncConsentControls(saved.visual === true, saved.learning === true);
} catch {
  if (byId('firstRunAssistant')) byId('firstRunAssistant').hidden = false;
}
byId('firstRunContinue')?.addEventListener('click', () => {
  const visual = byId('firstRunVisualConsent')?.checked === true;
  const learning = byId('firstRunLearningConsent')?.checked === true;
  const record = { completed: true, visual, learning, completedAt: new Date().toISOString() };
  try { localStorage.setItem(FIRST_RUN_KEY, JSON.stringify(record)); }
  catch { setStatus('brainStatus', 'تعذر حفظ تفضيلاتك على هذا الجهاز. تحقق من مساحة تخزين المتصفح.', true); return; }
  syncConsentControls(visual, learning);
  byId('firstRunAssistant').hidden = true;
  byId('settingsPanel')?.removeAttribute('hidden');
  document.querySelectorAll('[data-tab]').forEach(item => item.classList.toggle('active', item.dataset.tab === 'settings'));
  byId('settingsPanel')?.scrollIntoView({ behavior: 'smooth' });
});
byId('settingsVisualConsent')?.addEventListener('change', event => {
  const visual = event.target.checked;
  if (byId('brainVisualConsent')) byId('brainVisualConsent').checked = visual;
  try {
    const current = JSON.parse(localStorage.getItem(FIRST_RUN_KEY) || '{}');
    localStorage.setItem(FIRST_RUN_KEY, JSON.stringify({ ...current, completed: true, visual }));
  } catch {}
});
byId('settingsLearningConsent')?.addEventListener('change', event => {
  const learning = event.target.checked;
  if (byId('brainLearningConsent')) byId('brainLearningConsent').checked = learning;
  try {
    const current = JSON.parse(localStorage.getItem(FIRST_RUN_KEY) || '{}');
    localStorage.setItem(FIRST_RUN_KEY, JSON.stringify({ ...current, completed: true, learning }));
  } catch {}
});
