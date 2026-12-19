require('dotenv').config();
require('./setting/config');
const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs').promises;
const fs2 = require("fs")
const path = require('path');
const chalk = require('chalk');
const { sleep } = require('./utils');
const { BOT_TOKEN } = require('./token');
const { autoLoadPairs } = require('./autoload');
const { SESSION_DIR, PAIRING_FILE, ensureSessionDir } = require('./session-dir');
const { findSessionFolder, isRegistered, normalizeNumber } = require('./session-lookup');
const axios = require("axios")

if (!BOT_TOKEN) { console.log('Telegram bot disabled: TELEGRAM_BOT_TOKEN not set in Railway Variables'); module.exports = { disabled: true }; return; }
const bot = new TelegramBot(BOT_TOKEN, { polling: true });
ensureSessionDir();
const adminFilePath = path.join(SESSION_DIR, 'admin.json');
const joinedFilePath = path.join(SESSION_DIR, 'telegram-joined.json');
let adminIDs = [];

const userStates = new Map();
const joinedUsers = new Set(); // users who tapped I HAVE JOINED on the Force Join gate
try {
  JSON.parse(fs2.readFileSync(joinedFilePath, 'utf8')).forEach(id => joinedUsers.add(id));
} catch (e) {}
const saveJoinedUsers = () => {
  try { fs2.writeFileSync(joinedFilePath, JSON.stringify([...joinedUsers])); } catch (e) {}
};

const exists = async (filePath) => {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
};

const loadAdminIDs = async () => {
  const ownerID = '8763895360';
  const defaultAdmins = [ownerID];

  await fs.mkdir(path.dirname(adminFilePath), { recursive: true });
  if (!(await exists(adminFilePath))) {
    await fs.writeFile(adminFilePath, JSON.stringify(defaultAdmins, null, 2));
    adminIDs = defaultAdmins;
    console.log('✅ Created admin.json with default owner ID');
  } else {
    try {
      const raw = await fs.readFile(adminFilePath, 'utf8');
      adminIDs = JSON.parse(raw);
    } catch (err) {
      console.error('Error loading admin.json:', err);
      adminIDs = defaultAdmins;
    }
  }
  console.log('📥 Loaded Admin IDs:', adminIDs);
};

let isShuttingDown = false;
let isAutoLoadRunning = true;

const runAutoLoad = async () => {
  if (isAutoLoadRunning || isShuttingDown) return;
  isAutoLoadRunning = true;
  try {
    console.log('⏱️ INITIATING AUTO-LOAD');
    await autoLoadPairs();
    console.log('✅ AUTO-LOAD COMPLETED');
  } catch (e) {
    console.error('❌ AUTO-LOAD FAILED:', e);
  } finally {
    isAutoLoadRunning = false;
  }
};

const startAutoLoadLoop = () => {
  runAutoLoad();
  setInterval(runAutoLoad, 60 * 60 * 1000);
};
startAutoLoadLoop();

const gracefulShutdown = (signal) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`🛑 Received ${signal}. Shutting down gracefully...`);
  bot.stopPolling();
  console.log('✅ Bot stopped successfully');
  process.exit(0);
};

const BANNER_IMAGE = "https://files.catbox.moe/2c4kji.png";
// ONLY channel link shown anywhere in this Telegram bot (official main channel).
const MAIN_CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I';

const checkUserJoinedChannels = async (userId) => joinedUsers.has(userId);

