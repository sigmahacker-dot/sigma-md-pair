// Synthetic antibug tests — no real payload samples, generated filler only.
const assert = require('assert');
const { bugReasonMessage, onMessage } = require('./sigmaextra');

const urdu = 'السلام علیکم، یہ ایک عام لمبا پیغام ہے جو ٹیسٹ کے لیے لکھا گیا ہے۔ '.repeat(40); // ~2800 chars normal
assert.strictEqual(bugReasonMessage({ mtype:'conversation', message:{ conversation: urdu } }, urdu), null, 'normal long Urdu passes');
const english = 'This is a normal long English message for testing purposes only. '.repeat(60);
assert.strictEqual(bugReasonMessage({ mtype:'conversation', message:{ conversation: english } }, english), null, 'normal long English passes');
assert.strictEqual(bugReasonMessage({ mtype:'conversation', message:{ conversation:'.menu' } }, '.menu'), null, 'normal command passes');
assert.strictEqual(bugReasonMessage({ mtype:'documentMessage', message:{ documentMessage:{ caption:'Report attached, please review.', fileName:'x'.repeat(300)+'.pdf', url:'https://example.invalid/'+'a'.repeat(5000) } } }, 'Report attached'), null, 'normal document passes');
// synthetic anomalies
const combining = 'a' + '́'.repeat(600);
assert.ok(bugReasonMessage({ mtype:'conversation', message:{ conversation: combining } }, combining), 'combining ratio triggers');
assert.ok(bugReasonMessage({ mtype:'extendedTextMessage', mentionedJid: Array(60).fill('1@s.whatsapp.net'), message:{ extendedTextMessage:{ text:'hi', contextInfo:{ mentionedJid: Array(60).fill('1@s.whatsapp.net') } } } }, 'hi'), 'huge mentions trigger');
assert.ok(bugReasonMessage({ mtype:'interactiveMessage', message:{ interactiveMessage:{ body:{ text:'x'.repeat(4000) } } } }, ''), 'oversized interactive field triggers');
assert.ok(bugReasonMessage({ mtype:'locationMessage', message:{ locationMessage:{ name:'y'.repeat(3500), address:'z' } } }, ''), 'oversized location field triggers');
assert.ok(bugReasonMessage({ mtype:'imageMessage', message:{ imageMessage:{ caption:'q'.repeat(12000) } } }, ''), 'oversized caption triggers even when body empty');

(async () => {
  const calls = [];
  const bad = {
    sendMessage: async (jid, content) => { calls.push(['send', jid, Object.keys(content)[0]]); },
    updateBlockStatus: async (jid, st) => { calls.push(['block', jid, st]); },
  };
  // DM from @lid sender with pn alt -> must block the pn jid
  const m = { key:{ id:'T1', fromMe:false, remoteJid:'999@lid', remoteJidAlt:'923001112233@s.whatsapp.net' },
    sender:'999@lid', isGroup:false, mtype:'interactiveMessage',
    message:{ interactiveMessage:{ body:{ text:'x'.repeat(4000) } } } };
  const handled = await onMessage({ bad, m, from:'999@lid', body:'', isCreator:false, botNumber:'923379742452' });
  assert.strictEqual(handled, true, 'anomaly handled');
  assert.ok(calls.some(c => c[0]==='block' && c[1]==='923001112233@s.whatsapp.net' && c[2]==='block'), 'blocks pn jid for lid sender: '+JSON.stringify(calls));
  // owner/self exempt
  calls.length = 0;
  const m2 = { ...m, key:{ id:'T2', fromMe:false, remoteJid:'923379742452@s.whatsapp.net' }, sender:'923379742452@s.whatsapp.net' };
  const handled2 = await onMessage({ bad, m:m2, from:'923379742452@s.whatsapp.net', body:'', isCreator:false, botNumber:'923379742452' });
  assert.ok(!calls.some(c => c[0]==='block'), 'owner number never blocked');
  // normal DM passes through
  calls.length = 0;
  const m3 = { key:{ id:'T3', fromMe:false, remoteJid:'923001112233@s.whatsapp.net' }, sender:'923001112233@s.whatsapp.net', isGroup:false, mtype:'conversation', message:{ conversation:'salam bhai, kal milte hain' } };
  assert.strictEqual(await onMessage({ bad, m:m3, from:'923001112233@s.whatsapp.net', body:'salam bhai, kal milte hain', isCreator:false, botNumber:'923379742452' }), false, 'normal DM not handled/blocked');
  console.log('ALL ANTIBUG TESTS PASS');
})().catch(e => { console.error(e); process.exit(1); });
