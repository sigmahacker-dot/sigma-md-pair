'use strict';
// SIGMA REFERRAL — .reff link + .chkreff owner tracking.
// Store: SESSION_DIR/referrals.json (Railway Volume, survives redeploys)
//   codes:      { pairedNumber: 'ABC123' }   har paired number ka apna code
//   byCode:     { 'ABC123': pairedNumber }
//   referredBy: { newNumber: { referrer, code, at } }  ek number sirf ek dafa
//   pending:    { pairingNumber: { code, at } }  pair-request se connected tak
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { SESSION_DIR } = require('./session-dir');

const STORE_FILE = path.join(SESSION_DIR, 'referrals.json');
const PAIR_BASE = (process.env.PAIR_BASE_URL || 'https://sigma-md-pair-production.up.railway.app').replace(/\/$/, '');
const PENDING_TTL_MS = 2 * 60 * 60 * 1000; // pair request ke 2 ghante ke andar connect = credit
const CODE_RE = /^[A-Z0-9]{4,12}$/;

const digits = v => String(v || '').replace(/\D/g, '');

function load() {
  try {
    const d = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    return {
      codes: d.codes || {}, byCode: d.byCode || {},
      referredBy: d.referredBy || {}, pending: d.pending || {},
      names: d.names || {},
    };
  } catch {
    return { codes: {}, byCode: {}, referredBy: {}, pending: {}, names: {} };
  }
}
function save(db) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const tmp = STORE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, STORE_FILE);
}

// Har paired number ka unique short code (pehli .reff par banta hai, phir wahi rehta hai)
function codeFor(number) {
  const num = digits(number);
  if (!num) return null;
  const db = load();
  if (db.codes[num]) return db.codes[num];
  let code;
  do {
    code = crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 6);
  } while (db.byCode[code]);
  db.codes[num] = code;
  db.byCode[code] = num;
  save(db);
  return code;
}

function linkFor(number) {
  const code = codeFor(number);
  return code ? `${PAIR_BASE}/pair?ref=${code}` : null;
}

function referralsOf(number) {
  const num = digits(number);
  const db = load();
  return Object.entries(db.referredBy)
    .filter(([, v]) => v.referrer === num)
    .map(([referred, v]) => ({ number: referred, code: v.code, at: v.at }))
    .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}
const countOf = number => referralsOf(number).length;

// Pair page se ref aaya: pairing number ke saath pending rakho.
// Already-registered (purana paired) number, self-ref aur pehle se
// referred number par pending nahi lagta — farming/double count band.
function setPending(number, refCode, { alreadyRegistered = false } = {}) {
  const num = digits(number);
  const code = String(refCode || '').trim().toUpperCase();
  if (!num || !CODE_RE.test(code) || alreadyRegistered) return false;
  const db = load();
  const referrer = db.byCode[code];
  if (!referrer || referrer === num || db.referredBy[num]) return false;
  db.pending[num] = { code, at: Date.now() };
  save(db);
  return true;
}

// Pairing success (connection open) par credit. Pending ek dafa consume
// hota hai; referredBy guard se reconnect/re-pair par dobara count nahi.
function creditPending(number) {
  const num = digits(number);
  if (!num) return null;
  const db = load();
  const p = db.pending[num];
  if (!p) return null;
  delete db.pending[num];
  const referrer = db.byCode[p.code];
  if (!referrer || referrer === num || db.referredBy[num] ||
      Date.now() - Number(p.at || 0) > PENDING_TTL_MS) {
    save(db);
    return null;
  }
  db.referredBy[num] = { referrer, code: p.code, at: new Date().toISOString() };
  save(db);
  console.log(`[reff] +${num} referred by +${referrer} (${p.code})`);
  return { referrer, code: p.code };
}

// .chkreff list: saare paired numbers (disk sessions) + store ke referrers,
// har ek ke saamne referrals count, zyada se kam sorted.
function pairedNumbers() {
  const out = new Set();
  try {
    for (const entry of fs.readdirSync(SESSION_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.endsWith('@s.whatsapp.net')) continue;
      try {
        const creds = JSON.parse(fs.readFileSync(path.join(SESSION_DIR, entry.name, 'creds.json'), 'utf8'));
        if (creds.me && creds.me.id && creds.registered !== false) {
          out.add(digits(String(creds.me.id).split(':')[0]));
        }
      } catch {}
    }
  } catch {}
  return out;
}
// ---------- paired user naam (pushName) ----------
// Naam sources: pehle saved store, phir live socket user.name,
// phir session creds.json me.name. Jo mile store mein persist ho jata hai
// taake offline honay par bhi .chkreff mein naam show ho.
function rememberName(number, name) {
  const num = digits(number);
  const clean = String(name || '').trim().slice(0, 60);
  if (!num || !clean) return null;
  const db = load();
  if (db.names[num] !== clean) { db.names[num] = clean; save(db); }
  return clean;
}
function nameFor(number) {
  const num = digits(number);
  if (!num) return null;
  const db = load();
  if (db.names[num]) return db.names[num];
  // live paired socket
  try {
    if (global.rentbotTracker instanceof Map) {
      for (const [key, tracker] of global.rentbotTracker.entries()) {
        if (digits(key) !== num) continue;
        const n = tracker?.connection?.user?.name;
        if (n) return rememberName(num, n);
      }
    }
  } catch {}
  // session creds
  try {
    const creds = JSON.parse(fs.readFileSync(
      path.join(SESSION_DIR, `${num}@s.whatsapp.net`, 'creds.json'), 'utf8'));
    const n = creds.me?.name || creds.me?.pushName;
    if (n) return rememberName(num, n);
  } catch {}
  return null;
}

function leaderboard() {
  const db = load();
  const nums = pairedNumbers();
  for (const n of Object.keys(db.codes)) nums.add(n);
  const counts = {};
  for (const v of Object.values(db.referredBy)) counts[v.referrer] = (counts[v.referrer] || 0) + 1;
  return [...nums]
    .filter(Boolean)
    .map(number => ({ number, name: nameFor(number), code: db.codes[number] || null, count: counts[number] || 0 }))
    .sort((a, b) => b.count - a.count || a.number.localeCompare(b.number));
}

module.exports = {
  codeFor, linkFor, referralsOf, countOf, setPending, creditPending,
  leaderboard, pairedNumbers, rememberName, nameFor, STORE_FILE, PAIR_BASE, _load: load,
};
