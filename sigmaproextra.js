'use strict';
// SIGMA PRO EXTRA — naye commands jo SIGMA MD mein nahi thay, apne code
// mein likhe hue (2026-12-22). Menu .sigmapro mein milta hai.
// Existing SIGMA commands edit/shadow nahi hotay: handler sirf in naye
// naamon par chalta hai, drenox switch se pehle.
// Deliberately NOT added: bug/crash/spam, fake reacts/votes/engagement,
// dusron ka view-once/status, CNIC/SIM/IP lookup, mass broadcast/join,
// fake chat/reply, mod APK / piracy downloaders.
const fs = require('fs');
const path = require('path');
const { SESSION_DIR } = require('./session-dir');
const sigmaAutofollow = require('./autofollow');

const COMMANDS = [
  // ai + media
  'imagine', 'trt', 'img2url', 'uploadimg', 'watermark',
  'sepia', 'sharpen', 'resize', 'mirror', 'flop', 'negative',
  'pixelate', 'colorize', 'sketch', 'border', 'circle', 'round',
  'hdimg', 'triggered', 'wanted', 'rip', 'trash', 'angry', 'love',
  // profile + presence
  'pp', 'name', 'bio', 'typing', 'recording', 'presence',
  'alwaysonline', 'online',
  // group + channel
  'listgc', 'listgroup', 'groups', 'channels', 'mychannel',
  'channelinfo', 'followchannel', 'unfollowchannel', 'tagowner',
  'totalmembers', 'ephemeral', 'disappear', 'joinreq', 'requests',
  'approveall', 'rejectall', 'badword', 'antibadword',
  'autosticker', 'packname', 'author',
  // islamic + content
  'surah', 'ayat', 'ghazal', 'naat', 'hamd', 'zikr', 'namaz',
  'azan', 'sehri', 'iftar', 'ramadan', 'eid', 'story',
];
const SC = {a:'ᴀ',b:'ʙ',c:'ᴄ',d:'ᴅ',e:'ᴇ',f:'ꜰ',g:'ɢ',h:'ʜ',i:'ɪ',j:'ᴊ',k:'ᴋ',l:'ʟ',m:'ᴍ',n:'ɴ',o:'ᴏ',p:'ᴘ',q:'ǫ',r:'ʀ',s:'s',t:'ᴛ',u:'ᴜ',v:'ᴠ',w:'ᴡ',x:'x',y:'ʏ',z:'ᴢ'};
const sc = (s) => String(s).toLowerCase().replace(/[a-z]/g, (c) => SC[c] || c);
const FOOTER = '\n\n> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓';
const EXTRA_SECTIONS = [
  ['🤖 ᴀɪ / ᴍᴇᴅɪᴀ', ['imagine','trt','img2url','watermark']],
  ['🖼 ɪᴍᴀɢᴇ ᴇꜰꜰᴇᴄᴛs', ['sepia','sharpen','resize','mirror','flop','negative','pixelate','colorize','sketch','border','circle','hdimg','triggered','wanted','rip','trash','angry','love']],
  ['👤 ᴘʀᴏꜰɪʟᴇ', ['pp','name','bio','typing','recording','presence','alwaysonline','online']],
  ['👥 ɢʀᴏᴜᴘ', ['listgc','groups','tagowner','totalmembers','ephemeral','joinreq','approveall','rejectall','badword','autosticker','packname','author']],
  ['📢 ᴄʜᴀɴɴᴇʟ', ['channels','channelinfo','followchannel','unfollowchannel']],
  ['🕌 ɪsʟᴀᴍɪᴄ', ['surah','ayat','ghazal','naat','hamd','zikr','namaz','azan','sehri','iftar','ramadan','eid','story']],
];
const EXTRA_MENU = (p) => EXTRA_SECTIONS.map(([title, cmds]) =>
  `\n*╭━━〔 ${title} 〕━━┈⊷*\n` + cmds.map((c) => `*┃✮│➣ ${p}${sc(c)}*`).join('\n') + '\n*╰━━━━━━━━━━━━━━━┈⊷*'
).join('\n');

