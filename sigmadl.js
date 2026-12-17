'use strict';
// SIGMA DL — yt-dlp based media downloader (FB / YT / TikTok / IG / X).
// Existing .fb/.yt cases untouched; new plugin commands use this helper.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const MAX_BYTES = 64 * 1024 * 1024;

function binPath() {
  const local = path.join(__dirname, 'bin', 'yt-dlp');
  return fs.existsSync(local) ? local : 'yt-dlp';
}

async function downloadMedia(input, { audioOnly = false } = {}) {
  const query = String(input || '').trim();
  if (!query) throw new Error('No link given');
  const isUrl = /^https?:\/\//i.test(query);
  const target = isUrl ? query : `ytsearch1:${query}`;
  const isYoutube = /youtube\.com|youtu\.be/i.test(query) || !isUrl;
  // Datacenter IPs hit YouTube bot-check on default client; retry alternates.
  const clientSets = isYoutube ? [null, 'android_vr,ios,mweb', 'tv,web_safari'] : [null];
  let lastErr = null;
  for (const clients of clientSets) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-dl-'));
    try {
      const out = path.join(dir, 'media.%(ext)s');
      const args = ['--no-playlist', '--no-warnings', '--socket-timeout', '30',
        '--retries', '3', '--max-filesize', '64M', '-o', out];
      if (isYoutube) args.push('--js-runtimes', 'node', '--remote-components', 'ejs:github');
      if (clients) args.push('--extractor-args', `youtube:player_client=${clients}`);
      if (audioOnly) args.push('-f', 'bestaudio[ext=m4a]/bestaudio', '-x', '--audio-format', 'mp3');
      else args.push('-f', 'bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b',
        '--merge-output-format', 'mp4');
      args.push(target);
      await new Promise((res, rej) => execFile(binPath(), args,
        { timeout: 180000, maxBuffer: 10 * 1024 * 1024 },
        (e, so, se) => (e ? rej(new Error(String(se || so || e.message).slice(-400))) : res())));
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

async function sendDownload({ bad, m, from, text, platform, usage }) {
  const url = String(text || '').trim().split(/\s+/)[0];
  if (!url) {
    await bad.sendMessage(from, { text: usage }, { quoted: m });
    return;
  }
  if (platform && !platform.re.test(url)) {
    await bad.sendMessage(from, { text: `❌ Ye ${platform.label} ka link nahi hai.\n${usage}` }, { quoted: m });
    return;
  }
  const label = platform ? platform.label : (detectPlatform(url)?.label || 'Media');
  await bad.sendMessage(from, { react: { text: '⏳', key: m.key } }).catch(() => {});
  try {
    const buf = await downloadMedia(url);
    await bad.sendMessage(from, {
      video: buf, mimetype: 'video/mp4', fileName: 'sigma-video.mp4',
      caption: `✅ *${label} Download*\n> ⚡ Powered by SIGMA MD`,
    }, { quoted: m });
    await bad.sendMessage(from, { react: { text: '✅', key: m.key } }).catch(() => {});
  } catch (e) {
    console.error('[SIGMA-DL]', label, e.message);
    await bad.sendMessage(from, { react: { text: '❌', key: m.key } }).catch(() => {});
    await bad.sendMessage(from, {
      text: `❌ ${label} download failed.\nVideo private/deleted ho sakti hai ya link ghalat hai. Dusra public link try karo.`,
    }, { quoted: m });
  }
}

module.exports = { downloadMedia, detectPlatform, sendDownload, PLATFORMS };
