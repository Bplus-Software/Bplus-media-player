'use strict';
// Checks a downloaded installer against the SHA256SUMS.txt published next to it in the same GitHub release.
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
function sumsUrlFor(assetUrl) {
  const m = /^(https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/)[^/]+$/.exec(String(assetUrl || ''));
  return m ? m[1] + 'SHA256SUMS.txt' : null;
}
// Lines look like "<64 hex>  <name>" or "<64 hex> *<name>". Returns the lowercase hash for name, or null.
function findHash(text, name) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line);
    if (m && m[2] === name) return m[1].toLowerCase();
  }
  return null;
}
function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256'); const s = fs.createReadStream(file);
    s.on('data', (d) => h.update(d)); s.on('error', reject); s.on('end', () => resolve(h.digest('hex')));
  });
}
function installerPath(info, repos, dir) {
  if (!/^\d+\.\d+\.\d+$/.test(info.version)) throw new Error('Invalid update version');
  const supported = ['Bplus-' + info.version + '-Setup.exe', 'Bplus-Media-Player-' + info.version + '-Setup.exe', 'Bplus-Media-Player-Windows-' + info.version + '-Setup.exe'];
  const { name, url } = info.asset;
  if (!supported.includes(name) || !repos.some(repo => ['v' + info.version, info.version].some(tag =>
    url === 'https://github.com/' + repo + '/releases/download/' + tag + '/' + name))) {
    throw new Error('Invalid update installer');
  }
  return path.join(dir, name);
}
async function matchesInstaller(file, digest) {
  try { return /^[0-9a-f]{64}$/.test(digest) && await sha256File(file) === digest; }
  catch { return false; }
}
// Returns {state:'ok'|'mismatch'|'unchecked', reason?}. Caller treats missing or unreadable checksums as unverified.
async function verifyInstaller({ fetchFn, assetUrl, assetName, file, onLog = () => {} }) {
  const url = sumsUrlFor(assetUrl);
  if (!url) return { state: 'unchecked', reason: 'no checksum list for this URL' };
  let text;
  try {
    const r = await fetchFn(url, { headers: { 'User-Agent': 'Bplus-Player' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return { state: 'unchecked', reason: 'checksum list HTTP ' + r.status };
    text = await r.text();
  } catch (e) { return { state: 'unchecked', reason: 'checksum list unreachable: ' + String(e && e.message || e) }; }
  const want = findHash(text, assetName);
  if (!want) return { state: 'unchecked', reason: 'no line for ' + assetName };
  const got = await sha256File(file);
  if (got !== want) { onLog('CHECKSUM MISMATCH want ' + want + ' got ' + got); return { state: 'mismatch', reason: 'checksum mismatch' }; }
  return { state: 'ok', digest: want };
}
module.exports = { sumsUrlFor, findHash, sha256File, verifyInstaller, installerPath, matchesInstaller };
