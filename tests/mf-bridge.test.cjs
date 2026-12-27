const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { MfBridge, PacketReader } = require('../app/mf-bridge');

test('parses packets split across arbitrary chunk boundaries', () => {
  const r = new PacketReader();
  const full = Buffer.concat([Buffer.from([0x4d, 0x46, 1, 1, 2, 0, 0, 0]), Buffer.from('{}', 'utf8')]);
  assert.equal(r.push(full.subarray(0, 3)).length, 0);
  const out = r.push(full.subarray(3));
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, 'info');
  assert.deepEqual(out[0].info, {});
});

test('drives the helper: info, ordered frames, seek and pause', async () => {
  const packets = [];
  const bridge = new MfBridge({ binary: process.execPath, send: (p) => packets.push(p) });
  // the mock is a node script, so it is launched through the same spawn path
  const info = await bridge.open({ file: path.join(__dirname, 'mock-mfdec.cjs'), startMs: 0 });
  assert.equal(info.durationMs, 8000);
  assert.equal(info.width, 64);
  await new Promise((r) => setTimeout(r, 400));
  const video = packets.filter((p) => p.kind === 'video');
  assert.ok(video.length >= 5, 'frames arrived, got ' + video.length);
  for (let i = 1; i < video.length; i++) assert.ok(video[i].ptsMs >= video[i - 1].ptsMs, 'pts is monotonic');
  assert.equal(video[0].width, 64);
  assert.equal(video[0].format, 1);
  assert.equal(video[0].data.length, 64 * 36 * 3 / 2);
  assert.ok(packets.some((p) => p.kind === 'audio'), 'audio packets arrived');

  const before = packets.filter((p) => p.kind === 'video').length;
  bridge.seek(5000);
  await new Promise((r) => setTimeout(r, 300));
  const after = packets.filter((p) => p.kind === 'video').slice(before);
  assert.ok(after.length > 0, 'frames continue after a seek');
  // Frames already in the pipe arrive first; the stream must reach the new position within a few frames.
  const reached = after.findIndex((p) => p.ptsMs >= 5000);
  assert.ok(reached >= 0 && reached <= 6, 'frames resume at the seek point within a few frames, index ' + reached);
  assert.ok(after[after.length - 1].ptsMs > 5000, 'stream continues past the seek point');

  bridge.pause();
  await new Promise((r) => setTimeout(r, 200));
  const pausedCount = packets.filter((p) => p.kind === 'video').length;
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(packets.filter((p) => p.kind === 'video').length, pausedCount, 'no frames while paused');

  bridge.close();
  await new Promise((r) => setTimeout(r, 700));
});
