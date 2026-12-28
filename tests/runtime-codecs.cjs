// What the shipped runtime itself carries, as opposed to what the project name promises.
// Prints the exact Electron/Chromium/Node versions of the binary that would be packaged, looks
// inside that binary's own ffmpeg.dll for codec names, and then tries to decode an H.264/AAC
// film through Chromium's <video> element with hardware decode off, so the answer comes from
// the shipped binaries rather than from the project's description.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const fixtures = path.join(__dirname, 'fixtures', 'codecs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.commandLine.appendSwitch('disable-accelerated-video-decode');
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'bplus-runtime-')));

const versionFile = path.join(path.dirname(process.execPath), 'version');
const dll = path.join(path.dirname(process.execPath), 'ffmpeg.dll');
const runtime = {
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  exe: path.basename(process.execPath),
  version_file: fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : null,
  ffmpeg_dll: fs.existsSync(dll),
};
if (runtime.ffmpeg_dll) {
  const buf = fs.readFileSync(dll);
  const find = (needle) => buf.indexOf(Buffer.from(needle, 'latin1')) >= 0;
  runtime.ffmpeg_names = { h264: find('h264') || find('H264'), hevc: find('hevc') || find('HEVC'), aac: find('aac') || find('AAC') };
  runtime.ffmpeg_bytes = buf.length;
}
console.log('runtime', JSON.stringify(runtime));

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 640, height: 400 });
  const page = path.join(app.getPath('temp'), 'bplus-runtime-probe.html');
  fs.writeFileSync(page, '<body style="margin:0;background:#000"><video id="v" muted playsinline style="width:100%"></video></body>');
  await win.loadURL(pathToFileURL(page).href);
  console.log('probe page loaded');
  const probe = async (file) => {
    const url = pathToFileURL(path.join(fixtures, file)).href;
    return win.webContents.executeJavaScript(`new Promise((resolve) => {
      const v = document.getElementById('v');
      const done = (r) => resolve(Object.assign({ file: ${JSON.stringify(file)} }, r));
      v.onloadedmetadata = () => { v.play().catch(() => {}); setTimeout(() => done({ w: v.videoWidth, h: v.videoHeight, t: +v.currentTime.toFixed(2), ready: v.readyState }), 2500); };
      v.onerror = () => done({ error: (v.error && v.error.code) || 'error' });
      setTimeout(() => done({ error: 'timeout', ready: v.readyState }), 12000);
      v.src = ${JSON.stringify(url)};
    })`);
  };
  console.log('probing h264-aac.mp4');
  const h264 = await probe('h264-aac.mp4');
  console.log('h264', JSON.stringify(h264));
  console.log('probing h265-aac.mp4');
  const hevc = await probe('h265-aac.mp4');
  console.log('hevc', JSON.stringify(hevc));
  console.log('chromium_video', JSON.stringify({ h264, hevc }));
  // The H.264/AAC film decoding here means the runtime's own decoders did it: the app's Windows
  // path is not involved in this window, and hardware decode is off.
  // The edition's claim is that the runtime does not decode these itself. So a runtime that
  // cannot play the film is the pass, and one that can is the finding we must report.
  const decodes = h264.w > 0 && h264.t > 0;
  console.log(decodes
    ? 'RESULT: the shipped runtime decoded H.264/AAC by itself, so the claim needs rewording'
    : 'RESULT: the shipped runtime could not decode H.264/AAC by itself (error ' + JSON.stringify(h264.error || null) + ')');
  console.log('hevc:', hevc.w > 0 ? 'decoded by the runtime' : 'no picture from the runtime (' + JSON.stringify(hevc.error || null) + ')');
  await sleep(100);
  app.exit(decodes ? 3 : 0);
});
setTimeout(() => { console.error('timeout'); app.exit(2); }, 60000).unref();
