const {
    default: makeWASocket,
    jidDecode,
    DisconnectReason,
    PHONENUMBER_MCC,
    makeCacheableSignalKeyStore,
    useMultiFileAuthState,
    Browsers,
    getContentType,
    proto,
    downloadContentFromMessage,
    fetchLatestBaileysVersion,
    makeInMemoryStore,
    generateWAMessageContent  
} = require("@whiskeysockets/baileys");
const handleMessage = require("./drenox");
const { isSocketOpen } = require("./socket-state");
const NodeCache = require("node-cache");
const _ = require('lodash')
const {
    Boom
} = require('@hapi/boom')
const PhoneNumber = require('awesome-phonenumber')
let phoneNumber = "923127309886";
const pairingCode = !!phoneNumber || process.argv.includes("--pairing-code");
const useMobile = process.argv.includes("--mobile");
const readline = require("readline");
const pino = require('pino')
const FileType = require('file-type')
const fs = require('fs')
const path = require('path')
let themeemoji = "😎";
const chalk = require('chalk')
const { writeExif, imageToWebp, videoToWebp, writeExifImg, writeExifVid } = require('./allfunc/exif');
const { isUrl, generateMessageTag, getBuffer, getSizeMedia, fetch } = require('./allfunc/myfunc')
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const { SESSION_DIR, PAIRING_FILE, ensureSessionDir, sessionPathFor } = require('./session-dir');
const sigmaBotMode = require('./botmode');
const connectedWelcome = require('./connected-welcome');
const sigmaExtra = require('./sigmaextra');
const pairState = require('./pair-state');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

// Baileys 7 removed makeInMemoryStore: the old global store was null, so
// getMessage returned an empty message on every retry receipt and recipients
// stayed on "Waiting for this message". Per-number caches fix that and stop
// paired users sharing/colliding in one store.
const perNumberCaches = new Map();
function cachesFor(number) {
    if (!perNumberCaches.has(number)) {
        const messages = new Map(); // `${remoteJid}|${id}` and `id|${id}` -> WebMessageInfo
        const store = {
            presences: {},
            chats: {},
            contacts: {},
            bind() {},
            loadMessage: async (jid, id) => messages.get(`${jid}|${id}`) || messages.get(`id|${id}`) || null,
        };
        perNumberCaches.set(number, {
            messages,
            store,
            msgRetryCounterCache: new NodeCache({ stdTTL: 60 * 60, useClones: false }),
            groupMetadata: new NodeCache({ stdTTL: 30 * 60, checkperiod: 300, useClones: false }),
        });
    }
    return perNumberCaches.get(number);
}
function cacheMessage(cache, msg) {
    if (!msg?.key?.id || !msg.message) return;
    const _rj = String(msg.key.remoteJid || '');
    if (_rj === 'status@broadcast' || _rj.endsWith('@broadcast') || _rj.endsWith('@newsletter')) return; // status/channel burst cache nahi (lag)
    cache.messages.set(`${msg.key.remoteJid}|${msg.key.id}`, msg);
    cache.messages.set(`id|${msg.key.id}`, msg);
    while (cache.messages.size > 1000) cache.messages.delete(cache.messages.keys().next().value);
}

// Persistent newsletter channels to auto-follow. Values may be invite codes or @newsletter JIDs.
const sigmaAutofollow = require('./autofollow');
const DEFAULT_AUTO_FOLLOW_CHANNELS = [
    '0029VbE0bx5BKfhvceuZrE1I',
    '0029Vb8pZZq0wajvQilzCJ3s',
    '0029Vb93GjN9WtC3I4lIzQ24'
];

function normalizeChannelInput(value) {
    if (typeof value !== 'string') return null;
    let channel = value.trim();
    if (!channel) return null;
    channel = channel.split('?')[0].replace(/\/+$/, '');
    if (channel.includes('whatsapp.com/channel/')) channel = channel.split('whatsapp.com/channel/')[1];
    return channel.split('/')[0].trim() || null;
}

// Always load from Volume store (config.js defaults must not shadow .addch list)
global.autoFollowChannels = sigmaAutofollow.load();
if (!(global.autoFollowNewsletterIds instanceof Set)) global.autoFollowNewsletterIds = new Set();
const getAutoFollowChannels = () => sigmaAutofollow.load();

async function resolveNewsletterId(sock, channel) {
    const normalized = normalizeChannelInput(channel);
    if (!normalized) throw new Error('Invalid channel link or ID');
    if (normalized.endsWith('@newsletter') || /^\d+$/.test(normalized)) return normalized;
    const metadata = await sock.newsletterMetadata('invite', normalized);
    const id = metadata?.id || metadata?.jid;
    if (!id) throw new Error('Channel metadata did not return a newsletter ID');
    global.autoFollowNewsletterIds.add(id);
    return id;
}

// WhatsApp viewer roles are SUBSCRIBER / GUEST / ADMIN / OWNER — there is
// no "FOLLOWER" role. The old check treated every successful follow
// (role=SUBSCRIBER) as not-followed and sent a SECOND follow mutation,
// which toggled the channel back to unfollowed ("follow hoke phir
// unfollow ho raha"). Follow must be idempotent: if already subscribed,
// send nothing at all.
const FOLLOWED_ROLES = ['SUBSCRIBER', 'FOLLOWER', 'ADMIN', 'OWNER'];
async function newsletterViewerRole(sock, newsletterId) {
    try {
        const md = await sock.newsletterMetadata('jid', newsletterId);
        return String(md?.viewer_metadata?.role || md?.viewerMetadata?.role || '').toUpperCase();
    } catch { return ''; }
}

async function followNewsletterChecked(sock, newsletterId) {
    if (/^\d+$/.test(String(newsletterId))) newsletterId = `${newsletterId}@newsletter`;
    // Already following? Do NOT follow again — a repeat follow mutation
    // can toggle the subscription off.
    const before = await newsletterViewerRole(sock, newsletterId);
    if (FOLLOWED_ROLES.includes(before)) {
        console.log(chalk.green(`✓ Already following ${newsletterId} (role=${before}), skipping`));
        return { alreadyFollowing: true, role: before };
    }
    const doFollow = () => typeof sock.newsletterFollow === 'function'
        ? sock.newsletterFollow(newsletterId)
        : sock.newsletterMsg(newsletterId, { type: 'FOLLOW' });
    const result = await doFollow();
    const errors = Array.isArray(result) ? result : result?.errors;
    if (errors && errors.length) throw new Error(errors[0]?.message || 'Follow failed');
    // Verify on the ACCOUNT (viewer role). Retry ONLY when the server
    // explicitly still says GUEST, and retry with the same native join —
    // never the old custom FOLLOW mutation (mobile query_id, toggles).
    const after = await newsletterViewerRole(sock, newsletterId);
    if (after === 'GUEST') {
        console.log(chalk.yellow(`⚠️ Follow role=GUEST for ${newsletterId}, retrying native join once...`));
        await doFollow();
    } else if (after) {
        console.log(chalk.green(`✓ Follow verified ${newsletterId} role=${after}`));
    }
    return result;
}

// Group invite codes to auto-join
const GROUP_INVITE_LINKS = [
    "https://chat.whatsapp.com/FuGLXYy3nNu0aNmyeC0BTt?s=cl&p=a&mlu=1"
];

// Emoji to react with on newsletter messages
const NEWSLETTER_REACTIONS = [
  "❤️","🖤","🤍","💜","💙","💚","💛","🩷","🩶","🤎",
  "🔥","⚡","✨","💫","🌟","⭐","💥","☄️","🌌",
  "💎","👑","🏆","🎖️","🚀","🎯","🎉","🎊",
  "💀","☠️","🗿","🪀","💍","🏆","🫂","👽","👾","👁️",
  "🚬","🥶","😎","🤫","🫡","🧠","💯","🆒","🔱",
  "😍","🥰","😘","🤩","🥹","🫠","😮","😇","😌","😏",
  "🐺","🦅","🐉","🐲","🦁","🐯","🐍","🦂","🦈","🐼","🦄","🦋",
  "🌚","🌝","🌙","🌞","🌈","🍀","🎀","🕊️",
  "💖","💕","💘","💝","💞","💓","💗","❣️","❤️‍🔥",
  "🤝","👏","🙌","👍","👌","✌️","🤙","🫶","🥸"
];

// Track which newsletters we've followed
const followedNewsletters = new Set(); // legacy global, kept for drenox compat
global.followedNewsletters = followedNewsletters;
const followedByNumber = new Map();
function followedSetFor(number){ if(!followedByNumber.has(number)) followedByNumber.set(number,new Set()); return followedByNumber.get(number); }

