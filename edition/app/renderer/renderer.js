const $ = (id) => document.getElementById(id);
// Bilingual UI strings: Arabic first, English second, chosen by the saved language.
const kh = (p, d) => { const k = (window.bplusPrefs && window.bplusPrefs[p]) || d; return k.length === 1 ? k.toUpperCase() : k; };
const L = (ar, en) => (window.bplusPrefs && window.bplusPrefs.language === 'en') ? en : ar;
// Bidi isolation for numbers/filenames inside Arabic text (keeps 120% as 120%).
const iso = (s) => '\u2066' + s + '\u2069';
/* Windows-decoder edition: when this build cannot decode a file, Windows' own decoders feed a
   canvas and an audio context, and this proxy answers the media properties so the rest of the
   player keeps working unchanged. */
const playerEl = $('player');
const mfLink = (window.MF_SINK && window.bplus && window.bplus.mf) ? (() => {
  const api = window.bplus.mf;
  const bridge = {
    open: (o) => api.open(o.file), seek: (ms) => api.seek(ms), play: () => api.play(),
    pause: () => api.pause(), setRate: (r) => api.setRate(r), close: () => api.close(),
    wantMore: () => {}
  };
  api.onPacket((p) => {
    if (p.kind === 'video') bridge.onFrame && bridge.onFrame({ ptsMs: p.ptsMs, width: p.width, height: p.height, format: p.format, data: p.data });
    else if (p.kind === 'audio') bridge.onAudio && bridge.onAudio({ ptsMs: p.ptsMs, rate: p.rate, channels: p.channels, bits: p.bits, data: p.data });
    else if (p.kind === 'end') bridge.onEnd && bridge.onEnd();
    else if (p.kind === 'error') bridge.onError && bridge.onError(new Error(p.message));
  });
  return window.MF_SINK.attach(playerEl, bridge);
})() : null;
const player = mfLink ? mfLink.player : playerEl;
const mfSink = mfLink ? mfLink.sink : null;
window.__mfSink = mfSink; // the Windows-decoder sink, for the tests and diagnostics
const dropHint = $('drop-hint');
const osd = $('osd');
const playlistEl = $('playlist');
const plList = $('pl-list');
const plEmpty = $('pl-empty');
const plCount = $('pl-count');
const seek = $('seek');
const seekFill = $('seek-fill');
const seekThumb = $('seek-thumb');
const seekBuffer = $('seek-buffer');
const tCur = $('t-cur');
const tDur = $('t-dur');
const bPlay = $('b-play');
const vol = $('vol');
const volFill = $('vol-fill');
const volNum = $('vol-num');
const bMute = $('b-mute');
const titleLabel = $('title-label');
const tbTitle = $('tb-title');
const bSubVis = $('b-subvis');
const ctxMenu = $('ctx-menu');
const menuPop = $('menu-pop');
const bigPlay = $('big-play');

let playlist = [];
let plSel = -1;
let current = -1;
let seeking = false;
let subTrackUrl = null;
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
let rateIdx = 2;

