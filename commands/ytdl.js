// SIGMA-PLUGIN
// .youtube <link ya song name> — yt-dlp based video download
const { sendDownload } = require('../sigmadl');
module.exports = {
  name: 'youtube',
  aliases: ['ytdl', 'yt2'],
  async handler({ bad, m, from, text }) {
    const q = String(text || '').trim();
    if (!q) {
      await bad.sendMessage(from, {
        text: '▶️ *Usage:* .youtube <youtube link ya song name>\nExample: .youtube https://youtu.be/xxxxx',
      }, { quoted: m });
      return;
    }
    await sendDownload({ bad, m, from, text: q, platform: null, usage: '', allowSearch: true });
  },
};
