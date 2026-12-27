const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { MfBridge } = require('../app/mf-bridge');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = process.env.MFSTREAM || path.join(__dirname, '..', 'native', 'build', 'Release', 'mfstream.exe');
const file = process.env.FIXTURE || path.join(__dirname, 'fixtures', 'synthetic-8s-h264-aac.mp4');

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
  try {
    await j(`window.__t.sink.open(${JSON.stringify(file)}, 0)`);
    await j('window.__t.player.play()');
    await sleep(2000);
    const play = await j(`(() => { const { player, sink } = window.__t;
      return { t: +player.currentTime.toFixed(2), painted: sink.painted, painter: sink.painter, w: player.videoWidth, h: player.videoHeight,
        audioScheduled: sink.audioScheduled, paused: player.paused }; })()`);
    console.log('play', JSON.stringify(play));
    assert.ok(play.t > 1.2 && play.t < 3.2, 'clock advanced with real decoding, got ' + play.t);
    assert.ok(play.painted >= 1000, 'painted a decoded frame, got ' + play.painted);
    assert.equal(play.w, 640);
    assert.equal(play.h, 360);
    assert.ok(play.audioScheduled >= 10, 'scheduled real PCM, got ' + play.audioScheduled);
    const shot = await win.webContents.capturePage();
    fs.writeFileSync(path.join(__dirname, 'out-e2e.png'), shot.toPNG());
    const seek = await j(`(async () => { const { player, sink } = window.__t; player.currentTime = 6.0;
      await new Promise(r => setTimeout(r, 1200));
      return { t: +player.currentTime.toFixed(2), painted: sink.painted }; })()`);
    console.log('seek', JSON.stringify(seek));
    assert.ok(seek.t > 6.0 && seek.t < 7.6, 'clock continues after seek, got ' + seek.t);
    assert.ok(seek.painted >= 6000, 'painted a frame after the seek point, got ' + seek.painted);
    bridge.close();
    console.log('PASS: real Media Foundation decode reached the renderer and the clock');
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 90000).unref();
