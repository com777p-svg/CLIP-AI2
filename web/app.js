import './styles.css';
import { detectLocalComputeCapabilities, classifyLocalCompute } from './local-compute.js';
import { scanLocalVideoScenes } from './local-scene-scan.js';
import { transcribeLocalVideo } from './local-transcription.js';
import { partitionMediaFiles } from './media-import.js';
import { fetchDirectMediaFile } from './direct-media-import.js';
import { suggestTranscriptMoments } from './transcript-moment-scan.js';
import { buildDraftClipRanges } from './draft-clip-selection.js';
import { getFreeExportPlan, FREE_EXPORT_MAX_SECONDS, getCoinBalance } from './export-entitlements.js';
import { buildWatermarkOverlayFilter } from './watermark-render.js';
import { buildFrameFilter } from './frame-filter.js';
import { buildSrt } from './subtitle-export.js';
import { getPlatformExportPreset } from './platform-presets.js';
import { getVideoUrlImportGuidance } from './video-url-policy.js';
import { resolvePlatformPlayer, createPlatformPlayerFrame } from './platform-player.js';


const $ = (id) => document.getElementById(id);
const state = { clips: [], selected: null, ffmpeg: null, exporting: false, projectName: 'مشروعي الجديد', pendingProject: null, musicFile: null, musicUrl: null, ffmpegLogs: [], transcriptSuggestions: [], transcriptSegments: [], transcriptSourceClipId: null, sceneScanResult: [], sceneScanSourceClipId: null, platformPlayer: null, platformFrame: null };
const input = $('fileInput'), video = $('videoPreview'), empty = $('emptyState');
const SERVICE_CONSENT_KEY = 'clipai-service-consent-v1';
const SERVICE_CONSENT_VERSION = '2026-12-24-training-required-v2';
let pendingImportPicker = false;
function hasServiceConsent() {
 try {
  const saved = JSON.parse(localStorage.getItem(SERVICE_CONSENT_KEY) || 'null');
  return saved?.accepted === true && saved?.version === SERVICE_CONSENT_VERSION;
 } catch { return false; }
}
function showServiceConsent() {
 const gate = $('serviceConsentGate');
 if (!gate) { toast('تعذر عرض شروط الخصوصية؛ لا يمكن فتح الموقع قبل الموافقة.'); return; }
 gate.hidden = false;
 document.documentElement.classList.add('service-consent-open');
}
function ensureServiceConsent() {
 if (hasServiceConsent()) return true;
 showServiceConsent();
 return false;
}
const serviceConsentCheckbox = $('serviceTermsAccept');
const serviceConsentConfirm = $('serviceTermsConfirm');
serviceConsentCheckbox?.addEventListener('change', () => {
 if (serviceConsentConfirm) serviceConsentConfirm.disabled = !serviceConsentCheckbox.checked;
});
serviceConsentConfirm?.addEventListener('click', () => {
 if (!serviceConsentCheckbox?.checked) return;
 try {
  localStorage.setItem(SERVICE_CONSENT_KEY, JSON.stringify({
   accepted: true, version: SERVICE_CONSENT_VERSION, acceptedAt: new Date().toISOString()
  }));
 } catch {
  toast('تعذر حفظ الموافقة على هذا الجهاز؛ فعّل تخزين الموقع ثم أعد المحاولة.');
  return;
 }
 $('serviceConsentGate').hidden = true;
 document.documentElement.classList.remove('service-consent-open');
 toast('تم تسجيل موافقتك على شروط CLIP AI.');
 if (pendingImportPicker) { pendingImportPicker = false; input.click(); }
});
$('serviceTermsDecline')?.addEventListener('click', () => {
 pendingImportPicker = false;
 const intro = $('serviceConsentIntro');
 if (intro) intro.textContent = 'لم تتم الموافقة. سيبقى الموقع مقفلاً، ولن تُحمّل مساحة العمل أو أدوات المونتاج. يمكنك مراجعة الشروط ثم اتخاذ قرارك.';
 toast('لم تتم الموافقة؛ يظل CLIP AI مقفلاً.');
});
function requestVideoImport() {
 if (!ensureServiceConsent()) { pendingImportPicker = true; return; }
 input.click();
}

// The privacy agreement is a site-wide access gate, not merely an import prompt.
if (hasServiceConsent()) {
 $('serviceConsentGate').hidden = true;
} else {
 showServiceConsent();
}


