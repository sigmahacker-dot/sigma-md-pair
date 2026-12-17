// SIGMA-PLUGIN
// .fbvideo <facebook link> — yt-dlp based (old .fb RapidAPI key dead thi)
const { sendDownload, PLATFORMS } = require('../sigmadl');
module.exports = {
  name: 'fbvideo',
  aliases: ['fb2'],
  async handler(ctx) {
    await sendDownload({
      ...ctx,
      platform: PLATFORMS[0],
      usage: '📘 *Usage:* .fbvideo <facebook video link>\nExample: .fbvideo https://www.facebook.com/watch/?v=xxxxx',
    });
  },
};
