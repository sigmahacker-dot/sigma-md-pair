'use strict';
/**
 * SIGMA MD log guard.
 * libsignal prints full session entries (keys included) to the console when
 * closing a session, and those lines end up in Railway deploy logs. Drop
 * those dumps before they reach stdout. Nothing else is changed: normal
 * bot logs pass through untouched, and no command behaviour is affected.
 */
const SESSION_DUMP_MARKERS = [
  'Closing session',
  'SessionEntry',
  'registrationId',
  'currentRatchet',
  'indexInfo',
];

function isSessionDump(args) {
  for (const arg of args) {
    const text = typeof arg === 'string' ? arg : '';
    if (text && SESSION_DUMP_MARKERS.some((marker) => text.includes(marker))) {
      return true;
    }
    if (arg && typeof arg === 'object') {
      const keys = Object.keys(arg);
      if (keys.includes('registrationId') && keys.includes('currentRatchet')) {
        return true;
      }
    }
  }
  return false;
}

for (const method of ['log', 'info', 'warn', 'error']) {
  const original = console[method].bind(console);
  console[method] = (...args) => {
    if (isSessionDump(args)) return;
    original(...args);
  };
}

module.exports = { isSessionDump };
