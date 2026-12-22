const fs = require('fs')

// SIGMA MD BOT Configuration
global.owner = ["923211331372"] // Primary Owner Number
global.ownerNumber = "923211331372"
global.botName = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.botname = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.BOT_NAME = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.ownername = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.OWNER_NAME = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.creatorName = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.author = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.packname = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃"
global.footer = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"
global.bankowner = "𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓"

global.status = true // public
global.xprefix = '.'
global.prefa = ['.']
global.themeemoji = '🤞'
global.location = "Pakistan"

// Media & Links
global.thumbnail = 'https://files.catbox.moe/2c4kji.png'
global.startimage = 'https://files.catbox.moe/2c4kji.png'
global.gambar = "https://files.catbox.moe/2c4kji.png"
global.richpp = 'https://files.catbox.moe/2c4kji.png'
global.link = "https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I"
global.wagc = 'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I'
global.whatsappChannel = 'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I'
global.autoFollowChannels = [
    'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I',
    'https://whatsapp.com/channel/0029Vb8pZZq0wajvQilzCJ3s',
    'https://whatsapp.com/channel/0029Vb93GjN9WtC3I4lIzQ24'
]
global.channelLinks = {
    official: 'https://whatsapp.com/channel/0029VbE0bx5BKfhvceuZrE1I',
    agency: 'https://whatsapp.com/channel/0029Vb8pZZq0wajvQilzCJ3s',
    aiImages: 'https://whatsapp.com/channel/0029Vb93GjN9WtC3I4lIzQ24'
}

// Telegram
global.tgOwnerId = "7772866054"
global.tgJoinChannel = "@teamsigmapack"
global.tgJoinLink = "https://t.me/teamsigmapack"

// Messages
global.mess = {
    wait: "⏳ Processing... Please wait.",
    success: "✅ *SUCCESS BY 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓*",
    on: "✅ *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 ACTIVE*",
    off: "❌ *𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 OFFLINE*",
    prem: "💎 *This is a PREMIUM feature.*",
    query: {
        text: "Please provide text!",
        link: "Please provide a link!",
    },
    error: {
        fitur: "Sorry, this feature is currently having issues.",
    },
    only: {
        group: "This command can only be used in groups!",
        private: "This command can only be used in private chats!",
        owner: "This command is restricted to the OWNER only!",
        admin: "This command is restricted to ADMINS only!",
        badmin: "Please make the bot an admin first!",
        premium: "This feature is for PREMIUM users only!"
    }
}

// Bot Settings
global.autoRecording = false
global.autoTyping = false
global.autoread = false
global.autobio = false // default off (lag): .autobio on se chalega
global.anti92 = false 
global.autoswview = false // default off (lag)

let file = require.resolve(__filename)
fs.watchFile(file, () => {
    fs.unwatchFile(file)
    console.log('\x1b[0;32m'+__filename+' \x1b[1;32mupdated!\x1b[0m')
    delete require.cache[file]
    require(file)
})
