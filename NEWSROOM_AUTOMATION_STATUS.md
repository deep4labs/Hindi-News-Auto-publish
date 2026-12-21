# Agyan360 Newsroom Automation — Repair Status

## Architecture

Google Apps Script is the automation runtime (not n8n). Render hosts the protected image/fact-check API and WordPress OAuth callback.

## Required pipeline

RSS → Hindi article → Gemini image → WordPress Draft → Google Sheets → Telegram.

## Changes in repair branch

- WordPress OAuth 2.0 Authorization Code Flow is handled by the existing native Node HTTP server.
- OAuth state is signed and time-limited; the client secret stays in Render environment variables.
- RSS feeds retry with exponential backoff; official AI publisher feeds are included as additional sources.
- Podcast generation is removed from Apps Script and Render; the legacy audio route returns HTTP 410.
- WordPress post status remains hardcoded to draft.
- Google Sheets supports NEWS_LOG_SHEET_ID and falls back to SHEET_ID.
- Duplicate detection checks normalized source URLs and RSS titles.
- Telegram notification says “Draft Created”, validates destination format, and logs Telegram delivery errors.
- Apps Script uses the 80-minute after() trigger. This is a minimum delay; Google may run it later.

## WordPress OAuth setup still required

1. Rotate the previously exposed WordPress OAuth client secret.
2. Register https://agyan360-factcheck-api.onrender.com/auth/wp/callback as the application's redirect URI.
3. Configure WP_CLIENT_ID, WP_CLIENT_SECRET, WP_REDIRECT_URI, WP_OAUTH_STATE_SECRET, and WP_SITE_SLUG in Render.
4. Deploy the reviewed branch.
5. Open /auth/wp/start, authorize the site, and store the displayed token in Apps Script Script Properties as WP_ACCESS_TOKEN.
6. Set NEWS_LOG_SHEET_ID (or SHEET_ID) and all required provider/Telegram secrets in Apps Script.
7. Run testWPToken(); only proceed when it returns HTTP 200.
8. Run one manual pipeline execution and verify Draft, Sheet row, featured image, and Telegram notification.

## Not yet verified

- Live WordPress OAuth token exchange and /me/ authentication.
- WordPress media upload and draft creation.
- Gemini/Groq/OpenRouter calls using the owner's keys.
- Google Sheets write access and Telegram delivery.
- Apps Script project import and trigger installation.

A successful GitHub commit or Render deploy is not proof of a successful end-to-end newsroom run.