function fmt(t) {
  if (!isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
}

function showOsd(text, holdMs, sticky) {
  // A notice that explains why a film has no sound must not be replaced a moment later by an
  // ordinary toast, or it is gone before it can be read.
  if (!sticky && showOsd._until && Date.now() < showOsd._until) return;
  osd.textContent = text;
  osd.style.opacity = 1;
  clearTimeout(showOsd._t);
  showOsd._until = sticky ? Date.now() + (holdMs || 1300) : 0;
  showOsd._t = setTimeout(() => { osd.style.opacity = 0; showOsd._until = 0; }, holdMs || 1300);
}

/* ---------- Playlist ---------- */

function renderPlaylist() {
  plList.innerHTML = '';
  plEmpty.style.display = playlist.length ? 'none' : 'block';
  plCount.textContent = playlist.length;
  playlist.forEach((item, i) => {
    const li = document.createElement('li');
    if (i === current) li.classList.add('playing');
    if (i === plSel) li.classList.add('sel');
    const idx = document.createElement('span');
    idx.className = 'idx'; idx.textContent = i + 1;
    const nm = document.createElement('span');
    nm.className = 'nm'; nm.dir = 'auto'; nm.textContent = item.name; nm.title = item.name;
    const up = document.createElement('button');
    up.className = 'mv'; up.title = L('تحريك لأعلى', 'Move up'); up.innerHTML = '<svg data-ic="caret-up"></svg>';
    up.onclick = (ev) => { ev.stopPropagation(); moveItem(i, -1); };
    const dn = document.createElement('button');
    dn.className = 'mv'; dn.title = L('تحريك لأسفل', 'Move down'); dn.innerHTML = '<svg data-ic="caret-down"></svg>';
    dn.onclick = (ev) => { ev.stopPropagation(); moveItem(i, 1); };
    const rm = document.createElement('button');
    rm.className = 'rm'; rm.textContent = '✕'; rm.title = L('إزالة من القائمة', 'Remove from list');
    rm.onclick = (ev) => { ev.stopPropagation(); removeAt(i); };
    li.append(idx, nm, up, dn, rm);
    li.onclick = () => { plSel = i; playAt(i); };
    li.oncontextmenu = (ev) => {
      ev.preventDefault(); ev.stopPropagation(); plSel = i; renderPlaylist();
      showPop(ctxMenu, { getBoundingClientRect: () => ({ left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY }) }, (c) => {
        popItem(c, L('تشغيل', 'Play'), null, () => playAt(i), { icon: 'm-play' });
        popItem(c, L('إزالة من القائمة', 'Remove from list'), 'Del', () => removeAt(i), { icon: 'm-minus' });
        popSep(c);
        popItem(c, L('حذف الملف (سلة المحذوفات)', 'Delete file (Recycle Bin)'), 'Shift+Del', () => trashAt(i), { icon: 'm-trash' }).classList.add('file-trash-menu-action');
      });
    };
    plList.appendChild(li);
  });
  BPLUS_ICONS.hydrate(plList);
  if (window.BPLUS_X) BPLUS_X.afterRender();
}

/* Same-format sibling expansion (Settings > Playback). */
async function expandSiblings(entries) {
  const mode = window.bplusPrefs && (window.bplusPrefs.siblings || (window.bplusPrefs.addSiblings ? 'ext' : 'off'));
  if (!mode || mode === 'off' || entries.length !== 1) return null;
  try {
    const sibs = await window.bplus.siblingEntries(entries[0].path, mode);
    if (!Array.isArray(sibs) || sibs.length < 2) return null;
    const idx = sibs.findIndex(x => x.path === entries[0].path);
    return { entries: sibs, index: idx < 0 ? 0 : idx };
  } catch (e) { return null; }
}

async function addWithSiblings(entries) {
  const ex = await expandSiblings(entries);
  if (!ex) { addEntries(entries); return; }
  const base = playlist.length;
  playlist.push(...ex.entries);
  renderPlaylist();
  showOsd((window.bplusPrefs.language === 'ar' ? 'أُضيف إلى قائمة التشغيل من المجلد: ' : 'Added to the playlist from the folder: ') + ex.entries.length);
  playAt(base + ex.index);
}

function addEntries(entries) {
  const wasEmpty = playlist.length === 0;
  playlist.push(...entries);
  renderPlaylist();
  if (wasEmpty && playlist.length) playAt(0);
  else if (entries.length) { const n = entries.length; showOsd(window.bplusPrefs && window.bplusPrefs.language === 'en' ? (n === 1 ? 'Added 1 file to the playlist' : 'Added ' + n + ' files to the playlist') : (n === 1 ? 'أُضيف ملف واحد إلى قائمة التشغيل' : n === 2 ? 'أُضيف ملفان إلى قائمة التشغيل' : n <= 10 ? 'أُضيفت ' + iso(String(n)) + ' ملفات إلى قائمة التشغيل' : 'أُضيف ' + iso(String(n)) + ' ملفًا إلى قائمة التشغيل')); }
}

function removeAt(i) {
  if(i===current){savePosition();playbackSerial++;window.bplus.cancelPreparation();prep.hidden=true;}
  playlist.splice(i, 1);
  if (i === current) { activeResumeKey=null;current = -1; player.removeAttribute('src'); player.load(); setPlayingUI(false); showIdle(); }
  else if (i < current) current--;
  if (plSel === i) plSel = -1; else if (plSel > i) plSel--;
  renderPlaylist();
}
function moveItem(i, d) {
  const j = i + d;
  if (j < 0 || j >= playlist.length) return;
  [playlist[i], playlist[j]] = [playlist[j], playlist[i]];
  if (current === i) current = j; else if (current === j) current = i;
  if (plSel === i) plSel = j; else if (plSel === j) plSel = i;
  renderPlaylist();
}
const fileTrashDialog = $('file-trash-dialog');
let fileTrashPending = false;
function confirmFileTrash(item, en) {
  const tr = window.BPLUS_I18N;
  const text = (ar, english) => en ? tr.tr(english) : ar;
  fileTrashDialog.dir = tr.isRtl(tr.lang) ? 'rtl' : 'ltr';
  $('file-trash-title').textContent = text('حذف الملف', 'Delete file');
  const question = $('file-trash-question');
  const sentence = text('هل تريد نقل «{0}» إلى سلة المحذوفات؟', 'Move "{0}" to the Recycle Bin?');
  const position = sentence.indexOf('{0}');
  const name = document.createElement('bdi');
  name.textContent = item.name;
  if (position !== -1) question.replaceChildren(sentence.slice(0, position), name, sentence.slice(position + 3));
  else question.replaceChildren(sentence, ' ', name);
  $('file-trash-detail').textContent = text('يمكنك استعادة الملف من سلة المحذوفات لاحقًا.', 'You can restore it from the Recycle Bin later.');
  fileTrashDialog.querySelector('.file-trash-cancel').textContent = text('إلغاء', 'Cancel');
  fileTrashDialog.querySelector('.file-trash-accept').textContent = text('نقل إلى سلة المحذوفات', 'Move to Recycle Bin');
  const focusBefore = document.activeElement;
  fileTrashDialog.returnValue = 'cancel';
  fileTrashDialog.showModal();
  fileTrashDialog.querySelector('.file-trash-cancel').focus();
  return new Promise(resolve => fileTrashDialog.addEventListener('close', () => {
    if (focusBefore?.isConnected) focusBefore.focus();
    resolve(fileTrashDialog.returnValue === 'trash');
  }, { once: true }));
}
// Keep the player's shortcuts from acting behind the confirmation.
fileTrashDialog.addEventListener('keydown', e => {
  e.stopPropagation();
  if (e.key === 'Enter' && e.target.matches('button[type=submit]')) {
    e.preventDefault(); if (!e.repeat) e.target.click();
  }
});
async function trashAt(i) {
  const item = playlist[i]; if (!item || fileTrashPending) return;
  const en = window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.prefs.language === 'en';
  hidePops();
  fileTrashPending = true;
  try {
    if (!await confirmFileTrash(item, en)) return;
    const res = await window.bplus.trashItem(item.path);
    if (res && res.ok) {
      const actualIndex = playlist.indexOf(item); if (actualIndex >= 0) removeAt(actualIndex);
      showOsd(en ? 'Moved to Recycle Bin' : 'تم النقل إلى سلة المحذوفات');
    } else showOsd(en ? 'Could not delete the file' : 'تعذر حذف الملف');
  } finally { fileTrashPending = false; }
}
function sortPlaylist() {
  const P = (window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.prefs) || {};
  const key = P.sortBy || 'name', dir = P.sortDir === -1 ? -1 : 1;
  const cur = playlist[current], sel = playlist[plSel];
  const val = (it) => key === 'size' ? (it.size || 0) : key === 'date' ? (it.mtime || 0) : key === 'type' ? ((it.name.split('.').pop() || '').toLowerCase()) : (it.name || '').toLowerCase();
  playlist.sort((a, b) => { const x = val(a), y = val(b); return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir; });
  current = playlist.indexOf(cur);
  plSel = playlist.indexOf(sel);
  renderPlaylist();
}

let resumePositions;try{resumePositions=JSON.parse(localStorage.getItem('bplus-resume')||'{}')}catch{resumePositions={}}
let activeResumeKey=null;
function resumeKey(p){return /^[a-z]:[\\/]/i.test(p)?p.replace(/\\/g,'/').toLowerCase():p}
function savePosition(){
 if(!activeResumeKey||!Number.isFinite(player.currentTime)||player.readyState<1)return;
 const time=player.ended?0:player.currentTime;
 resumePositions[activeResumeKey]={time,updated:Date.now()};
 const entries=Object.entries(resumePositions).sort((a,b)=>b[1].updated-a[1].updated).slice(0,500);
 resumePositions=Object.fromEntries(entries);try{localStorage.setItem('bplus-resume',JSON.stringify(resumePositions))}catch{}
}
let lastPositionSave=0;player.addEventListener('timeupdate',()=>{if(Date.now()-lastPositionSave>1500){savePosition();lastPositionSave=Date.now()}});
player.addEventListener('pause',savePosition);window.addEventListener('beforeunload',savePosition);
let playbackSerial=0;
const prep=document.createElement('div');prep.id='media-preparation';prep.hidden=true;prep.innerHTML='<strong></strong><span></span><button type="button">إلغاء</button>';document.getElementById('video-wrap').append(prep);
prep.querySelector('button').onclick=()=>{playbackSerial++;window.bplus.cancelPreparation();prep.hidden=true;};
prep.querySelector('span').insertAdjacentHTML('afterend','<div class="prep-bar"><i></i></div><em class="prep-info" dir="auto"></em><small class="prep-mode"></small>');
window.bplus.onPreparation(info=>{if(info.state==='idle'){prep.hidden=true;return}const en=window.bplusPrefs?.language==='en';prep.hidden=false;prep.querySelector('button').textContent=L('إلغاء','Cancel');
 const bar=prep.querySelector('.prep-bar'),fill=bar.firstChild,inf=prep.querySelector('.prep-info'),md=prep.querySelector('.prep-mode');
 prep.querySelector('strong').textContent=info.state==='probing'?L('جارٍ فحص الملف','Reading the file'):L('تجهيز الملف للتشغيل على جهازك','Preparing for playback locally');
 prep.querySelector('span').textContent=info.name||'';
 if(info.state==='converting'&&info.total>0){const p=Math.max(0,Math.min(100,info.seconds/info.total*100));bar.classList.remove('wait');fill.style.width=p.toFixed(1)+'%';
  let t=Math.round(p)+'%';if(info.speed>0.05){const left=(info.total-info.seconds)/info.speed;t+='  ·  '+L('المتبقي نحو ','About ')+'\u2066'+fmt(Math.max(1,Math.round(left)))+'\u2069'+L('',' left');}
  inf.textContent=t;const why=prepReason(info.reason);md.textContent=(why?why+'\n':'')+(info.mode==='copy'?L('إعادة تغليف سريعة، الصورة لا تتغير','Fast repackaging, the picture is not changed'):info.mode==='encode'?L('إعادة ترميز الفيديو، قد تستغرق وقتًا أطول لهذا النوع من الملفات','Re-encoding the video, this can take longer for this kind of file'):'');}
 else{bar.classList.add('wait');fill.style.width='';inf.textContent='';md.textContent='';}
});
function prepReason(x){if(!x)return '';const en=window.bplusPrefs?.language==='en';const c=String(x.codec||'').toUpperCase();
  if(x.kind==='audio')return en?'Why: the audio ('+c+') is not supported by the player, so it is converted to AAC.':'السبب: الصوت (\u2066'+c+'\u2069) غير مدعوم في المشغّل، لذلك يُحوَّل إلى \u2066AAC\u2069.';
  if(x.kind==='video')return en?'Why: the video ('+c+') is not supported by the player, so it is converted.':'السبب: الفيديو (\u2066'+c+'\u2069) غير مدعوم في المشغّل، لذلك يُحوَّل.';
  if(x.kind==='video10')return en?'Why: this video format (10-bit or 4:2:2) cannot be shown directly, so it is converted.':'السبب: صيغة الفيديو (\u206610\u2069 بت أو \u20664:2:2\u2069) لا تُعرض مباشرة، لذلك تُحوَّل.';
  if(x.kind==='track')return en?'Why: audio track '+x.n+' was chosen, which needs a prepared copy.':'السبب: اخترت المسار الصوتي '+x.n+'، ويحتاج نسخة مجهّزة.';
  return en?'Why: the file did not play directly, so it is converted.':'السبب: تعذّر تشغيل الملف مباشرة، لذلك يُحوَّل.';}
function mediaFailure(code){const en=window.bplusPrefs?.language==='en';const hevc=window.__hevc||null;const messages={VIDEO_UNSUPPORTED:hevc&&hevc.installed?(en?'The HEVC extension is installed on this PC, but this film\'s video still could not be decoded.':'إضافة \u2068HEVC\u2069 مثبتة على هذا الجهاز، لكن فيديو هذا الفيلم لم يُفك ترميزه.'):(en?'This device cannot decode this film\'s video format. HEVC needs Microsoft\'s HEVC extension, and there is no free one in this PC\'s Store.':'تعذّر فك ترميز الفيديو على هذا الجهاز. صيغة \u2068HEVC\u2069 تحتاج إضافة \u2068HEVC\u2069 من مايكروسوفت، ولا توجد نسخة مجانية منها في متجر هذا الجهاز.'),OPEN_FAILED:en?'This device cannot decode this film. Its sound and picture need a decoder Windows does not have.':'تعذّر فك ترميز هذا الفيلم على هذا الجهاز. صوته وصورته يحتاجان إلى فاك ترميز غير موجود في ويندوز.',ENGINE_MISSING:en?'Offline decoder is missing. Reinstall B+.':'محرك التشغيل غير موجود. أعد تثبيت B+.',DISK_FULL:en?'Not enough free disk space for preparation.':'المساحة غير كافية لتجهيز الملف.',NO_READABLE_STREAM:en?'No readable media stream. The file may be damaged or protected.':'تعذر قراءة الوسائط. قد يكون الملف تالفًا أو محميًا.',CONVERSION_FAILED:en?'This file could not be prepared. The codec may be unsupported, damaged or protected.':'تعذر تجهيز الملف. قد يكون الترميز غير مدعوم أو الملف تالفًا أو محميًا.'};return messages[code]||(en?'Could not open this media file.':'تعذر فتح ملف الوسائط.');}
async function playAt(i, forcePlay=false, noPlay=false) {
  if (i < 0 || i >= playlist.length) return;
  savePosition();const serial=++playbackSerial;
  if(window.BPLUS_X)BPLUS_X.onFileChange(playlist[i]);else if(typeof setOffArmed==='function'){cancelOff();setOffArmed(false);}
  current = i;const item = playlist[i];
  if(window.BPLUS_SC)window.BPLUS_SC.stop();player.pause();player.removeAttribute('src');player.load();audioViz.hidden=true;prep.hidden=true;
  activeResumeKey=null;
  const key=resumeKey(item.path);let resume=window.bplusPrefs?.resumeOn===false?0:(resumePositions[key]?.time||0);
  if(window.BPLUS_X&&BPLUS_X.pendingSeek!=null){resume=BPLUS_X.pendingSeek;BPLUS_X.pendingSeek=null}
  setTitles(item.name);
  dropHint.classList.add('hidden');renderPlaylist();if(window.BPLUS_RECENT)window.BPLUS_RECENT.add(item);try{localStorage.setItem('bplus-last',JSON.stringify({path:item.path,name:item.name}))}catch{}
  async function loadPrepared(result){
   if(serial!==playbackSerial)return;
   activeResumeKey=key;
   player.addEventListener('loadedmetadata',()=>{
    if(serial===playbackSerial&&resume>0&&resume<player.duration-.5){player.currentTime=resume;showOsd(L('استكمال من ','Resuming from ')+iso(fmt(resume)));}
   },{once:true});
   await new Promise((resolve,reject)=>{let timer;const clean=()=>{clearTimeout(timer);player.removeEventListener('loadedmetadata',ready);player.removeEventListener('error',failed)};const ready=()=>{clean();resolve()};const failed=(code)=>{clean();reject(Error(typeof code==='string'?code:'DECODE_FAILED'))};player.addEventListener('loadedmetadata',ready);player.addEventListener('error',failed);timer=setTimeout(failed,20000);
    // A file this build cannot decode goes through Windows' decoders: the sink opens the path and
    // raises loadedmetadata itself, so everything after this stays as it was.
    if(result.needsMf&&mfSink){mfSink.open(decodeURIComponent(String(result.url).replace(/^file:\/{2,3}/,'')),0).then(()=>{if(mfSink.audioUnavailable)showOsd(L('تعذّر فك ترميز الصوت على هذا الجهاز، وسيُشغَّل الفيلم بدون صوت','This device cannot decode the film\'s sound, so it plays without audio'),10000,true);}).catch(async e=>{const code=(e&&e.code)||'';const why=code==='VIDEO_UNSUPPORTED'||/no readable stream/i.test(String((e&&e.message)||e))?'VIDEO_UNSUPPORTED':(code==='OPEN_FAILED'?'OPEN_FAILED':'DECODE_FAILED');console.error('mf open failed:',why,'|',code,(e&&e.message)||String(e));
      // HEVC is not in Windows: knowing whether Microsoft's extension is installed turns a dead
      // end into an answer the person can act on.
      if(why==='VIDEO_UNSUPPORTED'){try{window.__hevc=await window.bplus.mf.hevc();}catch(err){}}
      failed(why);});}
    else player.src=result.url;});
   if(serial!==playbackSerial)return;
   if(result.sidecar&&window.BPLUS_SC)window.BPLUS_SC.start(item.path,result.sidecar.idx,result.sidecar.total);
   if(!noPlay&&(forcePlay||window.bplusPrefs?.autoplay!==false))await player.play();
  }
  try{
   let result;
   const aIdx=window.BPLUS_X?await BPLUS_X.audioFor(item):0;
   if(serial!==playbackSerial)return;
   try{result=await window.bplus.prepareMedia(item.path,false,aIdx,{sidecar:!!window.BPLUS_SC&&window.bplusPrefs?.instantAudio!==false});}
   catch(engineError){if(serial!==playbackSerial)return;if(!String(engineError).includes('ENGINE_MISSING'))throw engineError;result={url:item.url,converted:false,engineOffline:true};}
   if(serial!==playbackSerial)return;
   try{await loadPrepared(result)}catch(error){if(serial!==playbackSerial)return;if(result.needsMf)throw error;if(result.converted)throw error;try{result=await window.bplus.prepareMedia(item.path,true,aIdx)}catch(engineError){if(result.engineOffline)throw error;throw engineError}await loadPrepared(result);}
   if(serial!==playbackSerial)return;
   const sub=window.bplusPrefs?.autoSub===false?null:await window.bplus.autoSubtitle(item.path,window.bplusPrefs?.subEnc||'auto');
   if(serial!==playbackSerial)return;
   if(sub)setSubtitle(sub,true);else clearSubtitle();
   if(window.BPLUS_X)BPLUS_X.afterLoad(item,serial,!!sub);
  }catch(error){if(serial!==playbackSerial||String(error).includes('CANCELED'))return;prep.hidden=false;prep.querySelector('button').textContent=L('إلغاء','Cancel');prep.querySelector('strong').textContent=mediaFailure(String(error).split(':').pop().trim());prep.querySelector('span').textContent=item.name;setPlayingUI(false);}
}

function next() { const i = nextIndex(); if (i < playlist.length) playAt(i); }
function prev() { if (current > 0) playAt(current - 1); }

function togglePlay() {
  if (!player.getAttribute('src')) {if(current>=0)playAt(current,true);return;}
  if (player.paused) player.play().catch(()=>showOsd(mediaFailure('CONVERSION_FAILED'))); else player.pause();
}

function stepRate(d) {
  rateIdx = Math.min(RATES.length - 1, Math.max(0, rateIdx + d));
  setRate(rateIdx);
  showOsd(L('السرعة ', 'Speed ') + iso(RATES[rateIdx] + '×'));
}

function setRate(i) {
  rateIdx = i;
  player.playbackRate = RATES[i];
}

/* 1.0.37: fullscreen is driven by the main process (win.setFullScreen), not the HTML Fullscreen API,
   so the window always covers the whole screen including the Windows taskbar, however many times it is toggled. */
const FS = { on: false };
function applyFsState(on) {
  on = !!on; FS.on = on;
  document.documentElement.classList.toggle('fs-on', on);
  if (!on) setPureFs(false);
}
function fsSet(flag) { return window.bplus.setFullscreen(!!flag).then(applyFsState).catch(() => {}); }
window.bplus.onFullscreen(applyFsState);
/* 1.0.37+: bottom pill (titleLabel): shown or hidden. Window title in the top bar (tbTitle): video title + app name, or app name only. */
let lastTitle = '';
function setTitles(name) {
  lastTitle = name || '';
  const P = window.bplusPrefs || {};
  const app = 'B+ Media Player (Windows)';
  const pillOff = P.titleMode === 'hidden';
  // A file name may mix Arabic and Latin ("جولة المدينة.mp4"): isolate it so each part keeps its own
  // direction instead of the whole line being reordered around the extension.
  const shown = lastTitle ? '\u2068' + lastTitle + '\u2069' : '';
  // The text stays in the pill while it is hidden, so the empty strip still answers a right-click there.
  titleLabel.textContent = shown;
  titleLabel.classList.toggle('title-off', pillOff);
  tbTitle.textContent = !lastTitle ? app : P.topTitle === 'app' ? app : shown + '  |  ' + app;
}
/* Nothing loaded: back to the empty-state screen (logo, app name at the top, no audio visual). */
function showIdle() { dropHint.classList.remove('hidden'); audioViz.hidden = true; setTitles(''); }
window.refreshTitles = () => setTitles(lastTitle);
function toggleFullscreen() { fsSet(!FS.on); }

/* ---------- Clean fullscreen: hide all bars, peek on mouse move ---------- */
let pureFs = false, peekTimer = null;
function setPureFs(on) {
  pureFs = on;
  document.body.classList.toggle('fs-pure', on);
  if (!on) document.body.classList.remove('fs-peek');
  document.body.classList.remove('fs-pl-open');
}
/* Playlist: in clean fullscreen it is a drawer over the video (own state), otherwise the normal side panel. */
function togglePlaylist() {
  if (pureFs && FS.on) {
    const open = document.body.classList.toggle('fs-pl-open');
    if (open) playlistEl.classList.remove('hidden');
    return;
  }
  playlistEl.classList.toggle('hidden');
}
function togglePureFullscreen() {
  const en = window.bplusPrefs?.language === 'en';
  if (!FS.on) {
    fsSet(true).then(() => { if (!FS.on) return; setPureFs(true); showOsd(en ? 'Clean fullscreen: move the mouse to show bars' : 'ملء الشاشة بدون قوائم: حرّك الماوس لإظهار القوائم'); });
  } else {
    setPureFs(!pureFs);
    showOsd(pureFs ? (en ? 'Clean view: bars hidden' : 'عرض نظيف: القوائم مخفية') : (en ? 'Bars visible' : 'القوائم ظاهرة'));
  }
}
/* Enter cycle: window -> fullscreen -> clean fullscreen -> window */
function cycleFullscreen() {
  const en = window.bplusPrefs?.language === 'en';
  if (!FS.on) fsSet(true);
  else if (!pureFs) { setPureFs(true); showOsd(en ? 'Clean fullscreen: move the mouse to show bars' : 'ملء الشاشة بدون قوائم: حرّك الماوس لإظهار القوائم'); }
  else fsSet(false);
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && FS.on && !e.defaultPrevented && !(window.BPLUS_X && BPLUS_X.mini)) { const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return; fsSet(false); } });
let fsHideTimer = null, fsCursorTimer = null;
document.addEventListener('mousemove', (e) => {
  if (!pureFs || !FS.on) return;
  const onBar = e.target.closest && e.target.closest('#titlebar, #controls');
  const edge = e.clientY <= 6 || e.clientY >= window.innerHeight - 6;
  if (onBar || edge) {
    document.body.classList.add('fs-peek');
    clearTimeout(peekTimer);
  } else if (document.body.classList.contains('fs-peek')) {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(() => document.body.classList.remove('fs-peek'), 350);
  }
  document.body.classList.add('fs-cursor');
  clearTimeout(fsCursorTimer);
  fsCursorTimer = setTimeout(() => document.body.classList.remove('fs-cursor'), 1200);
});

/* Hide the mouse arrow over the video after a short idle while playing (all modes).
   Optional setting autoHideBar also slides the bottom control bar away. */
let curIdleTimer = 0;
let lastMouseY = 999;
document.addEventListener('mousemove', e => { lastMouseY = e.clientY; });
function barBusy() {
  const ov = document.querySelector('.settings-overlay');
  const pops = [...document.querySelectorAll('#speed-pop, #quick-av, #menu-pop, #ctx-menu, [id$="-pop"]')].some(e => !e.hidden && e.offsetParent !== null);
  return !!(lastMouseY <= 40 || document.querySelector('#controls:hover, #titlebar:hover') || pops || (ov && !ov.hidden));
}
function curWake() {
  document.body.classList.remove('cur-idle', 'bar-idle');
  clearTimeout(curIdleTimer);
  if (!player.paused && !player.ended) curIdleTimer = setTimeout(curIdle, 2000);
}
function curIdle() {
  if (player.paused || player.ended) return;
  document.body.classList.add('cur-idle');
  if (window.bplusPrefs?.autoHideBar && !barBusy()) document.body.classList.add('bar-idle');
  else if (window.bplusPrefs?.autoHideBar) curIdleTimer = setTimeout(curIdle, 1000);
}
setInterval(() => {
  const on = !!window.bplusPrefs?.autoHideBar;
  document.body.classList.toggle('bar-auto', on); syncAutoHideBtn();
  if (!on) document.body.classList.remove('bar-idle');
}, 400);
const bAutoHide = $('tb-autohide');   // optional top-bar button since 1.0.47; its old bottom-bar spot is the mini-window button
function syncAutoHideBtn() {
  if (!bAutoHide) return;
  const on = !!window.bplusPrefs?.autoHideBar;
  bAutoHide.classList.toggle('on', on); bAutoHide.classList.toggle('off', !on);
  bAutoHide.title = on ? L('إخفاء الشريطين العلوي والسفلي تلقائيًا أثناء التشغيل: تشغيل', 'Auto-hide the top and bottom bars while playing: on') : L('إخفاء الشريطين العلوي والسفلي تلقائيًا أثناء التشغيل: إيقاف', 'Auto-hide the top and bottom bars while playing: off');
}
bAutoHide && bAutoHide.addEventListener('click', () => {
  window.bplusPrefs.autoHideBar = !window.bplusPrefs.autoHideBar;
  window.BPLUS_SETTINGS?.save?.();
  syncAutoHideBtn(); curWake();
  showOsd(window.bplusPrefs.autoHideBar ? L('إخفاء الشريطين تلقائيًا: تشغيل', 'Auto-hide bars: on') : L('إخفاء الشريطين تلقائيًا: إيقاف', 'Auto-hide bars: off'));
});
/* Mini window: its button lives in the bottom bar where the auto-hide button used to be,
   and a labelled button at the bottom right of the mini window goes back to the normal one. */
