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

app.once('browser-window-created', (_e, win) => {
  win.setContentSize(1000, 640);
  win.webContents.once('did-finish-load', async () => {
    const j = (s) => win.webContents.executeJavaScript(s);
    const play = async (file) => {
      await j(`(() => { playlist.length = 0; playlist.push({ path: ${JSON.stringify(file)}, url: ${JSON.stringify(pathToFileURL(file).href)}, name: ${JSON.stringify(path.basename(file))} }); return playAt(0, true).then(() => true); })()`);
    };
    try {
      await sleep(800);
      // 1) AC3 audio: the picture plays, the sound cannot be decoded
      await play(path.join(fixtures, 'h264-ac3.mp4'));
      const ok1 = await wait(async () => (await j(osdText)).length > 0);
      await sleep(400);
      const ac3 = await j(`(() => { const el = document.getElementById('osd'); const s = window.__mfSink;
        return { osd: el ? el.textContent : 'no element', cls: el ? el.className : '', lang: window.bplusPrefs.language,
          w: player.videoWidth, h: player.videoHeight, t: +player.currentTime.toFixed(2),
          sink: !!s, audioUnavailable: s ? s.audioUnavailable : 'no sink', active: s ? s.active : null }; })()`);
      console.log('ac3', JSON.stringify(ac3));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-audio.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(ok1, 'a message appears for undecodable audio');
      assert.ok(/صوت|audio/i.test(ac3.osd), 'the message talks about sound, got: ' + ac3.osd);
      assert.ok(ac3.w > 0, 'the picture still plays');

      // 2) HEVC: nothing to paint, so say so rather than show black
      await play(path.join(fixtures, 'h265-aac.mp4'));
      await sleep(2500);
      const hevc = await j(`(() => ({ osd: (document.getElementById('osd') || {}).textContent || '', lang: window.bplusPrefs.language,
        w: player.videoWidth, h: player.videoHeight }))()`);
      console.log('hevc', JSON.stringify(hevc));
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-video.png'), (await win.webContents.capturePage()).toPNG());
      assert.ok(/ترميز|format|video|فيديو/i.test(hevc.osd), 'the message talks about the video format, got: ' + hevc.osd);

      // 3) one language per screen: the same run with English chosen
      const en = await j(`(() => { window.bplusPrefs.language = 'en'; if (window.applyChrome) applyChrome(); return window.bplusPrefs.language; })()`);
      await play(path.join(fixtures, 'h264-ac3.mp4'));
      const okEn = await wait(async () => (await j(osdText)).length > 0);
      const enText = await j(osdText);
      console.log('english', JSON.stringify({ lang: en, osd: enText }));
      assert.ok(okEn && /[A-Za-z]/.test(enText) && !/[\u0600-\u06FF]/.test(enText), 'English screen shows an English message, got: ' + enText);
      fs.writeFileSync(path.join(__dirname, 'out-unsupported-english.png'), (await win.webContents.capturePage()).toPNG());

      console.log('PASS: unsupported audio and video are explained in the app, in the language on screen');
      app.exit(0);
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 120000).unref();