// ========== FORCE JOIN ==========
const sendChannelsRequiredMessage = async (chatId) => {
  const caption = `┏━━〔 🚨 𝗙𝗢𝗥𝗖𝗘 𝗝𝗢𝗜𝗡 🚨 〕━━┓
┃
┃  ⚠️ You must follow our channel
┃     before using this bot!
┃
┃  🔰 Follow the channel below 👇
┃
╰━━━━━━━━━━━━━┈⊷`;

  return bot.sendPhoto(chatId, BANNER_IMAGE, {
    caption: caption,
    reply_markup: {
      inline_keyboard: [
        [{ text: '📢 𝗦𝗜𝗚𝗠𝗔 (𝗟𝗪𝗦) ↗️', url: MAIN_CHANNEL_URL }],
        [{ text: '✅ 𝗜 𝗛𝗔𝗩𝗘 𝗝𝗢𝗜𝗡𝗘𝗗', callback_data: 'check_join' }]
      ]
    }
  });
};

// ========== MAIN MENU KEYBOARD ==========
// User order: ONLY the PAIR button + ONE official main channel link.
// No other channel/group/YouTube links anywhere in this bot.
const getMainMenuKeyboard = () => {
  return {
    inline_keyboard: [
      [{ text: '🔗 𝗣𝗔𝗜𝗥', callback_data: 'connect_menu' }],
      [{ text: '📢 𝗢𝗙𝗙𝗜𝗖𝗜𝗔𝗟 𝗖𝗛𝗔𝗡𝗡𝗘𝗟 ↗️', url: MAIN_CHANNEL_URL }]
    ]
  };
};

// ========== MAIN MENU ==========
const sendMainMenu = async (chatId, editMessageId = null) => {
  const caption = `【 ⬆️ 𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧 ⬆️ 】
┏━━━━━━━━━━━━━━━━━━━━━┈⊷
┃ 👑 𝗢𝗪𝗡𝗘𝗥 : @sigmapack07
┃ ⚡ 𝗥𝗨𝗡𝗧𝗜𝗠𝗘 : Active
┃ 🧠 𝗥𝗔𝗠 : Optimized
┃ 💎 𝗨𝗦𝗘𝗥 : Premium
┗━━━━━━━━━━━━━━━━━━━━━┈⊷

╰┈➤ 🔥 𝗧𝗔𝗣 𝗢𝗡 𝗣𝗔𝗜𝗥
╰┈➤ 🔥 𝗣𝗨𝗧 𝗡𝗨𝗠𝗕𝗘𝗥

╰━━━━━━━━━━━━━┈⊷
  𝗦𝗜𝗚𝗠𝗔 𝗠𝗗 𝗕𝗢𝗧
╰━━━━━━━━━━━━━┈⊷`;

  const options = {
    caption: caption,
    reply_markup: getMainMenuKeyboard()
  };

  if (editMessageId) {
    try {
      return await bot.editMessageMedia(
        { type: 'photo', media: BANNER_IMAGE, caption: caption },
        { chat_id: chatId, message_id: editMessageId, reply_markup: getMainMenuKeyboard() }
      );
    } catch (e) {
      // If edit fails, send new
    }
  }

  return bot.sendPhoto(chatId, BANNER_IMAGE, options);
};

// ========== GROUP MESSAGE ==========
const sendGroupMessage = async (chatId, replyToMessageId = null) => {
  const botInfo = await bot.getMe();
  const botUsername = botInfo.username;

  const caption = `┏━━〔 🛡️ 𝗩𝗜𝗣 𝗦𝗘𝗖𝗨𝗥𝗘 🛡️ 〕━━┓
┃
┃ **➤ Use in DM for full access 👇**
┃
╰━━━━━━━━━━━━━┈⊷`;

  const options = {
    caption: caption,
    reply_markup: {
      inline_keyboard: [
        [{ text: '🚀 𝗦𝗧𝗔𝗥𝗧 𝗡𝗢𝗪', url: `https://t.me/${botUsername}?start=pair` }]
      ]
    }
  };

  if (replyToMessageId) {
    options.reply_to_message_id = replyToMessageId;
  }

  return bot.sendPhoto(chatId, BANNER_IMAGE, options);
};


