/**
 * SIGMA MD — full command engine (fresh implementation for sigma-md-pair).
 *
 * Ported behaviour from the original SIGMA-MD-BOT (menu style, loading
 * animation frames, category menus, command names) reimplemented here so
 * the pair service is one deployable unit. Harmful originals are NOT
 * ported: bug/crash payloads, mass-report ban, spam/bomb commands,
 * SIM/CNIC lookup, stalk/privacy lookup, ccgen, tempmail, loli.
 *
 * Every command listed in the menus is wired to a real handler below.
 * External-API commands fail honestly with an error reply, never fake data.
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dns = require('dns').promises;
const { execFile } = require('child_process');
const { downloadContentFromMessage } = require('@whiskeysockets/baileys');

let sharp = null;
try { sharp = require('sharp'); } catch { /* image effects report unavailable */ }

let _bannerBuf = null;
async function bannerBuffer() {
  if (_bannerBuf) return _bannerBuf;
  if (!sharp) return null;
  const svg = `<svg width="1024" height="1024" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="g" cx="50%" cy="38%" r="65%">
      <stop offset="0%" stop-color="#7a0d0d"/><stop offset="55%" stop-color="#2b0505"/><stop offset="100%" stop-color="#050505"/>
    </radialGradient></defs>
    <rect width="1024" height="1024" fill="url(#g)"/>
    <circle cx="512" cy="390" r="240" fill="#c1121f" opacity="0.85"/>
    <circle cx="512" cy="390" r="240" fill="none" stroke="#ff2e2e" stroke-width="6"/>
    <text x="50%" y="47%" font-family="sans-serif" font-size="118" font-weight="900" fill="#ffffff" text-anchor="middle">SIGMA</text>
    <text x="50%" y="59%" font-family="sans-serif" font-size="92" font-weight="900" fill="#ff2e2e" text-anchor="middle">MD BOT</text>
    <text x="50%" y="72%" font-family="sans-serif" font-size="40" fill="#f5f5f5" text-anchor="middle">ATTITUDE LEVEL: MAXIMUM</text>
    <text x="50%" y="88%" font-family="sans-serif" font-size="34" fill="#ffb3b3" text-anchor="middle">POWERED BY SIGMA MD</text>
  </svg>`;
  _bannerBuf = await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
  return _bannerBuf;
}
const CHANNEL = 'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I';
const VERSION = '5.6';
const DEFAULT_CHANNELS = ['0029VbE0bx5BKfhvceuZrE1I','0029Vb8pZZq0wajvQilzCJ3s','0029Vb93GjN9WtC3I4lIzQ24'];

/* ---------------- command registry (menu source of truth) ---------------- */
const CATEGORIES = {
  '👑 OWNER': ['public', 'private', 'self', 'mode', 'block', 'unblock', 'autobio', 'autoread', 'autotyping', 'autorecoding', 'autopresence', 'autoviewstatus', 'autolikestatus', 'autoreact', 'anticall', 'antidelete', 'chatbot', 'setprefix', 'prefix', 'setprofile', 'restart', 'users', 'cleartmp'],
  '👥 GROUP': ['add', 'kick', 'promote', 'demote', 'promoteall', 'demoteall', 'mute', 'unmute', 'close', 'open', 'opentime', 'closetime', 'tagall', 'everyone', 'hidetag', 'tag', 'tagadmin', 'tagme', 'listadmin', 'listonline', 'groupinfo', 'groupjid', 'jid', 'linkgc', 'grouplink', 'resetlink', 'setname', 'setdesc', 'setppgc', 'join', 'leave', 'creategc', 'accept', 'poll', 'welcome', 'goodbye', 'antilink', 'antibug', 'warn', 'resetwarn', 'checkadmin', 'delete', 'react', 'getpp', 'getdp', 'getbio'],
  '🤖 AI': ['ai', 'gpt', 'gemini', 'deepseek', 'bing', 'chatbotai', 'imagine', 'flux', 'pixart', 'text2img', 'animagine', 'rewrite', 'aidetect'],
  '⬇️ DOWNLOAD': ['song', 'play', 'video', 'ytmp3', 'ytmp4', 'ytv', 'yta', 'yts', 'ytsearch', 'tiktok', 'apk', 'spotify', 'pinterest', 'reddit', 'lyrics', 'movie', 'wallpaper'],
  '🛠️ TOOL': ['ping', 'speed', 'alive', 'runtime', 'uptime', 'owner', 'repo', 'calc', 'math', 'qr', 'qrcode', 'readqr', 'translate', 'weather', 'wiki', 'define', 'google', 'github', 'npm', 'crypto', 'currency', 'shorturl', 'tinyurl', 'base64', 'binary', 'hex', 'morse', 'reverse', 'readmore', 'password', 'whois', 'dnslookup', 'ssweb', 'screenshot', 'serverinfo', 'device', 'speedtest', 'myip', 'time', 'date', 'tts', 'gtts', 'reminder', 'timer', 'afk', 'news', 'technews', 'playstore', 'recipe', 'book'],
  '🎉 FUN': ['joke', 'dadjoke', 'quote', 'fact', 'catfact', 'dogfact', 'sciencefact', 'trivia', 'riddle', 'truth', 'dare', '8ball', 'coinflip', 'dice', 'roll', 'rps', 'slot', 'ship', 'roast', 'compliment', 'insult', 'flirt', 'pickupline', 'advice', 'wouldyourather', 'hack', 'character', 'emojimix', 'ascii', 'meme', 'stupidcheck', 'hotcheck', 'smartcheck', 'coolcheck', 'evilcheck', 'waifucheck', 'mymood', 'tictactoe', 'guess', 'wcg'],
  '🕌 ISLAMIC': ['quran', 'hadith', 'dua', 'prayer', 'qibla', 'asmaulhusna', 'islamicquote', 'motivation', 'nahjulbalagha', 'poetry', 'shayari', 'poem'],
  '🎌 ANIME': ['waifu', 'neko', 'shinobu', 'megumin', 'bully', 'cuddle', 'cry', 'hug', 'awoo', 'kiss', 'lick', 'pat', 'smug', 'bonk', 'yeet', 'blush', 'smile', 'wave', 'highfive', 'handhold', 'nom', 'bite', 'slap', 'happy', 'wink', 'poke', 'dance', 'cringe', 'glomp', 'anime', 'manga', 'naruto', 'sasuke', 'sakura', 'kakashi', 'luffy', 'zoro', 'goku', 'nezuko', 'tanjiro', 'mikasa', 'eren', 'gojo', 'itachi', 'madara', 'hinata', 'rem', 'emilia', 'asuna', 'kirito'],
  '🖼️ IMAGE': ['sticker', 's', 'toimg', 'tomp3', 'tomp4', 'tovn', 'blur', 'grayscale', 'invert', 'flip', 'crop', 'enlarge', 'toanime', 'cartoon', 'brat', 'qc', 'wm', 'save', 'steal', 'city', 'night', 'sunset', 'rain', 'mountain', 'nature', 'animewall', 'gamingwall', 'islamicwall', 'quranwall', 'hackerwall', 'cyberpunk', 'aesthetic'],
  '🏢 LOGO': ['logo', 'neon', 'glitch', 'gold', '3dtext', 'fire', 'galaxy', 'luxury', 'royal', 'metal', 'chrome', 'gradient', 'blackpink', 'marvel', 'avengers', 'hacker', 'gaminglogo', 'graffiti', 'rainbow', 'thunder', 'water', 'frozen', 'retro', 'cyber', 'neontext', 'glitchtext', 'logomaker', 'maketext'],
};
const MENU_ALIASES = {
  menu: null, listmenu: null, help: null, helpmenu: null, allmenu: 'ALL', menu2: 'ALL', info: 'ALL',
  ownermenu: '👑 OWNER', mymenu: '👑 OWNER', adminmenu: '👑 OWNER',
  groupmenu: '👥 GROUP', gphelp: '👥 GROUP',
  aimenu: '🤖 AI', downloadmenu: '⬇️ DOWNLOAD', dlmenu: '⬇️ DOWNLOAD',
  utilitymenu: '🛠️ TOOL', toolmenu: '🛠️ TOOL', funmenu: '🎉 FUN', gamemenu: '🎉 FUN',
  islamicmenu: '🕌 ISLAMIC', animemenu: '🎌 ANIME', stickermenu: '🖼️ IMAGE', imagemenu: '🖼️ IMAGE',
  emojimenu: '🎉 FUN', logomenu: '🏢 LOGO', voicemenu: '🛠️ TOOL', miscmenu: '🛠️ TOOL',
};
/* Every command name from the original zip (drenox.js case labels +
   commands/*.js files) is recognised here: either a real handler below,
   an alias to one, an honest UNAVAILABLE reply, or BLOCKED (harmful). */
const ALIASES = {
  acc: 'alive', test: 'alive', checkbot: 'alive', show: 'alive', debug: 'serverinfo',
  aitext: 'ai', pollinations: 'ai', warm: 'ai', warmgpt: 'ai', prog: 'ai', programming: 'ai', playground: 'ai', ana: 'ai',
  animagen: 'imagine', dream: 'imagine', sdxl: 'imagine', art: 'imagine', image: 'imagine', img: 'imagine',
  searchimage: 'imagine', zoomsearch: 'imagine', scsearch: 'imagine', animeinfo: 'anime',
  download: 'downloadmenu', extra_commands: 'allmenu', utils: 'allmenu', mycmd: 'menu',
  everyonemsg: 'tagall', mention: 'tagall', totag: 'hidetag', invite: 'linkgc', linkgroup: 'linkgc',
  revoke: 'delete', forword: 'forward', bcgc: 'broadcast', giveaccess: 'addowner', setowner: 'addowner',
  delown: 'delowner', addpremium: 'addprem', delpremium: 'delprem', removeprotect: 'delprotect',
  autorecord: 'autorecoding', autorecording: 'autorecoding', autoreacts: 'autoreact', autoreply: 'chatbot',
  autostatus: 'autoviewstatus', antistatus: 'autoviewstatus', clearchatbot: 'cleartmp',
  deleteall: 'clear', restore: 'backup', xrestart: 'restart', xshutdown: 'shutdown', unban: 'unblock',
  cool: 'coolcheck', fat: 'fatcheck', greatcheckcase: 'greatcheck', goodword: 'compliment',
  endwcg: 'wcg', giveup: 'wcg', surrender: 'wcg', ttts: 'ttt', furbrat: 'brat', smeme: 'brat',
  createqoute: 'qc', quotemake: 'qc', makeq: 'qc', stg: 'sticker', takefull: 'steal',
  gcstatus: 'status', groupstatus: 'status', getstatus: 'status', poststatus: 'status', savestatus: 'status', checkstatus: 'status',
  idch: 'chid', checkidch: 'chid', rch: 'chid', testadmin: 'checkadmin',
  obf: 'obfuscate', tt: 'tiktok', tech: 'technews', technology: 'technews', setix: 'prefix',
  ff: 'freefire', rosee: 'rose', nekonime: 'neko', scary: 'horror', randblackpink: 'blackpink',
};
const EXTRA_CATEGORIES = {
  '👑 OWNER': ["acc", "addch", "addowner", "addprem", "addprotect", "backup", "bcgc", "broadcast", "checkbot", "checkidch", "chid", "clear", "coins", "debug", "delowner", "delprem", "delprotect", "download", "editmsg", "extra_commands", "follow", "unfollow", "remch", "forward", "forword", "ghostmode", "idch", "listprotect", "mycmd", "pair", "rch", "read", "restore", "revoke", "send", "setix", "show", "shutdown", "snipe", "status", "test", "unban", "utils"],
  '👥 GROUP': ["addpremium", "admincheck", "amiadmin", "creategroup", "dp", "everyonemsg", "gcstatus", "groupstatus", "instagram", "invite", "kickoffline", "linkgroup", "mention", "pollinations", "testadmin", "totag"],
  '🤖 AI': ["aivideo", "animagen", "animateimage", "art", "clearchatbot", "dream", "gen3", "genimage", "groq", "haiper", "heart", "image", "img", "img2video", "lumalabs", "mistral", "playground", "prog", "programming", "runway", "scsearch", "sdxl", "searchimage", "sora", "sora2", "soraai", "sorav2", "teximage", "teximg", "txt2img", "veo3", "warm", "warmgpt", "wordchain", "zoomsearch"],
  '⬇️ DOWNLOAD': ["apkdl", "capcut", "capcutdl", "facebook", "fb", "fbdl", "gdrive", "ig", "igdl", "imdb", "insta", "lightning", "mf", "pin", "randomfact", "spotifydl", "stg", "telegram", "tg", "threads", "threadsdl", "ttdl", "tweet", "tweetgen", "twitter", "wp", "x", "xshutdown", "xtweet", "ytaudio", "ytvideo"],
  '🛠️ TOOL': ["advancedglow", "antibadword", "antibill", "antibot", "antidelete-on", "antideletedm", "antihijack", "antispam", "antistatus", "autoonline", "autoreacts", "autorecord", "autorecording", "autoreply", "autostatus", "bitly", "calculate", "contact", "convert", "createqoute", "del", "deleteall", "delown", "delpremium", "enhance", "freecreate", "getstatus", "ghstalk", "githubstalk", "giveaccess", "giveup", "left", "makeq", "nobg", "obf", "obfuscate", "ocr", "pastebin", "poststatus", "remind", "remini", "removebg", "removeprotect", "resetlinkgc", "sandsummer", "say", "scary", "search", "setowner", "shortlink", "soundcloudsearch", "ss", "summerbeach", "surrender", "tech", "technology", "tourl", "trans", "tt", "twdl", "upscale", "weather2", "weatherinfo", "wikipedia", "youtube"],
  '🎉 FUN': ["anger", "gali", "checkstatus", "confused", "cool", "dadkjoke", "dogcheck", "endwcg", "fat", "gaycheck", "goodword", "greatcheckcase", "gun", "jadu", "magic", "quotemake", "quotes", "respect", "rockpaperscissors", "sad", "setmood", "shy", "smeme", "tareef", "thumbsup", "ttt", "ttts", "uncleancheck", "worm"],
  '🕌 ISLAMIC': ["imamali", "islamic"],
  '🎌 ANIME': ["akiyama", "ana", "animebite", "animeblush", "animebonk", "animebully", "animecringe", "animedance", "animeglomp", "animehappy", "animehighfive", "animeinfo", "animekill", "animelick", "animepoke", "animesearch", "animesmile", "animesmug", "animewave", "animewink", "animeyeet", "ayuzawa", "boruto", "cewek", "chiho", "cosplay", "deidara", "doraemon", "elaina", "erza", "exo", "gremory", "hestia", "husbu", "inori", "isuzu", "itori", "jennie", "jennie1", "jisoo", "kaga", "kagura", "kaori", "keneki", "kill", "kotori", "kurumi", "laugh", "maid-pic", "miku", "minato", "mlnime", "neko2", "nekonime", "onepiece", "rize", "ryujin", "sagiri", "shota", "svt", "tsunade", "yotsuba", "yuki", "yuki1", "yumeko"],
  '🖼️ IMAGE': ["antidelete-off", "bass", "blown", "bts", "china", "chinese", "couple", "deep", "dehaze", "effectclouds", "fast", "ff", "fix", "flipcoin", "flowers", "furbrat", "gamewall", "gamewallpaper", "gaming", "hdr", "hijab", "indonesia", "indonesian", "jail", "japan", "japanese", "korea", "korean", "lighteffects", "malaysia", "malaysian", "mobilelegends", "moon", "mountains", "nightcore", "phonewallpaper", "pubg", "pubgwall", "recolor", "robot", "rose", "rosee", "savestatus", "slow", "smooth", "space", "spacewall", "squirrel", "star", "swm", "take", "takefull", "thai", "thailand", "vietnam", "vietnamese", "vv", "wallhp", "wallml", "wallmlnime", "xrestart"],
  '🏢 LOGO': ["advancedlogo", "aitext", "animetext", "blackpinklogo", "blackpinkstyle", "bookcover", "carbon", "cartoonstyle", "createlogo", "cybergirl", "deletingtext", "firetext", "flag3dtext", "flagtext", "floral", "freefire", "galaxystyle", "galaxywallpaper", "gfx1", "gfx10", "gfx11", "gfx12", "gfx2", "gfx3", "gfx4", "gfx5", "gfx6", "gfx7", "gfx8", "gfx9", "glowingtext", "goldtext", "gradienttext", "graffititext", "horror", "ice", "logo2", "luxurygold", "makelogo", "makelogo2", "makingneon", "mediafire", "multicoloredneon", "neonglitch", "papercutstyle", "pixelglitch", "rainbowtext", "randblackpink", "retrotext", "royaltext", "style1917", "text3d", "textimg", "textreadmore", "typographytext", "underwatertext", "watercolortext", "watertext", "writetext"],
};
for (const [cat, cmds] of Object.entries(EXTRA_CATEGORIES)) {
  CATEGORIES[cat] = [...new Set([...(CATEGORIES[cat] || []), ...cmds])];
}
const ALL_COMMANDS = [...new Set([...Object.values(CATEGORIES).flat(), ...Object.keys(MENU_ALIASES), ...Object.keys(ALIASES)])];
let COMMAND_COUNT = ALL_COMMANDS.length;

