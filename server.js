/**
 * SIGMA MD — Pairing Terminal + bot core
 * Stable pairing design (fixes "code expire jaldi" scene):
 *  - ONE socket per number. Re-requesting returns the SAME live code,
 *    never spawns a competing socket (competing sockets = 440 conflict
 *    = previous code instantly invalid).
 *  - Code is requested only after the WhatsApp socket is actually
 *    connecting/open, not on a blind timer.
 *  - WhatsApp pairing codes are short-lived by design. Before the code
 *    dies, a FRESH code is requested on the SAME socket and pushed to
 *    the page automatically, so the user always sees a valid code.
 *  - 515 restart-required reconnects with the same auth state.
 *  - Session is deleted ONLY on real logout / bad session, never on
 *    a transient close.
 */
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const { Server } = require('socket.io');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
} = require('@whiskeysockets/baileys');
const { createHandler, loadingAnimation, autoFollowChannels, channelButtonContext, CHANNEL, COMMAND_COUNT, VERSION } = require('./commands');

/* A restored-session Baileys error must never crash-loop the process
   (that 404'd the pair domain on 2026-12-15 after 10 restarts). */
process.on('unhandledRejection', (e) => console.log('unhandledRejection (kept alive):', e?.message || e));
process.on('uncaughtException', (e) => console.log('uncaughtException (kept alive):', e?.message || e));

const PORT = process.env.PORT || 8080;
const SESSION_ROOT = process.env.SESSION_DIR || path.join(__dirname, 'sessions');
const CODE_TTL_MS = 150000;        // refresh code before WhatsApp kills it
const PAIR_WINDOW_MS = 15 * 60000; // keep refreshing while user is on page
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/pair', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.get('/health', (req, res) => res.json({ ok: true, service: 'SIGMA MD', version: VERSION, commands: COMMAND_COUNT, uptime: process.uptime() | 0, linked: [...sessions.values()].filter(s => s.connected).length }));
app.get('/api/commands', (req, res) => {
  const { CATEGORIES } = require('./commands');
  res.json({ total: COMMAND_COUNT, version: VERSION, categories: Object.fromEntries(Object.entries(CATEGORIES).map(([k, v]) => [k, v.length])) });
});
app.get('/api/servers', (req, res) => res.json({
  servers: [{ name: 'SIGMA-CORE-01', region: process.env.RAILWAY_REGION || 'EU West', status: 'live', linked: [...sessions.values()].filter(s => s.connected).length, pairing: [...sessions.values()].filter(s => !s.connected && s.code).length }]
}));

/* ---- "Waiting for this message" fix ----------------------------------
   Phone par bot ke messages "Waiting for this message. This may take a
   while" par atke rehte thay. Wajah: getMessage sirf INCOMING messages
   cache karta tha — bot ke apne bheje hue messages cache mein thay hi
   nahi. Jab phone kisi message ko decrypt nahi kar pata, wo retry
   receipt bhejta hai aur Baileys getMessage(key) se original message
   maang kar dobara encrypt karke bhejta hai. Wahan undefined milta tha,
   to retry kabhi complete nahi hoti thi aur message hamesha waiting
   mein rehta tha.
   Fix:
   1. Har OUTGOING message (sendMessage wrapper) + har incoming message
      (notify AND append) cache hota hai, remoteJid+id dono se.
   2. Cache reconnect par zinda rehta hai (per-number store, socket ke
      saath nahi marta) — 515 restart ke baad bhi retry answer ho sakti hai.
   3. Signal keys makeCacheableSignalKeyStore se — bina cache ke har
      key read/write disk par race karta tha, session desync hota tha.
   4. msgRetryCounterCache + userDevicesCache + placeholderResendCache
      diye gaye (Baileys in ke baghair retry counting reset kar deta hai),
      maxMsgRetryCount 2 -> 5.                                        */
