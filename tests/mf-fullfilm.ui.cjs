// A full-length film: two hours, played for a while, seeking deep into it, watching how far the
// picture lags the clock and how much memory the app and the decoder take.
const { app, BrowserWindow, ipcMain } = require('electron');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const { MfBridge } = require('../app/mf-bridge');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const exe = process.env.MFSTREAM || path.join(__dirname, '..', 'native', 'mfstream.exe');
const file = process.env.FIXTURE || path.join(__dirname, 'fixtures', 'full-2h.mp4');

function helperMemoryMb(pid) {
  try {
    const out = execFileSync('tasklist', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
    const m = out.match(/"[^"]*","(\d+)","[^"]*","([\d, ]+) K"/);
    return m ? Math.round(Number(m[2].replace(/[^\d]/g, '')) / 1024) : null;
  } catch (e) { return null; }
}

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
  const sample = async () => {
    const s = await j(`(() => { const { player, sink } = window.__t; const t = player.currentTime;
      return { t: +t.toFixed(2), painted: sink.painted, lag: +(t - sink.painted / 1000).toFixed(2), queued: sink.frames.length, duration: player.duration }; })()`);
    const pid = bridge.child && bridge.child.pid;
    const metrics = app.getAppMetrics().map((m) => ({ type: m.type, mb: Math.round(m.memory.workingSetSize / 1024) }));
    const appMb = metrics.reduce((a, m) => a + m.mb, 0);
    return { ...s, helperMb: pid ? helperMemoryMb(pid) : null, appMb };
  };
  try {
    await j(`window.__t.sink.open(${JSON.stringify(file)}, 0)`);
    const opened = await sample();
    console.log('opened', JSON.stringify(opened));
    assert.ok(opened.duration > 7100 && opened.duration < 7300, 'duration read as two hours, got ' + opened.duration);
    await j('window.__t.player.play()');
    const play = [];
    for (let i = 0; i < 6; i++) { await sleep(5000); play.push(await sample()); }
    console.log('play samples', JSON.stringify(play));
    assert.ok(play[5].t > 28, 'clock kept running, got ' + play[5].t);
    const worstLag = Math.max(...play.map((s) => s.lag));
    assert.ok(worstLag < 1.0, 'picture within a second of the clock, worst ' + worstLag);

    const seeks = [];
    for (const target of [3900, 7000, 1800, 60, 5400]) {
      await j(`window.__t.player.currentTime = ${target}`);
      await sleep(3000);
      const s = await sample();
      seeks.push({ target, ...s });
      assert.ok(s.t >= target && s.t < target + 3.2, 'clock lands at ' + target + ', got ' + s.t);
      assert.ok(s.painted >= target * 1000 - 1500, 'painted at or near ' + target + ' s, got ' + s.painted);
    }
    console.log('seeks', JSON.stringify(seeks));
    const worstSeekLag = Math.max(...seeks.map((s) => s.lag));
    assert.ok(worstSeekLag < 2.0, 'seek lag under two seconds, worst ' + worstSeekLag);

    const growth = play[5].appMb - play[0].appMb;
    const helperGrowth = (play[5].helperMb || 0) - (play[0].helperMb || 0);
    console.log('memory', JSON.stringify({ appStart: play[0].appMb, appEnd: play[5].appMb, helperStart: play[0].helperMb, helperEnd: play[5].helperMb }));
    assert.ok(growth < 300, 'app memory growth stays under 300 MB, got ' + growth);
    assert.ok(Math.abs(helperGrowth) < 300, 'helper memory growth stays under 300 MB, got ' + helperGrowth);

    bridge.close();
    console.log('PASS: two-hour film, 30 s of playback and five deep seeks, picture within a second, memory flat');
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 240000).unref();