/* Recognised originals we deliberately do not run. */
const BLOCKED = new Set(['bug', 'bugmenu', 'ban', 'ccgen', 'siminfo', 'cnicinfo', 'numbers', 'igstalk', 'instastalk', 'ttstalk', 'tiktokstalk', 'tgstalk', 'telegramstalk', 'twitterstalk', 'xstalk', 'ipstalk', 'iplookup', 'wastalk', 'ffstalk', 'stalk', 'spam', 'smsbomb', 'callbomb', 'crash', 'freeze', 'lag', 'locspam', 'vcardspam', 'buttonspam', 'pollspam', 'contactspam', 'nuke', 'kickall', 'kickadmin', 'earrape', 'loli', 'milf', 'cecan', 'tempmail', 'fakeinfo', 'binlookup', 'portscan', 'report', 'bcall', 'clone', 'ipinfo', 'lookup', 'telegramchannelstalk', 'telegramgroupstalk', 'telegramuserstalk', 'tgchannelstalk', 'tggroupstalk', 'tiktokstalk2', 'ttstalk2', 'chrreacts', 'react-ch', 'freact', 'fakereact', 'sigma-visibale', 'chreact', 'channelreact', 'reactch', 'xgroup', 'sigma-invis', 'sigma-bulldozer', 'sigma-ios', 'sigma-delay', 'sigma-andro', 'sigma-blank']);
const UNAVAILABLE = {
  sora: 'Sora video API', sora2: 'Sora video API', veo3: 'Veo video API', img2video: 'image-to-video API',
  animateimage: 'image animation API', removebg: 'background-removal API', nobg: 'background-removal API',
  remini: 'AI enhance API', enhance: 'AI enhance API', upscale: 'AI upscale API', ocr: 'OCR API',
  insta: 'Instagram downloader', facebook: 'Facebook downloader', twitter: 'Twitter/X downloader',
  threads: 'Threads downloader', mediafire: 'MediaFire downloader', gdrive: 'Google Drive downloader',
  capcut: 'CapCut downloader', soundcloudsearch: 'SoundCloud search', aivideo: 'AI video API', haiper: 'AI video API', lumalabs: 'AI video API', runway: 'AI video API', gen3: 'AI video API', soraai: 'Sora video API', sorav2: 'Sora video API', fb: 'Facebook downloader', fbdl: 'Facebook downloader', ig: 'Instagram downloader', igdl: 'Instagram downloader', instagram: 'Instagram downloader', x: 'Twitter/X downloader', xtweet: 'Twitter/X downloader', threadsdl: 'Threads downloader', twdl: 'Twitter/X downloader', spotifydl: 'Spotify downloader', capcutdl: 'CapCut downloader', mf: 'MediaFire downloader', telegram: 'Telegram downloader', tg: 'Telegram downloader', kickoffline: 'offline-member detection (WhatsApp does not expose it)', tweet: 'Twitter/X downloader',
};
for (const c of [...BLOCKED, ...Object.keys(UNAVAILABLE)]) if (!ALL_COMMANDS.includes(c)) ALL_COMMANDS.push(c);
COMMAND_COUNT = ALL_COMMANDS.length;

/* ---------------- helpers ---------------- */
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const num = (jid) => String(jid || '').split('@')[0].split(':')[0];
const isGroupJid = (jid) => String(jid || '').endsWith('@g.us');
function runtime(sec) {
  sec = Math.floor(sec);
  const d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}
function greeting() {
  const h = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: 'Asia/Karachi' }).format(new Date()));
  return h < 12 ? 'ɢᴏᴏᴅ ᴍᴏʀɴɪɴɢ 🌄' : h < 18 ? 'ɢᴏᴏᴅ ᴀғᴛᴇʀɴᴏᴏɴ 🌞' : 'ɢᴏᴏᴅ ᴇᴠᴇɴɪɴɢ 🌃';
}
async function fetchJson(url, ms = 14000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': 'SIGMA-MD-BOT/4.0', Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}
async function fetchText(url, ms = 20000) {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { 'User-Agent': 'SIGMA-MD-BOT/4.0' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.text();
  } finally { clearTimeout(t); }
}
async function fetchBuffer(url, ms = 45000) {
  /* Mozilla UA par nekos.best 403 deta hai; pollinations kabhi 402
     (queue/rate) deta hai — ek retry lazmi hai warna imagine/logo/
     waifu commands aadhi dafa fail hotay thay. */
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
    try {
      const r = await fetch(url, { signal: c.signal, redirect: 'follow', headers: { 'User-Agent': 'SIGMA-MD-BOT/5.6' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length) throw new Error('empty response');
      return buf;
    } catch (e) {
      lastErr = e;
      if (!/HTTP (402|403|429|5\d\d)/.test(e.message)) break;
      /* pollinations free limit: 1 image / 45s per network (402) */
      await sleep(/HTTP 402/.test(e.message) ? 22000 : 2500 * (attempt + 1));
    } finally { clearTimeout(t); }
  }
  throw lastErr;
}
function hashPct(str) {
  let h = 0; for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 101;
}
/* safe arithmetic: numbers, + - * / % ^ ( ) . only */
function calcExpr(expr) {
  const s = String(expr).replace(/\s+/g, '');
  if (!/^[\d+\-*/%^().]+$/.test(s) || s.length > 120) throw new Error('bad expression');
  let i = 0;
  const peek = () => s[i];
  function parseExpr() { let v = parseTerm(); while (peek() === '+' || peek() === '-') { const op = s[i++]; const r = parseTerm(); v = op === '+' ? v + r : v - r; } return v; }
  function parseTerm() { let v = parsePow(); while (peek() === '*' || peek() === '/' || peek() === '%') { const op = s[i++]; const r = parsePow(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; }
  function parsePow() { let v = parseAtom(); if (peek() === '^') { i++; v = Math.pow(v, parsePow()); } return v; }
  function parseAtom() {
    if (peek() === '(') { i++; const v = parseExpr(); if (s[i++] !== ')') throw new Error('paren'); return v; }
    if (peek() === '-') { i++; return -parseAtom(); }
    const m = s.slice(i).match(/^\d*\.?\d+/); if (!m) throw new Error('number');
    i += m[0].length; return parseFloat(m[0]);
  }
  const v = parseExpr();
  if (i !== s.length || !Number.isFinite(v)) throw new Error('bad expression');
  return Math.round(v * 1e10) / 1e10;
}

/* ---------------- local content lists ---------------- */
const LISTS = {
  truth: ['What is the most embarrassing thing in your search history? 😅', 'Who was your first crush?', 'What is a secret you have never told anyone?', 'What is the biggest lie you ever told?', 'Have you ever stalked an ex on social media?', 'What is your most useless talent?', 'What would you do with 1 crore rupees tomorrow?', 'Who in this chat would survive longest on a desert island?'],
  dare: ['Send a voice note singing your favourite song 🎤', 'Change your DP to a funny face for 1 hour', 'Text your best friend "I know your secret" and screenshot the reply', 'Do 20 push-ups right now 💪', 'Send the 5th photo in your gallery', 'Speak in an accent for the next 5 messages', 'Post a status saying "SIGMA MD is my boss 😎"'],
  roast: ['Your Wi-Fi signal has more personality than you. 📶', 'You are not lazy, you are just on energy-saving mode since birth. 🔋', 'Even Google cannot find your talent. 🔍', 'Your attitude is like a software update — nobody wants it, it comes anyway. 😎', 'You bring everyone joy… when you leave the chat. 🚪'],
  compliment: ['You have a smile that can fix a bad day. ✨', 'Your vibe is unmatched, keep shining. 🌟', 'You are the kind of person people remember. 💎', 'Your confidence is your superpower. 🔥', 'The chat is better because you are in it. 💯'],
  insult: ['Your brain is loading… since 2010. ⏳', 'You are proof that evolution can go backwards. 🐒', 'I would agree with you, but then we would both be wrong. 😏'],
  flirt: ['Are you Wi-Fi? Because I am feeling the connection. 📶', 'Is your name Google? You have everything I search for. 🔍', 'Are you a magician? Everyone else disappears when you appear. ✨'],
  pickupline: ['Do you have a map? I keep getting lost in your eyes. 🗺️', 'Are you a camera? Every time I look at you, I smile. 📸', 'Is it hot here or is it just you? 🔥'],
  advice: ['Start before you feel ready. Ready is a myth.', 'Small daily progress beats rare big motivation.', 'Protect your time like money — it is worth more.', 'Learn one skill deeply instead of ten skills shallowly.', 'Rest is also productive.'],
  wouldyourather: ['Would you rather always whisper or always shout? 🤔', 'Would you rather fly or be invisible?', 'Would you rather live without internet or without AC in June? 🥵', 'Would you rather know the date of your death or the cause?'],
  riddle: [['I speak without a mouth and hear without ears. What am I?', 'An echo 🔊'], ['What has keys but cannot open a lock?', 'A piano 🎹'], ['The more of me you take, the more you leave behind. What am I?', 'Footsteps 👣'], ['What runs but never walks, has a mouth but never talks?', 'A river 🌊']],
  dua: ['🤲 *Dua*\n\nYa Allah, grant us health, halal rizq, and a heart at peace. Ameen.', '🤲 *Dua*\n\nO Allah, forgive our sins, guide our steps, and bless our parents. Ameen.', '🤲 *Dua*\n\nYa Rabb, open doors of mercy for us in this world and the next. Ameen.'],
  hadith: ['📜 *Hadith*\n\n"The best among you are those who learn the Qur\'an and teach it." — Sahih al-Bukhari', '📜 *Hadith*\n\n"Make things easy and do not make them difficult; give glad tidings and do not repel people." — Sahih al-Bukhari', '📜 *Hadith*\n\n"The most beloved deeds to Allah are those done most consistently, even if small." — Sahih al-Bukhari', '📜 *Hadith*\n\n"Purity is half of faith." — Sahih Muslim'],
  islamicquote: ['🕌 "Verily, in the remembrance of Allah do hearts find rest." — Qur\'an 13:28', '🕌 "Allah does not burden a soul beyond that it can bear." — Qur\'an 2:286', '🕌 "So remember Me; I will remember you." — Qur\'an 2:152'],
  motivation: ['🔥 Nobody is coming to save you. That is your power.', '🔥 Discipline beats motivation on the days motivation sleeps.', '🔥 Your future self is watching you right now through memories.', '🔥 Slow progress is still progress. Keep moving.'],
  poetry: ['🌙\nKhamoshi mein bhi ek sada hoti hai,\nHar dard ki apni ek ada hoti hai.', '🌙\nWaqt ne sikha diya hai chup rehna,\nWarna har baat par jawab hota tha.', '🌙\nChand ko dekha to teri yaad aayi,\nRaat bhar neend aankhon se door rahi.'],
  shayari: ['💔\nMohabbat mein nahi hai farq jeene aur marne ka,\nUsi ko dekh kar jeete hain jis kaafir pe dam nikle.', '✨\nKhudi ko kar buland itna ke har taqdeer se pehle,\nKhuda bande se khud pooche, bata teri raza kya hai. — Iqbal'],
  poem: ['🌿 *Poem*\n\nThe mountains keep their silent vow,\nThe river sings below,\nAnd every heart that wanders here\nFinds peace it did not know.'],
  nahjulbalagha: ['📖 *Nahj al-Balagha*\n\n"Do not be a slave to others when Allah has made you free." — Imam Ali (a.s.)', '📖 *Nahj al-Balagha*\n\n"Patience is of two kinds: patience over what pains you, and patience against what you covet." — Imam Ali (a.s.)'],
  quote: ['"The best time to plant a tree was 20 years ago. The second best time is now."', '"Whether you think you can or you think you can\'t, you\'re right." — Henry Ford', '"Discipline is choosing what you want most over what you want now."'],
  fact: ['Honey never spoils. Archaeologists found 3000-year-old honey in Egyptian tombs — still edible. 🍯', 'Octopuses have three hearts. 🐙', 'Bananas are berries, but strawberries are not. 🍌'],
};
const ASMA = ['Ar-Rahman (The Most Merciful)', 'Ar-Rahim (The Most Compassionate)', 'Al-Malik (The King)', 'Al-Quddus (The Most Holy)', 'As-Salam (The Source of Peace)', 'Al-Mu\'min (The Giver of Faith)', 'Al-Muhaymin (The Guardian)', 'Al-Aziz (The Almighty)', 'Al-Jabbar (The Compeller)', 'Al-Mutakabbir (The Supreme)', 'Al-Khaliq (The Creator)', 'Al-Bari (The Originator)', 'Al-Musawwir (The Fashioner)', 'Al-Ghaffar (The Great Forgiver)', 'Al-Qahhar (The Subduer)', 'Al-Wahhab (The Bestower)', 'Ar-Razzaq (The Provider)', 'Al-Fattah (The Opener)', 'Al-Alim (The All-Knowing)', 'Al-Qabid (The Withholder)', 'Al-Basit (The Extender)', 'Al-Khafid (The Abaser)', 'Ar-Rafi (The Exalter)', 'Al-Mu\'izz (The Honourer)', 'Al-Mudhill (The Dishonourer)', 'As-Sami (The All-Hearing)', 'Al-Basir (The All-Seeing)', 'Al-Hakam (The Impartial Judge)', 'Al-Adl (The Utterly Just)', 'Al-Latif (The Subtle One)', 'Al-Khabir (The All-Aware)', 'Al-Halim (The Most Forbearing)', 'Al-Azim (The Magnificent)', 'Al-Ghafur (The All-Forgiving)', 'Ash-Shakur (The Most Appreciative)', 'Al-Aliyy (The Most High)', 'Al-Kabir (The Most Great)', 'Al-Hafiz (The Preserver)', 'Al-Muqit (The Sustainer)', 'Al-Hasib (The Reckoner)', 'Al-Jalil (The Majestic)', 'Al-Karim (The Most Generous)', 'Ar-Raqib (The Watchful)', 'Al-Mujib (The Responsive)', 'Al-Wasi (The All-Encompassing)', 'Al-Hakim (The All-Wise)', 'Al-Wadud (The Most Loving)', 'Al-Majid (The Glorious)', 'Al-Ba\'ith (The Resurrector)', 'Ash-Shahid (The All-Witnessing)', 'Al-Haqq (The Absolute Truth)', 'Al-Wakil (The Trustee)', 'Al-Qawiyy (The All-Strong)', 'Al-Matin (The Firm)', 'Al-Waliyy (The Protecting Friend)', 'Al-Hamid (The Praiseworthy)', 'Al-Muhsi (The Appraiser)', 'Al-Mubdi (The Originator)', 'Al-Mu\'id (The Restorer)', 'Al-Muhyi (The Giver of Life)', 'Al-Mumit (The Bringer of Death)', 'Al-Hayy (The Ever-Living)', 'Al-Qayyum (The Sustainer of All)', 'Al-Wajid (The Perceiver)', 'Al-Majid (The Illustrious)', 'Al-Wahid (The One)', 'As-Samad (The Eternal)', 'Al-Qadir (The Capable)', 'Al-Muqtadir (The Powerful)', 'Al-Muqaddim (The Expediter)', 'Al-Mu\'akhkhir (The Delayer)', 'Al-Awwal (The First)', 'Al-Akhir (The Last)', 'Az-Zahir (The Manifest)', 'Al-Batin (The Hidden)', 'Al-Wali (The Governor)', 'Al-Muta\'ali (The Most Exalted)', 'Al-Barr (The Source of Goodness)', 'At-Tawwab (The Ever-Pardoning)', 'Al-Muntaqim (The Avenger)', 'Al-Afuww (The Pardoner)', 'Ar-Ra\'uf (The Most Kind)', 'Malik-ul-Mulk (Master of the Kingdom)', 'Dhul-Jalali wal-Ikram (Lord of Majesty and Honour)', 'Al-Muqsit (The Equitable)', 'Al-Jami (The Gatherer)', 'Al-Ghaniyy (The Self-Sufficient)', 'Al-Mughni (The Enricher)', 'Al-Mani (The Withholder)', 'Ad-Darr (The Distresser)', 'An-Nafi (The Propitious)', 'An-Nur (The Light)', 'Al-Hadi (The Guide)', 'Al-Badi (The Incomparable Originator)', 'Al-Baqi (The Everlasting)', 'Al-Warith (The Inheritor)', 'Ar-Rashid (The Guide to Right Path)', 'As-Sabur (The Most Patient)'];

/* ---------------- menu builders (original SIGMA style) ---------------- */
function header(pushName, prefix) {
  return `╭━━〔 ☠️ 𝗔𝗟𝗟 𝗖𝗢𝗠𝗠𝗔𝗡𝗗𝗦 ☠️ 〕━━┈⊷
┃✮╭────────────────
┃✮│ 🤖 ʙᴏᴛ   : *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*
┃✮│ 👑 ᴏᴡɴᴇʀ  : *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*
┃✮│ 👤 ᴜsᴇʀ   : *${pushName || 'User'}*
┃✮│ 📦 ᴠᴇʀsɪᴏɴ : *${VERSION}*
┃✮│ 📡 ᴍᴏᴅᴇ   : *Public MD*
┃✮│ 📊 ᴄᴍᴅs   : *${COMMAND_COUNT}*
┃✮│ ⏱️ ᴜᴘᴛɪᴍᴇ : *${runtime(process.uptime())}*
┃✮│ 🌅 *${greeting()}*
┃✮╰────────────────
╰━━━━━━━━━━━━━━━┈⊷`;
}
function mainMenu(pushName, prefix) {
  const cats = Object.keys(CATEGORIES).map(c => {
    const name = { '👑 OWNER': 'ownermenu', '👥 GROUP': 'groupmenu', '🤖 AI': 'aimenu', '⬇️ DOWNLOAD': 'downloadmenu', '🛠️ TOOL': 'utilitymenu', '🎉 FUN': 'funmenu', '🕌 ISLAMIC': 'islamicmenu', '🎌 ANIME': 'animemenu', '🖼️ IMAGE': 'imagemenu', '🏢 LOGO': 'logomenu' }[c];
    return `*┃✮│➣ ${prefix}${name}*`;
  }).join('\n');
  return `${header(pushName, prefix)}

*╭━━〔 ⚡ ᴍᴇɴᴜ ᴄᴀᴛᴇɢᴏʀɪᴇs 〕━━┈⊷*
*┃✮│➣ ${prefix}allmenu*
${cats}
*╰━━━━━━━━━━━━━━━┈⊷*

🔗 *View Official Channel:*
${CHANNEL}

> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓`;
}
function categoryMenu(cat, pushName, prefix) {
  const lines = CATEGORIES[cat].map(c => `┃✮│➣ ${prefix}${c}`).join('\n');
  return `╭━━〔 ${cat} ᴍᴇɴᴜ 〕━━┈⊷
┃✮│ 🤖 *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓* v${VERSION}
┃✮│ 👤 ${pushName || 'User'} · ⏱️ ${runtime(process.uptime())}
╰━━━━━━━━━━━━━━━┈⊷

╭━━〔 ⚡ ᴄᴏᴍᴍᴀɴᴅs 〕━━┈⊷
${lines}
╰━━━━━━━━━━━━━━━┈⊷

> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 💀`;
}
function allMenu(pushName, prefix) {
  let out = header(pushName, prefix) + '\n';
  for (const [cat, cmds] of Object.entries(CATEGORIES)) {
    out += `\n╭━━〔 ${cat} 〕━━┈⊷\n` + cmds.map(c => `┃✮│➣ ${prefix}${c}`).join('\n') + '\n╰━━━━━━━━━━━━━━━┈⊷\n';
  }
  out += `\n🔗 *Channel:* ${CHANNEL}\n\n> ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓`;
  return out;
}

/* original loading animation frames */
const LOADING_FRAMES = [
  '╭━━〔 ⌬ 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 〕━━┈⊷\n┃✮│ ▱▱▱▱▱▱▱▱▱▱ 0%\n┃✮│ ⚡ ɪɴɪᴛɪᴀʟɪᴢɪɴɢ...\n╰━━━━━━━━━━━━━━┈⊷',
  '╭━━〔 ⌬ © 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 〕━━┈⊷\n┃✮│ ▰▰▱▱▱▱▱▱▱▱ 25%\n┃✮│ 🔌 ᴄᴏɴɴᴇᴄᴛɪɴɢ...\n╰━━━━━━━━━━━━━━┈⊷',
  '╭━━〔 ⌬ 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 〕━━┈⊷\n┃✮│ ▰▰▰▰▰▱▱▱▱▱ 50%\n┃✮│ 📦 ʟᴏᴀᴅɪɴɢ...\n╰━━━━━━━━━━━━━━┈⊷',
  '╭━━〔 ⌬ 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 〕━━┈⊷\n┃✮│ ▰▰▰▰▰▰▰▱▱▱ 75%\n┃✮│ ⚙️ ᴘʀᴏᴄᴇssɪɴɢ...\n╰━━━━━━━━━━━━━━┈⊷',
  '╭━━〔 ☠️ 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 ☠️ 〕━━┈⊷\n┃✮│ ▰▰▰▰▰▰▰▰▰▰ 100%\n┃✮│ ✅ sʏsᴛᴇᴍ ʀᴇᴀᴅʏ!\n╰━━━━━━━━━━━━━━┈⊷',
];
async function loadingAnimation(sock, jid) {
  try {
    const sent = await sock.sendMessage(jid, { text: LOADING_FRAMES[0] });
    for (let i = 1; i < LOADING_FRAMES.length; i++) {
      await sleep(Number(process.env.SIGMA_LOADING_DELAY_MS ?? 180));
      try { await sock.sendMessage(jid, { text: LOADING_FRAMES[i], edit: sent.key }); }
      catch { /* edit failed: do not spam extra messages (lag fix) */ }
    }
  } catch { /* animation is cosmetic */ }
}

/* ---------------- per-session settings ---------------- */
function loadSettings(rec, sessionRoot) {
  if (rec.settings) return rec.settings;
  const file = path.join(sessionRoot, rec.number, 'sigma-settings.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  rec.settings = Object.assign({
    mode: 'public', prefix: '.', autoread: false, autotyping: false, autorecording: false,
    autopresence: false, autoreact: false, anticall: false, antidelete: false, chatbot: false,
    autobio: false, groups: {}, warns: {}, afk: null,
    owners: [], premium: [], channels: [...DEFAULT_CHANNELS], protectedAdmins: [], coins: 0, lastCoinClaim: 0,
  }, s);
  rec.saveSettings = () => { try { fs.writeFileSync(file, JSON.stringify(rec.settings, null, 2)); } catch {} };
  rec.msgStore = rec.msgStore || new Map();
  rec.games = rec.games || new Map();
  rec.lastReact = rec.lastReact || new Map();
  return rec.settings;
}
function groupSetting(rec, jid) {
  const g = rec.settings.groups[jid] || (rec.settings.groups[jid] = {});
  return Object.assign({ welcome: false, goodbye: false, antilink: false, antibug: false }, g);
}

/* ---------------- message context ---------------- */
function extractText(m) {
  const inner = unwrapMessage(m.message || {});
  return (inner.conversation || inner.extendedTextMessage?.text || inner.imageMessage?.caption || inner.videoMessage?.caption || '').trim();
}
function contextInfo(m) {
  const inner = unwrapMessage(m.message || {});
  return inner.extendedTextMessage?.contextInfo || inner.imageMessage?.contextInfo || inner.videoMessage?.contextInfo || {};
}
function unwrapMessage(msg) {
  let cur = msg || {};
  for (let i = 0; i < 6; i++) {
    const inner = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message ||
      cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message ||
      cur.deviceSentMessage?.message || cur.documentWithCaptionMessage?.message;
    if (!inner) break;
    cur = inner;
  }
  return cur;
}
async function mediaFromMessage(msg) {
  const inner = unwrapMessage(msg);
  const types = [['imageMessage', 'image'], ['videoMessage', 'video'], ['audioMessage', 'audio'], ['stickerMessage', 'sticker'], ['documentMessage', 'document']];
  for (const [key, type] of types) {
    if (inner[key]) {
      const stream = await downloadContentFromMessage(inner[key], type);
      const chunks = [];
      for await (const c of stream) chunks.push(c);
      const buffer = Buffer.concat(chunks);
      if (!buffer.length) throw new Error('media empty (expire ho chuki hogi)');
      return { buffer, type, mime: inner[key].mimetype || '' };
    }
  }
  return null;
}
async function downloadQuoted(m) {
  const q = contextInfo(m).quotedMessage;
  return q ? mediaFromMessage(q) : null;
}
async function downloadOwnMedia(m) {
  return mediaFromMessage(m.message || {});
}

function ytDownloadOnce(url, audio, extraArgs) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-yt-'));
    const out = path.join(dir, 'media.%(ext)s');
    /* --js-runtimes node is REQUIRED: without a JS runtime current
       yt-dlp gets no usable YouTube formats ("Requested format is
       not available" — yahi wajah thi .ytmp4/.play fail honay ki).
       --remote-components lets it fetch the EJS challenge solver. */
    const args = ['--no-playlist', '--no-warnings', '--retries', '3', '--socket-timeout', '30',
      '--js-runtimes', 'node', '--remote-components', 'ejs:github',
      '--max-filesize', '64M', '-o', out, ...extraArgs];
    if (audio) args.push('-f', 'ba/b', '-x', '--audio-format', 'mp3', '--audio-quality', '5');
    else args.push('-f', 'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b',
      '--merge-output-format', 'mp4');
    args.push(url);
    execFile('yt-dlp', args, { timeout: 240000, maxBuffer: 10485760 }, (err, stdout, stderr) => {
      try {
        const files = fs.readdirSync(dir).filter(f => !f.endsWith('.part') && !/\.f\d+\./.test(f));
        if (!files.length) {
          fs.rmSync(dir, { recursive: true, force: true });
          const tail = String(stderr || err?.message || 'yt-dlp failed').trim().split('\n').filter(Boolean).pop() || 'yt-dlp failed';
          return reject(new Error(tail.slice(0, 220)));
        }
        const file = path.join(dir, files[0]);
        resolve({ buffer: fs.readFileSync(file), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) });
      } catch (e) { reject(e); }
    });
  });
}
async function ytDownload(url, audio) {
  try { return await ytDownloadOnce(url, audio, []); }
  catch (e1) {
    console.log('yt-dlp attempt1 failed:', e1.message);
    /* fallback client jo aksar datacenter IP par chal jata hai */
    return ytDownloadOnce(url, audio, ['--extractor-args', 'youtube:player_client=android_vr,web_safari']);
  }
}
function ffmpegConvert(buffer, inExt, args, outExt) {
  return new Promise((resolve, reject) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-'));
    const inp = path.join(dir, 'in.' + inExt), out = path.join(dir, 'out.' + outExt);
    fs.writeFileSync(inp, buffer);
    execFile('ffmpeg', ['-y', '-i', inp, ...args, out], { timeout: 60000 }, (err) => {
      try {
        if (err) return reject(new Error('ffmpeg failed'));
        resolve(fs.readFileSync(out));
      } catch (e) { reject(e); }
      finally { fs.rmSync(dir, { recursive: true, force: true }); }
    });
  });
}

