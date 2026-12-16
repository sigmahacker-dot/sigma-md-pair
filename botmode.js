'use strict'
// ═══════════════════════════════════════════════════════════
// SIGMA MD — Private / Public mode, PER PAIRED NUMBER
//
// Har paired user ka apna mode hai: jis ne pair kiya, sirf usi ki
// marzi — .private kare to us ke number par sirf wohi khud (paired
// number) commands chala sakta hai, Main Owner/Admin ke doosre
// numbers bhi nahi; .public kare to sab.
//
// Pehle ye ek hi global file (allfunc/botmode.txt) thi jo:
//   1. saare paired users SHARE karte thay — ek ka .public sab ko
//      public kar deta tha, doosre ka .private sab ko private;
//   2. ephemeral disk par thi — har redeploy par wipe, mode public
//      par wapas;
//   3. pair.js har connect/reconnect par bad.public = true kar deta
//      tha, to .private thodi der baad khud public ho jata tha.
//
// Ab mode botmode.json mein SESSION_DIR (Railway Volume
// /data/sessions) par per-number save hota hai:
//   { "1480xxxxxxx": "private", "923xxxxxxxxx": "public" }
// Jo number list mein nahi, us ka default mode public hai.
// Purani global botmode.txt migrate NAHI hoti — woh kis number ki
// thi ye pata hi nahi, is liye deploy ke baad har paired user ek
// dafa apna mode set kare, phir woh hamesha yaad rahega.
// ═══════════════════════════════════════════════════════════
const fs = require('fs')
const path = require('path')
const { SESSION_DIR } = require('./session-dir')
const { normalizeNumber } = require('./roles')

const BOTMODE_FILE = process.env.BOTMODE_FILE
  ? path.resolve(process.env.BOTMODE_FILE)
  : path.join(SESSION_DIR, 'botmode.json')

let cache = null
let cacheMtimeMs = -1

function sanitize(data) {
  const out = {}
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data)) {
      const num = normalizeNumber(k)
      if (num && (v === 'private' || v === 'public')) out[num] = v
    }
  }
  return out
}

function loadBotModes() {
  try {
    const stat = fs.statSync(BOTMODE_FILE)
    if (cache && stat.mtimeMs === cacheMtimeMs) return cache
    cache = sanitize(JSON.parse(fs.readFileSync(BOTMODE_FILE, 'utf8')))
    cacheMtimeMs = stat.mtimeMs
  } catch {
    if (!cache) cache = {}
    cacheMtimeMs = -1
  }
  return cache
}

// 'private' | 'public' — default public for numbers never set.
function getBotMode(number) {
  const num = normalizeNumber(number)
  if (!num) return 'public'
  return loadBotModes()[num] === 'private' ? 'private' : 'public'
}

function isPublicMode(number) {
  return getBotMode(number) === 'public'
}

function setBotMode(number, mode) {
  const num = normalizeNumber(number)
  const cleanMode = mode === 'private' ? 'private' : 'public'
  if (!num) return cleanMode
  const modes = { ...loadBotModes(), [num]: cleanMode }
  fs.mkdirSync(path.dirname(BOTMODE_FILE), { recursive: true })
  const tmp = BOTMODE_FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(modes, null, 2))
  fs.renameSync(tmp, BOTMODE_FILE)
  cache = modes
  try { cacheMtimeMs = fs.statSync(BOTMODE_FILE).mtimeMs } catch { cacheMtimeMs = -1 }
  return cleanMode
}

module.exports = { BOTMODE_FILE, loadBotModes, getBotMode, isPublicMode, setBotMode }
