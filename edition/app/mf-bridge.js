// Main-process side of the Windows-decoder path: runs mfstream.exe and forwards its packets.
// The helper writes framed packets on stdout and takes text commands on stdin, so a slow
// consumer back-pressures the decoder instead of buffering a whole film in memory.
const { spawn } = require('node:child_process');
const path = require('node:path');

const MAGIC = 0x464d; // 'M','F'
const KIND = { INFO: 1, VIDEO: 2, AUDIO: 3, END: 4, ERROR: 5 };

class PacketReader {
  constructor() { this.buf = Buffer.alloc(0); }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    for (;;) {
      const p = PacketReader.parse(this.buf);
      if (!p) break;
      out.push(p.packet);
      this.buf = this.buf.subarray(p.size);
    }
    return out;
  }
  static parse(b) {
    if (b.length < 4) return null;
    if (b.readUInt16LE(0) !== MAGIC) throw new Error('BAD_FRAME_MAGIC');
    const kind = b.readUInt8(2);
    const version = b.readUInt8(3);
    if (version !== 1) throw new Error('BAD_FRAME_VERSION');
    const need = (n) => (b.length >= n ? true : null);
    if (kind === KIND.INFO) {
      if (b.length < 8) return null;
      const len = b.readUInt32LE(4);
      if (b.length < 8 + len) return null;
      return { size: 8 + len, packet: { kind: 'info', info: JSON.parse(b.toString('utf8', 8, 8 + len)) } };
    }
    if (kind === KIND.VIDEO) {
      if (b.length < 18) return null;
      const ptsMs = b.readUInt32LE(4), w = b.readUInt16LE(8), h = b.readUInt16LE(10), format = b.readUInt8(12);
      const len = b.readUInt32LE(14);
      if (b.length < 18 + len) return null;
      return { size: 18 + len, packet: { kind: 'video', ptsMs, width: w, height: h, format, data: b.subarray(18, 18 + len) } };
    }
    if (kind === KIND.AUDIO) {
      if (b.length < 18) return null;
      const ptsMs = b.readUInt32LE(4), rate = b.readUInt16LE(8), channels = b.readUInt16LE(10), bits = b.readUInt16LE(12);
      const len = b.readUInt32LE(14);
      if (b.length < 18 + len) return null;
      return { size: 18 + len, packet: { kind: 'audio', ptsMs, rate, channels, bits, data: b.subarray(18, 18 + len) } };
    }
    if (kind === KIND.END) {
      if (b.length < 16) return null;
      return { size: 16, packet: { kind: 'end', frames: b.readUInt32LE(4), audioPackets: b.readUInt32LE(8), elapsedMs: b.readUInt32LE(12) } };
    }
    if (kind === KIND.ERROR) {
      if (b.length < 8) return null;
      const len = b.readUInt32LE(4);
      if (b.length < 8 + len) return null;
      return { size: 8 + len, packet: { kind: 'error', message: b.toString('utf8', 8, 8 + len) } };
    }
    throw new Error('BAD_FRAME_KIND_' + kind);
  }
}

class MfBridge {
  // send(packet) delivers one packet to the renderer; onLog(line) takes the helper's JSON log.
  constructor({ binary, send, onLog = () => {} }) {
    this.binary = binary;
    this.send = send;
    this.onLog = onLog;
    this.child = null;
    this.reader = new PacketReader();
    this.pending = null;
    this.stats = { video: 0, audio: 0 };
  }

  get running() { return !!(this.child && this.child.exitCode === null); }

  open({ file, startMs = 0 }) {
    this.close();
    return new Promise((resolve, reject) => {
      let settled = false;
      const child = spawn(this.binary, [path.resolve(file), '--start-ms', String(startMs | 0)], {
        windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
      });
      this.child = child;
      this.reader = new PacketReader();
      this.pending = { resolve, reject };
      // A helper from an earlier open can close after the next one has started; its exit must not
      // answer for the new file, or a good film fails right after an undecodable one.
      const current = () => this.child === child;
      child.once('error', (e) => { if (current() && !settled) { settled = true; this.pending = null; reject(new Error('MF_HELPER_MISSING')); } });
      child.stdout.on('data', (chunk) => {
        if (!current()) return;
        let packets;
        try { packets = this.reader.push(chunk); }
        catch (e) {
          this.lastError = 'parse: ' + (e && e.message);
          this.onLog(JSON.stringify({ bridgeError: this.lastError }));
          if (!settled) { settled = true; this.pending = null; reject(e); }
          return;
        }
        for (const p of packets) {
          if (p.kind === 'info' && this.pending) { const { resolve: r } = this.pending; this.pending = null; settled = true; r(p.info); continue; }
          if (p.kind === 'error' && this.pending) { const { reject: rj } = this.pending; this.pending = null; settled = true; rj(new Error(p.message)); continue; }
          if (p.kind === 'video') this.stats.video++;
          if (p.kind === 'audio') this.stats.audio++;
          try { this.send(p); }
          catch (e) {
            this.lastError = 'send: ' + (e && e.message);
            this.onLog(JSON.stringify({ bridgeError: this.lastError }));
          }
        }
      });
      let err = '';
      child.stderr.on('data', (b) => { const s = b.toString(); err = (err + s).slice(-8192); for (const line of s.split('\n')) if (line.trim()) this.onLog(line.trim()); });
      child.once('close', (code) => {
        if (!current()) return;
        if (this.pending) { const { reject: rj } = this.pending; this.pending = null; settled = true; rj(new Error('MF_HELPER_EXIT_' + code)); return; }
        this.send({ kind: 'closed', code });
      });
      child.stdin.on('error', () => {});
    });
  }

  command(line) { if (this.running) { try { this.child.stdin.write(line + '\n'); } catch (e) {} } }
  play() { this.command('play'); }
  pause() { this.command('pause'); }
  seek(ms) { this.command('seek ' + (ms | 0)); }
  setRate(r) { this.command('rate ' + Number(r).toFixed(3)); }
  close() {
    const c = this.child;
    if (!c) return;
    this.child = null;
    try { c.stdin.write('quit\n'); } catch (e) {}
    const kill = setTimeout(() => { try { c.kill(); } catch (e) {} }, 250);
    if (kill.unref) kill.unref();
    c.once('close', () => clearTimeout(kill));
  }
}

module.exports = { MfBridge, PacketReader, KIND };
