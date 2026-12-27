'use strict';
/* B+ 1.0.25 extras: shutdown timer bar, A-B repeat, frame step, chapters, audio and subtitle track menus,
   aspect ratio, per-file picture settings, playlist search / drag / memory, mini window, mouse options.
   Loaded after renderer.js and settings.js; it shares their global scope. */
(function () {
  const X = window.BPLUS_X = { pendingSeek: null, aspect: 'auto', mini: false, ready: false };
  const P = () => window.bplusPrefs || {};
  const store = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v === null || v === undefined ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
  };
  const num = (n) => String(n).replace(/\d/g, (d) => d);
  const folderOf = (p) => String(p || '').replace(/\\/g, '/').replace(/\/[^/]*$/, '').toLowerCase();

  /* ---------- Option labels for the new settings ---------- */
  const ENCS = [['auto', 'Auto', 'تلقائي'], ['utf-8', 'UTF-8', 'UTF-8'], ['utf-16le', 'UTF-16', 'UTF-16'], ['windows-1256', 'Arabic (Windows-1256)', 'عربي \u2066Windows-1256\u2069'], ['windows-1252', 'Western (Windows-1252)', 'غربي \u2066Windows-1252\u2069'], ['windows-1251', 'Cyrillic (Windows-1251)', 'سيريلي \u2066Windows-1251\u2069'], ['windows-1254', 'Turkish (Windows-1254)', 'تركي \u2066Windows-1254\u2069'], ['windows-1255', 'Hebrew (Windows-1255)', 'عبري \u2066Windows-1255\u2069'], ['windows-1253', 'Greek (Windows-1253)', 'يوناني \u2066Windows-1253\u2069'], ['windows-1250', 'Central European (Windows-1250)', 'وسط أوروبا \u2066Windows-1250\u2069'], ['gbk', 'Chinese (GBK)', 'صيني \u2066GBK\u2069'], ['shift_jis', 'Japanese (Shift-JIS)', 'ياباني \u2066Shift-JIS\u2069'], ['euc-kr', 'Korean (EUC-KR)', 'كوري \u2066EUC-KR\u2069']];
  window.BPLUS_ENCS = ENCS;
  const OPT = {
    eqPreset: { custom: ['مخصص', 'Custom'], flat: ['مسطح', 'Flat'], bass: ['تعزيز الجهير', 'Bass boost'], voice: ['وضوح الصوت البشري', 'Voice clarity'], movie: ['سينما', 'Movie'] },
    subEnc: Object.fromEntries(ENCS.map((c) => [c[0], [c[2], c[1]]])),
    titleMode: { video: ['إظهار', 'Show'], hidden: ['إخفاء (مع المستطيل)', 'Hide (with its rectangle)'] },
    topTitle: { both: ['عنوان الفيديو واسم البرنامج', 'Video title and app name'], app: ['اسم البرنامج فقط', 'App name only'] },
    dblAction: { fullscreen: ['ملء الشاشة', 'Fullscreen'], clean: ['ملء الشاشة بدون قوائم', 'Clean fullscreen'], none: ['بلا إجراء', 'Do nothing'] }
  };
  X.optLabel = (key, v, lang) => (OPT[key] && OPT[key][v]) ? OPT[key][v][lang === 'en' ? 1 : 0] : null;
  const PRESETS = { flat: [0, 0, 0], bass: [8, -1, 0], voice: [-4, 5, 2], movie: [5, 0, 3] };
  X.applyPreset = (name) => { const p = PRESETS[name]; if (!p) return; const pr = P(); pr.bass = p[0]; pr.mid = p[1]; pr.treble = p[2]; };

  /* ---------- Track info (one ffmpeg probe per file, cached) ---------- */
  const infoCache = new Map();
  function getInfo(item) {
    if (!item || !item.path) return Promise.resolve(null);
    if (!infoCache.has(item.path)) {
      infoCache.set(item.path, Promise.resolve(window.bplus.probeMedia(item.path)).catch(() => null));
      if (infoCache.size > 60) infoCache.delete(infoCache.keys().next().value);
    }
    return infoCache.get(item.path);
  }
  const B2T = { fre: 'fra', ger: 'deu', chi: 'zho', dut: 'nld', gre: 'ell', cze: 'ces', rum: 'ron', per: 'fas', slo: 'slk', may: 'msa', baq: 'eus', wel: 'cym', ice: 'isl', arm: 'hye', geo: 'kat', mac: 'mkd', mao: 'mri', bur: 'mya', tib: 'bod', alb: 'sqi' };
  let dn = null;
  function langName(code) {
    if (!code) return '';
    const c = B2T[code] || code;
    try { dn = dn || new Intl.DisplayNames([P().language === 'en' ? 'en' : 'ar'], { type: 'language' }); const n = dn.of(c); if (n && n !== c) return n; } catch {}
    return code;
  }
  function trackLabel(t) {
    const parts = [langName(t.lang) || ('#' + (t.n + 1))];
    if (t.title && t.title.toLowerCase() !== (t.lang || '').toLowerCase() && t.title !== parts[0]) parts.push(t.title);
    const tech = [String(t.codec || '').toUpperCase(), t.ch].filter(Boolean).join(' ');
    if (tech) parts.push('\u2066' + tech + '\u2069');
    return parts.join(' \u2013 ');
  }
  const cur = X.cur = { path: '', audio: 0, sub: -1, subOff: false };
  const audioOv = new Map();
  const tracksMem = () => store.get('bplus-tracks', {});
  function rememberTrack(kind, value) {
    if (P().rememberTracks === false || !cur.path) return;
    const m = tracksMem(), f = folderOf(cur.path);
    m[f] = Object.assign({}, m[f], { [kind]: value });
    const keys = Object.keys(m); if (keys.length > 300) delete m[keys[0]];
    store.set('bplus-tracks', m);
  }
  X.audioFor = async (item) => {
    cur.path = item.path; cur.sub = -1; cur.subOff = false; cur.audio = 0;
    if (audioOv.has(item.path)) { cur.audio = audioOv.get(item.path); return cur.audio; }
    if (P().rememberTracks === false) return 0;
    const mem = tracksMem()[folderOf(item.path)];
    if (!mem || !mem.a) return 0;
    const info = await getInfo(item);
    if (!info || !info.audio || info.audio.length < 2) return 0;
    const hit = info.audio.find((a) => a.lang === mem.a);
    cur.audio = hit ? hit.n : 0;
    return cur.audio;
  };
  X.setAudio = async (n, label) => {
    const item = playlist[current]; if (!item) return;
    audioOv.set(item.path, n);
    const info = await getInfo(item);
    const t = info && info.audio && info.audio[n];
    if (t && t.lang) rememberTrack('a', t.lang);
    X.pendingSeek = player.currentTime || 0;
    const wasPaused = player.paused;
    showOsd(L('المسار الصوتي: ', 'Audio track: ') + (label || (t ? trackLabel(t) : n + 1)));
    playAt(current, !wasPaused, wasPaused);
  };
  X.setSub = async (n, silent) => {
    const item = playlist[current]; if (!item) return;
    const info = await getInfo(item);
    const t = info && info.subs && info.subs[n]; if (!t) return;
    if (!t.text) { // picture-based track: decode to images and draw them over the video
      clearSubtitle();
      const ok = await window.BPLUS_IMGSUB.show({ path: item.path, n: t.n, external: false }, silent);
      if (!ok) return;
      curSub = { name: trackLabel(t).replace(/[\u2066\u2069]/g, ''), path: '', content: '', image: true };
      bSubVis.className = 'ctl on';
      cur.sub = n; cur.subOff = false;
      if (t.lang) rememberTrack('s', t.lang);
      if (!silent) showOsd(L('الترجمة: ', 'Subtitles: ') + curSub.name);
      return;
    }
    const text = await window.bplus.extractSubtitle(item.path, n);
    if (!text) { if (!silent) showOsd(L('تعذر قراءة هذه الترجمة', 'Could not read this subtitle track')); return; }
    setSubtitle({ name: trackLabel(t).replace(/[\u2066\u2069]/g, '') + '.srt', path: '', content: text }, true);
    cur.sub = n; cur.subOff = false;
    if (t.lang) rememberTrack('s', t.lang);
    if (!silent) showOsd(L('الترجمة: ', 'Subtitles: ') + trackLabel(t).replace(/[\u2066\u2069]/g, ''));
  };

  /* ---------- File changes ---------- */
  const PF_KEY = 'bplus-perfile';
  const pf = () => store.get(PF_KEY, {});
  X.fileKey = '';
  let curItem = null;
  X.onFileChange = (item) => {
    curItem = item || null;
    if (typeof cancelOff === 'function') cancelOff();
    if (S.mode === 'movie') setMode('none');
    refreshBtn();
    resetAB(); chapters = []; drawChapters();
    if (!item) return;
    X.fileKey = resumeKey(item.path);
    const rec = pf()[X.fileKey] || {};
    X.aspect = rec.asp || 'auto';
    if (P().perFileVideo) {
      const pr = P();
      pr.brightness = rec.b ?? 100; pr.contrast = rec.c ?? 100; pr.saturation = rec.s ?? 100; pr.hue = rec.h ?? 0;
    }
    if (window.BPLUS_SETTINGS) window.BPLUS_SETTINGS.apply();
  };
  X.onSaved = () => {
    if (!P().perFileVideo || !X.fileKey) return;
    const pr = P(), all = pf(), old = all[X.fileKey] || {};
    const rec = { asp: old.asp };
    if (pr.brightness !== 100) rec.b = pr.brightness;
    if (pr.contrast !== 100) rec.c = pr.contrast;
    if (pr.saturation !== 100) rec.s = pr.saturation;
    if (pr.hue !== 0) rec.h = pr.hue;
    if (!rec.asp) delete rec.asp;
    if (Object.keys(rec).length) all[X.fileKey] = rec; else delete all[X.fileKey];
    storePf(all);
  };
  function storePf(all) {
    const keys = Object.keys(all); if (keys.length > 800) keys.slice(0, keys.length - 800).forEach((k) => delete all[k]);
    store.set(PF_KEY, all);
  }
  X.afterLoad = async (item, serial, hadExternalSub) => {
    X.layout();
    const info = await getInfo(item);
    if (serial !== playbackSerial || !info) return;
    chapters = (info.chapters || []).filter((c) => isFinite(c.start));
    fps = info.fps || 0;
    drawChapters();
    if (P().rememberTracks !== false && !hadExternalSub && info.subs && info.subs.length) {
      const mem = tracksMem()[folderOf(item.path)];
      if (mem && mem.s && mem.s !== 'off') {
        const hit = info.subs.find((s) => s.lang === mem.s);
        if (hit && serial === playbackSerial) X.setSub(hit.n, true);
      }
    }
  };

  /* ---------- Aspect ratio ---------- */
  const RATIOS = { '16:9': 16 / 9, '4:3': 4 / 3, '21:9': 21 / 9, '1:1': 1 };
  X.fitValue = (fit) => X.aspect === 'cover' ? 'cover' : X.aspect === 'stretch' ? 'fill' : RATIOS[X.aspect] ? 'fill' : fit;
  X.layout = () => {
    const wrap = $('video-wrap'), R = RATIOS[X.aspect];
    if (!R || !player.videoWidth) { player.style.width = ''; player.style.height = ''; return; }
    const W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H) return;
    let tw, th; if (W / H > R) { th = H; tw = H * R; } else { tw = W; th = W / R; }
    player.style.width = Math.floor(tw) + 'px'; player.style.height = Math.floor(th) + 'px';
  };
  new ResizeObserver(() => X.layout()).observe($('video-wrap'));
  player.addEventListener('loadedmetadata', () => X.layout());
  X.setAspect = (a) => {
    X.aspect = a;
    if (X.fileKey) { const all = pf(), rec = all[X.fileKey] || {}; if (a === 'auto') delete rec.asp; else rec.asp = a; if (Object.keys(rec).length) all[X.fileKey] = rec; else delete all[X.fileKey]; storePf(all); }
    if (window.BPLUS_SETTINGS) window.BPLUS_SETTINGS.apply();
    const names = { auto: L('تلقائي', 'Auto'), '16:9': '16:9', '4:3': '4:3', '21:9': '21:9', '1:1': '1:1', cover: L('تعبئة مع اقتصاص', 'Fill and crop'), stretch: L('تمديد', 'Stretch') };
    showOsd(L('نسبة العرض: ', 'Aspect ratio: ') + (names[a] || a));
  };

  /* ---------- List popup (used by the track, chapter and aspect menus) ---------- */
  let listEl = null, listCloseT = 0, listOpenT = 0, listGen = 0, listParent = null;
  function scheduleListClose() { clearTimeout(listCloseT); listCloseT = setTimeout(closeList, 260); }
  function closeList() { clearTimeout(listCloseT); clearTimeout(listOpenT); listGen++; if (listParent) { listParent.classList.remove('sub-open'); listParent = null; } if (listEl) { listEl.remove(); listEl = null; document.removeEventListener('mousedown', listOut, true); document.removeEventListener('keydown', listKey, true); } }
  function listOut(e) { if (listEl && !listEl.contains(e.target)) closeList(); }
  function listKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeList(); } }
  function openList(rect, items, note, mark) {
    closeList();
    const el = document.createElement('div'); el.id = 'x-list'; el.dir = document.documentElement.dir || 'rtl';
    if (note) { const n = document.createElement('div'); n.className = 'x-note'; n.textContent = note; el.appendChild(n); }
    items.forEach((it) => {
      const d = popItem(el, it.label, it.sc || null, () => { closeList(); if (it.fn) it.fn(); }, { checkable: true, checked: !!it.checked });
      if (it.disabled) { d.style.opacity = '.5'; d.onclick = (ev) => ev.stopPropagation(); }
    });
    document.body.appendChild(el); listEl = el;
    el.addEventListener('mouseenter', () => clearTimeout(listCloseT));
    el.addEventListener('mouseleave', () => scheduleListClose());
    const w = el.offsetWidth, h = el.offsetHeight;
    let x, y;
    if (rect.menu) { // beside the parent item, on the side the menu opens toward; flip if there is no room
      const mr = rect.menu, ir = rect.item, rtl = el.dir === 'rtl';
      x = rtl ? mr.left - w + 3 : mr.right - 3;
      if (x < 4) x = mr.right - 3;
      if (x + w > innerWidth - 4) x = mr.left - w + 3;
      y = ir.top - 5;
    } else { x = rect.left; y = rect.top; }
    el.style.left = Math.max(4, Math.min(x, innerWidth - w - 4)) + 'px';
    el.style.top = Math.max(4, Math.min(y, innerHeight - h - 8)) + 'px';
    if (mark) mark();
    setTimeout(() => { document.addEventListener('mousedown', listOut, true); document.addEventListener('keydown', listKey, true); }, 0);
  }

  async function audioList(rect, mark) {
    const item = playlist[current]; const info = await getInfo(item);
    if (!info || !info.audio || !info.audio.length) { openList(rect, [], L('لا تتوفر معلومات المسارات لهذا الملف', 'No track information for this file'), mark); return; }
    openList(rect, info.audio.map((a) => ({ label: trackLabel(a), checked: a.n === cur.audio, fn: () => { if (a.n !== cur.audio) X.setAudio(a.n); } })),
      info.audio.length < 2 ? L('هذا الملف فيه مسار صوتي واحد', 'This file has one audio track') : null, mark);
  }
  async function subList(rect, mark) {
    const item = playlist[current]; const info = await getInfo(item);
    const items = [{ label: L('بدون ترجمة', 'No subtitles'), checked: !curSub, fn: () => { clearSubtitle(); cur.sub = -1; cur.subOff = true; rememberTrack('s', 'off'); showOsd(L('الترجمة: إيقاف', 'Subtitles: off')); } }];
    if (curSub && cur.sub < 0) items.push({ label: curSub.name, checked: true });
    ((info && info.subs) || []).forEach((s) => {
      items.push({ label: trackLabel(s) + (s.text ? '' : L(' (صورة)', ' (image)')), checked: cur.sub === s.n && !!curSub, fn: () => X.setSub(s.n) });
    });
    openList(rect, items, null, mark);
  }
  function chaptersList(rect, mark) {
    const t = player.currentTime || 0; let on = -1; chapters.forEach((c, i) => { if (c.start <= t + 0.3) on = i; });
    openList(rect, chapters.map((c, i) => ({ label: (i + 1) + '. ' + (c.title || L('فصل', 'Chapter') + ' ' + (i + 1)), sc: '\u2066' + fmt(c.start) + '\u2069', checked: i === on, fn: () => { player.currentTime = c.start; } })), null, mark);
  }
  function aspectList(rect, mark) {
    const opts = [['auto', L('تلقائي', 'Auto')], ['16:9', '16:9'], ['4:3', '4:3'], ['21:9', '21:9'], ['1:1', '1:1'], ['cover', L('تعبئة مع اقتصاص', 'Fill and crop')], ['stretch', L('تمديد', 'Stretch')]];
    openList(rect, opts.map(([k, lab]) => ({ label: lab, checked: X.aspect === k, fn: () => X.setAspect(k) })), null, mark);
  }

  X.closeList = closeList;

  /* ---------- Right-click menu entries ---------- */
  X.menuItems = (c) => {
    if (!player.getAttribute('src')) return;
    const arrow = document.documentElement.dir === 'ltr' ? '\u25B8' : '\u25C2';
    const sub = (label, icon, fn) => {
      const d = popItem(c, label, null, () => {}, { icon });
      const a = document.createElement('span'); a.className = 'sub-arrow'; a.textContent = arrow; d.appendChild(a);
      const show = () => { clearTimeout(listCloseT); clearTimeout(listOpenT); if (listParent === d && listEl) return; const gen = listGen + 1; const anchor = { item: d.getBoundingClientRect(), menu: c.getBoundingClientRect() }; fn(anchor, () => { if (listParent) listParent.classList.remove('sub-open'); listParent = d; d.classList.add('sub-open'); }); };
      d.onclick = (ev) => { ev.stopPropagation(); show(); };
      d.onmouseenter = () => { clearTimeout(listCloseT); clearTimeout(listOpenT); listOpenT = setTimeout(show, 180); };
      d.onmouseleave = () => { clearTimeout(listOpenT); if (listEl) scheduleListClose(); };
    };
    if (!c.dataset.xl) { c.dataset.xl = '1'; c.addEventListener('mouseover', (ev) => { const it = ev.target.closest && ev.target.closest('.pop-item'); if (it && !it.querySelector('.sub-arrow')) { clearTimeout(listOpenT); if (listEl) scheduleListClose(); } }); }
    sub(L('المسار الصوتي', 'Audio track'), 'm-text', audioList);
    sub(L('مسار الترجمة', 'Subtitle track'), 'm-sub', subList);
    if (chapters.length) sub(L('الفصول', 'Chapters'), 'm-list', chaptersList);
    sub(L('نسبة العرض إلى الارتفاع', 'Aspect ratio'), 'm-size', aspectList);
    popItem(c, ab.b !== null ? L('إلغاء تكرار المقطع', 'Clear A-B repeat') : ab.a !== null ? L('تحديد نهاية المقطع (B)', 'Set loop end (B)') : L('تكرار مقطع (تحديد البداية A)', 'A-B repeat (set start A)'), 'A', abKey, { icon: 'm-swap' });
    popItem(c, L('إطار للأمام', 'Next frame'), 'Alt+\u2192', () => frameStep(1), { icon: 'm-next' });
    popItem(c, L('إطار للخلف', 'Previous frame'), 'Alt+\u2190', () => frameStep(-1), { icon: 'm-prev' });
    popItem(c, X.mini ? L('العودة إلى النافذة العادية', 'Back to the normal window') : L('نافذة مصغّرة', 'Mini window'), null, () => X.toggleMini(), { icon: 'm-full' });
    popSep(c);
  };

  /* ---------- A-B repeat ---------- */
  const ab = { a: null, b: null }; let abTimer = 0;
  const seekTrack = $('seek-track');
  function drawAB() {
    seekTrack.querySelectorAll('.x-mark,.x-band').forEach((n) => n.remove());
    const d = player.duration; if (!isFinite(d) || d <= 0 || ab.a === null) return;
    const pos = (t) => Math.min(100, Math.max(0, t / d * 100)) + '%';
    if (ab.b !== null) { const band = document.createElement('div'); band.className = 'x-band'; band.style.left = pos(ab.a); band.style.width = (Math.max(0, ab.b - ab.a) / d * 100) + '%'; seekTrack.appendChild(band); }
    [['A', ab.a], ['B', ab.b]].forEach(([l, t]) => { if (t === null) return; const m = document.createElement('div'); m.className = 'x-mark'; m.style.left = pos(t); m.innerHTML = '<b>' + l + '</b>'; seekTrack.appendChild(m); });
  }
  function resetAB() { ab.a = ab.b = null; clearInterval(abTimer); abTimer = 0; drawAB(); }
  function abKey() {
    if (!player.getAttribute('src')) return;
    const t = player.currentTime || 0;
    if (ab.a === null) { ab.a = t; showOsd(L('بداية المقطع A: ', 'Loop start A: ') + iso(fmt(t))); }
    else if (ab.b === null) {
      if (t <= ab.a + 0.2) { showOsd(L('اختر نقطة بعد A', 'Pick a point after A')); return; }
      ab.b = t; showOsd(L('تكرار المقطع A\u2013B', 'A-B repeat on'));
      clearInterval(abTimer); abTimer = setInterval(() => { if (ab.b !== null && (player.currentTime >= ab.b - 0.02 || player.currentTime < ab.a - 0.6)) player.currentTime = ab.a; }, 80);
    } else { resetAB(); showOsd(L('تم إلغاء تكرار المقطع', 'A-B repeat off')); }
    drawAB();
  }
  player.addEventListener('durationchange', () => { drawAB(); drawChapters(); });

  /* ---------- Frame step ---------- */
  let fps = 0;
  function frameStep(dir) {
    if (!player.getAttribute('src')) return;
    player.pause();
    const step = 1 / (fps > 1 && fps < 241 ? fps : 25);
    player.currentTime = Math.min(Math.max(0, player.currentTime + dir * step), player.duration || 1e9);
    showOsd(dir > 0 ? L('إطار للأمام', 'Next frame') : L('إطار للخلف', 'Previous frame'));
  }

  /* ---------- Chapters ---------- */
  let chapters = [];
  const chTip = document.createElement('div'); chTip.id = 'seek-ch-tip'; chTip.hidden = true; $('seek-wrap').appendChild(chTip);
  function drawChapters() {
    seekTrack.querySelectorAll('.x-ch').forEach((n) => n.remove());
    const d = player.duration; if (!isFinite(d) || d <= 0) return;
    chapters.forEach((c) => { if (c.start < 0.5 || c.start >= d) return; const m = document.createElement('div'); m.className = 'x-ch'; m.style.left = (c.start / d * 100) + '%'; seekTrack.appendChild(m); });
  }
  $('seek-wrap').addEventListener('mousemove', (e) => {
    const d = player.duration; if (!chapters.length || !isFinite(d) || (!seekTip.hidden)) { chTip.hidden = true; return; }
    const r = $('seek-wrap').getBoundingClientRect(); const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)); const t = f * d;
    let idx = -1; chapters.forEach((c, i) => { if (c.start <= t) idx = i; });
    if (idx < 0) { chTip.hidden = true; return; }
    const c = chapters[idx]; chTip.textContent = (idx + 1) + '. ' + (c.title || L('فصل', 'Chapter') + ' ' + (idx + 1)) + '  \u00B7  ' + fmt(t);
    chTip.hidden = false; chTip.style.left = (f * r.width) + 'px';
  });
  $('seek-wrap').addEventListener('mouseleave', () => { chTip.hidden = true; });
  function chapterJump(dir) {
    if (!chapters.length) { showOsd(L('لا توجد فصول في هذا الملف', 'This file has no chapters')); return; }
    const t = player.currentTime || 0; let idx = -1; chapters.forEach((c, i) => { if (c.start <= t + 0.3) idx = i; });
    let to = dir > 0 ? idx + 1 : (t - chapters[Math.max(idx, 0)].start > 3 ? idx : idx - 1);
    to = Math.max(0, to); if (to >= chapters.length) { showOsd(L('هذا آخر فصل', 'Last chapter')); return; }
    player.currentTime = chapters[to].start;
    showOsd((to + 1) + '. ' + (chapters[to].title || L('فصل', 'Chapter') + ' ' + (to + 1)));
  }

  /* ---------- Shutdown timer ---------- */
  const S = { mode: 'none', mins: 0, deadline: 0, tick: 0 };
  X.sleepState = S;
  const mmss = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  function minText(n) {
    if (P().language === 'en') return 'in ' + n + ' min';
    return n === 1 ? 'بعد دقيقة' : n === 2 ? 'بعد دقيقتين' : n >= 3 && n <= 10 ? 'بعد ' + n + ' دقائق' : 'بعد ' + n + ' دقيقة';
  }
  function modeText() {
    return S.mode === 'movie' ? L('بعد انتهاء هذا الفيلم', 'After this movie ends') : S.mode === 'playlist' ? L('بعد انتهاء قائمة التشغيل', 'After the playlist ends') : S.mode === 'time' ? minText(S.mins) : L('غير مفعّل', 'Off');
  }
  function refreshBtn() {
    const on = S.mode !== 'none';
    const idx = curItem ? playlist.indexOf(curItem) : current, lastVid = playlist.length > 0 && (idx >= 0 ? idx : current) === playlist.length - 1;
    offBtn.classList.toggle('armed', S.mode === 'time' || S.mode === 'movie' || (S.mode === 'playlist' && lastVid));
    offBtn.classList.toggle('armed-ok', S.mode === 'playlist' && !lastVid);
    offBtn.title = on ? L('إيقاف الكمبيوتر: مفعّل (', 'Shutdown: on (') + modeText() + L('). انقر لتغيير الإعداد.', '). Click to change.') :
      L('إيقاف الكمبيوتر. انقر لفتح الشريط، وانقر بزر الفأرة الأيمن لإيقافه بعد انتهاء هذا الفيلم.', 'Shut down the computer. Click for the bar, right-click to shut down after this movie ends.');
    updateSleep();
  }
  X.refreshBtn = refreshBtn;
  function setMode(m, mins) {
    clearInterval(S.tick); S.tick = 0;
    S.mode = m; S.mins = m === 'time' ? mins : 0; if (m === 'time') S.lastMins = mins;
    if (m === 'time') {
      S.deadline = Date.now() + mins * 60000;
      S.tick = setInterval(() => {
        if (Date.now() >= S.deadline) { setMode('none'); refreshBtn(); startOffCountdown(); return; }
        updateSleep();
      }, 1000);
    }
    refreshBtn();
  }
  X.clear = () => setMode('none');
  X.endCheck = () => {
    if (S.mode !== 'none') { setMode('none'); return true; }
    if (S.mode === 'playlist') {
      const last = P().autoNext === false || (!shuffleOn && repeatMode !== 'all' && current >= playlist.length - 1);
      if (last) { setMode('none'); return true; }
    }
    return false;
  };
  offBtn.addEventListener('contextmenu', (e) => {
    e.preventDefault(); e.stopPropagation(); try { offBtn.blur(); } catch {}
    if (S.mode === 'movie') { setMode('none'); showOsd(L('تم إلغاء إيقاف الكمبيوتر', 'Shutdown cancelled')); }
    else { setMode('movie'); showOsd(L('سيتم إيقاف الكمبيوتر بعد انتهاء هذا الفيلم', 'The computer will shut down after this movie ends')); }
  });

  let sleepEl = null, sleepRefs = null;
  function closeSleep() { if (sleepEl) { sleepEl.remove(); sleepEl = null; sleepRefs = null; document.removeEventListener('mousedown', sleepOut, true); document.removeEventListener('keydown', sleepKey, true); } }
  function sleepOut(e) { if (sleepEl && !sleepEl.contains(e.target) && !offBtn.contains(e.target)) closeSleep(); }
  function sleepKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeSleep(); } }
  function placeSleep() {
    const el = sleepEl; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, bb = offBtn.getBoundingClientRect(), cx = bb.left + bb.width / 2;
    const left = Math.max(8, Math.min(cx - w / 2, innerWidth - w - 8));
    el.style.left = left + 'px';
    el.style.setProperty('--ax', Math.max(14, Math.min(w - 14, cx - left)) + 'px');
    el.classList.add('ptr');
    const c = document.getElementById('controls').getBoundingClientRect();
    el.style.top = Math.max(8, c.top - h) + 'px';
  }
  function updateSleep() {
    if (!sleepEl || !sleepRefs) return;
    const r = sleepRefs;
    r.val.textContent = S.mode === 'none' ? '' : modeText();
    r.movie.classList.toggle('on', S.mode === 'movie'); r.list.classList.toggle('on', S.mode === 'playlist');
    if (!r.dragging) r.range.value = S.mode === 'time' ? S.mins : 0;
    let rem = '';
    if (S.mode === 'time') rem = mmss((S.deadline - Date.now()) / 1000);
    else if (S.mode === 'movie' && isFinite(player.duration)) rem = mmss((player.duration - player.currentTime) / Math.max(0.25, player.playbackRate || 1));
    r.rem.style.visibility = rem ? 'visible' : 'hidden'; if (!rem) r.remv.textContent = '0:00'; if (rem) r.remv.textContent = rem; r.sw.setAttribute('aria-checked', String(S.mode === 'time')); r.sw.classList.toggle('on', S.mode === 'time'); placeSleep();
  }
  X.openSleep = () => {
    try { offBtn.blur(); } catch {}
    if (sleepEl) { closeSleep(); return; }
    if (typeof hidePops === 'function') hidePops();
    closeList();
    const q = document.getElementById('quick-av'); if (q) q.hidden = true;
    const sp = document.getElementById('speed-pop'); if (sp) sp.remove();
    const el = document.createElement('div'); el.id = 'sleep-pop'; el.dir = document.documentElement.dir || 'rtl';
    el.innerHTML = '<div class="sl-t"></div><div class="sl-v"></div><div class="sl-chips"><button type="button" class="c-movie"></button><button type="button" class="c-list"></button></div><div class="sl-sw"><span class="sl-swl"></span><button type="button" role="switch" aria-checked="false" class="sl-switch"><i></i></button></div><div class="sl-sep"></div><div class="sl-note"></div>' +
      '<input type="range" min="0" max="120" step="1" value="0"><div class="sl-marks" dir="ltr"><span>0</span><span>30</span><span>60</span><span>90</span><span>120</span></div>' +
      '<div class="sl-foot"><span class="sl-rem"></span></div>';
    el.querySelector('.sl-t').textContent = L('إيقاف الكمبيوتر', 'Shut down the computer');
    el.querySelector('.sl-note').textContent = L('يبدأ المؤقت من اللحظة الحالية', 'The timer starts from the current moment');
    const movie = el.querySelector('.c-movie'), list = el.querySelector('.c-list'), range = el.querySelector('input'), rem = el.querySelector('.sl-rem'), sw = el.querySelector('.sl-switch');
    movie.textContent = L('بعد انتهاء هذا الفيلم', 'After this movie'); list.textContent = L('بعد انتهاء قائمة التشغيل', 'After the playlist');
    rem.innerHTML = L('متبقٍ ', 'Remaining ') + '<b dir="ltr"></b>';
    el.querySelector('.sl-swl').textContent = L('تفعيل المؤقت', 'Enable timer');
    movie.onclick = () => setMode(S.mode === 'movie' ? 'none' : 'movie');
    list.onclick = () => setMode(S.mode === 'playlist' ? 'none' : 'playlist');
    range.oninput = () => { sleepRefs.dragging = true; const v = +range.value; if (v === 0) setMode('none'); else setMode('time', v); };
    range.onchange = () => { sleepRefs.dragging = false; range.blur(); };
    sw.onclick = () => {
      if (S.mode !== 'time') { const v = +range.value > 0 ? +range.value : (S.lastMins || 30); setMode('time', v); }
      else { setMode('none'); showOsd(L('تم إلغاء إيقاف الكمبيوتر', 'Shutdown cancelled')); }
    };
    document.body.appendChild(el); sleepEl = el;
    sleepRefs = { val: el.querySelector('.sl-v'), movie, list, range, rem, remv: rem.querySelector('b'), sw, dragging: false };
    updateSleep();
    document.addEventListener('mousedown', sleepOut, true); document.addEventListener('keydown', sleepKey, true);
  };
  window.addEventListener('resize', placeSleep);
  setInterval(() => { if (sleepEl && S.mode === 'movie') updateSleep(); }, 1000);

  /* ---------- Mouse ---------- */
  X.dbl = () => { const a = P().dblAction; if (a === 'none') return; if (a === 'clean') togglePureFullscreen(); else toggleFullscreen(); };
  $('video-wrap').addEventListener('mousedown', (e) => { if (e.button === 1 && P().midMute !== false) { e.preventDefault(); bMute.onclick(); } });
  $('video-wrap').addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

  /* ---------- Mini window ---------- */
  X.toggleMini = async () => {
    const flag = !X.mini;
    if (flag && FS.on) { try { await fsSet(false); } catch {} }
    try { const on = await window.bplus.setMini(flag); X.mini = !!on; } catch { return; }
    document.body.classList.toggle('mini', X.mini);
    showOsd(X.mini ? L('نافذة مصغّرة: اضغط Esc أو زر «النافذة العادية» للعودة', 'Mini window: press Esc or the «Normal window» button to go back') : L('النافذة العادية', 'Normal window'));
  };

  /* ---------- Keys ---------- */
  document.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'range')) return;
    if (document.querySelector('.settings-overlay:not([hidden]), #file-trash-dialog[open]')) return;
    const mod = e.ctrlKey || e.metaKey;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (X.mini && e.key === 'Escape') { stop(); X.toggleMini(); return; }
    if (e.altKey && !mod && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { stop(); frameStep(e.key === 'ArrowRight' ? 1 : -1); return; }
    if (mod || e.altKey) return;
    if (e.code === 'KeyA' && !e.shiftKey) { stop(); abKey(); return; }
    if (e.code === 'BracketRight') { stop(); chapterJump(1); return; }
    if (e.code === 'BracketLeft') { stop(); chapterJump(-1); return; }
  }, true);
  $('video-wrap').addEventListener('contextmenu', () => {}, true);

  /* ---------- Playlist: search, drag to reorder, remembered list ---------- */
  let query = '';
  const norm = (s) => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[\u0623\u0625\u0622]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647');
  function ensureSearch() {
    if (document.getElementById('pl-search')) return;
    const box = document.createElement('div'); box.id = 'pl-search';
    const inp = document.createElement('input'); inp.type = 'search'; inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.placeholder = L('بحث في القائمة…', 'Search the playlist…');
    inp.addEventListener('input', () => { query = inp.value; applyFilter(); });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') { inp.value = ''; query = ''; applyFilter(); inp.blur(); } });
    box.appendChild(inp);
    $('pl-head').after(box);
  }
  function applyFilter() {
    const q = norm(query.trim());
    [...plList.children].forEach((li, i) => {
      const it = playlist[i]; li.hidden = !!q && !(it && norm(it.name).includes(q));
      li.draggable = !q;
    });
  }
  let dragFrom = -1;
  function moveTo(from, to) {
    if (from < 0 || from >= playlist.length || to < 0 || to > playlist.length) return;
    const curItem = playlist[current], selItem = playlist[plSel];
    const [it] = playlist.splice(from, 1);
    playlist.splice(to > from ? to - 1 : to, 0, it);
    current = curItem ? playlist.indexOf(curItem) : -1;
    plSel = selItem ? playlist.indexOf(selItem) : -1;
    renderPlaylist();
  }
  function clearOver() { plList.querySelectorAll('.x-over-top,.x-over-bot,.x-drag').forEach((n) => n.classList.remove('x-over-top', 'x-over-bot', 'x-drag')); }
  X.afterRender = () => {
    try { refreshBtn(); } catch {}
    ensureSearch();
    const kids = [...plList.children];
    kids.forEach((li, i) => {
      const grip = document.createElement('span'); grip.className = 'grip'; grip.textContent = '\u22EE\u22EE'; grip.setAttribute('aria-hidden', 'true'); li.prepend(grip);
      li.addEventListener('dragstart', (e) => { dragFrom = i; li.classList.add('x-drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(i)); } catch {} });
      li.addEventListener('dragover', (e) => { if (dragFrom < 0) return; e.preventDefault(); const r = li.getBoundingClientRect(); const below = e.clientY > r.top + r.height / 2; plList.querySelectorAll('.x-over-top,.x-over-bot').forEach((n) => n.classList.remove('x-over-top', 'x-over-bot')); li.classList.add(below ? 'x-over-bot' : 'x-over-top'); });
      li.addEventListener('drop', (e) => { if (dragFrom < 0) return; e.preventDefault(); e.stopPropagation(); const r = li.getBoundingClientRect(); const below = e.clientY > r.top + r.height / 2; const from = dragFrom; dragFrom = -1; clearOver(); moveTo(from, i + (below ? 1 : 0)); });
      li.addEventListener('dragend', () => { dragFrom = -1; clearOver(); });
    });
    $('pl-search').hidden = !playlist.length;
    applyFilter();
    persist();
  };
  let persistT = 0;
  function persist() {
    if (!X.ready) return;
    clearTimeout(persistT);
    persistT = setTimeout(() => {
      if (P().playlistKeep === false) { try { localStorage.removeItem('bplus-playlist'); } catch {} return; }
      if (!playlist.length) { try { localStorage.removeItem('bplus-playlist'); } catch {} return; }
      store.set('bplus-playlist', { current: playlist[current] ? playlist[current].path : (playlist[plSel] ? playlist[plSel].path : ''), items: playlist.slice(0, 3000).map((x) => ({ path: x.path, name: x.name })) });
    }, 400);
  }
  X.restore = async () => {
    try {
      if (P().playlistKeep === false || playlist.length) return;
      const saved = store.get('bplus-playlist', null);
      if (!saved || !Array.isArray(saved.items) || !saved.items.length) return;
      const paths = saved.items.map((x) => x.path).filter((p) => typeof p === 'string');
      const entries = (await window.bplus.entriesForPaths(paths)) || [];
      const ok = entries.filter((e) => e && e.size !== undefined);
      if (!ok.length || playlist.length) return;
      playlist.push(...ok);
      const idx = ok.findIndex((e) => e.path === saved.current);
      if (idx >= 0) { plSel = idx; }
      renderPlaylist();
      if (idx >= 0 && P().lastOpenOn) { current = idx; await playAt(idx, false, true); }
      else if (idx >= 0) { current = idx; renderPlaylist(); }
    } finally { X.ready = true; persist(); }
  };
  setTimeout(() => { if (!X.ready) { X.ready = true; persist(); } }, 6000);

  refreshBtn();
})();