window.addEventListener('clipai:toast', event => toast(event.detail?.message || ''));
window.addEventListener('clipai:request-training-upload', () => {
 if (!ensureServiceConsent()) {
  window.dispatchEvent(new CustomEvent('clipai:training-source-ready', { detail: { error: 'وافق على شروط معالجة الفيديو أولاً.' } }));
  return;
 }
 const source = selected();
 if (!source?.file) {
  window.dispatchEvent(new CustomEvent('clipai:training-source-ready', { detail: { error: 'اختر الفيديو الأصلي في الخط الزمني أولاً.' } }));
  return;
 }
 window.dispatchEvent(new CustomEvent('clipai:training-source-ready', { detail: { file: source.file } }));
});
window.addEventListener('clipai:apply-learned-style', event => {
 const style=event.detail||{};
 if(style.preferredAspectRatio&&['9:16','16:9','1:1'].includes(style.preferredAspectRatio))$('aspectSelect').value=style.preferredAspectRatio;
 if(style.preferredFraming&&$('framingSelect'))$('framingSelect').value=style.preferredFraming;
 if(Number.isFinite(Number(style.preferredFps)))$('fpsSelect').value=String(style.preferredFps);
 if(Number.isFinite(Number(style.preferredQuality)))$('qualitySelect').value=String(style.preferredQuality);
 if(Number.isFinite(Number(style.averageBrightness)))$('brightness').value=String(style.averageBrightness);
 if(Number.isFinite(Number(style.averageContrast)))$('contrast').value=String(style.averageContrast);
 if(Number.isFinite(Number(style.averageSaturation)))$('saturation').value=String(style.averageSaturation);
 if(Number.isFinite(Number(style.averageMusicVolume)))$('musicVolume').value=String(style.averageMusicVolume);
 $('ratioLabel').textContent=$('aspectSelect').value;applyEffects();persist();toast('تم تطبيق أسلوب المونتاج المستنتج من أمثلتك الناجحة.');
});
const pointsBalance = $('pointsBalance'); if (pointsBalance) pointsBalance.textContent = '0 كوينز زرقاء';
const creatorCoinBalance = $('creatorCoinBalance'); if (creatorCoinBalance) creatorCoinBalance.textContent = String(getCoinBalance());
const urlInput = $('videoUrlInput'), inspectUrlBtn = $('inspectUrlBtn'), urlImportStatus = $('urlImportStatus');
function clearPlatformPlayer(){
 if(state.platformFrame?.parentNode)state.platformFrame.remove();
 state.platformFrame=null;
 state.platformPlayer=null;
}
function showPlatformPlayer(player){
 clearPlatformPlayer();
 const frame=createPlatformPlayerFrame(player);
 state.platformPlayer=player;
 state.platformFrame=frame;
 video.pause();
 video.hidden=true;
 empty.hidden=true;
 $('previewStage').append(frame);
 $('playBtn').disabled=true;
 $('stopBtn').disabled=true;
 $('timeReadout').textContent='مشاهدة عبر '+player.platform;
 urlImportStatus.textContent='تم فتح مشغّل '+player.platform+' داخل المتصفح. يمكنك مشاهدة الفيديو هنا. لقصّه وتصديره داخل CLIP AI نحتاج ملف الفيديو نفسه أو تكامل استيراد رسمي يسمح بالوصول إلى بياناته؛ المشغّل وحده لا يتيح قراءة الفيديو للمحرر.';
}
async function inspectVideoUrl(){
 if (!ensureServiceConsent()) return;
 const raw=(urlInput.value||'').trim();
 if(!raw){urlImportStatus.textContent='ألصق رابط فيديو أولاً.';return}
 const guidance=getVideoUrlImportGuidance(raw);
 if(!guidance.valid){urlImportStatus.textContent=guidance.message;return}
 if(guidance.directMedia){
  inspectUrlBtn.disabled=true;
  urlImportStatus.textContent='جارٍ جلب ملف الفيديو مباشرة إلى ذاكرة المتصفح...';
  try{
   clearPlatformPlayer();
   const file=await fetchDirectMediaFile(raw);
   addFiles([file]);
   urlImportStatus.textContent='تم استيراد ملف الفيديو إلى الخط الزمني بنجاح. بقي الملف داخل جهازك.';
  }catch(error){
   urlImportStatus.textContent=error.message||'تعذر جلب الملف. تأكد أن مصدر الفيديو يسمح بالوصول من المتصفح (CORS).';
  }finally{inspectUrlBtn.disabled=false}
  return;
 }
 const player=resolvePlatformPlayer(raw);
 if(player){showPlatformPlayer(player);return}
 urlImportStatus.textContent=guidance.message+' المشاهدة المضمنة متاحة حاليًا لروابط YouTube وVimeo فقط.';
}
inspectUrlBtn.addEventListener('click',inspectVideoUrl);
urlInput.addEventListener('keydown',event=>{if(event.key==='Enter')inspectVideoUrl()});



async function scanSelectedScenes(){
 const clip=selected(),button=$('scanScenesBtn'),summary=$('localComputeSummary');
 if(!clip?.file){toast('أضف فيديو من جهازك أولاً');return}
 button.disabled=true;button.textContent='جارٍ فحص المشاهد...';
 summary.textContent='تُفحص عينات مرئية من الفيديو محليًا على جهازك. لا تغادر الصفحة أثناء الفحص.';
 try{
  const result=await scanLocalVideoScenes(clip.file,(done,total)=>{
   summary.textContent='فحص محلي للمشاهد: '+done+' من '+total+' عينة.';
  });
  const moments=result.scenes||[];
  state.sceneScanResult = moments;
  state.sceneScanSourceClipId = clip.id;
  window.dispatchEvent(new CustomEvent('clipai:scene-scan-ready',{detail:{scenes:moments,sourceClipId:clip.id}}));
  summary.textContent='اكتمل الفحص المحلي: '+result.processed+' عينة، ووجد '+moments.length+' انتقالات بصرية محتملة. هذه ليست اختيارات AI للنشر بعد.';
  if(moments.length){
   const times=moments.slice(0,8).map(item=>Math.floor(item.time/60).toString().padStart(2,'0')+':'+Math.floor(item.time%60).toString().padStart(2,'0'));
   toast('انتقالات بصرية محتملة: '+times.join('، '));
  }else toast('لم تظهر انتقالات بصرية واضحة في العينات');
 }catch(error){summary.textContent=error.message||'تعذر فحص الفيديو على هذا الجهاز.';toast('تعذر فحص المشاهد محليًا')}
 finally{button.disabled=!selected()?.file;button.textContent='إعادة فحص المشاهد'}
}

async function transcribeSelectedVideo(){
 const clip=selected(),button=$('transcribeBtn'),status=$('transcriptStatus'),output=$('transcriptOutput');
 if(!clip?.file){toast('أضف فيديو من جهازك أولاً');return}
 button.disabled=true;button.textContent='جارٍ التفريغ...';output.hidden=true;output.textContent='';const suggestionBox=$('transcriptSuggestions');if(suggestionBox)suggestionBox.replaceChildren();
 try{
  const result=await transcribeLocalVideo(clip.file,message=>{status.textContent=message});
  state.transcriptSegments=result.segments;
  const srtButton=$('downloadSrtBtn');if(srtButton)srtButton.hidden=!state.transcriptSegments.length;
  output.textContent=result.segments.map(s=>'['+fmt(s.start)+'–'+fmt(s.end)+'] '+s.text).join('\n');
  output.hidden=false;
  const suggestions=suggestTranscriptMoments(result.segments);
  window.dispatchEvent(new CustomEvent('clipai:transcript-ready',{detail:{segments:result.segments,languageHint:result.languageHint,scenes:state.sceneScanSourceClipId===clip.id?state.sceneScanResult:[]}}));
  state.transcriptSuggestions=suggestions.suggestions||[];state.transcriptSourceClipId=clip.id;
  const draftButton=$('createDraftClipsBtn');if(draftButton)draftButton.disabled=state.transcriptSuggestions.length===0;
  const suggestionBox=$('transcriptSuggestions');
  if(suggestionBox){suggestionBox.replaceChildren();if(!suggestions.suggestions.length){suggestionBox.textContent='لم تظهر اقتراحات واضحة من النص لهذه المرة.';}else{const heading=document.createElement('b');heading.textContent='مقترحات أولية من التفريغ (ليست تحليلًا دلاليًا)';suggestionBox.append(heading);suggestions.suggestions.forEach(item=>{const row=document.createElement('div');row.className='transcript-suggestion';row.textContent=fmt(item.start)+' – '+fmt(item.end)+' · درجة الكلمات/التوقيت '+item.heuristicScore+'/100 · '+item.text;suggestionBox.append(row)});const note=document.createElement('small');note.textContent=suggestions.note;suggestionBox.append(note)}}
  status.textContent='اكتمل التفريغ المحلي. اللغة المقدّرة من شكل النص: '+(result.languageHint==='ar'?'العربية':result.languageHint==='en'?'الإنجليزية':'غير محددة')+'؛ راجع النص قبل استخدامه كترجمة مكتوبة.';
  toast('اكتمل تفريغ الكلام من الفيديو');
 }catch(error){status.textContent=error.message||'تعذر تفريغ الصوت على هذا الجهاز.';toast('تعذر التفريغ المحلي')}
 finally{button.disabled=!selected()?.file;button.textContent='إعادة تفريغ الكلام'}
}

