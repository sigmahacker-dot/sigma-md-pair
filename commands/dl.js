// SIGMA-PLUGIN
// .dl <link> — universal downloader: Facebook, YouTube, TikTok, Instagram, X
const { sendDownload } = require('../sigmadl');
module.exports = {
  name: 'dl',
  aliases: ['ttdl', 'instadl', 'tiktokdl'],
  async handler(ctx) {
    await sendDownload({
      ...ctx,
      platform: null,
      usage: '📥 *Usage:* .dl <link>\nFacebook, YouTube, TikTok, Instagram ya X ka public video link bhejo.',
    });
  },
};