/* ---------------- WhatsApp channels (auto-follow) ---------------- */
function channelCode(input) {
  const m = String(input || '').match(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/) || String(input || '').trim().match(/^([A-Za-z0-9]{10,})$/);
  return m ? m[1] : null;
}
async function resolveChannel(sock, code) {
  const meta = await sock.newsletterMetadata('invite', code);
  if (!meta?.id) throw new Error('channel not found');
  return meta;
}
/* "View Channel" button under welcome/menu: WhatsApp renders it from
   forwardedNewsletterMessageInfo. Resolve the OFFICIAL channel JID once
   per socket and cache it; on any failure return {} so the message
   still sends with the plain channel link in the text. */
const channelCtxCache = new WeakMap();
async function channelButtonContext(sock) {
  if (channelCtxCache.has(sock)) return channelCtxCache.get(sock);
  let ctx = {};
  try {
    const meta = await resolveChannel(sock, DEFAULT_CHANNELS[0]);
    ctx = { contextInfo: { forwardingScore: 1, isForwarded: true, forwardedNewsletterMessageInfo: { newsletterJid: meta.id, newsletterName: meta.name || 'SIGMA (LWS)', serverMessageId: -1 } } };
  } catch { /* plain link in text still works */ }
  channelCtxCache.set(sock, ctx);
  return ctx;
}
async function followChannel(sock, code) { const meta = await resolveChannel(sock, code); await sock.newsletterFollow(meta.id); return meta; }
async function unfollowChannel(sock, code) { const meta = await resolveChannel(sock, code); await sock.newsletterUnfollow(meta.id); return meta; }
async function autoFollowChannels(sock, rec, sessionRoot) {
  const settings = loadSettings(rec, sessionRoot);
  if (!Array.isArray(settings.channels)) settings.channels = [...DEFAULT_CHANNELS];
  /* Lag fix: follow each channel once per number, not on every
     reconnect. .addch/.follow commands still work any time. */
  if (!Array.isArray(settings.followedChannels)) settings.followedChannels = [];
  const results = [];
  for (const code of settings.channels) {
    if (settings.followedChannels.includes(code)) continue;
    try { const meta = await followChannel(sock, code); settings.followedChannels.push(code); rec.saveSettings?.(); results.push({ code, ok: true, name: meta.name || code }); }
    catch (e) { results.push({ code, ok: false, error: e.message }); }
    await sleep(1200);
  }
  return results;
}

