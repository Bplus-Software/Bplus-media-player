const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { installerPath, verifyInstaller, matchesInstaller } = require('../app/updater-verify');
const repo = 'Bplus-Software/Bplus-media-player';
const version = '1.0.43';
const name = 'Bplus-Media-Player-1.0.43-Setup.exe';
const url = `https://github.com/${repo}/releases/download/v${version}/${name}`;
const info = { version, asset: { name, url } };

test('uses a release-specific destination for the recognized Windows installer aliases', () => {
  assert.equal(installerPath(info, [repo], 'updates'), path.join('updates', name));
  const alias = 'Bplus-1.0.43-Setup.exe';
  assert.equal(installerPath({ version, asset: { name: alias, url: url.replace(name, alias) } }, [repo], 'updates'), path.join('updates', alias));
  assert.throws(() => installerPath({ ...info, asset: { name, url: 'https://example.test/' + name } }, [repo], 'updates'));
});

test('checks the published checksum and rejects changed or missing files at handoff', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'player-update-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  const bytes = 'non-executable test fixture';
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  await fs.writeFile(file, bytes);
  const input = { assetUrl: url, assetName: name, file };
  const available = { ...input, fetchFn: async () => new Response(`${digest}  ${name}\n`) };
  assert.deepEqual(await verifyInstaller(available), { state: 'ok', digest });
  assert.equal((await verifyInstaller({ ...input, fetchFn: async () => new Response('', { status: 404 }) })).state, 'unchecked');
  assert.equal(await matchesInstaller(file, digest), true);
  await fs.appendFile(file, '!');
  assert.equal((await verifyInstaller(available)).state, 'mismatch');
  assert.equal(await matchesInstaller(file, digest), false);
  await fs.unlink(file);
  assert.equal(await matchesInstaller(file, digest), false);
});