function createDraftClipsFromSuggestions(){
 const source=state.clips.find(item=>item.id===state.transcriptSourceClipId);
 if(!source?.file||!state.transcriptSuggestions.length){toast('فرّغ الكلام أولاً للحصول على اقتراحات');return}
 let ranges;
 try{ranges=buildDraftClipRanges(state.transcriptSuggestions,source.duration,{maxClips:5,minHeuristicScore:45})}catch(error){toast(error.message||'تعذر تجهيز المقاطع');return}
 if(!ranges.length){toast('لم توجد اقتراحات كافية لإنشاء مقاطع أولية');return}
 const created=ranges.map(range=>({id:uid(),file:source.file,url:URL.createObjectURL(source.file),name:source.name+' — اقتراح '+String(range.draftIndex).padStart(2,'0'),start:range.start,end:range.end,duration:source.duration,heuristicScore:range.heuristicScore,excerpt:range.excerpt}));
 state.clips.push(...created);
 state.selected=created[0].id;
 render();selectClip(state.selected);
 toast('أُنشئت '+created.length+' مقاطع أولية. راجعها وعدّل القص قبل التصدير.');
}


function downloadTranscriptSubtitles(){if(!state.transcriptSegments.length){toast('فرّغ الكلام أولاً');return;}try{const srt=buildSrt(state.transcriptSegments);download(new Blob(['\uFEFF',srt],{type:'application/x-subrip;charset=utf-8'}),($('projectName').value||'clip-ai')+'-subtitles.srt');toast('تم تنزيل ملف الترجمة SRT');}catch(error){toast(error.message||'تعذر إنشاء ملف الترجمة');}}

async function checkLocalDevice(){
 const button=$('checkDeviceBtn'),summary=$('localComputeSummary'),results=$('localComputeResults');
 if(!button||!summary||!results)return;
 button.disabled=true;button.textContent='جارٍ الفحص...';summary.textContent='نفحص دعم WebGPU وWebAssembly والمهام الخلفية وقدرات المعالج.';
 try{
  const caps=await detectLocalComputeCapabilities();
  const result=classifyLocalCompute(caps);
  const labels={
   webgpu:'WebGPU: '+(caps.webgpu?'متاح':'غير متاح'),
   wasm:'WebAssembly: '+(caps.webAssembly?'متاح':'غير متاح'),
   workers:'Workers: '+(caps.workers?'متاح':'غير متاح'),
   decode:'فك الفيديو: '+(caps.videoDecoder?'WebCodecs':'عبر المتصفح'),
   cores:'أنوية المعالج: '+caps.hardwareConcurrency,
   memory:'ذاكرة الجهاز: '+(caps.deviceMemory?caps.deviceMemory+' GB تقريبًا':'غير معلومة')
  };
  results.replaceChildren(...Object.values(labels).map(label=>{const chip=document.createElement('span');chip.className='compute-chip';chip.textContent=label;return chip}));
  const messages={
   'local-strong':'الجهاز مناسب لتجربة معالجة محلية أقوى. ما زلنا نحتاج تحميل نموذج AI واختبار الأداء.',
   'local-hybrid':'يمكن تنفيذ المهام الخفيفة محليًا؛ الأفضل توزيع التحليل الثقيل على دفعات واستخدام سحابة مجانية عند توفرها.',
   'cloud-fallback':'هذا الجهاز يناسب المعالجة الخفيفة، وقد نحتاج عاملًا سحابيًا لبعض مهام الذكاء الاصطناعي.'
  };
  summary.textContent=messages[result.tier];
  $('engineStatus').textContent='فحص الجهاز اكتمل. لم يتم تحميل نموذج ذكاء اصطناعي أو تشغيل خدمة مدفوعة.';
 }catch(error){summary.textContent='تعذر فحص بعض قدرات الجهاز. سيظل المحرر المحلي متاحًا.';console.warn(error)}
 finally{button.disabled=false;button.textContent='إعادة فحص الجهاز'}
}

