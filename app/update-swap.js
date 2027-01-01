/* Swap helper for a small update. Runs as plain Node (ELECTRON_RUN_AS_NODE=1),
 * detached from the app it is replacing.
 *
 *   1. wait for the app process to exit
 *   2. rename the live files to .old, move the staged files in
 *   3. start the app again
 *   4. if any step fails, put the .old files back and start the app as it was
 *
 * Exit codes: 0 swapped, 2 rolled back, 3 could not roll back.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const cfg = JSON.parse(process.argv[2] || '{}');
const logFile = path.join(cfg.stagingDir || '.', 'swap.log');

function log(s) {
  try {
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    fs.appendFileSync(logFile, new Date().toISOString() + ' ' + s + '\n');
  } catch (_) {}
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return false;
  }
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function waitExit(pid, timeoutMs) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (!alive(pid)) return true;
    await sleep(250);
  }
  return !alive(pid);
}

function rename(from, to) {
  try { fs.rmSync(to, { force: true }); } catch (_) {}
  fs.renameSync(from, to);
}

async function main() {
  log('start for pid ' + cfg.pid);
  const exited = await waitExit(cfg.pid, 60000);
  if (!exited) {
    log('app did not exit, leaving it alone');
    return 2;
  }
  await sleep(1200); // let Windows release the file handles

  const moved = [];
  const done = [];
  try {
    const exePath = path.join(cfg.installDir, cfg.exeName);
    const stagedExe = path.join(cfg.stagingDir, cfg.exeName);
    if (!fs.existsSync(stagedExe)) throw new Error('staged exe missing');
    rename(exePath, exePath + '.old');
    moved.push([exePath + '.old', exePath]);
    fs.renameSync(stagedExe, exePath);
    done.push(exePath);

    for (const rel of cfg.files) {
      const live = path.join(cfg.installDir, rel);
      const staged = path.join(cfg.stagingDir, rel);
      if (!fs.existsSync(staged)) throw new Error('staged file missing ' + rel);
      fs.mkdirSync(path.dirname(live), { recursive: true });
      if (fs.existsSync(live)) {
        rename(live, live + '.old');
        moved.push([live + '.old', live]);
      }
      fs.renameSync(staged, live);
      done.push(live);
    }
    log('swapped ' + done.length + ' files');
    for (const [oldPath] of moved) {
      try { fs.rmSync(oldPath, { force: true }); } catch (_) {}
    }
    try { fs.rmSync(cfg.stagingDir, { recursive: true, force: true }); } catch (_) {}
    spawn(cfg.execPath, [], { detached: true, stdio: 'ignore' }).unref();
    log('restarted');
    return 0;
  } catch (e) {
    log('swap failed: ' + String((e && e.message) || e));
    let rolledBack = true;
    for (const [oldPath, livePath] of moved) {
      try {
        if (fs.existsSync(oldPath)) rename(oldPath, livePath);
      } catch (err) {
        rolledBack = false;
        log('rollback failed for ' + livePath + ': ' + String((err && err.message) || err));
      }
    }
    try { spawn(cfg.execPath, [], { detached: true, stdio: 'ignore' }).unref(); } catch (_) {}
    return rolledBack ? 2 : 3;
  }
}

main().then(code => process.exit(code)).catch(e => {
  log('fatal ' + String((e && e.message) || e));
  process.exit(3);
});