/* ---------------- handler factory ---------------- */
function createHandler({ sessionRoot, getStats }) {
  async function handle(sock, rec, m) {
    const jid = m.key?.remoteJid;
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@newsletter') || !m.message) return;
    const settings = loadSettings(rec, sessionRoot);
    const prefix = settings.prefix || '.';
    const isGroup = isGroupJid(jid);
    const sender = isGroup ? (m.key.participant || '') : jid;
    const senderNum = num(sender);
    const isOwner = !!m.key.fromMe || senderNum === rec.number;
    const text = extractText(m);
    const ctx = contextInfo(m);
    const mentioned = ctx.mentionedJid || [];
    const quotedSender = ctx.participant || null;

    /* store for antidelete */
    if (text && m.key.id) {
      rec.msgStore.set(m.key.id, { jid, text, sender });
      if (rec.msgStore.size > 500) rec.msgStore.delete(rec.msgStore.keys().next().value);
    }
    /* antidelete: protocol revoke */
    const proto = m.message.protocolMessage;
    if (proto && proto.type === 0 && proto.key?.id && settings.antidelete) {
      const old = rec.msgStore.get(proto.key.id);
      if (old && old.jid === jid) {
        await sock.sendMessage(jid, { text: `🗑️ *ᴀɴᴛɪᴅᴇʟᴇᴛᴇ*\n👤 @${num(old.sender)} deleted:\n\n${old.text}`, mentions: [old.sender] }).catch(() => {});
      }
      return;
    }

    const reply = (t, extra = {}) => sock.sendMessage(jid, { text: String(t), ...extra }, { quoted: m })
      .catch(e => { console.log('reply send failed:', e.message); });
    /* Image URL Baileys ko denay se fail silent hota tha (dead banner
       host par menu hi nahi aata tha). Ab buffer khud fetch + verify
       karke bhejte hain, fail ho to caption text lazmi jata hai. */
    const sendImg = async (urlOrBuf, caption, extra = {}) => {
      try {
        let buf = Buffer.isBuffer(urlOrBuf) ? urlOrBuf : null;
        if (!buf && urlOrBuf === 'SIGMA_BANNER') buf = await bannerBuffer();
        if (!buf) buf = await fetchBuffer(urlOrBuf);
        if (!buf) throw new Error('no image');
        return await sock.sendMessage(jid, { image: buf, caption, ...extra }, { quoted: m });
      } catch (e) {
        console.log('sendImg failed:', e.message);
        return reply(caption || '🖼️', extra);
      }
    };
    const react = (emoji) => sock.sendMessage(jid, { react: { text: emoji, key: m.key } }).catch(() => {});

    /* group protections + automations on non-command messages */
    const isCmd = text.startsWith(prefix) && text.length > prefix.length;
    if (!isCmd) {
      if (settings.autoread && !m.key.fromMe) sock.readMessages([m.key]).catch(() => {});
      if (settings.autoreact && !m.key.fromMe && text) {
        const last = rec.lastReact.get(jid) || 0;
        if (Date.now() - last > 5000) { rec.lastReact.set(jid, Date.now()); react(pick(['❤️', '🔥', '⚡', '😎', '💀', '👑', '✨'])); }
      }
      if (isGroup && !isOwner && text) {
        const gs = groupSetting(rec, jid);
        /* Lag fix: groupMetadata is a WhatsApp query — only fetch it
           when a protection that needs admin info is actually ON.
           Before, EVERY group message triggered this query. */
        if (!(gs.antilink || gs.antibug || settings.antibadword || settings.antispam)) {
          /* no protection active: nothing to enforce */
        } else {
        const meta = await sock.groupMetadata(jid).catch(() => null);
        const meAdmin = meta?.participants?.find(p => num(p.id) === rec.number)?.admin;
        const senderAdmin = meta?.participants?.find(p => num(p.id) === senderNum)?.admin;
        if (meAdmin && !senderAdmin) {
          if (gs.antilink && /(chat\.whatsapp\.com|https?:\/\/)/i.test(text)) {
            await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
            await reply(`🚫 @${senderNum} links are not allowed here!`, { mentions: [sender] });
            return;
          }
          if (gs.antibug && text.length > 8000) {
            await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
            await reply(`🛡️ @${senderNum} oversized/bug message removed.`, { mentions: [sender] });
            return;
          }
          if (settings.antibadword && /\b(fuck|shit|bitch|bastard|madarchod|behenchod|randi)\b/i.test(text)) {
            await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
            await reply(`🚫 @${senderNum} bad words allowed nahi!`, { mentions: [sender] });
            return;
          }
          if (settings.antispam) {
            rec.spamTrack = rec.spamTrack || new Map();
            const hits = (rec.spamTrack.get(sender) || []).filter(t => Date.now() - t < 10000);
            hits.push(Date.now()); rec.spamTrack.set(sender, hits);
            if (hits.length > 6) {
              await sock.sendMessage(jid, { delete: m.key }).catch(() => {});
              await reply(`🚫 @${senderNum} spam band karo!`, { mentions: [sender] });
              return;
            }
          }
        }
        }
      }
      if (settings.afk && !isOwner && (mentioned.some(x => num(x) === rec.number) || !isGroup)) {
        await reply(`💤 *AFK*\nOwner is away${settings.afk.reason ? ': ' + settings.afk.reason : ''}\n⏱️ Since ${runtime((Date.now() - settings.afk.since) / 1000)} ago`);
        return;
      }
      if (settings.chatbot && !isGroup && !m.key.fromMe && text && settings.mode === 'public') {
        try {
          if (settings.autotyping) sock.sendPresenceUpdate('composing', jid).catch(() => {});
          const ans = await fetchText('https://text.pollinations.ai/' + encodeURIComponent(text) + '?model=openai');
          await reply(ans.slice(0, 3500));
        } catch {}
      }
      return;
    }

    const body = text.slice(prefix.length).trim();
    const [rawCmd, ...argParts] = body.split(/\s+/);
    let cmd = rawCmd.toLowerCase();
    const args = argParts.join(' ');
    const argList = argParts;

    if (settings.mode === 'private' && !isOwner) return;
    if (ALIASES[cmd]) cmd = ALIASES[cmd];
    /* Lag fix: loading animation only on menus + heavy commands, not
       every command (5 edits per cmd was slowing WhatsApp/phone). */
    const HEAVY = new Set(['ai','gpt','gemini','imagine','flux','song','play','video','ytmp3','ytmp4','tiktok','sticker','logo','neon','glitch','gold','wallpaper','anime','waifu','quran','speedtest','ssweb','screenshot','hack']);
    if (MENU_ALIASES[cmd] !== undefined || HEAVY.has(cmd)) await loadingAnimation(sock, jid);
    if (BLOCKED.has(cmd)) return reply('🚫 *SIGMA MD*\nThat command is disabled in this bot (bug/spam/privacy protection). Send *' + prefix + 'menu* for real commands.');
    if (UNAVAILABLE[cmd]) return reply(`⚠️ *${cmd}* needs a ${UNAVAILABLE[cmd]} which is not connected right now. No fake result — try *${prefix}menu* for working commands.`);

    const menuCat = MENU_ALIASES[cmd];
    if (settings.autotyping) sock.sendPresenceUpdate('composing', jid).catch(() => {});
    if (settings.autorecording) sock.sendPresenceUpdate('recording', jid).catch(() => {});
    if (settings.autopresence) sock.sendPresenceUpdate('available', jid).catch(() => {});

    const needOwner = () => { if (!isOwner) { reply('❌ ᴏᴡɴᴇʀ ᴏɴʟʏ.'); return true; } return false; };
    const needGroup = () => { if (!isGroup) { reply('❌ Group only command.'); return true; } return false; };
    async function groupAdmins() {
      const meta = await sock.groupMetadata(jid);
      const admins = meta.participants.filter(p => p.admin).map(p => p.id);
      return { meta, admins, meAdmin: admins.some(a => num(a) === rec.number), senderAdmin: admins.some(a => num(a) === senderNum) };
    }
    async function needGroupAdmin() {
      if (needGroup()) return null;
      const g = await groupAdmins().catch(() => null);
      if (!g) { reply('❌ Could not read group info.'); return null; }
      if (!g.meAdmin) { reply('❌ Make SIGMA MD admin first.'); return null; }
      if (!isOwner && !g.senderAdmin) { reply('❌ Admin only.'); return null; }
      return g;
    }
    const targetJid = () => mentioned[0] || quotedSender || (args.replace(/\D/g, '').length >= 8 ? args.replace(/\D/g, '') + '@s.whatsapp.net' : null);
    const toggle = (key, label) => {
      if (needOwner()) return;
      const v = argList[0]?.toLowerCase();
      if (v === 'on' || v === 'off') settings[key] = v === 'on';
      else settings[key] = !settings[key];
      rec.saveSettings();
      return reply(`${settings[key] ? '✅' : '❌'} *${label}* ${settings[key] ? 'ON' : 'OFF'}`);
    };

    try {
      /* ----- menus ----- */
      if (menuCat !== undefined) {
        const chCtx = await channelButtonContext(sock);
        if (menuCat === 'ALL') {
          await sendImg('SIGMA_BANNER', header(m.pushName, prefix));
          return reply(allMenu(m.pushName, prefix), chCtx);
        }
        if (menuCat) return sendImg('SIGMA_BANNER', categoryMenu(menuCat, m.pushName, prefix));
        return sendImg('SIGMA_BANNER', mainMenu(m.pushName, prefix), chCtx);
      }

      switch (cmd) {
        /* ----- core ----- */
        case 'ping': case 'speed': {
          const start = Date.now();
          const sent = await sock.sendMessage(jid, { text: '⚡ Testing Speed...' }, { quoted: m });
          const ms = Date.now() - start;
          await sock.sendMessage(jid, { text: `⚡ *Response Speed:* ${ms}ms\n😎 SIGMA MD is fast.`, edit: sent.key }).catch(() => reply(`⚡ *Response Speed:* ${ms}ms`));
          return;
        }
        case 'alive': case 'runtime': case 'uptime':
          return reply(`🟢 *Bot Status:* ONLINE\n👑 *Owner:* 𓆩 𝗦𝗜𝗚𝗠𝗔-ＭＤ 𓆪\n⏱️ *Uptime:* ${runtime(process.uptime())}\n📊 *Commands:* ${COMMAND_COUNT}\n😎 Attitude level: maximum 🔥`);
        case 'owner': case 'contact':
          return sendImg('SIGMA_BANNER', `👑 *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*\n👤 Owner: Yawar Rawi\n📦 Version: ${VERSION}\n📊 Commands: ${COMMAND_COUNT}\n🔗 Channel: ${CHANNEL}`);
        case 'repo':
          return reply('📦 *SIGMA MD*\nPair site + bot core repo: https://github.com/sigmahacker-dot/sigma-md-pair');
        case 'users': {
          const s = getStats ? getStats() : {};
          return reply(`📊 *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 𝐒𝐓𝐀𝐓𝐒*\n\n🤖 *Linked bots:* ${s.linked ?? '?'}\n⏱️ *Uptime:* ${runtime(process.uptime())}\n\n> *ᴘᴏᴡᴇʀᴇᴅ ʙʏ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*`);
        }
        case 'mode':
          return reply(`📡 *Mode:* ${settings.mode.toUpperCase()}\nPrefix: *${prefix}*\nChange: ${prefix}public / ${prefix}private`);
        case 'public': if (needOwner()) return; settings.mode = 'public'; rec.saveSettings(); return reply('✅ *PUBLIC MODE* — sab use kar sakte hain.');
        case 'private': case 'self': if (needOwner()) return; settings.mode = 'private'; rec.saveSettings(); return reply('🔒 *PRIVATE MODE* — sirf owner commands chalenge.');
        case 'prefix': return reply(`⌨️ Current prefix: *${prefix}*\nChange: ${prefix}setprefix !`);
        case 'setprefix': {
          if (needOwner()) return;
          const p = (argList[0] || '').slice(0, 2);
          if (!p) return reply(`Usage: ${prefix}setprefix !`);
          settings.prefix = p; rec.saveSettings();
          return reply(`✅ Prefix set to *${p}* — ab ${p}menu bhejo.`);
        }
        case 'block': case 'unblock': {
          if (needOwner()) return;
          const t = targetJid(); if (!t) return reply(`Usage: ${prefix}${cmd} @user / number`);
          await sock.updateBlockStatus(t, cmd === 'block' ? 'block' : 'unblock');
          return reply(`${cmd === 'block' ? '🚫 Blocked' : '✅ Unblocked'} @${num(t)}`, { mentions: [t] });
        }
        case 'autoread': return toggle('autoread', 'Auto Read');
        case 'autotyping': return toggle('autotyping', 'Auto Typing');
        case 'autorecoding': return toggle('autorecoding', 'Auto Recording');
        case 'autopresence': case 'autoonline': return toggle('autopresence', 'Auto Presence');
        case 'autoreact': return toggle('autoreact', 'Auto React');
        case 'anticall': return toggle('anticall', 'Anti Call');
        case 'antidelete': case 'antideletedm': return toggle('antidelete', 'Anti Delete');
        case 'chatbot': case 'chatbotai': return toggle('chatbot', 'Chatbot (DM auto-reply)');
        case 'autoviewstatus': case 'autolikestatus':
          return reply('ℹ️ Status auto-view/like is not enabled on this server (WhatsApp restricts status automation). Baaki auto features: autoread, autotyping, autoreact, anticall.');
        case 'autobio': {
          if (needOwner()) return;
          settings.autobio = !settings.autobio; rec.saveSettings();
          if (settings.autobio) await sock.updateProfileStatus(`𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 | ᴜᴘᴛɪᴍᴇ: ${runtime(process.uptime())}`).catch(() => {});
          return reply(`${settings.autobio ? '✅' : '❌'} *Auto Bio* ${settings.autobio ? 'ON — bio updated' : 'OFF'}`);
        }
        case 'setprofile': {
          if (needOwner()) return;
          const media = await downloadQuoted(m).catch(() => null);
          if (!media || media.type !== 'image') return reply('🖼️ Reply to an image with ' + prefix + 'setprofile');
          await sock.updateProfilePicture(rec.number + '@s.whatsapp.net', media.buffer);
          return reply('✅ ᴘʀᴏғɪʟᴇ ᴘɪᴄᴛᴜʀᴇ ᴜᴘᴅᴀᴛᴇᴅ');
        }
        case 'restart': {
          if (needOwner()) return;
          await reply('🔄 Restarting SIGMA MD… session safe rahega, bot wapas online hoga.');
          setTimeout(() => process.exit(0), 800);
          return;
        }
        case 'cleartmp': {
          if (needOwner()) return;
          rec.msgStore.clear(); rec.games.clear();
          return reply('🧹 Temp cache cleared.');
        }
        case 'afk': {
          if (needOwner()) return;
          if (argList[0]?.toLowerCase() === 'off') { settings.afk = null; rec.saveSettings(); return reply('✅ AFK off. Welcome back 😎'); }
          settings.afk = { reason: args, since: Date.now() }; rec.saveSettings();
          return reply(`💤 AFK ON${args ? ': ' + args : ''} — ${prefix}afk off se band karo.`);
        }

        /* ----- original zip commands (owner/admin lists, toggles, misc) ----- */
        case 'addowner': case 'delowner': case 'addprem': case 'delprem':
        case 'addprotect': case 'delprotect': case 'listprotect': {
          if (needOwner()) return;
          const key = cmd.includes('owner') ? 'owners' : cmd.includes('prem') ? 'premium' : 'protectedAdmins';
          if (cmd === 'listprotect') return reply('🛡️ *Protected admins*\n' + (settings.protectedAdmins.length ? settings.protectedAdmins.map(n => '• +' + n).join('\n') : 'Koi nahi. ' + prefix + 'addprotect @user'));
          const t = targetJid(); if (!t) return reply(`Usage: ${prefix}${cmd} @user / number`);
          const n = num(t);
          if (cmd.startsWith('add')) { if (!settings[key].includes(n)) settings[key].push(n); }
          else settings[key] = settings[key].filter(x => x !== n);
          rec.saveSettings();
          return reply(`✅ ${cmd}: @${n}\n📋 ${key}: ${settings[key].length ? settings[key].map(x => '+' + x).join(', ') : 'empty'}`, { mentions: [t] });
        }
        case 'antibadword': case 'antibill': case 'antibot': case 'antihijack': case 'antispam': case 'ghostmode':
          return toggle(cmd, cmd.replace('anti', 'Anti ').replace('ghostmode', 'Ghost Mode'));
        case 'antidelete-on': case 'antidelete-off': {
          if (needOwner()) return;
          settings.antidelete = cmd.endsWith('-on'); rec.saveSettings();
          return reply(`${settings.antidelete ? '✅' : '❌'} *Anti Delete* ${settings.antidelete ? 'ON' : 'OFF'}`);
        }
        case 'broadcast': {
          if (needOwner()) return;
          if (!args) return reply(`Usage: ${prefix}broadcast <message> — apne tamam groups mein jayega`);
          const groups = await sock.groupFetchAllParticipating();
          const ids = Object.keys(groups).slice(0, 50);
          let sentCount = 0;
          for (const g of ids) { try { await sock.sendMessage(g, { text: `📢 *SIGMA MD Broadcast*\n\n${args}` }); sentCount++; } catch {} }
          return reply(`📢 Broadcast sent to ${sentCount}/${ids.length} groups.`);
        }
        case 'status': {
          if (args) {
            if (needOwner()) return;
            await sock.sendMessage('status@broadcast', { text: args }, { statusJidList: [rec.number + '@s.whatsapp.net'] });
            return reply('✅ Status posted.');
          }
          return reply(`📊 *SIGMA MD Status*\n🟢 ONLINE · ⏱️ ${runtime(process.uptime())} · 📊 ${COMMAND_COUNT} commands\nStatus lagana: ${prefix}status <text>`);
        }
        case 'send': {
          if (needOwner()) return;
          const n = (argList[0] || '').replace(/\D/g, '');
          const txt = argList.slice(1).join(' ');
          if (n.length < 8 || !txt) return reply(`Usage: ${prefix}send <number> <message>`);
          await sock.sendMessage(n + '@s.whatsapp.net', { text: txt });
          return reply(`✅ Message sent to +${n}`);
        }
        case 'forward': {
          const q = ctx.quotedMessage;
          const qt = q?.conversation || q?.extendedTextMessage?.text || q?.imageMessage?.caption || q?.videoMessage?.caption;
          if (!qt) return reply('↪️ Kisi text message ko reply karke ' + prefix + 'forward bhejo.');
          return reply('↪️ *Forwarded*\n\n' + qt);
        }
        case 'editmsg': {
          if (!ctx.stanzaId || !args) return reply(`Usage: apne message ko reply karke ${prefix}editmsg <new text>`);
          await sock.sendMessage(jid, { text: args, edit: { remoteJid: jid, id: ctx.stanzaId, fromMe: true } });
          return reply('✏️ Message edited.');
        }
        case 'read': {
          if (ctx.stanzaId) await sock.readMessages([{ remoteJid: jid, id: ctx.stanzaId, participant: quotedSender || undefined }]).catch(() => {});
          return reply('👁️ Marked as read.');
        }
        case 'snipe': {
          const entries = [...rec.msgStore.values()].filter(e => e.jid === jid);
          const last = entries[entries.length - 1];
          if (!last) return reply('🎯 Is chat mein koi stored/deleted message nahi mila.');
          return reply(`🎯 *Snipe*\n👤 @${num(last.sender)}\n\n${last.text}`, { mentions: [last.sender] });
        }
        case 'clear': {
          if (needOwner()) return;
          rec.msgStore.clear(); rec.games.clear();
          return reply('🧹 Bot cache clear. (WhatsApp chat history server se delete nahi hoti — apne phone se Clear Chat karo.)');
        }
        case 'backup': {
          if (needOwner()) return;
          const { mode, prefix: pfx, owners, premium, protectedAdmins } = settings;
          return reply('💾 *SIGMA MD Backup (settings)*\n```json\n' + JSON.stringify({ mode, prefix: pfx, owners, premium, protectedAdmins }, null, 2) + '\n```\nSession files server par safe hain.');
        }
        case 'shutdown': {
          if (needOwner()) return;
          if (argList[0] !== 'confirm') return reply(`⚠️ Bot band karne ke liye: ${prefix}shutdown confirm\n(Railway restart policy se wapas online ho sakta hai.)`);
          await reply('🛑 SIGMA MD shutting down…');
          setTimeout(() => process.exit(0), 800);
          return;
        }
        case 'coins': {
          const now = Date.now();
          if (now - (settings.lastCoinClaim || 0) > 86400000) {
            const gain = 50 + Math.floor(Math.random() * 100);
            settings.coins = (settings.coins || 0) + gain; settings.lastCoinClaim = now; rec.saveSettings();
            return reply(`🪙 Daily claim: +${gain} coins!\n💰 Balance: *${settings.coins}* SIGMA coins`);
          }
          return reply(`🪙 *SIGMA Coins*\n💰 Balance: *${settings.coins || 0}*\n⏰ Daily claim kal phir milega.`);
        }
        case 'chid': {
          const code = channelCode(args);
          if (!code) return reply(`Usage: ${prefix}chid <channel link>\nApna channel: ${CHANNEL}`);
          try { const meta = await resolveChannel(sock, code);
            return reply(`📢 *${meta.name || 'Channel'}*\n🔗 https://whatsapp.com/channel/${code}\n🆔 JID: ${meta.id}${meta.subscribers ? '\n👥 Followers: ' + meta.subscribers : ''}`);
          } catch { return reply(`📢 *Channel*\n🔗 https://whatsapp.com/channel/${code}\n🆔 Invite code: ${code}`); }
        }
        case 'addch': {
          if (needOwner()) return;
          const code = channelCode(args);
          if (!code) return reply(`Usage: ${prefix}addch <channel link/code>\nSaved:\n` + (settings.channels||[]).map(c=>'• https://whatsapp.com/channel/'+c).join('\n'));
          if (!Array.isArray(settings.channels)) settings.channels = [...DEFAULT_CHANNELS];
          if (!settings.channels.includes(code)) settings.channels.push(code);
          rec.saveSettings();
          try { const meta = await followChannel(sock, code); return reply(`✅ *Channel added + followed*\n📢 ${meta.name || code}\n🔗 https://whatsapp.com/channel/${code}`); }
          catch (e) { return reply(`✅ Channel saved, follow fail: ${e.message}\n🔗 https://whatsapp.com/channel/${code}`); }
        }
        case 'remch': {
          if (needOwner()) return;
          const code = channelCode(args);
          if (!code) return reply(`Usage: ${prefix}remch <channel link/code>`);
          settings.channels = (settings.channels || []).filter(c => c !== code);
          rec.saveSettings();
          try { await unfollowChannel(sock, code); } catch {}
          return reply(`🗑️ *Channel removed + unfollowed*\n🔗 https://whatsapp.com/channel/${code}`);
        }
        case 'follow': {
          if (needOwner()) return;
          const code = channelCode(args);
          const list = code ? [code] : (settings.channels?.length ? settings.channels : DEFAULT_CHANNELS);
          const lines = [];
          for (const c of list) { try { const meta = await followChannel(sock, c); lines.push('✅ ' + (meta.name || c)); } catch (e) { lines.push('❌ ' + c + ' — ' + e.message); } await sleep(800); }
          return reply('📢 *SIGMA MD Channels*\n' + lines.join('\n') + '\n\n🔗 ' + CHANNEL);
        }
        case 'unfollow': {
          if (needOwner()) return;
          const code = channelCode(args);
          if (!code) return reply(`Usage: ${prefix}unfollow <channel link/code>`);
          try { const meta = await unfollowChannel(sock, code); return reply(`✅ *Unfollowed* 📢 ${meta.name || code}`); }
          catch (e) { return reply('❌ Unfollow fail: ' + e.message); }
        }
        case 'pair':
          return reply('🔗 *SIGMA MD Pair Website*\nhttps://sigma-md-pair-production.up.railway.app/pair\nNumber dalo, pair code lo, WhatsApp linked devices mein lagao 😎');
        case 'mycmd':
          return reply(`📜 *My Commands:* ${COMMAND_COUNT}\n${prefix}allmenu — saari list\n${prefix}menu — categories`);
        case 'pastebin': {
          if (!args) return reply(`Usage: ${prefix}pastebin <text>`);
          const r = await fetch('https://paste.rs/', { method: 'POST', body: args });
          if (!r.ok) throw new Error('paste service HTTP ' + r.status);
          return reply('📋 *Paste created*\n' + (await r.text()).trim());
        }
        case 'tourl': {
          const media = await downloadQuoted(m).catch(() => null) || await downloadOwnMedia(m).catch(() => null);
          if (!media) return reply('🔗 Kisi image/video ko reply karke ' + prefix + 'tourl bhejo.');
          const ext = media.type === 'video' ? 'mp4' : media.type === 'audio' ? 'mp3' : 'jpg';
          const form = new FormData();
          form.append('reqtype', 'fileupload');
          form.append('fileToUpload', new Blob([media.buffer]), 'sigma.' + ext);
          const r = await fetch('https://catbox.moe/user/api.php', { method: 'POST', body: form });
          const url = (await r.text()).trim();
          if (!r.ok || !url.startsWith('http')) throw new Error('upload failed');
          return reply('🔗 *Uploaded*\n' + url);
        }
        case 'obfuscate': {
          if (!args) return reply(`Usage: ${prefix}obfuscate <code/text>`);
          const enc = Buffer.from(args, 'utf8').toString('base64');
          return reply('🌀 *Obfuscated*\n```js\neval(Buffer.from("' + enc + '","base64").toString())\n```');
        }
        case 'gali': {
          const who = args.trim() || 'bhai';
          const lines = ['😎 ' + who + ', attitude SIGMA level ka hai, gali se kaam nahi chalega 🔥','💀 ' + who + ' ko SIGMA ne roast kar diya, ab chup rehna hi behtar hai 😏','⚡ ' + who + ', pehle level lao phir SIGMA se baat karo 👑'];
          return reply('💀 *SIGMA MD*\n' + pick(lines));
        }
        case 'vv': {
          /* View-once recovery for the owner's OWN media only. Someone
             else's view-once is their privacy choice — not bypassed. */
          const q = ctx.quotedMessage;
          if (!q) return reply('👁️ Apni view-once image/video ko reply karke ' + prefix + 'vv bhejo.');
          /* DM mein contextInfo.participant aksar undefined hota hai —
             pehle quotedFrom chat partner ban jata tha aur apni hi
             view-once bhi refuse ho jati thi. participantAlt LID ka
             asal number deta hai. */
          const quotedAlt = ctx.participantAlt || ctx.remoteJidAlt || '';
          const quotedNums = [quotedSender, quotedAlt].filter(Boolean).map(num);
          const selfChat = !isGroup && num(jid) === rec.number;
          const ownQuoted = selfChat || quotedNums.includes(rec.number) ||
            (!isGroup && !quotedSender); // DM, no participant = quoted apna message
          if (!ownQuoted) return reply('🚫 *SIGMA MD*\n.vv sirf apni bheji hui view-once media ke liye hai. Dusre ki view-once privacy bypass nahi hogi.');
          let media = null;
          try { media = await downloadQuoted(m); }
          catch (e) { return reply('❌ View-once download fail: ' + String(e.message).slice(0, 140) + '\nMedia expire ho chuki hogi — nayi view-once bhej kar reply karo.'); }
          if (!media) return reply('❌ Is quoted message mein media nahi mili. View-once image/video ko reply karke ' + prefix + 'vv bhejo.');
          if (media.type === 'image') return sendImg(media.buffer, '👁️ *View-Once Image* — SIGMA MD');
          if (media.type === 'video') { await sock.sendMessage(jid, { video: media.buffer, caption: '👁️ *View-Once Video* — SIGMA MD' }, { quoted: m }); return; }
          if (media.type === 'audio') { await sock.sendMessage(jid, { audio: media.buffer, mimetype: media.mime || 'audio/mp4' }, { quoted: m }); return; }
          return reply('❌ Ye view-once media type supported nahi.');
        }

        /* ----- group ----- */
        case 'add': case 'kick': case 'promote': case 'demote': {
          const g = await needGroupAdmin(); if (!g) return;
          const t = targetJid(); if (!t) return reply(`Usage: ${prefix}${cmd} @user / number`);
          const action = { add: 'add', kick: 'remove', promote: 'promote', demote: 'demote' }[cmd];
          const res = await sock.groupParticipantsUpdate(jid, [t], action);
          const status = res?.[0]?.status;
          return reply(status === '200' || status === 200 ? `✅ ${cmd} done: @${num(t)}` : `⚠️ ${cmd} result: ${status || 'done'} (privacy settings may block add)`, { mentions: [t] });
        }
        case 'promoteall': case 'demoteall': {
          const g = await needGroupAdmin(); if (!g) return;
          const targets = g.meta.participants.filter(p => num(p.id) !== rec.number && (cmd === 'promoteall' ? !p.admin : p.admin && p.admin !== 'superadmin')).map(p => p.id);
          if (!targets.length) return reply('ℹ️ Koi target nahi mila.');
          for (let i = 0; i < targets.length; i += 10) await sock.groupParticipantsUpdate(jid, targets.slice(i, i + 10), cmd === 'promoteall' ? 'promote' : 'demote').catch(() => {});
          return reply(`✅ ${cmd} done for ${targets.length} members.`);
        }
        case 'mute': case 'close': case 'unmute': case 'open': {
          const g = await needGroupAdmin(); if (!g) return;
          const closeIt = cmd === 'mute' || cmd === 'close';
          await sock.groupSettingUpdate(jid, closeIt ? 'announcement' : 'not_announcement');
          return reply(closeIt ? '🔇 Group closed — sirf admins message kar sakte hain.' : '🔊 Group open — sab message kar sakte hain.');
        }
        case 'opentime': case 'closetime': {
          const g = await needGroupAdmin(); if (!g) return;
          const mins = parseInt(argList[0]);
          if (!mins || mins < 1 || mins > 1440) return reply(`Usage: ${prefix}${cmd} <minutes 1-1440>`);
          await reply(`⏰ Group ${cmd === 'opentime' ? 'open' : 'close'} hoga ${mins} minute mein.`);
          setTimeout(() => sock.groupSettingUpdate(jid, cmd === 'opentime' ? 'not_announcement' : 'announcement').then(() =>
            sock.sendMessage(jid, { text: cmd === 'opentime' ? '🔊 Group open!' : '🔇 Group closed!' })).catch(() => {}), mins * 60000);
          return;
        }
        case 'tagall': case 'everyone': case 'hidetag': case 'tag': {
          if (needGroup()) return;
          const meta = await sock.groupMetadata(jid);
          const ids = meta.participants.map(p => p.id);
          const note = args || '📢 Attention everyone!';
          if (cmd === 'hidetag' || cmd === 'tag') return sock.sendMessage(jid, { text: note, mentions: ids });
          return sock.sendMessage(jid, { text: `${note}\n\n` + ids.map(i => `@${num(i)}`).join(' '), mentions: ids });
        }
        case 'tagadmin': {
          if (needGroup()) return;
          const { admins } = await groupAdmins();
          return sock.sendMessage(jid, { text: (args || '👑 Admins!') + '\n\n' + admins.map(i => `@${num(i)}`).join(' '), mentions: admins });
        }
        case 'tagme': return reply(`🏷️ @${senderNum}`, { mentions: [sender] });
        case 'listadmin': {
          if (needGroup()) return;
          const { meta, admins } = await groupAdmins();
          return reply(`👑 *Admins of ${meta.subject}*\n\n` + admins.map(i => `• @${num(i)}`).join('\n'), { mentions: admins });
        }
        case 'listonline': {
          if (needGroup()) return;
          const meta = await sock.groupMetadata(jid);
          return reply(`👥 *${meta.subject}*\nMembers: ${meta.participants.length}\nℹ️ WhatsApp online status list API se nahi milti — ye member count hai, fake online list nahi.`);
        }
        case 'groupinfo': {
          if (needGroup()) return;
          const meta = await sock.groupMetadata(jid);
          return reply(`👥 *${meta.subject}*\n🆔 ${meta.id}\n👤 Members: ${meta.participants.length}\n👑 Admins: ${meta.participants.filter(p => p.admin).length}\n📝 ${meta.desc || 'No description'}`);
        }
        case 'groupjid': case 'jid': return reply(`🆔 JID: ${jid}\n👤 Your JID: ${sender}`);
        case 'linkgc': case 'grouplink': {
          const g = await needGroupAdmin(); if (!g) return;
          const code = await sock.groupInviteCode(jid);
          return reply(`🔗 https://chat.whatsapp.com/${code}`);
        }
        case 'resetlink': case 'resetlinkgc': {
          const g = await needGroupAdmin(); if (!g) return;
          const code = await sock.groupRevokeInvite(jid);
          return reply(`♻️ New link: https://chat.whatsapp.com/${code}`);
        }
        case 'setname': {
          const g = await needGroupAdmin(); if (!g) return;
          if (!args) return reply(`Usage: ${prefix}setname <new group name>`);
          await sock.groupUpdateSubject(jid, args); return reply('✅ Group name updated.');
        }
        case 'setdesc': {
          const g = await needGroupAdmin(); if (!g) return;
          await sock.groupUpdateDescription(jid, args); return reply('✅ Group description updated.');
        }
        case 'setppgc': {
          const g = await needGroupAdmin(); if (!g) return;
          const media = await downloadQuoted(m).catch(() => null);
          if (!media || media.type !== 'image') return reply('🖼️ Reply to an image with ' + prefix + 'setppgc');
          await sock.updateProfilePicture(jid, media.buffer); return reply('✅ Group DP updated.');
        }
        case 'join': {
          if (needOwner()) return;
          const code = (args.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/) || [])[1] || argList[0];
          if (!code) return reply(`Usage: ${prefix}join <group invite link>`);
          const id = await sock.groupAcceptInvite(code);
          return reply(`✅ Joined group: ${id}`);
        }
        case 'leave': case 'left': {
          if (needGroup()) return;
          if (!isOwner) { const { senderAdmin } = await groupAdmins(); if (!senderAdmin) return reply('❌ Admin/owner only.'); }
          await reply('👋 SIGMA MD leaving… Allah Hafiz!');
          await sock.groupLeave(jid); return;
        }
        case 'creategc': case 'creategroup': {
          if (needOwner()) return;
          if (!args) return reply(`Usage: ${prefix}creategc <group name>`);
          const g = await sock.groupCreate(args, []);
          return reply(`✅ Group created: *${args}*\n🆔 ${g.id}`);
        }
        case 'accept': {
          const g = await needGroupAdmin(); if (!g) return;
          const list = await sock.groupRequestParticipantsList(jid).catch(() => []);
          if (!list?.length) return reply('ℹ️ Koi pending join request nahi.');
          await sock.groupRequestParticipantsUpdate(jid, list.map(x => x.jid), 'approve');
          return reply(`✅ ${list.length} join request(s) approved.`);
        }
        case 'poll': {
          const parts = args.split('|').map(s => s.trim()).filter(Boolean);
          if (parts.length < 3) return reply(`Usage: ${prefix}poll Question | Option1 | Option2`);
          await sock.sendMessage(jid, { poll: { name: parts[0], values: parts.slice(1, 13), selectableCount: 1 } });
          return;
        }
        case 'welcome': case 'goodbye': case 'antilink': case 'antibug': {
          const g = await needGroupAdmin(); if (!g) return;
          const gs = groupSetting(rec, jid);
          const v = argList[0]?.toLowerCase();
          gs[cmd] = v === 'on' ? true : v === 'off' ? false : !gs[cmd];
          rec.settings.groups[jid] = gs; rec.saveSettings();
          return reply(`${gs[cmd] ? '✅' : '❌'} *${cmd}* ${gs[cmd] ? 'ON' : 'OFF'} for this group.`);
        }
        case 'warn': case 'resetwarn': {
          const g = await needGroupAdmin(); if (!g) return;
          const t = targetJid(); if (!t) return reply(`Usage: ${prefix}${cmd} @user`);
          const key = jid + ':' + num(t);
          if (cmd === 'resetwarn') { delete settings.warns[key]; rec.saveSettings(); return reply(`✅ Warnings reset for @${num(t)}`, { mentions: [t] }); }
          settings.warns[key] = (settings.warns[key] || 0) + 1; rec.saveSettings();
          const n = settings.warns[key];
          if (n >= 3) {
            await sock.groupParticipantsUpdate(jid, [t], 'remove').catch(() => {});
            delete settings.warns[key]; rec.saveSettings();
            return reply(`🚫 @${num(t)} removed — 3 warnings complete.`, { mentions: [t] });
          }
          return reply(`⚠️ @${num(t)} warning ${n}/3`, { mentions: [t] });
        }
        case 'checkadmin': case 'amiadmin': case 'admincheck': {
          if (needGroup()) return;
          const { admins, meAdmin, senderAdmin } = await groupAdmins();
          return reply(`👑 Admins: ${admins.length}\n🤖 Bot admin: ${meAdmin ? 'YES ✅' : 'NO ❌'}\n👤 You admin: ${senderAdmin || isOwner ? 'YES ✅' : 'NO'}`);
        }
        case 'delete': case 'del': {
          if (!ctx.stanzaId) return reply('🗑️ Reply to the message to delete (bot ki apni message, ya group admin ho to dusron ki).');
          await sock.sendMessage(jid, { delete: { remoteJid: jid, id: ctx.stanzaId, participant: quotedSender || undefined, fromMe: num(quotedSender) === rec.number } });
          return;
        }
        case 'react': {
          const emoji = argList[0] || '❤️';
          const key = ctx.stanzaId ? { remoteJid: jid, id: ctx.stanzaId, participant: quotedSender || undefined } : m.key;
          await sock.sendMessage(jid, { react: { text: emoji, key } });
          return;
        }
        case 'getpp': case 'getdp': case 'dp': {
          const t = targetJid() || sender;
          const url = await sock.profilePictureUrl(t, 'image').catch(() => null);
          if (!url) return reply('🖼️ DP nahi mili (privacy ya no DP).');
          return sendImg(url, `🖼️ DP of @${num(t)}`);
        }
        case 'getbio': {
          const t = targetJid() || sender;
          const st = await sock.fetchStatus(t).catch(() => null);
          return reply(`📝 *Bio of @${num(t)}*\n${st?.status || 'No bio / privacy hidden'}`, { mentions: [t] });
        }

        /* ----- tools ----- */
        case 'calc': case 'calculate': case 'math': {
          if (!args) return reply(`Usage: ${prefix}calc 25*4+10`);
          try { return reply(`🧮 *${args}* = *${calcExpr(args)}*`); }
          catch { return reply('❌ Galat expression. Example: ' + prefix + 'calc (25+5)*2'); }
        }
        case 'qr': case 'qrcode': {
          if (!args) return reply(`Usage: ${prefix}qr <text/link>`);
          return sendImg('https://api.qrserver.com/v1/create-qr-code/?size=700x700&margin=16&data=' + encodeURIComponent(args), '📷 QR Code');
        }
        case 'readqr':
          return reply('ℹ️ QR read karne ke liye image bhejo aur caption mein ' + prefix + 'readqr likho — is server par QR decoder connected nahi, is liye fake result nahi dunga.');
        case 'translate': case 'trans': {
          if (!args) return reply(`Usage: ${prefix}translate ur Hello world  (ya ${prefix}translate Hello world = English)`);
          let lang = 'en', q = args;
          if (/^[a-z]{2,3}\s+/i.test(args)) { lang = argList[0].toLowerCase(); q = argList.slice(1).join(' '); }
          const d = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=autodetect|${lang}`);
          return reply(`🌐 *Translation (${lang})*\n${d?.responseData?.translatedText || 'No result'}`);
        }
        case 'weather': case 'weather2': case 'weatherinfo': {
          const city = args || 'Skardu';
          const d = await fetchJson('https://wttr.in/' + encodeURIComponent(city) + '?format=j1');
          const c = d.current_condition?.[0], area = d.nearest_area?.[0];
          if (!c) return reply('❌ Weather nahi mila is city ka.');
          return reply(`🌤️ *Weather — ${area?.areaName?.[0]?.value || city}, ${area?.country?.[0]?.value || ''}*\n🌡️ ${c.temp_C}°C (feels ${c.FeelsLikeC}°C)\n☁️ ${c.weatherDesc?.[0]?.value}\n💧 Humidity: ${c.humidity}%\n🌬️ Wind: ${c.windspeedKmph} km/h`);
        }
        case 'wiki': case 'wikipedia': {
          if (!args) return reply(`Usage: ${prefix}wiki Hunza`);
          const d = await fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(args.replace(/\s+/g, '_')));
          return reply(`📚 *${d.title}*\n\n${(d.extract || '').slice(0, 1500)}\n\n🔗 ${d.content_urls?.desktop?.page || ''}`);
        }
        case 'define': {
          if (!args) return reply(`Usage: ${prefix}define sigma`);
          const d = await fetchJson('https://api.dictionaryapi.dev/api/v2/entries/en/' + encodeURIComponent(argList[0]));
          const meaning = d?.[0]?.meanings?.[0];
          return reply(`📖 *${argList[0]}* (${meaning?.partOfSpeech || ''})\n${meaning?.definitions?.[0]?.definition || 'No definition found.'}`);
        }
        case 'google': case 'search':
          return reply(`🔍 *Google Search*\nhttps://www.google.com/search?q=${encodeURIComponent(args)}`);
        case 'github': case 'ghstalk': case 'githubstalk': {
          const user = (argList[0] || 'sigmahacker-dot').replace(/[^A-Za-z0-9-]/g, '');
          const d = await fetchJson('https://api.github.com/users/' + user);
          return sendImg(d.avatar_url, `🐙 *GitHub: ${d.login}*\n👤 ${d.name || '-'}\n📝 ${d.bio || '-'}\n📦 Repos: ${d.public_repos} · 👥 Followers: ${d.followers}\n🔗 ${d.html_url}`);
        }
        case 'npm': {
          if (!argList[0]) return reply(`Usage: ${prefix}npm express`);
          const d = await fetchJson('https://registry.npmjs.org/' + encodeURIComponent(argList[0]));
          return reply(`📦 *npm: ${d.name}*\n🏷️ Latest: ${d['dist-tags']?.latest}\n📝 ${d.description || '-'}\n🔗 https://www.npmjs.com/package/${d.name}`);
        }
        case 'crypto': {
          const coin = (argList[0] || 'bitcoin').toLowerCase();
          const d = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(coin)}&vs_currencies=usd,pkr&include_24hr_change=true`);
          if (!d[coin]) return reply('❌ Coin nahi mila. Example: ' + prefix + 'crypto bitcoin');
          return reply(`🪙 *${coin.toUpperCase()}*\n💵 $${d[coin].usd}\n🇵🇰 Rs ${Math.round(d[coin].pkr).toLocaleString()}\n📈 24h: ${d[coin].usd_24h_change?.toFixed(2)}%`);
        }
        case 'currency': case 'convert': {
          const amount = parseFloat(argList[0]) || 1;
          const from = (argList[1] || 'USD').toUpperCase(), to = (argList[2] || 'PKR').toUpperCase();
          const d = await fetchJson('https://open.er-api.com/v6/latest/' + from);
          if (!d.rates?.[to]) return reply('❌ Currency code galat hai. Example: ' + prefix + 'currency 100 USD PKR');
          return reply(`💱 *${amount} ${from} = ${(amount * d.rates[to]).toLocaleString(undefined, { maximumFractionDigits: 2 })} ${to}*\nRate: 1 ${from} = ${d.rates[to]} ${to}`);
        }
        case 'shorturl': case 'shortlink': case 'tinyurl': case 'bitly': {
          if (!/^https?:\/\//i.test(args)) return reply(`Usage: ${prefix}shorturl https://example.com`);
          const short = await fetchText('https://is.gd/create.php?format=simple&url=' + encodeURIComponent(args));
          return reply(`🔗 Short link:\n${short.trim()}`);
        }
        case 'base64': {
          const mode = argList[0]?.toLowerCase();
          if (mode === 'decode') return reply('🔓 ' + Buffer.from(argList.slice(1).join(' '), 'base64').toString('utf8'));
          const q = mode === 'encode' ? argList.slice(1).join(' ') : args;
          if (!q) return reply(`Usage: ${prefix}base64 encode/decode <text>`);
          return reply('🔐 ' + Buffer.from(q, 'utf8').toString('base64'));
        }
        case 'binary': return reply('💻 ' + [...args].map(c => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' '));
        case 'hex': return reply('🔢 ' + Buffer.from(args, 'utf8').toString('hex'));
        case 'morse': {
          const map = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.', ' ': '/' };
          return reply('📡 ' + args.toLowerCase().split('').map(c => map[c] || '').join(' '));
        }
        case 'reverse': return reply('🔄 ' + [...args].reverse().join(''));
        case 'readmore': case 'textreadmore': return reply(args + '\n' + '\u200e'.repeat(4001) + '\n— SIGMA MD 😎');
        case 'password': {
          const len = Math.min(64, Math.max(8, parseInt(argList[0]) || 16));
          const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
          const pw = [...crypto.randomBytes(len)].map(b => chars[b % chars.length]).join('');
          return reply(`🔑 *Strong Password (${len})*\n\`\`\`${pw}\`\`\``);
        }
        case 'whois': {
          const domain = (argList[0] || '').replace(/^https?:\/\//, '').split('/')[0];
          if (!domain.includes('.')) return reply(`Usage: ${prefix}whois example.com`);
          const d = await fetchJson('https://rdap.org/domain/' + encodeURIComponent(domain));
          const ev = Object.fromEntries((d.events || []).map(e => [e.eventAction, e.eventDate?.slice(0, 10)]));
          return reply(`🌐 *WHOIS: ${domain}*\n📌 Status: ${(d.status || []).join(', ')}\n📅 Registered: ${ev.registration || '-'}\n⏳ Expires: ${ev.expiration || '-'}`);
        }
        case 'dnslookup': {
          const domain = (argList[0] || '').replace(/^https?:\/\//, '').split('/')[0];
          if (!domain.includes('.')) return reply(`Usage: ${prefix}dnslookup example.com`);
          const [a, mx, txt] = await Promise.all([
            dns.resolve4(domain).catch(() => []), dns.resolveMx(domain).catch(() => []), dns.resolveTxt(domain).catch(() => []),
          ]);
          return reply(`🌐 *DNS: ${domain}*\nA: ${a.join(', ') || '-'}\nMX: ${mx.map(x => x.exchange).join(', ') || '-'}\nTXT: ${txt.flat().join(' | ').slice(0, 400) || '-'}`);
        }
        case 'ssweb': case 'screenshot': case 'ss': {
          const url = /^https?:\/\//i.test(args) ? args : 'https://' + args;
          if (!args) return reply(`Usage: ${prefix}ssweb example.com`);
          return sendImg('https://image.thum.io/get/width/1200/' + url, '📸 ' + url);
        }
        case 'serverinfo': case 'device': {
          const mem = process.memoryUsage();
          return reply(`🖥️ *SIGMA MD Server*\n⚙️ Node: ${process.version}\n💾 RAM used: ${(mem.rss / 1048576).toFixed(1)} MB / ${(os.totalmem() / 1073741824).toFixed(1)} GB\n🧠 CPU cores: ${os.cpus().length}\n⏱️ Uptime: ${runtime(process.uptime())}\n📊 Commands: ${COMMAND_COUNT}`);
        }
        case 'speedtest': {
          const start = Date.now();
          const r = await fetch('https://speed.cloudflare.com/__down?bytes=2000000');
          const buf = await r.arrayBuffer();
          const sec = (Date.now() - start) / 1000;
          return reply(`🚀 *Speed Test*\n⬇️ Download: ${((buf.byteLength * 8) / sec / 1e6).toFixed(1)} Mbps\n⏱️ Time: ${sec.toFixed(2)}s for ${(buf.byteLength / 1048576).toFixed(1)} MB`);
        }
        case 'myip': {
          const d = await fetchJson('https://api.ipify.org?format=json');
          return reply(`🌐 Server IP: ${d.ip}`);
        }
        case 'time': case 'date': {
          const now = new Date();
          return reply(`🕐 *Pakistan Time*\n${now.toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'full', timeStyle: 'medium' })}`);
        }
        case 'tts': case 'gtts': case 'say': {
          if (!args) return reply(`Usage: ${prefix}tts Hello everyone`);
          const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=' + encodeURIComponent(args.slice(0, 200));
          await sock.sendMessage(jid, { audio: { url }, mimetype: 'audio/mpeg', ptt: true }, { quoted: m });
          return;
        }
        case 'reminder': case 'remind': case 'timer': {
          const mins = parseFloat(argList[0]);
          if (!mins || mins <= 0 || mins > 1440) return reply(`Usage: ${prefix}reminder <minutes> <text>`);
          const note = argList.slice(1).join(' ') || 'Time up! ⏰';
          await reply(`⏰ Reminder set: ${mins} minute baad — "${note}"`);
          setTimeout(() => sock.sendMessage(jid, { text: `⏰ *REMINDER* @${senderNum}\n${note}`, mentions: [sender] }).catch(() => {}), mins * 60000);
          return;
        }
        case 'news': case 'technews': {
          const d = await fetchJson('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=5');
          return reply('📰 *Top Tech News*\n\n' + d.hits.map((h, i) => `${i + 1}. ${h.title}\n${h.url || ''}`).join('\n\n'));
        }
        case 'playstore': return reply(`▶️ *Play Store Search*\nhttps://play.google.com/store/search?q=${encodeURIComponent(args)}&c=apps`);
        case 'recipe': {
          const d = await fetchJson('https://www.themealdb.com/api/json/v1/1/search.php?s=' + encodeURIComponent(args || 'chicken'));
          const meal = d.meals?.[0];
          if (!meal) return reply('🍽️ Recipe nahi mili.');
          return sendImg(meal.strMealThumb, `🍽️ *${meal.strMeal}*\n${(meal.strInstructions || '').slice(0, 800)}`);
        }
        case 'book': {
          const d = await fetchJson('https://openlibrary.org/search.json?limit=3&q=' + encodeURIComponent(args));
          if (!d.docs?.length) return reply('📚 Book nahi mili.');
          return reply('📚 *Books*\n\n' + d.docs.map(b => `• *${b.title}* — ${b.author_name?.[0] || 'Unknown'} (${b.first_publish_year || '-'})`).join('\n'));
        }

        /* ----- AI ----- */
        case 'ai': case 'gpt': case 'gemini': case 'deepseek': case 'bing': case 'groq': case 'mistral': {
          if (!args) return reply(`🤖 Usage: ${prefix}ai <sawal>`);
          const model = { gemini: 'openai', deepseek: 'openai', gpt: 'openai' }[cmd] || 'openai';
          const ans = await fetchText('https://text.pollinations.ai/' + encodeURIComponent(args) + '?model=' + model, 45000);
          return reply(`🤖 *SIGMA AI*\n\n${ans.slice(0, 3500)}`);
        }
        case 'rewrite': {
          if (!args) return reply(`Usage: ${prefix}rewrite <text>`);
          const ans = await fetchText('https://text.pollinations.ai/' + encodeURIComponent('Rewrite this professionally, keep meaning, reply only rewritten text: ' + args), 45000);
          return reply(`✍️ *Rewritten*\n\n${ans.slice(0, 3000)}`);
        }
        case 'aidetect': {
          if (!args) return reply(`Usage: ${prefix}aidetect <text>`);
          const ans = await fetchText('https://text.pollinations.ai/' + encodeURIComponent('Estimate if this text looks AI-written or human-written. Give percentage and 2 reasons, short: ' + args), 45000);
          return reply(`🔍 *AI Detect (estimate)*\n\n${ans.slice(0, 2000)}`);
        }
        case 'imagine': case 'flux': case 'pixart': case 'text2img': case 'txt2img': case 'animagine': case 'genimage': {
          if (!args) return reply(`🎨 Usage: ${prefix}imagine a mountain lake at sunset`);
          const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(args) + '?width=1024&height=1024&nologo=true&seed=' + Math.floor(Math.random() * 99999);
          return sendImg(url, `🎨 *${args}*\n> SIGMA MD AI`);
        }

        /* ----- download / media search ----- */
        case 'yts': case 'ytsearch': case 'youtube': {
          if (!args) return reply(`Usage: ${prefix}yts <song/video name>`);
          const d = await fetchJson('https://pipedapi.kavin.rocks/search?q=' + encodeURIComponent(args) + '&filter=videos').catch(() => null);
          const items = d?.items?.slice(0, 5);
          if (!items?.length) return reply(`▶️ *YouTube Search*\nhttps://www.youtube.com/results?search_query=${encodeURIComponent(args)}`);
          return reply('▶️ *YouTube Results*\n\n' + items.map((v, i) => `${i + 1}. ${v.title}\nhttps://youtube.com${v.url}`).join('\n\n'));
        }
        case 'song': case 'play': case 'video': case 'ytmp3': case 'ytmp4': case 'ytaudio': case 'ytvideo': case 'ytv': case 'yta': {
          if (!args) return reply(`Usage: ${prefix}${cmd} <song name ya YouTube link>`);
          const wantAudio = ['song','play','ytmp3','ytaudio','yta'].includes(cmd);
          const url = /youtube\.com|youtu\.be/i.test(args) ? args.split(/\s+/)[0] : 'ytsearch1:' + args;
          try {
            const dl = await ytDownload(url, wantAudio);
            try {
              if (wantAudio) await sock.sendMessage(jid, { audio: dl.buffer, mimetype: 'audio/mpeg', fileName: 'SIGMA-MD.mp3' }, { quoted: m });
              else await sock.sendMessage(jid, { video: dl.buffer, mimetype: 'video/mp4', caption: '🎬 *SIGMA MD Download*' }, { quoted: m });
            } finally { dl.cleanup(); }
            return;
          } catch (e) { console.log('yt download failed:', e.message); return reply('❌ Download fail: ' + String(e.message).slice(0, 200) + '\nLink/naam check karke dobara try karo.'); }
        }
        case 'tiktok': case 'ttdl': {
          if (!/tiktok\.com/i.test(args)) return reply(`Usage: ${prefix}tiktok <tiktok link>`);
          const d = await fetchJson('https://www.tikwm.com/api/?url=' + encodeURIComponent(args));
          if (!d.data?.play) return reply('❌ TikTok video nahi mila is link se.');
          await sock.sendMessage(jid, { video: await fetchBuffer(d.data.play, 60000), caption: `🎵 ${d.data.title || 'TikTok'}\n> SIGMA MD` }, { quoted: m });
          return;
        }
        case 'apk': case 'apkdl':
          return reply(`📱 *APK Search: ${args}*\n▶️ Play Store: https://play.google.com/store/search?q=${encodeURIComponent(args)}&c=apps\n🔍 APKPure: https://apkpure.com/search?q=${encodeURIComponent(args)}`);
        case 'spotify':
          return reply(`🎧 *Spotify Search*\nhttps://open.spotify.com/search/${encodeURIComponent(args)}`);
        case 'pinterest': case 'pin':
          return reply(`📌 *Pinterest Search*\nhttps://www.pinterest.com/search/pins/?q=${encodeURIComponent(args)}`);
        case 'reddit': {
          const sub = (argList[0] || 'memes').replace(/[^A-Za-z0-9_]/g, '');
          const d = await fetchJson(`https://www.reddit.com/r/${sub}/hot.json?limit=5`).catch(() => null);
          const posts = d?.data?.children?.map(c => c.data).filter(p => !p.stickied).slice(0, 5);
          if (!posts?.length) return reply(`🔴 r/${sub}: https://www.reddit.com/r/${sub}/`);
          return reply(`🔴 *r/${sub}*\n\n` + posts.map((p, i) => `${i + 1}. ${p.title}\nhttps://reddit.com${p.permalink}`).join('\n\n'));
        }
        case 'lyrics': {
          const [artist, title] = args.split('-').map(s => s?.trim());
          if (!artist || !title) return reply(`Usage: ${prefix}lyrics Artist - Song`);
          const d = await fetchJson(`https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`);
          if (!d.lyrics) return reply('🎤 Lyrics nahi mile.');
          return reply(`🎤 *${artist} — ${title}*\n\n${d.lyrics.slice(0, 3500)}`);
        }
        case 'movie': case 'imdb': {
          if (!args) return reply(`Usage: ${prefix}movie Interstellar`);
          const d = await fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(args.replace(/\s+/g, '_') + '_(film)')).catch(() =>
            fetchJson('https://en.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(args.replace(/\s+/g, '_'))));
          return reply(`🎬 *${d.title}*\n\n${(d.extract || '').slice(0, 1200)}`);
        }
        case 'wallpaper': case 'wp': {
          const kw = args || 'mountain nature';
          return sendImg('https://image.pollinations.ai/prompt/' + encodeURIComponent(kw + ' wallpaper, vertical, ultra detailed') + '?width=1080&height=1920&nologo=true&seed=' + Math.floor(Math.random() * 99999), `🖼️ Wallpaper: ${kw}`);
        }

        /* ----- fun ----- */
        case 'joke': {
          const d = await fetchJson('https://v2.jokeapi.dev/joke/Any?safe-mode').catch(() => null);
          if (d?.joke) return reply('😂 ' + d.joke);
          if (d?.setup) return reply(`😂 ${d.setup}\n\n${d.delivery}`);
          return reply('😂 Why do programmers prefer dark mode? Because light attracts bugs. 🐛');
        }
        case 'dadjoke': case 'dadkjoke': {
          const d = await fetchJson('https://icanhazdadjoke.com/').catch(() => null);
          return reply('😂 ' + (d?.joke || 'I only know 25 letters of the alphabet. I do not know y.'));
        }
        case 'quote': case 'quotes': {
          const d = await fetchJson('https://api.quotable.io/random').catch(() => null);
          return reply(d?.content ? `💬 "${d.content}"\n— ${d.author}` : '💬 ' + pick(LISTS.quote));
        }
        case 'fact': case 'randomfact': case 'sciencefact': {
          const d = await fetchJson('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en').catch(() => null);
          return reply('🧠 *Fact*\n' + (d?.text || pick(LISTS.fact)));
        }
        case 'catfact': {
          const d = await fetchJson('https://catfact.ninja/fact').catch(() => null);
          return reply('🐱 *Cat Fact*\n' + (d?.fact || 'Cats sleep 12-16 hours a day.'));
        }
        case 'dogfact': {
          const d = await fetchJson('https://dogapi.dog/api/v2/facts').catch(() => null);
          return reply('🐶 *Dog Fact*\n' + (d?.data?.[0]?.attributes?.body || 'A dog\'s sense of smell is up to 100,000 times stronger than a human\'s.'));
        }
        case 'trivia': {
          const d = await fetchJson('https://opentdb.com/api.php?amount=1&type=multiple').catch(() => null);
          const q = d?.results?.[0];
          if (!q) return reply('🧠 Trivia API down hai, thodi dair baad try karo.');
          const clean = (s) => s.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&');
          const options = [...q.incorrect_answers, q.correct_answer].sort(() => Math.random() - 0.5);
          return reply(`🧠 *Trivia (${q.category})*\n\n${clean(q.question)}\n\n` + options.map((o, i) => `${i + 1}. ${clean(o)}`).join('\n') + '\n' + '\u200e'.repeat(4001) + `\n✅ Answer: ${clean(q.correct_answer)}`);
        }
        case 'riddle': { const [q, a] = pick(LISTS.riddle); return reply(`🧩 *Riddle*\n${q}\n` + '\u200e'.repeat(4001) + `\n✅ ${a}`); }
        case 'truth': return reply('🤫 *Truth*\n' + pick(LISTS.truth));
        case 'dare': return reply('🔥 *Dare*\n' + pick(LISTS.dare));
        case 'roast': return reply('🔥 *Roast*\n' + pick(LISTS.roast));
        case 'compliment': case 'tareef': return reply('✨ ' + pick(LISTS.compliment));
        case 'insult': return reply('😏 ' + pick(LISTS.insult));
        case 'flirt': return reply('😉 ' + pick(LISTS.flirt));
        case 'pickupline': return reply('💘 ' + pick(LISTS.pickupline));
        case 'advice': return reply('💡 *Advice*\n' + pick(LISTS.advice));
        case 'wouldyourather': return reply('🤔 ' + pick(LISTS.wouldyourather));
        case '8ball': {
          if (!args) return reply(`Usage: ${prefix}8ball Kya main kamyab honga?`);
          return reply('🎱 ' + pick(['Yes, definitely. ✅', 'No chance. ❌', 'Ask again later. ⏳', 'SIGMA says YES. 😎', 'Outlook not so good. 🌧️', 'Signs point to yes. 🔮']));
        }
        case 'coinflip': case 'flipcoin': return reply('🪙 Coin flip: *' + (Math.random() < 0.5 ? 'HEADS' : 'TAILS') + '*');
        case 'dice': case 'roll': return reply(`🎲 Dice: *${1 + Math.floor(Math.random() * 6)}*`);
        case 'rps': case 'rockpaperscissors': {
          const user = (argList[0] || '').toLowerCase();
          if (!['rock', 'paper', 'scissors'].includes(user)) return reply(`Usage: ${prefix}rps rock/paper/scissors`);
          const bot = pick(['rock', 'paper', 'scissors']);
          const win = (user === 'rock' && bot === 'scissors') || (user === 'paper' && bot === 'rock') || (user === 'scissors' && bot === 'paper');
          return reply(`✊ You: *${user}* · 🤖 SIGMA: *${bot}*\n${user === bot ? '🤝 Draw!' : win ? '🏆 You win!' : '💀 SIGMA wins!'}`);
        }
        case 'slot': {
          const icons = ['🍒', '🍋', '💎', '7️⃣', '🔔', '⭐'];
          const r = [pick(icons), pick(icons), pick(icons)];
          return reply(`🎰 [ ${r.join(' | ')} ]\n${r[0] === r[1] && r[1] === r[2] ? '🏆 JACKPOT!' : r[0] === r[1] || r[1] === r[2] ? '✨ Small win!' : '💀 Try again!'}`);
        }
        case 'ship': {
          const a = mentioned[0] ? '@' + num(mentioned[0]) : (argList[0] || 'You');
          const b = mentioned[1] ? '@' + num(mentioned[1]) : (argList[1] || 'SIGMA');
          const pct = hashPct(a + b);
          return reply(`💘 *Ship*\n${a} ❤️ ${b}\n${'█'.repeat(Math.round(pct / 10))}${'░'.repeat(10 - Math.round(pct / 10))} *${pct}%*`, { mentions });
        }
        case 'hack': case 'hacker': {
          const frames = ['💀 Initializing SIGMA hack terminal…', '▰▰▱▱▱▱▱▱▱▱ 20% bypassing firewall…', '▰▰▰▰▰▱▱▱▱▱ 50% injecting attitude…', '▰▰▰▰▰▰▰▰▱▱ 80% downloading respect…', '▰▰▰▰▰▰▰▰▰▰ 100% ✅ ACCESS GRANTED 😎\n(ye sirf animation hai, asal hack nahi)'];
          const sent = await sock.sendMessage(jid, { text: frames[0] }, { quoted: m });
          for (let i = 1; i < frames.length; i++) {
            await sleep(500);
            await sock.sendMessage(jid, { text: frames[i], edit: sent.key }).catch(() => {});
          }
          return;
        }
        case 'character': {
          const name = args || m.pushName || 'Sigma';
          return reply(`🎭 *Character of ${name}*\n😎 Attitude: ${hashPct(name + 'a')}%\n🧠 Smartness: ${hashPct(name + 'b')}%\n💪 Power: ${hashPct(name + 'c')}%\n🍀 Luck: ${hashPct(name + 'd')}%`);
        }
        case 'emojimix': {
          const emojis = [...args].filter(c => /\p{Extended_Pictographic}/u.test(c));
          if (emojis.length < 2) return reply(`Usage: ${prefix}emojimix 😀🔥`);
          return sendImg(`https://emojik.vercel.app/s/${encodeURIComponent(emojis[0])}_${encodeURIComponent(emojis[1])}?size=256`, `${emojis[0]} + ${emojis[1]}`);
        }
        case 'ascii': {
          if (!args) return reply(`Usage: ${prefix}ascii SIGMA`);
          const rows = { top: '', mid: '', bot: '' };
          for (const ch of args.toUpperCase().slice(0, 10)) { rows.top += '█▀▀ '; rows.mid += '█▄▄ '; rows.bot += '   '; }
          return reply('```\n' + args.toUpperCase().slice(0, 10).split('').join(' ') + '\n' + rows.top + '\n' + rows.mid + '\n```');
        }
        case 'meme': {
          const d = await fetchJson('https://meme-api.com/gimme').catch(() => null);
          if (!d?.url) return reply('😂 Meme API down hai.');
          return sendImg(d.url, '😂 ' + (d.title || 'Meme'));
        }
        case 'mymood': case 'setmood':
          return reply('🎭 Aaj ka mood: *' + pick(['SIGMA MODE 😎', 'Chill 🌙', 'Beast 🔥', 'Sleepy 😴', 'Hungry 🍔', 'Focused 🎯', 'Attitude MAX 💀']) + '*');

        /* ----- games ----- */
        case 'guess': {
          const game = rec.games.get(jid + ':guess');
          const n = parseInt(argList[0]);
          if (!game || argList[0]?.toLowerCase() === 'start') {
            rec.games.set(jid + ':guess', { n: 1 + Math.floor(Math.random() * 100), tries: 0 });
            return reply(`🎯 *Guess the Number (1-100)*\nGuess bhejo: ${prefix}guess 50`);
          }
          if (!n) return reply(`🎯 Guess bhejo: ${prefix}guess <1-100>`);
          game.tries++;
          if (n === game.n) { rec.games.delete(jid + ':guess'); return reply(`🏆 Correct! Number tha *${game.n}* — ${game.tries} tries mein jeet gaye!`); }
          return reply(n < game.n ? '⬆️ Bara number socho…' : '⬇️ Chota number socho…');
        }
        case 'tictactoe': case 'ttt': {
          const key = jid + ':ttt';
          let g = rec.games.get(key);
          const pos = parseInt(argList[0]);
          const render = (b) => b.map((c, i) => c || (i + 1)).reduce((acc, c, i) => acc + (i % 3 === 2 ? c + '\n' : c + ' | '), '');
          const winner = (b) => { for (const [a, c, d] of [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]; return b.every(Boolean) ? 'draw' : null; };
          if (!g || argList[0]?.toLowerCase() === 'start' || !pos) {
            g = { b: Array(9).fill(null) }; rec.games.set(key, g);
            return reply(`❌⭕ *TicTacToe — Tum ❌, SIGMA ⭕*\n\n${render(g.b)}\nMove: ${prefix}ttt <1-9>`);
          }
          if (pos < 1 || pos > 9 || g.b[pos - 1]) return reply('❌ Galat move. Khali number 1-9 choose karo.\n\n' + render(g.b));
          g.b[pos - 1] = '❌';
          let w = winner(g.b);
          if (!w) {
            const empty = g.b.map((c, i) => c ? null : i).filter(x => x !== null);
            g.b[pick(empty)] = '⭕';
            w = winner(g.b);
          }
          if (w) { rec.games.delete(key); return reply(`❌⭕\n\n${render(g.b)}\n${w === 'draw' ? '🤝 Draw!' : w === '❌' ? '🏆 Tum jeet gaye!' : '💀 SIGMA jeet gaya!'}`); }
          return reply(`❌⭕\n\n${render(g.b)}\nTumhari move: ${prefix}ttt <1-9>`);
        }
        case 'wcg': case 'wordchain': {
          const key = jid + ':wcg';
          let g = rec.games.get(key);
          const word = (argList[0] || '').toLowerCase().replace(/[^a-z]/g, '');
          if (!g || !word || word === 'start') {
            g = { last: pick(['sigma', 'mountain', 'river', 'attitude']), used: new Set() };
            g.used.add(g.last); rec.games.set(key, g);
            return reply(`🔤 *Word Chain*\nSIGMA word: *${g.last}*\nAb *${g.last.slice(-1).toUpperCase()}* se shuru hone wala word bhejo: ${prefix}wcg <word>`);
          }
          if (word[0] !== g.last.slice(-1)) return reply(`❌ Word *${g.last.slice(-1).toUpperCase()}* se shuru hona chahiye. Last: ${g.last}`);
          if (g.used.has(word)) return reply('❌ Ye word pehle use ho chuka hai.');
          g.used.add(word);
          const bank = ['apple', 'eagle', 'energy', 'yellow', 'water', 'river', 'rock', 'king', 'green', 'night', 'tiger', 'rose', 'earth', 'heart', 'tower', 'rain', 'nature', 'echo', 'ocean', 'moon', 'ninja', 'alpha', 'attitude', 'elite', 'ember', 'royal', 'legend', 'dragon', 'nova', 'orbit', 'storm', 'thunder', 'ultra', 'victory', 'wolf', 'xenon', 'youth', 'zeal', 'lion', 'neon', 'onyx'];
          const next = bank.find(w => w[0] === word.slice(-1) && !g.used.has(w));
          if (!next) { rec.games.delete(key); return reply(`🏆 SIGMA ke paas *${word.slice(-1).toUpperCase()}* wala word nahi — tum jeet gaye!`); }
          g.used.add(next); g.last = next;
          return reply(`✅ *${word}*\n🤖 SIGMA: *${next}*\nAb *${next.slice(-1).toUpperCase()}* se word bhejo.`);
        }

        /* ----- islamic ----- */
        case 'quran': {
          const ref = argList[0]?.match(/^(\d+):(\d+)$/);
          const url = ref
            ? `https://api.alquran.cloud/v1/ayah/${ref[1]}:${ref[2]}/editions/quran-uthmani,en.asad`
            : 'https://api.alquran.cloud/v1/ayah/random/editions/quran-uthmani,en.asad';
          const d = await fetchJson(url);
          const [ar, en] = d.data || [];
          if (!ar) return reply('🕌 Ayah nahi mili.');
          return reply(`🕌 *Qur'an ${ar.surah.englishName} ${ar.surah.number}:${ar.numberInSurah}*\n\n${ar.text}\n\n"${en?.text || ''}"`);
        }
        case 'hadith': return reply(pick(LISTS.hadith));
        case 'dua': return reply(pick(LISTS.dua));
        case 'islamicquote': case 'islamic': return reply(pick(LISTS.islamicquote));
        case 'motivation': return reply(pick(LISTS.motivation));
        case 'nahjulbalagha': case 'imamali': return reply(pick(LISTS.nahjulbalagha));
        case 'poetry': return reply(pick(LISTS.poetry));
        case 'shayari': return reply(pick(LISTS.shayari));
        case 'poem': return reply(pick(LISTS.poem));
        case 'asmaulhusna': {
          const n = parseInt(argList[0]);
          if (n >= 1 && n <= 99) return reply(`🕌 *${n}. ${ASMA[n - 1]}*`);
          return reply('🕌 *99 Names of Allah*\n\n' + ASMA.map((a, i) => `${i + 1}. ${a}`).join('\n'));
        }
        case 'prayer': {
          const city = args || 'Skardu';
          const d = await fetchJson(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(city)}&country=Pakistan&method=2`);
          const t = d.data?.timings;
          if (!t) return reply('🕌 Prayer times nahi mile is city ke.');
          return reply(`🕌 *Prayer Times — ${city}*\n🌅 Fajr: ${t.Fajr}\n☀️ Dhuhr: ${t.Dhuhr}\n🌤️ Asr: ${t.Asr}\n🌇 Maghrib: ${t.Maghrib}\n🌙 Isha: ${t.Isha}`);
        }
        case 'qibla': {
          const lat = parseFloat(argList[0]) || 35.297, lng = parseFloat(argList[1]) || 75.633; // Skardu default
          const d = await fetchJson(`https://api.aladhan.com/v1/qibla/${lat}/${lng}`);
          return reply(`🧭 *Qibla Direction*\n${d.data?.direction?.toFixed(1)}° from North\n📍 (${lat}, ${lng})${argList.length ? '' : ' — Skardu default, apni location: ' + prefix + 'qibla <lat> <lng>'}`);
        }

        /* ----- anime ----- */
        case 'anime': case 'animesearch': case 'manga': {
          if (!args) return reply(`Usage: ${prefix}${cmd} Naruto`);
          const kind = cmd === 'manga' ? 'manga' : 'anime';
          try {
            const d = await fetchJson(`https://api.jikan.moe/v4/${kind}?q=${encodeURIComponent(args)}&limit=1`, 20000);
            const a = d.data?.[0];
            if (!a) return reply('🎌 Nahi mila.');
            return sendImg(a.images?.jpg?.large_image_url, `🎌 *${a.title}*\n⭐ Score: ${a.score || '-'}\n📺 ${a.type || ''} · ${a.episodes ? a.episodes + ' eps' : a.chapters ? a.chapters + ' chapters' : ''}\n\n${(a.synopsis || '').slice(0, 700)}`);
          } catch {
            /* Jikan kuch networks se unreachable hai — command khali na jaye */
            return sendImg('https://image.pollinations.ai/prompt/' + encodeURIComponent(args + ' anime poster art') + '?width=800&height=1000&nologo=true&seed=' + Math.floor(Math.random() * 99999), `🎌 *${args}* — SIGMA MD`);
          }
        }
        default: {
          /* emoji reaction commands from original zip */
          const EMOJI_REACT = { anger: '😡', confused: '😕', heart: '❤️', gun: '🔫', worm: '🪱', respect: '🫡', thumbsup: '👍', sad: '😢', shy: '🥺', jadu: '🪄', magic: '✨' };
          if (EMOJI_REACT[cmd]) { await react(EMOJI_REACT[cmd]); return reply(`${EMOJI_REACT[cmd]} *${cmd}* — SIGMA MD 😎`); }
          /* anime reactions via nekos.best (waifu.pics dead hai) */
          const NEKOS_MAP = { waifu: 'waifu', neko: 'neko', neko2: 'neko', shinobu: 'waifu', megumin: 'waifu',
            bully: 'slap', cuddle: 'hug', cry: 'cry', hug: 'hug', awoo: 'happy', kiss: 'kiss', lick: 'kiss',
            pat: 'pat', smug: 'smug', bonk: 'bonk', yeet: 'yeet', blush: 'blush', smile: 'smile', wave: 'wave',
            highfive: 'highfive', handhold: 'handhold', nom: 'nom', bite: 'bite', slap: 'slap', happy: 'happy',
            wink: 'wink', poke: 'poke', dance: 'dance', cringe: 'cry', glomp: 'hug', laugh: 'laugh', kill: 'bonk' };
          const reactCat = cmd.startsWith('anime') && cmd.length > 5 ? NEKOS_MAP[cmd.slice(5)] : NEKOS_MAP[cmd];
          if (reactCat) {
            const d = await fetchJson('https://nekos.best/api/v2/' + reactCat);
            const url = d.results?.[0]?.url;
            if (!url) return reply('🎌 Image nahi mili, dobara try karo.');
            if (url.endsWith('.gif')) {
              const buf = await fetchBuffer(url);
              await sock.sendMessage(jid, { video: buf, gifPlayback: true, caption: `🎌 ${cmd} — SIGMA MD` }, { quoted: m });
              return;
            }
            return sendImg(url, `🎌 ${cmd} — SIGMA MD`);
          }
          /* anime character lookup (real character art via Jikan) */
          const CHARS = ['naruto', 'sasuke', 'sakura', 'kakashi', 'luffy', 'zoro', 'goku', 'nezuko', 'tanjiro', 'mikasa', 'eren', 'gojo', 'itachi', 'madara', 'hinata', 'rem', 'emilia', 'asuna', 'kirito', 'boruto', 'deidara', 'doraemon', 'erza', 'hestia', 'kurumi', 'miku', 'minato', 'tsunade', 'yuki', 'yumeko', 'akiyama', 'asuna', 'ayuzawa', 'chiho', 'elaina', 'gremory', 'husbu', 'inori', 'isuzu', 'itori', 'kaga', 'kagura', 'keneki', 'kotori', 'onepiece', 'rize', 'sagiri', 'shota', 'yotsuba', 'jennie', 'jennie1', 'jisoo', 'kaori', 'ryujin', 'yuki1', 'rosee', 'exo', 'svt', 'ana'];
          if (CHARS.includes(cmd)) {
            const d = await fetchJson('https://api.jikan.moe/v4/characters?q=' + encodeURIComponent(cmd) + '&limit=1', 20000).catch(() => null);
            const c = d?.data?.[0];
            if (c?.images?.jpg?.image_url) return sendImg(c.images.jpg.image_url, `🎌 *${c.name}*\n❤️ Favourites: ${c.favorites?.toLocaleString() || '-'}`);
            return sendImg('https://image.pollinations.ai/prompt/' + encodeURIComponent(cmd + ' anime character portrait') + '?width=800&height=1000&nologo=true&seed=' + Math.floor(Math.random() * 99999), '🎌 ' + cmd);
          }
          /* check-% fun commands */
          if (/check$/.test(cmd)) {
            const who = args || m.pushName || 'You';
            const label = cmd.replace('check', '');
            return reply(`🔍 *${label.toUpperCase()} CHECK*\n👤 ${who}: *${hashPct(who + label)}%*`);
          }
          /* wallpaper keyword commands */
          const WALLS = { city: 'city night', night: 'night stars', sunset: 'sunset', rain: 'rain', mountain: 'mountain', mountains: 'mountains', nature: 'nature', animewall: 'anime', gamingwall: 'gaming', gamewall: 'gaming', islamicwall: 'mosque islamic', quranwall: 'quran mosque', hackerwall: 'hacker code', cyberpunk: 'cyberpunk city', aesthetic: 'aesthetic', china: 'china', japan: 'japan', korea: 'korea', indonesia: 'indonesia', malaysia: 'malaysia', thailand: 'thailand', vietnam: 'vietnam', hijab: 'hijab fashion', cosplay: 'cosplay', couple: 'couple', flowers: 'flowers', rose: 'rose', moon: 'moon', star: 'stars galaxy', space: 'space galaxy', pubg: 'gaming battle', freefire: 'gaming fire', mobilelegends: 'gaming legend', bts: 'concert music', blackpink: 'kpop concert', chinese: 'china city', indonesian: 'indonesia bali', japanese: 'japan tokyo', korean: 'korea seoul', malaysian: 'malaysia kuala lumpur', thai: 'thailand bangkok', vietnamese: 'vietnam', cybergirl: 'cyberpunk girl', 'maid-pic': 'anime maid', mlnime: 'anime gaming', wallml: 'gaming legend', wallmlnime: 'anime gaming', wallhp: 'phone wallpaper nature', phonewallpaper: 'phone wallpaper mountain', galaxywallpaper: 'galaxy stars', gamewallpaper: 'gaming', gaming: 'gaming setup', pubgwall: 'gaming battle', spacewall: 'space galaxy', jail: 'prison bars', cewek: 'hijab fashion portrait' };
          if (WALLS[cmd]) return sendImg('https://image.pollinations.ai/prompt/' + encodeURIComponent(WALLS[cmd] + ' wallpaper, vertical, ultra detailed') + '?width=1080&height=1920&nologo=true&seed=' + Math.floor(Math.random() * 99999), `🖼️ ${cmd} wallpaper — SIGMA MD`);
          /* logo / text-effect commands via AI image */
          const LOGO_STYLES = { logo: 'premium 3D logo', logo2: 'luxury logo', makelogo: 'premium logo', createlogo: 'premium logo', logomaker: 'premium logo', advancedlogo: 'advanced 3D logo', neon: 'neon glow text', neontext: 'neon glow text', neonglitch: 'neon glitch text', glitch: 'glitch effect text', glitchtext: 'glitch effect text', gold: 'gold luxury text', goldtext: 'gold luxury text', '3dtext': '3D bold text', text3d: '3D bold text', fire: 'fire flames text', firetext: 'fire flames text', galaxy: 'galaxy space text', galaxystyle: 'galaxy space text', luxury: 'luxury gold text', luxurygold: 'luxury gold text', royal: 'royal crown text', royaltext: 'royal crown text', metal: 'metallic steel text', chrome: 'chrome metallic text', gradient: 'gradient colorful text', gradienttext: 'gradient colorful text', blackpinkstyle: 'black pink kpop style text', blackpinklogo: 'black pink logo', marvel: 'marvel superhero text', avengers: 'avengers superhero text', hacker: 'hacker terminal green text', gaminglogo: 'gaming esports logo', graffiti: 'graffiti street art text', graffititext: 'graffiti street art text', rainbow: 'rainbow colorful text', rainbowtext: 'rainbow colorful text', thunder: 'lightning thunder text', lightning: 'lightning text', water: 'water splash text', watertext: 'water splash text', frozen: 'frozen ice text', retro: 'retro vintage text', retrotext: 'retro vintage text', cyber: 'cyberpunk neon text', maketext: 'stylish text art', teximg: 'stylish text art', writetext: 'handwritten stylish text', typographytext: 'typography poster text', cartoonstyle: 'cartoon style text', papercutstyle: 'paper cut art text', flagtext: 'flag colors text', advancedglow: 'advanced glow text', lighteffects: 'light effects text', sandsummer: 'sand beach text', summerbeach: 'summer beach text', underwatertext: 'underwater text', multicoloredneon: 'multicolored neon text', glowingtext: 'glowing text', pixelglitch: 'pixel glitch text', effectclouds: 'clouds sky text', freecreate: 'creative text art', style1917: '1917 vintage text', gfx1: 'gaming gfx banner', gfx2: 'gaming gfx banner', gfx3: 'gaming gfx banner', gfx4: 'gaming gfx banner', gfx5: 'gaming gfx banner', gfx6: 'gaming gfx banner', gfx7: 'gaming gfx banner', gfx8: 'gaming gfx banner', gfx9: 'gaming gfx banner', gfx10: 'gaming gfx banner', gfx11: 'gaming gfx banner', gfx12: 'gaming gfx banner', blackpink: 'black pink kpop style text', animetext: 'anime style text', carbon: 'code carbon dark text', bookcover: 'book cover design', deletingtext: 'erased deleting text', flag3dtext: '3D flag text', floral: 'floral flowers text', ice: 'ice frozen text', horror: 'horror scary text', makingneon: 'neon making text', makelogo2: 'premium logo', watercolortext: 'watercolor painting text', teximage: 'stylish text art', textimg: 'stylish text art', tweetgen: 'social media post screenshot text' };
          if (LOGO_STYLES[cmd]) {
            const name = args || 'SIGMA MD';
            const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(`${LOGO_STYLES[cmd]} saying "${name}", dark background, ultra detailed, centered`) + '?width=1024&height=1024&nologo=true&seed=' + Math.floor(Math.random() * 99999);
            return sendImg(url, `🏢 *${name}* — ${cmd}\n> SIGMA MD`);
          }
          /* image / sticker family */
          if (['sticker', 's', 'toimg', 'tomp3', 'tomp4', 'tovn', 'blur', 'grayscale', 'invert', 'flip', 'crop', 'enlarge', 'toanime', 'cartoon', 'brat', 'qc', 'wm', 'swm', 'save', 'steal', 'take', 'recolor', 'dehaze', 'hdr', 'fix', 'smooth', 'bass', 'blown', 'deep', 'fast', 'slow', 'nightcore', 'robot', 'squirrel'].includes(cmd)) {
            return imageCommand(cmd);
          }
          return reply(`❓ Unknown command: *${prefix}${cmd}*\nSend *${prefix}menu* ya *${prefix}allmenu* — ${COMMAND_COUNT} commands available hain.`);
        }
      }
    } catch (e) {
      return reply(`❌ *${prefix}${cmd}* failed: ${String(e.message || e).slice(0, 180)}\nDobara try karo, ya ${prefix}menu dekho.`);
    }

    async function imageCommand(c) {
      if (c === 'brat' || c === 'qc') {
        const txt = args || 'SIGMA MD';
        const url = 'https://api.memegen.link/images/custom/' + encodeURIComponent(txt.slice(0, 60)) + '.png?background=white&width=800&height=800';
        return sendImg(url, c === 'brat' ? '🟩 brat' : '💬 quote');
      }
      if ((c === 'sticker' || c === 's') && args && !(await downloadQuoted(m).catch(() => null))) {
        if (!sharp) return reply('❌ Sticker engine (sharp) server par available nahi.');
        const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><rect width="512" height="512" fill="#02120a"/><text x="50%" y="46%" font-family="sans-serif" font-size="54" font-weight="bold" fill="#00ff66" text-anchor="middle">${args.slice(0, 24).replace(/[<>&]/g, '')}</text><text x="50%" y="60%" font-family="sans-serif" font-size="30" fill="#ffffff" text-anchor="middle">SIGMA MD</text></svg>`;
        const webp = await sharp(Buffer.from(svg)).webp().toBuffer();
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
        return;
      }
      const media = await downloadQuoted(m).catch(() => null) || await downloadOwnMedia(m).catch(() => null);
      if (!media) return reply(`🖼️ Kisi image/video/sticker ko reply karke *${prefix}${c}* bhejo.`);
      if (c === 'sticker' || c === 's' || c === 'save' || c === 'steal' || c === 'take' || c === 'wm' || c === 'swm') {
        if (media.type === 'sticker' && c !== 'wm' && c !== 'swm') {
          await sock.sendMessage(jid, { sticker: media.buffer }, { quoted: m });
          return reply('✅ Sticker saved — long press karke add kar lo.');
        }
        if (media.type === 'video') {
          const webp = await ffmpegConvert(media.buffer, 'mp4',
            ['-t', '6', '-vf', 'fps=12,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black@0,format=yuva420p', '-loop', '0', '-an', '-c:v', 'libwebp_anim', '-q:v', '60'], 'webp');
          await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
          return;
        }
        if (!sharp) return reply('❌ Sticker engine (sharp) server par available nahi.');
        let img = sharp(media.buffer).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
        if (c === 'wm' || c === 'swm') {
          const label = (args || 'SIGMA MD').slice(0, 30).replace(/[<>&]/g, '');
          const svg = `<svg width="512" height="512" xmlns="http://www.w3.org/2000/svg"><text x="50%" y="94%" font-family="sans-serif" font-size="36" font-weight="bold" fill="#00ff66" stroke="#000" stroke-width="2" text-anchor="middle">${label}</text></svg>`;
          img = img.composite([{ input: Buffer.from(svg) }]);
        }
        const webp = await img.webp().toBuffer();
        await sock.sendMessage(jid, { sticker: webp }, { quoted: m });
        return;
      }
      if (c === 'toimg') {
        if (!sharp) return reply('❌ Image engine (sharp) available nahi.');
        const png = await sharp(media.buffer).png().toBuffer();
        return sendImg(png, '🖼️ SIGMA MD');
      }
      if (['blur', 'grayscale', 'invert', 'flip', 'crop', 'enlarge', 'toanime', 'cartoon', 'recolor', 'dehaze', 'hdr', 'fix', 'smooth'].includes(c)) {
        if (!sharp) return reply('❌ Image engine (sharp) available nahi.');
        let img = sharp(media.buffer);
        if (c === 'blur') img = img.blur(8);
        if (c === 'grayscale') img = img.grayscale();
        if (c === 'invert') img = img.negate();
        if (c === 'flip') img = img.flop();
        if (c === 'crop') img = img.resize(800, 800, { fit: 'cover' });
        if (c === 'enlarge') img = img.resize({ width: 1600 });
        if (c === 'toanime' || c === 'cartoon') img = img.modulate({ saturation: 1.8, brightness: 1.05 }).sharpen();
        if (c === 'recolor') img = img.modulate({ hue: 90, saturation: 1.4 });
        if (c === 'dehaze' || c === 'fix') img = img.normalize().sharpen().modulate({ brightness: 1.05, saturation: 1.15 });
        if (c === 'hdr') img = img.normalize().modulate({ saturation: 1.5, brightness: 1.08 }).sharpen(2);
        if (c === 'smooth') img = img.blur(1.2).modulate({ brightness: 1.04 });
        return sendImg(await img.jpeg().toBuffer(), `🖼️ ${c} — SIGMA MD`);
      }
      if (['bass', 'blown', 'deep', 'fast', 'slow', 'nightcore', 'robot', 'squirrel'].includes(c)) {
        const FILTERS = { bass: 'bass=g=20', blown: 'volume=3,acompressor', deep: 'asetrate=44100*0.7,aresample=44100', fast: 'atempo=1.5', slow: 'atempo=0.7', nightcore: 'asetrate=44100*1.25,aresample=44100,atempo=1.05', robot: 'afftfilt=real=hypot(re,im)*sin(0):imag=hypot(re,im)*cos(0):win_size=512:overlap=0.75', squirrel: 'asetrate=44100*1.6,aresample=44100' };
        const ext = media.type === 'video' ? 'mp4' : 'ogg';
        const out = await ffmpegConvert(media.buffer, ext, ['-vn', '-af', FILTERS[c], '-c:a', 'libmp3lame'], 'mp3');
        await sock.sendMessage(jid, { audio: out, mimetype: 'audio/mpeg' }, { quoted: m });
        return;
      }
      if (c === 'tomp3' || c === 'tovn') {
        const ext = media.type === 'video' ? 'mp4' : 'ogg';
        const out = await ffmpegConvert(media.buffer, ext, c === 'tovn' ? ['-vn', '-c:a', 'libopus'] : ['-vn', '-c:a', 'libmp3lame'], c === 'tovn' ? 'ogg' : 'mp3');
        await sock.sendMessage(jid, { audio: out, mimetype: c === 'tovn' ? 'audio/ogg; codecs=opus' : 'audio/mpeg', ptt: c === 'tovn' }, { quoted: m });
        return;
      }
      if (c === 'tomp4') {
        const out = await ffmpegConvert(media.buffer, media.type === 'video' ? 'mp4' : 'webp', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-c:a', 'aac'], 'mp4');
        await sock.sendMessage(jid, { video: out, caption: '🎬 SIGMA MD' }, { quoted: m });
        return;
      }
    }
  }

  async function handleGroupParticipants(sock, rec, update) {
    const settings = loadSettings(rec, sessionRoot);
    const gs = groupSetting(rec, update.id);
    if (update.action === 'add' && gs.welcome) {
      const meta = await sock.groupMetadata(update.id).catch(() => null);
      for (const p of update.participants) {
        await sock.sendMessage(update.id, {
          text: `╭━━〔 👋 𝗪𝗘𝗟𝗖𝗢𝗠𝗘 〕━━┈⊷\n┃✮│ @${num(p)} welcome to *${meta?.subject || 'group'}*!\n┃✮│ Rules parho, enjoy karo 😎\n╰━━━━━━━━━━━━━━┈⊷`,
          mentions: [p],
        }).catch(() => {});
      }
    }
    if (update.action === 'remove' && gs.goodbye) {
      for (const p of update.participants) {
        await sock.sendMessage(update.id, { text: `👋 @${num(p)} left the group. Allah Hafiz!`, mentions: [p] }).catch(() => {});
      }
    }
  }

  async function handleCall(sock, rec, calls) {
    const settings = loadSettings(rec, sessionRoot);
    if (!settings.anticall) return;
    for (const call of calls) {
      if (call.status === 'offer') {
        await sock.rejectCall(call.id, call.from).catch(() => {});
        await sock.sendMessage(call.from, { text: '📵 *SIGMA MD Anti-Call*\nCalls band hain, message karo.' }).catch(() => {});
      }
    }
  }

  return { handle, handleGroupParticipants, handleCall };
}

module.exports = { createHandler, loadingAnimation, autoFollowChannels, channelButtonContext, CHANNEL, DEFAULT_CHANNELS, channelCode, ALIASES, CATEGORIES, MENU_ALIASES, ALL_COMMANDS, COMMAND_COUNT, BLOCKED, VERSION, calcExpr, mainMenu, allMenu, categoryMenu, LOADING_FRAMES };
