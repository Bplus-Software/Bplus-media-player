// A whole film, played once, from the first frame to the natural end, at normal speed.
// This is the promise: not a sample, not seeks - the film runs until it ends by itself.
// It takes about two hours, so it is a dispatched workflow of its own, not part of the suite.
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');

const APP = path.join(__dirname, '..', 'edition', 'app');
const FIXTURE = process.env.FIXTURE || path.join(__dirname, 'fixtures', 'full-2h.mp4');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-fullplay-')));
require(path.join(APP, 'main.js'));

app.once('browser-window-created', (_e, win) => {
  win.setContentSize(1000, 640);
  win.webContents.on('console-message', (_ev, _level, message) => console.log('renderer:', message));
  win.webContents.once('did-finish-load', async () => {
    const j = (s) => win.webContents.executeJavaScript(s);
    try {
      await sleep(800);
      const dur = await j(`(() => { playlist.length = 0; playlist.push({ path: ${JSON.stringify(FIXTURE)}, url: ${JSON.stringify(pathToFileURL(FIXTURE).href)}, name: ${JSON.stringify(path.basename(FIXTURE))} }); return playAt(0, true).then(() => true); })()`);
      const total = await j('+player.duration.toFixed(1)');
      console.log('started', JSON.stringify({ duration: total, playing: dur }));
      assert.ok(total > 7000, 'the fixture is the two-hour film, got ' + total);

      const started = Date.now();
      let lastLog = 0, maxLag = 0, samples = 0, lastTime = 0;
      for (;;) {
        await sleep(15000);
        const s = await j(`(() => ({ t: +player.currentTime.toFixed(2), ended: player.ended, paused: player.paused, ready: player.readyState }))()`);
        const wall = (Date.now() - started) / 1000;
        // The end resets the clock to zero, so the last reading is not a lag measurement.
        let lag = 0;
        if (!s.ended) {
          lastTime = s.t;
          lag = Math.abs(s.t - wall);
          if (lag > maxLag) maxLag = lag;
        }
        samples++;
        if (wall - lastLog >= 300) {
          lastLog = wall;
          console.log('progress', JSON.stringify({ played: s.t, wall: +wall.toFixed(0), lag: +lag.toFixed(2), maxLag: +maxLag.toFixed(2),
            heapMB: +(process.memoryUsage().heapUsed / 1048576).toFixed(0) }));
        }
        if (s.ended) {
          // The sink puts the clock back to zero when a film ends, so the end is judged by the last
          // time the film was still playing, not by what the clock says afterwards.
          console.log('finished', JSON.stringify({ played: lastTime, wall: +wall.toFixed(0), samples, maxLag: +maxLag.toFixed(2),
            heapMB: +(process.memoryUsage().heapUsed / 1048576).toFixed(0) }));
          assert.ok(lastTime > total - 30, 'it played to the end of the film, last playing second ' + lastTime + ' of ' + total);
          assert.ok(maxLag < 5, 'the picture stayed with the clock, worst lag ' + maxLag.toFixed(2) + ' s');
          console.log('PASS: the two-hour film played from the first frame to its natural end');
          app.exit(0);
          return;
        }
        if (s.paused || (wall > total + 300)) {
          throw new Error('playback stopped before the end at ' + s.t + ' s: ' + JSON.stringify(s));
        }
      }
    } catch (err) {
      console.error('FAIL', err && err.message);
      app.exit(1);
    }
  });
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 8100000).unref();