let toastTimer;
function toast(message){$('toast').textContent=message;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),3000)}
function fmt(seconds){if(!Number.isFinite(seconds))return '00:00';const n=Math.max(0,Math.floor(seconds));return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')}
function uid(){return crypto.randomUUID?crypto.randomUUID():String(Date.now())+Math.random()}
function selected(){return state.clips.find(c=>c.id===state.selected)}
function updateButtons(){const has=state.clips.length>0,sel=!!selected(),ready=state.clips.every(clip=>Number.isFinite(clip.duration)&&clip.duration>0&&Number.isFinite(clip.end)&&clip.end>clip.start);$('scanScenesBtn').disabled=!selected()?.file;$('transcribeBtn').disabled=!selected()?.file;$('removeAudioBtn').disabled=!state.musicFile;$('exportBtn').disabled=!has||!ready||state.exporting;$('splitBtn').disabled=!sel;$('deleteBtn').disabled=!sel;$('moveLeftBtn').disabled=!sel||state.clips.findIndex(c=>c.id===state.selected)===0;$('moveRightBtn').disabled=!sel||state.clips.findIndex(c=>c.id===state.selected)===state.clips.length-1;$('playBtn').disabled=!sel;$('stopBtn').disabled=!sel;$('clipCount').textContent=state.clips.length?state.clips.length+' مقطع':'لا توجد مقاطع';$('totalDuration').textContent=fmt(state.clips.reduce((a,c)=>a+c.end-c.start,0))}
function persist(){try{const meta={format:'CLIPAI_PROJECT_V1',name:$('projectName').value,aspect:$('aspectSelect').value,quality:$('qualitySelect').value,framing:$('framingSelect')?.value||'contain',fps:$('fpsSelect').value,musicVolume:Number($('musicVolume').value),brightness:Number($('brightness').value),contrast:Number($('contrast').value),saturation:Number($('saturation').value),clips:state.clips.map(c=>({name:c.name,start:c.start,end:c.end,duration:c.duration}))};localStorage.setItem('clipai-project-meta',JSON.stringify(meta));$('saveState').textContent='حُفظت بيانات المشروع'}catch{$('saveState').textContent='الحفظ المحلي غير متاح'}}
async function buildClipThumbnails(clip){
 if(!clip?.url||!Number.isFinite(clip.duration)||clip.duration<=0)return;
 const probe=document.createElement('video');probe.preload='auto';probe.muted=true;probe.playsInline=true;
 const canvas=document.createElement('canvas');canvas.width=144;canvas.height=81;
 const context=canvas.getContext('2d',{alpha:false});if(!context)return;
 const waitFor=(event)=>new Promise((resolve,reject)=>{const done=()=>{cleanup();resolve()};const fail=()=>{cleanup();reject(new Error('تعذر فك إطار الفيديو'))};const cleanup=()=>{probe.removeEventListener(event,done);probe.removeEventListener('error',fail)};probe.addEventListener(event,done,{once:true});probe.addEventListener('error',fail,{once:true})});
 try{
  probe.src=clip.url;await waitFor('loadedmetadata');
  const duration=Math.min(clip.duration,Number.isFinite(probe.duration)?probe.duration:clip.duration);
  const frames=[];
  for(const fraction of [0.08,0.32,0.56,0.8]){
   const target=Math.max(0,Math.min(duration-0.08,duration*fraction));
   if(Math.abs(probe.currentTime-target)>0.05){const seeked=waitFor('seeked');probe.currentTime=target;await seeked;}
   context.drawImage(probe,0,0,canvas.width,canvas.height);
   frames.push(canvas.toDataURL('image/jpeg',0.62));
  }
  clip.thumbnails=frames;
 }catch(error){clip.thumbnails=[];console.info('Timeline frame preview unavailable:',error?.message||error)}
 finally{probe.removeAttribute('src');probe.load();}
 if(state.clips.some(item=>item.id===clip.id))render();
}
function render(){
 const list=$('videoTrack');list.innerHTML='';
 if(!state.clips.length){list.innerHTML='<div class="track-placeholder">أضف فيديو ليظهر هنا في الخط الزمني</div>';video.hidden=true;empty.hidden=false;updateButtons();return}
 state.clips.forEach((clip,index)=>{
  const row=document.createElement('div');row.className='clip-row'+(clip.id===state.selected?' selected':'');
  const main=document.createElement('div');main.className='clip-main';
  const thumb=document.createElement('div');thumb.className='clip-thumb';thumb.setAttribute('aria-label','معاينة إطارات الفيديو');if(clip.thumbnails?.length){thumb.classList.add('has-frames');clip.thumbnails.forEach(src=>{const image=document.createElement('img');image.src=src;image.alt='';image.loading='lazy';thumb.append(image)});}else{thumb.textContent=clip.duration>0?'جارٍ تجهيز الفريمات…':'بانتظار قراءة الفيديو';}
  const info=document.createElement('div');info.style.minWidth='0';const name=document.createElement('div');name.className='clip-name';name.textContent=clip.name;const sub=document.createElement('div');sub.className='clip-sub';sub.textContent=fmt(clip.start)+' — '+fmt(clip.end)+' · '+fmt(clip.end-clip.start);info.append(name,sub);main.append(thumb,info);main.onclick=()=>selectClip(clip.id);
  const controls=document.createElement('div');controls.className='clip-controls';
  [['معاينة',()=>selectClip(clip.id)],['↑',()=>moveClip(index,-1)],['↓',()=>moveClip(index,1)],['حذف',()=>removeClip(clip.id)]].forEach(([label,fn])=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;controls.append(b)});
  const trim=document.createElement('div');trim.className='trim-fields';
  const makeField=(label,value,handler,max)=>{const l=document.createElement('label');l.textContent=label;const inp=document.createElement('input');inp.type='number';inp.min='0';inp.max=String(max);inp.step='0.1';inp.value=Number(value.toFixed(1));inp.addEventListener('change',()=>handler(Number(inp.value)));trim.append(l,inp)};
  makeField('بداية (ث)',clip.start,v=>{clip.start=Math.max(0,Math.min(v,clip.end-.1));persist();render()},clip.duration);
  makeField('نهاية (ث)',clip.end,v=>{clip.end=Math.max(clip.start+.1,Math.min(v,clip.duration));persist();render()},clip.duration);
  row.append(main,controls,trim);list.append(row);
 });
 updateButtons();persist();
}
function selectClip(id){clearPlatformPlayer();if(state.sceneScanSourceClipId&&state.sceneScanSourceClipId!==id){state.sceneScanResult=[];state.sceneScanSourceClipId=null;window.dispatchEvent(new CustomEvent('clipai:scene-scan-ready',{detail:{scenes:[],sourceClipId:id}}));}state.selected=id;$('scanScenesBtn').disabled=!selected()?.file;const c=selected();if(!c)return;video.pause();video.hidden=false;empty.hidden=true;video.onerror=()=>{const code=video.error?.code;const reason=code===video.error?.MEDIA_ERR_SRC_NOT_SUPPORTED?'صيغة الفيديو أو ترميز الصوت/الصورة غير مدعوم في هذا المتصفح. جرّب MP4 بترميز H.264 وAAC.':'تعذر تحميل الفيديو. تحقق من سلامة الملف.';$('timeReadout').textContent='تعذر تشغيل الملف';$('engineStatus').textContent=reason;toast(reason)};video.onloadedmetadata=()=>{const duration=Number.isFinite(video.duration)?video.duration:0;if(duration>0){c.duration=duration;c.end=Math.min(Math.max(c.end||duration,c.start+.1),duration);$('seekSlider').max=String(duration);video.currentTime=Math.min(c.start,Math.max(0,c.end-.05));$('seekSlider').value=String(video.currentTime);$('timeReadout').textContent=fmt(video.currentTime)+' / '+fmt(duration)}else{$('timeReadout').textContent='مدة غير معروفة'}};video.src=c.url;video.load();$('seekSlider').max=String(c.duration||100);$('seekSlider').value=String(c.start||0);$('timeReadout').textContent=c.duration?fmt(c.start)+' / '+fmt(c.duration):'جارٍ قراءة مدة الفيديو…';render()}
function removeClip(id){const i=state.clips.findIndex(c=>c.id===id);if(i<0)return;URL.revokeObjectURL(state.clips[i].url);state.clips.splice(i,1);state.selected=state.clips[Math.max(0,i-1)]?.id||null;if(state.selected)selectClip(state.selected);else render();toast('تم حذف المقطع')}
function moveClip(index,delta){const next=index+delta;if(next<0||next>=state.clips.length)return;[state.clips[index],state.clips[next]]=[state.clips[next],state.clips[index]];render()}

