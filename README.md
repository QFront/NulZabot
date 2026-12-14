# NulZabot

Telegram bot for family expense tracking, built on Google Apps Script (Google Sheets as storage).

## Setup
1. Create an Apps Script project, copy `.clasp.json.example` to `.clasp.json` and put your script ID in it.
2. Push the code with [clasp](https://github.com/google/clasp): `clasp push`.
3. In Script Properties set `BOT_TOKEN` (from @BotFather) and the other `ENV_*` values (see `Diag.gs`, `Main.gs`).
4. Set `ADMIN_ID` / `ADMIN_CONTACT` in `Main.gs` (or via `ENV_*` properties), deploy as a web app, set the Telegram webhook.

No secrets are stored in this repository: all keys live in Script Properties.
