// Files the machine cannot fully decode: an AC3 film must say its sound is missing instead of
// playing silently, and an HEVC film must say the video format is unsupported instead of showing
// black. Runs the edition's own app, so it proves what he will actually see.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'edition', 'app');
const fixtures = path.join(__dirname, 'fixtures', 'codecs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(150); } };

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-unsup-')));
require(path.join(APP, 'main.js'));

const osdText = `(() => { const el = document.getElementById('osd'); return el ? (el.textContent || '').trim() : ''; })()`;
const prepState = `(() => { const el = document.getElementById('media-preparation');
  if (!el) return { missing: true };
  return { hidden: el.hidden, text: ((el.querySelector('strong') || {}).textContent || '').trim(),
    name: ((el.querySelector('span') || {}).textContent || '').trim() }; })()`;

app.once('browser-window-created', (_e, win) => {
  win.setContentSize(1000, 640);
  win.webContents.on('console-message', (_ev, _level, message) => console.log('renderer:', message));
  win.webContents.once('did-finish-load', async () => {
    const j = (s) => win.webContents.executeJavaScript(s);
    // The app hides a toast by itself, so keep the first text it shows instead of reading later.
    const firstOsd = async (ms = 20000) => { const t = Date.now(); for (;;) { const v = await j(osdText); if (v) return v; if (Date.now() - t > ms) return ''; await sleep(100); } };
    const clearOsd = () => j(`(() => { const el = document.getElementById('osd'); el.textContent = ''; el.style.opacity = 0; return true; })()`);
    const play = async (file) => {
      await clearOsd();
      await j(`(() => { playlist.length = 0; playlist.push({ path: ${JSON.stringify(file)}, url: ${JSON.stringify(pathToFileURL(file).href)}, name: ${JSON.stringify(path.basename(file))} }); return playAt(0, true).then(() => true); })()`);
    };
    try {
      await sleep(800);

      // 1) AC3 audio: the picture plays, the sound cannot be decoded, and the app says so
      await play(path.join(fixtures, 'h264-ac3.mp4'));
      const ac3Msg = await firstOsd();
      // The message appears when the file opens; give the clock a moment to prove the picture runs.
      const moving = await wait(async () => (await j('+player.currentTime.toFixed(3)')) > 0.2, 15000);
      const ac3 = await j(`(() => { const s = window.__mfSink;
        return { lang: window.bplusPrefs.language, w: player.videoWidth, h: player.videoHeight,
          t: +player.currentTime.toFixed(2), sink: !!s, audioUnavailable: s ? s.audioUnavailable : 'no sink' }; })()`);
      console.log('ac3', JSON.stringify({ msg: ac3Msg, ...ac3 }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-audio.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(ac3Msg.length > 0, 'a message appears for undecodable audio');
      assert.ok(/صوت|sound|audio/i.test(ac3Msg), 'the message talks about the sound, got: ' + ac3Msg);
      assert.equal(ac3.audioUnavailable, true, 'the sink knows the sound cannot be decoded');
      assert.ok(ac3.w > 0 && ac3.h > 0, 'the picture still plays');
      assert.ok(moving, 'playback is running, got t=' + ac3.t);

      // 2) HEVC: nothing to paint, so the window says the format is unsupported rather than black
      await play(path.join(fixtures, 'h265-aac.mp4'));
      const shown = await wait(async () => { const p = await j(prepState); return p && !p.hidden && p.text.length > 0; }, 25000);
      const hevc = await j(prepState);
      console.log('hevc', JSON.stringify(hevc));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-video.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(shown, 'a message appears for undecodable video, got: ' + JSON.stringify(hevc));
      assert.ok(/ترميز|فيديو|decode|format|video/i.test(hevc.text), 'the message says the film cannot be decoded, got: ' + hevc.text);
      assert.ok(hevc.name.length > 0, 'the message names the film');

      // 3) one language per screen: the same AC3 film with English chosen
      const en = await j(`(() => { window.bplusPrefs.language = 'en'; if (window.applyChrome) applyChrome(); return window.bplusPrefs.language; })()`);
      await play(path.join(fixtures, 'h264-ac3.mp4'));
      const enMsg = await firstOsd();
      console.log('english', JSON.stringify({ lang: en, msg: enMsg }));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-english.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(enMsg.length > 0, 'the English screen shows a message');
      assert.ok(/[A-Za-z]/.test(enMsg) && !/[\u0600-\u06FF]/.test(enMsg), 'English screen shows an English message, got: ' + enMsg);

      console.log('PASS: unsupported audio and video are explained in the app, in the language on screen');
      app.exit(0);
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 150000).unref();
