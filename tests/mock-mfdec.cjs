// Stand-in for mfstream.exe: same framing, same stdin commands, synthetic content.
const MAGIC = 0x464d;
function head(kind) { const b = Buffer.alloc(4); b.writeUInt16LE(MAGIC, 0); b.writeUInt8(kind, 2); b.writeUInt8(1, 3); return b; }
function info(obj) { const j = Buffer.from(JSON.stringify(obj), 'utf8'); const b = Buffer.alloc(4); b.writeUInt32LE(j.length, 0); return Buffer.concat([head(1), b, j]); }
function video(ptsMs, w, h, data) { const b = Buffer.alloc(14); b.writeUInt32LE(ptsMs, 0); b.writeUInt16LE(w, 4); b.writeUInt16LE(h, 6); b.writeUInt8(1, 8); b.writeUInt32LE(data.length, 10); return Buffer.concat([head(2), b, data]); }
function audio(ptsMs, rate, ch, bits, data) { const b = Buffer.alloc(14); b.writeUInt32LE(ptsMs, 0); b.writeUInt16LE(rate, 4); b.writeUInt16LE(ch, 6); b.writeUInt16LE(bits, 8); b.writeUInt32LE(data.length, 10); return Buffer.concat([head(3), b, data]); }
function end(frames, audioPackets, elapsedMs) { const b = Buffer.alloc(12); b.writeUInt32LE(frames, 0); b.writeUInt32LE(audioPackets, 4); b.writeUInt32LE(elapsedMs, 8); return Buffer.concat([head(4), b]); }
const args = process.argv.slice(2);
const startMs = Number((args.find(a => a === '--start-ms') ? args[args.indexOf('--start-ms') + 1] : 0)) || 0;
const W = 64, H = 36;
const state = { playing: true, pos: startMs, rate: 1, frames: 0, audioPackets: 0 };
process.stdout.write(info({ durationMs: 8000, width: W, height: H, fps: 25, audio: { rate: 44100, channels: 1, bits: 16 } }));
const NV = Buffer.alloc(W * H * 3 / 2, 128);
for (let i = 0; i < W * H; i++) NV[i] = 40 + (i % W) % 200;
const PCM = Buffer.alloc(1764);
function tick() {
  if (!state.playing) return;
  state.pos += 40 * state.rate;
  process.stdout.write(video(Math.round(state.pos), W, H, NV)); state.frames++;
  process.stdout.write(audio(Math.round(state.pos), 44100, 1, 16, PCM)); state.audioPackets++;
  if (state.pos >= 8000) { process.stdout.write(end(state.frames, state.audioPackets, 8000)); state.playing = false; return; }
}
const timer = setInterval(tick, 40);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (s) => {
  for (const line of s.split('\n')) {
    const [cmd, arg] = line.trim().split(/\s+/);
    if (cmd === 'pause') state.playing = false;
    else if (cmd === 'play') { if (!state.playing) { state.playing = true; } }
    else if (cmd === 'seek') { state.pos = Number(arg) || 0; }
    else if (cmd === 'rate') { state.rate = Number(arg) || 1; }
    else if (cmd === 'quit') { clearInterval(timer); process.exit(0); }
  }
});
