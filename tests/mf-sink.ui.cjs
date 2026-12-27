const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 480, height: 320, show: true, webPreferences: { nodeIntegration: false, contextIsolation: true } });
  await win.loadFile(path.join(__dirname, 'mf-sink.html'));
  const wc = win.webContents;
  const j = (s) => wc.executeJavaScript(s);
  const result = {};
  try {
    result.attach = await j(`(() => {
      const bridge = mockBridge();
      const { player, sink } = MF_SINK.attach(document.getElementById('player'), bridge);
      window.__t = { bridge, player, sink };
      sink.ensureCanvas();
      return { hasProxy: !!player, painter: sink.painter };
    })()`);
    result.open = await j(`(async () => {
      const { player, sink, bridge } = window.__t;
      let meta = 0; player.addEventListener('loadedmetadata', () => meta++);
      await sink.open('C:/films/film.mp4', 0);
      bridge.start();
      return { meta, duration: player.duration, readyState: player.readyState, active: sink.active };
    })()`);
    assert.equal(result.open.meta, 1);
    assert.equal(result.open.duration, 8);
    assert.equal(result.open.active, true);

    await j(`(() => { window.__t.events = { play: 0, playing: 0, timeupdate: 0, pause: 0, seeking: 0, seeked: 0, ended: 0 };
      for (const ev of Object.keys(window.__t.events)) window.__t.player.addEventListener(ev, () => window.__t.events[ev]++); return true; })()`);
    await j(`window.__t.player.play()`);
    await sleep(1200);
    result.playing = await j(`(() => { const { player, sink, bridge, events } = window.__t;
      return { t: +player.currentTime.toFixed(2), paused: player.paused, painted: sink.painted, painter: sink.painter,
        framesSent: bridge.state.framesSent, audioSent: bridge.state.audioSent, audioScheduled: sink.audioScheduled,
        events, canvasShown: sink.canvas.style.display, videoHidden: sink.video.style.visibility }; })()`);
    assert.ok(result.playing.t > 0.6 && result.playing.t < 2.0, 'clock advanced ~1s, got ' + result.playing.t);
    assert.equal(result.playing.paused, false);
    assert.ok(result.playing.painted >= 400, 'painted a frame at 0.4s or later, got ' + result.playing.painted);
    assert.ok(result.playing.audioScheduled >= 10, 'scheduled PCM chunks, got ' + result.playing.audioScheduled);
    assert.equal(result.playing.canvasShown, 'block');
    assert.equal(result.playing.videoHidden, 'hidden');
    assert.equal(result.playing.events.play, 1);
    assert.ok(result.playing.events.timeupdate >= 2, 'timeupdate fired');

    const shot1 = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, 'out-mf-sink-1.png'), shot1.toPNG());
    await sleep(400);
    const shot2 = await wc.capturePage();
    fs.writeFileSync(path.join(__dirname, 'out-mf-sink-2.png'), shot2.toPNG());
    result.motion = { b1: shot1.toPNG().length, b2: shot2.toPNG().length, differ: !shot1.toPNG().equals(shot2.toPNG()) };
    assert.equal(result.motion.differ, true, 'the picture changes between two captures');

    result.seek = await j(`(async () => { const { player, sink, bridge } = window.__t;
      player.currentTime = 5.5; await new Promise(r => setTimeout(r, 700));
      return { t: +player.currentTime.toFixed(2), seeks: bridge.state.seeks, painted: sink.painted, seeking: player.seeking }; })()`);
    assert.equal(result.seek.seeks[0], 5500);
    assert.ok(result.seek.t > 5.5 && result.seek.t < 6.6, 'clock continues from the seek point, got ' + result.seek.t);
    assert.ok(result.seek.painted >= 5500, 'painted a frame at or after the seek point');

    result.pause = await j(`(async () => { const { player } = window.__t;
      player.pause(); const a = player.currentTime; await new Promise(r => setTimeout(r, 500));
      return { a: +a.toFixed(2), b: +player.currentTime.toFixed(2), paused: player.paused, events: window.__t.events }; })()`);
    assert.equal(result.pause.paused, true);
    assert.ok(Math.abs(result.pause.b - result.pause.a) < 0.05, 'clock stops while paused');

    result.rate = await j(`(async () => { const { player } = window.__t; player.play(); player.playbackRate = 2;
      const a = player.currentTime; await new Promise(r => setTimeout(r, 600)); const b = player.currentTime;
      player.playbackRate = 1; return { advanced: +(b - a).toFixed(2) }; })()`);
    assert.ok(result.rate.advanced > 0.8, 'double rate advances faster, got ' + result.rate.advanced);

    result.end = await j(`(async () => { const { player } = window.__t; player.currentTime = 7.6;
      await new Promise(r => setTimeout(r, 900)); return { t: +player.currentTime.toFixed(2), ended: player.ended, paused: player.paused, events: window.__t.events }; })()`);
    assert.equal(result.end.ended, true);
    assert.equal(result.end.events.ended, 1);

    console.log(JSON.stringify(result, null, 1));
    console.log('PASS: sink paints, clocks, plays PCM, seeks, pauses, changes rate and ends');
    app.exit(0);
  } catch (e) {
    console.error(JSON.stringify(result, null, 1));
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 60000).unref();