const bMini = $('b-mini');
if (bMini) bMini.addEventListener('click', () => { if (window.BPLUS_X) BPLUS_X.toggleMini(); });
const miniBack = $('mini-back');
if (miniBack) miniBack.addEventListener('click', () => { if (window.BPLUS_X && BPLUS_X.mini) BPLUS_X.toggleMini(); });
document.addEventListener('mousemove', curWake);
document.addEventListener('mousedown', curWake);
player.addEventListener('play', curWake);
player.addEventListener('playing', curWake);
player.addEventListener('pause', curWake);
player.addEventListener('ended', curWake);

/* ---------- Snapshot ---------- */

function takeSnapshot() {
  const item = playlist[current];
  if (!item || !player.src || !player.videoWidth || player.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    showOsd(L('لا يوجد فيديو', 'No video')); return;
  }
  if (player.seeking) { showOsd(L('انتظر اكتمال الانتقال في الفيديو', 'Wait for the video to finish seeking')); return; }
  // Capture the original playlist name and the playback clock before drawing the frame.
  const sourceName = item.name;
  const playbackSeconds = player.currentTime;
  const c = document.createElement('canvas');
  c.width = player.videoWidth;
  c.height = player.videoHeight;
  c.getContext('2d').drawImage(player, 0, 0);
  window.bplus.saveSnapshot(c.toDataURL('image/png'), sourceName, playbackSeconds);
  showOsd(L('حفظ اللقطة...', 'Saving snapshot...'));
}

/* ---------- Subtitles ---------- */

function srtToVtt(srt) {
  const t = srt.replace(/\r+/g, '').replace(/^\uFEFF/, '');
  const pad = (n, w) => String(n).padStart(w, '0');
  const tm = (h, m, s, ms) => pad(h, 2) + ':' + m + ':' + s + '.' + String(ms).padEnd(3, '0');
  return 'WEBVTT\n\n' + t
    .split(/\n[ \t]*\n+/) // blank lines may hold spaces
    .map(block => block.replace(/^\s*\d+[ \t]*\n/, '').replace(/\{\\[^}]*\}/g, '').replace(/(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/g, (a, h, m, s, ms) => tm(h, m, s, ms)).trim())
    .filter(block => block.includes('-->'))
    .join('\n\n') + '\n';
}

function clearSubtitle() {
  const old = player.querySelector('track');
  if (old) old.remove();
  if (subTrackUrl) { URL.revokeObjectURL(subTrackUrl); subTrackUrl = null; }
  bSubVis.className = 'ctl off';
  if (window.BPLUS_IMGSUB) window.BPLUS_IMGSUB.clear();
}

let curSub = null;
function shiftSubText(text, d) {
  const f = (h, m, s, ms, sep) => { let t = Math.max(0, ((+h || 0) * 3600 + (+m) * 60 + (+s)) * 1000 + (+ms.padEnd(3, '0')) + Math.round(d * 1000)); const H = Math.floor(t / 3600000), M = Math.floor(t / 60000) % 60, S = Math.floor(t / 1000) % 60, X = t % 1000; const p2 = (n) => String(n).padStart(2, '0'); return (H || h ? p2(H) + ':' : '') + p2(M) + ':' + p2(S) + sep + String(X).padStart(3, '0'); };
  return text.replace(/(?:(\d{1,2}):)?(\d{2}):(\d{2})([,.])(\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})([,.])(\d{1,3})/g, (all, h1, m1, s1, sp1, ms1, h2, m2, s2, sp2, ms2) => f(h1, m1, s1, ms1, sp1) + ' --> ' + f(h2, m2, s2, ms2, sp2));
}
window.BPLUS_SUBSAVE = async () => {
  const P = window.bplusPrefs;
  if (!P || !P.subSaveShifted || !curSub || !curSub.path) return;
  const d = Number(P.subDelay) || 0;
  if (d === 0) return;
  const name = await window.bplus.saveShiftedSubtitle(curSub.path, shiftSubText(curSub.content, d));
  if (name) showOsd(L('تم حفظ الترجمة: ', 'Saved subtitles: ') + name);
};
function subError(sub) {
  const k = sub && sub.error;
  if (k === 'idx') return L('هذا ملف ترجمة صورية (VobSub) ويحتاج ملف idx بنفس الاسم في نفس المجلد (ملف نصي صغير أوله VobSub index file)', 'This is a VobSub picture subtitle. It needs the .idx file with the same name in the same folder (a small text file starting with "VobSub index file")');
  if (k === 'vobsub') return L('هذا الملف ترجمة صورية (VobSub) باسم غير صحيح. غيّر امتداده إلى sub وضع بجانبه ملف idx بنفس الاسم', 'This file is a VobSub picture subtitle with the wrong extension. Rename it to .sub and keep the .idx file with the same name next to it');
  if (k === 'pgs') return L('هذا الملف ترجمة صورية (PGS) باسم غير صحيح. غيّر امتداده إلى sup', 'This file is a PGS picture subtitle with the wrong extension. Rename it to .sup');
  if (k === 'zipenc') return L('الملف المضغوط محمي بكلمة سر، فكّ ضغطه يدويًا', 'The zip file is password protected. Extract it manually');
  if (k === 'zipnone') return L('لا توجد ترجمة نصية داخل الملف المضغوط', 'No text subtitle was found inside the zip file');
  if (k === 'zipimg') return L('داخل الملف المضغوط ترجمة صورية (idx/sub/sup). فكّ الضغط وضع الملفات بجانب الفيديو', 'The zip holds picture subtitles (idx/sub/sup). Extract it and put the files next to the video');
  if (k === 'zipmethod' || k === 'zip') return L('تعذر فتح الملف المضغوط (تالف أو طريقة ضغط غير مدعومة). فكّ ضغطه يدويًا', 'Could not open the zip file (damaged or unsupported compression). Extract it manually');
  if (k === 'archive') return L('هذا الملف مضغوط (zip أو rar أو 7z أو gz) وليس ترجمة. فكّ الضغط أولًا', 'This file is a compressed archive (zip, rar, 7z or gz), not a subtitle. Extract it first');
  if (k === 'video') return L('هذا الملف فيديو وليس ترجمة. الترجمة المدمجة تظهر من قائمة مسار الترجمة', 'This file is a video, not a subtitle. Embedded subtitles are in the Subtitle track menu');
  if (k === 'binary') return L('هذا الملف ليس ترجمة نصية (بيانات ثنائية غير معروفة، ربما تالف أو مشفّر)', 'This file is not a text subtitle (unknown binary data, possibly damaged or encrypted)');
  return L('تعذر قراءة ملف الترجمة (الترميز أو الصيغة)', 'Could not read the subtitle file (encoding or format)');
}
function setSubtitle(sub, silent) {
  if (!sub) return;
  if (sub.error) { showOsd(subError(sub)); return; }
  clearSubtitle();
  curSub = sub;
  if (sub.image) {
    bSubVis.className = 'ctl on';
    if (window.BPLUS_IMGSUB) window.BPLUS_IMGSUB.show({ path: sub.imgPath, external: true }, silent);
    if (!silent) showOsd(L('الترجمة: ', 'Subtitles: ') + iso(sub.name));
    return;
  }
  let content = sub.content;
  if (sub.name.toLowerCase().endsWith('.srt') || !/^\s*WEBVTT/.test(content)) {
    content = srtToVtt(content);
  }
  subTrackUrl = URL.createObjectURL(new Blob([content], { type: 'text/vtt' }));
  const track = document.createElement('track');
  track.kind = 'subtitles';
  track.label = sub.name;
  track.srclang = 'ar';
  track.src = subTrackUrl;
  track.default = true;
  player.appendChild(track);
  track.track.mode = 'showing';
  bSubVis.className = 'ctl on';
  track.addEventListener('load', () => { if (curSub === sub && track.track.cues && track.track.cues.length === 0) showOsd(L('لا توجد أسطر ترجمة في الملف. جرّب ترميزاً آخر من الإعدادات > الترجمة', 'No subtitle lines found. Try another encoding in Settings > Subtitles')); });
  track.addEventListener('error', () => { if (curSub === sub) showOsd(subError(sub)); });
  if (!silent) showOsd(L('الترجمة: ', 'Subtitles: ') + iso(sub.name));
}

function toggleSubtitleVisible() {
  const IS = window.BPLUS_IMGSUB;
  if (IS && IS.active) { const v = !IS.isVisible(); IS.setVisible(v); bSubVis.className = v ? 'ctl on' : 'ctl off'; showOsd(v ? L('إظهار الترجمة', 'Subtitles shown') : L('إخفاء الترجمة', 'Subtitles hidden')); return; }
  const tracks = player.textTracks;
  if (!tracks.length) return;
  const t = tracks[0];
  if (t.mode === 'showing') { t.mode = 'hidden'; bSubVis.className = 'ctl off'; showOsd(L('إخفاء الترجمة', 'Subtitles hidden')); }
  else { t.mode = 'showing'; bSubVis.className = 'ctl on'; showOsd(L('إظهار الترجمة', 'Subtitles shown')); }
}

