# SIGMA MD — Pairing Terminal ⚡

Hacker-style WhatsApp pairing website + bot core (Baileys).

## Stable pairing (code expire scene fix)
- One socket per number — re-request returns the **same live code**, never a competing socket (440 conflict kills codes).
- Code requested only after the WhatsApp socket is connecting, not on a blind timer.
- WhatsApp codes are short-lived by design: a **fresh code is auto-issued on the same socket** before expiry and pushed to the page.
- 515 restart reconnects with same auth; session wiped only on real logout.

## Deploy (Railway)
1. New service from this repo (or add to existing project).
2. Generate a public domain (Settings → Networking → Generate Domain). Pair page = `/pair`.
3. Optional but recommended: attach a Volume mounted at `/data` and set `SESSION_DIR=/data/sessions` so linked sessions survive redeploys.

## Commands after linking
`.menu` · `.ping` · `.alive` · `.owner`
