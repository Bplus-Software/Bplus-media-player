// Runner-side check of mfstream.exe against the synthetic fixture: protocol, frames, audio, seek.
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { PacketReader } = require('../app/mf-bridge');

const exe = process.argv[2];
const file = process.argv[3];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const child = spawn(exe, [file, '--start-ms', '0'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const reader = new PacketReader();
  const packets = [];
  let stderr = '';
  child.stderr.on('data', (b) => { stderr += b.toString(); });
  child.stdout.on('data', (c) => { for (const p of reader.push(c)) packets.push(p); });
  const info = await new Promise((resolve, reject) => {
    const t = setInterval(() => { const i = packets.find((p) => p.kind === 'info'); if (i) { clearInterval(t); resolve(i.info); } }, 20);
    setTimeout(() => { clearInterval(t); reject(new Error('no info packet: ' + stderr.slice(-400))); }, 20000);
  });
  console.log('info', JSON.stringify(info));
  assert.equal(info.width, 640);
  assert.equal(info.height, 360);
  assert.ok(info.durationMs >= 7990 && info.durationMs <= 8010, 'duration ' + info.durationMs);
  assert.equal(info.audio.rate, 44100);
  assert.equal(info.audio.channels, 1);
  assert.equal(info.audio.bits, 16);

  child.stdin.write('play\n');
  await sleep(1500);
  const first = packets.filter((p) => p.kind === 'video');
  if (first.length < 20) {
    console.log('stderr:', stderr.slice(-1500));
    console.log('packets:', packets.map((p) => p.kind).slice(0, 20).join(','), 'exitCode', child.exitCode);
  }
  assert.ok(first.length >= 20, 'frames arrived, got ' + first.length);
  assert.equal(first[0].width, 640);
  assert.equal(first[0].height, 360);
  assert.equal(first[0].format, 1);
  assert.equal(first[0].data.length, 640 * 360 * 3 / 2);
  for (let i = 1; i < first.length; i++) assert.ok(first[i].ptsMs >= first[i - 1].ptsMs, 'monotonic pts');
  const audio = packets.filter((p) => p.kind === 'audio');
  assert.ok(audio.length >= 5, 'audio packets, got ' + audio.length);
  assert.equal(audio[0].rate, 44100);
  assert.equal(audio[0].channels, 1);
  assert.ok(audio[0].data.length > 0);

  // The decoder runs at decode speed, so a short fixture reaches its end in a fraction of a
  // second. Pause, seek and resume the way the player does, then watch what arrives.
  child.stdin.write('pause\n');
  await sleep(150);
  const before = packets.filter((p) => p.kind === 'video').length;
  child.stdin.write('seek 5000\n');
  await sleep(100);
  child.stdin.write('play\n');
  await sleep(1500);
  const after = packets.filter((p) => p.kind === 'video').slice(before);
  const reached = after.findIndex((p) => p.ptsMs >= 5000);
  if (reached < 0) {
    console.log('frames after seek:', after.length, 'pts:', after.slice(0, 12).map((p) => p.ptsMs).join(','));
    console.log('stderr tail:', stderr.slice(-600));
  }
  assert.ok(reached >= 0, 'no frame at or after the seek point');
  assert.ok(reached <= 8, 'seek landed after ' + reached + ' stale frames');
  console.log('seek: first frame at/after 5000 ms is index ' + reached + ' pts ' + after[reached].ptsMs);

  child.stdin.write('quit\n');
  const code = await new Promise((r) => child.once('close', r));
  const end = packets.find((p) => p.kind === 'end');
  assert.ok(end, 'end packet');
  console.log('end', JSON.stringify(end), 'exit', code);
  assert.ok(end.frames >= 30 && end.audioPackets >= 5);
  assert.equal(code, 0);
  console.log('PASS: mfstream.exe protocol, frames, audio and seek');
})().catch((e) => { console.error('FAIL', e && e.message); process.exit(1); });
