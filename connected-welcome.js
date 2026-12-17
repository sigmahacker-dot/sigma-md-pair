'use strict';
// Persist which paired numbers already received the SIGMA MD BOT CONNECTED
// welcome, so redeploys/reconnects do not resend it. Store lives on the
// Railway Volume (SESSION_DIR) and survives restarts.
const fs = require('fs');
const path = require('path');
const { SESSION_DIR } = require('./session-dir');

const STORE_FILE = path.join(SESSION_DIR, 'connected-welcome.json');

function readStore() {
  try {
    const data = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch (_) {
    return {};
  }
}

function writeStore(data) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  const tmp = STORE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, STORE_FILE);
}

function key(number) {
  return String(number || '').replace(/[^0-9]/g, '');
}

function hasWelcome(number) {
  return !!readStore()[key(number)];
}

function markWelcome(number) {
  const data = readStore();
  data[key(number)] = new Date().toISOString();
  writeStore(data);
}

function clearWelcome(number) {
  const data = readStore();
  if (data[key(number)]) {
    delete data[key(number)];
    writeStore(data);
  }
}

module.exports = { hasWelcome, markWelcome, clearWelcome, STORE_FILE };