/* ---------- Audio cover art + visualizations ---------- */
const audioViz = $('audio-viz');
const audioCover = $('audio-cover');
const vizCanvas = $('viz-canvas');
let vizRaf = 0;
function stopViz() { if (vizRaf) cancelAnimationFrame(vizRaf); vizRaf = 0; vizCanvas.hidden = true; }
function startViz(style) {
  vizCanvas.hidden = false;
  let analyser = null;
  try { window.BPLUS_SETTINGS.audio(); analyser = window.BPLUS_SETTINGS.getAudio().analyser || null; } catch (e) {}
  const g2 = vizCanvas.getContext('2d');
  const freq = new Uint8Array(analyser ? analyser.frequencyBinCount : 1024);
  const ffreq = new Float32Array(analyser ? analyser.frequencyBinCount : 1024);
  const wave = new Uint8Array(analyser ? analyser.fftSize : 2048);
  const t0 = performance.now();
  const timeDomain = style === 'wave' || style === 'line';
  const N = style === 'spectrum' ? 40 : style === 'dots' ? 24 : (style === 'ripple' || style === 'logo') ? 5 : 110;
  // Log-spaced bands across the audible range, so every column maps to real
  // musical content: bass on the left, treble on the right, no dead zones.
  let sampleRate = 48000;
  try { sampleRate = (window.BPLUS_SETTINGS.getAudio().ctx || {}).sampleRate || 48000; } catch (e) {}
  const binHz = (sampleRate / 2) / freq.length;
  const fMin = 55, fMax = Math.min(16000, (sampleRate / 2) * 0.92);
  const bandBin = (f) => Math.max(1, Math.min(freq.length - 1, Math.round(f / binHz)));
  const bands = [];
  for (let i = 0; i < N; i++) {
    const lo = bandBin(fMin * Math.pow(fMax / fMin, i / N));
    const hi = Math.max(lo, bandBin(fMin * Math.pow(fMax / fMin, (i + 1) / N)) - 1);
    bands.push([lo, hi]);
  }
  const sm = new Float32Array(N);
  const bandLo = new Float32Array(N);
  const bandHi = new Float32Array(N);
  let freqSeeded = false;
  const hist = new Float32Array(N);
  const peakCap = new Float32Array(N);
  let rmsPeak = 0.05;
  let env = 0;
  let histPhase = 0;
  let seeded = false;
  let fade = 0; // soft in/out: appears on play / style switch, disappears on pause
  const sparks = []; // Circles style: dash particles bursting outward with the beat
  let prevBass = 0;
  function frame() {
    if (audioViz.hidden || vizCanvas.hidden) { vizRaf = 0; return; }
    vizRaf = requestAnimationFrame(frame);
    const fadeT = player.paused ? 0 : 1;
    fade += (fadeT - fade) * (fadeT > fade ? 0.11 : 0.055); // quick in, gentle out
    if (Math.abs(fadeT - fade) < 0.004) fade = fadeT;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = vizCanvas.clientWidth, chh = vizCanvas.clientHeight;
    if (!cw || !chh) return;
    const pw = Math.round(cw * dpr), ph = Math.round(chh * dpr);
    if (vizCanvas.width !== pw || vizCanvas.height !== ph) { vizCanvas.width = pw; vizCanvas.height = ph; }
    const W = vizCanvas.width, H = vizCanvas.height, mid = H / 2;
    g2.clearRect(0, 0, W, H);
    if (fade <= 0.003) return; // fully faded out: stay on rAF, draw nothing
    let accent = (getComputedStyle(document.documentElement).getPropertyValue('--accent-viz') || '').trim();
    if (!/^#[0-9a-f]{6}$/i.test(accent)) accent = '#4c88c8';
    let live = false;
    if (analyser && !player.paused) {
      try {
        if (timeDomain) { analyser.getByteTimeDomainData(wave); live = wave.some(v => Math.abs(v - 128) > 2); }
        else { analyser.getFloatFrequencyData(ffreq); live = ffreq.some(v => v > -95); }
      } catch (e) { live = false; }
    }
    const t = (performance.now() - t0) / 1000;
    g2.fillStyle = accent; g2.strokeStyle = accent;
    if (timeDomain) {
      // scrolling RMS history: voice-memo look with real musical dynamics
      let v;
      if (live) {
        let sum = 0;
        for (let j = 0; j < wave.length; j++) { const d = wave[j] - 128; sum += d * d; }
        const rms = Math.sqrt(sum / wave.length);
        rmsPeak = Math.max(rms, rmsPeak * 0.995, 0.05);
        const nv = Math.min(1, (rms / rmsPeak) * 0.9);
        env += (nv - env) * (nv > env ? 0.55 : 0.10); // snap up on beats, glide down smoothly
        v = env;
        if (!seeded) { hist.fill(v); seeded = true; } // no tapered ramp on style switch
      } else if (!player.paused) {
        v = 0.12 + 0.05 * Math.sin(t * 1.15) + 0.03 * Math.sin(t * 2.6);
        env = v;
      } else {
        v = hist[N - 1];
      }
      if (!player.paused) {
        hist[N - 1] += (v - hist[N - 1]) * 0.45;
        histPhase ^= 1;
        if (histPhase) hist.copyWithin(0, 1); // half-speed scroll: smooth, not jittery
      }
      const hv = i => (hist[Math.max(0, i - 1)] + 2 * hist[i] + hist[Math.min(N - 1, i + 1)]) / 4;
      if (style === 'wave') {
        g2.beginPath();
        for (let i = 0; i < N; i++) { const x = i / (N - 1) * W; i ? g2.lineTo(x, mid - hv(i) * H * 0.34) : g2.moveTo(x, mid - hv(i) * H * 0.34); }
        for (let i = N - 1; i >= 0; i--) g2.lineTo(i / (N - 1) * W, mid + hv(i) * H * 0.34);
        g2.closePath();
        g2.globalAlpha = 0.75 * fade; g2.fill();
        g2.globalAlpha = fade; g2.lineWidth = 1.6 * dpr; g2.lineJoin = 'round';
        g2.beginPath();
        for (let i = 0; i < N; i++) { const x = i / (N - 1) * W; i ? g2.lineTo(x, mid - hv(i) * H * 0.34) : g2.moveTo(x, mid - hv(i) * H * 0.34); }
        g2.stroke();
      } else {
        // line: calm envelope graph
        g2.globalAlpha = fade;
        g2.lineWidth = 2.2 * dpr; g2.lineJoin = 'round'; g2.lineCap = 'round';
        g2.beginPath();
        for (let i = 0; i < N; i++) { const x = i / (N - 1) * W; const y = H * 0.78 - hv(i) * H * 0.55; i ? g2.lineTo(x, y) : g2.moveTo(x, y); }
        g2.stroke();
        g2.globalAlpha = 0.2 * fade; g2.lineWidth = dpr;
        g2.beginPath(); g2.moveTo(0, H * 0.78); g2.lineTo(W, H * 0.78); g2.stroke();
      }
      g2.globalAlpha = 1;
      return;
    }
    // frequency styles: absolute dynamics (beats punch through) with a slow
    // per-band AGC that only balances long-run loudness, so loud steady bands
    // keep moving and quiet treble bands stay visible across the whole width.
    const tv = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      if (live) {
        // per-band rolling min-max window (float dB data): each band's own
        // recent range maps to 0..1 with ~1-3s adaptation, so bass, mids and
        // treble all move with the music - loud bands can't pin at the top and
        // quiet bands can't flatline at zero.
        const [lo, hi] = bands[i];
        let peak = -Infinity;
        for (let k = lo; k <= hi; k++) { const b = ffreq[k]; if (b > peak) peak = b; }
        if (!freqSeeded) { bandLo[i] = peak - 3; bandHi[i] = peak + 3; }
        if (peak > bandHi[i]) bandHi[i] = peak; else bandHi[i] -= 0.05;
        if (peak < bandLo[i]) bandLo[i] = peak; else bandLo[i] += 0.03;
        const range = Math.max(bandHi[i] - bandLo[i], 6);
        tv[i] = Math.min(1, Math.max(0, (peak - bandLo[i]) / range));
      } else if (!player.paused) {
        const env = Math.sin(Math.PI * i / (N - 1));
        tv[i] = env * (0.28 + 0.10 * Math.sin(t * 1.05 + i * 0.3)) + 0.05;
        freqSeeded = false;
      } else {
        tv[i] = sm[i]; // frozen while paused, fading out
      }
    }
    if (live) freqSeeded = true;
    if (!player.paused) {
      for (let i = 0; i < N; i++) {
        const v = tv[i];
        sm[i] += (v - sm[i]) * (v > sm[i] ? 0.62 : 0.16); // fast attack on the beat, smooth decay
      }
      // falling peak caps: hold each band's recent peak, then glide down
      for (let i = 0; i < N; i++) peakCap[i] = Math.max(sm[i], peakCap[i] - 0.009);
    }
    if (style === 'spectrum') {
      const bw = W / N, r = Math.min(2.5 * dpr, bw * 0.22);
      for (let i = 0; i < N; i++) {
        const h = Math.max(2.5 * dpr, sm[i] * H * 0.78);
        g2.globalAlpha = fade * (0.45 + 0.55 * Math.min(1, sm[i] * 1.5));
        g2.beginPath();
        g2.roundRect(i * bw + bw * 0.27, mid - h / 2, bw * 0.46, h, r);
        g2.fill();
        const ch = Math.max(h + 2 * dpr, peakCap[i] * H * 0.78);
        g2.globalAlpha = 0.9 * fade;
        g2.fillRect(i * bw + bw * 0.27, mid - ch / 2 - dpr, bw * 0.46, 2 * dpr);
      }
      g2.globalAlpha = 1;
    } else if (style === 'dots') {
      // LED columns of round dots, centered like the bars: same accent, same
      // heights, lit dots over faint unlit ones - one visual language.
      const bw = W / N;
      const maxDots = Math.max(6, Math.floor(H * 0.78 / (9 * dpr)));
      const stepY = (H * 0.78) / maxDots;
      const rD = Math.min(bw * 0.20, stepY * 0.34, 3.4 * dpr);
      const half = (maxDots - 1) / 2;
      for (let i = 0; i < N; i++) {
        const lit = sm[i] * half + 0.5;
        for (let d = 0; d < maxDots; d++) {
          const on = Math.abs(d - half) < lit;
          g2.globalAlpha = fade * (on ? 0.35 + 0.65 * Math.min(1, sm[i] * 1.4) : 0.10);
          const y = mid + (d - half) * stepY;
          g2.beginPath(); g2.arc(i * bw + bw / 2, y, rD, 0, 7); g2.fill();
        }
      }
      g2.globalAlpha = 1;
    } else if (style === 'ripple') {
      // Circles: clean concentric rings only, expanding with the music.
      const cx = W / 2, cy = mid;
      const maxR = Math.min(W, H) * 0.40; // sized so a fully pulsed ring stays on canvas
      let lvl = 0; for (let i = 0; i < N; i++) lvl += sm[i]; lvl /= N;
      for (let i = 0; i < N; i++) {
        const base = maxR * (0.26 + 0.74 * i / (N - 1));
        const r = base * (1 + sm[i] * 0.22); // ring expands with its band
        g2.globalAlpha = fade * (0.18 + 0.80 * Math.min(1, sm[i] * 1.4)); // brightness follows the hit
        g2.lineWidth = (2.6 + 2.4 * Math.min(1, sm[i] * 1.4)) * (1 - 0.35 * i / (N - 1)) * dpr; // beats draw thicker
        g2.beginPath(); g2.arc(cx, cy, r, 0, 7); g2.stroke();
      }
      g2.globalAlpha = 1;
    } else if (style === 'logo') {
      // B+ Logo: the B+ mark in the centre with rays bursting outward around it.
      const cx = W / 2, cy = mid;
      const maxR = Math.min(W, H) * 0.40;
      let lvl = 0; for (let i = 0; i < N; i++) lvl += sm[i]; lvl /= N;
      // sparks: short round dashes around the rings, bursting outward on the
      // beat and with the overall level, fading as they travel
      if (!player.paused) {
        const bursts = (sm[0] - prevBass > 0.10) ? 4 : (Math.random() < lvl * 0.55 ? 1 : 0);
        for (let b = 0; b < bursts && sparks.length < 40; b++) {
          sparks.push({ a: Math.random() * Math.PI * 2, r: maxR * (0.30 + Math.random() * 0.35), v: (1.1 + Math.random() * 1.6) * dpr, len: (7 + Math.random() * 14) * dpr, w: (2.4 + Math.random() * 1.6) * dpr, life: 1 });
        }
      }
      prevBass = sm[0];
      g2.lineCap = 'round';
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        if (!player.paused) { s.r += s.v; s.life -= 0.022; }
        if (s.life <= 0 || s.r - s.len > maxR * 1.5) { sparks.splice(i, 1); continue; }
        g2.globalAlpha = fade * s.life * 0.85;
        g2.lineWidth = s.w;
        const dx = Math.cos(s.a), dy = Math.sin(s.a);
        g2.beginPath(); g2.moveTo(cx + dx * s.r, cy + dy * s.r); g2.lineTo(cx + dx * (s.r + s.len), cy + dy * (s.r + s.len)); g2.stroke();
      }
      g2.lineCap = 'butt';
      // B+ mark at the centre, pulsing gently with the overall level
      const fs = maxR * 0.34 * (1 + lvl * 0.06);
      g2.globalAlpha = fade * (0.55 + 0.45 * Math.min(1, lvl * 1.6));
      g2.font = `700 ${fs}px Cairo, 'Segoe UI', sans-serif`;
      g2.textAlign = 'center'; g2.textBaseline = 'middle';
      g2.fillText('B+', cx, cy + fs * 0.04);
      g2.globalAlpha = 1;
    }
  }
  if (!vizRaf) frame();
}

/* ---------- Cover-art equalizer bars (audio-reactive when possible) ---------- */
let eqRaf = 0;
function stopCoverEq() { if (eqRaf) cancelAnimationFrame(eqRaf); eqRaf = 0; }
function startCoverEq() {
  stopCoverEq();
  const eq = $('eq');
  const spans = eq.querySelectorAll('span');
  let analyser = null;
  try { window.BPLUS_SETTINGS.audio(); analyser = window.BPLUS_SETTINGS.getAudio().analyser || null; } catch (e) {}
  if (!analyser) return; // no audio graph: keep the gentle CSS fallback animation
  const freq = new Uint8Array(analyser.frequencyBinCount);
  let sampleRate = 48000;
  try { sampleRate = (window.BPLUS_SETTINGS.getAudio().ctx || {}).sampleRate || 48000; } catch (e) {}
  const binHz = (sampleRate / 2) / freq.length;
  const fMin = 55, fMax = Math.min(16000, (sampleRate / 2) * 0.92);
  const bandBin = (f) => Math.max(1, Math.min(freq.length - 1, Math.round(f / binHz)));
  const N = spans.length;
  const bands = [];
  for (let i = 0; i < N; i++) {
    const lo = bandBin(fMin * Math.pow(fMax / fMin, i / N));
    bands.push([lo, Math.max(lo, bandBin(fMin * Math.pow(fMax / fMin, (i + 1) / N)) - 1)]);
  }
  const sm = new Float32Array(N), bandPeak = new Float32Array(N);
  spans.forEach(s => { s.style.animation = 'none'; });
  function frame() {
    if (audioViz.hidden || eq.style.display === 'none' || !vizCanvas.hidden) { eqRaf = 0; return; }
    eqRaf = requestAnimationFrame(frame);
    if (player.paused) return;
    try { analyser.getByteFrequencyData(freq); } catch (e) { return; }
    for (let i = 0; i < N; i++) {
      const [lo, hi] = bands[i];
      let sum = 0, peak = 0;
      for (let k = lo; k <= hi; k++) { const b = freq[k]; sum += b; if (b > peak) peak = b; }
      const v = Math.sqrt((sum / (hi - lo + 1) * 0.5 + peak * 0.5) / 255);
      bandPeak[i] = Math.max(v, bandPeak[i] * 0.9985, 0.35);
      const t = Math.min(1, (v / bandPeak[i]) * 0.95);
      sm[i] += (t - sm[i]) * (t > sm[i] ? 0.62 : 0.16);
      spans[i].style.height = (14 + sm[i] * 86) + '%';
    }
  }
  eqRaf = requestAnimationFrame(frame);
}
async function updateAudioViz() {
  stopViz();
  $('eq').style.display = '';
  audioCover.hidden = true;
  audioViz.classList.remove('viz-live', 'viz-s', 'viz-m', 'viz-l');
  const vizSize = (window.bplusPrefs && window.bplusPrefs.vizSize) || 'small';
  audioViz.classList.add(vizSize === 'large' ? 'viz-l' : vizSize === 'medium' ? 'viz-m' : 'viz-s');
  if (!player.getAttribute('src') || player.videoWidth > 0) { audioViz.hidden = true; return; }
  const item = playlist[current];
  if (!item) { audioViz.hidden = true; return; }
  audioViz.hidden = false;
  const style = (window.bplusPrefs && window.bplusPrefs.vizStyle) || 'cover';
  if (style === 'cover') {
    $('viz-box').hidden = true;
    startCoverEq();
    try {
      const cover = await window.bplus.coverExtract(item.path);
      if (cover && !audioViz.hidden && playlist[current] === item) { audioCover.src = cover; audioCover.hidden = false; }
    } catch {}
  } else {
    $('viz-box').hidden = false;
    stopCoverEq();
    $('eq').style.display = 'none';
    audioViz.classList.add('viz-live');
    startViz(style);
  }
}
window.bplusUpdateViz = updateAudioViz;
player.addEventListener('loadedmetadata', updateAudioViz);
player.addEventListener('play', () => audioViz.classList.remove('paused'));
player.addEventListener('pause', () => audioViz.classList.add('paused'));

/* ---------- Repeat + shuffle (playlist panel) ---------- */
let repeatMode = localStorage.getItem('bplus-repeat') || (window.bplusPrefs && window.bplusPrefs.loop ? 'one' : 'off');
let shuffleOn = localStorage.getItem('bplus-shuffle') === '1';
function syncRepeatShuffleUI() {
  const b = $('pl-repeat');
  b.classList.toggle('on', repeatMode !== 'off');
  b.querySelector('.rep-one').hidden = repeatMode !== 'one';
  b.title = L('تكرار: ', 'Repeat: ') + (repeatMode === 'off' ? L('إيقاف', 'Off') : repeatMode === 'all' ? L('الكل', 'All') : L('واحد', 'One'));
  $('pl-shuffle').classList.toggle('on', shuffleOn);
  $('pl-shuffle').title = shuffleOn ? L('عشوائي: يعمل', 'Shuffle: on') : L('تشغيل عشوائي', 'Shuffle');
  player.loop = repeatMode === 'one';
  mirrorLoopPref();
}
window.bplusSetLoop = (on) => { repeatMode = on ? 'one' : 'off'; localStorage.setItem('bplus-repeat', repeatMode); syncRepeatShuffleUI(); };
/* The panel button is the single source: mirror it into the Settings pref without re-applying. */
function mirrorLoopPref() { const p = window.bplusPrefs; if (!p) return; const on = repeatMode === 'one'; if (p.loop !== on) { p.loop = on; window.__ll = on; try { localStorage.setItem('bplus-prefs', JSON.stringify(p)); } catch (_) {} } }
function nextIndex() {
  if (shuffleOn && playlist.length > 1) {
    let i = current;
    while (i === current) i = Math.floor(Math.random() * playlist.length);
    return i;
  }
  return current + 1;
}
$('pl-repeat').onclick = () => {
  repeatMode = repeatMode === 'off' ? 'all' : repeatMode === 'all' ? 'one' : 'off';
  localStorage.setItem('bplus-repeat', repeatMode);
  syncRepeatShuffleUI();
  showOsd(L('التكرار: ', 'Repeat: ') + (repeatMode === 'off' ? L('إيقاف', 'Off') : repeatMode === 'all' ? L('الكل', 'All') : L('واحد', 'One')));
};
$('pl-sort').onclick = (ev) => {
  ev.stopPropagation();
  const P = window.BPLUS_SETTINGS.prefs;
  showPop(menuPop, $('pl-sort'), (c) => {
    popHead(c, L('ترتيب القائمة', 'Sort playlist'));
    [['name', L('الاسم', 'Name'), 'm-text'], ['date', L('تاريخ التعديل', 'Date modified'), 'm-cal'], ['size', L('الحجم', 'Size'), 'm-size'], ['type', L('النوع', 'Type'), 'm-tag']].forEach(([k, label, ic]) => {
      popItem(c, label, null, () => { P.sortBy = k; window.BPLUS_SETTINGS.save(); sortPlaylist(); }, { checkable: true, checked: P.sortBy === k, icon: ic });
    });
    popSep(c);
    popItem(c, L('تصاعدي', 'Ascending'), null, () => { P.sortDir = 1; window.BPLUS_SETTINGS.save(); sortPlaylist(); }, { checkable: true, checked: P.sortDir !== -1, icon: 'm-up' });
    popItem(c, L('تنازلي', 'Descending'), null, () => { P.sortDir = -1; window.BPLUS_SETTINGS.save(); sortPlaylist(); }, { checkable: true, checked: P.sortDir === -1, icon: 'm-down' });
    popSep(c);
    popItem(c, L('عكس الترتيب', 'Reverse order'), null, () => { const cur = playlist[current], sel = playlist[plSel]; playlist.reverse(); current = playlist.indexOf(cur); plSel = playlist.indexOf(sel); renderPlaylist(); }, { icon: 'm-swap' });
    popItem(c, L('خلط الترتيب', 'Shuffle order'), null, () => { const cur = playlist[current], sel = playlist[plSel]; for (let i = playlist.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [playlist[i], playlist[j]] = [playlist[j], playlist[i]]; } current = playlist.indexOf(cur); plSel = playlist.indexOf(sel); renderPlaylist(); }, { icon: 'm-shuf' });
  });
};
$('pl-shuffle').onclick = () => {
  shuffleOn = !shuffleOn;
  localStorage.setItem('bplus-shuffle', shuffleOn ? '1' : '0');
  syncRepeatShuffleUI();
  showOsd(shuffleOn ? L('تشغيل عشوائي', 'Shuffle on') : L('تشغيل بالترتيب', 'Playing in order'));
};
syncRepeatShuffleUI();