class TTLCache {
  constructor(ttlMs = 3600000, max = 2000) { this.ttlMs = ttlMs; this.max = max; this.map = new Map(); }
  get(key) {
    const e = this.map.get(key);
    if (!e) return undefined;
    if (Date.now() - e.at > this.ttlMs) { this.map.delete(key); return undefined; }
    return e.value;
  }
  set(key, value) {
    this.map.set(key, { value, at: Date.now() });
    if (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  del(key) { this.map.delete(key); }
  flushAll() { this.map.clear(); }
}
/** number -> { messages: TTLCache, retry: TTLCache, devices: TTLCache, placeholder: TTLCache } */
const stores = new Map();
function storeFor(number) {
  if (!stores.has(number)) {
    stores.set(number, {
      messages: new TTLCache(6 * 3600000, 3000),
      retry: new TTLCache(3600000, 2000),
      devices: new TTLCache(3600000, 2000),
      placeholder: new TTLCache(3600000, 2000),
      media: new TTLCache(3600000, 500),
    });
  }
  return stores.get(number);
}
function cacheMessage(store, key, message) {
  if (!key?.id || !message) return;
  store.messages.set(key.id, message);
  if (key.remoteJid) store.messages.set(key.remoteJid + '|' + key.id, message);
}

/** number -> session record */
const sessions = new Map();
const ipHits = new Map();
const bot = createHandler({
  sessionRoot: SESSION_ROOT,
  getStats: () => ({ linked: [...sessions.values()].filter(s => s.connected).length }),
});

function cleanNumber(raw) {
  let n = String(raw || '').replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  return n;
}
function validNumber(n) { return /^[1-9]\d{9,14}$/.test(n); }
function fmtCode(c) { return String(c).replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g).join('-'); }

function emitTo(rec, event, data) {
  for (const id of rec.watchers) io.to(id).emit(event, data);
}
function log(rec, line) { emitTo(rec, 'pair-log', { line, at: Date.now() }); }

async function requestFreshCode(rec) {
  if (rec.connected || rec.registered) return;
  /* Fresh pairing in progress: welcome is owed in self-chat once the
     link is stable. Flag survives the 515 restart-reconnect. */
  try { fs.writeFileSync(path.join(SESSION_ROOT, rec.number, '.pending-welcome'), '1'); } catch {}
  const raw = await rec.sock.requestPairingCode(rec.number, 'SIGMAMD1');
  rec.code = fmtCode(raw);
  rec.codeAt = Date.now();
  log(rec, 'pair code issued :: ' + rec.code);
  emitTo(rec, 'pairing-code', { code: rec.code, expiresIn: CODE_TTL_MS / 1000, number: rec.number });
  for (const cb of rec.codeListeners || []) { try { cb(rec.code); } catch {} }
  if (rec.codeWaiter) { rec.codeWaiter(rec.code); rec.codeWaiter = null; }
  clearTimeout(rec.refreshTimer);
  rec.refreshTimer = setTimeout(async () => {
    if (rec.connected || rec.registered) return;
    if (Date.now() - rec.startedAt > PAIR_WINDOW_MS) {
      emitTo(rec, 'pair-error', 'Pairing window closed. Request a new code.');
      return stopSession(rec, false);
    }
    try { log(rec, 'code refreshing :: same socket, no disconnect'); await requestFreshCode(rec); }
    catch (e) { log(rec, 'refresh failed :: ' + e.message); }
  }, CODE_TTL_MS);
}

function stopSession(rec, wipe) {
  clearTimeout(rec.refreshTimer);
  try { rec.sock?.end(undefined); } catch {}
  try { rec.sock?.ws?.close(); } catch {}
  if (wipe) { fs.rmSync(path.join(SESSION_ROOT, rec.number), { recursive: true, force: true }); stores.delete(rec.number); }
  sessions.delete(rec.number);
}

async function startSession(number) {
  const existing = sessions.get(number);
  if (existing && !existing.dead) return existing; // same socket, same code
  fs.mkdirSync(path.join(SESSION_ROOT, number), { recursive: true });
  const { state, saveCreds } = await useMultiFileAuthState(path.join(SESSION_ROOT, number));
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
  const rec = {
    number, watchers: new Set(), code: null, codeAt: 0, connected: false,
    registered: !!state.creds.registered, startedAt: Date.now(), retries: 0, dead: false, codeListeners: new Set(), codeWaiter: null,
  };
  sessions.set(number, rec);

  const store = storeFor(number);
  const logger = pino({ level: 'silent' });
  const sock = makeWASocket({
    version,
    /* Cacheable signal key store: bina is ke har session/prekey read-write
       seedha disk par jata tha aur parallel sends par race karke signal
       session desync kar deta tha — phir phone messages decrypt nahi kar
       pata tha ("Waiting for this message"). */
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    logger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 60000,
    keepAliveIntervalMs: 25000,
    markOnlineOnConnect: false,
    syncFullHistory: false,
    /* Lag fix: never pull chat history / init queries onto the phone's
       linked-device sync — that history flood is what made WhatsApp
       and the phone lag right after pairing. */
    shouldSyncHistoryMessage: () => false,
    fireInitQueries: false,
    generateHighQualityLinkPreview: false,
    /* Retry par Baileys yahan se original message leta hai. Outgoing +
       incoming dono cache mein hain (neeche), aur cache reconnect par
       bhi zinda rehta hai. */
    getMessage: async (key) =>
      store.messages.get((key.remoteJid || '') + '|' + key.id) || store.messages.get(key.id),
    msgRetryCounterCache: store.retry,
    userDevicesCache: store.devices,
    placeholderResendCache: store.placeholder,
    mediaCache: store.media,
    maxMsgRetryCount: 5,
    retryRequestDelayMs: 500,
  });
  rec.sock = sock;
  rec.msgCache = store.messages;
  /* Har outgoing message cache karo taake phone ki retry receipt par
     Baileys usay dobara encrypt karke bhej sake. Pehle sirf incoming
     cache hotay thay, is liye bot ke messages waiting mein atke rehte. */
  const rawSendMessage = sock.sendMessage.bind(sock);
  sock.sendMessage = async (...args) => {
    const sent = await rawSendMessage(...args);
    if (sent?.key && sent?.message) cacheMessage(store, sent.key, sent.message);
    return sent;
  };
  /* creds saves ko queue karo — parallel creds.update par file race
     se creds.json corrupt/desync ho sakta tha. */
  let credsQueue = Promise.resolve();
  sock.ev.on('creds.update', () => { credsQueue = credsQueue.then(saveCreds).catch(() => {}); });

  let codeRequested = false;
  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect } = u;
    if ((connection === 'connecting' || u.qr) && !rec.registered && !codeRequested) {
      codeRequested = true;
      // small settle delay so the pairing channel is ready
      setTimeout(() => requestFreshCode(rec).catch(e => {
        codeRequested = false;
        emitTo(rec, 'pair-error', 'Could not issue code: ' + e.message + ' — tap again.');
      }), 2500);
    }
    if (connection === 'open') {
      rec.connected = true; rec.registered = true; rec.retries = 0;
      clearTimeout(rec.refreshTimer);
      log(rec, 'linked :: SIGMA MD online on +' + number);
      emitTo(rec, 'connection-status', { connected: true, number });
      /* Welcome ONLY after a fresh pair (flag set when code issued),
         never on every restore/reconnect (that spammed + lagged).
         Wait for the socket to settle past the 515 restart, send to
         the real self JID, retry — old code fired instantly on the
         pre-restart socket and the message died with it. */
      const welcomeFlag = path.join(SESSION_ROOT, number, '.pending-welcome');
      if (fs.existsSync(welcomeFlag)) {
        setTimeout(async () => {
          if (!rec.connected) return; // 515 restart pending; flag stays, next open sends it
          const selfJid = (sock.user?.id || number + '@s.whatsapp.net').split(':')[0] + '@s.whatsapp.net';
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await loadingAnimation(sock, selfJid);
              await sock.sendMessage(selfJid, {
                text: `╭━━〔 ☠️ 𓆩 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 𓆪 ☠️ 〕━━┈⊷\n┃✮│ ✅ *CONNECTED*\n┃✮│ 📊 Commands: *${COMMAND_COUNT}*\n┃✮│ ⚡ Send *.menu* — full menu + animation\n┃✮│ 📜 Send *.allmenu* — saari commands\n┃✮│ 😎 Attitude mode: ON\n╰━━━━━━━━━━━━━━┈⊷\n\n🔗 *View Official Channel:*\n${CHANNEL}`,
                ...(await channelButtonContext(sock))
              });
              fs.rmSync(welcomeFlag, { force: true });
              log(rec, 'welcome sent :: self-chat');
              break;
            } catch (e) {
              log(rec, 'welcome attempt ' + (attempt + 1) + ' failed :: ' + e.message);
              await new Promise(r => setTimeout(r, 4000));
            }
          }
        }, 4000);
      }
      /* Channel auto-follow delayed + once-only (see commands.js):
         running it on every reconnect added queries right at pair time. */
      setTimeout(() => {
        if (!rec.connected) return;
        autoFollowChannels(sock, rec, SESSION_ROOT).then(r => { if (r.length) log(rec, 'auto-follow channels: ' + r.map(x => x.code + '=' + (x.ok ? 'ok' : x.error)).join(', ')); }).catch(() => {});
      }, 8000);
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      rec.connected = false;
      log(rec, 'socket closed :: reason ' + code);
      if (code === DisconnectReason.loggedOut || code === DisconnectReason.badSession || code === 405) {
        emitTo(rec, 'pair-error', 'Session logged out by WhatsApp. Request a fresh code.');
        return stopSession(rec, true);
      }
      // 515 restart / 440 conflict / transient: reconnect SAME auth, keep code flow alive
      rec.dead = true;
      const watchers = rec.watchers; const codeListeners = rec.codeListeners;
      sessions.delete(number);
      if (rec.retries < 20 && Date.now() - rec.startedAt < PAIR_WINDOW_MS + 3600000) {
        setTimeout(async () => {
          const next = await startSession(number).catch(() => null);
          if (next) { next.watchers = watchers; next.codeListeners = codeListeners; next.retries = rec.retries + 1; next.startedAt = rec.startedAt; }
        }, code === 440 ? 8000 : 3000);
      }
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    /* Cache HAR type ka message (notify + append) — append mein apne
       bheje hue/self-chat messages aate hain, un ki retry bhi answer
       honi chahiye. Commands sirf notify par chalte hain, pehle ki tarah. */
    for (const m of messages) cacheMessage(store, m.key, m.message);
    if (type !== 'notify') return;
    for (const m of messages) {
      try { await bot.handle(sock, rec, m); }
      catch (e) { console.log('command error', e.message); }
    }
  });
  sock.ev.on('group-participants.update', (update) => {
    bot.handleGroupParticipants(sock, rec, update).catch(() => {});
  });
  sock.ev.on('call', (calls) => {
    bot.handleCall(sock, rec, calls).catch(() => {});
  });

  return rec;
}

