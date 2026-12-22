'use strict';
// SIGMA PRO — lawful commands imported from user's mini-bot (2026-12-16).
// Skipped on purpose: fake channel reacts/votes (chreact/arc/chvote/pollvote),
// view-once bypass (vv/autovv), status steal (save), mass join/forward,
// report/ban tools, ip lookup. Existing drenox commands are not shadowed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { EXTRA_MENU, sc, FOOTER } = require('./sigmaproextra');

const SFX = ['bondo','boom','bruh','ding','fah','famofc','malik','pad','sad','sigma'];
const COMMANDS = ['sigmapro','azkar','tasbeeh','base64','binary','botinfo','count','echo','fancy','groupinfo','grouplink','hash','listadmins','membercount','mygroups','passgen','profile','ram','randommember','tagadmins','time','uptime','vcf','wame','lock','unlock','setgname','setgdesc','ssound','sfx','chinfo'];
const PRO_CMDS = ['azkar','tasbeeh','base64','binary','hash','passgen','echo','fancy','count','time','uptime','botinfo','ram','profile','groupinfo','grouplink','listadmins','membercount','randommember','tagadmins','mygroups','lock','unlock','setgname','setgdesc','ssound','vcf','wame','chinfo'];
const MENU = (p, isPublic) => `╭━━〔 ☠️ 𝗦𝗜𝗚𝗠𝗔 𝗣𝗥𝗢 ☠️ 〕━━┈⊷
┃✮╭────────────────
┃✮│ 🤖 ʙᴏᴛ   : *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*
┃✮│ 👑 ᴏᴡɴᴇʀ  : *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*
┃✮│ 📦 ᴠᴇʀsɪᴏɴ : *4.0*
┃✮│ 📡 ᴍᴏᴅᴇ   : *${isPublic ? 'Public' : 'Private'} MD*
┃✮╰────────────────
╰━━━━━━━━━━━━━━━┈⊷

*╭━━〔 ⚡ sɪɢᴍᴀ ᴘʀᴏ 〕━━┈⊷*
${PRO_CMDS.map((c) => `*┃✮│➣ ${p}${sc(c)}*`).join('\n')}
*╰━━━━━━━━━━━━━━━┈⊷*
${EXTRA_MENU(p)}

🔗 *View Official Channel:*
https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I

> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓`;

