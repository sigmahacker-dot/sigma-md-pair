/**
 * SIGMA MD BOT - CORE
 * Enhanced with Web Dashboard and Telegram Pairing
 */

require('./log-guard');
const express = require('express');
const app = express();
const http = require('http').Server(app);
const io = require('socket.io')(http);
const fs = require('fs');
const path = require('path');
const chalk = require('chalk');
const figlet = require('figlet');
const startpairing = require('./pair');
const pairState = require('./pair-state');
const { SESSION_DIR, ensureSessionDir } = require('./session-dir');
const { isSocketOpen } = require('./socket-state');
const { isLiveLinked } = require('./pair-status');
const sigmaReff = require('./sigmareff');

const PORT = process.env.PORT || 8080;
const PAIRING_DIR = SESSION_DIR;
const VISITOR_DB = path.join(__dirname, 'database', 'dashboard_visitors.json');
const visitorSessions = new Map();
const visitorData = new Map();

function loadVisitorData() {
    try {
        if (!fs.existsSync(path.dirname(VISITOR_DB))) fs.mkdirSync(path.dirname(VISITOR_DB), { recursive: true });
        if (fs.existsSync(VISITOR_DB)) {
            const parsed = JSON.parse(fs.readFileSync(VISITOR_DB, 'utf8'));
            Object.entries(parsed).forEach(([id, value]) => visitorData.set(id, value));
        }
    } catch (error) {
        console.log(chalk.yellow('⚠️ Visitor database unavailable:', error.message));
    }
}

function saveVisitorData() {
    try {
        fs.writeFileSync(VISITOR_DB, JSON.stringify(Object.fromEntries(visitorData), null, 2));
    } catch (error) {
        console.log(chalk.yellow('⚠️ Visitor database save failed:', error.message));
    }
}

// Real paired stats: registered sessions on disk + sockets online right now. No random numbers.
let _statsCache = { at: 0, data: null };
function getPairedStats() {
    if (_statsCache.data && Date.now() - _statsCache.at < 10000) return _statsCache.data;
    const data = computePairedStats();
    _statsCache = { at: Date.now(), data };
    return data;
}
function computePairedStats() {
    let totalSessions = 0, paired = 0;
    try {
        if (fs.existsSync(PAIRING_DIR)) {
            for (const entry of fs.readdirSync(PAIRING_DIR, { withFileTypes: true })) {
                if (!entry.isDirectory() || !entry.name.endsWith('@s.whatsapp.net')) continue;
                totalSessions++;
                try {
                    const creds = JSON.parse(fs.readFileSync(path.join(PAIRING_DIR, entry.name, 'creds.json'), 'utf8'));
                    if (creds.me && creds.me.id && creds.registered !== false) paired++;
                } catch (e) {}
            }
        }
    } catch (e) {}
    const onlineIds = new Set();
    if (global.rentbotTracker instanceof Map) {
        for (const tracker of global.rentbotTracker.values()) {
            const sock = tracker && !tracker.disconnected ? tracker.connection : null;
            if (sock && tracker.online && isSocketOpen(sock)) {
                onlineIds.add(String(sock.user.id).split(':')[0]);
            }
        }
    }
    return { paired, online: onlineIds.size, totalSessions };
}

function getPairedCount() {
    return getPairedStats().paired;
}

function emitStats() {
    const cutoff = Date.now() - 120000;
    const activeVisitors = [...visitorData.values()].filter(item => Number(item.lastSeen) >= cutoff).length;
    io.emit('stats', {
        activeSockets: io.sockets.sockets.size,
        activeVisitors,
        totalVisitors: visitorData.size,
        pairedUsers: getPairedStats().paired,
        onlineUsers: getPairedStats().online,
        serverTime: Date.now()
    });
}

loadVisitorData();

// Serve static files (block source, secrets and pairing sessions)
app.use((req, res, next) => {
    const p = decodeURIComponent(req.path);
    if (/^\/(kingbadboitimewisher\/pairing|database|node_modules)(\/|$)/.test(p) ||
        /\.(js|json|env|md|toml|txt)$/i.test(p) || p.includes('.env')) {
        return res.status(404).send('Not found');
    }
    next();
});
app.use(express.static(path.join(__dirname)));

app.get('/health', (req, res) => {
    const stats = getPairedStats();
    res.json({ ok: true, service: 'SIGMA MD', version: 'zip-new-channels', paired: stats.paired, online: stats.online, uptime: Math.floor(process.uptime()) });
});

app.get('/api/paired', (req, res) => {
    const stats = getPairedStats();
    res.json({ ok: true, paired: stats.paired, online: stats.online, totalSessions: stats.totalSessions, updatedAt: new Date().toISOString() });
});

app.get('/api/servers', (req, res) => {
    const stats = getPairedStats();
    res.json({ servers: [{ name: 'SIGMA MD — MAIN', region: 'Railway', linked: stats.paired, online: stats.online, pairing: io.sockets.sockets.size }] });
});

