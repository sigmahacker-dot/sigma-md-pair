// Pure pairing-state decisions, shared by pair.js and index.js watchdog.
// Kept side-effect free so the force re-pair race can be state-tested.
const PAIRING_WINDOW_MS = 3 * 60 * 1000; // pair code life (~150s) + margin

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
// Re-requesting a pair code on every reconnect changes the code while
// the user is typing it. Only issue a new one after the old expires.
function shouldRequestCode(tracker, now = Date.now()) {
  const issued = tracker?._codeIssuedAt || 0;
  return !issued || now - issued > 120 * 1000;
}
module.exports = {
  PAIRING_WINDOW_MS, markPairing, clearPairing, isPairingInProgress,
  isStaleSocket, shouldCleanupOn401, watchdogShouldClean, shouldRequestCode,
};