/* ---------- Playback UI ---------- */

function setPlayingUI(playing) {
  bPlay.querySelector('.ic-play').style.display = playing ? 'none' : '';
  bPlay.querySelector('.ic-pause').style.display = playing ? '' : 'none';
  const bpPlay = bigPlay.querySelector('.bp-play');
  const bpPause = bigPlay.querySelector('.bp-pause');
  clearTimeout(setPlayingUI._t);
  if (playing) {
    bpPlay.style.display = 'none'; bpPause.style.display = '';
    bigPlay.classList.remove('bp-fade');
    bigPlay.hidden = !player.src;
    setPlayingUI._t = setTimeout(() => bigPlay.classList.add('bp-fade'), 550);
  } else {
    bpPause.style.display = 'none'; bpPlay.style.display = '';
    bigPlay.classList.remove('bp-fade');
    bigPlay.hidden = !player.src;
  }
}

function updateSeekUI() {
  const pct = isFinite(player.duration) && player.duration > 0 ? (player.currentTime / player.duration) * 100 : 0;
  if (!seeking) {
    seekFill.style.width = pct + '%';
    seekThumb.style.left = pct + '%';
    if (isFinite(player.duration)) seek.value = Math.round((player.currentTime / player.duration) * 1000);
  }
  tCur.textContent = fmt(player.currentTime);
}

player.addEventListener('play', () => setPlayingUI(true));
player.addEventListener('pause', () => setPlayingUI(false));
/* Shut down the computer after the current file. Off by default and reset whenever another file loads. */
let offArmed=false,offTimer=0;
const offBtn=$('b-off'),offDlg=$('off-dlg');
function setOffArmed(v){offArmed=!!v;if(window.BPLUS_X)BPLUS_X.refreshBtn();else offBtn.classList.toggle('armed',offArmed);if(window.BPLUS_X)return;offBtn.title=offArmed?L('إيقاف الكمبيوتر بعد هذا الفيديو: مفعّل','Shutdown after this video: on'):L('إيقاف الكمبيوتر بعد انتهاء هذا الفيديو','Shut down computer after this video');}
function cancelOff(){clearInterval(offTimer);offTimer=0;offDlg.hidden=true;}
function startOffCountdown(){
  let n=30;offDlg.hidden=false;
  $('off-t').textContent=L('سيتم إيقاف الكمبيوتر خلال','Shutting down the computer in');
  $('off-cancel').textContent=L('إلغاء','Cancel');
  const tick=()=>{$('off-n').textContent=n;if(n<=0){cancelOff();if(window.bplus.shutdown)window.bplus.shutdown().then(ok=>{if(ok===false)showOsd(L('تعذر إيقاف تشغيل الجهاز','Could not shut down the computer'))}).catch(()=>showOsd(L('تعذر إيقاف تشغيل الجهاز','Could not shut down the computer')));return;}n--;};
  tick();offTimer=setInterval(tick,1000);
}
offBtn.addEventListener('click',(ev)=>{if(window.BPLUS_X){ev.stopPropagation();BPLUS_X.openSleep();return}setOffArmed(!offArmed);showOsd(offArmed?L('سيتم إيقاف الكمبيوتر بعد هذا الفيديو','Shutdown after this video: on'):L('تم إلغاء إيقاف الكمبيوتر','Shutdown after this video: off'));});
$('off-cancel').addEventListener('click',()=>{cancelOff();if(window.BPLUS_X)BPLUS_X.clear();setOffArmed(false);showOsd(L('تم إلغاء إيقاف الكمبيوتر','Shutdown after this video: off'));});
document.addEventListener('keydown',e=>{if(!offDlg.hidden&&e.key==='Escape'){e.stopPropagation();$('off-cancel').click();}},true);
setOffArmed(false);
player.addEventListener('ended', () => {
  if (window.BPLUS_X ? BPLUS_X.endCheck() : offArmed) { startOffCountdown(); return; }
  if (repeatMode === 'one') return; /* native loop replays */
  if (repeatMode === 'all') { const i = nextIndex(); playAt(i < playlist.length ? i : 0); return; } // also covers shuffle with a single file
  if (window.bplusPrefs?.autoNext !== false) next();
});
player.addEventListener('timeupdate', updateSeekUI);

/* Collect fast relative jumps before asking the decoder to seek. Preserve the
   user's net distance; an absolute scrub supersedes an older pending jump. */
let queuedSeek = null, seekTimer = 0, seekBurstAt = 0;
function clearQueuedSeek() {
  clearTimeout(seekTimer);
  seekTimer = 0; queuedSeek = null; seekBurstAt = 0;
}
function flushQueuedSeek() {
  if (queuedSeek === null) return;
  if (player.seeking && performance.now() - seekBurstAt < 450) {
    seekTimer = setTimeout(flushQueuedSeek, 35);
    return;
  }
  const to = queuedSeek;
  clearQueuedSeek();
  if (Number.isFinite(player.duration) && player.duration > 0 && Math.abs(player.currentTime - to) > 0.005) {
    suspendSeekPreview();
    player.currentTime = to;
  }
}
function queuePlaybackSeek(value, relative = false) {
  const duration = player.duration;
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(value)) return;
  const now = performance.now();
  if (queuedSeek === null) seekBurstAt = now;
  const origin = queuedSeek ?? player.currentTime;
  queuedSeek = Math.max(0, Math.min(duration, relative ? origin + value : value));
  clearTimeout(seekTimer);
  if (relative) seekTimer = setTimeout(flushQueuedSeek, Math.min(65, Math.max(0, 155 - (now - seekBurstAt))));
  else flushQueuedSeek();
}
for (const ev of ['emptied', 'loadstart', 'error']) player.addEventListener(ev, () => { seeking = false; pointerScrubbing = false; clearQueuedSeek(); });

/* ---------- Seek hover thumbnail (video only, offline) ---------- */
const seekTip = $('seek-tip');
const tipCanvas = $('seek-tip-canvas');
const tipCtx = tipCanvas.getContext('2d');
const tipTime = seekTip.querySelector('.tip-time');
const thumbVideo = document.createElement('video');
thumbVideo.muted = true; thumbVideo.preload = 'auto'; thumbVideo.style.display = 'none';
document.body.append(thumbVideo);
let lastThumbSeek = 0, tipTimer = 0, tipPending = -1, thumbSrc = '', thumbIdle = 0, thumbBusy = false, thumbQueued = -1;
thumbVideo.preload = 'metadata';
function thumbWantedSrc() { return player.videoWidth > 0 ? (player.currentSrc || player.getAttribute('src') || '') : ''; }
function thumbAttach() {
  clearTimeout(thumbIdle);
  const src = thumbWantedSrc();
  if (!src) return false;
  if (thumbSrc !== src) { thumbSrc = src; thumbBusy = false; thumbQueued = -1; thumbVideo.src = src; }
  return true;
}
// free the second decoder shortly after the mouse leaves the bar
function thumbDetach() {
  clearTimeout(thumbIdle);
  thumbIdle = setTimeout(() => { thumbSrc = ''; thumbBusy = false; thumbQueued = -1; thumbVideo.removeAttribute('src'); thumbVideo.load(); }, 1500);
}
player.addEventListener('loadedmetadata', () => { thumbSrc = ''; thumbVideo.removeAttribute('src'); thumbVideo.load(); hideSeekTip(); });
function hideSeekTip() { seekTip.hidden = true; tipPending = -1; thumbQueued = -1; clearTimeout(tipTimer); }
function suspendSeekPreview() {
  hideSeekTip();
  clearTimeout(thumbIdle);
  if (!thumbSrc) return;
  thumbSrc = ''; thumbBusy = false;
  thumbVideo.removeAttribute('src'); thumbVideo.load();
}
let pointerScrubbing = false;
seek.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  pointerScrubbing = true;
  clearQueuedSeek();
  suspendSeekPreview();
});
player.addEventListener('seeking', suspendSeekPreview);

function thumbSeekTo(t) {
  if (thumbBusy) { thumbQueued = t; return; }   // never stack seeks on the second decoder
  thumbBusy = true;
  try { thumbVideo.currentTime = t; } catch (e2) { thumbBusy = false; }
}
seek.addEventListener('mousemove', (e) => {
  const dragging = pointerScrubbing || (e.buttons & 1) === 1;   // never decode while the thumb is being dragged
  if (player.seeking || queuedSeek !== null || !window.bplusPrefs || !window.bplusPrefs.thumbPreview || player.videoWidth === 0 || !isFinite(player.duration) || (!dragging && !thumbAttach())) { hideSeekTip(); return; }
  const r = seek.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  tipPending = frac * player.duration;
  const x = Math.min(r.width - 86, Math.max(86, frac * r.width));
  seekTip.style.left = x + 'px';
  seekTip.hidden = false;
  tipTime.textContent = fmt(tipPending) + ' / ' + fmt(player.duration);
  clearTimeout(tipTimer);
  if (dragging) { tipCanvas.style.visibility = 'hidden'; thumbQueued = -1; return; }
  // decode only when the pointer rests, and at most one preview seek per 600 ms
  tipTimer = setTimeout(() => { if (pointerScrubbing || seeking || player.seeking || tipPending < 0) return; lastThumbSeek = Date.now(); thumbSeekTo(tipPending); }, Math.max(350, 600 - (Date.now() - lastThumbSeek)));
});
thumbVideo.addEventListener('seeked', () => {
  thumbBusy = false;
  if (seekTip.hidden || tipPending < 0) { thumbQueued = -1; return; }
  const vw = thumbVideo.videoWidth, vh = thumbVideo.videoHeight;
  if (vw && vh) {
    const scale = Math.max(tipCanvas.width / vw, tipCanvas.height / vh);
    const dw = vw * scale, dh = vh * scale;
    tipCanvas.style.visibility = 'visible';
    tipCtx.drawImage(thumbVideo, (tipCanvas.width - dw) / 2, (tipCanvas.height - dh) / 2, dw, dh);
  }
  if (thumbQueued >= 0) { const q = thumbQueued; thumbQueued = -1; thumbSeekTo(q); }
});
thumbVideo.addEventListener('error', () => { thumbBusy = false; thumbQueued = -1; });
seek.addEventListener('mouseleave', () => { hideSeekTip(); thumbDetach(); });
player.addEventListener('durationchange', () => { tDur.textContent = fmt(player.duration); updateSeekUI(); });
player.addEventListener('progress', () => {
  try {
    if (player.buffered.length && isFinite(player.duration) && player.duration > 0) {
      seekBuffer.style.width = (player.buffered.end(player.buffered.length - 1) / player.duration) * 100 + '%';
    }
  } catch (_) {}
});
player.addEventListener('error', () => {
  if (player.error && playlist[current]) showOsd(L('تعذر تشغيل الملف: ', 'Could not play: ') + iso(playlist[current].name));
});

seek.addEventListener('input', () => {
  seeking = true;
  const pct = seek.value / 10;
  seekFill.style.width = pct + '%';
  seekThumb.style.left = pct + '%';
});
function commitSeek() {
  pointerScrubbing = false;
  if (!seeking) return;  // Pointer release and the range's change event can both fire.
  seeking = false;
  queuePlaybackSeek((seek.value / 1000) * player.duration);
}
seek.addEventListener('change', commitSeek);
/* Release outside the window and focus loss still commit the pending value. */
['pointerup', 'pointercancel'].forEach((ev) => window.addEventListener(ev, commitSeek, true));
window.addEventListener('blur', commitSeek);
seek.addEventListener('blur', commitSeek);

function saveVol() { try { localStorage.setItem('bplus-vol', String(vol.value)); localStorage.setItem('bplus-muted', player.muted ? '1' : '0'); } catch (_) {} }
function updateVolUI() {
  volFill.style.width = (vol.value / 2) + '%';
  volNum.textContent = vol.value;
  const muted = player.muted || vol.value === '0';
  bMute.querySelector('.ic-vol').style.display = muted ? 'none' : '';
  bMute.querySelector('.ic-muted').style.display = muted ? '' : 'none';
}

vol.addEventListener('input', () => {
  showOsd(L('الصوت ', 'Volume ') + iso(vol.value + '%'));
  const v = +vol.value;
  player.volume = Math.min(v, 100) / 100;
  player.muted = v === 0;
  window.bplusVolumeBoost = v > 100 ? v / 100 : 1;
  saveVol();
  if (window.BPLUS_SETTINGS) { if (v > 100) window.BPLUS_SETTINGS.audio(); if (window.BPLUS_SETTINGS.applyAudio) window.BPLUS_SETTINGS.applyAudio(); }
  updateVolUI();
});

/* Mouse wheel over the video area adjusts volume. */
$('video-wrap').addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!e.deltaY) return;
  const up = e.deltaY < 0;
  if (up && player.muted) player.muted = false;
  vol.value = Math.min(200, Math.max(0, +vol.value + (up ? 5 : -5)));
  vol.dispatchEvent(new Event('input'));
}, { passive: false });

