'use strict';
// SIGMA EXTRA — missing commands from the big menu list sent 2026-12-16.
// Only names that did NOT already exist in drenox/sigmapro/sigmafun live
// here; existing commands are never shadowed or edited. Deliberately NOT
// added: autojoinlinks / autoforward / afwd (mass join/forward), bc
// (broadcast-to-all alias), clearsession (deletes paired sessions),
// paybroadcast (payment spam to all groups). Toggles here are real:
// anticall rejects calls (pair.js call hook), autostatus reads statuses
// (pair.js status hook), autoreqaccept approves join requests (pair.js
// group.join-request hook), antitag/antiforeign/smartreply/pmblocker run
// in onMessage() below. State persists on the Volume (SESSION_DIR).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { SESSION_DIR } = require('./session-dir');
const sigmaRoles = require('./roles');
const { sendVoiceNote } = require('./voice-note');

const COMMANDS = [
  'sigmaextra',
  // core
  'settings', 'status', 'topmembers',
  // media
  'img2pdf', 'topdf', 'pdf', 's', 'audiosticker', 'as', 'emix', 'crop',
  'simage', 'toaudio', 'reelsaudio', 'extractaudio', 'reelsmp3', 'tovideo',
  'mp4', 'drama', 'toptt', 'vn', 'scanqr', 'rmbg', 'invert', 'rotate',
  'wasted', 'waste',
  // text tools
  'styletext', 'spoiler', 'morse', 'wordcount', 'clear',
  // search & info
  'crypto', 'coin', 'dict', 'location', 'loc', 'livelocation', 'liveloc',
  'url', 'insta', 'app',
  // games & fun
  'hangman', 'flipcoin', 'slots', 'casino', 'pick', 'choose', 'simp',
  'shayri', 'maid', 'uniform', 'husbando', 'kitsune', 'animequote',
  // toolkits
  'toolkits',
  // group management
  'link', 'glink', 'revoke', 'tagadmin', 'tagnotadmin', 'tagghost',
  'ghosts', 'warnings', 'unwarn', 'leavegc', 'gcinfo', 'gcname', 'gcdesc',
  'gcdp', 'infogp', 'staff', 'adminlock', 'setgpp', 'autoreqaccept',
  'antitag', 'antiforeign',
  // automation + owner
  'anticall', 'antibug', 'pmblocker', 'smartreply', 'sudo', 'pay', 'order', 'reboot',
  'setbio', 'setabout', 'setpp', 'setmenudp', 'setdp', 'setdpd',
  'setdpdefault', 'setmenumusic', 'setmusic', 'update', 'autostatus',
  'antidelete',
];

const MENU = (p) => `╭━━〔 ✦ SIGMA EXTRA 〕━━╮
┃ Core: ${p}settings · ${p}status · ${p}topmembers
┃ Media: ${p}img2pdf · ${p}s · ${p}crop · ${p}simage
┃ ${p}toaudio · ${p}tovideo · ${p}toptt · ${p}scanqr
┃ ${p}rmbg · ${p}invert · ${p}rotate · ${p}wasted · ${p}emix
┃ Text: ${p}styletext · ${p}spoiler · ${p}morse · ${p}wordcount
┃ Info: ${p}crypto · ${p}dict · ${p}location · ${p}url · ${p}app
┃ Fun: ${p}hangman · ${p}slots · ${p}pick · ${p}simp · ${p}shayri
┃ Anime: ${p}maid · ${p}uniform · ${p}husbando · ${p}kitsune
┃ ${p}animequote · ${p}toolkits
┃ Group: ${p}link · ${p}revoke · ${p}tagadmin · ${p}tagnotadmin
┃ ${p}ghosts · ${p}warnings · ${p}unwarn · ${p}gcinfo · ${p}staff
┃ ${p}adminlock · ${p}setgpp · ${p}antitag on/off
┃ ${p}antiforeign on/off · ${p}autoreqaccept on/off
┃ Auto: ${p}antibug on/off · ${p}anticall on/off · ${p}autostatus on/off
┃ ${p}smartreply on/off · ${p}pmblocker on/off
┃ Owner: ${p}sudo · ${p}pay · ${p}order · ${p}reboot · ${p}setbio
┃ ${p}setpp · ${p}setmusic · ${p}antidelete on/off · ${p}update
╰━━━━━━━━━━━━━━╯
> Powered by SIGMA MD`;

// ── Persistent state (Volume) ──────────────────────────────────────────
const STATE_FILE = path.join(SESSION_DIR, 'sigmaextra.json');
let _state = null;
function loadState() {
  if (_state) return _state;
  try { _state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) || {}; } catch { _state = {}; }
  if (!_state.bots) _state.bots = {};
  if (!_state.groups) _state.groups = {};
  return _state;
}
function saveState() {
  try {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(loadState(), null, 2));
    fs.renameSync(tmp, STATE_FILE);
  } catch (e) { console.error('sigmaextra state save:', e.message); }
}
const botState = (num) => (loadState().bots[String(num || '')] ||= {});
const groupState = (jid) => (loadState().groups[String(jid || '')] ||= {});
const botToggle = (num, key) => botState(num)[key] === true;
const groupToggle = (jid, key) => groupState(jid)[key] === true;