async function handle(ctx) {
  const { bad, m, from, command, text, prefix, isCreator, isAdmins, groupMetadata } = ctx;
  if (!COMMANDS.includes(command)) return false;
  const reply = (t, extra={}) => bad.sendMessage(from, { text: String(t).includes('ᴘᴏᴡᴇʀᴇᴅ ʙʏ') ? t : t + FOOTER, ...extra }, { quoted: m });
  const needText = () => { if (!text) { reply(`Usage: ${prefix}${command} <text>`); return true; } return false; };
  const groupOnly = () => { if (!m.isGroup) { reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; } return false; };
  const meta = async () => groupMetadata || await bad.groupMetadata(from).catch(() => null);

  switch (command) {
    case 'sigmapro': {
      const menuText = MENU(prefix, bad.public);
      try { await bad.sendMessage(from, { image: { url: 'https://files.catbox.moe/2c4kji.png' }, caption: menuText }, { quoted: m }); }
      catch { await bad.sendMessage(from, { text: menuText }, { quoted: m }); }
      return true; }
    case 'azkar': await reply('📿 *Azkar*\nSubhanAllah ×33\nAlhamdulillah ×33\nAllahu Akbar ×34'); return true;
    case 'tasbeeh': { const n = Math.min(1000, parseInt(text) || 33); await reply(`📿 Tasbeeh count set: *${n}*\nSubhanAllah — start counting.`); return true; }
    case 'base64': if (!needText()) await reply(Buffer.from(text).toString('base64')); return true;
    case 'binary': if (!needText()) await reply([...Buffer.from(text)].map(b=>b.toString(2).padStart(8,'0')).join(' ')); return true;
    case 'hash': if (!needText()) await reply('SHA256:\n' + crypto.createHash('sha256').update(text).digest('hex')); return true;
    case 'passgen': { const len = Math.max(8, Math.min(64, parseInt(text) || 16)); await reply('🔐 `' + crypto.randomBytes(len).toString('base64url').slice(0, len) + '`'); return true; }
    case 'echo': if (!needText()) await reply(text.slice(0, 2000)); return true;
    case 'fancy': if (!needText()) await reply('✨ ' + text.split('').join(' ') + ' ✨'); return true;
    case 'count': if (!needText()) await reply(`Chars: ${text.length}\nWords: ${text.split(/\s+/).filter(Boolean).length}`); return true;
    case 'time': await reply('🕐 ' + new Date().toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) + ' PKT'); return true;
    case 'uptime': { const s = Math.floor(process.uptime()); await reply(`⏱ Uptime: ${Math.floor(s/3600)}h ${Math.floor(s%3600/60)}m ${s%60}s`); return true; }
    case 'ram': await reply(`💾 RAM used: ${Math.round(process.memoryUsage().rss/1048576)} MB / ${Math.round(os.totalmem()/1048576)} MB`); return true;
    case 'botinfo': await reply(`🤖 *SIGMA MD*\nNode: ${process.version}\nPlatform: ${os.platform()}\nUptime: ${Math.floor(process.uptime()/60)} min`); return true;
    case 'profile': await reply(`👤 ${m.pushName || 'User'}\nJID: ${m.sender}`); return true;
    case 'wame': { const n = text.replace(/\D/g,''); await reply(n ? `https://wa.me/${n}` : `Usage: ${prefix}wame <number>`); return true; }
    case 'vcf': { const n = text.replace(/\D/g,''); if (!n) { await reply(`Usage: ${prefix}vcf <number>`); return true; }
      await bad.sendMessage(from, { contacts: { displayName: n, contacts: [{ vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${n}\nTEL;type=CELL;type=VOICE;waid=${n}:+${n}\nEND:VCARD` }] } }, { quoted: m }); return true; }
    case 'ssound': case 'sfx': { const name = (text || '').toLowerCase().trim();
      if (!SFX.includes(name)) { await reply(`Usage: ${prefix}ssound <${SFX.join('|')}>`); return true; }
      const file = path.join(__dirname, 'assets', 'sfx', name + '.ogg');
      await bad.sendMessage(from, { audio: fs.readFileSync(file), mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m }); return true; }
    case 'chinfo': { const code = (text.match(/channel\/([A-Za-z0-9]+)/) || [])[1];
      if (!code) { await reply(`Usage: ${prefix}chinfo <channel link>`); return true; }
      try { const md = await bad.newsletterMetadata('invite', code);
        await reply(`📢 *${md?.name || 'Channel'}*\nID: ${md?.id || '-'}\nSubscribers: ${md?.subscribers ?? '-'}\n${md?.description || ''}`);
      } catch (e) { await reply('Channel info nahi mili: ' + e.message); } return true; }
    case 'mygroups': { if (!isCreator) { await reply('ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; }
      const groups = await bad.groupFetchAllParticipating().catch(() => ({}));
      const list = Object.values(groups).slice(0, 50).map((g,i)=>`${i+1}. ${g.subject}`).join('\n');
      await reply(`👥 Groups (${Object.keys(groups).length}):\n${list || 'None'}`); return true; }
  }
  // Group commands
  if (groupOnly()) return true;
  const g = await meta(); if (!g) { await reply('Group info nahi mili.'); return true; }
  const admins = (g.participants || []).filter(p => p.admin);
  switch (command) {
    case 'groupinfo': await reply(`👥 *${g.subject}*\nMembers: ${g.participants?.length || 0}\nAdmins: ${admins.length}\n${g.desc || ''}`); return true;
    case 'membercount': await reply(`Members: *${g.participants?.length || 0}*`); return true;
    case 'listadmins': await reply('👑 Admins:\n' + admins.map(a=>'@'+a.id.split('@')[0]).join('\n'), { mentions: admins.map(a=>a.id) }); return true;
    case 'tagadmins': await reply('👑 ' + admins.map(a=>'@'+a.id.split('@')[0]).join(' '), { mentions: admins.map(a=>a.id) }); return true;
    case 'randommember': { const p = g.participants[Math.floor(Math.random()*g.participants.length)];
      await reply('🎲 @' + p.id.split('@')[0], { mentions: [p.id] }); return true; }
    case 'grouplink': if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
      await reply('https://chat.whatsapp.com/' + await bad.groupInviteCode(from)); return true;
    case 'lock': case 'unlock': if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
      await bad.groupSettingUpdate(from, command === 'lock' ? 'announcement' : 'not_announcement');
      await reply(command === 'lock' ? '🔒 Group locked (admins only).' : '🔓 Group unlocked.'); return true;
    case 'setgname': if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
      if (!needText()) { await bad.groupUpdateSubject(from, text.slice(0,100)); await reply('✅ Group name updated.'); } return true;
    case 'setgdesc': if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
      if (!needText()) { await bad.groupUpdateDescription(from, text.slice(0,512)); await reply('✅ Group description updated.'); } return true;
  }
  return false;
}
module.exports = { handle, MENU, COMMANDS };