// Pair page kabhi cache na ho: purana cached JS jhoota "linked"
// dikhata raha tha fix deploy ke baad bhi.
function sendPairPage(req, res) {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    res.sendFile(path.join(__dirname, 'index.html'));
}
app.get('/pair', sendPairPage);
app.get('/', sendPairPage);

// Socket.io Handlers
io.on('connection', (socket) => {
    console.log(chalk.blue('🌐 New web client connected'));
    const fallbackVisitorId = `socket_${socket.id}`;
    const touchVisitor = (visitorId) => {
        const id = String(visitorId || fallbackVisitorId).slice(0, 120);
        visitorSessions.set(socket.id, id);
        visitorData.set(id, { lastSeen: Date.now() });
        if (visitorData.size % 5 === 0) saveVisitorData();
        emitStats();
    };
    touchVisitor(fallbackVisitorId);

    socket.on('set-user', (data) => {
        const visitorId = typeof data === 'string' ? data : data?.userId;
        touchVisitor(visitorId || fallbackVisitorId);
    });

    socket.on('heartbeat', () => {
        touchVisitor(visitorSessions.get(socket.id) || fallbackVisitorId);
    });

    socket.on('pair-request', async (data) => {
        touchVisitor(visitorSessions.get(socket.id) || fallbackVisitorId);
        const { number } = data || {};
        if (!number || String(number).replace(/\D/g, '').length < 10) {
            socket.emit('pair-error', 'Enter a valid phone number with country code.');
            return;
        }
        const formattedNumber = number.replace(/[^0-9]/g, '') + '@s.whatsapp.net';
        console.log(chalk.cyan(`🔗 Web pairing request for: ${formattedNumber}`));

        // Referral: ?ref=CODE se aaya hai to pending rakho, connected par
        // credit hoga. Purana registered number dobara pair kare to credit
        // nahi (farming band) — sirf naya pair count hota hai.
        try {
            let alreadyRegistered = false;
            try {
                const creds = JSON.parse(fs.readFileSync(path.join(PAIRING_DIR, formattedNumber, 'creds.json'), 'utf8'));
                alreadyRegistered = !!(creds.me && creds.me.id && creds.registered !== false);
            } catch (e) {}
            if (data.ref) sigmaReff.setPending(number, data.ref, { alreadyRegistered });
        } catch (e) { console.log(chalk.yellow(`⚠️ Referral pending failed: ${e.message}`)); }
        
        if (data.force) {
            console.log(chalk.yellow(`🔄 Force re-pair requested for ${formattedNumber}, clearing old session`));
            try { if (global.sigmaUnpairSession) await global.sigmaUnpairSession(formattedNumber); } catch (e) { console.log(chalk.yellow('Force clear failed: ' + e.message)); }
        }
        const tracker = global.rentbotTracker instanceof Map ? global.rentbotTracker.get(formattedNumber) : null;
        if (isLiveLinked(tracker, formattedNumber)) {
            // Socket open hona kaafi nahi: purana registered session
            // zombie bhi ho sakta hai (phone se logout, server ko khabar
            // nahi). WhatsApp ko asal query bhej kar verify karo.
            let alive = false;
            try {
                const digits = formattedNumber.replace(/\D/g, '');
                const probe = tracker.connection.onWhatsApp(digits);
                const res = await Promise.race([
                    probe,
                    new Promise((_, rej) => setTimeout(() => rej(new Error('probe timeout')), 8000)),
                ]);
                alive = Array.isArray(res) && res.length > 0;
            } catch (e) { alive = false; }
            if (alive) {
                socket.emit('connection-status', { connected: true, alreadyLinked: true, number: formattedNumber });
                return;
            }
            // Murda session: saaf karke fresh pair code do, jhoota
            // "linked" mat bhejo.
            console.log(chalk.yellow(`⚠️ Stale session probe failed for ${formattedNumber}, cleaning for fresh pair`));
            try { if (global.sigmaUnpairSession) await global.sigmaUnpairSession(formattedNumber); } catch (e) {}
        }
        try {
            await startpairing(formattedNumber);
            // Pairing pehle se chal rahi thi to startpairing ne naya
            // socket nahi banaya, wohi live code hai — is requester ko
            // seedha wohi code do (guard code return na roke).
            const liveState = startpairing.getPairState ? startpairing.getPairState(formattedNumber) : null;
            if (liveState && liveState.code) {
                socket.emit('pairing-code', { code: liveState.code, expiresIn: liveState.expiresIn, number: formattedNumber });
            }
            // Registered creds wala session connect hi na ho (phone se
            // logout shuda purani pairing) to 25s baad saaf karke fresh
            // pair code issue karo, warna user CONNECTING par atka
            // rehta hai aur code kabhi nahi aata.
            setTimeout(async () => {
                try {
                    const t2 = global.rentbotTracker instanceof Map ? global.rentbotTracker.get(formattedNumber) : null;
                    if (isLiveLinked(t2, formattedNumber)) return;
                    let registered = false;
                    try {
                        const creds = JSON.parse(fs.readFileSync(path.join(PAIRING_DIR, formattedNumber, 'creds.json'), 'utf8'));
                        registered = !!(creds.me && creds.me.id && creds.registered !== false);
                    } catch (e) {}
                    // Pairing in progress (code issued / 515 restart) ho to
                    // session kabhi mat urao, chahe creds registered dikhen.
                    if (!pairState.watchdogShouldClean(t2, registered, false)) return;
                    console.log(chalk.yellow(`⚠️ Registered session never connected for ${formattedNumber}, cleaning for fresh pair code`));
                    if (global.sigmaUnpairSession) await global.sigmaUnpairSession(formattedNumber);
                    await startpairing(formattedNumber);
                } catch (e) { console.log(chalk.yellow(`⚠️ Stale-session watchdog failed: ${e.message}`)); }
            }, 25000);
        } catch (error) {
            socket.emit('pair-error', error.message);
        }
    });

    socket.on('disconnect', () => {
        visitorSessions.delete(socket.id);
        saveVisitorData();
        emitStats();
        console.log(chalk.gray('🌐 Web client disconnected'));
    });
});

