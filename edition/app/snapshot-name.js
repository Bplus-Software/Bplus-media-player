const {extensions} = require('./media-engine');

function snapshotFilename(sourceName, playbackSeconds) {
  let title = typeof sourceName === 'string' ? sourceName : '';
  const ext = /\.([a-z0-9]+)$/i.exec(title);
  if (ext && extensions.includes(ext[1].toLowerCase())) title = title.slice(0, ext.index);
  title = title.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, ' ')
    .replace(/[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
    .replace(/\s+/gu, ' ').replace(/^[ .]+|[ .]+$/g, '');
  // Count whole code points, staying below Windows' 255 UTF-16-unit component limit.
  title = Array.from(title).slice(0, 104).join('').replace(/[ .]+$/g, '') || 'Snapshot';
  const seconds = Number.isFinite(playbackSeconds) && playbackSeconds >= 0
    ? Math.min(Number.MAX_SAFE_INTEGER, Math.floor(playbackSeconds)) : 0;
  const timestamp = [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    .map(n => String(n).padStart(2, '0')).join('-');
  return `B+ ${title} - ${timestamp}.png`;
}

module.exports = {snapshotFilename};