bMute.onclick = () => { player.muted = !player.muted; saveVol(); updateVolUI(); };
bPlay.onclick = togglePlay;
bigPlay.onclick = togglePlay;
$('b-next').onclick = next;
$('b-prev').onclick = prev;
$('b-stop').onclick = () => { playbackSerial++;window.bplus.cancelPreparation();prep.hidden=true;audioViz.hidden=true;player.pause(); clearQueuedSeek(); player.currentTime = 0; updateSeekUI(); };
function openSubDlg() {
  const it = playlist[current], pth = it && typeof it.path === 'string' ? it.path : '';
  const i = Math.max(pth.lastIndexOf('/'), pth.lastIndexOf('\\'));
  let dir = i > 0 ? pth.slice(0, i) : undefined;
  if (dir && /^[A-Za-z]:$/.test(dir)) dir += '\\';
  return window.bplus.openSubtitleDialog(dir,window.bplusPrefs?.subEnc||'auto');
}
bSubVis.addEventListener('contextmenu', (e) => {
  e.preventDefault(); e.stopPropagation();
  showPop(ctxMenu, bSubVis, (c) => {
    popItem(c, L('فتح ملف ترجمة...', 'Open subtitle...'), null, () => openSubDlg(), { icon: 'm-sub' });
    popItem(c, L('البحث عن ترجمة', 'Search for subtitle'), null, searchSubtitle, { icon: 'm-text' });
  });
  // sit directly on the top edge of the control bar, no gap, right edge lined up with the other bottom panels
  const cb = $('controls').getBoundingClientRect(), a = $('b-av').getBoundingClientRect(), w = ctxMenu.offsetWidth, h = ctxMenu.offsetHeight;
  ctxMenu.style.top = Math.max(4, cb.top - h) + 'px';
  ctxMenu.style.left = Math.max(4, Math.min(innerWidth - w - 4, a.right - w)) + 'px';
  { const bb = bSubVis.getBoundingClientRect(), L0 = parseFloat(ctxMenu.style.left); ctxMenu.style.setProperty('--ax', Math.max(14, Math.min(w - 14, bb.left + bb.width / 2 - L0)) + 'px'); ctxMenu.classList.add('ptr'); }
});
async function searchSubtitle() {
  // "Search" always searches. It never reloads the subtitle found next to the file (that was forced on him even when it was wrong or one was already open). Use "Open subtitle..." or the CC click to load a file.
  const item = playlist[current];
  if (!item) { showOsd(L('شغّل ملفًا أولًا', 'Play a file first')); return; }
  await window.bplus.webSearchSubtitle(item.name);
  showOsd(L('فُتح البحث عن ترجمة في المتصفح', 'Opened a subtitle search in the browser'));
}
bSubVis.onclick = async () => {
  if (player.textTracks.length || (window.BPLUS_IMGSUB && window.BPLUS_IMGSUB.active)) { toggleSubtitleVisible(); return; }
  const item = playlist[current];
  if (!item) { showOsd(L('شغّل ملفًا أولًا', 'Play a file first')); return; }
  const found = await window.bplus.findSubtitle(item.path,window.bplusPrefs?.subEnc||'auto');
  if (found) { setSubtitle(found); return; }
  openSubDlg();
};
$('b-snap').onclick = takeSnapshot;
$('b-pl').onclick = () => togglePlaylist();
$('tb-pin').onclick = async () => {
  const P = window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.prefs;
  const on = await window.bplus.setAlwaysOnTop(!(P && P.alwaysOnTop));
  if (P) { P.alwaysOnTop = on; window.BPLUS_SETTINGS.save(); }
  $('tb-pin').classList.toggle('on', on);
};
$('tb-open').onclick = () => window.bplus.openFiles();
$('tb-recent').onclick = (ev) => { ev.stopPropagation(); if (window.BPLUS_RECENT) window.BPLUS_RECENT.menu($('tb-recent')); };
{
  // hover: open the recent list under the button, close it when the mouse leaves both
  let tOpen = 0, tClose = 0, viaHover = false;
  const btn = $('tb-recent');
  const closeSoon = () => { clearTimeout(tOpen); clearTimeout(tClose); tClose = setTimeout(() => { if (viaHover) { hidePops(); viaHover = false; } }, 260); };
  btn.addEventListener('mouseenter', () => { clearTimeout(tClose); clearTimeout(tOpen); if (!menuPop.hidden) return; tOpen = setTimeout(() => { if (window.BPLUS_RECENT) { viaHover = true; window.BPLUS_RECENT.menu(btn); } }, 150); });
  btn.addEventListener('mouseleave', closeSoon);
  menuPop.addEventListener('mouseenter', () => clearTimeout(tClose));
  menuPop.addEventListener('mouseleave', closeSoon);
  btn.addEventListener('click', () => { viaHover = false; });
}
$('pl-add').onclick = () => window.bplus.openFiles();
$('pl-clear').onclick = () => { playbackSerial++;window.bplus.cancelPreparation();prep.hidden=true;audioViz.hidden=true;savePosition();activeResumeKey=null;playlist = []; current = -1; player.removeAttribute('src'); player.load(); setPlayingUI(false); showIdle(); renderPlaylist(); };

player.addEventListener('click', togglePlay);
player.addEventListener('dblclick',()=>{if(!player.getAttribute('src'))window.bplus.openFiles();else if(window.BPLUS_X)BPLUS_X.dbl();else toggleFullscreen()});
dropHint.style.pointerEvents='none';
$('video-wrap').addEventListener('dblclick',e=>{if(e.target!==player&&!player.getAttribute('src'))window.bplus.openFiles()});

/* ---------- Popover menus ---------- */

function popItem(container, label, shortcut, fn, opts = {}) {
  const d = document.createElement('div');
  d.className = 'pop-item' + (opts.checked ? ' check' : '');
  if (opts.checkable) {
    const ck = document.createElement('span');
    ck.className = 'ck'; ck.textContent = opts.checked ? '✓' : '';
    d.appendChild(ck);
  }
  if (opts.icon) {
    const ic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ic.setAttribute('data-ic', opts.icon); ic.setAttribute('class', 'pop-ic');
    d.appendChild(ic); BPLUS_ICONS.hydrate(d);
  }
  const l = document.createElement('span');
  if (/[\u0600-\u06FF]/.test(label) && /[A-Za-z]/.test(label)) {
    // Latin words inside Arabic text (e.g. B+) keep their own direction
    label.split(/([A-Za-z][A-Za-z0-9+.\-]*)/).forEach((part) => {
      if (/^[A-Za-z]/.test(part)) { const b = document.createElement('span'); b.textContent = part; b.style.cssText = 'direction:ltr;unicode-bidi:isolate;display:inline-block'; l.appendChild(b); }
      else if (part) l.appendChild(document.createTextNode(part));
    });
  } else l.textContent = label;
  d.appendChild(l);
  if (shortcut) {
    const sc = document.createElement('span');
    sc.className = 'sc'; sc.textContent = shortcut;
    d.appendChild(sc);
  }
  d.onclick = (ev) => { ev.stopPropagation(); hidePops(); fn(); };
  container.appendChild(d);
  return d;
}

function popSep(container) {
  const hr = document.createElement('hr');
  hr.className = 'pop-sep';
  container.appendChild(hr);
}


/* ---------- Recent files: hover submenu ---------- */
const recentSub = $('recent-sub');
let subOpenT = 0, subCloseT = 0, subItem = null, subGen = 0;
function closeRecentSub(now) {
  clearTimeout(subOpenT); clearTimeout(subCloseT); subGen++;
  const go = () => { recentSub.hidden = true; recentSub.replaceChildren(); if (subItem) subItem.classList.remove('sub-open'); subItem = null; };
  if (now) go(); else subCloseT = setTimeout(go, 220);
}
async function openRecentSub(item, kind) {
  clearTimeout(subCloseT); clearTimeout(subOpenT);
  const gen = ++subGen;
  const box = document.createElement('div');
  recentSub.dir = document.documentElement.dir === 'ltr' ? 'ltr' : 'rtl';
  if (kind === 'lib') libFill(box); else if (window.BPLUS_RECENT) await window.BPLUS_RECENT.fill(box);
  if (gen !== subGen || menuPop.hidden) return;
  recentSub.replaceChildren(...box.childNodes);
  if (subItem && subItem !== item) subItem.classList.remove('sub-open');
  subItem = item; item.classList.add('sub-open');
  recentSub.hidden = false;
  const mr = menuPop.getBoundingClientRect(), ir = item.getBoundingClientRect();
  const w = recentSub.offsetWidth, h = recentSub.offsetHeight;
  const rtl = recentSub.dir === 'rtl';
  let x = rtl ? mr.left - w + 3 : mr.right - 3;
  if (x < 4) x = mr.right - 3;
  if (x + w > innerWidth - 4) x = Math.max(4, mr.left - w + 3);
  let y = Math.min(ir.top - 5, innerHeight - h - 8);
  recentSub.style.left = x + 'px'; recentSub.style.top = Math.max(4, y) + 'px';
}
recentSub.addEventListener('mouseenter', () => { clearTimeout(subCloseT); });
recentSub.addEventListener('mouseleave', () => closeRecentSub(false));

function popHead(container, text) {
  const d = document.createElement('div');
  d.className = 'pop-head';
  d.textContent = text;
  container.appendChild(d);
}

function showPop(container, anchor, buildFn) {
  hidePops();
  container.innerHTML = ''; container.classList.remove('ptr');
  container.dir = document.documentElement.dir === 'ltr' ? 'ltr' : 'rtl';
  buildFn(container);
  container.hidden = false;
  container.style.maxHeight = ''; container.style.overflowY = '';
  if (container.offsetHeight > innerHeight - 8) { container.style.maxHeight = (innerHeight - 8) + 'px'; container.style.overflowY = 'auto'; } // tall menus scroll instead of running off the window
  const r = anchor.getBoundingClientRect();
  const mw = container.offsetWidth, mh = container.offsetHeight;
  let x = document.dir === 'rtl' ? r.right - mw : r.left;
  let y = r.bottom + 2;
  if (y + mh > innerHeight - 8) y = r.top - mh - 2;
  container.style.left = Math.max(4, Math.min(x, innerWidth - mw - 4)) + 'px';
  container.style.top = Math.max(4, y) + 'px';
}

function hidePops() {
  closeRecentSub(true);
  if (window.BPLUS_X && BPLUS_X.closeList) BPLUS_X.closeList();
  menuPop.hidden = true;
  ctxMenu.hidden = true;
}

$('tb-menu').onclick = (ev) => {
  ev.stopPropagation();
  showPop(menuPop, $('tb-menu'), (c) => {
    popItem(c, L('فتح ملف...', 'Open file...'), 'Ctrl+O', () => window.bplus.openFiles(), { icon: 'm-file' });
    popItem(c, L('فتح مجلد...', 'Open folder...'), 'Ctrl+Shift+O', () => window.bplus.openFolder(), { icon: 'm-folder' });
    const ri = popItem(c, L('الملفات الحديثة', 'Recent files'), null, () => {}, { icon: 'recent' });
    const ar = document.createElement('span'); ar.className = 'sub-arrow'; ar.textContent = document.documentElement.dir === 'ltr' ? '\u25B8' : '\u25C2'; ri.appendChild(ar);
    ri.onclick = (ev) => { ev.stopPropagation(); openRecentSub(ri); };
    ri.onmouseenter = () => { clearTimeout(subCloseT); clearTimeout(subOpenT); subOpenT = setTimeout(() => openRecentSub(ri), 90); };
    const li = popItem(c, L('المكتبات', 'Libraries'), null, () => {}, { icon: 'm-list' });
    const ar2 = document.createElement('span'); ar2.className = 'sub-arrow'; ar2.textContent = ar.textContent; li.appendChild(ar2);
    li.onclick = (ev) => { ev.stopPropagation(); openRecentSub(li, 'lib'); };
    li.onmouseenter = () => { clearTimeout(subCloseT); clearTimeout(subOpenT); subOpenT = setTimeout(() => openRecentSub(li, 'lib'), 90); };
    c.onmouseover = (ev) => { const it = ev.target.closest && ev.target.closest('.pop-item'); if (it && it !== ri && it !== li && subItem) closeRecentSub(false); else if (it && it !== ri && it !== li) clearTimeout(subOpenT); };
    popSep(c);
    if (window.BPLUS_X) BPLUS_X.menuItems(c);
    popItem(c, L('تحميل ملف ترجمة...', 'Load subtitles...'), 'Ctrl+L', () => openSubDlg(), { icon: 'm-sub' });
    popItem(c, L('إظهار / إخفاء الترجمة', 'Show / hide subtitles'), 'Ctrl+T', toggleSubtitleVisible, { icon: 'm-eye' });
    popSep(c);
    popItem(c, L('قائمة التشغيل', 'Playlist'), 'Ctrl+P', () => togglePlaylist(), { icon: 'm-list' });
    popItem(c, L('ملء الشاشة', 'Fullscreen'), kh('shortcutFsCycle','Enter'), toggleFullscreen, { icon: 'm-full' });
    popItem(c, L('ملء الشاشة بدون قوائم', 'Clean fullscreen'), '\u2066' + kh('shortcutFsCycle','Enter') + ' ×2\u2069', togglePureFullscreen, { icon: 'm-clean' });
    popSep(c);
    popItem(c, L('الإعدادات', 'Settings'), null, () => window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.open(), { icon: 'm-gear' });
    popItem(c, L('حول B+', 'About B+'), null, () => window.dispatchEvent(new Event('bplus-about')), { icon: 'm-info' });
    popItem(c, L('خروج', 'Exit'), null, () => window.bplus.winClose(), { icon: 'm-exit' });
  });
};

$('b-set').onclick = (ev) => {
  ev.stopPropagation();
  showPop(menuPop, $('b-set'), (c) => {
    popHead(c, L('سرعة التشغيل', 'Playback speed'));
    RATES.forEach((r, i) => {
      popItem(c, r + '×', null, () => { setRate(i); showOsd(L('السرعة ', 'Speed ') + r + '×'); },
        { checkable: true, checked: i === rateIdx });
    });
    popSep(c);
    popItem(c, L('حول B+', 'About B+'), null, () => window.dispatchEvent(new Event('bplus-about')), { icon: 'm-info' });
  });
};

$('video-wrap').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  showPop(ctxMenu, { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, (c) => {
    popItem(c, L('تشغيل / إيقاف مؤقت', 'Play / pause'), kh('shortcutPlay','Space'), togglePlay, { icon: 'm-play' });
    popItem(c, L('التالي', 'Next'), 'PgDn', next, { icon: 'm-next' });
    popItem(c, L('السابق', 'Previous'), 'PgUp', prev, { icon: 'm-prev' });
    popSep(c);
    popItem(c, L('فتح ملف...', 'Open file...'), 'Ctrl+O', () => window.bplus.openFiles(), { icon: 'm-file' });
    if (window.BPLUS_X) BPLUS_X.menuItems(c);
    popItem(c, L('تحميل ترجمة...', 'Load subtitles...'), 'Ctrl+L', () => openSubDlg(), { icon: 'm-sub' });
    popItem(c, L('لقطة شاشة', 'Snapshot'), null, takeSnapshot, { icon: 'm-cam' });
    popSep(c);
    popItem(c, L('قائمة التشغيل', 'Playlist'), null, () => togglePlaylist(), { icon: 'm-list' });
    popItem(c, L('ملء الشاشة', 'Fullscreen'), kh('shortcutFsCycle','Enter'), toggleFullscreen, { icon: 'm-full' });
    popItem(c, L('ملء الشاشة بدون قوائم', 'Clean fullscreen'), '\u2066' + kh('shortcutFsCycle','Enter') + ' ×2\u2069', togglePureFullscreen, { icon: 'm-clean' });
    popSep(c);
    popItem(c, L('الإعدادات', 'Settings'), null, () => window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.open(), { icon: 'm-gear' });
  });
});
document.addEventListener('click', hidePops);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (!menuPop.hidden || !ctxMenu.hidden)) { if (document.getElementById('x-list')) return; /* its own handler closes just the submenu first */ e.stopPropagation(); e.preventDefault(); if (!recentSub.hidden) closeRecentSub(true); else hidePops(); } }, true); // Esc closes any open menu
window.addEventListener('blur', () => hidePops());
window.addEventListener('resize', () => hidePops());

/* ---------- Window controls ---------- */
$('tb-purefs').onclick = togglePureFullscreen;
$('win-min').onclick = () => window.bplus.winMin();
$('win-max').onclick = () => window.bplus.winMaxToggle();
$('win-close').onclick = () => window.bplus.winClose();

