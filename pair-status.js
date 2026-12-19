// Live-linked check: session folder on disk is NOT proof of linking.
// Only a tracker whose socket is actually open, marked online, not
// disconnected, and whose WhatsApp user id matches the number counts.
const { isSocketOpen } = require('./socket-state');
function digits(v){return String(v||'').replace(/\D/g,'');}
function isLiveLinked(tracker, number){
  if(!tracker || tracker.disconnected || tracker.online!==true) return false;
  const sock=tracker.connection;
  if(!isSocketOpen(sock)) return false;
  const want=digits(number), got=digits(String(sock.user.id).split(':')[0]);
  return !!want && want===got;
}
module.exports={isLiveLinked};
