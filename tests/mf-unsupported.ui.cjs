// Files the machine cannot fully decode: an AC3 film must say its sound is missing instead of
// playing silently, an HEVC film must say the machine cannot decode it instead of showing black,
// and a good film opened right afterwards must still play. Runs the edition's own app, so it
// proves what he will actually see.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'edition', 'app');
const fixtures = path.join(__dirname, 'fixtures');
const codecs = path.join(fixtures, 'codecs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(150); } };

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-unsup-')));
require(path.join(APP, 'main.js'));

const osdText = `(() => { const el = document.getElementById('osd'); return el ? (el.textContent || '').trim() : ''; })()`;
const prepState = `(() => { const el = document.getElementById('media-preparation');
  if (!el) return { missing: true };
  return { hidden: el.hidden, text: ((el.querySelector('strong') || {}).textContent || '').trim(),
    name: ((el.querySelector('span') || {}).textContent || '').trim() }; })()`;
const arabic = /[\u0600-\u06FF]/;

app.once('browser-window-created', (_e, win) => {
  win.setContentSize(1000, 640);
  win.webContents.on('console-message', (_ev, _level, message) => console.log('renderer:', message));
  win.webContents.once('did-finish-load', async () => {
    const j = (s) => win.webContents.executeJavaScript(s);
    // A toast hides itself, so keep the first text it shows instead of reading later.
    const firstOsd = async (ms = 20000) => { const t = Date.now(); for (;;) { const v = await j(osdText); if (v) return v; if (Date.now() - t > ms) return ''; await sleep(100); } };
    const clearOsd = () => j(`(() => { const el = document.getElementById('osd'); el.textContent = ''; el.style.opacity = 0; return true; })()`);
    const lang = (l) => j(`(() => { window.bplusPrefs.language = ${JSON.stringify(l)}; if (window.applyChrome) applyChrome(); return window.bplusPrefs.language; })()`);
    const play = async (file) => {
      await clearOsd();
      await j(`(() => { playlist.length = 0; playlist.push({ path: ${JSON.stringify(file)}, url: ${JSON.stringify(pathToFileURL(file).href)}, name: ${JSON.stringify(path.basename(file))} }); return playAt(0, true).then(() => true); })()`);
    };
    const running = (secs = 0.2) => wait(async () => (await j('+player.currentTime.toFixed(3)')) > secs, 15000);
    try {
      await sleep(800);

      // 1) Arabic screen, AC3 sound: the picture plays and the app says why it is silent
      assert.equal(await lang('ar'), 'ar');
      await play(path.join(codecs, 'h264-ac3.mp4'));
      const arMsg = await firstOsd();
      const arMoving = await running();
      const ar = await j(`(() => { const s = window.__mfSink;
        return { w: player.videoWidth, h: player.videoHeight, t: +player.currentTime.toFixed(2),
          sink: !!s, audioUnavailable: s ? s.audioUnavailable : 'no sink' }; })()`);
      console.log('arabic-audio', JSON.stringify({ msg: arMsg, ...ar }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-audio.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(arMsg.length > 0, 'a message appears for undecodable audio');
      assert.ok(/صوت/.test(arMsg) && !/[A-Za-z]/.test(arMsg), 'the Arabic screen shows an Arabic message, got: ' + arMsg);
      assert.equal(ar.audioUnavailable, true, 'the sink knows the sound cannot be decoded');
      assert.ok(ar.w > 0 && ar.h > 0, 'the picture still plays');
      assert.ok(arMoving, 'playback is running, got t=' + ar.t);

      // 2) HEVC: nothing to paint, so the window says the machine cannot decode it, not black
      await play(path.join(codecs, 'h265-aac.mp4'));
      const shown = await wait(async () => { const p = await j(prepState); return p && !p.hidden && p.text.length > 0; }, 25000);
      const hevc = await j(prepState);
      console.log('hevc', JSON.stringify(hevc));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-video.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(shown, 'a message appears for undecodable video, got: ' + JSON.stringify(hevc));
      // Latin names inside an isolate (a codec name, say) are allowed; un-isolated Latin is not.
      assert.ok(/ترميز/.test(hevc.text) && !/[A-Za-z]/.test(hevc.text.replace(/\u2068[^\u2069]*\u2069/g, '')),
        'the Arabic screen explains it in Arabic, got: ' + hevc.text);
      assert.ok(hevc.name.length > 0, 'the message names the film');

      // 3) A good film right after a failed one must play: the app recovers, it does not stay stuck
      await play(path.join(fixtures, 'synthetic-8s-h264-aac.mp4'));
      const recovered = await running(0.2);
      const after = await j(`(() => ({ w: player.videoWidth, h: player.videoHeight, t: +player.currentTime.toFixed(2),
        osd: (document.getElementById('osd') || {}).textContent || '' }))()`);
      console.log('recovery', JSON.stringify(after));
      assert.ok(recovered && after.w > 0, 'the next film plays after an undecodable one, got ' + JSON.stringify(after));

      // 4) English screen: the same AC3 film, one language only
      assert.equal(await lang('en'), 'en');
      await play(path.join(codecs, 'h264-ac3.mp4'));
      const enMsg = await firstOsd();
      // Let the fade-in finish before judging or photographing it: the toast starts at opacity 0
      // and takes a quarter of a second to appear.
      await sleep(500);
      // Say exactly what the toast looks like at the moment of the screenshot.
      const seen = await j(`(() => { const el = document.getElementById('osd'); const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { text: el.textContent, opacity: cs.opacity, z: cs.zIndex, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
          parent: el.parentNode ? el.parentNode.id || el.parentNode.className : null,
          covering: at ? (at.id || at.className || at.tagName) : null,
          sameNode: at === el, connected: el.isConnected }; })()`);
      console.log('english-audio', JSON.stringify({ msg: enMsg, seen }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-english.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(enMsg.length > 0, 'the English screen shows a message');
      assert.ok(/[A-Za-z]/.test(enMsg) && !arabic.test(enMsg), 'English screen shows an English message, got: ' + enMsg);

      console.log('PASS: unsupported sound and video are explained in the app, in the language on screen');
      app.exit(0);
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 180000).unref();
