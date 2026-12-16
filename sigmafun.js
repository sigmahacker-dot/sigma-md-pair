'use strict';
// SIGMA FUN — fun commands requested 2026-12-16 (SILVER MD style list).
// Only NEW commands live here: propose, bacha, bachi, majboor, tatta,
// crush, shaadi (+ sigmafun menu). Existing drenox commands from that
// list (roast, meme, truth, dare, gali) are NOT shadowed or edited.
const COMMANDS = ['sigmafun', 'propose', 'bacha', 'bachi', 'majboor', 'tatta', 'crush', 'shaadi'];
const MENU = (p) => `🔥 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 — 𝗙𝗨𝗡 𝗖𝗢𝗠𝗠𝗔𝗡𝗗𝗦 👑

💍 "${p}propose"    •  🔥 "${p}roast"
😂 "${p}bacha"   •  👧 "${p}bachi"
💔 "${p}majboor"   •  🍒 "${p}tatta"
💘 "${p}crush"  •  🎬 "${p}meme"
💬 "${p}truth"   😈 "${p}dare"
💍 "${p}shaadi"  🤬 "${p}gali"

> ⚡ Enjoy Fun With SIGMA MD!
> Tip: kisi ko mention ya reply karke chalao, maza double 😄`;

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const pct = () => Math.floor(Math.random() * 101);
const bar = (n) => '█'.repeat(Math.round(n / 10)) + '░'.repeat(10 - Math.round(n / 10));