window.addEventListener('clipai:create-clips-from-ai', event => {
 if (!ensureServiceConsent()) {
  window.dispatchEvent(new CustomEvent('clipai:ai-clips-created', { detail: { created: 0, error: 'وافق على شروط معالجة الفيديو أولاً، ثم أعد إنشاء المقاطع.' } }));
  return;
 }
 const source = selected();
 if (!source?.file) {
  window.dispatchEvent(new CustomEvent('clipai:ai-clips-created', { detail: { created: 0, error: 'اختر الفيديو الأصلي في الخط الزمني أولاً.' } }));
  return;
 }
 const moments = Array.isArray(event.detail?.moments) ? event.detail.moments : [];
 const created = [];
 for (const moment of moments) {
  const start = Math.max(0, Number(moment.start) || 0);
  const end = Math.min(Number(source.duration) || Number(source.file.duration) || Infinity, Number(moment.end) || 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start + 0.25) continue;
  created.push({
   ...source, id: uid(), url: URL.createObjectURL(source.file),
   name: source.name + ' · AI ' + (created.length + 1),
   start, end, score: Number(moment.score) || 0
  });
 }
 if (created.length) {
  state.clips.push(...created);
  state.selected = created[0].id;
  render();
  selectClip(created[0].id);
 }
 window.dispatchEvent(new CustomEvent('clipai:ai-clips-created', { detail: { created: created.length, skipped: moments.length - created.length } }));
});
function addFiles(files){
 if(!ensureServiceConsent())return;
 const {videos:validFiles,rejectedCount:rejected}=partitionMediaFiles(files);
 const added=[];
 for(const file of validFiles){
  const url=URL.createObjectURL(file);
  const clip={id:uid(),file,url,name:file.name,start:0,end:0,duration:0};
  state.clips.push(clip);added.push(clip);
 }
 if(added.length){
  // Select immediately so the preview starts loading while metadata is read.
  state.selected=added[0].id;
  render();
  selectClip(added[0].id);
  for(const clip of added){
   const probe=document.createElement('video');
   probe.preload='metadata';
   probe.onloadedmetadata=()=>{
    if(!Number.isFinite(probe.duration)||probe.duration<=0)return;
    clip.duration=probe.duration;clip.end=probe.duration;
    buildClipThumbnails(clip);
    const saved=state.pendingProject?.clips?.find(item=>item.name===clip.name);
    if(saved){
     clip.start=Math.max(0,Math.min(Number(saved.start)||0,Math.max(0,clip.duration-.1)));
     clip.end=Math.max(clip.start+.1,Math.min(Number(saved.end)||clip.duration,clip.duration));
    }
    if(state.selected===clip.id)selectClip(clip.id);
    else render();
    probe.removeAttribute('src');probe.load();
   };
   probe.onerror=()=>{
    if(!clip.duration)toast('تعذر قراءة بيانات '+clip.name+'؛ تحقق من صيغة الفيديو.');
    probe.removeAttribute('src');probe.load();
   };
   probe.src=clip.url;
   probe.load();
  }
 }
 // Source videos stay on the user's device; no automatic cloud upload is performed.\n const status=$('localImportStatus');
 if(status)status.textContent=added.length
  ?added.length+' فيديو تمت إضافته. تظهر المعاينة الآن داخل المحرر.'+(rejected?' تم تجاهل '+rejected+' ملف غير فيديو.':'')
  :('لم تتم إضافة فيديو؛ تم تجاهل '+rejected+' ملف غير فيديو.');
 if(added.length)toast('تم استيراد '+added.length+' فيديو وفتح المعاينة');
 else toast('اختر ملف فيديو مدعومًا فقط');
}
const stage=$('previewStage');['dragenter','dragover'].forEach(type=>stage.addEventListener(type,e=>{e.preventDefault();stage.classList.add('drag-active')}));['dragleave','drop'].forEach(type=>stage.addEventListener(type,e=>{e.preventDefault();stage.classList.remove('drag-active')}));stage.addEventListener('drop',e=>{const files=[...(e.dataTransfer?.files||[])];const {videos}=partitionMediaFiles(files);if(videos.length)addFiles(files);else toast('أسقط ملفات فيديو مدعومة لإضافتها')});
$('addMediaBtn').onclick=$('addMediaTop').onclick=$('chooseFileBtn').onclick=$('chooseLocalFilesBtn').onclick=requestVideoImport;
const localDropZone=$('localDropZone');
if(localDropZone){['dragenter','dragover'].forEach(type=>localDropZone.addEventListener(type,event=>{event.preventDefault();localDropZone.classList.add('drag-active')}));['dragleave','drop'].forEach(type=>localDropZone.addEventListener(type,event=>{event.preventDefault();localDropZone.classList.remove('drag-active')}));localDropZone.addEventListener('drop',event=>{const files=[...(event.dataTransfer?.files||[])];addFiles(files)});}
input.onchange=()=>{addFiles([...input.files]);input.value=''};
$('addAudioBtn').onclick=()=>$('audioInput').click();$('audioInput').onchange=()=>{const file=$('audioInput').files[0];if(!file)return;if(state.musicUrl)URL.revokeObjectURL(state.musicUrl);state.musicFile=file;state.musicUrl=URL.createObjectURL(file);$('audioPreview').src=state.musicUrl;$('audioPreview').hidden=false;$('audioStatus').textContent=file.name;updateButtons();toast('تمت إضافة المسار الصوتي')};$('musicVolume').oninput=()=>{ $('audioPreview').volume=Number($('musicVolume').value);persist()};$('removeAudioBtn').onclick=()=>{if(state.musicUrl)URL.revokeObjectURL(state.musicUrl);state.musicFile=null;state.musicUrl=null;$('audioPreview').pause();$('audioPreview').removeAttribute('src');$('audioPreview').hidden=true;$('audioStatus').textContent='لم تتم إضافة موسيقى';updateButtons();toast('تمت إزالة المسار الصوتي')};
$('deleteBtn').onclick=()=>{if(state.selected)removeClip(state.selected)};
$('moveLeftBtn').onclick=()=>{const i=state.clips.findIndex(c=>c.id===state.selected);moveClip(i,-1)};
$('moveRightBtn').onclick=()=>{const i=state.clips.findIndex(c=>c.id===state.selected);moveClip(i,1)};
$('splitBtn').onclick=()=>{const c=selected();if(!c)return;const at=video.currentTime;if(at<=c.start+.1||at>=c.end-.1){toast('ضع مؤشر التشغيل داخل المقطع قبل التقسيم');return}const second={...c,id:uid(),start:at};c.end=at;state.clips.splice(state.clips.indexOf(c)+1,0,second);state.selected=second.id;render();selectClip(second.id);toast('تم تقسيم المقطع عند موضع التشغيل')};
$('playBtn').onclick=async()=>{const c=selected();if(!c)return;try{if(video.readyState<2)await new Promise((resolve,reject)=>{const ok=()=>{cleanup();resolve()};const bad=()=>{cleanup();reject(new Error('لم يجهز الفيديو للتشغيل؛ قد يكون ترميزه غير مدعوم.'))};const cleanup=()=>{video.removeEventListener('canplay',ok);video.removeEventListener('error',bad)};video.addEventListener('canplay',ok,{once:true});video.addEventListener('error',bad,{once:true});video.load()});if(video.currentTime<c.start||video.currentTime>=c.end)video.currentTime=c.start;await video.play()}catch(error){toast(error?.message||'تعذر تشغيل الفيديو. تحقق من صيغة MP4 وترميز H.264/AAC.')}};
$('stopBtn').onclick=()=>video.pause();
video.ontimeupdate=()=>{const c=selected();if(!c)return;$('timeReadout').textContent=fmt(video.currentTime)+' / '+fmt(c.duration);$('seekSlider').value=String(video.currentTime);if(video.currentTime>=c.end){video.pause();video.currentTime=c.end}};$('seekSlider').oninput=()=>{const c=selected();if(!c)return;video.currentTime=Math.max(c.start,Math.min(Number($('seekSlider').value),c.end));};
const platformPresetSelect=$('platformPresetSelect');
platformPresetSelect?.addEventListener('change',()=>{
 const preset=getPlatformExportPreset(platformPresetSelect.value);
 if(!preset)return;
 $('aspectSelect').value=preset.aspect;
 $('qualitySelect').value=preset.quality;
 $('fpsSelect').value=preset.fps;
 $('ratioLabel').textContent=preset.aspect;
 persist();
 toast('تم تطبيق قالب '+preset.label);
});
$('aspectSelect').onchange=()=>{if(platformPresetSelect)platformPresetSelect.value='custom';$('ratioLabel').textContent=$('aspectSelect').value;persist()};
function applyEffects(){const b=Number($('brightness').value),c=Number($('contrast').value),sat=Number($('saturation').value);video.style.filter='brightness('+(1+b)+') contrast('+c+') saturate('+sat+')';$('brightnessValue').textContent=b.toFixed(2);$('contrastValue').textContent=c.toFixed(2);$('saturationValue').textContent=sat.toFixed(2);persist()}['brightness','contrast','saturation'].forEach(id=>$(id).addEventListener('input',applyEffects));$('resetEffectsBtn').onclick=()=>{$('brightness').value='0';$('contrast').value='1';$('saturation').value='1';applyEffects();toast('تمت إعادة ضبط الألوان')};
$('projectName').oninput=persist;
$('saveProjectBtn').onclick=()=>{const data={format:'CLIPAI_PROJECT_V1',name:$('projectName').value,aspect:$('aspectSelect').value,quality:$('qualitySelect').value,framing:$('framingSelect')?.value||'contain',fps:$('fpsSelect').value,musicVolume:Number($('musicVolume').value),brightness:Number($('brightness').value),contrast:Number($('contrast').value),saturation:Number($('saturation').value),clips:state.clips.map(c=>({name:c.name,start:c.start,end:c.end,duration:c.duration}))};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});download(blob,(data.name||'project')+'.clipai');toast('تم حفظ ملف إعدادات المشروع؛ أعد استيراد الوسائط عند فتحه')};
$('loadProjectBtn').onclick=()=>$('projectInput').click();
$('projectInput').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const data=JSON.parse(await f.text());if(data.format!=='CLIPAI_PROJECT_V1'||!Array.isArray(data.clips))throw Error();state.pendingProject=data;$('projectName').value=data.name||'مشروع مستورد';if(data.aspect)$('aspectSelect').value=data.aspect;if(data.quality)$('qualitySelect').value=data.quality;if(data.framing&&$('framingSelect'))$('framingSelect').value=data.framing;if(data.fps)$('fpsSelect').value=data.fps;if(data.musicVolume!==undefined)$('musicVolume').value=String(data.musicVolume);if(data.brightness!==undefined)$('brightness').value=String(data.brightness);if(data.contrast!==undefined)$('contrast').value=String(data.contrast);if(data.saturation!==undefined)$('saturation').value=String(data.saturation);applyEffects();toast('تم تحميل إعدادات المشروع. أضف ملفات الفيديو الأصلية لاستعادة ترتيبها ونقاط القص.');persist()}catch{toast('ملف المشروع غير صالح')}e.target.value=''};
function download(blob,name){const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000)}
async function loadEngine(){if(state.ffmpeg)return state.ffmpeg;$('engineStatus').textContent='جارٍ تحميل محرك FFmpeg؛ قد يستغرق ذلك أول مرة.';const [{FFmpeg},{fetchFile,toBlobURL}]=await Promise.all([import('@ffmpeg/ffmpeg'),import('@ffmpeg/util')]);state.fetchFile=fetchFile;const ffmpeg=new FFmpeg();ffmpeg.on('progress',({progress})=>{$('exportProgress').value=Math.round(progress*100);$('progressText').textContent=Math.round(progress*100)+'%'});ffmpeg.on('log',({message})=>{state.ffmpegLogs.push(message);if(message.includes('Error'))console.warn(message)});const base='https://unpkg.com/@ffmpeg/core@0.12.10/dist/umd';await ffmpeg.load({coreURL:await toBlobURL(base+'/ffmpeg-core.js','text/javascript'),wasmURL:await toBlobURL(base+'/ffmpeg-core.wasm','application/wasm')});state.ffmpeg=ffmpeg;$('engineStatus').textContent='محرك FFmpeg جاهز — التصدير يتم داخل المتصفح.';return ffmpeg}
function createWatermarkPng(){return new Promise((resolve,reject)=>{const canvas=document.createElement('canvas');canvas.width=520;canvas.height=112;const ctx=canvas.getContext('2d');if(!ctx){reject(new Error('تعذر إنشاء العلامة المائية'));return;}const roundRect=(x,y,w,h,r)=>{ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();};ctx.clearRect(0,0,520,112);ctx.shadowColor='rgba(0,0,0,.35)';ctx.shadowBlur=14;ctx.fillStyle='rgba(10,10,18,.82)';roundRect(5,5,510,102,24);ctx.fill();ctx.shadowBlur=0;const gradient=ctx.createLinearGradient(20,18,94,94);gradient.addColorStop(0,'#b69cff');gradient.addColorStop(1,'#6744c8');ctx.fillStyle=gradient;roundRect(20,18,76,76,19);ctx.fill();ctx.fillStyle='#fff';ctx.beginPath();ctx.moveTo(51,39);ctx.lineTo(51,73);ctx.lineTo(77,56);ctx.closePath();ctx.fill();ctx.textAlign='left';ctx.textBaseline='middle';ctx.fillStyle='#fff';ctx.font='700 39px Arial,sans-serif';ctx.fillText('CLIP AI',112,51);ctx.fillStyle='rgba(231,224,255,.78)';ctx.font='600 13px Arial,sans-serif';ctx.fillText('AI VIDEO CREATOR',115,80);canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('تعذر تجهيز العلامة المائية')),'image/png');});}
async function exportVideo(){if(!ensureServiceConsent()||state.exporting||!state.clips.length)return;if(!state.clips.every(clip=>Number.isFinite(clip.duration)&&clip.duration>0&&clip.end>clip.start)){toast('انتظر حتى تكتمل قراءة مدة الفيديو وتجهيز الفريمات قبل بدء المونتاج.');return;}const plan=getFreeExportPlan({isSubscriber:false,coinBalance:getCoinBalance(),clips:state.clips,selectedClipId:state.selected,betaMode:import.meta.env.VITE_CLIPAI_BETA_MODE==='true'});if(!plan.allowed){toast(plan.reason);return;}if(plan.adRequired&&!plan.adProviderReady){toast('التصدير المجاني ينتظر ربط مزود إعلانات معتمد. لن نحتسب رسالة تجريبية كإعلان.');$('engineStatus').textContent='لم يُربط مزود الإعلانات بعد؛ تم إيقاف التصدير المجاني حتى لا نتجاوز شرط الإعلان الإلزامي.';return;}state.exporting=true;updateButtons();$('progressWrap').hidden=false;$('exportProgress').value=0;$('progressText').textContent='0%';try{const ff=await loadEngine();for(const temp of ['concat.txt','output.mp4','final.mp4','watermarked.mp4','clipai-watermark.png',...state.clips.flatMap((_,i)=>['input_'+i+'.mp4','part_'+i+'.mp4'])]){try{await ff.deleteFile(temp)}catch{}}const files=[];const exportClips=plan.clips;for(let i=0;i<exportClips.length;i++){const c=exportClips[i],name='input_'+i+'.mp4',out='part_'+i+'.mp4';await ff.writeFile(name,await state.fetchFile(c.file));state.ffmpegLogs=[];try{await ff.exec(['-i',name])}catch{}const hasAudio=state.ffmpegLogs.some(line=>/Stream #0:\d+.*Audio:/i.test(line));const args=['-ss',String(c.start),'-i',name];if(!hasAudio)args.push('-f','lavfi','-i','anullsrc=channel_layout=stereo:sample_rate=44100');args.push('-t',String(Math.min(c.end-c.start,FREE_EXPORT_MAX_SECONDS)),'-vf');const ratio=$('aspectSelect').value;const q=Number($('qualitySelect').value);let w=Math.round(q*16/9),h=q;if(ratio==='9:16'){w=Math.round(q*9/16);h=q}if(ratio==='1:1'){w=q;h=q}w=Math.max(2,Math.round(w/2)*2);h=Math.max(2,Math.round(h/2)*2);const brightness=Number($('brightness').value),contrast=Number($('contrast').value),saturation=Number($('saturation').value);args.push(buildFrameFilter({width:w,height:h,brightness,contrast,saturation,fps:$('fpsSelect').value,fit:$('framingSelect')?.value||'contain'}));args.push('-map','0:v:0','-map',hasAudio?'0:a:0':'1:a:0','-pix_fmt','yuv420p','-c:v','libx264','-preset','ultrafast','-crf','23','-c:a','aac','-ar','44100','-ac','2','-b:a','128k','-movflags','+faststart',out);const code=await ff.exec(args);try{if(code!==0)throw new Error('تعذر تجهيز المقطع رقم '+(i+1));files.push(out)}finally{try{await ff.deleteFile(name)}catch{}}}const concat=files.map(f=>"file '"+f+"'").join('\n');await ff.writeFile('concat.txt',new TextEncoder().encode(concat));const concatCode=await ff.exec(['-f','concat','-safe','0','-i','concat.txt','-map','0:v:0','-map','0:a:0','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-c:a','aac','-ar','44100','-ac','2','-b:a','128k','-movflags','+faststart','output.mp4']);if(concatCode!==0)throw new Error('تعذر دمج المقاطع؛ تحقق من صيغ الفيديو وحاول بملفات أقصر');let finalOutput='output.mp4';if(state.musicFile){const ext=(state.musicFile.name.split('.').pop()||'audio').replace(/[^a-z0-9]/gi,'').slice(0,8)||'audio';const musicName='background_audio.'+ext;await ff.writeFile(musicName,await state.fetchFile(state.musicFile));const total=exportClips.reduce((sum,clip)=>sum+Math.min(clip.end-clip.start,FREE_EXPORT_MAX_SECONDS),0);const volume=Math.max(0,Math.min(1,Number($('musicVolume').value)||0));const mixCode=await ff.exec(['-i','output.mp4','-i',musicName,'-filter_complex','[0:a:0]volume=1,apad,atrim=duration='+total+'[original];[1:a:0]volume='+volume+',apad,atrim=duration='+total+'[bg];[original][bg]amix=inputs=2:duration=longest:dropout_transition=2[aout]','-map','0:v:0','-map','[aout]','-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart','final.mp4']);if(mixCode!==0)throw new Error('تعذر مزج الصوت الأصلي مع الموسيقى الخلفية');finalOutput='final.mp4'}if(plan.watermark){const watermark=await createWatermarkPng();await ff.writeFile('clipai-watermark.png',new Uint8Array(await watermark.arrayBuffer()));const markCode=await ff.exec(['-i',finalOutput,'-loop','1','-i','clipai-watermark.png','-filter_complex',buildWatermarkOverlayFilter('moving'),'-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-c:a','copy','-shortest','-movflags','+faststart','watermarked.mp4']);if(markCode!==0)throw new Error('تعذر إضافة العلامة المائية');finalOutput='watermarked.mp4';}const bytes=await ff.readFile(finalOutput);const exportedBlob=new Blob([bytes.buffer],{type:'video/mp4'});download(exportedBlob,($('projectName').value||'clip-ai')+'.mp4');window.dispatchEvent(new CustomEvent('clipai:export-complete',{detail:{blob:exportedBlob,aspectRatio:$('aspectSelect').value,quality:Number($('qualitySelect').value),framing:$('framingSelect')?.value||'contain',fps:Number($('fpsSelect').value),brightness:Number($('brightness').value),contrast:Number($('contrast').value),saturation:Number($('saturation').value),hasMusic:Boolean(state.musicFile),musicVolume:Number($('musicVolume').value),watermark:Boolean(plan.watermark),clipCount:exportClips.length,totalDuration:exportClips.reduce((sum,clip)=>sum+Math.min(clip.end-clip.start,FREE_EXPORT_MAX_SECONDS),0),clips:exportClips.map(clip=>({start:clip.start,end:clip.end}))}}));$('engineStatus').textContent='اكتمل التصدير بنجاح.';toast('اكتمل إنشاء ملف MP4');for(const f of [...files,'concat.txt','output.mp4','final.mp4','background_audio.'+(state.musicFile?(state.musicFile.name.split('.').pop()||'audio').replace(/[^a-z0-9]/gi,'').slice(0,8)||'audio':'audio'),...state.clips.map((_,i)=>'input_'+i+'.mp4'),'clipai-watermark.png','watermarked.mp4']){try{await ff.deleteFile(f)}catch{}}}catch(err){console.error(err);$('engineStatus').textContent='تعذر التصدير. قد لا يدعم المتصفح/الجهاز تشغيل محرك FFmpeg أو قد تكون الذاكرة غير كافية.';toast('فشل التصدير: '+(err?.message||'خطأ غير معروف'))}finally{state.exporting=false;updateButtons()}}
$('exportBtn').onclick=exportVideo;
$('helpBtn').onclick=()=>{$('dialogTitle').textContent='طريقة استخدام CLIP AI';$('dialogText').textContent='استورد فيديوهات متعددة، اختر مقطعًا، اضبط بدايته ونهايته، ثم رتّب المقاطع أو قسّمها عند مؤشر التشغيل. زر تصدير MP4 يشغّل محرك FFmpeg داخل المتصفح. الملفات لا تُرفع إلى خادم. التصدير قد يستهلك ذاكرة كبيرة على الهواتف.';$('infoDialog').showModal()};
$('closeDialog').onclick=()=>$('infoDialog').close();
document.documentElement.dataset.mobileView='editor';
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
 const tab=b.dataset.tab;
 document.documentElement.dataset.mobileView=tab;
 document.querySelectorAll('[data-tab]').forEach(item=>{
  const active=item.dataset.tab===tab;
  item.classList.toggle('active',active);
  if(item.closest('.mobile-nav'))item.setAttribute('aria-pressed',String(active));
 });if(tab==='editor'){document.getElementById('settingsPanel')?.setAttribute('hidden','');document.querySelector('.workspace-heading')?.scrollIntoView({behavior:'smooth'});return}if(tab==='auto'){document.getElementById('settingsPanel')?.setAttribute('hidden','');document.getElementById('creatorBrainPanel')?.scrollIntoView({behavior:'smooth'});return}if(tab==='settings'){const panel=document.getElementById('settingsPanel');panel?.removeAttribute('hidden');panel?.scrollIntoView({behavior:'smooth'});return}const msg=tab==='lab'?'مختبر AI سيستضيف تجارب النماذج وتقييم الجودة والتكلفة قبل تفعيلها للمستخدمين.':'قسم المشاريع المحفوظة محليًا قيد التوسعة.';$('dialogTitle').textContent=b.textContent.trim();$('dialogText').textContent=msg;$('infoDialog').showModal()});
window.addEventListener('beforeunload',()=>{state.clips.forEach(c=>URL.revokeObjectURL(c.url));if(state.musicUrl)URL.revokeObjectURL(state.musicUrl)});
try{const recovered=JSON.parse(localStorage.getItem('clipai-project-meta')||'null');if(recovered?.format==='CLIPAI_PROJECT_V1'){state.pendingProject=recovered;$('projectName').value=recovered.name||$('projectName').value;if(recovered.aspect)$('aspectSelect').value=recovered.aspect;if(recovered.quality)$('qualitySelect').value=recovered.quality;if(recovered.framing&&$('framingSelect'))$('framingSelect').value=recovered.framing;if(recovered.fps)$('fpsSelect').value=recovered.fps;if(recovered.musicVolume!==undefined)$('musicVolume').value=String(recovered.musicVolume);if(recovered.brightness!==undefined)$('brightness').value=String(recovered.brightness);if(recovered.contrast!==undefined)$('contrast').value=String(recovered.contrast);if(recovered.saturation!==undefined)$('saturation').value=String(recovered.saturation);applyEffects();$('ratioLabel').textContent=$('aspectSelect').value;toast('تم استرجاع بيانات مشروعك السابق؛ أعد استيراد الفيديوهات والصوت الأصليين.')}}catch{localStorage.removeItem('clipai-project-meta')}
$('checkDeviceBtn')?.addEventListener('click',checkLocalDevice);
$('scanScenesBtn')?.addEventListener('click',scanSelectedScenes);
$('transcribeBtn')?.addEventListener('click',transcribeSelectedVideo);
$('downloadSrtBtn')?.addEventListener('click',downloadTranscriptSubtitles);
$('createDraftClipsBtn')?.addEventListener('click',createDraftClipsFromSuggestions);
checkLocalDevice();
render();