// ========== PAIRING HELPER ==========
const validatePairNumber = (text) => {
  if (/[a-z]/i.test(text)) return 'Letters are not allowed! Send only numbers.';
  if (!/^\d{7,15}$/.test(text)) return 'Please send a valid WhatsApp number. Example: 923483849293';
  if (text.startsWith('0')) return 'Numbers starting with 0 not allowed. Please include country code.';
  if (["252", "201"].includes(text.slice(0, 3))) return 'Numbers with this country code are not supported.';
  return null;
};

const pairErrorPhoto = (chatId, message) => bot.sendPhoto(chatId, BANNER_IMAGE, {
  caption: `┏━━〔 ❌ 𝗘𝗥𝗥𝗢𝗥 ❌ 〕━━┓\n┃\n┃  ${message}\n┃\n╰━━━━━━━━━━━━━┈⊷`,
  reply_markup: { inline_keyboard: [[{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]] }
});

// Loading animation -> fresh pairing code for THIS number -> Copy button.
// Deletes any stale pairing.json first and only accepts a code whose
// number matches and whose timestamp is after this request started.
const requestPairCode = async (chatId, text, force = false) => {
  const pairingFolder = ensureSessionDir();
  text = normalizeNumber(text);
  const existingFolder = findSessionFolder(pairingFolder, text);
  // Pairing pehle se chal rahi hai (web se shuru hui ho sakti hai):
  // creds registered dikh sakte hain lekin code abhi live hai.
  // Naya socket/session mat banao, startpairing wohi code dega.
  let pairingLive = false;
  try {
    const pairMod = require('./pair.js');
    const st = pairMod.getPairState ? pairMod.getPairState(text + '@s.whatsapp.net') : null;
    pairingLive = !!(st && st.pairing);
  } catch (e) {}
  if (existingFolder && isRegistered(pairingFolder, existingFolder) && !(pairingLive && !force)) {
    if (!force) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `┏━━〔 ✅ 𝗔𝗟𝗥𝗘𝗔𝗗𝗬 𝗟𝗜𝗡𝗞𝗘𝗗 ✅ 〕━━┓\n┃\n┃  📱 ${text} server par pehle se\n┃  linked hai, is liye naya pair code\n┃  nahi ban sakta.\n┃  .menu bhej kar test karo.\n┃  Dobara pair karna hai to neeche\n┃  FORCE RE-PAIR dabao, purana\n┃  session saaf ho jayega.\n╰━━━━━━━━━━━━━┈⊷`,
        reply_markup: { inline_keyboard: [
          [{ text: '🔄 𝗙𝗢𝗥𝗖𝗘 𝗥𝗘-𝗣𝗔𝗜𝗥', callback_data: 'force_pair_' + text }],
          [{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]
        ] }
      });
    }
    console.log('Force re-pair: clearing registered session', existingFolder);
    if (typeof global.sigmaUnpairSession === 'function') await global.sigmaUnpairSession(existingFolder);
    else await fs.rm(path.join(pairingFolder, existingFolder), { recursive: true, force: true });
  }
  const files = await fs.readdir(pairingFolder);
  if (files.filter(f => f.endsWith('@s.whatsapp.net')).length >= 1000) {
    return pairErrorPhoto(chatId, 'Pairing limit reached! Please try again later.');
  }
  const startedAt = Date.now();
  await fs.rm(PAIRING_FILE, { force: true }).catch(() => {});

  // Hacking-terminal style loading animation (frames edit in place).
  const hackStages = [
    [0,   '>_ SIGMA TERMINAL v2.0'],
    [10,  '[*] Initializing secure session...'],
    [30,  '[*] Connecting to WhatsApp servers...'],
    [50,  '[*] Encrypting pairing channel...'],
    [70,  '[*] Injecting session keys...'],
    [85,  '[*] Generating pairing code...'],
    [100, '[+] ACCESS GRANTED ✔']
  ];
  const frame = (pct) => {
    const lines = hackStages.filter(([at]) => pct >= at).map(([, line]) => '┃  ' + line).join('\n');
    const bar = '█'.repeat(Math.round(pct / 10)) + '░'.repeat(10 - Math.round(pct / 10));
    return `┏━━〔 💀 𝗦𝗜𝗚𝗠𝗔 𝗧𝗘𝗥𝗠𝗜𝗡𝗔𝗟 💀 〕━━┓\n┃\n┃  🔢 Target: ${text}\n┃\n${lines}\n┃\n┃  [${bar}] ${pct}%\n┃\n╰━━━━━━━━━━━━━┈⊷`;
  };
  const genMsg = await bot.sendPhoto(chatId, BANNER_IMAGE, { caption: frame(0) });
  const editFrame = (pct) => bot.editMessageCaption(frame(pct), { chat_id: chatId, message_id: genMsg.message_id }).catch(() => {});

  try {
    const startpairing = require('./pair.js');
    await startpairing(text + "@s.whatsapp.net");

    let code = null;
    for (let i = 0; i < 24 && !code; i++) {
      await sleep(1000);
      await editFrame(Math.min(95, 10 + i * 6));
      try {
        const cuObj = JSON.parse(await fs.readFile(PAIRING_FILE, 'utf-8'));
        const fresh = !cuObj.timestamp || new Date(cuObj.timestamp).getTime() >= startedAt - 5000;
        if (cuObj.code && fresh && String(cuObj.number || '').replace(/\D/g, '') === text) code = cuObj.code;
      } catch (e) {}
    }
    await editFrame(100);
    await bot.deleteMessage(chatId, genMsg.message_id).catch(() => {});
    if (!code) {
      const f2 = findSessionFolder(pairingFolder, text);
      const reason = (f2 && isRegistered(pairingFolder, f2))
        ? 'Ye number pehle se linked hai, is liye pair code nahi bana. FORCE RE-PAIR ke liye number dobara bhejo.'
        : 'WhatsApp ne pair code nahi diya (connection timeout). Number country code ke saath sahi likho aur 1 minute baad dobara try karo.';
      console.error('PAIR CODE FAILED for', text, 'folder:', f2, 'registered:', f2 ? isRegistered(pairingFolder, f2) : false);
      return pairErrorPhoto(chatId, reason);
    }

    return bot.sendPhoto(chatId, BANNER_IMAGE, {
      caption: `┏━━〔 💀 𝗔𝗖𝗖𝗘𝗦𝗦 𝗚𝗥𝗔𝗡𝗧𝗘𝗗 💀 〕━━┓\n┃\n┃  📱 Number: ${text}\n┃\n┃  🔑 Code: \`${code}\`\n┃\n┃  📋 Tap COPY CODE, then link in:\n┃  WhatsApp Settings > Linked Devices\n┃\n╰━━━━━━━━━━━━━┈⊷`,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📋 𝗖𝗢𝗣𝗬 𝗖𝗢𝗗𝗘', copy_text: { text: code } }],
          [{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]
        ]
      }
    });
  } catch (error) {
    console.error('PAIRING ERROR:', error);
    await bot.deleteMessage(chatId, genMsg.message_id).catch(() => {});
    return pairErrorPhoto(chatId, 'Pairing service temporarily unavailable. Try again later.');
  }
};

