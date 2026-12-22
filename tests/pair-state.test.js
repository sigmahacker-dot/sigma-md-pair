// State tests: single-socket pairing, same-code return, loop stop.
// Run: node tests/pair-state.test.js
const assert = require('assert');
const ps = require('../pair-state');

const now = 1_000_000;
const sockA = { id: 'A' };
const sockB = { id: 'B' };

// Dusri request ko wohi live code mile (guard return na roke)
{
  const t = { connection: sockA };
  ps.storeCode(t, 'ABCD-1234', sockA, now);
  const live = ps.currentCode(t, now + 30_000);
  assert.strictEqual(live.code, 'ABCD-1234');
  assert.strictEqual(live.expiresIn, 120);
  // Code live hai to naya issue nahi, chahe request aaye
  t._codeRequested = true;
  assert.strictEqual(ps.shouldRequestCode(t, now + 30_000), false);
}

// Socket badal jaye to purana code stale (WhatsApp reject karta hai)
{
  const t = { connection: sockA };
  ps.storeCode(t, 'ABCD-1234', sockA, now);
  t.connection = sockB;
  assert.strictEqual(ps.currentCode(t, now + 1000), null);
  // Explicit request par naye socket par fresh code issue ho sakta hai
  t._codeRequested = true;
  assert.strictEqual(ps.shouldRequestCode(t, now + 1000), true);
}

// Expired code wapas nahi milta
{
  const t = { connection: sockA };
  ps.storeCode(t, 'ABCD-1234', sockA, now);
  assert.strictEqual(ps.currentCode(t, now + ps.CODE_TTL_MS + 1), null);
}

// Auto re-issue band: bina explicit request ke code issue nahi hota,
// chahe purana expire ho gaya ho (reconnect loop wala case)
{
  const t = { connection: sockA, _codeRequested: false };
  ps.storeCode(t, 'ABCD-1234', sockA, now);
  assert.strictEqual(ps.shouldRequestCode(t, now + ps.CODE_TTL_MS + 60_000), false);
  const t2 = { connection: sockA };
  assert.strictEqual(ps.shouldRequestCode(t2, now), false);
}

// 401 loop: backoff barhta hai, max failures par ruk jata hai
{
  assert.strictEqual(ps.pairingBackoffMs(1), 3000);
  assert.strictEqual(ps.pairingBackoffMs(2), 6000);
  assert.strictEqual(ps.pairingBackoffMs(3), 12000);
  assert.strictEqual(ps.pairingBackoffMs(10), 60000);
  const t = { _pairFailures: 0 };
  for (let i = 0; i < ps.MAX_PAIR_FAILURES - 1; i++) {
    t._pairFailures++;
    assert.strictEqual(ps.shouldStopPairing(t), false);
  }
  t._pairFailures++;
  assert.strictEqual(ps.shouldStopPairing(t), true);
}

// Force re-pair race fix barqarar: pairing mein 401/watchdog clean nahi,
// window ke baad registered clean hota hai, purana socket stale hai
{
  const t = { connection: sockB };
  ps.markPairing(t, now);
  assert.strictEqual(ps.shouldCleanupOn401(t, true, now + 1000), false);
  assert.strictEqual(ps.watchdogShouldClean(t, true, false, now + 1000), false);
  assert.strictEqual(ps.shouldCleanupOn401(t, true, now + ps.PAIRING_WINDOW_MS + 1), true);
  assert.strictEqual(ps.isStaleSocket(t, sockA), true);
  assert.strictEqual(ps.isStaleSocket(t, sockB), false);
}

// clearPairing sab reset karta hai (open / stop ke baad)
{
  const t = { connection: sockA, _pairFailures: 5, _pairStopped: true };
  ps.storeCode(t, 'ABCD-1234', sockA, now);
  ps.clearPairing(t);
  assert.strictEqual(ps.currentCode(t, now), null);
  assert.strictEqual(t._pairFailures, 0);
  assert.strictEqual(t._codeRequested, false);
}

// Akela 401 session delete nahi karega, lagataar 401s par hi cleanup
{
  assert.strictEqual(ps.shouldCleanupAfter401s(1), false);
  assert.strictEqual(ps.shouldCleanupAfter401s(2), false);
  assert.strictEqual(ps.shouldCleanupAfter401s(3), true);
}

console.log('pair-state tests: ALL PASS');
