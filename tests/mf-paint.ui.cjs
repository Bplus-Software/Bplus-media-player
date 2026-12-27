// Paints a synthetic NV12 frame of known colours and reads the pixels back. Catches the two
// mistakes that made the first Windows frame green and magenta: chroma read from the wrong
// channel, and one plane sampled upside down while the other was not.
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const assert = require('node:assert/strict');

const BARS = [
  { name: 'white', r: 235, g: 235, b: 235 },
  { name: 'yellow', r: 235, g: 235, b: 16 },
  { name: 'cyan', r: 16, g: 235, b: 235 },
  { name: 'green', r: 16, g: 235, b: 16 },
  { name: 'magenta', r: 235, g: 16, b: 235 },
  { name: 'red', r: 235, g: 16, b: 16 },
  { name: 'blue', r: 16, g: 16, b: 235 },
  { name: 'black', r: 16, g: 16, b: 16 }
];

function rgbToNv12(r, g, b) {
  const Y = 0.257 * r + 0.504 * g + 0.098 * b + 16;
  const U = -0.148 * r - 0.291 * g + 0.439 * b + 128;
  const V = 0.439 * r - 0.368 * g - 0.071 * b + 128;
  return { Y, U, V };
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 480, height: 320, show: true, webPreferences: { contextIsolation: true } });
  await win.loadFile(path.join(__dirname, 'mf-sink.html'));
  const j = (s) => win.webContents.executeJavaScript(s);
  try {
    const result = await j(`(() => {
      const W = 320, H = 90, bars = ${JSON.stringify(BARS)};
      const data = new Uint8Array(W * H * 3 / 2);
      const toNv12 = (r, g, b) => ({ Y: 0.257*r + 0.504*g + 0.098*b + 16, U: -0.148*r - 0.291*g + 0.439*b + 128, V: 0.439*r - 0.368*g - 0.071*b + 128 });
      const cols = bars.map((c) => toNv12(c.r, c.g, c.b));
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          data[y * W + x] = Math.round(cols[Math.floor(x / (W / bars.length))].Y);
        }
      }
      // top half of the chroma plane: one colour per bar
      for (let y = 0; y < H / 2; y++) {
        for (let x = 0; x < W; x += 2) {
          const c = cols[Math.floor(x / (W / bars.length))];
          const o = W * H + y * W + x;
          data[o] = Math.round(c.U); data[o + 1] = Math.round(c.V);
        }
      }
      const { sink } = MF_SINK.attach(document.getElementById('player'), { open: async () => ({}), seek(){}, play(){}, pause(){}, close(){} });
      sink.ensureCanvas();
      sink.paint({ ptsMs: 0, width: W, height: H, format: 'NV12', data: data.buffer });
      return { painter: sink.painter, grid: sink.readGrid(bars.length, 1), canvas: [sink.canvas.width, sink.canvas.height] };
    })()`);
    assert.equal(result.canvas[0], 320);
    const expected = BARS;
    let worst = 0;
    const rows = result.grid[0].map((cell, i) => {
      const e = expected[i];
      const d = Math.max(Math.abs(cell.r - e.r), Math.abs(cell.g - e.g), Math.abs(cell.b - e.b));
      worst = Math.max(worst, d);
      return `${e.name}: got ${cell.r},${cell.g},${cell.b} want ${e.r},${e.g},${e.b} d=${d}`;
    });
    console.log('painter', result.painter);
    for (const r of rows) console.log(' ', r);
    // A flipped or mis-chromaed picture misses by 60-200 per channel; allow only rounding.
    assert.ok(worst <= 12, 'worst channel error ' + worst);
    console.log('PASS: NV12 colours and orientation are right (' + result.painter + ')');
    app.exit(0);
  } catch (e) {
    console.error('FAIL', e && e.message);
    app.exit(1);
  }
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 40000).unref();
