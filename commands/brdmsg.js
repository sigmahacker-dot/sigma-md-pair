// SIGMA-PLUGIN
// .brdmsg <message> — OWNER ONLY broadcast.
// Message saare paired users ke apne self-chat (YouChat) mein jata hai:
// har paired socket se usi ke apne number ke JID par, jaisa pair honay par
// welcome message aata hai. Koi external number list nahi, sirf paired users.
// Reply karke .brdmsg lagao to quoted message ka text broadcast hota hai.
const { isSocketOpen } = require('../socket-state');
const reff = require('../sigmareff');

const sleep = ms => new Promise(r => setTimeout(r, ms));
let broadcasting = false;

function pairedSockets(currentBad) {
  const out = [];
  const seen = new Set();
  const add = sock => {
    if (!sock || !sock.user?.id || !isSocketOpen(sock)) return;
    const number = String(sock.user.id).split(':')[0].replace(/\D/g, '');
    if (!number || seen.has(number)) return;
    seen.add(number);
    out.push({ sock, number });
  };
  try {
    if (global.rentbotTracker instanceof Map) {
      for (const tracker of global.rentbotTracker.values()) add(tracker?.connection);
    }
  } catch {}
  add(currentBad); // owner ka apna socket bhi, agar tracker mein na ho
  return out;
}

module.exports = {
  name: 'brdmsg',
  aliases: ['broadcastmsg', 'brd'],
  async handler({ bad, m, from, text, prefix, isMainOwner }) {
    const reply = t => bad.sendMessage(from, { text: t }, { quoted: m });
    if (!isMainOwner) {
      await reply('🔒 Sirf *Main Owner* broadcast bhej sakta hai.');
      return;
    }
    const quotedText = String(m.quoted?.text || m.quoted?.caption || '').trim();
    const message = String(text || '').trim() || quotedText;
    if (!message) {
      await reply(
        `📢 *SIGMA MD BROADCAST*\n\nUsage:\n${prefix}brdmsg <message>\n` +
        `ya kisi message ko reply karke ${prefix}brdmsg lagao.\n\n` +
        `Message saare paired users ke apne self-chat (YouChat) mein jayega.`);
      return;
    }
    if (message.length > 4000) {
      await reply('❌ Message bohat lamba hai (max 4000 characters).');
      return;
    }
    if (broadcasting) {
      await reply('⏳ Ek broadcast pehle se chal raha hai, us ke complete honay ka wait karo.');
      return;
    }
    const targets = pairedSockets(bad);
    if (!targets.length) {
      await reply('❌ Abhi koi paired user online nahi, broadcast nahi gaya.');
      return;
    }
    const payload =
      `╭━━━〔 📢 *SIGMA MD BROADCAST* 〕━━━╮\n\n${message}\n\n` +
      `╰━━━━━━━━━━━━━━━━━━━━━━╯\n> ⚡ Powered by SIGMA MD`;
    broadcasting = true;
    let sent = 0;
    const failed = [];
    try {
      await reply(`📢 Broadcast shuru: *${targets.length}* paired users ke self-chat mein bhej raha hoon...`);
      for (const { sock, number } of targets) {
        try {
          try { reff.rememberName(number, sock.user?.name); } catch {}
          const selfJid = `${number}@s.whatsapp.net`;
          await sock.sendMessage(selfJid, { text: payload });
          sent++;
        } catch (e) {
          failed.push(number);
          console.error('[brdmsg]', number, e.message);
        }
        // Rate limit: ek ek karke delay ke saath, spam/ban risk kam
        await sleep(2500 + Math.floor(Math.random() * 1500));
      }
    } finally {
      broadcasting = false;
    }
    await reply(
      `📢 *BROADCAST COMPLETE*\n\n✅ Gaya: *${sent}* paired users ko\n` +
      `❌ Fail: *${failed.length}*${failed.length ? ` (${failed.map(n => '+' + n).join(', ')})` : ''}\n\n` +
      `> ⚡ Powered by SIGMA MD`);
  },
  _pairedSockets: pairedSockets,
};
