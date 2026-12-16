const fs = require('fs');
const path = require('path');

// Single source of truth for WhatsApp session storage.
// Railway: set SESSION_DIR=/data/sessions with a Volume mounted at /data,
// so paired sessions survive redeploys. Locally it falls back to the
// original kingbadboitimewisher/pairing folder.
const SESSION_DIR = process.env.SESSION_DIR
  ? path.resolve(process.env.SESSION_DIR)
  : path.join(__dirname, 'kingbadboitimewisher', 'pairing');

function ensureSessionDir() {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  return SESSION_DIR;
}

function sessionPathFor(id) {
  return path.join(SESSION_DIR, String(id));
}

const PAIRING_FILE = path.join(SESSION_DIR, 'pairing.json');

module.exports = { SESSION_DIR, PAIRING_DIR: SESSION_DIR, PAIRING_FILE, ensureSessionDir, sessionPathFor };