// restore linked sessions on boot
async function restore() {
  if (!fs.existsSync(SESSION_ROOT)) return;
  for (const name of fs.readdirSync(SESSION_ROOT)) {
    if (/^\d{10,15}$/.test(name) && fs.existsSync(path.join(SESSION_ROOT, name, 'creds.json'))) {
      try { JSON.parse(fs.readFileSync(path.join(SESSION_ROOT, name, 'creds.json'), 'utf8')); }
      catch { console.log('skipping corrupt session', name); continue; }
      console.log('restoring session', name);
      startSession(name).catch(e => console.log('restore failed', name, e.message));
      await new Promise(r => setTimeout(r, 2000));
    }
  }
}

io.on('connection', (socket) => {
  socket.on('pair-request', async (data) => {
    const number = cleanNumber(data?.number);
    if (!validNumber(number)) return socket.emit('pair-error', 'Enter a valid number with country code, no + or spaces. Example: 923001234567');
    const ip = socket.handshake.address;
    const now = Date.now();
    const hits = (ipHits.get(ip) || []).filter(t => now - t < 600000);
    if (hits.length >= 12) return socket.emit('pair-error', 'Too many attempts. Wait a few minutes.');
    hits.push(now); ipHits.set(ip, hits);

    socket.emit('pair-log', { line: 'target locked :: +' + number, at: now });
    try {
      const rec = await startSession(number);
      rec.watchers.add(socket.id);
      socket.data.number = number;
      if (rec.connected) return socket.emit('connection-status', { connected: true, number });
      if (rec.code && now - rec.codeAt < CODE_TTL_MS) {
        // same live code — do NOT generate a new one
        socket.emit('pair-log', { line: 'existing live code re-sent :: no new socket', at: now });
        return socket.emit('pairing-code', { code: rec.code, expiresIn: Math.round((CODE_TTL_MS - (now - rec.codeAt)) / 1000), number });
      }
      socket.emit('pair-log', { line: 'handshake with WhatsApp servers…', at: now });
    } catch (e) {
      socket.emit('pair-error', 'Server busy: ' + e.message);
    }
  });
  socket.on('disconnect', () => {
    const rec = sessions.get(socket.data.number);
    if (rec) rec.watchers.delete(socket.id);
  });
});

/* Telegram pair bot: same socket/code engine as the pair website.
   Starts only when TELEGRAM_BOT_TOKEN is set in Railway Variables. */
async function requestPairForTelegram(number, onFreshCode) {
  const rec = await startSession(number);
  if (rec.connected) return { alreadyLinked: true };
  if (onFreshCode) rec.codeListeners.add(onFreshCode);
  if (rec.code && Date.now() - rec.codeAt < CODE_TTL_MS) return { code: rec.code };
  const code = await new Promise((resolve, reject) => {
    rec.codeWaiter = resolve;
    setTimeout(() => reject(new Error('WhatsApp se code late aya, dobara try karo')), 45000);
  });
  return { code };
}
if (process.env.TELEGRAM_BOT_TOKEN) {
  const { createTelegramBot } = require('./telegram');
  createTelegramBot({ token: process.env.TELEGRAM_BOT_TOKEN, requestPair: requestPairForTelegram })
    .poll().catch(e => console.log('telegram bot stopped', e.message));
} else {
  console.log('Telegram pair bot OFF — TELEGRAM_BOT_TOKEN not set');
}

server.listen(PORT, () => { console.log('SIGMA MD pair terminal on :' + PORT); restore(); });
