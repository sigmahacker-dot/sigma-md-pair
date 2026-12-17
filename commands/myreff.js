// SIGMA-PLUGIN
// .myreff — paired user sirf APNE referrals dekhe: count + list + apna link.
// Koi argument nahi liya jata, dusre ke referrals dekhna mumkin nahi.
const reff = require('../sigmareff');
module.exports = {
  name: 'myreff',
  aliases: ['myreferrals', 'myref'],
  async handler({ bad, m, from, prefix, isMainOwner }) {
    const reply = t => bad.sendMessage(from, { text: t }, { quoted: m });
    const botNumber = String(bad.user?.id || '').split(':')[0].replace(/\D/g, '');
    const senderNumber = String(m.sender || m.key?.participant || m.key?.remoteJid || '')
      .split('@')[0].split(':')[0].replace(/\D/g, '');
    // Sirf paired number khud apne referrals dekh sakta hai.
    if (!m.key?.fromMe && senderNumber !== botNumber && !isMainOwner) {
      await reply('🔒 *Sirf paired number khud* apne referrals dekh sakta hai.\nApne number par bot pair karke wahan se .myreff lagao.');
      return;
    }
    try { reff.rememberName(botNumber, bad.user?.name || (m.key?.fromMe ? m.pushName : null)); } catch {}
    const list = reff.referralsOf(botNumber);
    const link = reff.linkFor(botNumber);
    const lines = list.length
      ? list.map((r, i) => {
          const rn = reff.nameFor(r.number);
          return `${i + 1}. ${rn ? `*${rn}* — ` : ''}+${r.number} — ${String(r.at).slice(0, 10)}`;
        }).join('\n')
      : 'Abhi koi referral nahi. Apna link share karo, pehla referral yahan show hoga! 🚀';
    await reply(
      `🎁 *MERE REFERRALS* 🎁\n\n` +
      `👥 *Total referrals:* ${list.length}\n\n` +
      `${lines}\n\n` +
      `🔗 *Tumhara referral link:*\n${link}\n\n` +
      `> ⚡ Powered by SIGMA MD`);
  },
};