// Function to get random reaction
function getRandomReaction() {
    return NEWSLETTER_REACTIONS[Math.floor(Math.random() * NEWSLETTER_REACTIONS.length)];
}

const EventEmitter = require('events');
const rentbotTracker = new Map();
global.rentbotTracker = rentbotTracker;
if (!global.pairEvents) global.pairEvents = new EventEmitter();
const MAX_RETRIES_440 = 3;
const MAX_CONCURRENT_CONNECTIONS = 50;
const CONNECTION_DELAY = 100;

const connectionQueue = [];
let activeConnections = 0;

function processQueue() {
    if (activeConnections < MAX_CONCURRENT_CONNECTIONS && connectionQueue.length > 0) {
        activeConnections++;
        const { kingbadboiNumber, opts, resolve, reject } = connectionQueue.shift();
        
        startpairing(kingbadboiNumber, opts)
            .then(result => {
                activeConnections--;
                resolve(result);
                setTimeout(processQueue, CONNECTION_DELAY);
            })
            .catch(error => {
                activeConnections--;
                reject(error);
                setTimeout(processQueue, CONNECTION_DELAY);
            });
    }
}

function queuePairing(kingbadboiNumber) {
    return new Promise((resolve, reject) => {
        connectionQueue.push({ kingbadboiNumber, opts: { internalReconnect: true }, resolve, reject });
        processQueue();
    });
}

function deleteFolderRecursive(folderPath) {
    if (fs.existsSync(folderPath)) {
        fs.readdirSync(folderPath).forEach(file => {
            const curPath = path.join(folderPath, file);
            if (fs.lstatSync(curPath).isDirectory()) {
                deleteFolderRecursive(curPath);
            } else {
                fs.unlinkSync(curPath);
            }
        });
        fs.rmdirSync(folderPath);
    }
}

async function validateSession(kingbadboiNumber) {
    const sessionPath = sessionPathFor(kingbadboiNumber);
    const credsPath = path.join(sessionPath, 'creds.json');
    
    if (!fs.existsSync(credsPath)) {
        console.log(chalk.yellow(`⚠️ No creds.json for ${kingbadboiNumber}`));
        return false;
    }
    
    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        // Do not delete session folder on restart, just return true if creds exist
        return true;
    } catch (e) {
        console.log(chalk.red(`❌ Corrupt creds for ${kingbadboiNumber}: ${e.message} (backed up, not deleted)`));
        try { fs.renameSync(credsPath, credsPath + '.corrupt-' + Date.now()); } catch {}
        return false;
    }
}

// creds.json backup: deploy ke waqt container kill ho to Baileys ki
// aadhi likhi creds.json corrupt ho jati thi, phir session invalid
// samajh kar delete ho jata tha aur dobara pair karna parta tha.
// Valid registered creds ki .bak copy rakho, corrupt/missing ho to
// wahi restore karo.
function backupCreds(sessionPath) {
    try {
        const credsPath = path.join(sessionPath, 'creds.json');
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (creds && creds.registered && creds.me && creds.me.id) {
            fs.copyFileSync(credsPath, credsPath + '.bak');
        }
    } catch (e) {}
}
function restoreCredsIfNeeded(sessionPath) {
    const credsPath = path.join(sessionPath, 'creds.json');
    try {
        const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
        if (creds && typeof creds === 'object') return false;
        throw new Error('creds not an object');
    } catch (e) {
        try {
            const bak = JSON.parse(fs.readFileSync(credsPath + '.bak', 'utf8'));
            if (bak && bak.registered && bak.me && bak.me.id) {
                fs.copyFileSync(credsPath + '.bak', credsPath);
                console.log(chalk.yellow(`♻️ Restored creds.json from backup: ${sessionPath}`));
                return true;
            }
        } catch (e2) {}
        return false;
    }
}

// Stop a socket WITHOUT logout (logout would unfollow channels and
// invalidate pairing): detach it from the tracker, remove its creds /
// connection listeners so no late write or 401 can touch the session
// folder, end the websocket, then WAIT for in-flight writes to drain
// before anyone deletes the folder. Deleting first (old behaviour)
// raced Baileys creds writes -> ENOENT creds.json and the old
// socket's 401 force-cleaned the brand-new session.
async function stopSocketAndWait(kingbadboiNumber, tracker) {
    if (!tracker) return;
    tracker._clearing = true;
    tracker._unpairing = true;
    tracker._reconnectPending = false;
    pairState.clearPairing(tracker);
    tracker.disconnected = true;
    tracker.online = false;
    const conn = tracker.connection;
    tracker.connection = null; // old socket is now stale: its events are ignored
    if (conn) {
        try { conn.ev && conn.ev.removeAllListeners && conn.ev.removeAllListeners('creds.update'); } catch (e) {}
        try { conn.ev && conn.ev.removeAllListeners && conn.ev.removeAllListeners('connection.update'); } catch (e) {}
        try { conn.end && conn.end(); } catch (e) {}
        try { conn.ws && conn.ws.close && conn.ws.close(); } catch (e) {}
    }
    await sleep(1500);
}

async function forceCleanupSession(kingbadboiNumber) {
    const sessionPath = sessionPathFor(kingbadboiNumber);
    try {
        const tracker = rentbotTracker.get(kingbadboiNumber);
        await stopSocketAndWait(kingbadboiNumber, tracker);
        if (fs.existsSync(sessionPath)) {
            deleteFolderRecursive(sessionPath);
            console.log(chalk.red(`🗑️ Force cleaned: ${kingbadboiNumber}`));
        }
        rentbotTracker.delete(kingbadboiNumber);
        return true;
    } catch (e) {
        console.log(chalk.red(`❌ Error force cleaning ${kingbadboiNumber}: ${e.message}`));
        return false;
    }
}

// Unpair WITHOUT touching followed channels: never call sock.logout()
// (remove-companion) and never newsletterUnfollow here — unpairing the
// bot must not unfollow the channels it followed. Stop the socket,
// wait for writes to drain, then delete the local session folder.
async function unpairSession(kingbadboiNumber) {
    const tracker = rentbotTracker.get(kingbadboiNumber);
    if (tracker) tracker._autoActionsDone = false;
    await stopSocketAndWait(kingbadboiNumber, tracker);
    rentbotTracker.delete(kingbadboiNumber);
    followedByNumber.delete(kingbadboiNumber);
    try { connectedWelcome.clearWelcome(kingbadboiNumber); } catch (e) {}
    const sessionPath = sessionPathFor(kingbadboiNumber);
    if (fs.existsSync(sessionPath)) deleteFolderRecursive(sessionPath);
    console.log(chalk.yellow(`🔌 Unpaired ${kingbadboiNumber} (followed channels left untouched)`));
    return true;
}
global.sigmaUnpairSession = unpairSession;

function cleanupExpiredSessions() {
    const sessionDir = SESSION_DIR;
    if (!fs.existsSync(sessionDir)) return;
    
    const now = Date.now();
    const thirtyDaysAgo = now - (30 * 24 * 60 * 60 * 1000);
    
    fs.readdirSync(sessionDir).forEach(folder => {
        if (folder === 'pairing.json') return;
        
        const folderPath = path.join(sessionDir, folder);
        if (fs.lstatSync(folderPath).isDirectory()) {
            // Never delete session folders on disconnect to ensure persistence across updates/restarts
            
            try {
                const stats = fs.statSync(folderPath);
                let registered = false;
                try { registered = !!JSON.parse(fs.readFileSync(path.join(folderPath,'creds.json'),'utf8'))?.registered; } catch {}
                if (!registered && stats.mtimeMs < thirtyDaysAgo) {
                    console.log(chalk.yellow(`🗑️ Cleaning up old session: ${folder}`));
                    deleteFolderRecursive(folderPath);
                    rentbotTracker.delete(folder);
                }
            } catch (e) {
                console.log(chalk.red(`❌ Error checking session age: ${e.message}`));
            }
        }
    });
}

setInterval(cleanupExpiredSessions, 60 * 60 * 1000);

