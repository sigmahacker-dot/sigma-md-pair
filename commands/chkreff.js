// SIGMA-PLUGIN
// .chkreff — OWNER ONLY. Paired number + naam ke saamne referrals count (sorted).
// .chkreff <number> — us number ke referrals ki detail (naam ke saath).
const reff = require('../sigmareff');
module.exports = {
  name: 'chkreff',
  aliases: ['checkreff', 'refflist'],
  async handler({ bad, m, from, text, prefix, isMainOwner }) {
    const reply = t => bad.sendMessage(from, { text: t }, { quoted: m });
    if (!isMainOwner) {
      await reply('🔒 Sirf *Main Owner* referrals check kar sakta hai.');
      return;
    }
    try {
      const botNumber = String(bad.user?.id || '').split(':')[0].replace(/\D/g, '');
      if (bad.user?.name) reff.rememberName(botNumber, bad.user.name);
      else if (m.key?.fromMe && m.pushName) reff.rememberName(botNumber, m.pushName);
    } catch {}
    const arg = String(text || '').replace(/\D/g, '');
    if (arg) {
      const list = reff.referralsOf(arg);
      const name = reff.nameFor(arg);
      const lines = list.length
        ? list.map((r, i) => {
            const rn = reff.nameFor(r.number);
            return `${i + 1}. ${rn ? `*${rn}* — ` : ''}+${r.number} — ${String(r.at).slice(0, 10)}`;
          }).join('\n')
        : 'Abhi koi referral nahi.';
      await reply(
        `🎁 *REFERRAL DETAIL*\n\n👤 Naam: *${name || 'Naam nahi mila'}*\n📱 Number: +${arg}\n👥 Total referrals: *${list.length}*\n\n${lines}\n\n> ⚡ Powered by SIGMA MD`);
      return;
    }
    const board = reff.leaderboard();
    if (!board.length) {
      await reply('🎁 *REFERRALS*\n\nAbhi koi paired number / referral record nahi.');
      return;
    }
    const total = board.reduce((s, r) => s + r.count, 0);
    const lines = board.map((r, i) =>
      `${i + 1}. ${r.name ? `*${r.name}* — ` : ''}+${r.number} — *${r.count}* referral${r.count === 1 ? '' : 's'}`).join('\n');
    await reply(
      `🎁 *SIGMA MD REFERRALS* 🎁\n\n${lines}\n\n` +
      `👥 Total referrals: *${total}*\n` +
      `Detail: ${prefix}chkreff <number>\n\n> ⚡ Powered by SIGMA MD`);
  },
};
