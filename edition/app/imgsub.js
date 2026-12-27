'use strict';
// Image-based subtitles (VobSub, PGS, DVB). The bundled ffmpeg decodes them to one transparent PNG per change; the player draws the
// pictures over the video at the right time. No OCR, nothing leaves the computer. Extraction runs in the background and cues arrive as they are found.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

// true when every pixel of an RGBA PNG is zero (ffmpeg writes an empty frame when a subtitle ends)
function blankPng(buf) {
  try {
    if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return false;
    let p = 8, w = 0, h = 0, ct = 0, bd = 0;
    const idat = [];
    while (p + 8 <= buf.length) {
      const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8);
      if (type === 'IHDR') { w = buf.readUInt32BE(p + 8); h = buf.readUInt32BE(p + 12); bd = buf[p + 16]; ct = buf[p + 17]; }
      else if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
      else if (type === 'IEND') break;
      p += 12 + len;
    }
    if (bd !== 8 || ct !== 6 || !w || !h) return false;
    const raw = zlib.inflateSync(Buffer.concat(idat)), rl = 1 + 4 * w;
    for (let y = 0; y < h; y++) { const o = y * rl + 1; for (let x = 0; x < 4 * w; x++) if (raw[o + x]) return false; }
    return true;
  } catch { return false; }
}

class ImageSubs {
  constructor({ binary, cache }) { this.binary = binary; this.cache = cache; this.jobs = new Map(); this.serial = 0; }

  start(input, n, external) {
    n = Math.max(0, Math.min(63, parseInt(n, 10) || 0));
    const st = fs.statSync(input);
    if (!st.isFile()) throw Error('NOT_A_FILE');
    let extra = '';
    if (external && /\.idx$/i.test(input)) { // the picture data lives in the .sub next to the .idx
      for (const f of fs.readdirSync(path.dirname(input))) if (path.basename(f, path.extname(f)).toLowerCase() === path.basename(input, path.extname(input)).toLowerCase() && /\.sub$/i.test(f)) { const s2 = fs.statSync(path.join(path.dirname(input), f)); extra = s2.size + ':' + s2.mtimeMs; }
    }
    this.stopAll();
    const key = crypto.createHash('sha256').update(path.resolve(input) + '\0' + st.size + '\0' + st.mtimeMs + '\0img' + n + (external ? 'x' : 'e') + extra).digest('hex').slice(0, 24);
    const dir = path.join(this.cache, 'imgsub-' + key);
    const id = 'i' + (++this.serial);
    fs.mkdirSync(this.cache, { recursive: true });
    this.prune(dir);
    const cached = path.join(dir, 'cues.json');
    try {
      const cues = JSON.parse(fs.readFileSync(cached, 'utf8'));
      if (Array.isArray(cues)) { this.jobs.set(id, { id, dir, cues, sent: 0, done: true, failed: false, child: null, closed: true }); return { id, cached: true }; }
    } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    const job = { id, dir, cues: [], pts: [], next: 0, cur: null, done: false, failed: false, child: null, closed: false, buf: '', tail: '' };
    const args = ['-hide_banner', '-nostdin', '-y', '-nostats', '-loglevel', 'info', '-protocol_whitelist', 'file,pipe,data'];
    args.push("-copyts"); // keep container times: ffmpeg otherwise subtracts the first packet time, which shifts the subtitles
    args.push('-i', input, '-filter_complex', '[0:s:' + n + ']showinfo,format=rgba[v]', '-map', '[v]', '-fps_mode', 'passthrough', '-f', 'image2', path.join(dir, 'f%06d.png'));
    let child;
    try { child = spawn(this.binary, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); } catch { throw Error('ENGINE_MISSING'); }
    job.child = child;
    this.jobs.set(id, job);
    child.stderr.on('data', (b) => {
      job.buf += b.toString('latin1');
      const lines = job.buf.split(/\r?\n|\r/); job.buf = lines.pop();
      if (job.buf.length > 65536) job.buf = '';
      for (const ln of lines) {
        const m = /Parsed_showinfo.*\bn:\s*(\d+)\s+pts:\s*-?\d+\s+pts_time:(-?[\d.eE+-]+)/.exec(ln);
        if (m) job.pts[+m[1]] = parseFloat(m[2]);
        else if (/error|invalid|cannot|unable|no such|not found/i.test(ln)) job.tail = (job.tail + ln + '\n').slice(-2000);
      }
    });
    child.once('error', () => { job.failed = true; job.done = true; job.closed = true; job.child = null; });
    child.once('close', (code) => {
      job.child = null; job.closed = true;
      if (job.stopped) return;
      this.pump(job);
      if (code !== 0 && !job.cues.length) job.failed = true;
      else { try { fs.writeFileSync(cached, JSON.stringify(job.cues)); } catch {} }
      job.done = true;
    });
    return { id, cached: false };
  }

  fpath(job, k) { return path.join(job.dir, 'f' + String(k + 1).padStart(6, '0') + '.png'); }

  // Turn the frame list into cues: frames that share a time (old and new state) collapse to the newest, an empty frame ends a cue.
  pump(job) {
    if (job.stopped || !job.pts) return;
    while (job.next < job.pts.length && job.pts[job.next] !== undefined) {
      const k = job.next, file = this.fpath(job, k);
      if (!fs.existsSync(file)) { if (job.closed) { job.next++; continue; } break; }
      if (!job.closed && !fs.existsSync(this.fpath(job, k + 1))) break; // still being written
      job.next++;
      const t = job.pts[k];
      let blank = true;
      try { blank = blankPng(fs.readFileSync(file)); } catch {}
      if (job.cur && Math.abs(t - job.cur.t) < 0.005) { if (!job.cur.blank) try { fs.unlinkSync(job.cur.file); } catch {} job.cur = { t: job.cur.t, file, blank }; }
      else {
        this.closeCue(job, t);
        job.cur = { t, file, blank };
      }
      if (blank) try { fs.unlinkSync(file); } catch {}
    }
    if (job.closed && job.next >= job.pts.length) { this.closeCue(job, null); job.cur = null; }
  }

  closeCue(job, tNext) {
    const c = job.cur;
    if (!c || c.blank || !(c.t < 1e6)) return;
    let e = (tNext === null || tNext >= 1e6) ? c.t + 6 : tNext;
    if (!(e > c.t)) e = c.t + 0.04;
    job.cues.push({ s: Math.max(0, c.t), e, u: pathToFileURL(c.file).href });
  }

  get(id, from) {
    const job = this.jobs.get(id);
    if (!job) return null;
    this.pump(job);
    from = Math.max(0, parseInt(from, 10) || 0);
    return { cues: job.cues.slice(from), total: job.cues.length, done: job.done, failed: job.failed, reason: job.failed ? job.tail.slice(-300) : '' };
  }

  stop(id) {
    const job = this.jobs.get(id);
    if (!job) return;
    job.stopped = true;
    if (job.child) { try { job.child.kill(); } catch {} job.child = null; }
    this.jobs.delete(id);
  }
  stopAll() { for (const id of [...this.jobs.keys()]) this.stop(id); }

  prune(keep) {
    try {
      const dirs = fs.readdirSync(this.cache).filter((f) => f.startsWith('imgsub-')).map((f) => path.join(this.cache, f)).filter((d) => d !== keep)
        .map((d) => ({ d, t: fs.statSync(d).mtimeMs })).sort((a, b) => b.t - a.t);
      for (const x of dirs.slice(3)) fs.rmSync(x.d, { recursive: true, force: true });
    } catch {}
  }
}

module.exports = { ImageSubs, blankPng };
