/* Mock-sock tests for the SIGMA MD command engine. Run: npm test */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
process.env.SIGMA_LOADING_DELAY_MS = '0';
const { createHandler, COMMAND_COUNT, ALL_COMMANDS } = require('./commands');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sigma-test-'));
fs.mkdirSync(path.join(root, '923001234567'), { recursive: true });
const bot = createHandler({ sessionRoot: root, getStats: () => ({ linked: 1 }) });
const rec = { number: '923001234567' };

function mockSock() {
  const sent = [];
  return {
    sent,
    async sendMessage(jid, content, opts) {
      sent.push({ jid, content, opts });
      return { key: { id: 'k' + sent.length, remoteJid: jid } };
    },
    async groupMetadata(jid) {
      return { id: jid, subject: 'Test Group', desc: 'desc', participants: [
        { id: '923001234567@s.whatsapp.net', admin: 'superadmin' },
        { id: '923009999999@s.whatsapp.net', admin: null },
      ] };
    },
    async sendPresenceUpdate() {},
    async newsletterMetadata(type, code) { return { id: code + '@newsletter', name: 'Test Channel ' + code.slice(0,6), subscribers: 123 }; },
    async newsletterFollow(jid) { this.followed = [...(this.followed||[]), jid]; },
    async newsletterUnfollow(jid) { this.unfollowed = [...(this.unfollowed||[]), jid]; },
    async readMessages() {},
  };
}
let seq = 0;
function msg(text, jid = '923001234567@s.whatsapp.net', fromMe = true) {
  return { key: { remoteJid: jid, fromMe, id: 'm' + (++seq), participant: jid.endsWith('@g.us') ? '923001234567@s.whatsapp.net' : undefined },
    pushName: 'Yawar Rawi', message: { conversation: text } };
}
const texts = (sock) => sock.sent.map(s => s.content.text || s.content.caption || '').join('\n---\n');

