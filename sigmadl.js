'use strict';
// SIGMA DL — yt-dlp based media downloader (FB / YT / TikTok / IG / X).
// Existing .fb/.yt/.play/.song cases untouched; new plugin commands use this.
// Style: thumbnail + SIGMA-MD MUSIC/VIDEO card (title/channel/duration),
// then the media file (video mp4 or audio mp3).
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');

const MAX_BYTES = 64 * 1024 * 1024;

function binPath() {
  if (process.env.SIGMA_YTDLP_BIN) return process.env.SIGMA_YTDLP_BIN;
  const local = path.join(__dirname, 'bin', 'yt-dlp');
  return fs.existsSync(local) ? local : 'yt-dlp';
}

function runYtDlp(args, timeout = 180000) {
  return new Promise((res, rej) => execFile(binPath(), args,
    { timeout, maxBuffer: 20 * 1024 * 1024 },
    (e, so, se) => (e ? rej(new Error(String(se || so || e.message).slice(-400))) : res(so))));
}

function targetOf(query) {
  const isUrl = /^https?:\/\//i.test(query);
  return { isUrl, target: isUrl ? query : `ytsearch1:${query}`,
    isYoutube: /youtube\.com|youtu\.be/i.test(query) || !isUrl };
}

function baseArgs(isYoutube, clients) {
  const args = ['--no-playlist', '--no-warnings', '--socket-timeout', '30', '--retries', '3'];
  if (isYoutube) args.push('--js-runtimes', 'node', '--remote-components', 'ejs:github');
  if (clients) args.push('--extractor-args', `youtube:player_client=${clients}`);
  return args;
}

