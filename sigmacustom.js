'use strict';
// SIGMA CUSTOM — safe plugin folder + .addcmdsigma custom commands.
// Plugins: commands/*.js files with a `// SIGMA-PLUGIN` marker exporting
// { name, aliases?, handler(ctx) }. Legacy files without the marker are
// never required. Hooked in drenox default case, so existing commands
// always win. Custom commands are text/media only — no code execution.
const fs = require('fs');
const path = require('path');
const { SESSION_DIR } = require('./session-dir');

const STORE_FILE = path.join(SESSION_DIR, 'custom-commands.json');
const MEDIA_DIR = path.join(SESSION_DIR, 'custom-media');
const NAME_RE = /^[a-z0-9_-]{1,30}$/;

// ---------- existing command names (cannot be shadowed) ----------
let existingCache = null;
function existingNames() {
  if (existingCache) return existingCache;
  const set = new Set(['addcmdsigma', 'delcmdsigma', 'listcmdsigma', 'pluginsigma']);
  try {
    const src = fs.readFileSync(path.join(__dirname, 'drenox.js'), 'utf8');
    for (const m of src.matchAll(/case\s+'([a-z0-9_-]+)'/gi)) set.add(m[1].toLowerCase());
  } catch {}
  for (const f of ['sigmafun.js', 'sigmaextra.js', 'sigmapro.js', 'sigmamts.js']) {
    try {
      const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
      const arr = src.match(/COMMANDS\s*=\s*\[([^\]]+)\]/);
      if (arr) for (const m of arr[1].matchAll(/'([a-z0-9_-]+)'/gi)) set.add(m[1].toLowerCase());
    } catch {}
  }
  existingCache = set;
  return set;
}

// ---------- plugin loader ----------
let plugins = null;
function loadPlugins() {
  if (plugins) return plugins;
  plugins = new Map();
  const dir = path.join(__dirname, 'commands');
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.js')); } catch {}
  for (const file of files) {
    try {
      const full = path.join(dir, file);
      const head = fs.readFileSync(full, 'utf8').slice(0, 2000);
      if (!head.includes('SIGMA-PLUGIN')) continue; // legacy file, skip
      const mod = require(full);
      const name = String(mod.name || '').toLowerCase();
      if (!NAME_RE.test(name) || typeof mod.handler !== 'function') {
        console.error(`[plugin] ${file}: invalid export, skipped`); continue;
      }
      if (existingNames().has(name)) {
        console.error(`[plugin] ${file}: .${name} already exists, existing command wins`); continue;
      }
      plugins.set(name, mod);
      for (const a of (mod.aliases || [])) {
        const alias = String(a).toLowerCase();
        if (NAME_RE.test(alias) && !existingNames().has(alias) && !plugins.has(alias)) plugins.set(alias, mod);
      }
      console.log(`[plugin] loaded .${name} from commands/${file}`);
    } catch (e) {
      console.error(`[plugin] ${file} failed to load: ${e.message}`);
    }
  }
  return plugins;
}

// ---------- custom command store ----------
function loadStore() {
  try { return JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')); } catch { return {}; }
}
function saveStore(store) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const tmp = STORE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, STORE_FILE);
}
const pick = a => a[Math.floor(Math.random() * a.length)];

function mediaTypeOf(quoted) {
  const t = String(quoted?.mtype || quoted?.type || '');
  if (/image/i.test(t)) return 'image';
  if (/video/i.test(t)) return 'video';
  if (/audio/i.test(t)) return 'audio';
  if (/sticker/i.test(t)) return 'sticker';
  const msg = quoted?.message || {};
  if (msg.imageMessage) return 'image';
  if (msg.videoMessage) return 'video';
  if (msg.audioMessage) return 'audio';
  if (msg.stickerMessage) return 'sticker';
  return null;
}
const EXT = { image: 'jpg', video: 'mp4', audio: 'ogg', sticker: 'webp' };

