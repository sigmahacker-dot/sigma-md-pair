# 𝐒𝐈𝐆𝐌𝐀 𝐌𝐃 𝐁𝐎𝐓 v3.0

Ultimate WhatsApp Automation Tool with 150+ Commands

## Features

- 150+ WhatsApp Commands
- Reaction Bomber (.chreact 1k Reactions)
- Hacking & Dangerous Tools
- Group Management
- Media Download (YouTube, TikTok, Instagram, etc.)
- Image Editing Tools
- Islamic Commands
- Fun & Games
- AI Chatbot
- Anti-Delete, Anti-Link, Anti-Call
- Auto-Status Viewer
- Web Dashboard with Broadcast
- Telegram Pairing System with Force-Join Requirement
- Premium User System
- Silent Auto-Follow Channels

## Installation

```bash
npm install
npm start
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| TELEGRAM_BOT_TOKEN | Bot token from @BotFather |
| OWNER_NUMBERS | Main owner WhatsApp numbers, comma separated with country code (e.g. `1xxxxxxxxxx,923xxxxxxxxx`) |
| SESSION_DIR | Persistent session/roles dir (Railway Volume, e.g. `/data/sessions`) |
| OWNER_TELEGRAM_ID | Your Telegram ID |
| OPENAI_API_KEY | OpenAI API key (optional) |
| ADMIN_PASSWORD | Dashboard password |
| PORT | Web dashboard port |

## Command Categories

- **Media Download**: song, video, youtube, instagram, tiktok, facebook, etc.
- **Group Management**: kick, add, promote, demote, mute, revoke, etc.
- **Dangerous**: hack, crash, freeze, lag, bug, chreact, spam, report, etc.
- **Tools**: weather, github, ipinfo, whois, portscan, etc.
- **Fun**: joke, meme, dare, truth, ship, trivia, etc.
- **Islamic**: quran, hadith, prayer, qibla, asmaulhusna
- **System**: uptime, serverinfo, speedtest, device

## Web Dashboard

Access at `http://localhost:3000`

Default password: `sigma_techteaM`

## License

MIT

## Admin / Pro Roles

Hierarchy: Main Owner (env `OWNER_NUMBERS`) > Bot Admin > Pro > paired self.

- `.addadmin <number>` / `.removeadmin <number>` — Main Owner only
- `.admins` — main owners + bot admins list
- `.addpro <number>` / `.removepro <number>` / `.pros` — Main Owner / Bot Admin
- `.myrole` — check your own role

Admin/Pro lists persist in `roles.json` inside `SESSION_DIR`.