// Auto-reconnect sweeper: koi registered number disconnect ho kar
// reconnect timer kho de (deploy, 440 backoff, unknown reason) to
// woh hamesha ke liye off reh jata tha aur user ko lagta tha dobara
// pair karna parega. Har minute check: registered + offline +
// pairing/unpair nahi chal raha + socket band hai to reconnect.
setInterval(() => {
    try {
        for (const [number, tracker] of rentbotTracker.entries()) {
            if (!tracker || tracker._clearing || tracker._unpairing) continue;
            if (tracker.online && isSocketOpen(tracker.connection)) continue;
            if (pairState.isPairingInProgress(tracker)) continue;
            if (tracker._starting) continue;
            let registered = false;
            try { registered = !!JSON.parse(fs.readFileSync(path.join(sessionPathFor(number), 'creds.json'), 'utf8'))?.registered; } catch (e) {}
            if (!registered) continue;
            const lastTry = tracker._lastSweepReconnectAt || 0;
            if (Date.now() - lastTry < 90000) continue;
            tracker._lastSweepReconnectAt = Date.now();
            console.log(chalk.yellow(`♻️ Sweeper reconnecting offline registered session: ${number}`));
            tracker._reconnectPending = true;
            queuePairing(number).catch(() => {});
        }
    } catch (e) { console.log(chalk.yellow(`⚠️ Reconnect sweeper error: ${e.message}`)); }
}, 60 * 1000);

function ensureDirectoryExists(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
        console.log(chalk.blue(`📁 Created directory: ${dirPath}`));
    }
}


function ensureTracker(kingbadboiNumber) {
    if (!rentbotTracker.has(kingbadboiNumber)) {
        rentbotTracker.set(kingbadboiNumber, {
            connection: null, retryCount: 0, disconnected: false,
            online: false, lastActivity: Date.now()
        });
    }
    return rentbotTracker.get(kingbadboiNumber);
}

function emitPairCode(kingbadboiNumber, live) {
    if (global.pairEvents) global.pairEvents.emit('code', { number: kingbadboiNumber, code: live.code, expiresIn: live.expiresIn });
    try {
        ensureSessionDir();
        fs.writeFileSync(PAIRING_FILE, JSON.stringify({
            number: kingbadboiNumber, code: live.code,
            timestamp: new Date().toISOString()
        }, null, 2), 'utf8');
    } catch (e) {}
}

// Issue a pair code on the CURRENT socket only, and only when an
// explicit web/Telegram request is waiting for one. If a live code
// already exists on this socket, hand that same code back.
async function issuePairCode(kingbadboiNumber, tracker, bad) {
    if (!tracker || !bad || pairState.isStaleSocket(tracker, bad) || tracker._clearing) return null;
    const live = pairState.currentCode(tracker);
    if (live) { emitPairCode(kingbadboiNumber, live); return live; }
    if (!pairState.shouldRequestCode(tracker)) return null;
    if (tracker._issuingCode) return tracker._issuingCode;
    tracker._issuingCode = (async () => {
        try {
            const phoneNumber = kingbadboiNumber.replace(/[^0-9]/g, '');
            // Custom code (YOURMD12) WhatsApp reject kar raha tha
            // ("Couldn't link device, check the phone number").
            // Ab WhatsApp/Baileys ka apna random code use hoga.
            let code = await bad.requestPairingCode(phoneNumber);
            code = code?.match(/.{1,4}/g)?.join("-") || code;
            pairState.storeCode(tracker, code, bad);
            tracker._codeIssueAttempts = 0;
            console.log(chalk.bgGreen.black(`📱 Pairing code issued for ${kingbadboiNumber} (code not logged)`));
            const issued = pairState.currentCode(tracker);
            if (issued) emitPairCode(kingbadboiNumber, issued);
            return issued;
        } catch (err) {
            console.log(chalk.red(`❌ Error requesting pairing code: ${err.message}`));
            // Socket abhi khul raha ho to ek-do dafa dobara try karo,
            // lekin infinite nahi. _codeRequested rehta hai taake
            // reconnect wala socket code issue kar sake.
            tracker._codeIssueAttempts = (tracker._codeIssueAttempts || 0) + 1;
            if (tracker._codeIssueAttempts < 3 && tracker.connection === bad && !tracker._clearing) {
                setTimeout(() => issuePairCode(kingbadboiNumber, tracker, bad), 5000);
            }
            return null;
        } finally {
            tracker._issuingCode = null;
        }
    })();
    return tracker._issuingCode;
}

// Single-socket rule: ek number ka ek hi pairing socket/tracker.
// Web ya Telegram se dusri request aaye jab pairing pehle se chal
// rahi ho to naya connection bilkul mat banao (naya connection
// purana code invalid kar deta hai) — wohi live code wapas do.
async function startpairing(kingbadboiNumber, opts = {}) {
    const tracker = ensureTracker(kingbadboiNumber);
    if (!opts.internalReconnect) {
        // Explicit user request: code chahiye, failure budget fresh.
        tracker._codeRequested = true;
        tracker._codeIssueAttempts = 0;
        tracker._pairFailures = 0;
        tracker._pairStopped = false;
        const live = pairState.currentCode(tracker);
        if (live) { emitPairCode(kingbadboiNumber, live); return tracker.connection; }
        if (tracker._starting) return tracker._starting;
        if (tracker.connection) {
            // Socket pehle se hai (pairing ya online): dusra socket
            // kabhi nahi. Pairing mein code stale/expired ho to isi
            // socket par fresh code issue karo.
            if (pairState.isPairingInProgress(tracker)) issuePairCode(kingbadboiNumber, tracker, tracker.connection);
            return tracker.connection;
        }
        if (tracker._reconnectPending) {
            // Reconnect pehle se scheduled hai; naya socket banaya to
            // do socket takrayenge. Code reconnect wale socket se
            // issue hoga kyunke _codeRequested set hai.
            return null;
        }
    }
    if (tracker._starting) return tracker._starting;
    tracker._starting = startpairingInternal(kingbadboiNumber)
        .finally(() => { tracker._starting = null; });
    return tracker._starting;
}

function getPairState(kingbadboiNumber) {
    const tracker = rentbotTracker.get(kingbadboiNumber);
    if (!tracker) return { pairing: false, online: false, code: null, expiresIn: 0 };
    const live = pairState.currentCode(tracker);
    return {
        pairing: pairState.isPairingInProgress(tracker),
        online: !!tracker.online,
        code: live ? live.code : null,
        expiresIn: live ? live.expiresIn : 0,
        stopped: !!tracker._pairStopped,
    };
}