const LINES = {
  propose: [
    (s, t) => `💍 *PROPOSAL ALERT* 💍\n\n${s} ne ${t} ko propose kar diya! 😍\n\n"Chand taare todne ka wada nahi karta,\nbas zindagi bhar saath nibhaunga. Qubool hai?" 🌹\n\nAccept chance: *${pct()}%* ${bar(pct())}`,
    (s, t) => `💘 ${s} ghutno par baith gaya hai ${t} ke saamne! 💍\n\n"Tu haan kar de, baaki duniya main sambhal lunga." 😎\n\nJawab ka intezaar hai... ⏳`,
    (s, t) => `🌹 *${s} ❤️ ${t}* 🌹\n\nProposal bhej diya gaya hai!\nRing: 💍 | Dil: ❤️ | Himmat: 100%\n\nAb ${t} ki marzi, haan ya naa? 😄`,
  ],
  bacha: [
    (s, t) => `😂 ${t} abhi bacha hai!\nDoodh ki bottle: 🍼 | School bag: 🎒 | Neend time: 9 baje 😴\n\n${s} ne certificate de diya: *Certified Bacha* 🏅`,
    (s, t) => `👶 ${t} ki bacha-level report:\nShararat: ${pct()}% ${bar(pct())}\nZidd: ${pct()}%\nToffee ki demand: har 5 minute 🍬`,
    (s, t) => `😂 ${t} ko dekh kar lagta hai abhi bhi cartoon dekh kar khana khata hai 📺🍚\n\nBacha meter: *${pct()}%*`,
  ],
  bachi: [
    (s, t) => `👧 ${t} full bachi mode mein hai! 🎀\nSelfie: 🤳 | Filter: 100% | Drama: ${pct()}% 😄\n\n${s} ne declare kar diya: *Group ki Bachi* 👑`,
    (s, t) => `💅 ${t} ki bachi report:\nNakhre: ${pct()}% ${bar(pct())}\nEmoji usage: har jumle mein 5 😍🥺✨\nReply speed: mood par depend karta hai 😂`,
    (s, t) => `🎀 ${t} itni bachi hai ke "🥺" bhejte hi sab maan jate hain!\n\nBachi meter: *${pct()}%*`,
  ],
  majboor: [
    (s, t) => `💔 ${t} bechara majboor hai...\nPaise: khatam 💸 | Neend: adhoori 😴 | Zindagi: loading... ⏳\n\n${s} ne tasalli di: "Sabar kar bhai, waqt badlega." 🤲`,
    (s, t) => `😔 *Majboor Report — ${t}*\nMajboori level: ${pct()}% ${bar(pct())}\nWajah: ${pick(['exam aa gaya 📚', 'pocket khaali hai 💸', 'ammi ne kaam de diya 🧹', 'crush ne seen kar diya 👀', 'bijli ka bill aa gaya ⚡'])}\n\nAllah asaan kare 🤲`,
    (s, t) => `💔 ${t} ki majboori dekh kar pathar bhi pigal jaye...\n\n"${pick(['Majboori mein sab karna padta hai', 'Waqt bura hai, banda nahi', 'Sabar ka phal meetha hota hai'])}" — ${s} 😢`,
  ],
  tatta: [
    (s, t) => `🍒 ${t} ka tatta-meter check ho gaya!\nLevel: ${pct()}% ${bar(pct())}\nStatus: ${pick(['full garam 🔥', 'thanda pad gaya 🧊', 'loading mein hai ⏳', 'overload warning ⚠️'])}\n\nReport by: ${s} 😂`,
    (s, t) => `😂 ${t} aaj full tatta mode mein hai 🍒🔥\nHimmat: ${pct()}% | Sharam: ${100 - pct()}%\n\nGroup walo, sambhal ke! 😄`,
    (s, t) => `🍒 *Tatta Certificate*\nNaam: ${t}\nGrade: ${pick(['A+ 🏆', 'A 🔥', 'B+ 😎', 'C — mehnat karo 😂'])}\nIssued by: ${s} / SIGMA MD`,
  ],
  crush: [
    (s, t) => `💘 *Crush Meter*\n${s} ❤️ ${t}\n\n${bar(pct())} *${pct()}%*\n${pick(['Dil garden garden ho gaya 🌹', 'Butterflies udd rahi hain 🦋', 'Seen par bhi khushi hoti hai 👀💕', 'Naam sunte hi smile aa jati hai 😊'])}`,
    (s, t) => `😍 ${s} ka crush expose ho gaya!\nCrush: ${t} 💘\nMohabbat level: *${pct()}%*\n\nAb propose karne ki baari hai — ${'💍'} try karo!`,
    (s, t) => `💕 ${t} ke liye ${s} ke dil ki report:\nDhadkan: tez 💓 | Neend: gayab 😴❌ | Soch: sirf ${t} 💭\n\nCrush score: *${pct()}%*`,
  ],
  shaadi: [
    (s, t) => `💍 *SHAADI MUBARAK* 🎉\n\n${s} 🤵 + ${t} 👰\n\nBaraat: kal shaam 🚗 | Walima: parso 🍗\nMehndi: full dholki 🥁\n\nGroup walo, mithaas khao 🍬😄`,
    (s, t) => `🎊 ${s} aur ${t} ki shaadi fix ho gayi!\nRishta pakka: ${pct()}% ${bar(pct())}\nJahez demand: sirf mohabbat ❤️\n\nDate announce jald hogi 📅`,
    (s, t) => `👰🤵 *${s} weds ${t}*\n\nNikah: Qubool hai, Qubool hai, Qubool hai 💍\nMubarakbaad ka silsila shuru karo 🎉🎉`,
  ],
};

async function handle(ctx) {
  const { bad, m, from, command, text, prefix } = ctx;
  if (!COMMANDS.includes(command)) return false;
  const reply = (t, extra = {}) => bad.sendMessage(from, { text: t, ...extra }, { quoted: m });
  if (command === 'sigmafun') { await reply(MENU(prefix)); return true; }

  const mentioned = (Array.isArray(m.mentionedJid) ? m.mentionedJid.filter(Boolean) : [])[0];
  const quotedSender = m.quoted && m.quoted.sender;
  const targetJid = mentioned || quotedSender || null;
  const senderTag = '@' + String(m.sender || '').split('@')[0];
  let targetTag, mentions = [m.sender];
  if (targetJid) {
    targetTag = '@' + String(targetJid).split('@')[0];
    if (targetJid !== m.sender) mentions.push(targetJid);
  } else if (text && text.trim()) {
    targetTag = text.trim().slice(0, 40);
  } else {
    targetTag = senderTag;
  }
  await reply(pick(LINES[command])(senderTag, targetTag), { mentions });
  return true;
}
module.exports = { handle, MENU, COMMANDS };
