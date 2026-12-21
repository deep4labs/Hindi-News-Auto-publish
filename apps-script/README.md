# Agyan360 Newsroom — Google Apps Script

This is the current Apps Script runtime for the Agyan360 multi-topic Hindi newsroom. It does not require n8n.

## Current source

Use only `Agyan360_Newsroom_Autopilot.gs` for the current workflow. `Agyan360_AI_News_Autopilot.gs` is an older legacy script and is not the production entry point.

## Pipeline

AI-only RSS source mix (model launches, tools, research, work productivity, kids/students, home/family, homemakers, seniors/accessibility, business, creators, healthcare, privacy/safety, agents) → publisher page → article extraction → high-value Hindi AI news/explainer via Groq/Gemini/OpenRouter → numeric/source check → fresh AI image or relevant WordPress gallery fallback → public post → Sheets → Telegram `@agyan360`.

WordPress status is `publish`. The pipeline rejects vague non-AI, clickbait, rumor and low-importance items; importance scoring prioritizes substantial model/tool/research, safety/policy, real-world use and productivity updates. Editorial angle tags vary across professionals, students/kids, home/family/homemakers, older adults, small business, creators and safety/accessibility. A daily angle counter favors less-covered audiences. Code caps publication at 18/day; an 80-minute trigger yields roughly 18 opportunities. Automatic schedule remains disabled by default.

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
- `TELEGRAM_CHANNEL_ID`: a public channel `@username` or private channel ID beginning `-100`. The bot must be an administrator with Post Messages permission. The bot username and private `TELEGRAM_CHAT_ID` are not channel destinations. The code's channel default is `@agyan360`; verify it is the intended channel and the bot has posting rights.

## One-time install / safe first run

1. Open the current source file in GitHub and copy the complete Raw file into the target Apps Script editor, replacing the editor contents once.
2. Save.
3. Run `stopAutoRun()` once. This sets `AUTO_RUN_ENABLED=false` and removes old pipeline triggers.
4. Run `setup()` once.
5. Run `testWPToken()` (read-only: checks the site's posts endpoint; it does not create a post). If it reports `invalid_token`, use the Agyan360 Render OAuth start page to create a new token; do not use a ChatGPT connector token, Client ID, Client Secret or authorization code.
6. Run `testTelegramToken()` (read-only `getMe`; no message is sent).
7. Set `TELEGRAM_CHANNEL_ID` and add the bot to that channel as an administrator with Post Messages permission; then run `testTelegramBroadcast()` (read-only `getChat` and `getChatMember`; no message is sent).
8. Run `seedAIGalleryAll()` once. It automatically generates/uploads 2 images per batch, with a 2-minute pause, and schedules the next batch until all 25 are saved. If a provider error interrupts, fix the key/quota and run `continueAIGallerySeed()` to resume at the saved index. Verify the WordPress Media Library contains 25 items with `AGYAN360_AI_GALLERY` in their description.
9. Run `runNewsPipeline()` once manually. **This creates a public WordPress post and attempts a Telegram channel broadcast.**
10. Verify article importance/angle, featured image relevance, WordPress post, Newsroom Log and channel message. Only after these live checks pass, run `startAutoRun()` to enable recurring public publication.

## Logs and safety

- `FEED_SCAN`: per-feed item/duplicate/rejection counts.
- `ARTICLE_CONTENT_READY` / `ARTICLE_FETCH_REJECT`: publisher article extraction result.
- `FACT_CHECK_REJECT`: generated numbers not found in publisher evidence.
- `PUBLISHED`: WordPress returned a post ID and explicitly confirmed `status=publish`.
- `TELEGRAM_BROADCAST_SENT`, `TELEGRAM_BROADCAST_SKIPPED`, `TELEGRAM_BROADCAST_ERROR`: public channel delivery state.
- `IMAGE_GENERATED`: fresh AI image was generated and uploaded.
- `IMAGE_GENERATION_FAILED`: fresh image provider failed; the gallery fallback is now being attempted.
- `IMAGE_GALLERY_FALLBACK_USED`: relevant gallery media ID selected while excluding recent 25 IDs where possible.
- `AI_GALLERY_SEEDED`: a unique topical image was generated and saved to WordPress Media Library.
- `IMAGE_ERROR`: both fresh generation and gallery selection failed; image remains optional.
- `DAILY_TARGET_REACHED`: 18 public posts already made today.

The numeric guard is conservative consistency checking, not independent fact verification. The system does not independently verify every fact, quote or implication. Because public publishing is enabled, articles go live without a separate human approval step; monitor them and promptly correct/remove errors. Keep all tokens in Script Properties, never in source code or GitHub.