(async () => {
  assert(COMMAND_COUNT >= 800, 'command count ' + COMMAND_COUNT);
  assert(ALL_COMMANDS.includes('vv'), 'vv registered');

  // .menu -> loading animation frames + banner image menu with categories
  let sock = mockSock();
  await bot.handle(sock, rec, msg('.menu'));
  const frames = sock.sent.filter(s => (s.content.text || '').includes('▱') || (s.content.text || '').includes('▰'));
  assert.strictEqual(frames.length, 5, 'loading frames: ' + frames.length);
  assert(sock.sent.some(s => Buffer.isBuffer(s.content.image) && (s.content.caption || '').includes('𝗔𝗟𝗟')), 'menu banner buffer + caption');
  assert(texts(sock).includes('.allmenu') && texts(sock).includes('.groupmenu'), 'menu categories');
  assert(!texts(sock).includes('More commands loading'), 'old minimal menu gone');

  // .allmenu -> every category listed
  sock = mockSock();
  await bot.handle(sock, rec, msg('.allmenu'));
  for (const c of ['.kick', '.sticker', '.quran', '.waifu', '.logo', '.weather', '.tiktok', '.ai'])
    assert(texts(sock).includes(c), 'allmenu missing ' + c);

  // category menu
  sock = mockSock();
  await bot.handle(sock, rec, msg('.groupmenu'));
  assert(texts(sock).includes('.tagall') && texts(sock).includes('.antilink'), 'groupmenu');

  // ping: NO loading animation (lag fix) + ping edit animation
  sock = mockSock();
  await bot.handle(sock, rec, msg('.ping'));
  assert.strictEqual(sock.sent.filter(s => (s.content.text || '').includes('▰')).length, 0, 'ping must not run loading animation');
  assert(sock.sent.some(s => s.content.edit), 'ping edit');
  assert(texts(sock).includes('Response Speed'), 'ping speed');
  sock = mockSock();
  await bot.handle(sock, rec, msg('.alive'));
  assert(texts(sock).includes('ONLINE') && texts(sock).includes(String(COMMAND_COUNT)), 'alive');

  // tools offline-safe
  sock = mockSock();
  await bot.handle(sock, rec, msg('.calc (25+5)*2'));
  assert(texts(sock).includes('60'), 'calc: ' + texts(sock));
  sock = mockSock();
  await bot.handle(sock, rec, msg('.base64 encode SIGMA'));
  assert(texts(sock).includes('U0lHTUE='), 'base64');
  sock = mockSock();
  await bot.handle(sock, rec, msg('.truth'));
  assert(texts(sock).includes('Truth'), 'truth');

  sock = mockSock();
  await bot.handle(sock, rec, msg('.gali hamza'));
  assert(!texts(sock).includes('disabled') && texts(sock).includes('hamza'), 'gali works: ' + texts(sock));

  // channels: follow all 3 defaults, addch/remch/unfollow
  sock = mockSock();
  await bot.handle(sock, rec, msg('.follow'));
  assert.strictEqual((sock.followed||[]).length, 3, 'follow defaults: ' + JSON.stringify(sock.followed));
  assert(texts(sock).includes('Test Channel'), 'follow names');
  sock = mockSock();
  await bot.handle(sock, rec, msg('.addch https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I'));
  assert(texts(sock).includes('added + followed'), 'addch: ' + texts(sock));
  sock = mockSock();
  await bot.handle(sock, rec, msg('.unfollow 0029Vb8pZZq0wajvQilzCJ3s'));
  assert(texts(sock).includes('Unfollowed'), 'unfollow');
  sock = mockSock();
  await bot.handle(sock, rec, msg('.remch 0029Vb93GjN9WtC3I4lIzQ24'));
  assert(texts(sock).includes('removed'), 'remch');
  // restore defaults for route audit
  rec.settings.channels = ['0029VbE0bx5BKfhvceuZrE1I','0029Vb8pZZq0wajvQilzCJ3s','0029Vb93GjN9WtC3I4lIzQ24'];

  // blocked harmful + unknown
  sock = mockSock();
  await bot.handle(sock, rec, msg('.bug 923001234567'));
  assert(texts(sock).includes('disabled'), 'bug blocked');
  sock = mockSock();
  await bot.handle(sock, rec, msg('.nosuchcmd'));
  assert(texts(sock).includes('Unknown command'), 'unknown');

  // group tagall mentions everyone
  sock = mockSock();
  await bot.handle(sock, rec, msg('.tagall hello', '120363@g.us'));
  assert(sock.sent.some(s => (s.content.mentions || []).length === 2), 'tagall mentions');

  // text sticker via sharp
  sock = mockSock();
  await bot.handle(sock, rec, msg('.sticker SIGMA'));
  assert(sock.sent.some(s => Buffer.isBuffer(s.content.sticker)), 'sticker buffer');

  // game
  sock = mockSock();
  await bot.handle(sock, rec, msg('.ttt start'));
  assert(texts(sock).includes('TicTacToe'), 'ttt');
  await bot.handle(sock, rec, msg('.ttt 5'));
  assert(texts(sock).includes('❌'), 'ttt move');

  // .vv: own view-once allowed path (no quoted -> usage), other person's refused
  sock = mockSock();
  await bot.handle(sock, rec, msg('.vv'));
  assert(texts(sock).includes('view-once'), 'vv usage: ' + texts(sock));
  sock = mockSock();
  const vvOther = msg('.vv', '120363@g.us');
  vvOther.message = { extendedTextMessage: { text: '.vv', contextInfo: { participant: '923009999999@s.whatsapp.net', stanzaId: 'x1', quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } } } } };
  await bot.handle(sock, rec, vvOther);
  assert(texts(sock).includes('privacy bypass nahi'), 'vv other refused: ' + texts(sock));
  // .vv own view-once in DM (no participant in contextInfo) must NOT be refused
  sock = mockSock();
  const vvOwn = msg('.vv', '923009999999@s.whatsapp.net');
  vvOwn.message = { extendedTextMessage: { text: '.vv', contextInfo: { stanzaId: 'x2', quotedMessage: { viewOnceMessageV2: { message: { imageMessage: { mimetype: 'image/jpeg' } } } } } } };
  await bot.handle(sock, rec, vvOwn);
  assert(!texts(sock).includes('privacy bypass nahi'), 'vv own DM not refused: ' + texts(sock));

  // route audit: every recognised command must not reply Unknown
  const realFetch = global.fetch;
  global.fetch = async () => { throw new Error('offline-test'); };
  const realExit = process.exit; process.exit = () => {};
  const unknown = [];
  for (const c of ALL_COMMANDS) {
    const sk = mockSock();
    sk.groupFetchAllParticipating = async () => ({});
    sk.updateBlockStatus = async () => {};
    sk.groupParticipantsUpdate = async () => [{ status: '200' }];
    sk.groupSettingUpdate = async () => {};
    sk.groupInviteCode = async () => 'TESTCODE';
    sk.profilePictureUrl = async () => 'https://example.com/p.jpg';
    sk.fetchStatus = async () => ({ status: 'hi' });
    sk.updateProfileStatus = async () => {};
    sk.updateProfilePicture = async () => {};
    sk.rejectCall = async () => {};
    await bot.handle(sk, rec, msg('.' + c));
    if (texts(sk).includes('Unknown command')) unknown.push(c);
  }
  global.fetch = realFetch; process.exit = realExit;
  assert.deepStrictEqual(unknown, [], 'unknown routes: ' + unknown.join(','));

  console.log('ALL TESTS PASS — commands:', COMMAND_COUNT);
})().catch(e => { console.error('TEST FAIL:', e.message); process.exit(1); });
