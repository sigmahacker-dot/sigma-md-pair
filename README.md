# SIGMA MD — Pairing Terminal + Full Bot ⚡

Hacker-style WhatsApp pairing website + full SIGMA MD bot core (Baileys).
Live: https://sigma-md-pair-production.up.railway.app/pair

## Bot (after linking)
Send **`.menu`** on WhatsApp — original SIGMA loading animation (0%→100%
edit frames), banner image menu, category menus, **`.allmenu`** lists all
**809 commands**:

- 👑 Owner: public/private mode, block/unblock, autoread/autotyping/
  autorecording/autopresence/autoreact/anticall/antidelete/chatbot toggles,
  setprefix, setprofile, restart
- 👥 Group: add/kick/promote/demote (+all), mute/unmute, opentime/closetime,
  tagall/hidetag/tagadmin, linkgc/resetlink, setname/setdesc/setppgc,
  join/leave/creategc, accept, poll, welcome/goodbye, antilink, antibug,
  warn (3 = kick), checkadmin, delete, react, getpp/getbio
- 🤖 AI: ai/gpt/gemini/deepseek chat, imagine/flux image, rewrite, aidetect
- ⬇️ Download: song/play/video/ytmp3/ytmp4/yts, tiktok, lyrics, movie,
  wallpaper, reddit, apk/spotify/pinterest search
- 🛠️ Tools: ping (edit animation), alive/runtime, calc, qr, translate,
  weather, wiki, define, github, npm, crypto, currency, shorturl, base64/
  binary/hex/morse, password, whois, dnslookup, ssweb, serverinfo,
  speedtest, tts, reminder, news, recipe, book
- 🎉 Fun + games: joke, quote, fact, trivia, riddle, truth/dare, 8ball,
  coinflip, dice, rps, slot, ship, roast/compliment, hack animation,
  emojimix, meme, tictactoe, guess, wordchain
- 🕌 Islamic: quran (random or 2:255), hadith, dua, prayer, qibla,
  asmaulhusna, poetry/shayari
- 🎌 Anime: waifu/neko + reaction images, anime/manga search, character art
- 🖼️ Image: sticker (image or text), toimg, tomp3/tomp4/tovn, blur/
  grayscale/invert/flip/crop/enlarge/cartoon, brat, qc, wm, wallpapers
- 🏢 Logo: logo/neon/glitch/gold/3dtext/fire/galaxy + 20 more text effects

Not ported (deliberate): bug/crash payloads, mass-report ban, spam/bomb
commands, SIM/CNIC/stalk privacy lookup, ccgen, tempmail, view-once bypass.
Those reply "disabled" instead of running.

External-API commands fail honestly with an error — no fake results.

## Stable pairing (code expire scene fix)
- One socket per number — re-request returns the **same live code**, never a
  competing socket (440 conflict kills codes).
- Code requested only after the WhatsApp socket is connecting, not on a
  blind timer.
- WhatsApp codes are short-lived by design: a **fresh code is auto-issued
  on the same socket** before expiry and pushed to the page.
- 515 restart reconnects with same auth; session wiped only on real logout.
- Linked sessions restore on boot; per-number settings (mode/prefix/toggles)
  persist in `sessions/<number>/sigma-settings.json`.

## Deploy (Railway)
1. New service from this repo (or add to existing project). Push to `main`
   auto-deploys when the GitHub integration is connected.
2. Generate a public domain (Settings → Networking → Generate Domain).
   Pair page = `/pair`, health = `/health`, command stats = `/api/commands`.
3. Recommended: attach a Volume mounted at `/data` and set
   `SESSION_DIR=/data/sessions` so linked sessions survive redeploys.
4. `nixpacks.toml` adds ffmpeg for tomp3/tomp4/tovn.

## Test
`npm test` — syntax check + mock-sock command tests (menu animation,
allmenu, ping/alive/calc, blocked commands, group tagall, sticker, games).
