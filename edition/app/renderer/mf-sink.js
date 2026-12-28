/* Media Foundation sink: paints frames decoded by Windows' own decoders and plays their PCM.
   The app keeps using the <video> element's API; when the sink is active the player object
   answers the media properties itself and dispatches the same events on the element. */
(function () {
  'use strict';

  const SHADER_VS = 'attribute vec2 p; varying vec2 uv; void main(){uv=p*0.5+0.5; gl_Position=vec4(p,0.0,1.0);}';
  // NV12: one Y texture (full size) and one interleaved UV texture (half width, half height).
  const SHADER_FS = [
    'precision mediump float;',
    'varying vec2 uv;',
    'uniform sampler2D texY;',
    'uniform sampler2D texUV;',
    'void main(){',
    '  vec2 t=vec2(uv.x,1.0-uv.y);',
    '  float y=texture2D(texY,t).r;',
    '  vec2 c=texture2D(texUV,t).ra;',
    '  float u=c.x-0.5; float v=c.y-0.5;',
    // Limited range: luma runs 16..235, so it needs the offset and the 1.164 scale together,
    // or the whole picture comes out dark (white landed at 203 instead of 235).
    '  y=1.164*(y-0.0625);',
    '  float r=y+1.5958*v;',
    '  float g=y-0.3917*u-0.8129*v;',
    '  float b=y+2.0172*u;',
    '  gl_FragColor=vec4(r,g,b,1.0);',
    '}'
  ].join('\n');

  function nowMs() { return performance.now(); }

  class Sink {
    constructor(opts) {
      this.video = opts.video;
      this.bridge = opts.bridge;
      this.active = false;
      this.duration = 0;
      this.width = 0;
      this.height = 0;
      this.rate = 1;
      this.muted = false;
      this.volume = 1;
      this.paused = true;
      this.ended = false;
      this.seekingFlag = false;
      this.readyStateValue = 0;
      this.errorValue = null;
      this.frames = [];
      this.audioQueue = [];
      this.painted = -1;
      this.audioScheduled = 0;
      this.clockAnchor = 0;   // media seconds at anchor
      this.wallAnchor = 0;    // performance.now() at anchor
      this.audioCtx = null;
      this.audioAnchor = 0;   // audio context time at anchor
      this.gain = null;
      this.gl = null; this.prog = null; this.texY = null; this.texUV = null;
      this.canvas = null; this.ctx2d = null;
      this.lastPaintAt = 0;
      this.raf = 0;
      this.onEnded = opts.onEnded || (() => {});
    }

    /* ---------- canvas + painter ---------- */
    ensureCanvas() {
      if (this.canvas) return;
      const c = document.createElement('canvas');
      c.className = 'mf-canvas';
      c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none;pointer-events:none';
      const host = this.video.parentNode;
      if (host) host.insertBefore(c, this.video.nextSibling);
      this.canvas = c;
      try {
        const gl = c.getContext('webgl', {alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: true}) ||
                   c.getContext('experimental-webgl');
        if (!gl) throw new Error('no webgl');
        const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
        const prog = gl.createProgram();
        gl.attachShader(prog, sh(gl.VERTEX_SHADER, SHADER_VS));
        gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, SHADER_FS));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
        gl.useProgram(prog);
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const loc = gl.getAttribLocation(prog, 'p');
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        this.texY = gl.createTexture(); this.texUV = gl.createTexture();
        this.gl = gl; this.prog = prog;
        gl.uniform1i(gl.getUniformLocation(prog, 'texY'), 0);
        gl.uniform1i(gl.getUniformLocation(prog, 'texUV'), 1);
        this.painter = 'webgl';
      } catch (e) {
        this.ctx2d = c.getContext('2d', {alpha: false});
        this.painter = 'canvas2d';
      }
    }

    paint(frame) {
      this.ensureCanvas();
      const w = frame.width, h = frame.height;
      if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
      const data = new Uint8Array(frame.data);
      if (this.gl) {
        const gl = this.gl;
        const yLen = w * h, uvLen = w * h / 2;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.texY);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data.subarray(0, yLen));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.texUV);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE_ALPHA, w / 2, h / 2, 0, gl.LUMINANCE_ALPHA, gl.UNSIGNED_BYTE, data.subarray(yLen, yLen + uvLen));
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.viewport(0, 0, w, h);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else if (this.ctx2d) {
        const img = this.ctx2d.createImageData(w, h);
        const out = img.data;
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const yv = data[j * w + i] - 16;
            const uvOff = w * h + (j >> 1) * w + (i & ~1);
            const u = data[uvOff] - 128, v = data[uvOff + 1] - 128;
            const y = 1.164 * yv;
            const o = (j * w + i) * 4;
            out[o] = Math.max(0, Math.min(255, y + 1.596 * v));
            out[o + 1] = Math.max(0, Math.min(255, y - 0.392 * u - 0.813 * v));
            out[o + 2] = Math.max(0, Math.min(255, y + 2.017 * u));
            out[o + 3] = 255;
          }
        }
        this.ctx2d.putImageData(img, 0, 0);
      }
      this.painted = frame.ptsMs;
      this.width = w; this.height = h;
    }

    /* ---------- clock ---------- */
    mediaTime() {
      if (this.paused) return this.clockAnchor;
      if (this.audioCtx && this.audioStarted) {
        return this.clockAnchor + (this.audioCtx.currentTime - this.audioAnchor) * this.rate;
      }
      return this.clockAnchor + (nowMs() - this.wallAnchor) / 1000 * this.rate;
    }
    reanchor() {
      const t = this.clockAnchor;
      this.wallAnchor = nowMs();
      if (this.audioCtx) this.audioAnchor = this.audioCtx.currentTime;
      return t;
    }

    /* ---------- audio ---------- */
    ensureAudio(info) {
      if (!info || this.audioCtx) return;
      try {
        this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        this.gain = this.audioCtx.createGain();
        this.gain.gain.value = this.muted ? 0 : this.volume;
        this.gain.connect(this.audioCtx.destination);
      } catch (e) { this.audioCtx = null; }
    }

    scheduleAudio() {
      if (!this.audioCtx || this.paused) return;
      const horizon = this.mediaTime() + 0.5;
      while (this.audioQueue.length) {
        const p = this.audioQueue[0];
        const pts = p.ptsMs / 1000;
        if (pts > horizon) break;
        this.audioQueue.shift();
        const rate = p.rate || 44100, ch = p.channels || 2;
        const buf = this.audioCtx.createBuffer(ch, p.data.byteLength / 2 / ch, rate);
        const src = new Int16Array(p.data);
        for (let c = 0; c < ch; c++) {
          const dst = buf.getChannelData(c);
          for (let i = 0; i < dst.length; i++) dst[i] = src[i * ch + c] / 32768;
        }
        const node = this.audioCtx.createBufferSource();
        node.buffer = buf;
        node.connect(this.gain);
        const when = Math.max(this.audioCtx.currentTime, this.audioAnchor + (pts - this.clockAnchor) / this.rate);
        node.start(when);
        this.audioScheduled++;
      }
    }

    /* ---------- frame pump ---------- */
    tick() {
      if (!this.active) return;
      const t = this.mediaTime();
      // paint the newest frame that is due
      let pick = -1;
      for (let i = 0; i < this.frames.length; i++) {
        if (this.frames[i].ptsMs / 1000 <= t + 0.0005) pick = i; else break;
      }
      if (pick >= 0) {
        const f = this.frames[pick];
        this.paint(f);
        this.frames = this.frames.slice(pick + 1);
      }
      this.scheduleAudio();
      // Flow control: the decoder runs at decode speed, so hold it while the queue is deep and
      // let it go again when the picture catches up. The pipe stays the only large buffer.
      if (this.bridge) {
        if (this.frames.length > 60 && !this.flowPaused) { this.bridge.pause(); this.flowPaused = true; }
        else if (this.frames.length < 15 && this.flowPaused) { this.bridge.play(); this.flowPaused = false; }
      }
      if (this.duration && t >= this.duration - 0.02) { this.finish(); return; }
      if (nowMs() - this.lastPaintAt > 250) {
        this.lastPaintAt = nowMs();
        this.video.dispatchEvent(new Event('timeupdate'));
      }
      this.raf = requestAnimationFrame(() => this.tick());
    }

    finish() {
      this.paused = true;
      this.ended = true;
      this.cancelTick();
      this.video.dispatchEvent(new Event('pause'));
      this.video.dispatchEvent(new Event('ended'));
    }

    cancelTick() { if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; }

    /* ---------- bridge wiring ---------- */
    attach(bridge) {
      this.bridge = bridge;
      bridge.onFrame = (f) => {
        if (f.ptsMs < this.mediaTime() - 0.5) return; // late after a seek
        this.frames.push(f);
        if (this.frames.length > 120) this.frames.shift();
      };
      bridge.onAudio = (p) => {
        if (p.ptsMs < this.mediaTime() - 0.5) return;
        this.audioQueue.push(p);
        if (this.audioQueue.length > 400) this.audioQueue.shift();
      };
      bridge.onEnd = () => { this.streamEnded = true; };
      bridge.onError = (e) => { this.errorValue = { code: 4, message: String(e && e.message || e) }; this.video.dispatchEvent(new Event('error')); };
    }

    /* After a film this machine cannot decode, the next one must open clean: no leftover frames,
       no dead helper, no stale size. */
    reset() {
      this.active = false; this.paused = true; this.ended = false;
      this.frames.length = 0; this.audioQueue.length = 0;
      this.width = 0; this.height = 0; this.audioUnavailable = false;
      this.cancelTick();
      if (this.bridge) this.bridge.close();
    }

    async open(file, startSec) {
      this.reset();
      this.ensureCanvas();
      let info;
      try {
        info = await this.bridge.open({ file, startMs: Math.round((startSec || 0) * 1000) });
      } catch (e) {
        // The helper refusing the file is not a player crash: hand the reason up so the app can
        // say the machine cannot decode this film.
        this.reset();
        const err = new Error(String((e && e.message) || e)); err.code = 'OPEN_FAILED'; throw err;
      }
      this.duration = (info.durationMs || 0) / 1000;
      this.width = info.width || 0; this.height = info.height || 0;
      // The helper says up front whether Windows could give it an audio format for this film.
      this.audioUnavailable = info.audioUnavailable === true;
      // Nothing to paint is not a broken file: the app says the format is unsupported instead of
      // leaving a black window up for two hours.
      if (!this.width || !this.height) {
        this.reset();
        const err = new Error('VIDEO_UNSUPPORTED'); err.code = 'VIDEO_UNSUPPORTED'; throw err;
      }
      this.ensureAudio(info.audio);
      this.active = true;
      this.readyStateValue = 4;
      this.clockAnchor = startSec || 0;
      this.reanchor();
      this.canvas.style.display = 'block';
      this.video.style.visibility = 'hidden';
      this.video.dispatchEvent(new Event('loadedmetadata'));
      this.video.dispatchEvent(new Event('durationchange'));
      return info;
    }

    play() {
      if (!this.active) return Promise.resolve();
      if (this.audioCtx && this.audioCtx.state === 'suspended') this.audioCtx.resume();
      // The decoder starts closed and waits for this: without it the helper never sends a frame.
      if (this.bridge) this.bridge.play();
      this.flowPaused = false;
      this.paused = false;
      this.ended = false;
      this.reanchor();
      if (this.audioCtx) this.audioStarted = true;
      this.video.dispatchEvent(new Event('play'));
      this.video.dispatchEvent(new Event('playing'));
      this.cancelTick();
      this.raf = requestAnimationFrame(() => this.tick());
      return Promise.resolve();
    }

    pause() {
      if (!this.active || this.paused) return;
      this.clockAnchor = this.mediaTime();
      this.paused = true;
      this.cancelTick();
      if (this.bridge) this.bridge.pause();
      this.video.dispatchEvent(new Event('pause'));
    }

    seek(sec) {
      if (!this.active) return;
      const t = Math.max(0, Math.min(this.duration || sec, sec));
      this.flowPaused = false;
      this.seekingFlag = true;
      this.video.dispatchEvent(new Event('seeking'));
      this.frames.length = 0;
      this.audioQueue.length = 0;
      this.clockAnchor = t;
      this.ended = false;
      this.reanchor();
      if (this.bridge) this.bridge.seek(Math.round(t * 1000));
      this.seekingFlag = false;
      this.video.dispatchEvent(new Event('seeked'));
      this.video.dispatchEvent(new Event('timeupdate'));
    }

    setRate(r) {
      const t = this.mediaTime();
      this.clockAnchor = t;
      this.rate = r;
      this.reanchor();
      if (this.bridge) this.bridge.setRate(r);
    }

    /* Average colour of each cell of a cols x rows grid, in display order (row 0 = top).
       The tests compare this against the source picture. */
    readGrid(cols, rows) {
      if (!this.canvas) return null;
      const w = this.canvas.width, h = this.canvas.height;
      let px = null;
      if (this.gl) {
        const buf = new Uint8Array(w * h * 4);
        this.gl.readPixels(0, 0, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, buf);
        px = buf;
      } else if (this.ctx2d) {
        px = this.ctx2d.getImageData(0, 0, w, h).data;
      } else return null;
      const out = [];
      for (let ry = 0; ry < rows; ry++) {
        const row = [];
        for (let rx = 0; rx < cols; rx++) {
          let r = 0, g = 0, b = 0, n = 0;
          const x0 = Math.floor(rx * w / cols), x1 = Math.floor((rx + 1) * w / cols);
          const y0 = Math.floor(ry * h / rows), y1 = Math.floor((ry + 1) * h / rows);
          for (let y = y0; y < y1; y++) {
            const sy = this.gl ? (h - 1 - y) : y;
            for (let x = x0; x < x1; x++) {
              const o = (sy * w + x) * 4;
              r += px[o]; g += px[o + 1]; b += px[o + 2]; n++;
            }
          }
          row.push({ r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) });
        }
        out.push(row);
      }
      return out;
    }

    setVolume(v) { this.volume = v; if (this.gain) this.gain.gain.value = this.muted ? 0 : v; }
    setMuted(m) { this.muted = m; if (this.gain) this.gain.gain.value = m ? 0 : this.volume; }

    destroy() {
      this.cancelTick();
      this.active = false;
      if (this.bridge) this.bridge.close();
      if (this.audioCtx) { try { this.audioCtx.close(); } catch (e) {} this.audioCtx = null; }
      if (this.canvas && this.canvas.parentNode) this.canvas.parentNode.removeChild(this.canvas);
      this.canvas = null;
      this.video.style.visibility = '';
    }
  }

  /* The player object the rest of the app uses. In sink mode the media properties come from
     the sink; every other member (addEventListener, getAttribute, appendChild, ...) is the
     element's own, so all 39 existing listeners keep working unchanged. */
  const MEDIA_KEYS = new Set(['currentTime', 'duration', 'paused', 'seeking', 'readyState', 'ended',
    'videoWidth', 'videoHeight', 'buffered', 'play', 'pause', 'load', 'src', 'currentSrc',
    'playbackRate', 'volume', 'muted', 'error']);

  function attach(videoEl, bridge) {
    const sink = new Sink({ video: videoEl, bridge });
    sink.attach(bridge);
    const proxy = new Proxy(videoEl, {
      get(target, key) {
        if (!sink.active || !MEDIA_KEYS.has(key)) {
          // Native members must keep the element as `this`: called on the proxy they throw
          // "Illegal invocation" (addEventListener, getAttribute, appendChild, ...).
          const v = Reflect.get(target, key, target);
          return typeof v === 'function' ? v.bind(target) : v;
        }
        switch (key) {
          case 'currentTime': return sink.mediaTime();
          case 'duration': return sink.duration;
          case 'paused': return sink.paused;
          case 'seeking': return sink.seekingFlag;
          case 'readyState': return sink.readyStateValue;
          case 'ended': return sink.ended;
          case 'videoWidth': return sink.width;
          case 'videoHeight': return sink.height;
          case 'buffered': return { length: 1, start: () => 0, end: () => sink.duration };
          case 'error': return sink.errorValue;
          case 'src': return sink.currentSrc || '';
          case 'currentSrc': return sink.currentSrc || '';
          case 'volume': return sink.volume;
          case 'muted': return sink.muted;
          case 'playbackRate': return sink.rate;
          case 'play': return () => sink.play();
          case 'pause': return () => sink.pause();
          case 'load': return () => {};
          default: return Reflect.get(target, key, target);
        }
      },
      set(target, key, value) {
        if (!sink.active || !MEDIA_KEYS.has(key)) return Reflect.set(target, key, value, target);
        switch (key) {
          case 'currentTime': sink.seek(Number(value) || 0); return true;
          case 'volume': sink.setVolume(Number(value)); return true;
          case 'muted': sink.setMuted(!!value); return true;
          case 'playbackRate': sink.setRate(Number(value) || 1); return true;
          case 'src': case 'currentSrc':
            sink.currentSrc = value;
            if (sink.openFromSrc) sink.openFromSrc(value);
            return true;
          default: return true;
        }
      }
    });
    return { player: proxy, sink };
  }

  window.MF_SINK = { Sink, attach, mediaKeys: MEDIA_KEYS };
})();
