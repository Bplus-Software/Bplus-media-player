// What the widening actually does, in the app he will run: a film whose sound Windows cannot
// decode (AC3) and a film whose picture Windows cannot decode (HEVC) now play through the
// bundled decoder instead of warning about them. A file that is damaged must still be explained
// rather than showing a black window. Runs the edition's own app.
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
    const firstOsd = async (ms = 8000) => { const t = Date.now(); for (;;) { const v = await j(osdText); if (v) return v; if (Date.now() - t > ms) return ''; await sleep(100); } };
    const clearOsd = () => j(`(() => { const el = document.getElementById('osd'); el.textContent = ''; el.style.opacity = 0; return true; })()`);
    const lang = (l) => j(`(() => { window.bplusPrefs.language = ${JSON.stringify(l)}; if (window.applyChrome) applyChrome(); return window.bplusPrefs.language; })()`);
    const play = async (file) => {
      await clearOsd();
      await j(`(() => { playlist.length = 0; playlist.push({ path: ${JSON.stringify(file)}, url: ${JSON.stringify(pathToFileURL(file).href)}, name: ${JSON.stringify(path.basename(file))} }); return playAt(0, true).then(() => true); })()`);
    };
    const running = (secs = 0.2) => wait(async () => (await j('+player.currentTime.toFixed(3)')) > secs, 15000);
    const sinkState = () => j(`(() => { const s = window.__mfSink;
      return { w: player.videoWidth, h: player.videoHeight, t: +player.currentTime.toFixed(2),
        sink: !!s, painted: s ? s.painted : -1, audioScheduled: s ? s.audioScheduled : -1,
        audioUnavailable: s ? !!s.audioUnavailable : 'no sink' }; })()`);
    try {
      await sleep(800);

      // 1) AC3 sound, Arabic screen: it plays with sound, and it no longer says the sound is missing.
      assert.equal(await lang('ar'), 'ar');
      await play(path.join(codecs, 'h264-ac3.mp4'));
      const arMoving = await running();
      const arMsg = await firstOsd(1500);
      const ar = await sinkState();
      console.log('ac3', JSON.stringify({ msg: arMsg, ...ar }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-audio.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(arMoving, 'the AC3 film plays, got t=' + ar.t);
      assert.ok(ar.w > 0 && ar.h > 0, 'the picture is there, got ' + ar.w + 'x' + ar.h);
      assert.equal(ar.audioUnavailable, false, 'the sound is no longer reported as missing');
      assert.ok(ar.audioScheduled > 0, 'audio reached the sound path, scheduled ' + ar.audioScheduled);
      assert.ok(!/صوت|ترميز/.test(arMsg), 'no warning about the sound, got: ' + arMsg);

      // 2) HEVC picture, Arabic screen: it paints frames instead of saying the machine cannot decode it.
      await play(path.join(codecs, 'h265-aac.mp4'));
      const hevcMoving = await running();
      const prepAfterHevc = await j(prepState);
      const hevc = await sinkState();
      console.log('hevc', JSON.stringify({ prep: prepAfterHevc, ...hevc }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-video.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(hevcMoving, 'the HEVC film plays, got t=' + hevc.t);
      assert.ok(hevc.w > 0 && hevc.h > 0, 'the HEVC picture is there, got ' + hevc.w + 'x' + hevc.h);
      assert.ok(hevc.painted > 0, 'frames reached the painter, painted ' + hevc.painted);
      assert.ok(!prepAfterHevc || prepAfterHevc.hidden, 'no "cannot decode" panel, got ' + JSON.stringify(prepAfterHevc));

      // 3) A good film right after must still play.
      await play(path.join(fixtures, 'synthetic-8s-h264-aac.mp4'));
      const recovered = await running(0.2);
      const after = await sinkState();
      console.log('recovery', JSON.stringify(after));
      assert.ok(recovered && after.w > 0, 'the next film plays, got ' + JSON.stringify(after));

      // 4) A damaged file is still explained, in English, instead of a black window.
      assert.equal(await lang('en'), 'en');
      const broken = path.join(app.getPath('temp'), 'bplus-damaged-' + process.pid + '.mp4');
      fs.writeFileSync(broken, Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(40000, 0x5a)]));
      await play(broken);
      const shown = await wait(async () => { const p = await j(prepState); return p && !p.hidden && p.text.length > 0; }, 30000);
      const damaged = await j(prepState);
      console.log('damaged', JSON.stringify(damaged));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-english.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(shown, 'the damaged file is explained, got ' + JSON.stringify(damaged));
      assert.ok(/[A-Za-z]/.test(damaged.text) && !arabic.test(damaged.text), 'the English screen explains it in English, got: ' + damaged.text);
      assert.ok(damaged.name.length > 0, 'the message names the file');
      fs.unlinkSync(broken);

      console.log('PASS: AC3 and HEVC play through the bundled decoder, and a damaged file is still explained');
      app.exit(0);
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 180000).unref();
