const fs = require('fs');
const path = require('path');
const { SESSION_DIR, ensureSessionDir } = require('./session-dir');

// Auto-follow list must live on the Volume (SESSION_DIR), not ./allfunc:
// the old file was ephemeral AND pair.js never loaded it because
// setting/config.js had already set global.autoFollowChannels to the
// 3 defaults — every .addch addition vanished on restart/redeploy.
const FILE = path.join(SESSION_DIR, 'followedChannels.json');
const LEGACY_FILE = path.join(__dirname, 'allfunc', 'followedChannels.json');
const DEFAULTS = [
  '0029VbE0bx5BKfhvceuZrE1I',
  '0029Vb8pZZq0wajvQilzCJ3s',
  '0029Vb93GjN9WtC3I4lIzQ24',
];

function normalize(value) {
  if (typeof value !== 'string') return null;
  let c = value.trim().split('?')[0].replace(/\/+$/, '');
  if (c.includes('whatsapp.com/channel/')) c = c.split('whatsapp.com/channel/')[1];
  c = c.split('/')[0].trim();
  return c || null;
}

function readList(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const values = Array.isArray(data) ? data : [];
    const flat = values.length === 1 && typeof values[0] === 'string' && values[0].includes(',')
      ? values[0].split(',') : values;
    return flat.map(normalize).filter(Boolean);
  } catch { return []; }
}

function load() {
  // Once the Volume file exists it is the truth (so .remch of a default
  // channel sticks); before that, migrate defaults + legacy additions.
  const merged = fs.existsSync(FILE)
    ? [...new Set(readList(FILE))]
    : [...new Set([...DEFAULTS, ...readList(LEGACY_FILE)])];
  global.autoFollowChannels = merged;
  return merged;
}

function save(channels) {
  const clean = [...new Set((channels || []).map(normalize).filter(Boolean))];
  try {
    ensureSessionDir();
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(clean, null, 2));
    fs.renameSync(tmp, FILE);
  } catch (e) {
    console.log('⚠️ autofollow save failed:', e.message);
  }
  global.autoFollowChannels = clean;
  return clean;
}

// Consent store (MTS channelcmds se addition): default ON (pair = official
// channels auto-follow), .autofollow off se band, off par unfollow.
// Persistent SESSION_DIR mein, per paired number.
const CONSENT_FILE = path.join(SESSION_DIR, 'autofollow-consent.json');
function loadConsent() {
  try { const d = JSON.parse(fs.readFileSync(CONSENT_FILE, 'utf8')); return d && typeof d === 'object' ? d : {}; }
  catch { return {}; }
}
function isEnabled(number) {
  const c = loadConsent();
  return c[String(number).replace(/[^0-9]/g, '')] !== false;
}
function setEnabled(number, on) {
  const c = loadConsent();
  c[String(number).replace(/[^0-9]/g, '')] = !!on;
  try {
    ensureSessionDir();
    const tmp = CONSENT_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(c, null, 2));
    fs.renameSync(tmp, CONSENT_FILE);
  } catch (e) { console.log('autofollow consent save failed:', e.message); }
  return !!on;
}

module.exports = { load, save, normalize, DEFAULTS, FILE, isEnabled, setEnabled, CONSENT_FILE };