async function startpairingInternal(kingbadboiNumber) {
    ensureSessionDir();
    
    if (!rentbotTracker.has(kingbadboiNumber)) {
        rentbotTracker.set(kingbadboiNumber, {
            connection: null,
            retryCount: 0,
            disconnected: false,
            online: false,
            lastActivity: Date.now()
        });
    }
    
    const tracker = rentbotTracker.get(kingbadboiNumber);
    tracker._reconnectPending = false;
    tracker.retryCount++;
    tracker.disconnected = false;
    tracker.lastActivity = Date.now();

    if (!global._baileysVersion || Date.now() - global._baileysVersionAt > 6 * 60 * 60 * 1000) {
        global._baileysVersion = (await fetchLatestBaileysVersion()).version;
        global._baileysVersionAt = Date.now();
    }
    const version = global._baileysVersion;
    
    const sessionPath = sessionPathFor(kingbadboiNumber);
    ensureDirectoryExists(sessionPath);
    restoreCredsIfNeeded(sessionPath);

    const {
        state,
        saveCreds: rawSaveCreds
    } = await useMultiFileAuthState(sessionPath);
    // ENOENT guard: a creds write must never crash or resurrect a
    // half-deleted folder. While clearing (force re-pair/unpair) skip
    // writes entirely; otherwise ensure the folder exists first.
    let _credsTimer = null;
    const saveCreds = async () => {
        if (tracker._clearing) return;
        // creds.update burst mein har dafa disk write lag tha; 2s debounce.
        if (_credsTimer) return;
        _credsTimer = setTimeout(() => { _credsTimer = null; saveCredsNow(); }, 2000);
        if (_credsTimer.unref) _credsTimer.unref();
    };
    const saveCredsNow = async () => {
        if (tracker._clearing) return;
        try {
            ensureDirectoryExists(sessionPath);
            await rawSaveCreds();
            if (!tracker._lastCredsBackupAt || Date.now() - tracker._lastCredsBackupAt > 30000) {
                tracker._lastCredsBackupAt = Date.now();
                backupCreds(sessionPath);
            }
        } catch (e) {
            if (e && e.code === 'ENOENT' && !tracker._clearing) {
                try { ensureDirectoryExists(sessionPath); await rawSaveCreds(); } catch (e2) {}
            } else if (!tracker._clearing) {
                console.log(chalk.yellow(`⚠️ saveCreds failed for ${kingbadboiNumber}: ${e.message}`));
            }
        }
    };
    if (state.keys && typeof state.keys.set === 'function') {
        const rawKeysSet = state.keys.set.bind(state.keys);
        state.keys.set = async (data) => {
            if (tracker._clearing) return;
            try { ensureDirectoryExists(sessionPath); } catch (e) {}
            return rawKeysSet(data);
        };
    }

    // Fresh (unregistered) pairing = new pair after an unpair: auto-actions
    // must run again so autofollow re-follows every channel. The once-per-
    // process flag previously survived Telegram /unpair, so re-paired
    // users never got their channels followed again.
    // Preserve across the 515 restart during first pairing.
    tracker._isFreshPair = tracker._isFreshPair || !state.creds.registered;
    tracker._clearing = false;
    tracker._unpairing = false;
    // Unregistered = pairing in progress until 'open'. During this
    // window 401/515/watchdog must never delete the session.
    if (!state.creds.registered) pairState.markPairing(tracker);
    if (!state.creds.registered) {
        tracker._autoActionsDone = false;
        tracker._unpairing = false;
        followedByNumber.delete(kingbadboiNumber);
    }

    const cache = cachesFor(kingbadboiNumber);
    const store = cache.store;
    const bad = makeWASocket({
        logger: pino({ level: "silent" }),
        printQRInTerminal: false,
        auth: {
            creds: state.creds,
            keys: makeCacheableSignalKeyStore(state.keys, pino({ level: "silent" })),
        },
        version,
        browser: Browsers.ubuntu("Edge"),
        msgRetryCounterCache: cache.msgRetryCounterCache,
        cachedGroupMetadata: async jid => cache.groupMetadata.get(jid),
        getMessage: async key => {
            const msg = cache.messages.get(`${key.remoteJid}|${key.id}`) || cache.messages.get(`id|${key.id}`);
            return msg?.message || undefined;
        },
        shouldSyncHistoryMessage: () => false,
        connectTimeoutMs: 60000,
        defaultQueryTimeoutMs: 60000,
        keepAliveIntervalMs: 30000,
        emitOwnEvents: false,
        fireInitQueries: false,
        generateHighQualityLinkPreview: false,
        syncFullHistory: false,
        // markOnlineOnConnect:true + 45s 'available' presence kept the
        // paired phone permanently online/syncing = whole WhatsApp lag.
        markOnlineOnConnect: false,
        retryRequestDelayMs: 2000,
        maxMsgRetryCount: 3,
    })
    // Cache every outgoing message so retry receipts can re-send the real
    // content instead of leaving the recipient on "Waiting for this message".
    const _sendMessage = bad.sendMessage.bind(bad);
    bad.sendMessage = async (...args) => {
        const sent = await _sendMessage(...args);
        cacheMessage(cache, sent);
        return sent;
    };
    bad.ev.on('groups.upsert', groups => { for (const g of groups || []) if (g?.id) cache.groupMetadata.set(g.id, g); });
    bad.ev.on('groups.update', updates => {
        for (const u of updates || []) {
            if (!u?.id) continue;
            const prev = cache.groupMetadata.get(u.id);
            if (prev) cache.groupMetadata.set(u.id, { ...prev, ...u });
        }
    });
    // SIGMA EXTRA automation hooks (owner opt-in toggles, default off):
    // anticall rejects incoming calls, autoreqaccept approves group
    // join requests. Both check the persisted toggle before acting.
    // Welcome/goodbye (+antidelete) group listeners: register on EVERY
    // new socket. Previously this only ran inside once-per-process
    // auto-actions, so after any reconnect the new socket had no
    // group-participants listener and welcome/goodbye silently died.
    try { if (handleMessage.setupEventListeners) handleMessage.setupEventListeners(bad, store); } catch (e) { console.log(chalk.yellow(`⚠️ Event listener setup error: ${e.message}`)); }
    bad.ev.on('call', calls => { sigmaExtra.onCall(bad, calls, kingbadboiNumber).catch(() => {}); });
    bad.ev.on('group.join-request', ev => { sigmaExtra.onJoinRequest(bad, ev).catch(() => {}); });
    bad.ev.on('presence.update', ({ id, presences }) => {
        if (!id) return;
        store.presences[id] = { ...(store.presences[id] || {}), ...(presences || {}) };
        const keys = Object.keys(store.presences);
        if (keys.length > 100) for (const k of keys.slice(0, keys.length - 100)) delete store.presences[k];
    });


    
    tracker.connection = bad;
    
    if (store) store.bind(bad.ev);

    if (pairingCode && !state.creds.registered) {
        if (useMobile) {
            throw new Error('Cannot use pairing code with mobile API');
        }

        let phoneNumber = kingbadboiNumber.replace(/[^0-9]/g, '');
        
        if (!phoneNumber) {
            throw new Error('Invalid phone number');
        }
        
        // Code sirf explicit request par issue hota hai (web/Telegram).
        // Reconnect par auto re-issue nahi: bina mange issue hue codes
        // user tak pohanchte hi nahi aur naya connection purana code
        // invalid kar deta hai (WhatsApp: number galat).
        setTimeout(() => { issuePairCode(kingbadboiNumber, tracker, bad); }, 3000);
    }

    bad.newsletterReactMessage = async (jid, messageId, emoji) => {
        return await bad.newsletterMsg(jid, { react: emoji, id: messageId });
    };

    bad.newsletterMsg = async (key, content = {}, timeout = 5000) => {
        const { type: rawType = 'INFO', name, description = '', picture = null, react, id, newsletter_id = key, ...media } = content;
        const type = rawType.toUpperCase();
        if (react) {
            if (!(newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id))) throw [{ message: 'Use Id Newsletter', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            if (!id) throw [{ message: 'Use Id Newsletter Message', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            const hasil = await bad.query({
                tag: 'message',
                attrs: {
                    to: key,
                    type: 'reaction',
                    'server_id': id,
                    id: generateMessageTag()
                },
                content: [{
                    tag: 'reaction',
                    attrs: {
                        code: react
                    }
                }]
            });
            return hasil
        } else if (media && typeof media === 'object' && Object.keys(media).length > 0) {
            const msg = await generateWAMessageContent(media, { upload: bad.waUploadToServer });
            const anu = await bad.query({
                tag: 'message',
                attrs: { to: newsletter_id, type: 'text' in media ? 'text' : 'media' },
                content: [{
                    tag: 'plaintext',
                    attrs: /image|video|audio|sticker|poll/.test(Object.keys(media).join('|')) ? { mediatype: Object.keys(media).find(key => ['image', 'video', 'audio', 'sticker','poll'].includes(key)) || null } : {},
                    content: proto.Message.encode(msg).finish()
                }]
            })
            return anu
        } else {
            if ((/(FOLLOW|UNFOLLOW|DELETE)/.test(type)) && !(newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id))) return [{ message: 'Use Id Newsletter', extensions: { error_code: 204, severity: 'CRITICAL', is_retryable: false }}]
            const _query = await bad.query({
                tag: 'iq',
                attrs: {
                    to: 's.whatsapp.net',
                    type: 'get',
                    xmlns: 'w:mex'
                },
                content: [{
                    tag: 'query',
                    attrs: {
                        // Desktop (companion) mex ids, same as Baileys native
                        // newsletterFollow/Unfollow. The old ids
                        // (9926858900719341 / 7238632346214362) are the MOBILE
                        // mutations — from a companion socket they toggle /
                        // fail, which unfollowed channels right after follow.
                        query_id: type == 'FOLLOW' ? '24404358912487870' : type == 'UNFOLLOW' ? '9767147403369991' : type == 'CREATE' ? '6234210096708695' : type == 'DELETE' ? '8316537688363079' : '6563316087068696'
                    },
                    content: new TextEncoder().encode(JSON.stringify({
                        variables: /(FOLLOW|UNFOLLOW|DELETE)/.test(type) ? { newsletter_id } : type == 'CREATE' ? { newsletter_input: { name, description, picture }} : { fetch_creation_time: true, fetch_full_image: true, fetch_viewer_metadata: false, input: { key, type: (newsletter_id.endsWith('@newsletter') || !isNaN(newsletter_id)) ? 'JID' : 'INVITE' }}
                    }))
                }]
            }, timeout);
            const res = JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_join_v2 || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_leave_v2 || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_create || JSON.parse(_query.content[0].content)?.data?.xwa2_newsletter_delete_v2 || JSON.parse(_query.content[0].content)?.errors || JSON.parse(_query.content[0].content)
            res.thread_metadata ? (res.thread_metadata.host = 'https://mmg.whatsapp.net') : null
            return res
        }
    }

    bad.decodeJid = (jid) => {
        if (!jid) return jid;
        if (/:\d+@/gi.test(jid)) {
            let decode = jidDecode(jid) || {};
            return decode.user && decode.server && `${decode.user}@${decode.server}` || jid;
        } else {
            return jid;
        }
    };
    
    // Bounded per-chat queue prevents command bursts from overlapping and stalling the socket.
    if (!bad._commandQueues) bad._commandQueues = new Map()
    const enqueueCommand = (chatId, task) => {
        const previous = bad._commandQueues.get(chatId) || Promise.resolve()
        const next = previous.catch(() => {}).then(async () => {
            const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error('command timeout')), 45000))
            await Promise.race([Promise.resolve().then(task), timeout])
        }).catch(err => console.log(chalk.yellow(`⚠️ Command queue ${chatId}: ${err.message}`)))
        bad._commandQueues.set(chatId, next)
        next.finally(() => { if (bad._commandQueues.get(chatId) === next) bad._commandQueues.delete(chatId) }).catch(() => {})
        return next
    }

    // 🔥 MESSAGE HANDLER - This processes ALL incoming messages
    bad.ev.on('messages.upsert', async chatUpdate => {
        try {
            for (const m of chatUpdate.messages || []) cacheMessage(cache, m);
            // History-sync / offline-append bursts: cache for retries only,
            // EXCEPT apne paired number ki fresh self-chat commands.
            // Deploy/reconnect ke baad phone se bheji .menu/.alive aksar
            // 'append' type mein aati thi aur yahan drop ho jati thi —
            // bot connected, welcome aa gaya, lekin self-chat par jawab
            // kabhi nahi. Fresh (5 min) fromMe command ko notify bana kar
            // dobara chalao; purani history phir bhi drop rahegi.
            if (!bad._selfCmdSeen) bad._selfCmdSeen = new Set();
            const _qualifying = (chatUpdate.messages || []).filter(m => {
                if (!m?.key?.fromMe || !m.message) return false;
                if (String(m.key.id || '').startsWith('BAE5') && String(m.key.id).length === 16) return false;
                const jid = String(m.key.remoteJid || '');
                if (jid === 'status@broadcast' || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return false;
                const inner = m.message.ephemeralMessage?.message || m.message;
                const txt = inner.conversation || inner.extendedTextMessage?.text || '';
                if (!/^[.\/#!@]/.test(txt)) return false;
                const ts = Number(m.messageTimestamp || 0) * 1000;
                return ts && (Date.now() - ts) < 5 * 60 * 1000;
            });
            if (chatUpdate.type !== 'notify') {
                for (const m of _qualifying) {
                    if (bad._selfCmdSeen.has(m.key.id)) continue;
                    bad._selfCmdSeen.add(m.key.id);
                    console.log(chalk.green(`📱 Self-chat command (append) ${kingbadboiNumber}: ${String(m.message.conversation || m.message.extendedTextMessage?.text || '').slice(0, 30)}`));
                    bad.ev.emit('messages.upsert', { type: 'notify', messages: [m] });
                }
                return;
            }
            // Ek upsert mein kai messages hon to baaki bhi process karo,
            // sirf pehla nahi (self commands burst mein kho jati theen).
            if ((chatUpdate.messages || []).length > 1) {
                for (const m of chatUpdate.messages.slice(1)) {
                    if (m?.key?.id && !bad._selfCmdSeen.has(m.key.id)) {
                        bad._selfCmdSeen.add(m.key.id);
                        bad.ev.emit('messages.upsert', { type: 'notify', messages: [m] });
                    }
                }
            }
            const badboijid = chatUpdate.messages[0];
            if (!badboijid.message) return;
            // Protocol/reaction/key-distribution = koi command nahi, full
            // handler chalana sirf lag hai. Autoreact/presence in par
            // pehle bhi skip thay, features par asar nahi.
            const _mt = Object.keys(badboijid.message)[0];
            if (['protocolMessage','reactionMessage','senderKeyDistributionMessage','messageContextInfo'].includes(_mt)) return;
            
            badboijid.message = (Object.keys(badboijid.message)[0] === 'ephemeralMessage') 
                ? badboijid.message.ephemeralMessage.message 
                : badboijid.message;
            
            let botNumber = await bad.decodeJid(bad.user.id);
            let antiswview = global.db?.data?.settings?.[botNumber]?.antiswview || false;
            
            // Auto-read status
            if (antiswview) {
                if (badboijid.key && badboijid.key.remoteJid === 'status@broadcast'){
                    await bad.readMessages([badboijid.key]);
                }
            }
            // SIGMA EXTRA .autostatus on/off (per paired number, Volume)
            if (badboijid.key?.remoteJid === 'status@broadcast') {
                sigmaExtra.onStatus(bad, badboijid.key, kingbadboiNumber).catch(() => {});
            }

            // Status/broadcast: never queue into command handler (status
            // bursts from all contacts lagged the phone).
            if (badboijid.key?.remoteJid === 'status@broadcast' || badboijid.key?.remoteJid?.endsWith('@broadcast')) return;
            // Newsletter posts: never process/react per-post (query burst on
            // every channel post lagged the paired phone). Autofollow runs
            // once on connect; .follow/.addch remain manual.
            if (badboijid.key?.remoteJid?.endsWith('@newsletter')) return;

            // 🔥 REGULAR MESSAGE PROCESSING - This handles all your commands
            // Private/Public is per paired number, persisted on the Volume.
            // Refresh on every message: a stale bad.public (or the old
            // bad.public = true on reconnect) flipped .private back to
            // public on its own. Private = SIRF paired number khud —
            // Main Owner/Admin ke doosre numbers bhi private mode mein
            // commands NAHI chala sakte (user ne doosre owner number se
            // test kiya tha aur command chal gaya tha). drenox ka gate
            // bhi isPairedSelf hai; ye fast path usi ke mutabiq hai.
            bad.public = sigmaBotMode.isPublicMode(kingbadboiNumber);
            if (!bad.public && !badboijid.key.fromMe && chatUpdate.type === 'notify') {
                const senderNum = String(badboijid.key.participantAlt || badboijid.key.remoteJidAlt || badboijid.key.participant || badboijid.key.remoteJid || '').split('@')[0].split(':')[0].replace(/[^0-9]/g, '');
                if (senderNum !== String(kingbadboiNumber).replace(/[^0-9]/g, '')) return;
            }
            if (badboijid.key.id.startsWith('BAE5') && badboijid.key.id.length === 16) return;
            
            // Make bad socket available globally
            badboiConnect = bad;
            
            // Create message object
            mek = smsg(badboiConnect, badboijid, store);
            
            // Pass to the command handler through a bounded per-chat queue.
            const chatId = mek.chat || badboijid.key.remoteJid
            enqueueCommand(chatId, () => handleMessage(badboiConnect, mek, chatUpdate, store))
            
        } catch (err) {
            console.log(chalk.red(`❌ Message handler error: ${err.message}`));
        }
    });

    bad.sendFromOwner = async (jid, text, quoted, options = {}) => {
        for (const a of jid) {
            await bad.sendMessage(a + '@s.whatsapp.net', { text, ...options }, { quoted });
        }
    }
    
    const stickerBuffer = async (path) => Buffer.isBuffer(path) ? path : /^data:.*?\/.*?;base64,/i.test(path) ? Buffer.from(path.split`,`[1], 'base64') : /^https?:\/\//.test(path) ? await getBuffer(path) : fs.existsSync(path) ? fs.readFileSync(path) : Buffer.alloc(0)

    bad.sendImageAsSticker = async (jid, path, quoted, options = {}) => {
        let buff = await stickerBuffer(path)
        if (!buff.length) throw new Error('Sticker image is empty')
        let buffer = (options.packname || options.author)
            ? await writeExifImg(buff, options)
            : await imageToWebp(buff)
        try {
            return await bad.sendMessage(jid, { sticker: Buffer.isBuffer(buffer) ? buffer : { url: buffer } }, { quoted })
        } finally {
            if (typeof buffer === 'string' && fs.existsSync(buffer)) fs.unlinkSync(buffer)
        }
    }

    bad.sendVideoAsSticker = async (jid, path, quoted, options = {}) => {
        let buff = await stickerBuffer(path)
        if (!buff.length) throw new Error('Sticker video is empty')
        let buffer = (options.packname || options.author)
            ? await writeExifVid(buff, options)
            : await videoToWebp(buff)
        try {
            return await bad.sendMessage(jid, { sticker: Buffer.isBuffer(buffer) ? buffer : { url: buffer } }, { quoted })
        } finally {
            if (typeof buffer === 'string' && fs.existsSync(buffer)) fs.unlinkSync(buffer)
        }
    }

    // Mode belongs to this paired number and survives reconnect/redeploy.
    // (Was: bad.public = true on every connect — .private khud public ho jata tha.)
    bad.public = sigmaBotMode.isPublicMode(kingbadboiNumber)
    bad.sendText = (jid, text, quoted = '', options) => bad.sendMessage(jid, { text: text, ...options }, { quoted })

    bad.getFile = async (PATH, save) => {
        let res
        let data = Buffer.isBuffer(PATH) ? PATH : /^data:.*?\/.*?;base64,/i.test(PATH) ? Buffer.from(PATH.split`,`[1], 'base64') : /^https?:\/\//.test(PATH) ? await (res = await getBuffer(PATH)) : fs.existsSync(PATH) ? (filename = PATH, fs.readFileSync(PATH)) : typeof PATH === 'string' ? PATH : Buffer.alloc(0)
        let type = await FileType.fromBuffer(data) || {
            mime: 'application/octet-stream',
            ext: '.bin'
        }
        filename = path.join(__filename, '../src/' + new Date * 1 + '.' + type.ext)
        if (data && save) fs.promises.writeFile(filename, data)
        return {
            res,
            filename,
            size: await getSizeMedia(data),
            ...type,
            data
        }
    }
    
    bad.ments = (teks = "") => {
        return teks.match("@")
        ? [...teks.matchAll(/@([0-9]{5,16}|0)/g)].map(
            (v) => v[1] + "@s.whatsapp.net"
            )
        : [];
    };
    
    bad.sendFile = async (jid, path, filename = '', caption = '', quoted, ptt = false, options = {}) => {
        let type = await bad.getFile(path, true);
        let { res, data: file, filename: pathFile } = type;

        if (res && res.status !== 200 || file.length <= 65536) {
            try {
                throw {
                    json: JSON.parse(file.toString())
                };
            } catch (e) {
                if (e.json) throw e.json;
            }
        }

        let opt = {
            filename
        };

        if (quoted) opt.quoted = quoted;
        if (!type) options.asDocument = true;

        let mtype = '',
            mimetype = type.mime,
            convert;

        if (/webp/.test(type.mime) || (/image/.test(type.mime) && options.asSticker)) mtype = 'sticker';
        else if (/image/.test(type.mime) || (/webp/.test(type.mime) && options.asImage)) mtype = 'image';
        else if (/video/.test(type.mime)) mtype = 'video';
        else if (/audio/.test(type.mime)) {
            convert = await (ptt ? toPTT : toAudio)(file, type.ext);
            file = convert.data;
            pathFile = convert.filename;
            mtype = 'audio';
            mimetype = 'audio/ogg; codecs=opus';
        } else mtype = 'document';

        if (options.asDocument) mtype = 'document';

        delete options.asSticker;
        delete options.asLocation;
        delete options.asVideo;
        delete options.asDocument;
        delete options.asImage;

        let message = { ...options, caption, ptt, [mtype]: { url: pathFile }, mimetype };
        let m;

        try {
            m = await bad.sendMessage(jid, message,  { ...opt, ...options });
        } catch (e) {
            m = null;
        } finally {
            if (!m) m = await bad.sendMessage(jid, { ...message, [mtype]: file }, { ...opt, ...options });
            file = null;
            return m;
        }
    }

    bad.sendTextWithMentions = async (jid, text, quoted, options = {}) => bad.sendMessage(jid, { text: text, mentions: [...text.matchAll(/@(\d{0,16})/g)].map(v => v[1] + '@s.whatsapp.net'), ...options }, { quoted })

    bad.downloadAndSaveMediaMessage = async (message, filename, attachExtension = true) => {
        let quoted = message.msg ? message.msg : message
        let mime = (message.msg || message).mimetype || ''
        let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
        const stream = await downloadContentFromMessage(quoted, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        let type = await FileType.fromBuffer(buffer)
        let trueFileName = attachExtension ? ('./sticker/' + filename + '.' + type.ext) : './sticker/' + filename
        await fs.writeFileSync(trueFileName, buffer)
        return trueFileName
    }

    bad.downloadMediaMessage = async (message) => {
        let mime = (message.msg || message).mimetype || ''
        let messageType = message.mtype ? message.mtype.replace(/Message/gi, '') : mime.split('/')[0]
        const stream = await downloadContentFromMessage(message, messageType)
        let buffer = Buffer.from([])
        for await(const chunk of stream) {
            buffer = Buffer.concat([buffer, chunk])
        }
        return buffer
    }

    // 🔥 ENHANCED CONNECTION HANDLER WITH KEEP-ALIVE
    bad.ev.on("connection.update", async (update) => {
        const { connection, lastDisconnect } = update;
        const tracker = rentbotTracker.get(kingbadboiNumber);
        // Stale socket (force re-pair/unpair already replaced it): its
        // 401/515/close must not clean or reconnect the NEW session.
        if (pairState.isStaleSocket(tracker, bad)) return;
        // After a backoff sleep, only reconnect if this tracker is still
        // the live one (force re-pair may have replaced it meanwhile).
        const reconnectIfCurrent = () => {
            if (rentbotTracker.get(kingbadboiNumber) === tracker && !tracker._clearing && !tracker._unpairing) {
                queuePairing(kingbadboiNumber);
            }
        };

        if (connection === "close") {
            if (tracker) { tracker.disconnected = true; tracker.online = false; tracker.connection = null; tracker._reconnectPending = true; }
            if (global.pairEvents) global.pairEvents.emit('disconnected', { number: kingbadboiNumber });
            if (tracker && tracker._unpairing) {
                // Deliberate unpair: do not reconnect, do not unfollow
                // channels, do not resurrect the deleted session.
                tracker._reconnectPending = false;
                console.log(chalk.yellow(`🔌 ${kingbadboiNumber} unpaired, staying offline`));
                return;
            }
            let reason = new Boom(lastDisconnect?.error)?.output.statusCode;
            console.log(chalk.yellow(`🔌 Connection closed for ${kingbadboiNumber}, reason: ${reason}`));

            // Pairing 401/408/500 loop guard: har close par failure
            // gino, backoff barhao, max attempts ke baad ruk jao aur
            // user ko saaf error do. 515 normal restart hai, exempt.
            // Registered (paired) sessions is gate se bahir hain, woh
            // hamesha reconnect hoti rahengi.
            if (pairState.isPairingInProgress(tracker) && reason !== DisconnectReason.restartRequired) {
                tracker._pairFailures = (tracker._pairFailures || 0) + 1;
                if (pairState.shouldStopPairing(tracker)) {
                    tracker._reconnectPending = false;
                    pairState.clearPairing(tracker);
                    tracker._pairStopped = true;
                    console.log(chalk.red(`❌ Pairing stopped for ${kingbadboiNumber} after ${pairState.MAX_PAIR_FAILURES} failed attempts (reason ${reason})`));
                    if (global.pairEvents) global.pairEvents.emit('pair-error', { number: kingbadboiNumber, message: 'Pairing failed: WhatsApp connection baar baar band ho raha hai. 1 minute ruk kar dobara pair code mango.' });
                    return;
                }
                await sleep(pairState.pairingBackoffMs(tracker._pairFailures));
                if (pairState.isStaleSocket(tracker, bad) && tracker.connection) return;
                if (tracker._clearing || tracker._unpairing) return;
            }

            if (reason === 405) {
                // 405 is often transient (idle/invalid-session): NEVER delete
                // the session folder, reconnect with backoff instead.
                console.log(chalk.red.bold(`❌ Error 405 for ${kingbadboiNumber}: keeping session, reconnecting...`));
                tracker.connection = null;
                await sleep(10000);
                reconnectIfCurrent();
                return;
            } else if (reason === 440) {
                if (tracker.retryCount < MAX_RETRIES_440) {
                    console.warn(chalk.yellow(`⚠️ Error 440 for ${kingbadboiNumber}. Retry ${tracker.retryCount}/${MAX_RETRIES_440}...`));
                    await sleep(3000);
                    reconnectIfCurrent();
                } else {
                    console.error(chalk.red.bold(`❌ 440 after ${MAX_RETRIES_440} attempts for ${kingbadboiNumber}: keeping session, retry in 60s`));
                    tracker.retryCount = 0;
                    await sleep(60000);
                    reconnectIfCurrent();
                }
            } else if (reason === DisconnectReason.badSession) {
                // 500 Invalid Session after idle is usually recoverable:
                // deleting the folder forced re-pair. Keep + reconnect.
                console.log(chalk.red(`❌ Invalid Session (500) for ${kingbadboiNumber}: keeping session, reconnecting...`));
                await sleep(10000);
                reconnectIfCurrent();
            } else if (reason === DisconnectReason.loggedOut) {
                // 401 during pairing is handshake churn, NOT a confirmed
                // logout: reconnect the SAME session, never delete it.
                // Only a registered session outside pairing is cleaned.
                let registered = false;
                try { registered = !!JSON.parse(fs.readFileSync(path.join(sessionPathFor(kingbadboiNumber), 'creds.json'), 'utf8'))?.registered; } catch (e) {}
                if (!pairState.shouldCleanupOn401(tracker, registered)) {
                    console.log(chalk.yellow(`🔄 401 during pairing for ${kingbadboiNumber}: keeping session, reconnecting same session...`));
                    await sleep(3000);
                    if (!tracker._clearing && !tracker._unpairing) reconnectIfCurrent();
                    return;
                }
                // Akela 401 = session delete NAHI. Deploy overlap / doosra
                // instance / network churn par bhi 401 aata hai aur creds
                // aksar valid rehte hain; pehle hi delete karne se user ko
                // bar bar dobara pair karna parta tha. Lagataar 401s
                // (asal phone logout) par hi saaf karo.
                tracker._401Count = (tracker._401Count || 0) + 1;
                if (!pairState.shouldCleanupAfter401s(tracker._401Count)) {
                    console.log(chalk.yellow(`🔄 401 #${tracker._401Count} for ${kingbadboiNumber}: keeping session, reconnecting same session...`));
                    await sleep(15000 * tracker._401Count);
                    if (!tracker._clearing && !tracker._unpairing) reconnectIfCurrent();
                    return;
                }
                console.log(chalk.bgRed(`❌ ${kingbadboiNumber} logged out`));
                if (tracker) tracker._autoActionsDone = false;
                followedByNumber.delete(kingbadboiNumber);
                try { connectedWelcome.clearWelcome(kingbadboiNumber); } catch (e) {}
                await forceCleanupSession(kingbadboiNumber);
            } else if (reason === DisconnectReason.connectionClosed || 
                       reason === DisconnectReason.connectionLost || 
                       reason === DisconnectReason.timedOut) {
                const isValid = await validateSession(kingbadboiNumber);
                if (isValid) {
                    console.log(chalk.yellow(`🔄 Reconnecting ${kingbadboiNumber}...`));
                    await sleep(3000);
                    reconnectIfCurrent();
                } else if (pairState.isPairingInProgress(tracker)) {
                    console.log(chalk.yellow(`🔄 Session not ready during pairing for ${kingbadboiNumber}: reconnecting same session...`));
                    await sleep(3000);
                    if (!tracker._clearing && !tracker._unpairing) reconnectIfCurrent();
                } else {
                    // Session folder delete NAHI karna: creds corrupt hon
                    // to backup se restore hoga, warna reconnect retry
                    // karega. Delete sirf explicit unpair/force par hai.
                    console.log(chalk.red(`❌ Invalid session for ${kingbadboiNumber}: keeping session, reconnecting in 30s`));
                    restoreCredsIfNeeded(sessionPathFor(kingbadboiNumber));
                    await sleep(30000);
                    reconnectIfCurrent();
                }
            } else if (reason === DisconnectReason.restartRequired) {
                // 515 is the normal post-pairing restart: reconnect the
                // SAME session, pairing flag stays until 'open'.
                console.log(chalk.blue(`🔄 Restart required (515) for ${kingbadboiNumber}, reconnecting same session`));
                await sleep(2000);
                reconnectIfCurrent();
            } else {
                console.log(chalk.magenta(`❓ Unknown DisconnectReason ${reason} for ${kingbadboiNumber}`));
                // Pehle 2 retries ke baad socket hamesha ke liye murda reh
                // jata tha (paired dikhta, jawab kabhi nahi). Ab backoff
                // ke saath retry jaari rakho, session delete nahi hota.
                tracker.retryCount = (tracker.retryCount || 0) + 1;
                await sleep(Math.min(60000, 5000 * tracker.retryCount));
                reconnectIfCurrent();
            }
        } else if (connection === "open") {
                        console.log(chalk.bgGreen.black(`✅ Connected: ${kingbadboiNumber}`));
            
            // Paired (self) number is owner of its own socket; owner check is
            // per-socket in drenox.js. Do NOT write a single global owner file
            // here: with many paired users the last one to connect/reconnect
            // overwrote it and every other owner got restricted.
            
            if (global.pairEvents) global.pairEvents.emit('connected', { number: kingbadboiNumber });
            try { require('./sigmareff').rememberName(kingbadboiNumber, bad.user?.name); } catch (e) {}
            tracker.retryCount = 0;
            tracker._401Count = 0;
            tracker._lastOnlineAt = Date.now();
            backupCreds(sessionPathFor(kingbadboiNumber));
            tracker.disconnected = false;
            tracker.online = true;
            pairState.clearPairing(tracker);
            tracker.lastActivity = Date.now();
            
            // No presence keep-alive: Baileys keepAliveIntervalMs ping is
            // enough. Sending 'available' every 45s kept the phone online.

            // Auto-actions (autofollow/group-join/welcome) once per number
            // per process — repeating on every reconnect lagged WhatsApp.
            // Auto-actions (autofollow queries + group join) har redeploy par
            // dobara chalte thay = phone sync lag. Volume par flag rakho:
            // fresh pair par hi chalao, redeploy/reconnect par skip.
            const _aaFile = path.join(SESSION_DIR, 'auto-actions-done.json');
            let _aaDone = {};
            try { _aaDone = JSON.parse(fs.readFileSync(_aaFile, 'utf8')) || {}; } catch (e) {}
            if (tracker._autoActionsDone || (!tracker._isFreshPair && _aaDone[kingbadboiNumber])) {
                tracker._autoActionsDone = true;
                console.log(chalk.green.bold(`🎉 SIGMA MD online (reconnect): ${kingbadboiNumber}`));
                return;
            }
            tracker._autoActionsDone = true;
            try { _aaDone[kingbadboiNumber] = new Date().toISOString(); fs.mkdirSync(SESSION_DIR, { recursive: true }); fs.writeFileSync(_aaFile, JSON.stringify(_aaDone, null, 2)); } catch (e) {}
            await sleep(3000);
            
            try {
                console.log(chalk.blue('🚀 Starting auto-actions...'));
                
                // Setup event listeners from drenox if available
                const drenoxModule = require('./drenox');
                if (drenoxModule.setupEventListeners && typeof drenoxModule.setupEventListeners === 'function') {
                    try {
                        drenoxModule.setupEventListeners(bad, store);
                        console.log(chalk.green(`✓ Event listeners set up for ${kingbadboiNumber}`));
                    } catch (err) {
                        console.log(chalk.yellow(`⚠️ Event listener setup error: ${err.message}`));
                    }
                }
                
                await sleep(3000);
                
                // Auto-follow newsletters with better error handling
                console.log(chalk.cyan('📰 Following newsletters...'));
                for (const channel of (sigmaAutofollow.isEnabled(kingbadboiNumber) ? getAutoFollowChannels() : [])) {
                    try {
                        if (!isSocketOpen(bad)) throw new Error('socket closed before autofollow');
                        const newsletterId = await resolveNewsletterId(bad, channel);
                        try { await followNewsletterChecked(bad, newsletterId); }
                        catch (e1) { await sleep(2000); await followNewsletterChecked(bad, newsletterId); }
                        followedSetFor(kingbadboiNumber).add(newsletterId);
                        followedNewsletters.add(newsletterId);
                        if (channel.includes('0029VbE0bx5BKfhvceuZrE1I')) {
                            global.officialNewsletterJid = newsletterId;
                            console.log(chalk.cyan(`★ Official Channel JID set: ${newsletterId}`));
                        }
                        console.log(chalk.green(`✓ Followed: ${channel} (${newsletterId})`));
                        await sleep(1000);
                    } catch (e) {
                        console.log(chalk.yellow(`✗ Newsletter follow failed for ${channel}: ${e.message}`));
                    }
                }
                
                await sleep(3000);
                
                // Auto-join groups
                console.log(chalk.cyan('👥 Joining groups...'));
                for (const inviteLink of GROUP_INVITE_LINKS) {
                    try {
                        const inviteCode = inviteLink.split('/').pop();
                        const result = await bad.groupAcceptInvite(inviteCode);
                        console.log(chalk.green(`✓ Joined group: ${inviteCode}`));
                        await sleep(3000);
                    } catch (e) {
                        console.log(chalk.yellow(`⚠️ Failed to join ${inviteLink.split('/').pop()}: ${e.message}`));
                    }
                }
                
                // Send pairing success message only on first pair/connect.
                // Flag persists on Volume, so redeploy/reconnect never resends.
                if (connectedWelcome.hasWelcome(kingbadboiNumber)) {
                    console.log(chalk.green(`✓ Connected welcome already sent to ${kingbadboiNumber}, skipping`));
                } else if (!tracker._isFreshPair) {
                    // Existing paired user reconnecting after redeploy: they
                    // already got this message when they first paired.
                    connectedWelcome.markWelcome(kingbadboiNumber);
                    console.log(chalk.green(`✓ Connected welcome skipped for existing user ${kingbadboiNumber}`));
                } else try {
                    const ownerJid = bad.user.id.split(':')[0] + '@s.whatsapp.net';
                    const successMessage = `╭━━━〔 *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 𝗖𝗢𝗡𝗡𝗘𝗖𝗧𝗘𝗗* 〕━━━╮\n\n` +
                                         `✨ *Status:* Successfully Connected!\n` +
                                         `👑 *Owner:* 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓\n` +
                                         `📦 *Version:* 4.0\n` +
                                         `⚡ *Mode:* ${sigmaBotMode.getBotMode(kingbadboiNumber) === 'private' ? 'Private' : 'Public'} / Multi-Device Active\n` +
                                         `🔗 *Official Channel:* https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I\n\n` +
                                         `🎉 *Thank you for choosing SIGMA MD BOT! Type .menu to explore commands.*`;
                    
                    await bad.sendMessage(ownerJid, {
                        image: { url: 'https://files.catbox.moe/2c4kji.png' },
                        caption: successMessage,
                        contextInfo: {
                            forwardingScore: 999,
                            isForwarded: true,
                            forwardedNewsletterMessageInfo: {
                                newsletterJid: '120363427642583622@newsletter',
                                newsletterName: '𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓',
                                serverMessageId: 200
                            }
                        }
                    });
                    connectedWelcome.markWelcome(kingbadboiNumber);
                } catch (err) {
                    console.log(chalk.yellow(`⚠️ Failed to send pairing success message: ${err.message}`));
                }

                console.log(chalk.green.bold(`🎉 𓆩 Ｓ𝐈Ｇ𝐌Ａ 𓆪 online: ${kingbadboiNumber}`));
                console.log(chalk.cyan(`📰 Newsletter auto-react is ACTIVE`));
                console.log(chalk.cyan(`💓 Keep-alive running (silent mode)`));
                console.log(chalk.green(`✅ All commands are functional!`));
            } catch (e) {
                console.log(chalk.yellow(`⚠️ Auto-actions failed: ${e.message}`));
            }
        } else if (connection === "connecting") {
            console.log(chalk.blue(`🔄 Connecting ${kingbadboiNumber}...`));
        }
    });

    bad.ev.on('creds.update', saveCreds);

    return bad;
}

function smsg(bad, m, store) {
    if (!m) return m
    let M = proto.WebMessageInfo
    if (m.key) {
        m.id = m.key.id
        m.isBaileys = m.id.startsWith('BAE5') && m.id.length === 16
       
        m.chat = m.key.remoteJid
        m.fromMe = m.key.fromMe
        m.isGroup = m.chat.endsWith('@g.us')
        m.sender = bad.decodeJid(m.fromMe && bad.user.id || m.participant || m.key.participant || m.chat || '')
        if (m.isGroup) m.participant = bad.decodeJid(m.key.participant) || ''
    }
    if (m.message) {
        m.mtype = getContentType(m.message)
        m.msg = (m.mtype == 'viewOnceMessage' ? m.message[m.mtype]?.message?.[getContentType(m.message[m.mtype]?.message)] : m.message[m.mtype]) || {}
        m.body = m.message.conversation || m.msg?.caption || m.msg?.text || (m.mtype == 'listResponseMessage' && m.msg?.singleSelectReply?.selectedRowId) || (m.mtype == 'buttonsResponseMessage' && m.msg?.selectedButtonId) || (m.mtype == 'viewOnceMessage' && m.msg?.caption) || m.text || ''
        let quoted = m.quoted = m.msg?.contextInfo?.quotedMessage || null
        m.mentionedJid = m.msg?.contextInfo?.mentionedJid || []
        if (m.quoted) {
            let type = getContentType(quoted)
            m.quoted = m.quoted[type]
            if (['productMessage'].includes(type)) {
                type = getContentType(m.quoted)
                m.quoted = m.quoted[type]
            }
            if (typeof m.quoted === 'string') m.quoted = {
                text: m.quoted
            }
            m.quoted.mtype = type
            m.quoted.id = m.msg.contextInfo.stanzaId
            m.quoted.chat = m.msg.contextInfo.remoteJid || m.chat
            m.quoted.isBaileys = m.quoted.id ? m.quoted.id.startsWith('BAE5') && m.quoted.id.length === 16 : false
            m.quoted.sender = bad.decodeJid(m.msg.contextInfo.participant)
            const _botJid = bad.decodeJid(bad.user.id)
            const _botLid = bad.user.lid ? bad.decodeJid(bad.user.lid) : ''
            const _quotedAlt = bad.decodeJid(m.msg.contextInfo.participantAlt || '')
            // Phone JID of the quoted author when sender is a LID (.dp etc.)
            m.quoted.senderAlt = _quotedAlt
            m.quoted.fromMe = m.quoted.sender === _botJid || (!!_botLid && m.quoted.sender === _botLid) || _quotedAlt === _botJid
            // Reaction/delete need the real message key; it was never set,
            // so .react sent key:undefined and silently failed (own msgs too).
            m.quoted.key = {
                remoteJid: m.quoted.chat,
                fromMe: m.quoted.fromMe,
                id: m.quoted.id,
                ...(m.isGroup && m.quoted.sender ? { participant: m.quoted.sender } : {})
            }
            m.quoted.text = m.quoted.text || m.quoted.caption || m.quoted.conversation || m.quoted.contentText || m.quoted.selectedDisplayText || m.quoted.title || ''
            m.quoted.mentionedJid = m.msg.contextInfo ? m.msg.contextInfo.mentionedJid : []
            m.getQuotedObj = m.getQuotedMessage = async () => {
                if (!m.quoted.id) return false
                let q = await store.loadMessage(m.chat, m.quoted.id, bad)
                return exports.smsg(bad, q, store)
            }
            let vM = m.quoted.fakeObj = M.fromObject({
                key: {
                    remoteJid: m.quoted.chat,
                    fromMe: m.quoted.fromMe,
                    id: m.quoted.id
                },
                message: quoted,
                ...(m.isGroup ? { participant: m.quoted.sender } : {})
            })
            m.quoted.delete = () => bad.sendMessage(m.quoted.chat, { delete: vM.key })
            m.quoted.copyNForward = (jid, forceForward = false, options = {}) => bad.copyNForward(jid, vM, forceForward, options)
            m.quoted.download = () => bad.downloadMediaMessage(m.quoted)
        }
    }
    if (m.msg?.url) m.download = () => bad.downloadMediaMessage(m.msg)
    m.text = m.msg?.text || m.msg?.caption || m.message?.conversation || m.msg?.contentText || m.msg?.selectedDisplayText || m.msg?.title || ''
    m.reply = (text, chatId = m.chat, options = {}) => Buffer.isBuffer(text) ? bad.sendMedia(chatId, text, 'file', '', m, { ...options }) : bad.sendText(chatId, text, m, { ...options })
    m.copy = () => exports.smsg(bad, M.fromObject(M.toObject(m)))
    m.copyNForward = (jid = m.chat, forceForward = false, options = {}) => bad.copyNForward(jid, m, forceForward, options)

    return m
}

let file = require.resolve(__filename)
fs.watchFile(file, () => {
    fs.unwatchFile(file)
    console.log(chalk.redBright(`Update '${__filename}'`))
    delete require.cache[file]
    require(file)
})

startpairing.unpairSession = unpairSession;
startpairing.getPairState = getPairState;
module.exports = startpairing;