// ── Small helpers ──────────────────────────────────────────────────────
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const digits = (s) => String(s || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
const tag = (jid) => '@' + digits(jid);
async function fetchJson(url, opts = {}, timeoutMs = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...opts, signal: ctl.signal, headers: { 'User-Agent': 'SIGMA-MD-BOT', ...(opts.headers || {}) } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(t); }
}
function ffmpegPipe(buffer, args, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', ...args, 'pipe:1']);
    const out = []; let err = '';
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch {} }, timeoutMs);
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => { err += d.toString(); });
    ff.on('error', (e) => { clearTimeout(timer); reject(e); });
    ff.on('close', (code) => {
      clearTimeout(timer);
      const buf = Buffer.concat(out);
      if (code !== 0 || !buf.length) return reject(new Error('ffmpeg failed: ' + err.slice(0, 200)));
      resolve(buf);
    });
    ff.stdin.on('error', () => {});
    ff.stdin.end(buffer);
  });
}
function sharp() {
  try { return require('sharp'); } catch { throw new Error('sharp module available nahi hai'); }
}
async function quotedMedia(ctx) {
  const { bad, m } = ctx;
  if (!m.quoted) return null;
  const mime = m.quoted.mimetype || (m.quoted.msg && m.quoted.msg.mimetype) || '';
  let buffer = null;
  if (typeof m.quoted.download === 'function') buffer = await m.quoted.download().catch(() => null);
  if (!buffer && typeof bad.downloadMediaMessage === 'function') {
    buffer = await bad.downloadMediaMessage(m.quoted).catch(() => null);
  }
  if (!buffer || !buffer.length) return null;
  if (buffer.length > 64 * 1024 * 1024) throw new Error('Media 64MB se bara hai');
  return { buffer, mime, mtype: m.quoted.mtype || '' };
}
function jpegPdf(jpeg, w, h) {
  // Minimal single-page PDF with an embedded JPEG (no extra deps).
  const objs = [];
  const add = (s) => { objs.push(Buffer.isBuffer(s) ? s : Buffer.from(s, 'latin1')); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  add(Buffer.concat([
    Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, 'latin1'),
    jpeg, Buffer.from('\nendstream', 'latin1'),
  ]));
  const content = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
  add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  let pdf = Buffer.from('%PDF-1.4\n', 'latin1');
  const offsets = [0];
  objs.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf = Buffer.concat([pdf, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
  });
  const xrefAt = pdf.length;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf = Buffer.concat([pdf, Buffer.from(xref + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`, 'latin1')]);
  return pdf;
}

// ── Automation hooks (called from pair.js / drenox.js) ────────────────

// ── Anti-Bug defense (2026-12-25, user order: numbers par bug attack) ──
// Default ON for every paired number (strict heuristics, normal messages
// untouched). Detected crash/bug payload => message delete + sender block
// (+ group remove try) + alert to own number. NO retaliation payload ever.
const antibugEnabled = (num) => botState(num).antibug !== false;
function bugReason(text, mentions) {
  const t = String(text || '');
  if (Array.isArray(mentions) && mentions.filter(Boolean).length >= 50) return 'mass-mention bug (' + mentions.length + ' mentions)';
  if (t.length >= 10000) return 'oversized bug payload (' + t.length + ' chars)';
  if (t.length < 300) return null;
  const count = (re) => (t.match(re) || []).length;
  const combining = count(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u064b-\u065f\u0670\u06d6-\u06dc\u20d0-\u20f0\ufe20-\ufe2f]/g);
  if (combining >= 300 && combining / t.length > 0.3) return 'combining-character crash payload';
  const bidi = count(/[\u202a-\u202e\u2066-\u2069]/g);
  if (bidi >= 20) return 'bidi-control crash payload';
  const zw = count(/[\u200b-\u200f\ufeff\u2060]/g);
  if (zw >= 500) return 'zero-width flood payload';
  if (/(.)\1{1999,}/s.test(t)) return 'repeated-character flood payload';
  return null;
}

// ── Anti-Bug structural scan (2026-12-25 hardening, addition only) ──
// The first guard only saw body text + m.mentionedJid, so a payload
// hidden in caption / interactive / button / list / template /
// location / contact fields, or sent from an @lid JID (block skipped),
// slipped through. This scans the raw message structure with bounded
// recursion and generic size/ratio heuristics only. Payload content is
// never logged, quoted, stored or forwarded — signal type only.
const _SKIP_KEYS = new Set(['url','directPath','mediaKey','fileEncSha256','fileSha256','jpegThumbnail','thumbnail','scanLengths','waveform','midQualityFileSha256','fileName','mimetype','id','stanzaId','participant','remoteJid','quotedMessage','contextInfo']);
const _TEXT_KEYS = new Set(['conversation','text','caption','title','description','displayText','footerText','buttonText','name','address','vcard','selectedId','selectedButtonId','selectedRowId','paramsJson','body','header','contentText','hydratedContentText','hydratedFooterText']);
function collectBugFields(root) {
  const fields = []; const mentions = [];
  let nodes = 0;
  const walk = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || depth > 7 || nodes > 600) return;
    nodes++;
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'mentionedJid' && Array.isArray(v)) { mentions.push(...v.filter(Boolean)); continue; }
      if (typeof v === 'string') {
        if (_TEXT_KEYS.has(k) || (!_SKIP_KEYS.has(k) && v.length >= 2000)) fields.push({ key: k, value: v });
      } else if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array)) {
        if (k !== 'quotedMessage') walk(v, depth + 1);
      }
    }
  };
  walk(root, 0);
  return { fields, mentions };
}
const _STRUCT_TYPES = ['interactiveMessage','buttonsMessage','listMessage','templateMessage','locationMessage','liveLocationMessage','contactMessage','contactsArrayMessage','buttonsResponseMessage','listResponseMessage','templateButtonReplyMessage','interactiveResponseMessage'];
function bugReasonMessage(m, body) {
  const msg = (m && m.message) || {};
  const { fields, mentions } = collectBugFields(msg);
  const allMentions = [...(Array.isArray(m && m.mentionedJid) ? m.mentionedJid : []), ...mentions];
  if (allMentions.filter(Boolean).length >= 50) return 'mass-mention bug (' + allMentions.length + ' mentions)';
  const texts = [String(body || ''), ...fields.map(f => f.value)];
  for (const t of texts) { const r = bugReason(t, null); if (r) return r; }
  const total = texts.reduce((a, t) => a + t.length, 0);
  if (total >= 20000) return 'oversized multi-field payload (' + total + ' chars)';
  const mtype = String((m && m.mtype) || Object.keys(msg)[0] || '');
  const struct = _STRUCT_TYPES.find(t => msg[t] || mtype === t);
  if (struct) {
    const big = fields.find(f => f.value.length >= 3000);
    if (big) return 'oversized ' + struct + ' field (' + big.key + ' ' + big.value.length + ' chars)';
    const vcards = fields.filter(f => f.key === 'vcard');
    if (vcards.length >= 20) return 'contact-array flood (' + vcards.length + ' vcards)';
    if (vcards.some(f => f.value.length >= 5000)) return 'oversized vcard payload';
  }
  return null;
}
const _oversizedHits = new Map();
function rapidOversized(senderKey, size) {
  if (size < 4000) return false;
  const now = Date.now();
  const hits = (_oversizedHits.get(senderKey) || []).filter(ts => now - ts < 60000);
  hits.push(now); _oversizedHits.set(senderKey, hits);
  if (_oversizedHits.size > 2000) _oversizedHits.clear();
  return hits.length >= 4;
}
function blockJidFor(m, from) {
  const cands = [m && m.key && m.key.participantAlt, m && m.key && m.key.remoteJidAlt,
    m && m.senderAlt, m && m.sender, m && m.key && m.key.participant, from].filter(Boolean).map(String);
  return cands.find(j => j.endsWith('@s.whatsapp.net')) || cands.find(j => j.endsWith('@lid')) || null;
}
function isOwnerNumber(num, botNumber) {
  const d = digits(num);
  if (!d) return false;
  if (d === digits(botNumber)) return true;
  const owners = String(process.env.OWNER_NUMBERS || '').split(/[^0-9]+/).filter(Boolean);
  return owners.includes(d);
}

const _bugAlertAt = new Map();
async function bugAlert(bad, botNumber, sender, reason, where) {
  const key = String(botNumber || '') + ':' + String(sender || '');
  if (Date.now() - (_bugAlertAt.get(key) || 0) < 60000) return;
  _bugAlertAt.set(key, Date.now());
  if (_bugAlertAt.size > 2000) _bugAlertAt.clear();
  const self = digits(botNumber);
  if (!self) return;
  await bad.sendMessage(self + '@s.whatsapp.net', {
    text: '🛡️ *SIGMA MD ANTI-BUG*\n\nBug attack blocked.\n👤 Sender: +' + digits(sender) + '\n📍 Chat: ' + where + '\n⚠️ Type: ' + reason + '\n\nMessage delete + sender block kar diya gaya hai.',
  }).catch(() => {});
}
const _callSpam = new Map();
async function onCall(bad, calls, botNumber) {
  for (const c of calls || []) {
    // Call-bug defense: 3+ call offers in 60s from same caller => reject + block.
    if (c.status === 'offer' && c.from && antibugEnabled(botNumber) && digits(c.from) !== digits(botNumber)) {
      const key = String(botNumber || '') + ':' + c.from;
      const now = Date.now();
      const hits = (_callSpam.get(key) || []).filter((ts) => now - ts < 60000);
      hits.push(now); _callSpam.set(key, hits);
      if (_callSpam.size > 2000) _callSpam.clear();
      if (hits.length >= 3) {
        if (typeof bad.rejectCall === 'function') await bad.rejectCall(c.id, c.from).catch(() => {});
        if (typeof bad.updateBlockStatus === 'function') await bad.updateBlockStatus(c.from, 'block').catch(() => {});
        await bugAlert(bad, botNumber, c.from, 'call spam / call bug (' + hits.length + ' calls in 1 min)', 'call');
        continue;
      }
    }
    if (!botToggle(botNumber, 'anticall')) continue;
    if (c.status === 'offer' && typeof bad.rejectCall === 'function') {
      await bad.rejectCall(c.id, c.from).catch(() => {});
      if (c.from) {
        await bad.sendMessage(c.from, { text: '📵 *SIGMA MD:* Calls are not accepted on this number. Please send a message.' }).catch(() => {});
      }
    }
  }
}
async function onStatus(bad, key, botNumber) {
  if (!botToggle(botNumber, 'autostatus') || !key) return;
  await bad.readMessages([key]).catch(() => {});
}
async function onJoinRequest(bad, ev) {
  const id = ev && (ev.id || ev.groupId || ev.jid);
  const participant = ev && (ev.participant || ev.author || ev.requester);
  if (!id || !participant || !groupToggle(id, 'autoreqaccept')) return;
  if (typeof bad.groupRequestParticipantsUpdate === 'function') {
    await bad.groupRequestParticipantsUpdate(id, [participant], 'approve').catch(() => {});
  }
}

const _smartThrottle = new Map();
async function onMessage(ctx) {
  const { bad, m, from, body, isCreator, botNumber } = ctx;
  try {
    if (!m || m.key?.fromMe || !from) return false;
    const textBody = String(body || m.text || '');

    // Anti-Bug: crash/bug payload => delete + block sender (+ group remove).
    if (!isCreator && antibugEnabled(botNumber) && !String(from).endsWith('@newsletter')
        && !String(from).endsWith('@broadcast') && from !== 'status@broadcast') {
      const sender = m.sender || m.key.participant || from;
      let reason = bugReasonMessage(m, textBody);
      if (!reason && rapidOversized(String(botNumber) + ':' + sender, textBody.length)) {
        reason = 'rapid repeated oversized messages';
      }
      if (reason && !isOwnerNumber(sender, botNumber)) {
        const blockJid = blockJidFor(m, from);
        console.log('[antibug] blocked sender=' + digits(blockJid || sender) + ' signal=' + reason + ' at=' + new Date().toISOString());
        await bad.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: m.key.id, participant: m.key.participant } }).catch(() => {});
        if (m.isGroup && typeof bad.groupParticipantsUpdate === 'function') {
          await bad.groupParticipantsUpdate(from, [sender], 'remove').catch(() => {});
        }
        if (typeof bad.updateBlockStatus === 'function' && blockJid && !isOwnerNumber(blockJid, botNumber)) {
          await bad.updateBlockStatus(blockJid, 'block').catch(() => {});
        }
        await bugAlert(bad, botNumber, blockJid || sender, reason, m.isGroup ? 'group' : 'private chat');
        return true;
      }
    }

    // Group protections (admins + creator exempt)
    if (m.isGroup && (groupToggle(from, 'antitag') || groupToggle(from, 'antiforeign')) && !isCreator) {
      let isAdmin = false;
      try {
        const meta = ctx.groupMetadata || await bad.groupMetadata(from).catch(() => null);
        const senderDigits = digits(m.sender);
        isAdmin = (meta?.participants || []).some((p) => p.admin && digits(p.id) === senderDigits);
      } catch {}
      if (!isAdmin) {
        const mentions = Array.isArray(m.mentionedJid) ? m.mentionedJid.filter(Boolean) : [];
        if (groupToggle(from, 'antitag') && mentions.length >= 5) {
          await bad.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: m.key.id, participant: m.key.participant } }).catch(() => {});
          await bad.sendMessage(from, { text: `🚫 ${tag(m.sender)} mass-tagging is not allowed in this group (antitag).`, mentions: [m.sender] }).catch(() => {});
          return true;
        }
        if (groupToggle(from, 'antiforeign')) {
          const senderDigits = digits(m.key.participantAlt || m.sender);
          if (senderDigits && !senderDigits.startsWith('92')) {
            await bad.sendMessage(from, { delete: { remoteJid: from, fromMe: false, id: m.key.id, participant: m.key.participant } }).catch(() => {});
            await bad.sendMessage(from, { text: `🚫 ${tag(m.sender)} this group is for Pakistani numbers only (antiforeign).`, mentions: [m.sender] }).catch(() => {});
            return true;
          }
        }
      }
    }

    // DM automation (owner opt-in, default off)
    if (!m.isGroup && !isCreator && !String(from).endsWith('@newsletter')) {
      if (botToggle(botNumber, 'pmblocker')) {
        await bad.sendMessage(from, { text: '🚫 *SIGMA MD:* Private messages are blocked on this number.' }).catch(() => {});
        if (typeof bad.updateBlockStatus === 'function') await bad.updateBlockStatus(from, 'block').catch(() => {});
        return true;
      }
      if (botToggle(botNumber, 'smartreply') && textBody && !/^[./#!@]/.test(textBody.trim())) {
        const key = botNumber + ':' + from;
        if (Date.now() - (_smartThrottle.get(key) || 0) > 30000) {
          const low = textBody.toLowerCase();
          let ans = null;
          if (/\b(salam|assalam|aoa)\b/.test(low)) ans = 'Wa alaikum assalam! 🤲 Kaise madad kar sakta hoon?';
          else if (/\b(hi|hello|hey)\b/.test(low)) ans = 'Hello! 👋 SIGMA MD yahan hai, kya chahiye?';
          else if (/\b(thank|shukria|shukriya)\b/.test(low)) ans = 'Khushi hui madad karke! 😊';
          else if (/\b(price|rate|kitne|charges)\b/.test(low)) ans = 'Price ke liye apna sawal detail mein likhein, owner jald jawab dega. 💬';
          else if (/\b(menu|commands)\b/.test(low)) ans = 'Commands dekhne ke liye *.menu* bhejein. ⚡';
          if (ans) {
            _smartThrottle.set(key, Date.now());
            if (_smartThrottle.size > 2000) _smartThrottle.clear();
            await bad.sendMessage(from, { text: ans }, { quoted: m }).catch(() => {});
            return true;
          }
        }
      }
    }
  } catch (e) { console.error('sigmaextra onMessage:', e.message); }
  return false;
}

// ── Hangman state ──────────────────────────────────────────────────────
const hangmanGames = new Map();
const HANG_WORDS = ['sigma', 'pakistan', 'skardu', 'hunza', 'whatsapp', 'computer', 'mountain', 'cricket', 'football', 'teacher', 'student', 'mobile', 'internet', 'youtube', 'channel', 'diamond', 'warrior', 'legend', 'kingdom', 'journey'];
const hangmanView = (g) => {
  const shown = g.word.split('').map((c) => (g.guessed.includes(c) ? c.toUpperCase() : '＿')).join(' ');
  return `🎮 *HANGMAN*\n\n${shown}\n\n❤️ Lives: ${'❤️'.repeat(Math.max(0, 6 - g.wrong))}${'🖤'.repeat(g.wrong)}\n🔤 Guessed: ${g.guessed.join(', ') || '-'}\n\nGuess: *.hangman <letter>*`;
};

// ── Main command handler ───────────────────────────────────────────────
async function handle(ctx) {
  const { bad, m, from, command, text, prefix, isCreator, isMainOwner, isAdmins, isBotAdmins, groupMetadata, botNumber, getSetting, setSetting } = ctx;
  if (!COMMANDS.includes(command)) return false;
  const reply = (t, extra = {}) => bad.sendMessage(from, { text: String(t), ...extra }, { quoted: m });
  const usage = (u) => reply(`Usage: ${prefix}${command} ${u}`);
  const ownerOnly = () => { if (!isCreator) { reply('🔒 Owner only.'); return true; } return false; };
  const groupOnly = () => { if (!m.isGroup) { reply('👥 Group only command.'); return true; } return false; };
  const adminOnly = () => { if (!isAdmins && !isCreator) { reply('👑 Admins only.'); return true; } return false; };
  const meta = async () => groupMetadata || await bad.groupMetadata(from).catch(() => null);
  const targetJid = () => (Array.isArray(m.mentionedJid) && m.mentionedJid[0]) || (m.quoted && m.quoted.sender) || null;
  const onOff = async (get, set, label) => {
    const a = (text || '').trim().toLowerCase().split(/\s+/)[0];
    if (a !== 'on' && a !== 'off') { await reply(`${label}: *${get() ? 'ON ✅' : 'OFF ❌'}*\nUse: ${prefix}${command} on/off`); return; }
    set(a === 'on'); saveState();
    await reply(`${label} *${a === 'on' ? 'ON ✅' : 'OFF ❌'}*`);
  };

  try {
    switch (command) {
      case 'sigmaextra': await reply(MENU(prefix)); return true;

      // ── Core ──
      case 'settings': case 'status': {
        const b = botState(botNumber);
        const g = m.isGroup ? groupState(from) : {};
        const yn = (v) => (v ? 'ON ✅' : 'OFF ❌');
        await reply(`⚙️ *SIGMA MD ${command === 'status' ? 'STATUS' : 'SETTINGS'}*\n\n` +
          `⏱ Uptime: ${Math.floor(process.uptime() / 3600)}h ${Math.floor(process.uptime() % 3600 / 60)}m\n` +
          `📞 Anticall: ${yn(b.anticall)}\n👁 Autostatus: ${yn(b.autostatus)}\n` +
          `🤖 Smartreply: ${yn(b.smartreply)}\n🚫 PM Blocker: ${yn(b.pmblocker)}\n` +
          (m.isGroup ? `🏷 Antitag: ${yn(g.antitag)}\n🌍 Antiforeign: ${yn(g.antiforeign)}\n✅ AutoReqAccept: ${yn(g.autoreqaccept)}\n` : '') +
          `\nSaari commands: ${prefix}sigmaextra`);
        return true;
      }
      case 'topmembers': {
        if (groupOnly()) return true;
        const g = await meta(); if (!g) { await reply('Group info nahi mili.'); return true; }
        let activity = {};
        try { activity = JSON.parse(fs.readFileSync(path.join(__dirname, 'database', 'active_users.json'), 'utf8')) || {}; } catch {}
        const rows = (g.participants || [])
          .map((p) => ({ id: p.id, admin: !!p.admin, last: activity[digits(p.id)] || 0 }))
          .sort((a, b2) => b2.last - a.last).slice(0, 10);
        await reply(`🏆 *TOP MEMBERS — ${g.subject}*\n(recently active, bot ke record se)\n\n` +
          rows.map((r, i) => `${i + 1}. ${tag(r.id)}${r.admin ? ' 👑' : ''}${r.last ? ' · ' + new Date(r.last).toLocaleDateString('en-PK') : ''}`).join('\n'),
          { mentions: rows.map((r) => r.id) });
        return true;
      }

      // ── Media ──
      case 'img2pdf': case 'topdf': case 'pdf': {
        const media = await quotedMedia(ctx);
        if (!media || !/image/.test(media.mime)) { await reply('🖼 Reply to an image.'); return true; }
        const img = sharp()(media.buffer).rotate();
        const md = await img.metadata();
        const jpeg = await img.jpeg({ quality: 90 }).toBuffer();
        const title = (text || 'sigma-image').replace(/[^\w\- ]/g, '').trim().slice(0, 60) || 'sigma-image';
        await bad.sendMessage(from, { document: jpegPdf(jpeg, md.width || 800, md.height || 600), mimetype: 'application/pdf', fileName: title + '.pdf' }, { quoted: m });
        return true;
      }
      case 's': {
        const media = await quotedMedia(ctx);
        if (!media) { await reply('Reply to an image/video to make a sticker.'); return true; }
        const opts = { packname: global.packname || 'SIGMA MD', author: global.author || 'SIGMA MD' };
        if (/video/.test(media.mime) && typeof bad.sendVideoAsSticker === 'function') {
          await bad.sendVideoAsSticker(from, media.buffer, m, opts);
        } else if (typeof bad.sendImageAsSticker === 'function') {
          await bad.sendImageAsSticker(from, media.buffer, m, opts);
        } else await reply('Sticker maker available nahi, .sticker try karo.');
        return true;
      }
      case 'audiosticker': case 'as': {
        const sfxName = (text || '').trim().toLowerCase();
        const sfxFile = path.join(__dirname, 'assets', 'sfx', sfxName + '.ogg');
        if (sfxName && fs.existsSync(sfxFile)) {
          await bad.sendMessage(from, { audio: fs.readFileSync(sfxFile), mimetype: 'audio/ogg; codecs=opus', ptt: true }, { quoted: m });
          return true;
        }
        const media = await quotedMedia(ctx);
        if (!media || !/audio|video/.test(media.mime)) { await reply(`Reply to audio, ya ${prefix}as <bondo|boom|bruh|ding|sad|sigma>`); return true; }
        await sendVoiceNote(bad, from, media.buffer, m);
        return true;
      }
      case 'emix': {
        const parts = (text || '').split('+').map((e) => e.trim()).filter(Boolean);
        if (parts.length < 2) { await usage('😀+😎'); return true; }
        try {
          const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><text x="50%" y="58%" font-size="300" text-anchor="middle">${parts[0]}${parts[1]}</text></svg>`;
          const png = await sharp()(Buffer.from(svg)).png().toBuffer();
          await bad.sendImageAsSticker(from, png, m, { packname: 'SIGMA MD', author: 'EmojiMix' });
        } catch { await reply(`${parts[0]}✨${parts[1]}`); }
        return true;
      }
      case 'crop': case 'invert': case 'rotate': case 'wasted': case 'waste': case 'simage': case 'rmbg': {
        const media = await quotedMedia(ctx);
        if (!media || !(/image/.test(media.mime) || /webp/.test(media.mime) || media.mtype === 'stickerMessage')) {
          await reply('🖼 Reply to an image/sticker.'); return true;
        }
        const S = sharp();
        let out, caption = '✅ SIGMA MD';
        if (command === 'simage') {
          out = await S(media.buffer).png().toBuffer(); caption = '🖼 Sticker to Image';
        } else if (command === 'invert') {
          out = await S(media.buffer).negate({ alpha: false }).png().toBuffer(); caption = '🎨 Inverted';
        } else if (command === 'rotate') {
          const deg = Math.max(-360, Math.min(360, parseInt(text) || 90));
          out = await S(media.buffer).rotate(deg, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
          caption = `🔄 Rotated ${deg}°`;
        } else if (command === 'crop') {
          const md = await S(media.buffer).metadata();
          const w = md.width || 512, h = md.height || 512;
          const ratio = /^(\d+)\s*[:x]\s*(\d+)$/.exec((text || '').trim());
          let cw = Math.min(w, h), ch = cw;
          if (ratio) {
            const r = Number(ratio[1]) / Number(ratio[2]);
            if (w / h > r) { ch = h; cw = Math.floor(h * r); } else { cw = w; ch = Math.floor(w / r); }
          }
          out = await S(media.buffer).extract({ left: Math.floor((w - cw) / 2), top: Math.floor((h - ch) / 2), width: cw, height: ch }).png().toBuffer();
          caption = '✂️ Cropped';
        } else if (command === 'rmbg') {
          // Local corner-colour removal (plain backgrounds). No external API.
          const { data, info } = await S(media.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          const px = (x, y) => { const i = (y * info.width + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
          const corners = [px(0, 0), px(info.width - 1, 0), px(0, info.height - 1), px(info.width - 1, info.height - 1)];
          const bg = [0, 1, 2].map((c) => Math.round(corners.reduce((s, p) => s + p[c], 0) / 4));
          for (let i = 0; i < data.length; i += 4) {
            const d = Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
            if (d < 90) data[i + 3] = 0;
            else if (d < 150) data[i + 3] = Math.round(data[i + 3] * (d - 90) / 60);
          }
          out = await S(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
          caption = '🎨 Background removed (plain bg par best)';
        } else { // wasted
          const base = S(media.buffer).grayscale().modulate({ brightness: 0.85 });
          const md = await S(media.buffer).metadata();
          const w = md.width || 800, h = md.height || 800;
          const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect y="${Math.floor(h * 0.42)}" width="${w}" height="${Math.floor(h * 0.16)}" fill="rgba(0,0,0,0.45)"/><text x="50%" y="${Math.floor(h * 0.54)}" font-family="sans-serif" font-weight="bold" font-size="${Math.floor(w / 7)}" fill="#c0392b" text-anchor="middle" letter-spacing="8">WASTED</text></svg>`;
          out = await base.composite([{ input: Buffer.from(svg) }]).png().toBuffer();
          caption = '💀 WASTED';
        }
        await bad.sendMessage(from, { image: out, caption }, { quoted: m });
        return true;
      }
      case 'toaudio': case 'extractaudio': case 'reelsaudio': case 'reelsmp3': {
        const url = (text || '').match(/https?:\/\/\S+/);
        if (url && (command === 'reelsaudio' || command === 'reelsmp3')) {
          const tmp = path.join(os.tmpdir(), 'sigma-reel-' + Date.now() + '.mp3');
          const bin = fs.existsSync(path.join(__dirname, 'bin', 'yt-dlp')) ? path.join(__dirname, 'bin', 'yt-dlp') : 'yt-dlp';
          await reply('🎵 Downloading audio...');
          await new Promise((resolve, reject) => {
            const p = spawn(bin, ['--no-playlist', '-x', '--audio-format', 'mp3', '--max-filesize', '64M', '-o', tmp, url[0]]);
            const t = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} reject(new Error('timeout')); }, 120000);
            p.on('error', (e) => { clearTimeout(t); reject(e); });
            p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error('yt-dlp exit ' + code)); });
          });
          const buf = fs.readFileSync(tmp); fs.unlink(tmp, () => {});
          await bad.sendMessage(from, { audio: buf, mimetype: 'audio/mpeg', ptt: false, fileName: 'audio.mp3' }, { quoted: m });
          return true;
        }
        const media = await quotedMedia(ctx);
        if (!media || !/video|audio/.test(media.mime)) { await reply('🎥 Reply to a video, ya reel link do.'); return true; }
        const mp3 = await ffmpegPipe(media.buffer, ['-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3']);
        await bad.sendMessage(from, { audio: mp3, mimetype: 'audio/mpeg', ptt: false, fileName: 'audio.mp3' }, { quoted: m });
        return true;
      }
      case 'tovideo': case 'mp4': {
        const media = await quotedMedia(ctx);
        if (!media) { await reply('🎬 Reply to a sticker/image/video.'); return true; }
        let mp4;
        try {
          mp4 = await ffmpegPipe(media.buffer, ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-c:a', 'aac', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4']);
        } catch {
          mp4 = await new Promise((resolve, reject) => {
            const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-loop', '1', '-f', 'image2pipe', '-i', 'pipe:0', '-t', '5', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-r', '30', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', 'pipe:1']);
            const out = []; let err = '';
            ff.stdout.on('data', (d) => out.push(d));
            ff.stderr.on('data', (d) => { err += d.toString(); });
            ff.on('error', reject);
            ff.on('close', (code) => { const b = Buffer.concat(out); code === 0 && b.length ? resolve(b) : reject(new Error(err.slice(0, 200))); });
            ff.stdin.on('error', () => {}); ff.stdin.end(media.buffer);
          });
        }
        await bad.sendMessage(from, { video: mp4, mimetype: 'video/mp4', caption: '🎬 SIGMA MD' }, { quoted: m });
        return true;
      }
      case 'toptt': case 'vn': {
        const media = await quotedMedia(ctx);
        if (!media || !/audio|video/.test(media.mime)) { await reply('🎙 Reply to audio/video.'); return true; }
        await sendVoiceNote(bad, from, media.buffer, m);
        return true;
      }
      case 'scanqr': {
        const media = await quotedMedia(ctx);
        if (!media || !/image/.test(media.mime)) { await reply('📱 Reply to a QR image.'); return true; }
        const res = await fetch('https://api.qrserver.com/v1/read-qr-code/', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'fileToUpload=' + encodeURIComponent('data:image/png;base64,' + media.buffer.toString('base64')),
        });
        const data = await res.json().catch(() => null);
        const result = data && data[0] && data[0].symbol && data[0].symbol[0] && data[0].symbol[0].data;
        await reply(result ? `📱 *QR RESULT*\n\n${result}` : '❌ QR code nahi mila.');
        return true;
      }
      case 'drama': {
        if (!text) { await usage('<name>'); return true; }
        const data = await fetchJson('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(text));
        const show = data && data[0] && data[0].show;
        if (!show) { await reply('🎭 Drama/show nahi mila.'); return true; }
        const summary = String(show.summary || '').replace(/<[^>]+>/g, '').slice(0, 500);
        await reply(`🎭 *${show.name}*\n⭐ Rating: ${show.rating?.average ?? '-'}\n📅 Premiered: ${show.premiered || '-'}\n🎬 Genres: ${(show.genres || []).join(', ') || '-'}\n🌐 ${show.officialSite || show.url || ''}\n\n${summary}`);
        return true;
      }

      // ── Text tools ──
      case 'styletext': {
        if (!text) { await usage('<text>'); return true; }
        const map = (base) => text.split('').map((c) => {
          if (c >= 'a' && c <= 'z') return String.fromCodePoint(base + c.charCodeAt(0) - 97);
          if (c >= 'A' && c <= 'Z') return String.fromCodePoint(base - 26 + c.charCodeAt(0) - 65);
          return c;
        }).join('');
        await reply(`✨ *StyleText*\n\n𝗕𝗼𝗹𝗱: ${map(0x1D5EE)}\n𝖬𝗈𝗇𝗈: ${map(0x1D68A)}\n𝒮𝒸𝓇𝒾𝓅𝓉: ${map(0x1D4EA)}`);
        return true;
      }
      case 'spoiler': {
        if (!text) { await usage('<hidden text>'); return true; }
        await reply('⚠️ *SPOILER — tap to read*' + '‎'.repeat(4001) + text.slice(0, 2000));
        return true;
      }
      case 'morse': {
        if (!text) { await usage('<text>'); return true; }
        const M = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', 0: '-----', ' ': '/' };
        await reply('📡 ' + text.toLowerCase().split('').map((c) => M[c] || c).join(' '));
        return true;
      }
      case 'wordcount': {
        const t = text || (m.quoted && m.quoted.text) || '';
        if (!t) { await usage('<text> ya message ko reply karo'); return true; }
        await reply(`🔢 Words: *${t.split(/\s+/).filter(Boolean).length}*\nChars: *${t.length}*\nLines: *${t.split('\n').length}*`);
        return true;
      }
      case 'clear': {
        if (!m.quoted || !m.quoted.key) { await reply('🗑 Jis message ko delete karna hai usay reply karke .clear bhejo (bot admin hona chahiye).'); return true; }
        if (!m.quoted.fromMe && m.isGroup && !isAdmins && !isCreator) { await reply('👑 Admins only.'); return true; }
        await bad.sendMessage(from, { delete: { remoteJid: from, fromMe: !!m.quoted.fromMe, id: m.quoted.key.id || m.quoted.id, participant: m.quoted.key.participant } });
        await reply('🗑 Deleted.');
        return true;
      }

      // ── Search & info ──
      case 'crypto': case 'coin': {
        const ids = { btc: 'bitcoin', bitcoin: 'bitcoin', eth: 'ethereum', ethereum: 'ethereum', usdt: 'tether', sol: 'solana', bnb: 'binancecoin', xrp: 'ripple', doge: 'dogecoin', ada: 'cardano', ton: 'the-open-network' };
        const q = (text || 'bitcoin').trim().toLowerCase();
        const id = ids[q] || q.replace(/\s+/g, '-');
        const data = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd,pkr&include_24hr_change=true`);
        const row = data && data[id];
        if (!row) { await reply('🪙 Coin nahi mila. Try: btc, eth, sol, usdt'); return true; }
        await reply(`🪙 *${id.toUpperCase()}*\n💵 USD: $${row.usd}\n🇵🇰 PKR: Rs ${Number(row.pkr).toLocaleString('en-PK')}\n📈 24h: ${row.usd_24h_change?.toFixed(2) ?? '-'}%`);
        return true;
      }
      case 'dict': {
        if (!text) { await usage('<word>'); return true; }
        const data = await fetchJson('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(text.trim().split(/\s+/)[0]));
        const e = Array.isArray(data) && data[0];
        if (!e) { await reply('📖 Word nahi mila.'); return true; }
        const lines = (e.meanings || []).slice(0, 3).map((mn) => `*${mn.partOfSpeech}:* ${mn.definitions?.[0]?.definition || ''}`);
        await reply(`📖 *${e.word}* ${e.phonetic || ''}\n\n${lines.join('\n')}`);
        return true;
      }
      case 'location': case 'loc': case 'livelocation': case 'liveloc': {
        if (!text) { await usage('<city>'); return true; }
        const data = await fetchJson('https://geocoding-api.open-meteo.com/v1/search?count=1&name=' + encodeURIComponent(text));
        const r = data && data.results && data.results[0];
        if (!r) { await reply('📍 Jagah nahi mili.'); return true; }
        await bad.sendMessage(from, {
          location: { degreesLatitude: r.latitude, degreesLongitude: r.longitude, name: r.name, address: [r.admin1, r.country].filter(Boolean).join(', ') },
        }, { quoted: m });
        if (command.startsWith('live')) await reply('ℹ️ Ye static location pin hai — asal live location phone se share hoti hai.');
        return true;
      }
      case 'url': {
        const link = (text || '').match(/https?:\/\/\S+/);
        if (link) {
          const res = await fetch('https://is.gd/create.php?format=simple&url=' + encodeURIComponent(link[0]));
          const short = (await res.text()).trim();
          await reply(short.startsWith('http') ? `🔗 ${short}` : '❌ Short link nahi bana.');
          return true;
        }
        const media = await quotedMedia(ctx);
        if (!media) { await reply(`🔗 ${prefix}url <link> — short link\nYa media ko reply karo, upload link milega.`); return true; }
        const form = new FormData();
        form.append('reqtype', 'fileupload');
        const ext = (media.mime.split('/')[1] || 'bin').split(';')[0];
        form.append('fileToUpload', new Blob([media.buffer], { type: media.mime || 'application/octet-stream' }), 'sigma.' + ext);
        const res = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form });
        const out = (await res.text()).trim();
        await reply(out.startsWith('http') ? `🔗 ${out}` : '❌ Upload fail ho gaya.');
        return true;
      }
      case 'insta': {
        const user = (text || '').trim().replace(/^@/, '').replace(/https?:\/\/(www\.)?instagram\.com\//, '').split(/[/?]/)[0];
        if (!user) { await usage('<username> — download ke liye ' + prefix + 'ig <post link>'); return true; }
        await reply(`📸 *Instagram*\n👤 @${user}\n🔗 https://www.instagram.com/${user}/\n\nPost download: ${prefix}ig <post link>`);
        return true;
      }
      case 'app': {
        if (!text) { await usage('<app name> — APK ke liye ' + prefix + 'apk <package>'); return true; }
        await reply(`📱 *${text}*\n🔎 Play Store: https://play.google.com/store/search?q=${encodeURIComponent(text)}&c=apps\n\nAPK download: ${prefix}apk <package.name>`);
        return true;
      }

      // ── Games & fun ──
      case 'hangman': {
        let g = hangmanGames.get(from);
        const arg = (text || '').trim().toLowerCase();
        if (!g || arg === 'new' || arg === 'start') {
          g = { word: pick(HANG_WORDS), guessed: [], wrong: 0 };
          hangmanGames.set(from, g);
          await reply(hangmanView(g));
          return true;
        }
        if (!/^[a-z]$/.test(arg)) { await reply(hangmanView(g) + `\n\nGuess karo: ${prefix}hangman <letter> · Naya game: ${prefix}hangman new`); return true; }
        if (g.guessed.includes(arg)) { await reply('⚠️ Ye letter pehle guess ho chuka hai.\n\n' + hangmanView(g)); return true; }
        g.guessed.push(arg);
        if (!g.word.includes(arg)) g.wrong++;
        if (g.word.split('').every((c) => g.guessed.includes(c))) {
          hangmanGames.delete(from);
          await reply(`🎉 *JEET GAYE!* Word tha: *${g.word.toUpperCase()}*\nNaya game: ${prefix}hangman`);
        } else if (g.wrong >= 6) {
          hangmanGames.delete(from);
          await reply(`💀 *GAME OVER!* Word tha: *${g.word.toUpperCase()}*\nNaya game: ${prefix}hangman`);
        } else await reply(hangmanView(g));
        return true;
      }
      case 'flipcoin': await reply('🪙 Coin flip: *' + pick(['HEADS 👑', 'TAILS 🦅']) + '*'); return true;
      case 'slots': case 'casino': {
        const icons = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];
        const r = [pick(icons), pick(icons), pick(icons)];
        const win = r[0] === r[1] && r[1] === r[2];
        const pairWin = r[0] === r[1] || r[1] === r[2] || r[0] === r[2];
        await reply(`🎰 *${command.toUpperCase()}*\n\n[ ${r.join(' | ')} ]\n\n${win ? '🏆 JACKPOT! Teenon same!' : pairWin ? '🎉 Pair ban gaya, chhoti jeet!' : '😅 Haar gaye, phir try karo.'}\n(sirf fun hai, paisa nahi)`);
        return true;
      }
      case 'pick': case 'choose': {
        const opts = (text || '').split(/[|,]/).map((s) => s.trim()).filter(Boolean);
        if (opts.length < 2) { await usage('option1, option2, option3'); return true; }
        await reply(`🎯 SIGMA ne chuna: *${pick(opts)}*`);
        return true;
      }
      case 'simp': {
        const t = targetJid();
        const pct = Math.floor(Math.random() * 101);
        const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
        await reply(`🥺 *SIMP METER*\n${t ? tag(t) : tag(m.sender)} simp level: *${pct}%*\n${bar}\n${pct > 80 ? 'Full simp mode ON 😂' : pct > 50 ? 'Thoda thoda simp hai 😄' : 'Sigma hai, simp nahi 😎'}`,
          { mentions: [t || m.sender] });
        return true;
      }
      case 'shayri': {
        await reply(pick([
          '🌙 "Chand ko dekha to teri yaad aayi,\nraat bhar neend aankhon se door rahi."',
          '💔 "Mohabbat mein haarne ka bhi apna maza hai,\ndil toota magar naam tera hi raha."',
          '🌹 "Gulab ki tarah khilta rahe tera chehra,\nhar subah meri dua mein tera zikr raha."',
          '⭐ "Sitaaron se poochha tera pata,\nhawa ne kaha dil ke qareeb hai."',
          '🍂 "Patjhar mein bhi umeed ka diya jalta raha,\nwaqt badla magar intezaar na badla."',
        ]));
        return true;
      }
      case 'maid': case 'uniform': case 'husbando': case 'kitsune': {
        let url = null;
        try {
          if (command === 'husbando' || command === 'kitsune') {
            const d = await fetchJson(`https://nekos.best/api/v2/${command}`);
            url = d?.results?.[0]?.url;
          } else {
            const tagName = command === 'uniform' ? 'school_uniform' : 'maid';
            const d = await fetchJson(`https://api.nekosapi.com/v4/images/random?rating=safe&limit=1&tags=${tagName}`);
            url = Array.isArray(d) && d[0] && d[0].url;
          }
        } catch {}
        if (url) await bad.sendMessage(from, { image: { url }, caption: `◆ ${command.toUpperCase()}\n> Powered by SIGMA MD` }, { quoted: m });
        else await reply('❌ Image nahi mili, phir try karo.');
        return true;
      }
      case 'animequote': {
        let line = null;
        try {
          const d = await fetchJson('https://api.animechan.io/v1/quotes/random');
          const q = d?.data;
          if (q?.content) line = `💬 "${q.content}"\n\n— ${q.character?.name || 'Unknown'} (${q.anime?.name || 'Anime'})`;
        } catch {}
        await reply(line || pick([
          '💬 "Hard work is worthless for those that don\'t believe in themselves." — Naruto Uzumaki (Naruto)',
          '💬 "Whatever you lose, you\'ll find it again. But what you throw away you\'ll never get back." — Kenshin Himura (Rurouni Kenshin)',
          '💬 "A lesson without pain is meaningless." — Edward Elric (Fullmetal Alchemist)',
        ]));
        return true;
      }
      case 'toolkits': {
        const sub = (text || '').trim().toLowerCase();
        const kits = {
          media: `🧰 *TOOLKITS — MEDIA*\n${prefix}sticker · ${prefix}s · ${prefix}img2pdf · ${prefix}crop\n${prefix}toaudio · ${prefix}tovideo · ${prefix}toptt · ${prefix}enhance\n${prefix}rmbg · ${prefix}invert · ${prefix}rotate · ${prefix}wasted`,
          dev: `🧰 *TOOLKITS — DEV*\n${prefix}base64 · ${prefix}binary · ${prefix}hash · ${prefix}passgen\n${prefix}calc · ${prefix}count · ${prefix}morse · ${prefix}styletext`,
          info: `🧰 *TOOLKITS — INFO*\n${prefix}weather · ${prefix}wiki · ${prefix}crypto · ${prefix}dict\n${prefix}location · ${prefix}news · ${prefix}time`,
          links: `🧰 *TOOLKITS — LINKS*\n${prefix}url · ${prefix}tourl · ${prefix}qr · ${prefix}scanqr\n${prefix}wame · ${prefix}vcf · ${prefix}chinfo`,
        };
        await reply(kits[sub] || `🧰 *TOOLKITS*\n${prefix}toolkits media\n${prefix}toolkits dev\n${prefix}toolkits info\n${prefix}toolkits links`);
        return true;
      }

      // ── Group management ──
      case 'link': case 'glink': {
        if (groupOnly() || adminOnly()) return true;
        await reply('🔗 https://chat.whatsapp.com/' + await bad.groupInviteCode(from));
        return true;
      }
      case 'revoke': {
        if (groupOnly() || adminOnly()) return true;
        const code = await bad.groupRevokeInvite(from);
        await reply('♻️ Group link reset ho gaya.\n🔗 https://chat.whatsapp.com/' + code);
        return true;
      }
      case 'tagadmin': case 'tagnotadmin': case 'staff': {
        if (groupOnly()) return true;
        const g = await meta(); if (!g) { await reply('Group info nahi mili.'); return true; }
        const admins = (g.participants || []).filter((p) => p.admin);
        const members = (g.participants || []).filter((p) => !p.admin);
        const list = command === 'tagnotadmin' ? members : admins;
        const label = command === 'tagnotadmin' ? '👥 MEMBERS' : '👑 ADMINS / STAFF';
        await reply(`${label} (${list.length})\n` + list.slice(0, 100).map((p) => tag(p.id)).join(' ') + (text ? `\n\n${text}` : ''),
          { mentions: list.slice(0, 100).map((p) => p.id) });
        return true;
      }
      case 'ghosts': case 'tagghost': {
        if (groupOnly()) return true;
        const g = await meta(); if (!g) { await reply('Group info nahi mili.'); return true; }
        let activity = {};
        try { activity = JSON.parse(fs.readFileSync(path.join(__dirname, 'database', 'active_users.json'), 'utf8')) || {}; } catch {}
        const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
        const ghosts = (g.participants || []).filter((p) => !p.admin && (activity[digits(p.id)] || 0) < cutoff);
        if (!ghosts.length) { await reply('👻 Koi ghost member nahi — sab active hain!'); return true; }
        await reply(`👻 *GHOST MEMBERS (${ghosts.length})*\n(bot ne 30 din se inki activity nahi dekhi)\n\n` +
          ghosts.slice(0, 50).map((p) => tag(p.id)).join(' '),
          { mentions: ghosts.slice(0, 50).map((p) => p.id) });
        return true;
      }
      case 'warnings': case 'unwarn': {
        if (groupOnly()) return true;
        const t = targetJid();
        if (!t) { await usage('@user'); return true; }
        const warns = (typeof getSetting === 'function' && getSetting(from, 'warns', {})) || {};
        if (command === 'warnings') {
          const list = warns[t] || [];
          await reply(list.length ? `⚠️ ${tag(t)} warnings: *${list.length}/3*\n` + list.map((r, i) => `${i + 1}. ${r}`).join('\n') : `✅ ${tag(t)} ki koi warning nahi.`, { mentions: [t] });
          return true;
        }
        if (adminOnly()) return true;
        if (warns[t] && warns[t].length) {
          warns[t].pop();
          if (!warns[t].length) delete warns[t];
          if (typeof setSetting === 'function') setSetting(from, 'warns', warns);
          await reply(`✅ ${tag(t)} ki ek warning hata di. Baqi: *${(warns[t] || []).length}/3*`, { mentions: [t] });
        } else await reply(`✅ ${tag(t)} ki koi warning nahi thi.`, { mentions: [t] });
        return true;
      }
      case 'leavegc': {
        if (groupOnly() || ownerOnly()) return true;
        await reply('👋 SIGMA MD group chor raha hai. Allah Hafiz!');
        await bad.groupLeave(from);
        return true;
      }
      case 'gcinfo': case 'infogp': case 'gcname': case 'gcdesc': case 'gcdp': {
        if (groupOnly()) return true;
        const g = await meta(); if (!g) { await reply('Group info nahi mili.'); return true; }
        if (command === 'gcname') { await reply(`👥 Group name: *${g.subject}*`); return true; }
        if (command === 'gcdesc') { await reply(`📝 *Description*\n${g.desc || '(koi description nahi)'}`); return true; }
        if (command === 'gcdp') {
          const url = await bad.profilePictureUrl(from, 'image').catch(() => null);
          if (url) await bad.sendMessage(from, { image: { url }, caption: `🖼 ${g.subject}` }, { quoted: m });
          else await reply('🖼 Group DP nahi hai / privacy par hai.');
          return true;
        }
        const admins = (g.participants || []).filter((p) => p.admin);
        await reply(`👥 *${g.subject}*\n🆔 ${from}\n👤 Members: ${g.participants?.length || 0}\n👑 Admins: ${admins.length}\n📅 Created: ${g.creation ? new Date(g.creation * 1000).toLocaleDateString('en-PK') : '-'}\n\n${g.desc || ''}`);
        return true;
      }
      case 'adminlock': {
        if (groupOnly() || adminOnly()) return true;
        const a = (text || '').trim().toLowerCase();
        const lock = a !== 'off';
        await bad.groupSettingUpdate(from, lock ? 'announcement' : 'not_announcement');
        await reply(lock ? '🔒 Admin lock ON — sirf admins message kar sakte hain. Off: ' + prefix + 'adminlock off' : '🔓 Admin lock OFF — sab message kar sakte hain.');
        return true;
      }
      case 'setgpp': {
        if (groupOnly() || adminOnly()) return true;
        const media = await quotedMedia(ctx);
        if (!media || !/image/.test(media.mime)) { await reply('🖼 Image ko reply karo.'); return true; }
        await bad.updateProfilePicture(from, media.buffer);
        await reply('✅ Group DP update ho gaya.');
        return true;
      }
      case 'autoreqaccept': case 'antitag': case 'antiforeign': {
        if (groupOnly() || adminOnly()) return true;
        const labels = { autoreqaccept: '✅ AutoReqAccept (join requests auto-approve)', antitag: '🏷 Antitag (5+ mentions delete)', antiforeign: '🌍 Antiforeign (non-92 numbers delete)' };
        await onOff(() => groupToggle(from, command), (v) => { groupState(from)[command] = v; }, labels[command]);
        return true;
      }

      // ── Automation + owner ──
      case 'anticall': case 'antibug': case 'autostatus': case 'smartreply': case 'pmblocker': {
        if (ownerOnly()) return true;
        const labels = {
          anticall: '📵 Anticall (calls auto-reject)',
          antibug: '🛡️ Anti-Bug (bug payload delete + sender block, call-spam block)',
          autostatus: '👁 Autostatus (status auto-view)',
          smartreply: '🤖 Smartreply (DM keyword replies)',
          pmblocker: '🚫 PM Blocker (DM aate hi block — ehtiyaat!)',
        };
        await onOff(() => command === 'antibug' ? antibugEnabled(botNumber) : botToggle(botNumber, command), (v) => {
          botState(botNumber)[command] = v;
          if (command === 'autostatus') global.autoViewStatus = v;
        }, labels[command]);
        return true;
      }
      case 'antidelete': {
        if (ownerOnly()) return true;
        const a = (text || '').trim().toLowerCase().split(/\s+/)[0];
        if (a !== 'on' && a !== 'off') { await reply(`🗑 Antidelete is chat mein: *${typeof getSetting === 'function' && getSetting(from, 'antidelete', false) ? 'ON ✅' : 'OFF ❌'}*\nUse: ${prefix}antidelete on/off`); return true; }
        if (typeof setSetting === 'function') setSetting(from, 'antidelete', a === 'on');
        if (!global.antidelete) global.antidelete = {};
        global.antidelete[from] = a === 'on';
        await reply(`🗑 Antidelete *${a === 'on' ? 'ON ✅ — deleted messages wapas bheje jayenge' : 'OFF ❌'}*`);
        return true;
      }
      case 'sudo': {
        if (!isMainOwner) { await reply('🔒 Sirf Main Owner sudo manage kar sakta hai.'); return true; }
        const parts = (text || '').trim().split(/\s+/);
        const action = (parts[0] || 'list').toLowerCase();
        const t = targetJid();
        const num = t ? digits(t) : sigmaRoles.normalizeNumber(parts[1] || '');
        if (action === 'list') {
          const roles = sigmaRoles.loadRoles();
          await reply(`👑 *SUDO / BOT ADMINS (${roles.admins.length})*\n` + (roles.admins.map((n) => '• +' + n).join('\n') || 'Koi nahi') +
            `\n\nAdd: ${prefix}sudo add <number>\nRemove: ${prefix}sudo del <number>`);
          return true;
        }
        if (!num) { await usage('add/del <number> ya @user'); return true; }
        if (action === 'add') {
          const r = sigmaRoles.addToRole('admins', [num]);
          await reply(r.added.length ? `✅ +${num} sudo (Bot Admin) ban gaya.` : `ℹ️ +${num} pehle se sudo hai.`);
        } else if (action === 'del' || action === 'remove') {
          const r = sigmaRoles.removeFromRole('admins', [num]);
          await reply(r.removed.length ? `✅ +${num} sudo se hata diya.` : `ℹ️ +${num} sudo list mein nahi tha.`);
        } else await usage('add/del/list');
        return true;
      }
      case 'pay': case 'order': {
        if (ownerOnly()) return true;
        const parts = (text || '').trim().split(/\s+/);
        const amount = parts[0];
        const desc = parts.slice(1).join(' ') || 'SIGMA MD service';
        if (!amount || !/^[\d,.]+$/.test(amount)) { await usage('<amount> <description>'); return true; }
        const id = 'SIGMA-' + Date.now().toString(36).toUpperCase();
        await reply(command === 'pay'
          ? `💳 *PAYMENT REQUEST*\n🧾 ID: ${id}\n💰 Amount: *Rs ${amount}*\n📝 ${desc}\n\nPayment ke baad screenshot bhejein, confirm kar diya jayega.`
          : `🧾 *ORDER CONFIRMED*\n🆔 Order: ${id}\n📦 ${desc}\n💰 Total: *Rs ${amount}*\n\nShukriya! Delivery jald shuru hogi.`);
        return true;
      }
      case 'reboot': {
        if (ownerOnly()) return true;
        await reply('🔄 SIGMA MD reboot ho raha hai, kuch seconds mein wapas online hoga...');
        setTimeout(() => process.exit(0), 1500);
        return true;
      }
      case 'update': {
        if (ownerOnly()) return true;
        await reply(`🔄 *SIGMA MD*\n⏱ Uptime: ${Math.floor(process.uptime() / 60)} min\n📦 Commands: 700+\n\nNaya code Railway deploy se aata hai — self-update yahan se nahi hota (security).`);
        return true;
      }
      case 'setbio': case 'setabout': {
        if (ownerOnly()) return true;
        if (!text) { await usage('<bio text>'); return true; }
        await bad.updateProfileStatus(text.slice(0, 139));
        await reply('✅ Bio update ho gaya.');
        return true;
      }
      case 'setpp': case 'setmenudp': case 'setdp': {
        if (ownerOnly()) return true;
        const media = await quotedMedia(ctx);
        if (!media || !/image/.test(media.mime)) { await reply('🖼 Image ko reply karo.'); return true; }
        const botJid = bad.user?.id;
        await bad.updateProfilePicture(botJid, media.buffer);
        if (command === 'setmenudp') { botState(botNumber).menuDpSet = true; saveState(); }
        await reply('✅ Profile picture update ho gayi.');
        return true;
      }
      case 'setdpd': case 'setdpdefault': {
        if (ownerOnly()) return true;
        if (typeof bad.removeProfilePicture === 'function') await bad.removeProfilePicture(bad.user?.id);
        else throw new Error('removeProfilePicture available nahi');
        await reply('✅ Profile picture hata di gayi (default).');
        return true;
      }
      case 'setmenumusic': case 'setmusic': {
        if (ownerOnly()) return true;
        const musicFile = path.join(SESSION_DIR, 'menu-music-' + digits(botNumber) + '.mp3');
        const media = await quotedMedia(ctx).catch(() => null);
        if (media && /audio|video/.test(media.mime)) {
          const mp3 = /audio\/mpeg/.test(media.mime) ? media.buffer
            : await ffmpegPipe(media.buffer, ['-vn', '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3']);
          if (mp3.length > 10 * 1024 * 1024) { await reply('❌ Music 10MB se chhota rakho.'); return true; }
          fs.mkdirSync(SESSION_DIR, { recursive: true });
          fs.writeFileSync(musicFile, mp3);
          botState(botNumber).menuMusic = true; saveState();
          await reply('🎵 Menu music save ho gaya. Sunne ke liye: ' + prefix + 'setmusic');
          return true;
        }
        if (fs.existsSync(musicFile)) {
          await bad.sendMessage(from, { audio: fs.readFileSync(musicFile), mimetype: 'audio/mpeg', ptt: false, fileName: 'menu-music.mp3' }, { quoted: m });
        } else await reply('🎵 Pehle audio ko reply karke ' + prefix + 'setmusic bhejo, save ho jayega.');
        return true;
      }
      default:
        return false;
    }
  } catch (e) {
    console.error('sigmaextra', command, e.message);
    await reply('❌ ' + command + ' fail ho gaya: ' + e.message).catch(() => {});
    return true;
  }
  return false;
}

module.exports = { handle, onMessage, onCall, onStatus, onJoinRequest, botToggle, groupToggle, MENU, COMMANDS, bugReason, bugReasonMessage, collectBugFields, blockJidFor, antibugEnabled };
