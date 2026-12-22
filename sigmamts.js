'use strict';
// SIGMA MTS-ADDITIONS — commands jo MTS MD mein thay aur SIGMA MD mein nahi
// thay (compare 2026-12-22): channel, officialchannel, help, dlmenu,
// youtube (ytmp4 alias), delch (remch alias, list-only), autofollow
// (per-number consent on/off/status, channelcmds.js se).
// mtsextra/mtspro ke andar ke commands sigmaextra/sigmapro mein pehle se
// hain (sirf menu ka naam farq tha) — kuch duplicate add nahi kiya.
// Existing SIGMA commands edit/shadow nahi hotay: ye handler drenox switch
// se pehle sirf inhi naye naamon par chalta hai.
// Deliberately NOT added: mass follow/unfollow dobara (SIGMA .follow/.addch
// mein pehle hai), fake reacts/votes, bug/crash/spam, dusron ka view-once.
const sigmaAutofollow = require('./autofollow');

const COMMANDS = ['channel', 'officialchannel', 'help', 'dlmenu', 'youtube', 'delch', 'autofollow'];
const BOT_IMAGE = process.env.BOT_IMAGE_URL || 'https://files.catbox.moe/2c4kji.png';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const FOLLOWED = ['SUBSCRIBER', 'FOLLOWER', 'ADMIN', 'OWNER'];

