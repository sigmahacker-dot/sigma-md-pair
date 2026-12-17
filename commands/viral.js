// SIGMA-PLUGIN
// Sample plugin. Copy this file, change name + handler, commit to GitHub,
// deploy — command live. Handler ko ctx milta hai:
// { bad (socket), m (message), from, command, text, prefix, isCreator }
module.exports = {
  name: 'viral',
  aliases: ['viralmd'],
  async handler({ bad, m, from, text }) {
    await bad.sendMessage(from, {
      text: `🔥 *SIGMA MD VIRAL* 🔥\n\nYe command plugin file commands/viral.js se chal rahi hai!${text ? `\nTum ne likha: ${text}` : ''}\n\n> ⚡ Powered by SIGMA MD`,
    }, { quoted: m });
  },
};