setInterval(() => { if (io.sockets.sockets.size) emitStats(); }, 15000);

// Listen for global pairing events
if (global.pairEvents) {
    global.pairEvents.on('code', (data) => {
        io.emit('pairing-code', { code: data.code, expiresIn: data.expiresIn || 150, number: data.number });
    });
    global.pairEvents.on('pair-error', (data) => {
        io.emit('pair-error', { message: data.message, number: data.number });
    });

    global.pairEvents.on('disconnected', (data) => {
        io.emit('connection-status', { connected: false, number: data.number });
    });
    global.pairEvents.on('connected', (data) => {
        io.emit('connection-status', { connected: true, number: data.number });
        // Referral credit: sirf pending wala naya pair, ek hi dafa.
        try { sigmaReff.creditPending(data.number); } catch (e) {}
    });
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const autoLoadPairs = async () => {
    console.log(chalk.cyan('🔄 Auto-loading all paired users...'));
    
    ensureSessionDir();

    const pairedUsers = fs.readdirSync(PAIRING_DIR, { withFileTypes: true })
        .filter(dirent => dirent.isDirectory())
        .map(dirent => dirent.name)
        .filter(name => name.endsWith('@s.whatsapp.net'));

    if (pairedUsers.length === 0) {
        console.log(chalk.yellow('ℹ️  No paired users found.'));
        return;
    }

    console.log(chalk.green(`✅ Found ${pairedUsers.length} paired users. Starting connections...`));
    
    for (let i = 0; i < pairedUsers.length; i++) {
        const userNumber = pairedUsers[i];
        try {
            console.log(chalk.blue(`🔄 Connecting user ${i + 1}/${pairedUsers.length}: ${userNumber}`));
            await startpairing(userNumber, { internalReconnect: true }); // boot auto-load: bina request code issue nahi
            await delay(3000);
        } catch (error) {
            console.log(chalk.red(`❌ Failed for ${userNumber}: ${error.message}`));
        }
    }
};

const initializeBot = async () => {
    console.clear();
    console.log(chalk.green(figlet.textSync('SIGMA MD', { font: 'Standard' })));
    
    console.log(chalk.yellow('\n═══════════════════════════════════════════════'));
    console.log(chalk.green('   𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 𝐏𝐀𝐈𝐑𝐈𝐍𝐆 𝐒𝐘𝐒𝐓𝐄𝐌       '));
    console.log(chalk.yellow('═══════════════════════════════════════════════\n'));

    // Start Web Server
    http.listen(PORT, () => {
        console.log(chalk.green(`🚀 Web Dashboard running on port ${PORT}`));
    });

    // Load Telegram Bot
    try {
        console.log(chalk.blue('📱 Loading Telegram pairing system...'));
        const tg = require('./bot');
        console.log(tg && tg.disabled
            ? chalk.yellow('⚠️ Telegram bot disabled: TELEGRAM_BOT_TOKEN not set in Railway Variables')
            : chalk.green('✅ Telegram bot loaded successfully!'));
    } catch (error) {
        console.log(chalk.red('❌ Failed to load Telegram bot:', error.message));
    }

    // Auto-load existing sessions
    await autoLoadPairs();
    
    console.log(chalk.green('✅ 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 system is fully operational!\n'));
};

// Error handlers
process.on('unhandledRejection', (reason) => {
    console.log(chalk.red('\n⚠️  Unhandled Rejection:'), reason);
});

process.on('uncaughtException', (error) => {
    console.log(chalk.red('\n❌ Uncaught Exception:'), error.message);
});

initializeBot().catch(console.error);
