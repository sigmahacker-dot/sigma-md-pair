'use strict'
// ═══════════════════════════════════════════════════════════
// SIGMA MD — Admin / Pro role system
//
// Hierarchy:  Main Owner  >  Bot Admin  >  Pro  >  User
//   • Main Owner : numbers from env OWNER_NUMBERS (comma separated,
//                  country code, e.g. OWNER_NUMBERS=1480xxxxxxx,923xx...)
//                  plus the two long-standing default numbers in drenox.js.
//                  Only Main Owner can .addadmin / .removeadmin.
//   • Bot Admin  : added with .addadmin — full bot access + pro features,
//                  can .addpro / .removepro, cannot create/remove admins.
//   • Pro        : added with .addpro — pro/premium features unlocked.
//
// Admin/Pro lists live in roles.json inside SESSION_DIR (Railway Volume
// /data/sessions), so they survive redeploys — unlike allfunc/*.json
// which is wiped with the container. No personal number is hardcoded
// here; the +1 owner number comes only from the OWNER_NUMBERS env var.
// ═══════════════════════════════════════════════════════════
const fs = require('fs')
const path = require('path')
const { SESSION_DIR } = require('./session-dir')

const ROLES_FILE = process.env.ROLES_FILE
  ? path.resolve(process.env.ROLES_FILE)
  : path.join(SESSION_DIR, 'roles.json')

// "1xxxxxxxxxx", "+1 xxx-xxx-xxxx", "923xx@s.whatsapp.net", "03xx..." (PK)
// all normalize to plain international digits. LIDs cannot be mapped to a
// phone number, so they return '' — callers must use the *Alt phone JID.
function normalizeNumber(input) {
  if (input == null) return ''
  let s = String(input).trim()
  if (!s) return ''
  if (s.includes('@lid')) return ''
  s = s.split('@')[0].split(':')[0]
  let digits = s.replace(/[^0-9]/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  // Local Pakistani format 03xxxxxxxxx -> 923xxxxxxxxx
  if (/^03\d{9}$/.test(digits)) digits = '92' + digits.slice(1)
  if (digits.length < 7 || digits.length > 15) return ''
  if (/^(\d)\1+$/.test(digits)) return ''
  return digits
}

function parseNumberList(raw) {
  if (!raw) return []
  const parts = Array.isArray(raw) ? raw : String(raw).split(/[,;]+/)
  return [...new Set(parts.map(normalizeNumber).filter(Boolean))]
}

// Main-owner numbers from the environment (never hardcoded).
function getEnvOwners(env = process.env) {
  return parseNumberList(
    [env.OWNER_NUMBERS, env.OWNER_NUMBER, env.BOT_OWNER_NUMBERS]
      .filter(Boolean)
      .join(',')
  )
}

function sanitizeRoles(data) {
  const clean = (v) => parseNumberList(Array.isArray(v) ? v.join(',') : v)
  return {
    admins: clean(data && data.admins),
    pro: clean(data && data.pro)
  }
}

// One-time seed: old premium.json entries keep their Pro access.
// Old owner.json is deliberately NOT migrated — it contained numbers
// added by whoever was paired last, so it cannot be trusted for admin.
function seedFromLegacyPremium() {
  try {
    const legacy = JSON.parse(
      fs.readFileSync(path.join(__dirname, 'allfunc', 'premium.json'), 'utf8')
    )
    return { admins: [], pro: parseNumberList([].concat(legacy).join(',')) }
  } catch {
    return { admins: [], pro: [] }
  }
}

function loadRoles() {
  try {
    if (fs.existsSync(ROLES_FILE)) {
      return sanitizeRoles(JSON.parse(fs.readFileSync(ROLES_FILE, 'utf8')))
    }
  } catch (e) {
    console.error('roles.json load error:', e.message)
  }
  const seeded = seedFromLegacyPremium()
  saveRoles(seeded)
  return seeded
}

function saveRoles(roles) {
  const clean = sanitizeRoles(roles)
  fs.mkdirSync(path.dirname(ROLES_FILE), { recursive: true })
  const tmp = ROLES_FILE + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(clean, null, 2))
  fs.renameSync(tmp, ROLES_FILE)
  return clean
}

// role: 'admins' | 'pro'. Returns { roles, added:[], already:[] }
function addToRole(role, numbers) {
  const roles = loadRoles()
  const added = []
  const already = []
  for (const n of parseNumberList(numbers)) {
    if (roles[role].includes(n)) already.push(n)
    else { roles[role].push(n); added.push(n) }
  }
  if (added.length) saveRoles(roles)
  return { roles: loadRoles(), added, already }
}

function removeFromRole(role, numbers) {
  const roles = loadRoles()
  const removed = []
  const notFound = []
  for (const n of parseNumberList(numbers)) {
    const i = roles[role].indexOf(n)
    if (i === -1) notFound.push(n)
    else { roles[role].splice(i, 1); removed.push(n) }
  }
  if (removed.length) saveRoles(roles)
  return { roles: loadRoles(), removed, notFound }
}

// candidates: every phone-number form the sender may arrive as
// (sender number + participantAlt/remoteJidAlt for LID senders)
function roleOf(candidates, mainOwners = []) {
  const nums = parseNumberList(candidates)
  if (!nums.length) return null
  if (nums.some(n => mainOwners.includes(n))) return 'main'
  const roles = loadRoles()
  if (nums.some(n => roles.admins.includes(n))) return 'admin'
  if (nums.some(n => roles.pro.includes(n))) return 'pro'
  return null
}

module.exports = {
  ROLES_FILE,
  normalizeNumber,
  parseNumberList,
  getEnvOwners,
  loadRoles,
  saveRoles,
  addToRole,
  removeFromRole,
  roleOf
}
