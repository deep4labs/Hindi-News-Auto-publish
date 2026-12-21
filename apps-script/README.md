# Agyan360 Newsroom — Google Apps Script

This is the current Apps Script runtime for the Agyan360 multi-topic Hindi newsroom. It does not require n8n.

## Current source

Use only `Agyan360_Newsroom_Autopilot.gs` for the current workflow. `Agyan360_AI_News_Autopilot.gs` is an older legacy script and is not the production entry point.

## Pipeline

RSS feeds → publisher article page → article text extraction → Hindi article via Groq/Gemini/OpenRouter → source-number consistency check → optional Render image generation → WordPress Draft → Google Sheets → Telegram.

WordPress status is hardcoded to `draft`. The code does not auto-publish. The automation schedule is disabled by default.

## Script Properties

Required:
- `WP_ACCESS_TOKEN`: WordPress.com OAuth access token with `posts`, `media` and `taxonomy` permissions, created by the Agyan360 Render OAuth callback.
- `WP_SITE`: `agyan360.wordpress.com`.
- `AGYAN360_API_URL`: `https://agyan360-factcheck-api.onrender.com`.
- `AGYAN360_AUTOMATION_TOKEN`: same secret configured on the Render API service.
- `SHEET_ID` or `NEWS_LOG_SHEET_ID`: target Google Sheet ID, unless the Apps Script project is bound to the sheet.

At least one text provider key:
- `GROQ_API_KEY`
- `GEMINI_API_KEY`
- `OPENROUTER_API_KEY` plus optional `OPENROUTER_MODEL`

Optional Telegram:
- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`: numeric user/group ID or an `@channel` username. It is not the bot username.

## One-time install / safe first run

1. Open the current source file in GitHub and copy the complete Raw file into the target Apps Script editor, replacing the editor contents once.
2. Save.
3. Run `stopAutoRun()` once. This sets `AUTO_RUN_ENABLED=false` and removes old pipeline triggers.
4. Run `setup()` once.
5. Run `testWPToken()` (read-only: checks the site's posts endpoint; it does not create a post). If it reports `invalid_token`, use the Agyan360 Render OAuth start page to create a new token; do not use a ChatGPT connector token, Client ID, Client Secret or authorization code.
6. If Telegram is configured, run `testTelegramToken()` (read-only `getMe` call; it verifies the raw BotFather token and sends no message). A 404 points to an invalid/revoked or incorrectly formatted BotFather token; the test does not use the chat ID. A chat-ID problem is checked when `sendMessage` runs. The token test removes a pasted `Bearer ` prefix and surrounding quotes, then checks the raw BotFather token format.
7. Run `runNewsPipeline()` once manually.
8. Check the `Newsroom Log` sheet and WordPress Drafts.
9. Only after a successful manual run, run `startAutoRun()` to enable the recurring schedule.

## Logs and safety

- `FEED_SCAN`: per-feed item/duplicate/rejection counts.
- `ARTICLE_CONTENT_READY` / `ARTICLE_FETCH_REJECT`: publisher article extraction result.
- `FACT_CHECK_REJECT`: generated numbers not found in publisher evidence.
- `DRAFT_CREATED`: WordPress returned a post ID and draft creation was recorded.
- `IMAGE_ERROR`, `TELEGRAM_ERROR`, `TELEGRAM_SKIPPED`: optional media/notification state.

The numeric guard is conservative consistency checking, not independent fact verification. Manual editorial review remains necessary. Keep all tokens in Script Properties, never in source code or GitHub.
