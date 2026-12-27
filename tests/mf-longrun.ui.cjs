// Longer run: a two-and-a-half minute film, played for a while, seeking backwards and forwards,
// measuring how far the painted frame lags the clock. Catches drift and stuck seeks that a
// two-second check cannot see.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { MfBridge } = require('../app/mf-bridge');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = process.env.MFSTREAM || path.join(__dirname, '..', 'native', 'mfstream.exe');
const file = process.env.FIXTURE || path.join(__dirname, 'fixtures', 'long-150s-h264-aac.mp4');

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 700, height: 420, show: true, webPreferences: { preload: path.join(__dirname, 'e2e-preload.cjs'), contextIsolation: true } });
  const bridge = new MfBridge({ binary: exe, send: (p) => { if (!win.isDestroyed()) win.webContents.send('mf:packet', p); } });
  ipcMain.handle('mf:open', async (_e, f) => bridge.open({ file: f, startMs: 0 }));
  ipcMain.on('mf:cmd', (_e, line) => {
    if (line.startsWith('seek ')) bridge.seek(Number(line.slice(5)));
    else if (line === 'play') bridge.play();
    else if (line === 'pause') bridge.pause();
    else if (line.startsWith('rate ')) bridge.setRate(Number(line.slice(5)));
    else if (line === 'quit') bridge.close();
  });
  await win.loadFile(path.join(__dirname, 'mf-sink-e2e.html'));
  const j = (s) => win.webContents.executeJavaScript(s);
  await j('window.__ready');
  const lag = () => j(`(() => { const { player, sink } = window.__t; const t = player.currentTime;
    return { t: +t.toFixed(2), painted: sink.painted, lag: +(t - sink.painted / 1000).toFixed(2), queued: sink.frames.length }; })()`);
  try {
    await j(`window.__t.sink.open(${JSON.stringify(file)}, 0)`);
    await j('window.__t.player.play()');
    const samples = [];
    for (let i = 0; i < 5; i++) { await sleep(4000); samples.push(await lag()); }
    console.log('play samples', JSON.stringify(samples));
    const worstPlay = Math.max(...samples.map((s) => s.lag));
    assert.ok(samples[4].t > 18, 'clock kept running, got ' + samples[4].t);
    assert.ok(worstPlay < 0.6, 'picture stays within 0.6 s of the clock, worst ' + worstPlay);

    const seeks = [];
    for (const target of [120, 15, 90, 3]) {
      await j(`window.__t.player.currentTime = ${target}`);
      await sleep(2500);
      const s = await lag();
      seeks.push({ target, ...s });
      assert.ok(s.t >= target && s.t < target + 2.6, 'clock lands at the seek point ' + target + ', got ' + s.t);
      assert.ok(s.painted >= target * 1000 - 500, 'painted frame at or after ' + target + ' s, got ' + s.painted);
    }
    console.log('seeks', JSON.stringify(seeks));
    assert.ok(Math.max(...seeks.map((s) => s.lag)) < 1.0, 'seek lag stays under a second');
    bridge.close();
    console.log('PASS: 20 s of playback and four seeks on a 150 s film, picture within a second of the clock');
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 180000).unref();
