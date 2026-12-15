/**
 * SIGMA MD — Telegram pair bot (Yawar Rawi spec, 2026-12-15)
 * /start -> welcome + WhatsApp channel join gate
 * [I Have Joined] -> old message vanishes, new pair message appears
 * [Pair] -> asks number -> loading animation -> pair code + Copy button
 * Code auto-refreshes on the SAME WhatsApp socket before it expires;
 * the fresh code is pushed to the same Telegram chat automatically.
 * Runs only when TELEGRAM_BOT_TOKEN is set (Railway Variables).
 * No extra dependency: Telegram Bot API over built-in fetch, long polling.
 */
const CHANNEL_URL = process.env.WHATSAPP_CHANNEL_URL ||
  'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I';
const PAIR_URL = process.env.PAIR_URL ||
  'https://sigma-md-pair-production.up.railway.app/pair';

function welcomeText(name) {
  return [
    '☠️ <b>SIGMA MD BOT</b> ☠️',
    '',
    `Assalam o Alaikum <b>${name || 'Boss'}</b> 😎`,
    'WhatsApp bot pair karne se pehle hamara channel join karo.',
    'Join karke <b>I Have Joined</b> dabao — phir pair code milega.',
    '',
    '⚡ 809 commands · loading animation · attitude mode ON',
  ].join('\n');
}
function pairText() {
  return [
    '☠️ <b>SIGMA MD — PAIR TERMINAL</b> ☠️',
    '',
    'Neeche <b>Pair</b> dabao, apna WhatsApp number country code ke saath bhejo.',
    'Example: <code>923001234567</code>',
    '',
    'Code yahin ayega, copy button ke saath. Expire honay se pehle naya code khud aa jayega.',
  ].join('\n');
}
function codeText(number, code) {
  return [
    '☠️ <b>SIGMA MD PAIR CODE</b> ☠️',
    '',
    `📱 Number: <code>+${number}</code>`,
    `🔑 Code: <code>${code}</code>`,
    '',
    'WhatsApp → Linked Devices → Link with phone number → yeh code dalo.',
    '⏳ Code expire honay se pehle naya code yahin khud aa jayega.',
  ].join('\n');
}
const LOADING = [
  '⏳ <b>SIGMA MD</b> ▱▱▱▱▱ 0%',
  '⏳ <b>SIGMA MD</b> ▰▱▱▱▱ 25% — server lock…',
  '⏳ <b>SIGMA MD</b> ▰▰▱▱▱ 50% — WhatsApp handshake…',
  '⏳ <b>SIGMA MD</b> ▰▰▰▱▱ 75% — code generate…',
  '⏳ <b>SIGMA MD</b> ▰▰▰▰▰ 100% — almost there 😎',
];

