/* Small updates: download only what changed.
 *
 * The build publishes a manifest next to the release (update-<ver>.json) that
 * lists the changed blocks of the exe and the changed files of the install
 * folder, each with its SHA-256. We download those pieces with HTTP range
 * requests, rebuild the files locally, verify them, then hand the swap to
 * update-swap.js once this process has exited.
 *
 * Anything unexpected returns {ok:false} and the caller falls back to the full
 * installer, so a failed small update can never leave a broken install.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const UA = { 'User-Agent': 'Bplus-Player' };

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.allocUnsafe(1 << 20);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

async function fetchImpl(url, opt) {
  try {
    return await require('electron').net.fetch(url, opt);
  } catch (e) {
    if (typeof fetch === 'function') return fetch(url, opt);
    throw e;
  }
}

async function getJson(url) {
  const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('manifest HTTP ' + r.status);
  return r.json();
}

function writable(dir) {
  try {
    fs.accessSync(dir, fs.constants.W_OK);
    return true;
  } catch (e) {
    return false;
  }
}

/* Downloads and stages the update. Returns {ok:true, plan} or {ok:false, reason}. */
async function stage({ manifestUrl, blobUrl, installDir, exeName, stagingDir, version, onProgress }) {
  let manifest;
  try {
    manifest = await getJson(manifestUrl);
  } catch (e) {
    return { ok: false, reason: 'no-manifest' };
  }
  if (!manifest || manifest.version !== version || !manifest.exe || !manifest.blob) {
    return { ok: false, reason: 'manifest-mismatch' };
  }

  const exePath = path.join(installDir, exeName);
  if (!fs.existsSync(exePath)) return { ok: false, reason: 'exe-missing' };
  // A block patch only means anything if the local exe is the build the manifest was made against.
  if (fs.statSync(exePath).size !== manifest.exe.size) return { ok: false, reason: 'exe-size-differs' };
  // An install folder we cannot write to (Program Files without elevation) goes to the full installer.
  if (!writable(installDir) || !writable(path.dirname(exePath))) return { ok: false, reason: 'no-write-access' };

  try {
    const r = await fetchImpl(blobUrl || manifest.blob.name, {
      headers: UA,
      signal: AbortSignal.timeout(180000)
    });
    if (!r.ok) throw new Error('blob HTTP ' + r.status);
    const blob = Buffer.from(await r.arrayBuffer());
    if (blob.length !== manifest.blob.size || sha256(blob) !== manifest.blob.sha256) {
      throw new Error('blob hash');
    }
    if (onProgress) onProgress(blob.length, manifest.blob.size);

    fs.rmSync(stagingDir, { recursive: true, force: true });
    fs.mkdirSync(stagingDir, { recursive: true });

    const stagedExe = path.join(stagingDir, exeName);
    fs.copyFileSync(exePath, stagedExe);
    if (manifest.exe.blocks.length) {
      const fd = fs.openSync(stagedExe, 'r+');
      try {
        for (const b of manifest.exe.blocks) {
          const piece = blob.subarray(b.src, b.src + b.size);
          if (sha256(piece) !== b.sha256) throw new Error('block hash ' + b.offset);
          fs.writeSync(fd, piece, 0, piece.length, b.offset);
        }
      } finally {
        fs.closeSync(fd);
      }
    }
    if (sha256File(stagedExe) !== manifest.exe.sha256) throw new Error('exe hash');

    const stagedFiles = [];
    for (const f of manifest.files) {
      const piece = blob.subarray(f.src, f.src + f.size);
      if (sha256(piece) !== f.sha256) throw new Error('file hash ' + f.path);
      const out = path.join(stagingDir, f.path);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, piece);
      stagedFiles.push(f.path);
    }
    return { ok: true, plan: { version, installDir, exeName, stagingDir, files: stagedFiles } };
  } catch (e) {
    try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch (_) {}
    return { ok: false, reason: String((e && e.message) || e) };
  }
}

/* Starts the swap helper. It waits for this process to exit, replaces the files,
 * and starts the app again. If it cannot replace them it puts everything back and
 * starts the app with the previous files untouched. */
function runSwap(plan, { execPath, appDir, log }) {
  // The helper must be a real file on disk: it runs while this app is being replaced,
  // and it cannot be executed from inside app.asar. electron-builder ships it as
  // resources/update-swap.js (extraResources).
  const resDir = process.resourcesPath || path.dirname(appDir);
  let helper = path.join(resDir, 'update-swap.js');
  if (!fs.existsSync(helper)) helper = path.join(appDir, 'update-swap.js');
  const args = [
    helper,
    JSON.stringify({
      pid: process.pid,
      installDir: plan.installDir,
      exeName: plan.exeName,
      stagingDir: plan.stagingDir,
      files: plan.files,
      execPath
    })
  ];
  const child = spawn(execPath, args, {
    detached: true,
    stdio: 'ignore',
    env: Object.assign({}, process.env, { ELECTRON_RUN_AS_NODE: '1' })
  });
  child.unref();
  if (log) log('swap helper started pid ' + child.pid);
  return child.pid;
}

module.exports = { stage, runSwap, sha256File, sha256 };
