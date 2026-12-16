const fs = require('fs');
const path = require('path');
const { SESSION_DIR, ensureSessionDir } = require('./session-dir');

// Group settings (welcome/goodbye on-off, antilink, warns, ...) must live
// on the Railway Volume (SESSION_DIR). The old './setting.json' was in the
// ephemeral container filesystem, so every redeploy wiped them — welcome
// turned itself back to default and on/off never stuck.
const SETTINGS_PATH = path.join(SESSION_DIR, 'group-settings.json');
const LEGACY_PATH = path.join(__dirname, 'setting.json');

let settings = {};
try {
  ensureSessionDir();
  if (fs.existsSync(SETTINGS_PATH)) {
    settings = JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8') || '{}');
  } else if (fs.existsSync(LEGACY_PATH)) {
    // One-time migration of whatever the old ephemeral file still holds
    try { settings = JSON.parse(fs.readFileSync(LEGACY_PATH, 'utf8') || '{}'); } catch { settings = {}; }
    saveSettings();
  }
} catch (e) {
  console.error('Failed to load group settings', e);
  settings = {};
}

function saveSettings() {
  try {
    ensureSessionDir();
    const tmp = SETTINGS_PATH + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, SETTINGS_PATH);
  } catch (e) {
    console.error('Failed to save group settings', e.message);
  }
}

/**
 * Get a setting for a user, group, or bot.
 * @param {string} jid - User JID, group JID, or 'bot' for global bot settings
 * @param {string} key - Setting key
 * @param {*} defaultValue - Default value if key doesn't exist
 */
function getSetting(jid, key, defaultValue = false) {
  if (!settings[jid]) return defaultValue;
  return settings[jid][key] !== undefined ? settings[jid][key] : defaultValue;
}

/**
 * Set a setting for a user, group, or bot.
 * @param {string} jid - User JID, group JID, or 'bot' for global bot settings
 * @param {string} key - Setting key
 * @param {*} value - Value to save
 */
function setSetting(jid, key, value) {
  if (!settings[jid]) settings[jid] = {};
  settings[jid][key] = value;
  saveSettings();
}

module.exports = { getSetting, setSetting };