// Metadata for the card: title, channel/uploader, duration, thumbnail.
async function getMetadata(input) {
  const query = String(input || '').trim();
  const { target, isYoutube } = targetOf(query);
  const clientSets = isYoutube ? [null, 'android_vr,ios,mweb', 'tv,web_safari'] : [null];
  let lastErr = null;
  for (const clients of clientSets) {
    try {
      const out = await runYtDlp([...baseArgs(isYoutube, clients), '-j', '--skip-download', target], 90000);
      const line = String(out).trim().split('\n').filter(Boolean).pop();
      const j = JSON.parse(line);
      const entry = (j.entries && j.entries[0]) || j;
      return {
        title: entry.title || 'Unknown Title',
        channel: entry.uploader || entry.channel || entry.uploader_id || 'Unknown',
        duration: entry.duration || 0,
        thumbnail: entry.thumbnail ||
          (Array.isArray(entry.thumbnails) && entry.thumbnails.length
            ? entry.thumbnails[entry.thumbnails.length - 1].url : null),
        url: entry.webpage_url || entry.original_url || null,
      };
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Metadata failed');
}

async function downloadMedia(input, { audioOnly = false } = {}) {
  const query = String(input || '').trim();
  if (!query) throw new Error('No link given');
  const { target, isYoutube } = targetOf(query);
  // Datacenter IPs hit YouTube bot-check on default client; retry alternates.
  const clientSets = isYoutube ? [null, 'android_vr,ios,mweb', 'tv,web_safari'] : [null];
  let lastErr = null;
  for (const clients of clientSets) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-dl-'));
    try {
      const out = path.join(dir, 'media.%(ext)s');
      const args = [...baseArgs(isYoutube, clients), '--max-filesize', '64M', '-o', out];
      if (audioOnly) args.push('-f', 'bestaudio[ext=m4a]/bestaudio', '-x', '--audio-format', 'mp3');
      else args.push('-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b',
        '--merge-output-format', 'mp4');
      args.push(target);
      await runYtDlp(args);
      const files = fs.readdirSync(dir).filter(f => !f.endsWith('.part'));
      if (!files.length) throw new Error('yt-dlp produced no file');
      const buf = fs.readFileSync(path.join(dir, files[0]));
      if (buf.length > MAX_BYTES) throw new Error('File too large (>64MB)');
      if (buf.length < 1000) throw new Error('Downloaded file is empty');
      return buf;
    } catch (e) {
      lastErr = e;
      console.log(`[SIGMA-DL] attempt clients=${clients || 'default'} failed:`, e.message);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  throw lastErr || new Error('Download failed');
}

const PLATFORMS = [
  { key: 'facebook', label: 'Facebook', re: /facebook\.com|fb\.watch/i },
  { key: 'youtube', label: 'YouTube', re: /youtube\.com|youtu\.be/i },
  { key: 'tiktok', label: 'TikTok', re: /tiktok\.com/i },
  { key: 'instagram', label: 'Instagram', re: /instagram\.com/i },
  { key: 'twitter', label: 'Twitter/X', re: /twitter\.com|x\.com/i },
];
function detectPlatform(url) {
  return PLATFORMS.find(p => p.re.test(String(url || ''))) || null;
}

function fmtDuration(sec) {
  sec = Math.round(Number(sec) || 0);
  if (!sec) return 'Unknown';
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? h + ':' : ''}${mm}:${String(s).padStart(2, '0')}`;
}

function cardText(meta, { audio = false, label = '' } = {}) {
  const head = audio ? '🎼 SIGMA-MD MUSIC 🎼' : '🎬 SIGMA-MD VIDEO 🎬';
  const kind = audio ? '🎵 — Song —' : '🎬 — Video —';
  const enjoy = audio ? '🎧 Enjoy Music' : '📺 Enjoy Video';
  return [
    '┌────────────────────┐',
    `│ ${head} │`,
    '└────────────────────┘',
    '',
    kind,
    ` ╰➤ ${meta.title}`,
    '',
    '👤 — Channel —',
    ` ╰➤ ${meta.channel}`,
    '',
    '⏱️ — Duration —',
    ` ╰➤ ${fmtDuration(meta.duration)}`,
    ...(label ? ['', `🌐 — Source —`, ` ╰➤ ${label}`] : []),
    '',
    '┌────────────────────┐',
    '│ ⚡ Processing...   │',
    '│ 🚀 Downloading...  │',
    `│ ${enjoy}      │`,
    '└────────────────────┘',
  ].join('\n');
}

function fetchThumb(url) {
  return new Promise((resolve) => {
    if (!url || !/^https?:\/\//i.test(url)) return resolve(null);
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { timeout: 15000 }, (res) => {
      if (res.statusCode !== 200) { res.resume(); return resolve(null); }
      const chunks = []; let size = 0;
      res.on('data', (c) => { size += c.length; if (size <= 2 * 1024 * 1024) chunks.push(c); });
      res.on('end', () => resolve(size && size <= 2 * 1024 * 1024 ? Buffer.concat(chunks) : null));
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

async function sendCard(bad, from, m, meta, opts) {
  const caption = cardText(meta, opts);
  const thumb = await fetchThumb(meta.thumbnail).catch(() => null);
  if (thumb) await bad.sendMessage(from, { image: thumb, caption }, { quoted: m });
  else await bad.sendMessage(from, { text: caption }, { quoted: m });
}

function safeName(title, ext) {
  const base = String(title || 'sigma-media').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'sigma-media';
  return `${base}.${ext}`;
}

async function sendDownload({ bad, m, from, text, platform, usage, audioOnly = false, allowSearch = false }) {
  const raw = String(text || '').trim();
  const first = raw.split(/\s+/)[0] || '';
  const isUrl = /^https?:\/\//i.test(first);
  // Video commands need a link; audio/song command also accepts a name search.
  if (!raw || (!audioOnly && !allowSearch && !isUrl)) {
    await bad.sendMessage(from, { text: usage }, { quoted: m });
    return;
  }
  if (platform && isUrl && !platform.re.test(first)) {
    await bad.sendMessage(from, { text: `❌ Ye ${platform.label} ka link nahi hai.\n${usage}` }, { quoted: m });
    return;
  }
  const input = isUrl ? first : raw;
  const label = platform ? platform.label : (detectPlatform(input)?.label || (audioOnly ? 'YouTube' : 'Media'));
  await bad.sendMessage(from, { react: { text: '⏳', key: m.key } }).catch(() => {});
  try {
    // Card first (thumbnail + title/channel/duration), media after.
    let meta = null;
    try { meta = await getMetadata(input); } catch (e) { console.log('[SIGMA-DL] metadata failed:', e.message); }
    if (meta) await sendCard(bad, from, m, meta, { audio: audioOnly, label });
    const buf = await downloadMedia((meta && meta.url) || input, { audioOnly });
    if (audioOnly) {
      await bad.sendMessage(from, {
        audio: buf, mimetype: 'audio/mpeg', ptt: false,
        fileName: safeName(meta && meta.title, 'mp3'),
      }, { quoted: m });
    } else {
      await bad.sendMessage(from, {
        video: buf, mimetype: 'video/mp4',
        fileName: safeName(meta && meta.title, 'mp4'),
        caption: `✅ *${label} Download*\n> ⚡ Powered by SIGMA MD`,
      }, { quoted: m });
    }
    await bad.sendMessage(from, { react: { text: '✅', key: m.key } }).catch(() => {});
  } catch (e) {
    console.error('[SIGMA-DL]', label, e.message);
    await bad.sendMessage(from, { react: { text: '❌', key: m.key } }).catch(() => {});
    await bad.sendMessage(from, {
      text: `❌ ${label} download failed.\n${audioOnly ? 'Song' : 'Video'} private/deleted ho sakti hai ya link ghalat hai. Dusra public link try karo.`,
    }, { quoted: m });
  }
}

module.exports = { downloadMedia, getMetadata, detectPlatform, sendDownload, cardText, fmtDuration, PLATFORMS };
