// What this build actually does with the containers and codecs he is likely to throw at it.
// Each file is opened by the real helper and decoded for a moment; the result is a table, and the
// baseline (MP4 H.264/AAC) must work.
const { spawn } = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const { PacketReader } = require('../app/mf-bridge');
const exe = process.env.MFSTREAM || path.join(__dirname, '..', 'native', 'mfstream.exe');
const dir = path.join(__dirname, 'fixtures', 'codecs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CASES = [
  ['MP4  H.264 + AAC (baseline)', '../synthetic-8s-h264-aac.mp4', true],
  ['MKV  H.264 + AAC', 'h264-aac.mkv', null],
  ['TS   H.264 + AAC', 'h264-aac.ts', null],
  ['MP4  H.264 + AC3', 'h264-ac3.mp4', null],
  ['MP4  H.264 + DTS', 'h264-dts.mp4', null],
  ['MP4  H.265 + AAC', 'h265-aac.mp4', null],
  ['MP4  H.264 + E-AC3', 'h264-eac3.mp4', null],
  ['MPG  MPEG-2 + MP2', 'mpeg2-mp2.mpg', null],
  ['WEBM VP9 + Opus', 'vp9-opus.webm', null],
  ['WEBM AV1 + Opus', 'av1-opus.webm', null]
];

async function probe(file) {
  const child = spawn(exe, [file, '--start-ms', '0'], { stdio: ['pipe', 'pipe', 'pipe'] });
  const reader = new PacketReader();
  const packets = [];
  let stderr = '';
  child.stderr.on('data', (b) => { stderr += b.toString(); });
  child.stdout.on('data', (c) => { try { for (const p of reader.push(c)) packets.push(p); } catch (e) { stderr += ' parse:' + e.message; } });
  child.stdin.write('play\n');
  await sleep(1800);
  child.stdin.write('quit\n');
  await new Promise((r) => { const t = setTimeout(() => { try { child.kill(); } catch (e) {} r(); }, 3000); child.once('close', () => { clearTimeout(t); r(); }); });
  const info = packets.find((p) => p.kind === 'info');
  const video = packets.filter((p) => p.kind === 'video').length;
  const audio = packets.filter((p) => p.kind === 'audio').length;
  const error = packets.find((p) => p.kind === 'error');
  return { info: info ? info.info : null, video, audio, error: error ? error.message : null, stderr };
}

(async () => {
  const rows = [];
  for (const [label, name, mustWork] of CASES) {
    const r = await probe(path.join(dir, name));
    const verdict = r.info && r.video > 0 ? 'plays' : (r.error ? 'refused: ' + r.error : 'no frames');
    rows.push({ label, verdict, video: r.video, audio: r.audio, audioInfo: r.info && r.info.audio ? r.info.audio.rate + '/' + r.info.audio.channels + 'ch' : 'none' });
    // The helper says which decoder served each stream, and why a fallback did not open.
    const fbLines = (r.stderr || '').split('\n').filter((l) => /\"fb|fallback/.test(l)).slice(0, 6);
    if (fbLines.length) console.log('  helper', label, '->', fbLines.join(' | '));
    if (mustWork) assert.ok(r.video > 0, label + ' must play: ' + JSON.stringify(r));
  }
  console.log('codec matrix');
  for (const r of rows) console.log(' ', r.label.padEnd(28), '->', r.verdict, '| frames', r.video, '| audio packets', r.audio, r.audioInfo);
  console.log('PASS: baseline plays; the rest are reported above');
  process.exit(0); // under Electron the app loop would otherwise keep the job alive
})().catch((e) => { console.error('FAIL', e && e.message); process.exit(1); });