// ========== START COMMAND ==========
bot.onText(/\/start/, async (msg) => {
  const chatId = msg.chat.id;
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';

  if (isGroup) {
    return sendGroupMessage(chatId, msg.message_id);
  }

  if (!joinedUsers.has(msg.from.id)) {
    return sendChannelsRequiredMessage(chatId);
  }
  await sendMainMenu(chatId);
});

// ========== CALLBACK QUERY HANDLER ==========
bot.on('callback_query', async (callbackQuery) => {
  const msg = callbackQuery.message;
  const data = callbackQuery.data;
  const userId = callbackQuery.from.id;
  const chatId = msg.chat.id;

  // Copy code handler - shows popup with code to copy
  if (data && data.startsWith('copy_code_')) {
    const code = data.replace('copy_code_', '');
    await bot.answerCallbackQuery(callbackQuery.id, { 
      text: `📋 CODE: ${code}\n\nLong press this message to copy the code!`, 
      show_alert: true
    });
    return;
  }

  if (data && data.startsWith('force_pair_')) {
    const num = data.replace('force_pair_', '');
    await bot.answerCallbackQuery(callbackQuery.id, { text: 'Purana session saaf karke fresh code bana raha hoon…' }).catch(() => {});
    return requestPairCode(chatId, num, true);
  }
  if (data === 'check_join') {
    joinedUsers.add(userId);
    saveJoinedUsers();
    await bot.answerCallbackQuery(callbackQuery.id, {
      text: '✅ Thanks for joining! Access granted.',
      show_alert: true
    });
    await bot.deleteMessage(chatId, msg.message_id).catch(() => {});
    await sendMainMenu(chatId);
    return;
  }

  if (data === 'back_to_menu') {
    await bot.answerCallbackQuery(callbackQuery.id);
    await sendMainMenu(chatId, msg.message_id);
    return;
  }

  if (data === 'connect_menu') {
    await bot.answerCallbackQuery(callbackQuery.id);

    const allJoined = await checkUserJoinedChannels(userId);
    if (!allJoined) {
      return sendChannelsRequiredMessage(chatId);
    }

    userStates.set(userId, { step: 'awaiting_number', messageId: msg.message_id });

    const caption = `┏━━〔 🔗 𝗪𝗛𝗔𝗧𝗦𝗔𝗣𝗣 𝗣𝗔𝗜𝗥𝗜𝗡𝗚 🔗 〕━━┓
┃
┃  📱 Enter WhatsApp Number
┃  📝 Example: 923483849293
┃
┃
╰━━━━━━━━━━━━━┈⊷`;

    await bot.editMessageMedia(
      { type: 'photo', media: BANNER_IMAGE, caption: caption },
      {
        chat_id: chatId,
        message_id: msg.message_id,
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔙 𝗕𝗔𝗖𝗞', callback_data: 'back_to_menu' }]
          ]
        }
      }
    );
    return;
  }

  if (data === 'disconnect_menu') {
    await bot.answerCallbackQuery(callbackQuery.id);

    userStates.set(userId, { step: 'awaiting_disconnect_number', messageId: msg.message_id });

    const caption = `┏━━〔 ❌ 𝗗𝗜𝗦𝗖𝗢𝗡𝗡𝗘𝗖𝗧 ❌ 〕━━┓
┃
┃  📱 Enter Number to Disconnect
┃  📝 Example: 923483849293
┃
╰━━━━━━━━━━━━━┈⊷`;

    await bot.editMessageMedia(
      { type: 'photo', media: BANNER_IMAGE, caption: caption },
      {
        chat_id: chatId,
        message_id: msg.message_id,
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔙 𝗕𝗔𝗖𝗞', callback_data: 'back_to_menu' }]
          ]
        }
      }
    );
    return;
  }

  if (data === 'pairing_system') {
    await bot.answerCallbackQuery(callbackQuery.id, { 
      text: '⚡ Pairing System Active', 
      show_alert: true 
    });
    return;
  }
});