function channelLinks() {
  return sigmaAutofollow.load().map(c =>
    /^https?:\/\//i.test(c) ? c : `https://whatsapp.com/channel/${c}`);
}

async function sendCard(bad, from, m, caption) {
  try {
    await bad.sendMessage(from, { image: { url: BOT_IMAGE }, caption }, { quoted: m });
  } catch {
    await bad.sendMessage(from, { text: caption }, { quoted: m });
  }
}

// ── Own-socket follow/unfollow (sirf apna paired number, mass nahi) ──
async function resolveId(sock, input) {
  const code = sigmaAutofollow.normalize(input);
  if (!code) throw new Error('Invalid channel link');
  if (code.endsWith('@newsletter') || /^\d+$/.test(code)) return code;
  const md = await sock.newsletterMetadata('invite', code);
  const id = md?.id || md?.jid;
  if (!id) throw new Error('Channel ID nahi mila');
  return id;
}
async function viewerRole(sock, id) {
  try {
    const md = await sock.newsletterMetadata('jid', id);
    return String(md?.viewer_metadata?.role || md?.viewerMetadata?.role || '').toUpperCase();
  } catch { return ''; }
}
async function followOwn(sock, input) {
  let id = await resolveId(sock, input);
  if (/^\d+$/.test(String(id))) id = id + '@newsletter';
  if (FOLLOWED.includes(await viewerRole(sock, id))) return { id, already: true };
  const r = typeof sock.newsletterFollow === 'function'
    ? await sock.newsletterFollow(id) : await sock.newsletterMsg(id, { type: 'FOLLOW' });
  const errs = Array.isArray(r) ? r : r?.errors;
  if (errs && errs.length) throw new Error(errs[0]?.message || 'Follow failed');
  return { id, already: false };
}
async function unfollowOwn(sock, input) {
  let id = await resolveId(sock, input);
  if (/^\d+$/.test(String(id))) id = id + '@newsletter';
  const r = typeof sock.newsletterUnfollow === 'function'
    ? await sock.newsletterUnfollow(id) : await sock.newsletterMsg(id, { type: 'UNFOLLOW' });
  const errs = Array.isArray(r) ? r : r?.errors;
  if (errs && errs.length) throw new Error(errs[0]?.message || 'Unfollow failed');
  return id;
}

async function handle({ bad, m, from, command, text, prefix, isCreator, botNumber }) {
  const cmd = String(command || '').toLowerCase();
  if (!COMMANDS.includes(cmd)) return false;
  const p = prefix || '.';
  const chat = from || m.chat;

  if (cmd === 'channel' || cmd === 'officialchannel') {
    const links = channelLinks();
    const caption = `📢 *SIGMA MD BOT — OFFICIAL CHANNELS* 👑\n\n` +
      `Updates, new features aur announcements sab se pehle yahan milte hain.\n\n` +
      (links.length
        ? links.map((c, i) => `🔗 *Channel ${i + 1}:*\n${c}`).join('\n\n')
        : 'Abhi koi channel list mein nahi hai.') +
      `\n\n🔔 Auto-follow band karna ho to *${p}autofollow off* bhejo.\n\n> *POWERED BY SIGMA MD BOT*`;
    await sendCard(bad, chat, m, caption);
    return true;
  }

  if (cmd === 'help') {
    const caption = `╭━━〔 ☠️ 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 — 𝗛𝗘𝗟𝗣 ☠️ 〕━━┈⊷\n` +
      `┃✮│ 🤖 ʙᴏᴛ   : *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*\n` +
      `┃✮│ 📡 ᴍᴏᴅᴇ   : *${bad.public ? 'Public' : 'Private'} MD*\n` +
      `╰━━━━━━━━━━━━━━━┈⊷\n\n` +
      `*╭━━〔 ⚡ ᴍᴇɴᴜ ᴄᴀᴛᴇɢᴏʀɪᴇs 〕━━┈⊷*\n` +
      `*┃✮│➣ ${p}allmenu*\n*┃✮│➣ ${p}sigmapro*\n*┃✮│➣ ${p}sigmaextra*\n` +
      `*┃✮│➣ ${p}ownermenu*\n*┃✮│➣ ${p}groupmenu*\n*┃✮│➣ ${p}downloadmenu*\n` +
      `*┃✮│➣ ${p}dlmenu*\n*┃✮│➣ ${p}funmenu*\n*┃✮│➣ ${p}gamemenu*\n` +
      `*┃✮│➣ ${p}animemenu*\n*┃✮│➣ ${p}stickermenu*\n*┃✮│➣ ${p}utilitymenu*\n` +
      `*┃✮│➣ ${p}voicemenu*\n*┃✮│➣ ${p}emojimenu*\n*┃✮│➣ ${p}logomenu*\n` +
      `*┃✮│➣ ${p}aimenu*\n*┃✮│➣ ${p}miscmenu*\n*┃✮│➣ ${p}imagemenu*\n` +
      `*┃✮│➣ ${p}channel*\n*┃✮│➣ ${p}autofollow*\n` +
      `*╰━━━━━━━━━━━━━━━┈⊷*\n\n` +
      `🔗 *View Official Channel:*\nhttps://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I\n\n` +
      `> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓`;
    await sendCard(bad, chat, m, caption);
    return true;
  }

  if (cmd === 'dlmenu') {
    const cmds = ['song', 'play', 'ytmp3', 'ytmp4', 'youtube', 'video', 'tiktok',
      'instagram', 'facebook', 'twitter', 'threads', 'capcut', 'spotify',
      'pinterest', 'apk', 'mediafire'];
    const caption = `╭━━〔 ⬇️ DOWNLOAD MENU 〕━━┈⊷\n` +
      cmds.map(c => `┃✮│➣ ${p}${c}`).join('\n') +
      `\n╰━━━━━━━━━━━━━━━┈⊷\n\n> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓`;
    await sendCard(bad, chat, m, caption);
    return true;
  }

  if (cmd === 'youtube') {
    const { sendDownload, PLATFORMS } = require('./sigmadl');
    const platform = (PLATFORMS || []).find(x => x.key === 'youtube') || null;
    await sendDownload({
      bad, m, from: chat, text, platform, audioOnly: false, allowSearch: true,
      usage: `*Usage:* ${p}youtube <song name ya youtube url>`,
    });
    return true;
  }

  if (cmd === 'delch') {
    if (!isCreator) { await m.reply('🚫 Ye command sirf Owner ke liye hai.'); return true; }
    const code = sigmaAutofollow.normalize(text || '');
    if (!code) { await m.reply(`*Example:* ${p}delch https://whatsapp.com/channel/xxxx`); return true; }
    const before = sigmaAutofollow.load();
    const after = sigmaAutofollow.save(before.filter(c => c !== code));
    await m.reply(before.length !== after.length
      ? `🗑️ *Channel auto-follow list se hata diya*\n🔗 https://whatsapp.com/channel/${code}\n📋 Remaining auto-follow: ${after.length}\n\nNote: ye sirf list se hataya hai. Sab online paired users se unfollow karwana ho to *${p}remch* use karo.`
      : `ℹ️ Ye channel auto-follow list mein tha hi nahi.\n📋 Auto-follow channels: ${after.length} (${p}listch)`);
    return true;
  }

  if (cmd === 'autofollow') {
    if (!isCreator) {
      await m.reply('🚫 Autofollow sirf paired number ka owner apne number se badal sakta hai.');
      return true;
    }
    const num = String(botNumber || bad.user?.id || '').split(':')[0].replace(/[^0-9]/g, '');
    const arg = String(text || '').trim().toLowerCase();
    if (arg === 'off') {
      sigmaAutofollow.setEnabled(num, false);
      let done = 0;
      for (const ch of sigmaAutofollow.load()) {
        try { await unfollowOwn(bad, ch); done++; } catch {}
        await sleep(1500);
      }
      await m.reply(`🔕 *Autofollow OFF*\n\nOfficial channels unfollow kar diye (${done}). Dobara on karne ke liye ${p}autofollow on bhejo.`);
    } else if (arg === 'on') {
      sigmaAutofollow.setEnabled(num, true);
      let done = 0;
      for (const ch of sigmaAutofollow.load()) {
        try { await followOwn(bad, ch); done++; } catch {}
        await sleep(2500);
      }
      await m.reply(`🔔 *Autofollow ON*\n\nOfficial channels follow ho gaye (${done}). Band karne ke liye ${p}autofollow off bhejo.`);
    } else {
      await m.reply(`📢 *SIGMA MD Autofollow:* ${sigmaAutofollow.isEnabled(num) ? 'ON ✅' : 'OFF 🔕'}\n\n${p}autofollow on — official channels follow karo\n${p}autofollow off — unfollow karo\n${p}channel — official channels dekho`);
    }
    return true;
  }

  return false;
}

module.exports = { handle, COMMANDS, followOwn, unfollowOwn };
