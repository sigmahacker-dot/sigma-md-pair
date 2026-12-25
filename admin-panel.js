'use strict';
/**
 * SIGMA MD — Admin Panel (additive module, 2026-12-25)
 * Mounted from index.js. Does not touch any existing command or pairing flow.
 * Auth: one-time setup code (only its SHA-256 hash lives here) -> owner sets
 * his own password, stored scrypt-hashed on the persistent volume.
 * Session credentials are never read out, exported, or shown.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SETUP_CODE_HASH = 'e1f2a701791af83520070f84ac0550c99b9bcbb8a395ca40cad3ac3d03e6b32b';
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const safeEq = (a, b) => {
  const ba = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pw), salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(pw, rec) {
  if (!rec || !rec.salt || !rec.hash) return false;
  const hash = crypto.scryptSync(String(pw), rec.salt, 64).toString('hex');
  return safeEq(hash, rec.hash);
}
const maskNumber = (n) => {
  const d = String(n).replace(/\D/g, '');
  return d.length <= 4 ? '••••' : '••••••' + d.slice(-4);
};

module.exports = function mountAdminPanel(app, opts) {
  const sessionDir = opts.sessionDir;
  const rootDir = opts.rootDir || __dirname;
  const getStats = typeof opts.getStats === 'function' ? opts.getStats : () => ({ paired: 0, online: 0, totalSessions: 0 });
  // Persistent dir = parent of SESSION_DIR (/data on Railway), else local database/
  const storeDir = process.env.SESSION_DIR ? path.dirname(sessionDir) : path.join(rootDir, 'database');
  const authFile = path.join(storeDir, 'sigma-admin-auth.json');
  const settingsFile = path.join(storeDir, 'sigma-admin-settings.json');

  const readJson = (f, fallback) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } };
  const writeJson = (f, data) => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, f);
  };
  const getAuth = () => readJson(authFile, null);
  const getSettings = () => Object.assign({ announcement: '', maintenance: false }, readJson(settingsFile, {}));

  const tokens = new Map(); // sha256(token) -> expiry
  const attempts = new Map(); // ip -> {count, firstAt, lockedUntil}
  const securityLog = []; // {at, ip, event}
  const logSec = (ip, event) => { securityLog.unshift({ at: new Date().toISOString(), ip, event }); if (securityLog.length > 100) securityLog.pop(); };
  const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();

  function rateLimited(ip) {
    const a = attempts.get(ip);
    return a && a.lockedUntil && Date.now() < a.lockedUntil;
  }
  function recordFail(ip) {
    const now = Date.now();
    let a = attempts.get(ip);
    if (!a || now - a.firstAt > 10 * 60 * 1000) a = { count: 0, firstAt: now, lockedUntil: 0 };
    a.count += 1;
    if (a.count >= 5) { a.lockedUntil = now + 60 * 60 * 1000; logSec(ip, 'login locked 1h after 5 failed attempts'); }
    attempts.set(ip, a);
  }
  function issueToken() {
    const token = crypto.randomBytes(32).toString('hex');
    tokens.set(sha256(token), Date.now() + TOKEN_TTL_MS);
    return token;
  }
  function requireAdmin(req, res, next) {
    const m = /^Bearer\s+(.+)$/.exec(req.headers.authorization || '');
    if (!m) return res.status(401).json({ ok: false, error: 'Login required' });
    const exp = tokens.get(sha256(m[1]));
    if (!exp || Date.now() > exp) { tokens.delete(sha256(m[1])); return res.status(401).json({ ok: false, error: 'Session expired, login again' }); }
    next();
  }
  const jsonBody = (req, res, next) => {
    if (req.body && typeof req.body === 'object') return next();
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 262144) req.destroy(); });
    req.on('end', () => { try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = {}; } next(); });
    req.on('error', () => { req.body = {}; next(); });
  };

  function listSessions() {
    const out = [];
    try {
      for (const entry of fs.readdirSync(sessionDir, { withFileTypes: true })) {
        if (!entry.isDirectory() || !entry.name.endsWith('@s.whatsapp.net')) continue;
        const dir = path.join(sessionDir, entry.name);
        let registered = false; let mtime = null;
        try { registered = fs.existsSync(path.join(dir, 'creds.json')); } catch {}
        try { mtime = fs.statSync(dir).mtime.toISOString(); } catch {}
        const number = entry.name.replace('@s.whatsapp.net', '');
        out.push({ number, masked: maskNumber(number), registered, lastActivity: mtime });
      }
    } catch {}
    return out.sort((a, b) => String(b.lastActivity).localeCompare(String(a.lastActivity)));
  }

  // ---- pages & public ----
  app.get('/admin', (req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(path.join(rootDir, 'admin.html'));
  });
  app.get('/api/announcement', (req, res) => {
    const s = getSettings();
    res.json({ ok: true, announcement: s.maintenance ? 'SIGMA MD is under maintenance. Pairing will be back shortly.' : (s.announcement || '') });
  });

  // ---- auth ----
  app.get('/api/admin/me', (req, res) => res.json({ ok: true, setupNeeded: !getAuth() }));
  app.post('/api/admin/setup', jsonBody, (req, res) => {
    const ip = clientIp(req);
    if (getAuth()) return res.status(400).json({ ok: false, error: 'Admin already set up. Login instead.' });
    if (rateLimited(ip)) return res.status(429).json({ ok: false, error: 'Too many attempts. Try after 1 hour.' });
    const { code, password } = req.body || {};
    if (!safeEq(sha256(code || ''), SETUP_CODE_HASH)) { recordFail(ip); logSec(ip, 'wrong setup code'); return res.status(401).json({ ok: false, error: 'Wrong setup code' }); }
    if (!password || String(password).length < 8) return res.status(400).json({ ok: false, error: 'Password must be at least 8 characters' });
    writeJson(authFile, Object.assign(hashPassword(password), { createdAt: new Date().toISOString() }));
    logSec(ip, 'admin setup completed');
    res.json({ ok: true, token: issueToken() });
  });
  app.post('/api/admin/login', jsonBody, (req, res) => {
    const ip = clientIp(req);
    const auth = getAuth();
    if (!auth) return res.status(400).json({ ok: false, error: 'Admin not set up yet', setupNeeded: true });
    if (rateLimited(ip)) return res.status(429).json({ ok: false, error: 'Too many failed attempts. Locked for 1 hour.' });
    if (!verifyPassword((req.body || {}).password || '', auth)) {
      recordFail(ip); logSec(ip, 'failed login');
      return res.status(401).json({ ok: false, error: 'Wrong password' });
    }
    attempts.delete(ip);
    logSec(ip, 'login success');
    res.json({ ok: true, token: issueToken() });
  });

  // ---- protected API ----
  app.get('/api/admin/overview', requireAdmin, (req, res) => {
    const stats = getStats();
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      service: 'SIGMA MD',
      paired: stats.paired, online: stats.online, totalSessions: stats.totalSessions,
      uptimeSec: Math.floor(process.uptime()),
      memoryMB: Math.round(mem.rss / 1048576),
      node: process.version,
      sessionPersistent: !!process.env.SESSION_DIR,
      serverTime: new Date().toISOString(),
      sessions: listSessions().map(({ masked, registered, lastActivity }) => ({ masked, registered, lastActivity })),
    });
  });
  app.get('/api/admin/commands', requireAdmin, (req, res) => {
    let names = [];
    try {
      names = fs.readdirSync(path.join(rootDir, 'commands'))
        .filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '')).sort();
    } catch {}
    res.json({ ok: true, count: names.length, commands: names });
  });
  app.get('/api/admin/settings', requireAdmin, (req, res) => res.json({ ok: true, settings: getSettings() }));
  app.post('/api/admin/settings', requireAdmin, jsonBody, (req, res) => {
    const s = getSettings();
    if (typeof (req.body || {}).announcement === 'string') s.announcement = req.body.announcement.slice(0, 300);
    if (typeof (req.body || {}).maintenance === 'boolean') s.maintenance = req.body.maintenance;
    writeJson(settingsFile, s);
    res.json({ ok: true, settings: s });
  });
  app.get('/api/admin/backup', requireAdmin, (req, res) => {
    // Numbers + settings only. Session credentials are NEVER exported.
    res.set('Content-Disposition', 'attachment; filename="sigma-md-admin-backup.json"');
    res.json({
      ok: true, exportedAt: new Date().toISOString(), service: 'SIGMA MD',
      settings: getSettings(),
      pairedNumbers: listSessions().filter((s) => s.registered).map((s) => s.number),
      note: 'Session credentials are not included. Re-pair numbers after a restore.',
    });
  });
  app.post('/api/admin/restore', requireAdmin, jsonBody, (req, res) => {
    const incoming = (req.body || {}).settings;
    if (!incoming || typeof incoming !== 'object') return res.status(400).json({ ok: false, error: 'Backup file has no settings' });
    const s = getSettings();
    if (typeof incoming.announcement === 'string') s.announcement = incoming.announcement.slice(0, 300);
    if (typeof incoming.maintenance === 'boolean') s.maintenance = incoming.maintenance;
    writeJson(settingsFile, s);
    logSec(clientIp(req), 'settings restored from backup');
    res.json({ ok: true, settings: s });
  });
  app.delete('/api/admin/session/:number', requireAdmin, (req, res) => {
    const number = String(req.params.number || '').replace(/\D/g, '');
    if (!/^\d{10,15}$/.test(number)) return res.status(400).json({ ok: false, error: 'Invalid number' });
    const dir = path.join(sessionDir, number + '@s.whatsapp.net');
    if (!dir.startsWith(path.resolve(sessionDir))) return res.status(400).json({ ok: false, error: 'Invalid path' });
    if (!fs.existsSync(dir)) return res.status(404).json({ ok: false, error: 'Session not found' });
    fs.rmSync(dir, { recursive: true, force: true });
    logSec(clientIp(req), 'session removed for ' + maskNumber(number));
    res.json({ ok: true, removed: maskNumber(number) });
  });
  app.post('/api/admin/restart', requireAdmin, (req, res) => {
    logSec(clientIp(req), 'restart requested from admin panel');
    res.json({ ok: true, message: 'Restarting. Railway will bring the bot back in under a minute. Paired sessions stay saved.' });
    setTimeout(() => process.exit(0), 600);
  });
  app.post('/api/admin/change-password', requireAdmin, jsonBody, (req, res) => {
    const { current, next } = req.body || {};
    if (!verifyPassword(current || '', getAuth())) return res.status(401).json({ ok: false, error: 'Current password is wrong' });
    if (!next || String(next).length < 8) return res.status(400).json({ ok: false, error: 'New password must be at least 8 characters' });
    writeJson(authFile, Object.assign(hashPassword(next), { createdAt: new Date().toISOString() }));
    tokens.clear();
    logSec(clientIp(req), 'admin password changed, all panel sessions revoked');
    res.json({ ok: true, token: issueToken() });
  });
  app.post('/api/admin/logout-all', requireAdmin, (req, res) => {
    tokens.clear();
    logSec(clientIp(req), 'all panel sessions revoked');
    res.json({ ok: true });
  });
  app.get('/api/admin/security', requireAdmin, (req, res) => {
    res.json({
      ok: true,
      setupDone: !!getAuth(),
      activePanelSessions: tokens.size,
      antibug: 'Default ON for every paired number (.antibug on/off per number)',
      anticall: 'Available per number (.anticall on/off)',
      loginProtection: '5 wrong passwords in 10 minutes = 1 hour lock',
      log: securityLog.slice(0, 30),
    });
  });
  app.get('/api/admin/knowledge', requireAdmin, (req, res) => {
    const read = (f) => { try { return fs.readFileSync(path.join(rootDir, f), 'utf8').slice(0, 60000); } catch { return ''; } };
    res.json({ ok: true, readme: read('README.md'), roadmap: read('FEATURES_ROADMAP.md') });
  });
};
