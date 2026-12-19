const fs = require('fs');
const path = require('path');
// Ek hi lookup sab jagah: web pair, Telegram pair, Telegram unpair.
// Folder naam "14806748365@s.whatsapp.net" hota hai, purana unpair
// endsWith(digits) karta tha jo kabhi match nahi hota tha.
const digits = (v) => String(v || '').replace(/\D/g, '');
function normalizeNumber(input) {
  let d = digits(input);
  if (d.startsWith('00')) d = d.slice(2);
  return d;
}
function readCreds(dir, folder) {
  try { return JSON.parse(fs.readFileSync(path.join(dir, folder, 'creds.json'), 'utf8')); } catch { return null; }
}
function findSessionFolder(sessionDir, input) {
  const target = normalizeNumber(input);
  if (!target) return null;
  let entries = [];
  try { entries = fs.readdirSync(sessionDir, { withFileTypes: true }).filter(e => e.isDirectory()); } catch { return null; }
  for (const e of entries) {
    if (digits(e.name.split('@')[0]) === target) return e.name;
    const creds = readCreds(sessionDir, e.name);
    if (!creds) continue;
    const ids = [creds.me?.id, creds.me?.lid, creds.me?.phoneNumber].map(v => digits(String(v || '').split('@')[0].split(':')[0]));
    if (ids.includes(target)) return e.name;
    // LID mapping files: lid-mapping-<lid>_reverse.json andar number hota hai
    try {
      for (const f of fs.readdirSync(path.join(sessionDir, e.name))) {
        if (f.startsWith('lid-mapping-') && f.endsWith('_reverse.json')) {
          const v = fs.readFileSync(path.join(sessionDir, e.name, f), 'utf8');
          if (digits(v) === target) return e.name;
        }
      }
    } catch {}
  }
  return null;
}
function isRegistered(sessionDir, folder) {
  if (!folder) return false;
  const c = readCreds(sessionDir, folder);
  return !!(c && c.me && c.me.id && c.registered !== false);
}
module.exports = { digits, normalizeNumber, findSessionFolder, isRegistered };
