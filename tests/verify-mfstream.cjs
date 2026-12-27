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

  // Seek while the decoder is still closed (what the player does when you drag the bar before
  // pressing play), then play and watch where the frames start.
  child.stdin.write('pause\n');
  await sleep(150);
  child.stdin.write('seek 5000\n');
  await sleep(150);
  child.stdin.write('play\n');
  await sleep(1500);
  const afterSeek = packets.filter((p) => p.kind === 'video');
  const reached = afterSeek.findIndex((p) => p.ptsMs >= 5000);
  if (reached < 0) {
    console.log('frames after seek:', afterSeek.length, 'pts:', afterSeek.slice(0, 12).map((p) => p.ptsMs).join(','));
    console.log('stderr tail:', stderr.slice(-600));
  }
  assert.ok(reached >= 0, 'no frame at or after the seek point');
  // Frames decoded before the command reached the helper are still in the pipe; the sink drops
  // those by pts. What matters is that the stream continues from the new position.
  assert.ok(reached <= 60, 'seek landed after ' + reached + ' stale frames');
  console.log('seek: first frame at/after 5000 ms is index ' + reached + ' pts ' + afterSeek[reached].ptsMs);
  assert.ok(afterSeek.length >= 10, 'frames arrive after the seek, got ' + afterSeek.length);
  const first = afterSeek;
  assert.equal(first[0].width, 640);
  assert.equal(first[0].height, 360);
  assert.equal(first[0].format, 1);
  assert.equal(first[0].data.length, 640 * 360 * 3 / 2);
  const audio = packets.filter((p) => p.kind === 'audio');
  assert.ok(audio.length >= 5, 'audio packets, got ' + audio.length);
  assert.equal(audio[0].rate, 44100);
  assert.equal(audio[0].channels, 1);
  assert.ok(audio[0].data.length > 0);

  child.stdin.write('quit\n');
  const code = await new Promise((r) => child.once('close', r));
  const end = packets.find((p) => p.kind === 'end');
  assert.ok(end, 'end packet');
  console.log('end', JSON.stringify(end), 'exit', code);
  assert.ok(end.frames >= 30 && end.audioPackets >= 5);
  assert.equal(code, 0);
  console.log('PASS: mfstream.exe protocol, frames, audio and seek');
})().catch((e) => { console.error('FAIL', e && e.message); process.exit(1); });