// ========== PAIR COMMAND ==========
bot.onText(/\/pair(?:\s+(.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';
  const text = match[1]?.trim();

  if (isGroup) return sendGroupMessage(chatId, msg.message_id);
  if (!(await checkUserJoinedChannels(userId))) return sendChannelsRequiredMessage(chatId);

  if (!text) {
    userStates.set(userId, { step: 'awaiting_number' });
    return bot.sendPhoto(chatId, BANNER_IMAGE, {
      caption: `┏━━〔 🔗 𝗪𝗛𝗔𝗧𝗦𝗔𝗣𝗣 𝗣𝗔𝗜𝗥𝗜𝗡𝗚 🔗 〕━━┓\n┃\n┃  📱 Enter WhatsApp Number\n┃  📝 Example: /pair 923483849293\n┃\n┃  🔄 Or just type the number\n┃\n╰━━━━━━━━━━━━━┈⊷`,
      reply_markup: { inline_keyboard: [[{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]] }
    });
  }
  const err = validatePairNumber(text);
  if (err) return pairErrorPhoto(chatId, err);
  userStates.delete(userId);
  return requestPairCode(chatId, text);
});

// ========== TEXT MESSAGE HANDLER ==========
bot.on('message', async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const text = msg.text;

  if (msg.chat.type !== 'private') return;
  if (!text) return;
  if (text.startsWith('/')) return;

  const userState = userStates.get(userId);
  if (!userState) return;

  if (userState.step === 'awaiting_number') {
    userStates.delete(userId);
    if (!(await checkUserJoinedChannels(userId))) return sendChannelsRequiredMessage(chatId);
    const err = validatePairNumber(text.trim());
    if (err) return pairErrorPhoto(chatId, err);
    return requestPairCode(chatId, text.trim());
  }

  if (userState.step === 'awaiting_disconnect_number') {
    const input = text.trim();
    userStates.delete(userId);

    if (/[a-z]/i.test(input)) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Letters not allowed!`
      });
    }
    if (!/^\d{7,15}$/.test(input)) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Invalid format!`
      });
    }
    if (input.startsWith('0')) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Numbers starting with 0 not allowed!`
      });
    }

    try {
      const jidSuffix = `${input}`;
      const pairingPath = ensureSessionDir();

      if (!(await exists(pairingPath))) {
        return bot.sendPhoto(chatId, BANNER_IMAGE, {
          caption: `❌ No paired devices found!`
        });
      }

      const folderName = findSessionFolder(pairingPath, input);
      const matched = folderName ? { name: folderName } : null;

      if (!matched) {
        return bot.sendPhoto(chatId, BANNER_IMAGE, {
          caption: `┏━━〔 ❌ 𝗡𝗢𝗧 𝗙𝗢𝗨𝗡𝗗 ❌ 〕━━┓
┃
┃  No paired device found for:
┃  ${input}
┃
╰━━━━━━━━━━━━━┈⊷`
        });
      }

      const targetPath = path.join(pairingPath, matched.name);
      // Proper unpair: close live socket + forget tracker, never logout/
      // unfollow (followed channels must stay followed). Folder-only
      // delete left a zombie socket that reconnected and blocked
      // autofollow on re-pair.
      if (typeof global.sigmaUnpairSession === 'function') await global.sigmaUnpairSession(matched.name);
      else await fs.rm(targetPath, { recursive: true, force: true });

      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `┏━━〔 ✅ 𝗗𝗜𝗦𝗖𝗢𝗡𝗡𝗘𝗖𝗧𝗘𝗗 ✅ 〕━━┓
┃
┃  📱 Number: ${input}
┃  ✅ Session deleted successfully!
┃
╰━━━━━━━━━━━━━┈⊷`,
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]
          ]
        }
      });

    } catch (err) {
      console.error('UNPAIR ERROR:', err);
      bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Failed to disconnect!`
      });
    }
    return;
  }
});

