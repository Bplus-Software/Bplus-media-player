/* Image-based subtitles (VobSub, PGS, DVB): the pictures are decoded in the background by the bundled ffmpeg and drawn over the video. */
(function () {
  const player = document.getElementById('player');
  const L = (ar, en) => (window.bplusPrefs && window.bplusPrefs.language === 'en') ? en : ar;
  let img = null, job = null, cues = [], visible = true, poll = 0, tick = 0, lastU = '', lastKey = '', token = 0, notified = false;
  const delay = () => Number(window.bplusPrefs && window.bplusPrefs.subDelay) || 0;
  const osd = (m) => { try { showOsd(m); } catch (e) {} };

  function ensure() {
    if (img) return img;
    const wrap = document.getElementById('video-wrap'); if (!wrap) return null;
    img = document.createElement('img'); img.id = 'imgsub'; img.alt = ''; img.draggable = false; img.hidden = true;
    Object.assign(img.style, { position: 'absolute', pointerEvents: 'none', objectFit: 'fill', zIndex: '5' });
    wrap.append(img); return img;
  }
  function place() {
    const wrap = img.parentElement, W = player.clientWidth, H = player.clientHeight;
    if (!player.videoWidth || !player.videoHeight) return false;
    const fit = player.style.objectFit || 'contain'; let pw = W, ph = H;
    if (fit === 'contain') { const s = Math.min(W / player.videoWidth, H / player.videoHeight); pw = player.videoWidth * s; ph = player.videoHeight * s; }
    const pr = player.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
    const l = pr.left - wr.left + (W - pw) / 2, t = pr.top - wr.top + (H - ph) / 2;
    const key = [l, t, pw, ph].map(Math.round).join('|');
    if (key !== lastKey) { lastKey = key; Object.assign(img.style, { left: l + 'px', top: t + 'px', width: pw + 'px', height: ph + 'px' }); }
    return true;
  }
  function find(t) { // last cue that starts at or before t
    let lo = 0, hi = cues.length - 1, r = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m].s <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return r;
  }
  function draw() {
    if (!img) return;
    let u = '';
    if (visible && place()) {
      const t = (player.currentTime || 0) - delay(), i = find(t);
      if (i >= 0 && t < cues[i].e) u = cues[i].u;
    }
    if (u !== lastU) { lastU = u; if (u) img.src = u; else img.removeAttribute('src'); img.hidden = !u; }
  }
  async function fetchMore() {
    if (!job) return;
    const my = token, g = await window.bplus.imgsubGet(job, cues.length);
    if (my !== token) return;
    if (!g) { stopPoll(); return; }
    if (g.cues && g.cues.length) cues = cues.concat(g.cues);
    if (g.done) {
      stopPoll();
      if (g.failed && !cues.length) osd(L('تعذر قراءة الترجمة الصورية', 'Could not read the image subtitles'));
      else if (!cues.length) osd(L('لا توجد أسطر في هذه الترجمة الصورية', 'No lines found in these image subtitles'));
      else if (notified) osd(L('الترجمة الصورية جاهزة', 'Image subtitles ready'));
    }
  }
  function stopPoll() { if (poll) clearInterval(poll); poll = 0; }
  function clear() {
    token++; stopPoll(); if (tick) { clearInterval(tick); tick = 0; }
    if (job) { try { window.bplus.imgsubStop(job); } catch (e) {} job = null; }
    cues = []; lastU = ''; lastKey = ''; notified = false;
    if (img) { img.hidden = true; img.removeAttribute('src'); }
    api.active = false;
  }
  // src: {path, n?, external} -- an embedded track of the video, or an external .idx/.sup file
  async function show(src, silent) {
    clear(); if (!ensure()) return false;
    const my = token;
    const r = await window.bplus.imgsubStart(src.path, src.n || 0, !!src.external);
    if (my !== token) { if (r && r.id) window.bplus.imgsubStop(r.id); return false; }
    if (!r || r.error || !r.id) { osd(L('تعذر قراءة الترجمة الصورية', 'Could not read the image subtitles')); return false; }
    job = r.id; visible = true; api.active = true;
    if (!r.cached) { notified = true; if (!silent) osd(L('جارٍ تجهيز الترجمة الصورية…', 'Preparing image subtitles…')); }
    poll = setInterval(fetchMore, 700); fetchMore();
    tick = setInterval(draw, 100); player.addEventListener('seeked', draw);
    return true;
  }
  function setVisible(v) { visible = v; lastU = '\0'; draw(); }
  const api = { active: false, show, clear, setVisible, isVisible: () => visible, cueCount: () => cues.length, draw };
  window.BPLUS_IMGSUB = api;
})();
