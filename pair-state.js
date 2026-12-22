// Pure pairing-state decisions, shared by pair.js and index.js watchdog.
// Kept side-effect free so the force re-pair race can be state-tested.
const PAIRING_WINDOW_MS = 3 * 60 * 1000; // pair code life (~150s) + margin
const CODE_TTL_MS = 150 * 1000; // WhatsApp pair code validity
const MAX_PAIR_FAILURES = 5; // pairing reconnect attempts before giving up

function markPairing(tracker, now = Date.now()) {
  if (!tracker) return tracker;
  tracker._pairingInProgress = true;
  tracker._pairingUntil = now + PAIRING_WINDOW_MS;
  return tracker;
}
function clearPairing(tracker) {
  if (!tracker) return tracker;
  tracker._pairingInProgress = false;
  tracker._pairingUntil = 0;
  tracker._codeIssuedAt = 0;
  tracker._pairCode = null;
  tracker._codeExpiresAt = 0;
  tracker._codeSocket = null;
  tracker._codeRequested = false;
  tracker._pairFailures = 0;
  tracker._pairStopped = false;
  return tracker;
}
function isPairingInProgress(tracker, now = Date.now()) {
  return !!(tracker && tracker._pairingInProgress && now < (tracker._pairingUntil || 0));
}
// A close event from a socket that is no longer the tracker's current
// socket is stale (e.g. the old socket's 401 arriving after force
// re-pair already created a fresh session). It must never clean up,
// reconnect, or otherwise touch the new session.
function isStaleSocket(tracker, sock) {
  return !tracker || !sock || tracker.connection !== sock;
}
// 401 loggedOut: clean the session ONLY on a confirmed logout of a
// registered session that is not mid-pairing. During pairing (code
// issued, waiting for the user / 515 restart) 401 is part of the
// handshake churn — reconnect the SAME session, never delete it.
function shouldCleanupOn401(tracker, registered, now = Date.now()) {
  if (isPairingInProgress(tracker, now)) return false;
  if (!registered) return false;
  return true;
}
// Watchdog ("registered never connected") must not kill a session
// while pairing is in progress, even if creds already look registered
// (me.id is set before the 515 restart completes the pairing).
function watchdogShouldClean(tracker, registered, liveLinked, now = Date.now()) {
  if (liveLinked) return false;
  if (isPairingInProgress(tracker, now)) return false;
  return !!registered;
}
// The live code for this number, if any. A code is only live while it
// is unexpired AND the socket it was issued on is still the current
// socket — a replacement socket invalidates the old code (WhatsApp
// then rejects it as a wrong number/code). A second request (web or
// Telegram) must get THIS code back, never a new socket.
function currentCode(tracker, now = Date.now()) {
  if (!tracker || !tracker._pairCode) return null;
  if (now >= (tracker._codeExpiresAt || 0)) return null;
  if (!tracker.connection || tracker._codeSocket !== tracker.connection) return null;
  return {
    code: tracker._pairCode,
    expiresIn: Math.max(1, Math.round(((tracker._codeExpiresAt || 0) - now) / 1000)),
  };
}
function storeCode(tracker, code, sock, now = Date.now()) {
  if (!tracker) return tracker;
  tracker._pairCode = code;
  tracker._codeIssuedAt = now;
  tracker._codeExpiresAt = now + CODE_TTL_MS;
  tracker._codeSocket = sock || null;
  tracker._codeRequested = false;
  markPairing(tracker, now);
  return tracker;
}
// Issue a code ONLY for an explicit user request that has not been
// fulfilled yet. Reconnects must never auto re-issue: codes issued
// with nobody asking never reach the user and each new connection
// invalidates the code the user is typing. If a live code already
// exists on this socket, return it instead of issuing another.
function shouldRequestCode(tracker, now = Date.now()) {
  if (!tracker || !tracker._codeRequested) return false;
  return !currentCode(tracker, now);
}
// Pairing close loop guard: count failures (515 restart excluded by
// caller), back off exponentially, stop after MAX_PAIR_FAILURES.
function pairingBackoffMs(failures) {
  const n = Math.max(1, failures || 1);
  return Math.min(60000, 3000 * Math.pow(2, n - 1));
}
// Ek akela 401 registered session delete karne ke liye kaafi nahi:
// deploy overlap / conflict / network churn par bhi 401 aa sakta hai
// aur creds aksar phir bhi valid hote hain. Sirf lagataar 401s
// (asal phone-logout) par hi session saaf karo.
const MAX_401_BEFORE_CLEANUP = 3;
function shouldCleanupAfter401s(count) {
  return (count || 0) >= MAX_401_BEFORE_CLEANUP;
}
function shouldStopPairing(tracker) {
  return !!tracker && (tracker._pairFailures || 0) >= MAX_PAIR_FAILURES;
}
module.exports = {
  PAIRING_WINDOW_MS, CODE_TTL_MS, MAX_PAIR_FAILURES,
  markPairing, clearPairing, isPairingInProgress,
  isStaleSocket, shouldCleanupOn401, watchdogShouldClean, shouldRequestCode,
  currentCode, storeCode, pairingBackoffMs, shouldStopPairing,
  MAX_401_BEFORE_CLEANUP, shouldCleanupAfter401s,
};
