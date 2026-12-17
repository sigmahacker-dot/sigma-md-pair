// SIGMA-PLUGIN
// .songdl <song name ya youtube link> — audio (mp3) with SIGMA-MD MUSIC card
// (.play/.song purane commands waisay hi hain, ye naya card-style audio hai)
const { sendDownload } = require('../sigmadl');
module.exports = {
  name: 'songdl',
  aliases: ['music2', 'audio2'],
  async handler({ bad, m, from, text }) {
    await sendDownload({
      bad, m, from, text, platform: null, audioOnly: true,
      usage: '🎵 *Usage:* .songdl <song name ya youtube link>\nExample: .songdl Pasoori\nAliases: .music2, .audio2',
    });
  },
};