/* ---------- Keyboard ---------- */
document.addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  if (tag === 'SELECT' || (tag === 'INPUT' && e.target.type !== 'range')) return;
  if (document.querySelector('.settings-overlay:not([hidden])')) return;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && e.key.toLowerCase() === 'o' && e.shiftKey) { e.preventDefault(); window.bplus.openFolder(); return; }
  if (ctrl && e.key.toLowerCase() === 'o') { e.preventDefault(); window.bplus.openFiles(); return; }
  if (ctrl && e.key.toLowerCase() === 'l') { e.preventDefault(); openSubDlg(); return; }
  if (ctrl && e.key.toLowerCase() === 't') { e.preventDefault(); toggleSubtitleVisible(); return; }
  if (ctrl && e.key.toLowerCase() === 'p') { e.preventDefault(); togglePlaylist(); return; }
  if (e.key === 'Delete' && plSel >= 0 && playlist[plSel] && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) { e.preventDefault(); if (e.shiftKey) trashAt(plSel); else removeAt(plSel); return; }
  if (ctrl && e.key === 'ArrowUp') { e.preventDefault(); stepRate(1); return; }
  if (ctrl && e.key === 'ArrowDown') { e.preventDefault(); stepRate(-1); return; }
  if (e.key === 'F11') { e.preventDefault(); toggleFullscreen(); return; }
  if (window.BPLUS_SETTINGS) return;
  if (e.key === 'PageDown') { next(); return; }
  if (e.key === 'PageUp') { prev(); return; }
  if (tag === 'INPUT') return;
  switch (e.key) {
    case ' ': e.preventDefault(); togglePlay(); break;
    case 'ArrowRight': e.preventDefault(); queuePlaybackSeek(window.bplusPrefs?.seekStep || 5, true); showOsd(iso('+' + (window.bplusPrefs?.seekStep || 5)) + L(' ث', 's')); break;
    case 'ArrowLeft': e.preventDefault(); queuePlaybackSeek(-(window.bplusPrefs?.seekStep || 5), true); showOsd(iso('-' + (window.bplusPrefs?.seekStep || 5)) + L(' ث', 's')); break;
    case 'ArrowUp': e.preventDefault(); vol.value = Math.min(200, +vol.value + 5); vol.dispatchEvent(new Event('input')); break;
    case 'ArrowDown': e.preventDefault(); vol.value = Math.max(0, +vol.value - 5); vol.dispatchEvent(new Event('input')); break;
    case 'f': case 'F': e.shiftKey ? togglePureFullscreen() : toggleFullscreen(); break;
    case 'm': case 'M': bMute.onclick(); break;
  }
});

/* ---------- Drag and drop ---------- */
const wrap = $('video-wrap');
wrap.addEventListener('dragover', (e) => e.preventDefault());
wrap.addEventListener('drop', async (e) => {
  e.preventDefault();
  const entries = [];
  for (const f of e.dataTransfer.files) {
    const p = window.bplus.pathForFile(f);
    if (!p) continue;
    if (/\.(srt|vtt|ass|ssa|sub|smi|sami|lrc|sbv|ttml|dfxp|itt|jss|rt|mpl|mpsub|pjs|aqt|stl|vpl|idx|sup)$/i.test(p)) {
      window.bplus.readSubtitle(p,window.bplusPrefs?.subEnc||'auto').then(s => setSubtitle(s));
    } else {
      entries.push(p);
    }
  }
  if (entries.length) addWithSiblings(await window.bplus.entriesForPaths(entries));
});

/* ---------- Main-process events ---------- */
window.bplus.onPlaylistAdd(addWithSiblings);
window.bplus.onSubtitleLoad((s) => setSubtitle(s));
window.bplus.onMenuAction((a) => {
  switch (a) {
    case 'toggle': togglePlay(); break;
    case 'next': next(); break;
    case 'prev': prev(); break;
    case 'faster': stepRate(1); break;
    case 'slower': stepRate(-1); break;
    case 'subtitle-toggle': toggleSubtitleVisible(); break;
    case 'playlist-toggle': togglePlaylist(); break;
    case 'fullscreen': toggleFullscreen(); break;
  }
});
window.bplus.onSnapshotSaved((name) => showOsd(name ? L('حُفظت اللقطة: ', 'Snapshot saved: ') + iso(name) : L('أُلغي الحفظ', 'Save canceled')));

(() => { let v = parseInt(localStorage.getItem('bplus-vol'), 10); if (!(v >= 0 && v <= 200)) v = 80; vol.value = v; player.volume = Math.min(v, 100) / 100; window.bplusVolumeBoost = v > 100 ? v / 100 : 1; player.muted = localStorage.getItem('bplus-muted') === '1' || v === 0; if (v > 100) player.addEventListener('play', () => { if (window.BPLUS_SETTINGS) { window.BPLUS_SETTINGS.audio(); if (window.BPLUS_SETTINGS.applyAudio) window.BPLUS_SETTINGS.applyAudio(); } }, { once: true }); })();
updateVolUI();
renderPlaylist();

/* ---------- Self-test (BPLUS_TEST) ---------- */
window.bplus.onTestRun(async (entries) => {
  const results = [];
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  for (const entry of entries) {
    const r = { file: entry.name, ok: false };
    try {
      const played = new Promise((resolve) => {
        const to = setTimeout(() => resolve('timeout'), 10000);
        player.addEventListener('playing', () => { clearTimeout(to); resolve('playing'); }, { once: true });
        player.addEventListener('error', () => { clearTimeout(to); resolve('error'); }, { once: true });
      });
      player.src = entry.url;
      player.muted = true;
      await player.play().catch(() => {});
      const state = await played;
      await wait(3500);
      r.state = state;
      r.currentTime = +player.currentTime.toFixed(2);
      r.readyState = player.readyState;
      r.duration = isFinite(player.duration) ? +player.duration.toFixed(2) : null;
      r.videoWidth = player.videoWidth || 0;
      r.ok = state === 'playing' && player.currentTime > 0.5 && player.readyState >= 2 && !player.error;
      if (player.error) r.error = player.error.code;
      player.pause();
    } catch (err) { r.error = String(err); }
    results.push(r);
  }
  const sub = { ok: false };
  try {
    const vtt = srtToVtt('1\n00:00:00,500 --> 00:00:02,000\nمرحبا بالعالم\n\n2\n00:00:02,500 --> 00:00:04,000\nالسطر الثاني\n');
    sub.hasHeader = vtt.startsWith('WEBVTT');
    const url = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    const tr = document.createElement('track');
    tr.kind = 'subtitles'; tr.src = url; tr.srclang = 'ar';
    player.appendChild(tr);
    await wait(1500);
    tr.track.mode = 'hidden';
    await wait(1000);
    sub.cues = tr.track.cues ? tr.track.cues.length : 0;
    sub.ok = sub.hasHeader && sub.cues >= 2;
  } catch (err) { sub.error = String(err); }
  window.bplus.sendTestResult({ ok: results.length > 0 && results.every(r => r.ok) && sub.ok, results, sub });
});

let latestLaunchId=0;
async function receiveExternal(payload){
 const entries=Array.isArray(payload)?payload:payload.entries;
 if(!entries?.length)return;
 if(payload.id&&payload.id<=latestLaunchId){window.bplus.acknowledgeLaunch(payload.id);return;}
 latestLaunchId=payload.id||0;savePosition();
 const ex=await expandSiblings(entries);
 playlist=ex?ex.entries:entries;current=-1;renderPlaylist();
 await playAt(ex?ex.index:0,true);if(payload.id)window.bplus.acknowledgeLaunch(payload.id);
}
window.bplus.onExternalMedia(receiveExternal);
window.addEventListener('DOMContentLoaded',async()=>{try{await receiveExternal(await window.bplus.pullLaunch())}catch(e){showOsd(L('تعذر فتح الملف: ','Could not open the file: ')+iso(e.message))}
  try{if(window.BPLUS_X&&playlist.length===0)await BPLUS_X.restore();else if(window.BPLUS_X){BPLUS_X.ready=true}}catch{}
  // optional: reopen the last played file, paused, when B+ starts without a file
  try{
    if(window.bplusPrefs?.lastOpenOn&&playlist.length===0){
      const last=JSON.parse(localStorage.getItem('bplus-last')||'null');
      if(last&&last.path){const [e]=await window.bplus.entriesForPaths([last.path]);if(e&&e.size!==undefined&&playlist.length===0){playlist.push(e);renderPlaylist();playAt(0,false,true)}}
    }
  }catch{}
});


/* ---------- Toggled-on buttons use the accent color ---------- */
(function () {
  const mark = (el, on) => { if (el) el.classList.toggle('on', !!on); };
  const sync = () => {
    mark($('b-mute'), player.muted || vol.value === '0');
    mark($('b-speed'), player.playbackRate !== 1);
    mark($('b-pl'), !playlistEl.classList.contains('hidden'));
    mark($('tb-purefs'), pureFs);
    const qa = document.getElementById('quick-av');
    mark($('b-av'), qa && !qa.hidden);
  };
  setInterval(sync, 250);
  sync();
})();

/* ---------- Bottom bar: keep the centered file name clear of the time and the buttons ---------- */
function fitTitleLabel() {
  const row = $('btn-row'), lab = titleLabel, left = $('times'), right = $('b-subvis');
  if (!row || !lab) return;
  lab.classList.remove('fit-hide'); lab.style.left = ''; lab.style.maxWidth = ''; lab.style.width = '';
  const l = left.getBoundingClientRect();
  // The CC button's box is wider than its icon (a 36px button holds a 20px glyph), so the eye
  // measures the gap to the icon, not to the box. Centre the pill on the visible edges and the
  // two gaps read the same, which is what the fixed geometry alone does not give.
  const r = (right.querySelector('svg') || right).getBoundingClientRect();
  const gap = r.left - l.right - 28;                 // free room between the time and the SUB glyph
  if (gap < 48) { lab.classList.add('fit-hide'); return; }
  // The pill fills that room at 100%, short name or long; the width slider narrows it, still centred in the room.
  const w = Math.max(96, Math.round(gap * titleWidthPct() / 100));
  lab.style.width = w + 'px';
  lab.style.maxWidth = w + 'px';
  lab.style.left = ((l.right + r.left) / 2 - row.getBoundingClientRect().left) + 'px';
}
window.fitTitleBar = fitTitleLabel;
/* The pill's width as a percentage of the room it has (35% ... 100%). Kept in the same prefs store as everything else. */
function titleWidthPct() {
  const v = Number((window.bplusPrefs || {}).titleWidth);
  return Number.isFinite(v) && v > 0 ? Math.min(100, Math.max(35, Math.round(v))) : 85;
}
/* Width slider inside the pill's right-click menu: the pill narrows while you drag, and the value is saved on release. */
function popWidthSlider(container) {
  const P = window.bplusPrefs || {};
  const wrap = document.createElement('div'); wrap.className = 'pop-range';
  const head = document.createElement('div'); head.className = 'pop-range-head';
  const name = document.createElement('span'); name.textContent = L('عرض شريط العنوان', 'Title bar width');
  const val = document.createElement('output'); val.textContent = titleWidthPct() + '%';
  const inp = document.createElement('input');
  inp.type = 'range'; inp.min = '35'; inp.max = '100'; inp.step = '1'; inp.dir = 'ltr';
  inp.value = String(titleWidthPct()); inp.setAttribute('aria-label', name.textContent);
  const paint = () => inp.style.setProperty('--p', ((inp.value - 35) / 65 * 100) + '%');
  paint();
  const take = () => { P.titleWidth = Number(inp.value); val.textContent = inp.value + '%'; paint(); fitTitleLabel(); };
  inp.addEventListener('input', take);
  inp.addEventListener('change', () => { take(); if (window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.save) window.BPLUS_SETTINGS.save(); });
  // Dragging inside the popover must not count as a click outside it.
  ['pointerdown', 'mousedown', 'click'].forEach((t) => inp.addEventListener(t, (e) => e.stopPropagation()));
  head.append(name, val); wrap.append(head, inp); container.appendChild(wrap);
}
/* Right-click the bottom title pill: hide it, and right-click the empty strip to bring it back.
   Same setting as Settings > Appearance, so the two stay in sync. */
