'use strict';
// Checks a downloaded installer against the SHA256SUMS.txt published next to it in the same GitHub release.
const fs = require('fs');
const crypto = require('crypto');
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
// Returns {state:'ok'|'mismatch'|'unchecked', reason?}. Only a real mismatch is a failure; a missing or unreadable list never blocks the update.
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
  return { state: 'ok' };
}
module.exports = { sumsUrlFor, findHash, sha256File, verifyInstaller };