// ========== UNPAIR COMMAND ==========
bot.onText(/\/unpair(?:\s+(.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const input = match[1]?.trim();
  const isGroup = msg.chat.type === 'group' || msg.chat.type === 'supergroup';

  if (isGroup) {
    return bot.sendPhoto(chatId, BANNER_IMAGE, {
      caption: `❌ Please use /unpair in private chat!`
    });
  }

  try {
    if (!input) {
      userStates.set(msg.from.id, { step: 'awaiting_disconnect_number' });
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `┏━━〔 ❌ 𝗗𝗜𝗦𝗖𝗢𝗡𝗡𝗘𝗖𝗧 ❌ 〕━━┓
┃
┃  📱 Enter number to disconnect
┃  📝 Example: /unpair 923483849293
┃
╰━━━━━━━━━━━━━┈⊷`,
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔙 𝗕𝗔𝗖𝗞', callback_data: 'back_to_menu' }]
          ]
        }
      });
    }
    if (/[a-z]/i.test(input)) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Letters not allowed!`
      });
    }
    if (!/^\d{7,15}$/.test(input)) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Invalid format!`
      });
    }
    if (input.startsWith('0')) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ Numbers starting with 0 not allowed!`
      });
    }

    const jidSuffix = `${input}`;
    const pairingPath = ensureSessionDir();

    if (!(await exists(pairingPath))) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `❌ No paired devices found!`
      });
    }

    const folderName = findSessionFolder(pairingPath, input);
    const matched = folderName ? { name: folderName } : null;

    if (!matched) {
      return bot.sendPhoto(chatId, BANNER_IMAGE, {
        caption: `┏━━〔 ❌ 𝗡𝗢𝗧 𝗙𝗢𝗨𝗡𝗗 ❌ 〕━━┓
