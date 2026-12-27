// Runs the edition's own app on Windows, with the helper beside it, and plays the fixture the way
// a user would. Proves the switch: the app chooses Windows' decoders by itself, not the test.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'edition', 'app');
console.log('harness env BPLUS_MF_FORCE=' + JSON.stringify(process.env.BPLUS_MF_FORCE));
const fixture = process.env.FIXTURE || path.join(__dirname, 'fixtures', 'synthetic-8s-h264-aac.mp4');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (fn, ms = 20000) => { const t = Date.now(); for (;;) { if (await fn()) return true; if (Date.now() - t > ms) return false; await sleep(100); } };

assert.ok(fs.existsSync(path.join(path.dirname(APP), 'native', 'mfstream.exe')), 'helper must sit at edition/native/mfstream.exe');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-edition-')));
require(path.join(APP, 'main.js'));

app.once('browser-window-created', (_e, win) => {
  win.setContentSize(1000, 640);
  win.webContents.once('did-finish-load', async () => {
    const j = (s) => win.webContents.executeJavaScript(s);
    try {
      await sleep(800);
      const wiring = await j(`({ mf: !!(window.bplus && window.bplus.mf), sink: !!window.MF_SINK })`);
      assert.deepEqual(wiring, { mf: true, sink: true }, 'bridge and sink are present in the app');

      // Ask the app's own engine what it would do with this file, so a wrong decision is visible
      // instead of only showing up as the wrong picture path.
      const prepared = await j(`window.bplus.prepareMedia(${JSON.stringify(fixture)}, false, null, null)`);
      console.log('prepare', JSON.stringify(prepared));
      const entry = { path: fixture, url: pathToFileURL(fixture).href, name: 'film.mp4' };
      await j(`(() => { window.bplusPrefs.autoplay = true; playlist.push(${JSON.stringify(entry)}); return playAt(0, true).then(() => true); })()`);
      const ready = await wait(() => j('player.videoWidth > 0 && player.readyState >= 2'));
      if (!ready) {
        const diag = await j(`(() => ({
          readyState: player.readyState, vw: player.videoWidth, paused: player.paused,
          canvas: !!document.querySelector('.mf-canvas'),
          error: (player.error && player.error.message) || null }))()`);
        console.log('diag', JSON.stringify(diag));
        const logPath = path.join(app.getPath('userData'), 'mf.log');
        console.log('mf.log', fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8').slice(-1500) : '(none)');
      }
      assert.ok(ready, 'the player reported a picture');
      await sleep(1200);
      const state = await j(`(() => {
        const c = document.querySelector('.mf-canvas');
        return { w: player.videoWidth, h: player.videoHeight, t: +player.currentTime.toFixed(2), paused: player.paused,
          sinkActive: !!(c && c.style.display === 'block'), canvas: c ? [c.width, c.height] : null,
          audio: !!document.querySelector('video') && player.muted }; })()`);
      console.log('state', JSON.stringify(state));
      assert.equal(state.w, 640);
      assert.equal(state.h, 360);
      assert.ok(state.t > 0.5, 'clock runs, got ' + state.t);
      assert.equal(state.sinkActive, true, 'the app opened the Windows-decoder sink by itself');
      const shot = await win.webContents.capturePage();
      fs.writeFileSync(path.join(__dirname, 'out-edition.png'), shot.toPNG());
      console.log('PASS: the edition chose Windows decoders on its own and painted the film');
      app.exit(0);
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 90000).unref();
