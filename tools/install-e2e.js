/* Install the published 1.0.53 over an installed 1.0.52 on real Windows, then
 * open the app with a media file and prove it plays.
 *
 *   node tools/install-e2e.js <installedDir> <repoRoot>
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const installDir = process.argv[2];
const EXE = 'Bplus Media Player.exe';
const EXE_PATH = path.join(installDir, EXE);
const SETUP_URL = 'https://github.com/Bplus-Software/Bplus-media-player/releases/download/v1.0.53/Bplus-Media-Player-1.0.53-Setup.exe';

const log = (...a) => console.log('[install]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fileVersion(p) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    `(Get-Item -LiteralPath '${p}').VersionInfo.FileVersion`], { encoding: 'utf8' });
  return String(r.stdout || '').trim();
}

function download(url, dest) {
  const r = spawnSync('powershell', ['-NoProfile', '-Command',
    `$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri '${url}' -OutFile '${dest}' -UseBasicParsing`], { encoding: 'utf8' });
  if (!fs.existsSync(dest) || fs.statSync(dest).size < 1000000) {
    throw new Error('download failed: ' + String(r.stderr || r.stdout || '').slice(-400));
  }
  return fs.statSync(dest).size;
}

async function main() {
  const before = fileVersion(EXE_PATH);
  log('installed version before:', before);
  if (!before.startsWith('1.0.52')) throw new Error('starting install is not 1.0.52 (got ' + before + ')');

  const setup = path.join(os.tmpdir(), 'setup-1.0.53.exe');
  const size = download(SETUP_URL, setup);
  log('downloaded 1.0.53 setup:', size, 'bytes');

  const inst = spawnSync(setup, ['/S'], { encoding: 'utf8', timeout: 600000 });
  log('installer exit:', inst.status);

  const after = fileVersion(EXE_PATH);
  log('installed version after:', after);
  if (!after.startsWith('1.0.53')) throw new Error('install over 1.0.52 did not land 1.0.53 (got ' + after + ')');

  // make a short clip with the app's own ffmpeg, then open it and check playback
  const ffmpeg = path.join(installDir, 'resources', 'ffmpeg', 'ffmpeg.exe');
  const clip = path.join(os.tmpdir(), 'install-play.mp4');
  const mk = spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-pix_fmt', 'yuv420p', clip], { encoding: 'utf8' });
  if (!fs.existsSync(clip)) throw new Error('could not make a clip: ' + String(mk.stderr || '').slice(-300));

  const app = spawn(EXE_PATH, ['--remote-debugging-port=9223', clip], { detached: true, stdio: 'ignore' });
  app.unref();
  await sleep(6000);

  const list = await (await fetch('http://127.0.0.1:9223/json/list')).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('no debuggable page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const evaluate = (expression) => new Promise((res, rej) => {
    const id = Math.floor(Math.random() * 1e6);
    const onMsg = (ev) => {
      try {
        const m = JSON.parse(ev.data);
        if (m.id === id) { ws.removeEventListener('message', onMsg); res(m.result && m.result.result && m.result.result.value); }
      } catch (_) {}
    };
    ws.addEventListener('message', onMsg);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
    setTimeout(() => rej(new Error('evaluate timeout')), 8000);
  });
  const probe = "(() => { const v = document.querySelector('#player'); if (!v) return { video: false }; v.muted = true; if (v.paused) v.play().catch(() => {}); return { video: true, src: (v.currentSrc || '').split(/[\\\\/]/).pop(), paused: v.paused, t: v.currentTime, d: v.duration }; })()";
  const s1 = await evaluate(probe);
  await sleep(3000);
  const s2 = await evaluate(probe);
  log('playback first:', JSON.stringify(s1));
  log('playback after 3s:', JSON.stringify(s2));
  ws.close();
  spawnSync('taskkill', ['/PID', String(app.pid), '/T', '/F']);

  if (!s2 || !s2.video) throw new Error('no video element');
  if (!(s2.d > 0)) throw new Error('the file did not load');
  if (!(s2.t > 0.5)) throw new Error('playback did not advance (' + s2.t + ')');
  log('INSTALL OVER OK', before, '->', after, '| played', s2.src, s2.t.toFixed(2), 'of', s2.d.toFixed(2));
}

main().catch((e) => { console.log('[install] FAILED', String((e && e.message) || e)); process.exit(1); });