titleLabel.addEventListener('contextmenu', (ev) => {
  if (!lastTitle) return;
  ev.preventDefault(); ev.stopPropagation();
  const hidden = (window.bplusPrefs || {}).titleMode === 'hidden';
  showPop(ctxMenu, { getBoundingClientRect: () => ({ left: ev.clientX, right: ev.clientX, top: ev.clientY, bottom: ev.clientY }) }, (c) => {
    popWidthSlider(c);
    const sep = document.createElement('hr'); sep.className = 'pop-sep'; c.appendChild(sep);
    popItem(c, hidden ? L('إظهار شريط العنوان', 'Show the title bar') : L('إخفاء شريط العنوان', 'Hide the title bar'), null, () => {
      window.bplusPrefs.titleMode = hidden ? 'video' : 'hidden';
      if (window.BPLUS_SETTINGS && window.BPLUS_SETTINGS.save) window.BPLUS_SETTINGS.save();
      setTitles(lastTitle);
      showOsd(hidden ? L('تم إظهار اسم الفيديو', 'Video title shown') : L('تم إخفاء اسم الفيديو', 'Video title hidden'));
    }, { icon: hidden ? 'm-eye' : 'm-minus' });
  });
});
/* Hover on a cut-off file name: scroll it so the whole name shows, then scroll back on leave. */
(function () {
  let raf = 0, run = 0;
  const dirSign = () => (getComputedStyle(titleLabel).direction === 'rtl' ? -1 : 1);
  function glide(target, ms, done) {
    cancelAnimationFrame(raf); const from = titleLabel.scrollLeft, t0 = performance.now(), id = ++run;
    const step = (t) => {
      if (id !== run) return;
      const k = Math.min(1, (t - t0) / ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      titleLabel.scrollLeft = from + (target - from) * e;
      if (k < 1) raf = requestAnimationFrame(step); else if (done) done();
    };
    raf = requestAnimationFrame(step);
  }
  titleLabel.addEventListener('mouseenter', () => {
    const over = titleLabel.scrollWidth - titleLabel.clientWidth;
    if (over <= 1) return;
    titleLabel.classList.add('scrolling');
    glide(over * dirSign(), Math.max(900, over * 18));
  });
  titleLabel.addEventListener('mouseleave', () => {
    if (!titleLabel.classList.contains('scrolling')) return;
    glide(0, 450, () => titleLabel.classList.remove('scrolling'));
  });
})();
window.addEventListener('resize', fitTitleLabel);
new MutationObserver(fitTitleLabel).observe(titleLabel, { childList: true, characterData: true, subtree: true });
if (typeof ResizeObserver !== 'undefined') { const ro = new ResizeObserver(fitTitleLabel); ro.observe($('btn-row')); ro.observe($('times')); ro.observe($('b-subvis')); }
setTimeout(fitTitleLabel, 0);


/* ---------- Libraries: named playlists saved by the user ---------- */
/* A library is a saved snapshot of file paths. Adding a folder copies its current media list; nothing is copied on disk. */
let libs; try { libs = JSON.parse(localStorage.getItem('bplus-libs') || '[]'); if (!Array.isArray(libs)) libs = []; } catch { libs = []; }
function libSave() { try { localStorage.setItem('bplus-libs', JSON.stringify(libs)); } catch {} }
const libSlim = (e) => ({ path: e.path, name: e.name });
function libAsk(title, value) {
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.id = 'lib-ask';
    const box = document.createElement('div'); box.dir = document.documentElement.dir === 'ltr' ? 'ltr' : 'rtl';
    const h = document.createElement('div'); h.className = 'lib-ask-t'; h.textContent = title;
    const inp = document.createElement('input'); inp.type = 'text'; inp.maxLength = 60; inp.value = value || '';
    const row = document.createElement('div'); row.className = 'lib-ask-b';
    const ok = document.createElement('button'); ok.textContent = L('حفظ', 'Save'); ok.className = 'primary';
    const no = document.createElement('button'); no.textContent = L('إلغاء', 'Cancel');
    row.append(ok, no); box.append(h, inp, row); ov.append(box); document.body.append(ov);
    const done = (v) => { ov.remove(); resolve(v); };
    ok.onclick = () => { const v = inp.value.trim(); if (v) done(v); else inp.focus(); };
    no.onclick = () => done(null);
    ov.addEventListener('mousedown', (e) => { if (e.target === ov) done(null); });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') ok.onclick(); else if (e.key === 'Escape') done(null); });
    inp.addEventListener('keyup', (e) => e.stopPropagation());
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}
async function libNameFree(name, exceptId) {
  const dup = libs.find(l => l.id !== exceptId && l.name.toLowerCase() === name.toLowerCase());
  if (dup) { showOsd(L('يوجد مكتبة بنفس الاسم', 'A library with this name already exists')); return false; }
  return true;
}
async function libNew(items) {
  const name = await libAsk(L('اسم المكتبة الجديدة', 'New library name'), '');
  if (!name || !(await libNameFree(name))) return;
  libs.push({ id: 'l' + Date.now().toString(36), name, items: items || [] }); libSave();
  showOsd(L('تم حفظ المكتبة: ', 'Library saved: ') + name);
}
async function libEntries(lib) {
  const es = await window.bplus.entriesForPaths(lib.items.map(i => i.path));
  const ok = es.filter(e => e.size !== undefined || !/^[a-z]:[\\/]/i.test(e.path));
  return { ok, missing: es.length - ok.length };
}
async function libOpen(lib, replace) {
  if (!lib.items.length) { showOsd(L('المكتبة فارغة', 'This library is empty')); return; }
  const { ok, missing } = await libEntries(lib);
  if (!ok.length) { showOsd(L('ملفات المكتبة غير موجودة', 'The library files were not found')); return; }
  if (replace) $('pl-clear').onclick();
  playlistEl.classList.remove('hidden');
  addEntries(ok);
  showOsd((replace ? L('فُتحت: ', 'Opened: ') : L('أُضيفت: ', 'Added: ')) + lib.name + (missing ? L(' (ملفات ناقصة: ', ' (missing files: ') + missing + ')' : ''));
}
async function libAddPick(lib, kind) {
  const es = await window.bplus.pickMedia(kind);
  if (!es || !es.length) return;
  const have = new Set(lib.items.map(i => resumeKey(i.path)));
  const fresh = es.filter(e => !have.has(resumeKey(e.path)));
  lib.items.push(...fresh.map(libSlim)); libSave();
  showOsd(L('أُضيف إلى ', 'Added to ') + lib.name + ': ' + fresh.length + (es.length - fresh.length ? L(' (مكرر: ', ' (duplicates: ') + (es.length - fresh.length) + ')' : ''));
}
async function libDelete(lib) {
  const r = await window.bplus.confirmDialog({
    title: L('حذف المكتبة', 'Delete library'),
    message: L(`حذف المكتبة "${lib.name}"؟`, `Delete the library "${lib.name}"?`),
    detail: L('تُحذف القائمة فقط، أما ملفاتك فلا تتأثر.', 'Only the list is removed. Your files are not touched.'),
    buttons: [L('حذف', 'Delete'), L('إلغاء', 'Cancel')]
  });
  if (r !== 0) return;
  libs = libs.filter(l => l.id !== lib.id); libSave();
  showOsd(L('تم حذف المكتبة', 'Library deleted'));
}
function libActions(lib, rect) {
  showPop(ctxMenu, { getBoundingClientRect: () => rect }, (c) => {
    popHead(c, lib.name + '  (' + lib.items.length + ')');
    popItem(c, L('تشغيل المكتبة (تستبدل القائمة الحالية)', 'Play library (replaces current playlist)'), null, () => libOpen(lib, true), { icon: 'm-list' });
    popItem(c, L('إضافة إلى قائمة التشغيل الحالية', 'Add to current playlist'), null, () => libOpen(lib, false), { icon: 'plus' });
    popSep(c);
    popItem(c, L('إضافة ملفات إلى المكتبة...', 'Add files to library...'), null, () => libAddPick(lib, 'files'), { icon: 'm-file' });
    popItem(c, L('إضافة مجلد إلى المكتبة...', 'Add folder to library...'), null, () => libAddPick(lib, 'folder'), { icon: 'm-folder' });
    popItem(c, L('إعادة تسمية...', 'Rename...'), null, async () => {
      const n = await libAsk(L('اسم المكتبة', 'Library name'), lib.name);
      if (n && await libNameFree(n, lib.id)) { lib.name = n; libSave(); }
    }, { icon: 'm-tag' });
  });
}
function libFill(box) {
  popHead(box, L('المكتبات', 'Libraries'));
  libs.forEach((lib) => {
    const it = popItem(box, lib.name + '  (' + lib.items.length + ')', null, () => libOpen(lib, true), { icon: 'm-list' });
    const mk = (cls, txt, ic, fn) => {
      const b = document.createElement(ic ? 'svg' : 'span');
      if (ic) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('data-ic', ic); s.setAttribute('class', 'pop-ic lib-act ' + cls); s.title = txt; it.appendChild(s); BPLUS_ICONS.hydrate(it); return s; }
    };
    const more = document.createElement('span'); more.className = 'lib-act lib-more'; more.textContent = '\u22EF'; more.title = L('خيارات', 'Options');
    more.onclick = (ev) => { ev.stopPropagation(); const r = it.getBoundingClientRect(); libActions(lib, r); };
    it.appendChild(more);
    const tr = mk('lib-del', L('حذف', 'Delete'), 'trash');
    tr.onclick = (ev) => { ev.stopPropagation(); hidePops(); libDelete(lib); };
    more.style.marginInlineStart = 'auto';
  });
  if (!libs.length) { const e = document.createElement('div'); e.className = 'pop-head'; e.textContent = L('لا توجد مكتبات بعد', 'No libraries yet'); box.appendChild(e); }
  popSep(box);
  popItem(box, L('حفظ قائمة التشغيل الحالية كمكتبة...', 'Save current playlist as library...'), null, () => {
    if (!playlist.length) { showOsd(L('قائمة التشغيل فارغة', 'The playlist is empty')); return; }
    libNew(playlist.map(libSlim));
  }, { icon: 'm-file' });
  popItem(box, L('مكتبة جديدة...', 'New library...'), null, () => libNew([]), { icon: 'plus' });
}
$('pl-lib').title = L('المكتبات', 'Libraries');
$('pl-lib').onclick = (ev) => { ev.stopPropagation(); showPop(menuPop, $('pl-lib'), libFill); };

/* ---------- 1.0.17: A-B repeat, frame step, number-key seek, media keys, taskbar progress ---------- */
(() => {
  let abA = null, abB = null, abTimer = 0;
  const en = () => window.bplusPrefs && window.bplusPrefs.language === 'en';
  const fmt = (t) => { t = Math.max(0, Math.floor(t)); const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
  function abClear() { abA = abB = null; clearInterval(abTimer); abTimer = 0; }
  function abStep() {
    if (!isFinite(player.duration) || !player.duration) return;
    if (abA === null) { abA = player.currentTime; showOsd(iso(L('تكرار مقطع: البداية ', 'Loop section: start ') + fmt(abA))); }
    else if (abB === null) {
      if (player.currentTime <= abA + 0.3) { showOsd(L('اختر نهاية بعد البداية', 'Pick an end after the start')); return; }
      abB = player.currentTime; showOsd(iso(L('تكرار مقطع: ', 'Looping section: ') + fmt(abA) + ' - ' + fmt(abB) + L(' (اضغط A للإلغاء)', ' (press A to cancel)')));
      abTimer = setInterval(() => { if (abB !== null && !player.paused && player.currentTime >= abB) player.currentTime = abA; }, 80);
    } else { abClear(); showOsd(L('أُلغي تكرار المقطع', 'Section loop off')); }
  }
  player.addEventListener('emptied', abClear);
  player.addEventListener('loadstart', abClear);
  function stepFrame(dir) {
    if (!isFinite(player.duration)) return;
    player.pause();
    player.currentTime = Math.min(player.duration, Math.max(0, player.currentTime + dir / 30));
    showOsd(dir > 0 ? L('إطار للأمام', 'Next frame') : L('إطار للخلف', 'Previous frame'));
  }
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'range')) return;
    if (document.querySelector('.settings-overlay:not([hidden])')) return;
    if (e.code === 'KeyA' && !e.shiftKey) { e.preventDefault(); abStep(); return; }
    if (e.code === 'Period' && !e.shiftKey) { e.preventDefault(); stepFrame(1); return; }
    if (e.code === 'Comma' && e.shiftKey) { e.preventDefault(); stepFrame(-1); return; }
    const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code || '');
    if (m && !e.shiftKey && isFinite(player.duration) && player.duration > 0) { e.preventDefault(); queuePlaybackSeek(player.duration * (+m[1]) / 10); showOsd(iso(String(+m[1] * 10) + '%')); }
  });
  /* Media keys / headset buttons / Windows media overlay */
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    const set = (a, f) => { try { ms.setActionHandler(a, f); } catch (_) {} };
    set('play', () => { if (player.paused) togglePlay(); });
    set('pause', () => { if (!player.paused) togglePlay(); });
    set('stop', () => { const b = document.getElementById('b-stop'); if (b) b.click(); });
    set('previoustrack', () => prev());
    set('nexttrack', () => next());
    set('seekbackward', () => { queuePlaybackSeek(-(window.bplusPrefs?.seekStep || 5), true); });
    set('seekforward', () => { queuePlaybackSeek(window.bplusPrefs?.seekStep || 5, true); });
    const meta = () => { try { const it = playlist[current]; ms.metadata = it ? new MediaMetadata({ title: it.name || '', artist: 'B+' }) : null; } catch (_) {} };
    player.addEventListener('loadedmetadata', meta);
    player.addEventListener('play', () => { ms.playbackState = 'playing'; });
    player.addEventListener('pause', () => { ms.playbackState = 'paused'; });
  }
  /* Taskbar progress: only after real playback has started, so a loading or about-to-autoplay file never shows a wrong (paused/empty) state. */
  let lastProg = 0, started = false;
  const prog = (force) => {
    if (!window.bplus.setProgress) return;
    const now = Date.now(); if (!force && now - lastProg < 800) return; lastProg = now;
    const d = player.duration;
    if (!started || !isFinite(d) || !d || !player.currentSrc || player.seeking && player.paused) { window.bplus.setProgress(-1, false); return; }
    const f = player.currentTime / d;
    if (!(f > 0) || f > 1 || (player.paused && f < 0.01)) { window.bplus.setProgress(-1, false); return; }  /* Windows draws a full bar for 0% in paused state */
    window.bplus.setProgress(f, player.paused);
  };
  const reset = () => { started = false; prog(true); };
  player.addEventListener('emptied', reset);
  player.addEventListener('loadstart', reset);
  player.addEventListener('playing', () => { started = true; prog(true); });
  player.addEventListener('timeupdate', () => prog(false));
  ['play', 'pause', 'seeked', 'ended'].forEach((ev) => player.addEventListener(ev, () => prog(true)));
})();

/* After a mouse click on a control button, give focus back to the page so Enter / Space run the configured shortcut instead of re-pressing that button. Keyboard activation (Tab then Enter) is unchanged. */
document.addEventListener('click', (e) => {
  if (e.detail === 0) return;
  const b = e.target.closest && e.target.closest('#controls button, #titlebar button, #playlist button, #pl-head button');
  if (b && b.blur) b.blur();
});

/* ---------- 1.0.37 top-bar extras: snapshot, mini window, window opacity slider ---------- */
(function () {
  $('tb-snap').onclick = () => takeSnapshot();
  $('tb-subs').onclick = () => $('b-subvis').click();
  $('tb-pl').onclick = () => togglePlaylist();
  $('tb-speed').onclick = () => $('b-speed').click();
  $('tb-ab').onclick = () => document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyA', key: 'a', bubbles: true }));
  $('tb-mini').onclick = () => { if (window.BPLUS_X) BPLUS_X.toggleMini(); };
  const pop = document.createElement('div'); pop.id = 'op-pop'; pop.hidden = true;
  pop.innerHTML = '<div class="op-head"><span id="op-title"></span><output id="op-val"></output></div><input id="op-range" type="range" min="65" max="100" step="1">';
  document.body.appendChild(pop);
  const rng = pop.querySelector('#op-range'), val = pop.querySelector('#op-val');
  const close = () => { pop.hidden = true; document.removeEventListener('mousedown', outside, true); };
  function outside(e) { if (!pop.contains(e.target) && !e.target.closest('#tb-opacity')) close(); }
  $('tb-opacity').onclick = () => {
    if (!pop.hidden) { close(); return; }
    const en = window.bplusPrefs?.language === 'en';
    pop.querySelector('#op-title').textContent = en ? 'Window opacity' : 'شفافية النافذة';
    pop.dir = en ? 'ltr' : 'rtl';
    rng.value = window.bplusPrefs.opacity; val.textContent = rng.value + '%';
    const r = $('tb-opacity').getBoundingClientRect();
    pop.hidden = false;
    pop.style.top = (r.bottom + 4) + 'px';
    pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
    document.addEventListener('mousedown', outside, true);
  };
  rng.oninput = () => { val.textContent = rng.value + '%'; window.bplusPrefs.opacity = +rng.value; BPLUS_SETTINGS.save(); };
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); } }, true);
})();

setTitles('');

// Play-at-once audio could not be prepared: fall back to a full converted copy and continue from the same second.
window.addEventListener('load',()=>{if(window.BPLUS_SC)window.BPLUS_SC.onfail=sidecarFallback});
async function sidecarFallback(){
 const serial=playbackSerial,item=playlist[current];if(!item)return;
 const t=player.currentTime,was=!player.paused;
 showOsd(L('تعذر تجهيز الصوت فوراً، يجري تجهيز نسخة كاملة','Instant audio failed, preparing a full copy'));
 try{
  const aIdx=window.BPLUS_X?await BPLUS_X.audioFor(item):0;if(serial!==playbackSerial)return;
  const r=await window.bplus.prepareMedia(item.path,true,aIdx);if(serial!==playbackSerial)return;
  player.pause();
  await new Promise((res,rej)=>{player.addEventListener('loadedmetadata',res,{once:true});player.addEventListener('error',()=>rej(Error('DECODE_FAILED')),{once:true});player.src=r.url});
  if(serial!==playbackSerial)return;
  if(t>0)player.currentTime=t;
  if(was)await player.play();
 }catch(error){if(serial!==playbackSerial||String(error).includes('CANCELED'))return;prep.hidden=false;prep.querySelector('button').textContent=L('إلغاء','Cancel');prep.querySelector('strong').textContent=mediaFailure(String(error).split(':').pop().trim());prep.querySelector('span').textContent=item.name;}
}