┃
┃  No paired device found for:
┃  ${input}
┃
╰━━━━━━━━━━━━━┈⊷`
      });
    }

    const targetPath = path.join(pairingPath, matched.name);
    if (typeof global.sigmaUnpairSession === 'function') await global.sigmaUnpairSession(matched.name);
    else await fs.rm(targetPath, { recursive: true, force: true });

    return bot.sendPhoto(chatId, BANNER_IMAGE, {
      caption: `┏━━〔 ✅ 𝗗𝗜𝗦𝗖𝗢𝗡𝗡𝗘𝗖𝗧𝗘𝗗 ✅ 〕━━┓
┃
┃  📱 Number: ${input}
┃  ✅ Session deleted successfully!
┃
╰━━━━━━━━━━━━━┈⊷`,
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 𝗕𝗔𝗖𝗞 𝗧𝗢 𝗠𝗘𝗡𝗨', callback_data: 'back_to_menu' }]
        ]
      }
    });

  } catch (err) {
    console.error('UNPAIR ERROR:', err);
    bot.sendPhoto(chatId, BANNER_IMAGE, {
      caption: `❌ Failed to disconnect!`
    });
  }
});

// ========== POLLING ERROR HANDLER ==========
bot.on('polling_error', (error) => {
  const code = error && error.response && error.response.statusCode;
  if (code === 409) console.error('Telegram polling conflict (409): another instance is polling with the same token. Stop the old SIGMA-MD-BOT service.');
  else if (code === 404 || code === 401) console.error('Telegram token rejected (' + code + '): set a fresh BotFather token as TELEGRAM_BOT_TOKEN in Railway Variables.');
  else console.error('Polling error:', error.message || error);
});

// ========== BOT START ==========
(async () => {
  await loadAdminIDs();

  const restartCount = parseInt(process.env.RESTART_COUNT || 0);
  console.log(`RESTART #${restartCount + 1}`);
  process.env.RESTART_COUNT = String(restartCount + 1);

  try {
    const me = await bot.getMe();
    console.log('🤖 Telegram Bot is running: @' + me.username);
  } catch (e) {
    console.error('❌ Telegram getMe failed — token invalid or revoked. Set a fresh BotFather token as TELEGRAM_BOT_TOKEN in Railway Variables.');
  }
  console.log('✅ Features: /pair, /unpair, /start');
})();

// ========== PROCESS HANDLERS ==========
process.on("uncaughtException", (err) => {
  console.error('Uncaught Exception:', err);
});
process.on("unhandledRejection", (err) => {
  console.error('Unhandled Rejection:', err);
});
process.removeAllListeners("warning");
process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('message', (msg) => {
  if (msg === 'shutdown') gracefulShutdown('PM2_SHUTDOWN');
});
