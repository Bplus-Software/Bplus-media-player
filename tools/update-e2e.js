/* End-to-end check of the small-update launch path, run on a Windows runner.
 *
 *   1. the installed 1.0.52 gets the new updater files and a bumped version,
 *      so the starting install is one that actually carries the updater
 *   2. a payload is built from that install (as the release build does)
 *   3. the app is started the normal way
 *   4. the swap helper is started the way the app starts it: the app's own exe
 *      with ELECTRON_RUN_AS_NODE=1
 *   5. the app exits, the helper replaces the exe and the asar, then starts the
 *      app again
 *   6. the relaunched app writes its version to startup.log, which is checked
 *
 * usage: node update-e2e.js <installDir> <branchRoot>
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const installDir = process.argv[2];
const branchRoot = process.argv[3] || process.cwd();
const EXE = 'Bplus Media Player.exe';
const asar = require('@electron/asar');

// Pack with the asar CLI: the JS API produced a package whose header pointed at
// the wrong offsets on Windows, which corrupted package.json on extraction.
function pack(src, dest) {
  // Call the CLI's JS entry with node directly: going through npx with a shell
  // splits the install path at its spaces on Windows, and the pack silently
  // produced a folder instead of an archive.
  const cli = require.resolve('@electron/asar/bin/asar.js');
  const r = spawnSync(process.execPath, [cli, 'pack', src, dest], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('asar pack failed: ' + r.status);
  const st = fs.statSync(dest);
  if (st.isDirectory()) throw new Error('asar pack produced a directory at ' + dest);
  log('packed', dest, st.size, 'bytes');
}

const log = (...a) => console.log('[e2e]', ...a);

// Extract with the CLI as well: the library's extractAll wrote package.json from
// the wrong place in the archive on Windows.
function extract(archive, dir) {
  const cli = require.resolve('@electron/asar/bin/asar.js');
  const r = spawnSync(process.execPath, [cli, 'extract', archive, dir], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('asar extract failed: ' + r.status);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

function appDataRoot() {
  return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'));
}

function findStartupLogs() {
  const out = [];
  const root = appDataRoot();
  for (const name of fs.readdirSync(root)) {
    const p = path.join(root, name, 'startup.log');
    if (fs.existsSync(p)) out.push(p);
  }
  return out;
}

function patchMain(mainPath) {
  let s = fs.readFileSync(mainPath, 'utf8');
  if (s.includes('startup.log')) return false;
  const line = "try{require('fs').appendFileSync(require('path').join(require('electron').app.getPath('userData'),'startup.log'),new Date().toISOString()+' version '+require('electron').app.getVersion()+'\\n')}catch(e){}\n";
  s = line + s;
  fs.writeFileSync(mainPath, s);
  return true;
}

function setVersion(pkgPath, version) {
  const p = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  p.version = version;
  fs.writeFileSync(pkgPath, JSON.stringify(p, null, 2));
}

function isRunning(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return false; }
}

async function main() {
  const liveAsar = path.join(installDir, 'resources', 'app.asar');
  const work = path.join(os.tmpdir(), 'e2e');
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });

  // 1. starting install = 1.0.52 + the new updater + version 1.0.53
  const startExtract = path.join(work, 'start');
  extract(liveAsar, startExtract);
  for (const f of ['update-pkg.js', 'update-swap.js']) {
    fs.copyFileSync(path.join(branchRoot, 'app', f), path.join(startExtract, 'app', f));
  }
  // the swap helper is shipped as a real file beside app.asar, as the build does
  fs.copyFileSync(path.join(branchRoot, 'app', 'update-swap.js'), path.join(installDir, 'resources', 'update-swap.js'));
  patchMain(path.join(startExtract, 'app', 'main.js'));
  setVersion(path.join(startExtract, 'package.json'), '1.0.53');
  // pack to a fresh path and copy over the installed archive: packing onto an
  // existing asar in place left the header offsets pointing at stale data.
  const tmpAsar = path.join(work, 'app-1.0.53.asar');
  pack(startExtract, tmpAsar);
  const roundTrip = JSON.parse(asar.extractFile(tmpAsar, 'package.json').toString('utf8'));
  log('round trip version', roundTrip.version);
  if (roundTrip.version !== '1.0.53') throw new Error('packed asar reads back wrong package.json');
  fs.copyFileSync(tmpAsar, liveAsar);
  log('starting install prepared with the updater, version 1.0.53');

  // 2. payload for 1.0.54
  const nextTree = path.join(work, 'next');
  extract(liveAsar, nextTree);
  log('nextTree entries:', fs.readdirSync(nextTree).join(','));
  log('nextTree/package.json head:', fs.readFileSync(path.join(nextTree, 'package.json'), 'utf8').slice(0, 120).replace(/\s+/g, ' '));
  fs.writeFileSync(path.join(nextTree, 'E2E_MARKER.txt'), 'reached 1.0.54');
  setVersion(path.join(nextTree, 'package.json'), '1.0.54');
  const nextAsar = path.join(work, 'app-1.0.54.asar');
  pack(nextTree, nextAsar);

  const buildDir = path.join(work, 'build54');
  fs.cpSync(installDir, buildDir, { recursive: true });
  fs.copyFileSync(nextAsar, path.join(buildDir, 'resources', 'app.asar'));

  const payloadDir = path.join(work, 'payload');
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const r = spawnSync(py, [
    path.join(branchRoot, 'tools', 'make_update_manifest.py'), installDir, buildDir, '1.0.54', payloadDir
  ], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('payload build failed');

  // serve the payload
  const http = require('http');
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.replace(/^\//, ''));
    const p = path.join(payloadDir, name);
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Length': fs.statSync(p).size });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise(res => server.listen(8765, '127.0.0.1', res));

  // 3. stage with the app's own code
  const pkg = require(path.join(branchRoot, 'app', 'update-pkg.js'));
  const staged = await pkg.stage({
    manifestUrl: 'http://127.0.0.1:8765/update-1.0.54.json',
    blobUrl: 'http://127.0.0.1:8765/update-1.0.54.bin',
    installDir, exeName: EXE, stagingDir: path.join(installDir, '.stage'),
    version: '1.0.54', onProgress: (g, t) => log('downloaded', g, 'of', t)
  });
  log('stage result', JSON.stringify(staged));
  if (!staged.ok) throw new Error('staging failed: ' + staged.reason);
  server.close();

  // 4. start the app the normal way
  const exePath = path.join(installDir, EXE);
  const app1 = spawn(exePath, [], { detached: true, stdio: 'ignore' });
  app1.unref();
  await sleep(6000);
  if (!isRunning(app1.pid)) throw new Error('app did not stay running');
  log('app running, pid', app1.pid);

  // 5. start the helper exactly the way the app does
  const helper = path.join(installDir, 'resources', 'update-swap.js');
  if (!fs.existsSync(helper)) throw new Error('helper missing from the install');
  const ls = fs.statSync(liveAsar);
  log('liveAsar isDirectory', ls.isDirectory(), 'size', ls.size, 'mode', ls.mode.toString(8));
  log('resources listing:', fs.readdirSync(path.join(installDir, 'resources')).join(','));
  const swapLog = path.join(work, 'swap.log');
  const helperOut = path.join(work, 'helper.out.log');
  const cfg = JSON.stringify({
    pid: app1.pid, installDir, exeName: EXE, stagingDir: staged.plan.stagingDir,
    files: staged.plan.files, execPath: exePath, logFile: swapLog
  });
  const hfd = fs.openSync(helperOut, 'a');
  const swap = spawn(exePath, [helper, cfg], {
    detached: true, stdio: ['ignore', hfd, hfd],
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' })
  });
  swap.unref();
  log('helper started with ELECTRON_RUN_AS_NODE, pid', swap.pid);
  await sleep(1500);

  // 6. the app exits (as it would when the user quits for an update)
  spawnSync('taskkill', ['/PID', String(app1.pid), '/T', '/F']);
  log('app closed');

  // 7. wait for the swap and the relaunch
  let relaunched = null;
  for (let i = 0; i < 60; i++) {
    await sleep(1000);
    const out = spawnSync('powershell', ['-NoProfile', '-Command',
      "(Get-Process -Name 'Bplus Media Player' -ErrorAction SilentlyContinue | Select-Object -First 1).Id"], { encoding: 'utf8' });
    const pid = parseInt((out.stdout || '').trim(), 10);
    if (pid && pid !== app1.pid) { relaunched = pid; break; }
  }
  const dumpSwapLog = () => {
    try { log('helper log:\n' + fs.readFileSync(swapLog, 'utf8')); } catch (e) { log('helper log missing'); }
    try { log('helper output:\n' + fs.readFileSync(helperOut, 'utf8')); } catch (e) {}
    try { log('staging dir left behind:', fs.existsSync(staged.plan.stagingDir)); } catch (e) {}
  };
  if (!relaunched) { dumpSwapLog(); throw new Error('app did not relaunch after the swap'); }
  log('app relaunched, pid', relaunched);
  await sleep(6000);

  // 8. what the relaunched app says about itself
  const logs = findStartupLogs();
  log('startup logs', logs);
  let last = '';
  for (const p of logs) {
    const lines = fs.readFileSync(p, 'utf8').trim().split(/\r?\n/);
    last = lines[lines.length - 1] || last;
  }
  log('last startup line:', last);
  const installedAsarVersion = JSON.parse(asar.extractFile(path.join(installDir, 'resources', 'app.asar'), 'package.json')).version;
  log('installed asar version:', installedAsarVersion);
  spawnSync('taskkill', ['/PID', String(relaunched), '/T', '/F']);
  if (!/version 1\.0\.54/.test(last)) { dumpSwapLog(); throw new Error('relaunched app did not report 1.0.54 (got: ' + last + ')'); }
  if (installedAsarVersion !== '1.0.54') { dumpSwapLog(); throw new Error('installed asar is not 1.0.54'); }
  log('LAUNCH PATH OK');

  // 8b. play a file in the installed app, which now carries the swapped-in build
  const ffmpeg = path.join(installDir, 'resources', 'ffmpeg', 'ffmpeg.exe');
  const clip = path.join(work, 'play.mp4');
  const mk = spawnSync(ffmpeg, ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=440', '-t', '4', '-pix_fmt', 'yuv420p', clip], { encoding: 'utf8' });
  if (!fs.existsSync(clip)) throw new Error('could not make a test clip: ' + String(mk.stderr || '').slice(-300));
  log('clip', fs.statSync(clip).size, 'bytes');

  const playApp = spawn(exePath, ['--remote-debugging-port=9222', clip], { detached: true, stdio: 'ignore' });
  playApp.unref();
  await sleep(5000);

  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json();
  const page = list.find(t => t.type === 'page');
  if (!page) throw new Error('no debuggable page in the app');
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
  spawnSync('taskkill', ['/PID', String(playApp.pid), '/T', '/F']);
  if (!s2 || !s2.video) throw new Error('no video element in the app window');
  if (!(s2.d > 0)) throw new Error('the file did not load (no duration)');
  if (!(s2.t > 0.5)) throw new Error('playback did not advance (currentTime ' + s2.t + ')');
  log('PLAY OK', s2.src, s2.t.toFixed(2), 'of', s2.d.toFixed(2));

  // 9. refusal: a payload that fails its hash must be refused and change nothing
  const bad = path.join(work, 'payload-bad');
  fs.cpSync(payloadDir, bad, { recursive: true });
  const binPath = path.join(bad, 'update-1.0.54.bin');
  const buf = fs.readFileSync(binPath);
  buf[0] = buf[0] ^ 0xff;
  fs.writeFileSync(binPath, buf);
  const server2 = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.replace(/^\//, ''));
    const p = path.join(bad, name);
    if (!fs.existsSync(p)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Length': fs.statSync(p).size });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise(res => server2.listen(8766, '127.0.0.1', res));
  const before = JSON.parse(asar.extractFile(path.join(installDir, 'resources', 'app.asar'), 'package.json')).version;
  const refused = await pkg.stage({
    manifestUrl: 'http://127.0.0.1:8766/update-1.0.54.json',
    blobUrl: 'http://127.0.0.1:8766/update-1.0.54.bin',
    installDir, exeName: EXE, stagingDir: path.join(installDir, '.stage-bad'), version: '1.0.54'
  });
  server2.close();
  const after = JSON.parse(asar.extractFile(path.join(installDir, 'resources', 'app.asar'), 'package.json')).version;
  log('refusal result', JSON.stringify(refused), 'version before/after', before, after);
  if (refused.ok) throw new Error('corrupt payload was accepted');
  if (before !== after) throw new Error('install changed after a refused payload');
  log('REFUSAL OK');
}

main().catch(e => { console.error('[e2e] FAILED', e && e.message); process.exit(1); });