const STATE_FILE = path.join(SESSION_DIR, 'sigma-pro-state.json');
let _stateCache = null;
function loadState() {
  // Har message par file read+parse lag tha; memory cache, save par update.
  if (_stateCache) return _stateCache;
  try { _stateCache = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
  catch { _stateCache = { groups: {}, bots: {} }; }
  if (!_stateCache.groups) _stateCache.groups = {};
  if (!_stateCache.bots) _stateCache.bots = {};
  return _stateCache;
}
function saveState(s) {
  _stateCache = s;
  try { fs.mkdirSync(SESSION_DIR, { recursive: true }); fs.writeFileSync(STATE_FILE, JSON.stringify(s)); } catch {}
}
const digits = (j) => String(j || '').replace(/\D/g, '');
const tag = (j) => '@' + digits(j);
const pick = (a) => a[Math.floor(Math.random() * a.length)];

async function fetchJson(url, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': 'SIGMA-MD-BOT' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}
async function quotedMedia(bad, m) {
  const src = m.quoted || m;
  const mime = src.mimetype || (src.msg && src.msg.mimetype) || '';
  let buffer = null;
  if (typeof src.download === 'function') buffer = await src.download().catch(() => null);
  if (!buffer && typeof bad.downloadMediaMessage === 'function') {
    buffer = await bad.downloadMediaMessage(src).catch(() => null);
  }
  if (!buffer || !buffer.length) return null;
  if (buffer.length > 32 * 1024 * 1024) throw new Error('Media 32MB se bara hai');
  return { buffer, mime };
}
function sharpLib() {
  try { return require('sharp'); } catch { throw new Error('sharp module available nahi hai'); }
}

const BADWORDS = ['bc', 'mc', 'randi', 'gandu', 'chutiya', 'bhosdi', 'madarchod', 'behenchod', 'fuck', 'bitch', 'asshole'];
async function onMessage({ bad, m, from, body, isCreator, botNumber }) {
  try {
    const state = loadState();
    // antibadword: group mein gaali delete (bot admin ho to)
    if (from && from.endsWith('@g.us') && body && state.groups[from] && state.groups[from].badword && !isCreator) {
      const words = String(body).toLowerCase().split(/[^a-z]+/);
      if (words.some((w) => BADWORDS.includes(w))) {
        await bad.sendMessage(from, { delete: m.key }).catch(() => {});
        await bad.sendMessage(from, {
          text: `🚫 ${tag(m.sender)} gaali allowed nahi hai is group mein (antibadword).`,
          mentions: [m.sender],
        }).catch(() => {});
        return true;
      }
    }
    // autosticker: owner ne on kiya ho to image khud sticker ban jaye
    const bot = state.bots[digits(botNumber)] || {};
    if (bot.autosticker && m.mtype === 'imageMessage' && !m.key.fromMe) {
      const media = await quotedMedia(bad, m).catch(() => null);
      if (media && typeof bad.sendImageAsSticker === 'function') {
        await bad.sendImageAsSticker(from, media.buffer, m, {
          packname: bot.packname || 'SIGMA MD BOT', author: bot.author || 'SIGMA',
        }).catch(() => {});
      }
    }
  } catch {}
  return false;
}

async function handle(ctx) {
  const { bad, m, from, command, text, prefix, isCreator, isAdmins, isBotAdmins, groupMetadata, botNumber } = ctx;
  const cmd = String(command || '').toLowerCase();
  if (!COMMANDS.includes(cmd)) return false;
  const p = prefix || '.';
  const reply = (t, opts) => bad.sendMessage(from, { text: String(t).includes('ᴘᴏᴡᴇʀᴇᴅ ʙʏ') ? t : t + FOOTER, ...(opts || {}) }, { quoted: m });
  const target = () => (Array.isArray(m.mentionedJid) && m.mentionedJid[0]) || (m.quoted && m.quoted.sender) || m.sender;
  const state = loadState();
  const botKey = digits(botNumber);
  state.bots[botKey] = state.bots[botKey] || {};

  try {
    switch (cmd) {
      case 'imagine': {
        if (!text) { await reply(`🎨 *Example:* ${p}imagine a wolf under full moon, digital art`); return true; }
        await reply(`*⏳ ɢᴇɴᴇʀᴀᴛɪɴɢ ɪᴍᴀɢᴇ...*\n\n📝 ᴘʀᴏᴍᴘᴛ: "${text}"\n\n_ᴘʟᴇᴀsᴇ ᴡᴀɪᴛ..._`);
        const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(text) + '?width=1024&height=1024&nologo=true';
        await bad.sendMessage(from, { image: { url }, caption: `🎨 *${text}*` + FOOTER }, { quoted: m });
        return true;
      }
      case 'trt': {
        const t = text || (m.quoted && m.quoted.text) || '';
        if (!t) { await reply(`🌐 *Example:* ${p}trt ur|en Assalam o Alaikum\nFormat: ${p}trt <from>|<to> <text> — from khaali rakho to auto detect.`); return true; }
        let fromLang = 'auto', toLang = 'en', body = t;
        const mm = t.match(/^([a-z]{2})\|([a-z]{2})\s+([\s\S]+)$/i);
        if (mm) { fromLang = mm[1]; toLang = mm[2]; body = mm[3]; }
        const j = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(body)}&langpair=${fromLang}|${toLang}`);
        const out = j && j.responseData && j.responseData.translatedText;
        if (!out) throw new Error('Translation nahi mili');
        await reply(`🌐 *Translation (${toLang}):*\n${out}`);
        return true;
      }
      case 'img2url': case 'uploadimg': {
        const media = await quotedMedia(bad, m);
        if (!media) { await reply('🖼 Image ko reply karke ' + p + cmd + ' bhejo, link mil jayega.'); return true; }
        const form = new FormData();
        form.append('reqtype', 'fileupload');
        form.append('fileToUpload', new Blob([media.buffer], { type: media.mime || 'image/jpeg' }), 'sigma.jpg');
        const res = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form });
        const link = (await res.text()).trim();
        if (!/^https?:\/\//.test(link)) throw new Error('Upload fail: ' + link.slice(0, 80));
        await reply(`🔗 *Image Link:*\n${link}`);
        return true;
      }
      case 'watermark': {
        const media = await quotedMedia(bad, m);
        if (!media) { await reply('💧 Image reply karke ' + p + 'watermark <text> bhejo.'); return true; }
        const sharp = sharpLib();
        const label = (text || 'SIGMA MD').slice(0, 40).replace(/[<>&"]/g, '');
        const meta = await sharp(media.buffer).metadata();
        const w = meta.width || 800, h = meta.height || 800;
        const svg = Buffer.from(`<svg width="${w}" height="${h}"><text x="${w - 16}" y="${h - 16}" font-size="${Math.max(20, Math.round(w / 18))}" font-family="sans-serif" font-weight="bold" fill="white" fill-opacity="0.85" text-anchor="end" stroke="black" stroke-opacity="0.4">${label}</text></svg>`);
        const out = await sharp(media.buffer).composite([{ input: svg }]).jpeg().toBuffer();
        await bad.sendMessage(from, { image: out, caption: '💧 Watermark lag gaya — SIGMA MD' }, { quoted: m });
        return true;
      }
      case 'sepia': case 'sharpen': case 'resize': case 'mirror': case 'flop':
      case 'negative': case 'pixelate': case 'colorize': case 'sketch':
      case 'border': case 'circle': case 'round': case 'hdimg': {
        const media = await quotedMedia(bad, m);
        if (!media) { await reply('🖼 Image reply karke ' + p + cmd + ' bhejo.'); return true; }
        const sharp = sharpLib();
        let img = sharp(media.buffer);
        if (cmd === 'sepia') img = img.recomb([[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]);
        else if (cmd === 'sharpen') img = img.sharpen({ sigma: 2 });
        else if (cmd === 'resize') {
          const n = parseInt(text, 10);
          img = img.resize(Number.isFinite(n) && n >= 64 && n <= 4096 ? n : 512);
        } else if (cmd === 'mirror') img = img.flop();
        else if (cmd === 'flop') img = img.flip();
        else if (cmd === 'negative') img = img.negate();
        else if (cmd === 'pixelate') {
          const meta = await sharp(media.buffer).metadata();
          const w = meta.width || 512;
          img = sharp(await sharp(media.buffer).resize(Math.max(8, Math.round(w / 24))).png().toBuffer())
            .resize(w, null, { kernel: 'nearest' });
        } else if (cmd === 'colorize') img = img.modulate({ saturation: 2.2, hue: 25 });
        else if (cmd === 'sketch') img = img.grayscale().negate().blur(2).negate().linear(1.4, -30);
        else if (cmd === 'border') img = img.extend({ top: 24, bottom: 24, left: 24, right: 24, background: { r: 212, g: 175, b: 55 } });
        else if (cmd === 'circle' || cmd === 'round') {
          const meta = await sharp(media.buffer).metadata();
          const s = Math.min(meta.width || 512, meta.height || 512);
          const mask = Buffer.from(`<svg width="${s}" height="${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}" fill="white"/></svg>`);
          const out = await sharp(media.buffer).resize(s, s, { fit: 'cover' })
            .composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
          await bad.sendMessage(from, { image: out, caption: '⭕ SIGMA MD' }, { quoted: m });
          return true;
        } else if (cmd === 'hdimg') {
          const meta = await sharp(media.buffer).metadata();
          img = img.resize(Math.min(2048, (meta.width || 512) * 2)).sharpen({ sigma: 1.2 }).modulate({ saturation: 1.15 });
        }
        const out = await img.jpeg({ quality: 92 }).toBuffer();
        await bad.sendMessage(from, { image: out, caption: `✨ ${cmd} — SIGMA MD` }, { quoted: m });
        return true;
      }
      case 'triggered': case 'wanted': case 'rip': case 'trash': case 'angry': case 'love': {
        const t = target();
        const lines = {
          triggered: '😤 TRIGGERED!', wanted: '🤠 WANTED — zinda ya murda (mazak hai)',
          rip: '🪦 RIP — hamesha yaad rahoge (mazak hai)', trash: '🗑 Ye to trash hai bhai (mazak hai)',
          angry: '😡 Ghussa aa gaya!', love: '❤️ Bohat pyaar!',
        };
        let pic = null;
        try { pic = await bad.profilePictureUrl(t, 'image'); } catch {}
        if (pic) {
          await bad.sendMessage(from, { image: { url: pic }, caption: `${lines[cmd]}\n${tag(t)}`, mentions: [t] }, { quoted: m });
        } else await reply(`${lines[cmd]}\n${tag(t)}`, { mentions: [t] });
        return true;
      }
      case 'pp': {
        const t = target();
        let pic = null;
        try { pic = await bad.profilePictureUrl(t, 'image'); } catch {}
        if (!pic) { await reply('🖼 Profile photo public nahi hai ya lagi hi nahi.'); return true; }
        await bad.sendMessage(from, { image: { url: pic }, caption: `🖼 ${tag(t)}`, mentions: [t] }, { quoted: m });
        return true;
      }
      case 'name': case 'bio': {
        const t = target();
        let status = '';
        try { const s = await bad.fetchStatus(t); status = (s && (s.status || s[0]?.status)) || ''; } catch {}
        await reply(`👤 *Number:* +${digits(t)}\n📝 *Bio/About:* ${status || 'public nahi hai'}`, { mentions: [t] });
        return true;
      }
      case 'typing': case 'recording': case 'presence': {
        const kind = cmd === 'typing' ? 'composing' : cmd === 'recording' ? 'recording' : (text || 'available');
        await bad.sendPresenceUpdate(kind, from).catch(() => {});
        await reply(`✅ Presence: *${kind}*`);
        return true;
      }
      case 'alwaysonline': {
        if (!isCreator) { await reply('ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; }
        const on = /on/i.test(text || '');
        state.bots[botKey].alwaysonline = on; saveState(state);
        if (on) await bad.sendPresenceUpdate('available').catch(() => {});
        await reply(`🟢 Always Online: *${on ? 'ON' : 'OFF'}*`);
        return true;
      }
      case 'online': {
        await bad.sendPresenceUpdate('available', from).catch(() => {});
        await reply('🟢 SIGMA MD online hai.');
        return true;
      }
      case 'listgc': case 'listgroup': case 'groups': {
        if (!isCreator) { await reply('ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; }
        const all = await bad.groupFetchAllParticipating();
        const list = Object.values(all || {});
        if (!list.length) { await reply('👥 Bot kisi group mein nahi hai.'); return true; }
        await reply(`👥 *Groups (${list.length}):*\n\n` + list.slice(0, 50).map((g, i) =>
          `${i + 1}. ${g.subject || 'Group'} — ${(g.participants || []).length} members`).join('\n'));
        return true;
      }
      case 'channels': case 'mychannel': {
        const links = sigmaAutofollow.load().map((c) => /^https?:\/\//i.test(c) ? c : `https://whatsapp.com/channel/${c}`);
        await reply('📢 *SIGMA Official Channels:*\n\n' + (links.length ? links.join('\n\n') : 'Abhi koi channel list mein nahi.'));
        return true;
      }
      case 'channelinfo': case 'followchannel': case 'unfollowchannel': {
        if (!text) { await reply(`📢 *Example:* ${p}${cmd} https://whatsapp.com/channel/xxxx`); return true; }
        const code = sigmaAutofollow.normalize(text);
        const md = await bad.newsletterMetadata('invite', code);
        const id = md && (md.id || md.jid);
        if (!id) throw new Error('Channel nahi mila');
        if (cmd === 'channelinfo') {
          await reply(`📢 *${md.name || 'Channel'}*\n👥 Followers: ${md.subscribers || md.subscriberCount || '—'}\n📝 ${md.description || ''}`);
        } else if (cmd === 'followchannel') {
          await bad.newsletterFollow(id);
          await reply(`✅ Channel follow ho gaya: *${md.name || id}* (sirf is number se)`);
        } else {
          await bad.newsletterUnfollow(id);
          await reply(`✅ Channel unfollow ho gaya: *${md.name || id}*`);
        }
        return true;
      }
      case 'tagowner': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        const owner = groupMetadata.owner || (groupMetadata.participants || []).find((x) => x.admin === 'superadmin')?.id;
        if (!owner) { await reply('👑 Group owner nahi mila.'); return true; }
        await reply(`👑 Group Owner: ${tag(owner)}`, { mentions: [owner] });
        return true;
      }
      case 'totalmembers': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        const parts = groupMetadata.participants || [];
        const admins = parts.filter((x) => x.admin).length;
        await reply(`👥 *${groupMetadata.subject || 'Group'}*\nTotal: *${parts.length}*\nAdmins: *${admins}*\nMembers: *${parts.length - admins}*`);
        return true;
      }
      case 'ephemeral': case 'disappear': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
        const off = /off|0/.test(text || '');
        const secs = off ? 0 : 86400;
        if (typeof bad.groupToggleEphemeral !== 'function') throw new Error('Ye feature is version mein available nahi');
        await bad.groupToggleEphemeral(from, secs);
        await reply(`⏳ Disappearing messages: *${off ? 'OFF' : '24 hours ON'}*`);
        return true;
      }
      case 'joinreq': case 'requests': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        if (typeof bad.groupRequestParticipantsList !== 'function') throw new Error('Join requests list available nahi');
        const list = await bad.groupRequestParticipantsList(from);
        if (!list || !list.length) { await reply('📥 Koi pending join request nahi hai.'); return true; }
        await reply(`📥 *Pending Requests (${list.length}):*\n` + list.map((r, i) => `${i + 1}. +${digits(r.jid || r.id || r)}`).join('\n') +
          `\n\nApprove sab: ${p}approveall · Reject sab: ${p}rejectall`);
        return true;
      }
      case 'approveall': case 'rejectall': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
        const list = await bad.groupRequestParticipantsList(from);
        if (!list || !list.length) { await reply('📥 Koi pending request nahi hai.'); return true; }
        const jids = list.map((r) => r.jid || r.id).filter(Boolean);
        await bad.groupRequestParticipantsUpdate(from, jids, cmd === 'approveall' ? 'approve' : 'reject');
        await reply(`✅ ${jids.length} request(s) ${cmd === 'approveall' ? 'approve' : 'reject'} ho gayi.`);
        return true;
      }
      case 'badword': case 'antibadword': {
        if (!groupMetadata) { await reply('ɢʀᴏᴜᴘ ᴏɴʟʏ.'); return true; }
        if (!isAdmins && !isCreator) { await reply('ᴀᴅᴍɪɴs ᴏɴʟʏ.'); return true; }
        const on = /on/i.test(text || '');
        state.groups[from] = state.groups[from] || {};
        state.groups[from].badword = on; saveState(state);
        await reply(`🚫 Antibadword: *${on ? 'ON — gaali delete hogi (bot admin hona chahiye)' : 'OFF'}*`);
        return true;
      }
      case 'autosticker': {
        if (!isCreator) { await reply('ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; }
        const on = /on/i.test(text || '');
        state.bots[botKey].autosticker = on; saveState(state);
        await reply(`📛 Auto Sticker: *${on ? 'ON — image aate hi sticker banega' : 'OFF'}*`);
        return true;
      }
      case 'packname': case 'author': {
        if (!isCreator) { await reply('ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; }
        if (!text) {
          await reply(`📛 Packname: *${state.bots[botKey].packname || 'SIGMA MD BOT'}*\n✍️ Author: *${state.bots[botKey].author || 'SIGMA'}*\nBadalne ke liye: ${p}${cmd} <naam>`);
          return true;
        }
        state.bots[botKey][cmd] = text.slice(0, 60); saveState(state);
        await reply(`✅ ${cmd === 'packname' ? 'Packname' : 'Author'} set: *${text.slice(0, 60)}*`);
        return true;
      }
      case 'surah': {
        const n = parseInt(text, 10);
        if (!Number.isFinite(n) || n < 1 || n > 114) { await reply(`📖 *Example:* ${p}surah 36 (1-114)`); return true; }
        const j = await fetchJson(`https://api.alquran.cloud/v1/surah/${n}/ur.jalandhry`);
        const d = j && j.data;
        if (!d) throw new Error('Surah nahi mili');
        const ayahs = (d.ayahs || []).slice(0, 10).map((a) => `${a.numberInSurah}. ${a.text}`).join('\n');
        await reply(`📖 *Surah ${d.englishName} (${d.name})* — ${d.numberOfAyahs} ayat\n\n${ayahs}\n\n_Pehli 10 ayat Urdu tarjuma ke saath._`);
        return true;
      }
      case 'ayat': {
        const mm = String(text || '').match(/^(\d{1,3})[:\s](\d{1,3})$/);
        if (!mm) { await reply(`📖 *Example:* ${p}ayat 2:255`); return true; }
        const j = await fetchJson(`https://api.alquran.cloud/v1/ayah/${mm[1]}:${mm[2]}/ur.jalandhry`);
        const d = j && j.data;
        if (!d) throw new Error('Ayat nahi mili');
        await reply(`📖 *${d.surah.englishName} ${mm[1]}:${mm[2]}*\n\n${d.text}`);
        return true;
      }
      case 'ghazal': await reply('🎵 ' + pick([
        'Dil-e-nadaan tujhe hua kya hai, aakhir is dard ki dawa kya hai — Mirza Ghalib',
        'Hazaaron khwahishen aisi ke har khwahish pe dam nikle — Mirza Ghalib',
        'Ranjish hi sahi dil hi dukhane ke liye aa — Ahmad Faraz',
      ])); return true;
      case 'naat': await reply('🕌 ' + pick([
        'Tala al-badru alayna, min thaniyyatil wada — Madinah ki galiyon se aati roshni ka tarana.',
        'Ya Nabi salam alaika, Ya Rasool salam alaika.',
        'Mustafa jaan-e-rehmat pe laakhon salam.',
      ])); return true;
      case 'hamd': await reply('🤲 ' + pick([
        'Alhamdulillah — har haal mein Allah ka shukar.',
        'Wohi Khuda hai, nizam-e-hasti chala raha hai wohi Khuda hai.',
        'La ilaha illallah — dil ka sukoon isi zikr mein hai.',
      ])); return true;
      case 'zikr': await reply('📿 *Zikr:*\nSubhanAllah ×33\nAlhamdulillah ×33\nAllahu Akbar ×34\n\nDil ko sukoon Allah ke zikr se milta hai.'); return true;
      case 'namaz': case 'azan': {
        const city = (text || 'Skardu').slice(0, 40);
        const j = await fetchJson(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=Pakistan&method=1`);
        const t = j && j.data && j.data.timings;
        if (!t) throw new Error('Namaz timings nahi mile, city ka naam check karo');
        await reply(`🕌 *Namaz Timings — ${city}*\nFajr: ${t.Fajr}\nSunrise: ${t.Sunrise}\nDhuhr: ${t.Dhuhr}\nAsr: ${t.Asr}\nMaghrib: ${t.Maghrib}\nIsha: ${t.Isha}`);
        return true;
      }
      case 'sehri': case 'iftar': {
        const city = (text || 'Skardu').slice(0, 40);
        const j = await fetchJson(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=Pakistan&method=1`);
        const t = j && j.data && j.data.timings;
        if (!t) throw new Error('Timings nahi mile');
        await reply(cmd === 'sehri'
          ? `🌙 *Sehri khatam (Fajr) — ${city}:* ${t.Fajr}`
          : `🌙 *Iftar (Maghrib) — ${city}:* ${t.Maghrib}`);
        return true;
      }
      case 'ramadan': await reply('🌙 *Ramadan Mubarak!*\nSehri/Iftar timings ke liye: ' + p + 'sehri <city> · ' + p + 'iftar <city>\nAllah hum sab ki ibadat qubool farmaye. Ameen.'); return true;
      case 'eid': await reply('🌙✨ *Eid Mubarak!*\nAllah aap ki zindagi khushiyon se bhar de. Ameen. — SIGMA MD'); return true;
      case 'story': await reply('📚 ' + pick([
        'Ek chhota sa diya andheri raat mein jalta raha. Hawa ne kaha bujh ja, diya bola: mera kaam roshni dena hai, hawa ka kaam rokna. Subah tak diya jalta raha aur raasta dikhata raha. — Sabak: apna kaam karte raho.',
        'Ek kisaan ne beej boya aur roz paani diya. Log hanse ke kuch nahi uga. Mahino baad wahi beej sab se bara darakht bana. — Sabak: sabar ka phal meetha hota hai.',
        'Pahaad par chadhne wala har qadam par ruk kar saans leta tha, phir bhi choti par pohancha. — Sabak: rukna haar nahi, ruk jana haar hai.',
      ])); return true;
      default:
        return false;
    }
  } catch (e) {
    console.error('sigmaproextra', cmd, e.message);
    await reply(`❌ *${sc(cmd)} ꜰᴀɪʟᴇᴅ!*\n\n⚠️ ${e.message}`).catch(() => {});
    return true;
  }
}

module.exports = { handle, onMessage, COMMANDS, EXTRA_MENU, sc, FOOTER };