async function handle(ctx) {
  const { bad, m, from, command, text, prefix, isCreator } = ctx;
  const reply = t => bad.sendMessage(from, { text: t }, { quoted: m });
  const store = loadStore();

  if (command === 'addcmdsigma' || command === 'delcmdsigma' || command === 'listcmdsigma') {
    if (!isCreator) { await reply('🔒 Sirf owner custom command bana sakta hai.'); return true; }
    if (command === 'listcmdsigma') {
      const names = Object.keys(store);
      const plug = [...new Set([...loadPlugins().values()].map(p => p.name))];
      await reply(
        `📋 *SIGMA CUSTOM COMMANDS*\n\n` +
        `Custom (${names.length}): ${names.length ? names.map(n => prefix + n).join(', ') : 'koi nahi'}\n` +
        `Plugins (${plug.length}): ${plug.length ? plug.map(n => prefix + n).join(', ') : 'koi nahi'}\n\n` +
        `Add: ${prefix}addcmdsigma .name text yahan\n` +
        `Media: photo/video par reply karke ${prefix}addcmdsigma .name\n` +
        `Delete: ${prefix}delcmdsigma .name`);
      return true;
    }
    const parts = String(text || '').trim().split(/\s+/);
    const name = (parts[0] || '').replace(/^\./, '').toLowerCase();
    if (!NAME_RE.test(name)) {
      await reply(`❌ Naam sahi likho.\nExample: ${prefix}addcmdsigma .viral Assalam o Alaikum!`);
      return true;
    }
    if (command === 'delcmdsigma') {
      if (!store[name]) { await reply(`❌ ${prefix}${name} custom command nahi hai.`); return true; }
      if (store[name].file) try { fs.unlinkSync(path.join(MEDIA_DIR, store[name].file)); } catch {}
      delete store[name]; saveStore(store);
      await reply(`🗑️ ${prefix}${name} delete ho gaya.`);
      return true;
    }
    // addcmdsigma
    if (existingNames().has(name) || loadPlugins().has(name)) {
      await reply(`❌ ${prefix}${name} pehle se bot ki command hai, is naam par custom nahi ban sakta.`);
      return true;
    }
    const rest = String(text || '').trim().slice(parts[0].length).trim();
    const quoted = m.quoted;
    const mtype = quoted ? mediaTypeOf(quoted) : null;
    if (mtype && !rest) {
      try {
        const buf = await bad.downloadMediaMessage(quoted);
        if (!buf || !buf.length) throw new Error('empty media');
        fs.mkdirSync(MEDIA_DIR, { recursive: true });
        const file = `${name}.${EXT[mtype]}`;
        fs.writeFileSync(path.join(MEDIA_DIR, file), buf);
        store[name] = { type: mtype, file };
        saveStore(store);
        await reply(`✅ ${prefix}${name} save ho gaya (${mtype}). Ab ${prefix}${name} likho, yehi ${mtype} reply hoga.`);
      } catch (e) {
        await reply(`❌ Media save nahi hua: ${e.message}`);
      }
      return true;
    }
    if (!rest) {
      await reply(`❌ Text likho ya media par reply karo.\nExample: ${prefix}addcmdsigma .viral Hello doston!\nRandom lines: ${prefix}addcmdsigma .viral Pehli line | Dusri line | Teesri line`);
      return true;
    }
    store[name] = { type: 'text', text: rest };
    saveStore(store);
    await reply(`✅ ${prefix}${name} save ho gaya. Ab ${prefix}${name} likho, reply mil jayega.`);
    return true;
  }

  // custom command run
  if (store[command]) {
    const c = store[command];
    try {
      if (c.type === 'text') {
        const lines = c.text.split('|').map(s => s.trim()).filter(Boolean);
        await reply(pick(lines.length ? lines : [c.text]));
      } else {
        const buf = fs.readFileSync(path.join(MEDIA_DIR, c.file));
        const payload = c.type === 'audio'
          ? { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true }
          : { [c.type]: buf };
        await bad.sendMessage(from, payload, { quoted: m });
      }
    } catch (e) {
      console.error('[custom]', command, e.message);
      await reply('❌ Custom command chal nahi saka.');
    }
    return true;
  }

  // plugin run
  const plugin = loadPlugins().get(command);
  if (plugin) {
    try { await plugin.handler(ctx); }
    catch (e) {
      console.error('[plugin]', command, e.message);
      try { await reply('❌ Plugin command mein error aa gaya.'); } catch {}
    }
    return true;
  }
  return false;
}

module.exports = { handle, loadPlugins, existingNames, _store: { loadStore, saveStore, STORE_FILE, MEDIA_DIR } };
