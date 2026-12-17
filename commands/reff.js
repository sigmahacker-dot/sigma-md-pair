// SIGMA-PLUGIN
// .reff — paired user ka apna referral link + us ke referrals count.
// Link se jo naya number pair karega wo is ke referrals mein add hoga.
const reff = require('../sigmareff');
module.exports = {
  name: 'reff',
  aliases: ['referral', 'reflink'],
  async handler({ bad, m, from, prefix, isMainOwner }) {
    const reply = t => bad.sendMessage(from, { text: t }, { quoted: m });
    const botNumber = String(bad.user?.id || '').split(':')[0].replace(/\D/g, '');
    const senderNumber = String(m.sender || m.key?.participant || m.key?.remoteJid || '')
      .split('@')[0].split(':')[0].replace(/\D/g, '');
    // Sirf paired number khud (ya main owner) apna link le sakta hai —
    // kisi aur ke bot par command laga kar us ka link nahi milega.
    if (!m.key?.fromMe && senderNumber !== botNumber && !isMainOwner) {
      await reply('🔒 *Sirf paired number khud* apna referral link le sakta hai.\nApne number par bot pair karke wahan se .reff lagao.');
      return;
    }
    try { reff.rememberName(botNumber, bad.user?.name || (m.key?.fromMe ? m.pushName : null)); } catch {}
    const link = reff.linkFor(botNumber);
    const count = reff.countOf(botNumber);
    await reply(
      `🎁 *SIGMA MD REFERRAL* 🎁\n\n` +
      `🔗 *Tumhara referral link:*\n${link}\n\n` +
      `👥 *Tumhare referrals:* ${count}\n\n` +
      `Ye link doston ko share karo. Is link se jo bhi naya number bot pair karega, ` +
      `wo tumhare referrals mein add ho jayega — aur gifts ke liye tumhara count barhta jayega! 🏆\n` +
      `Apne referrals ki list dekhne ke liye ${prefix}myreff lagao.\n\n` +
      `> ⚡ Powered by SIGMA MD`);
  },
};