function createTelegramBot({ token, requestPair, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)) }) {
  const api = async (method, body) => {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new Error(method + ': ' + (data.description || res.status));
    return data.result;
  };
  const awaitingNumber = new Map(); // chatId -> true
  const codeMsg = new Map();        // chatId -> message_id of live code msg

  async function sendCode(chatId, number, code) {
    const markup = { inline_keyboard: [[
      { text: '📋 Copy Code', copy_text: { text: code } },
      { text: '🌐 Pair Website', url: PAIR_URL },
    ]] };
    const old = codeMsg.get(chatId);
    if (old) {
      try {
        await api('editMessageText', { chat_id: chatId, message_id: old, text: codeText(number, code), parse_mode: 'HTML', reply_markup: markup });
        return old;
      } catch { /* fall through to fresh message */ }
    }
    const m = await api('sendMessage', { chat_id: chatId, text: codeText(number, code), parse_mode: 'HTML', reply_markup: markup });
    codeMsg.set(chatId, m.message_id);
    return m.message_id;
  }

  async function handleMessage(msg) {
    const chatId = msg.chat.id;
    const text = (msg.text || '').trim();
    if (text.startsWith('/start')) {
      awaitingNumber.delete(chatId);
      await api('sendMessage', {
        chat_id: chatId, text: welcomeText(msg.from?.first_name), parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [
          [{ text: '📢 Join WhatsApp Channel', url: CHANNEL_URL }],
          [{ text: '✅ I Have Joined', callback_data: 'joined' }],
        ] },
      });
      return;
    }
    if (!awaitingNumber.get(chatId)) return;
    const number = text.replace(/\D/g, '').replace(/^00/, '');
    if (!/^[1-9]\d{9,14}$/.test(number)) {
      await api('sendMessage', { chat_id: chatId, parse_mode: 'HTML',
        text: '❌ Number sahi bhejo country code ke saath, + ya space nahi.\nExample: <code>923001234567</code>' });
      return;
    }
    awaitingNumber.delete(chatId);
    const load = await api('sendMessage', { chat_id: chatId, text: LOADING[0], parse_mode: 'HTML' });
    let frame = 0;
    const anim = setInterval(() => {
      frame = Math.min(frame + 1, LOADING.length - 1);
      api('editMessageText', { chat_id: chatId, message_id: load.message_id, text: LOADING[frame], parse_mode: 'HTML' }).catch(() => {});
    }, 700);
    try {
      const { code, alreadyLinked } = await requestPair(number, (fresh) => {
        sendCode(chatId, number, fresh).catch(() => {});
      });
      clearInterval(anim);
      await api('deleteMessage', { chat_id: chatId, message_id: load.message_id }).catch(() => {});
      if (alreadyLinked) {
        await api('sendMessage', { chat_id: chatId, parse_mode: 'HTML',
          text: `✅ <b>+${number}</b> pehle se linked hai Yawar Rawi style 😎\nWhatsApp par <code>.menu</code> bhejo.` });
      } else {
        await sendCode(chatId, number, code);
      }
    } catch (e) {
      clearInterval(anim);
      await api('editMessageText', { chat_id: chatId, message_id: load.message_id, parse_mode: 'HTML',
        text: '❌ Code nahi aya: ' + e.message + '\nDobara <b>Pair</b> dabao.',
        reply_markup: { inline_keyboard: [[{ text: '🔗 Pair', callback_data: 'pair' }]] } }).catch(() => {});
    }
  }

  async function handleCallback(cb) {
    const chatId = cb.message.chat.id;
    await api('answerCallbackQuery', { callback_query_id: cb.id }).catch(() => {});
    if (cb.data === 'joined') {
      // old message vanishes, fresh pair message appears (spec)
      await api('deleteMessage', { chat_id: chatId, message_id: cb.message.message_id }).catch(() => {});
      await api('sendMessage', { chat_id: chatId, text: pairText(), parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '🔗 Pair', callback_data: 'pair' }]] } });
    } else if (cb.data === 'pair') {
      awaitingNumber.set(chatId, true);
      await api('sendMessage', { chat_id: chatId, parse_mode: 'HTML',
        text: '📱 Apna WhatsApp number bhejo country code ke saath.\nExample: <code>923001234567</code>' });
    }
  }

  async function poll() {
    let offset = 0;
    console.log('SIGMA MD Telegram pair bot polling…');
    for (;;) {
      try {
        const updates = await api('getUpdates', { offset, timeout: 50, allowed_updates: ['message', 'callback_query'] });
        for (const u of updates) {
          offset = u.update_id + 1;
          try {
            if (u.message) await handleMessage(u.message);
            else if (u.callback_query) await handleCallback(u.callback_query);
          } catch (e) { console.log('telegram update error', e.message); }
        }
      } catch (e) {
        console.log('telegram poll error (retrying)', e.message);
        await sleep(5000);
      }
    }
  }
  return { poll, handleMessage, handleCallback, _awaitingNumber: awaitingNumber };
}

module.exports = { createTelegramBot, welcomeText, pairText, codeText, LOADING, CHANNEL_URL };
