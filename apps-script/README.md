# Agyan360 Newsroom — Google Apps Script

This is the current Apps Script runtime for the Agyan360 multi-topic Hindi newsroom. It does not require n8n.

## Current source

Use only `Agyan360_Newsroom_Autopilot.gs` for the current workflow. `Agyan360_AI_News_Autopilot.gs` is an older legacy script and is not the production entry point.

## Pipeline

RSS feeds → publisher article page → article text extraction → Hindi article via Groq/Gemini/OpenRouter → source-number consistency check → optional Render image generation → WordPress public post → Google Sheets → Telegram channel broadcast.

WordPress status is hardcoded to `publish`. Each accepted story becomes public as soon as WordPress confirms `status=publish`. The automatic 80-minute schedule is still disabled by default; `runNewsPipeline()` itself publishes a public post when run manually.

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
- `TELEGRAM_CHANNEL_ID`: a public channel `@username` or private channel ID beginning `-100`. The bot must be an administrator with Post Messages permission. The bot username and private `TELEGRAM_CHAT_ID` are not channel destinations.

## One-time install / safe first run

1. Open the current source file in GitHub and copy the complete Raw file into the target Apps Script editor, replacing the editor contents once.
2. Save.
3. Run `stopAutoRun()` once. This sets `AUTO_RUN_ENABLED=false` and removes old pipeline triggers.
4. Run `setup()` once.
5. Run `testWPToken()` (read-only: checks the site's posts endpoint; it does not create a post). If it reports `invalid_token`, use the Agyan360 Render OAuth start page to create a new token; do not use a ChatGPT connector token, Client ID, Client Secret or authorization code.
6. Run `testTelegramToken()` (read-only `getMe`; no message is sent).
7. Set `TELEGRAM_CHANNEL_ID` and add the bot to that channel as an administrator with Post Messages permission; then run `testTelegramBroadcast()` (read-only `getChat` and `getChatMember`; no message is sent).
8. Run `runNewsPipeline()` once manually. **This creates a public WordPress post and attempts a Telegram channel broadcast.**
9. Verify the published post, image, Newsroom Log and channel message. Only after these live checks pass, run `startAutoRun()` to enable recurring public publication.

## Logs and safety

- `FEED_SCAN`: per-feed item/duplicate/rejection counts.
- `ARTICLE_CONTENT_READY` / `ARTICLE_FETCH_REJECT`: publisher article extraction result.
- `FACT_CHECK_REJECT`: generated numbers not found in publisher evidence.
- `PUBLISHED`: WordPress returned a post ID and explicitly confirmed `status=publish`.
- `TELEGRAM_BROADCAST_SENT`, `TELEGRAM_BROADCAST_SKIPPED`, `TELEGRAM_BROADCAST_ERROR`: public channel delivery state.
- `IMAGE_ERROR`: optional featured-image state.

The numeric guard is conservative consistency checking, not independent fact verification. The system does not independently verify every fact, quote or implication. Because public publishing is enabled, articles go live without a separate human approval step; monitor them and promptly correct/remove errors. Keep all tokens in Script Properties, never in source code or GitHub.
