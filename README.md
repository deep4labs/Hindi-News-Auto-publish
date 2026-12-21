# अGyan360 Newsroom

Agyan360 Hindi newsroom automation uses Google Apps Script and a small Node API hosted on Render.

## Pipeline

RSS discovery → Hindi article generation → Gemini image generation → WordPress **Draft** → Google Sheets log → Telegram notification.

- Text provider order: Groq → Gemini → OpenRouter.
- RSS requests retry with backoff and include additional AI publisher feeds.
- Generated articles must be fact-limited to the supplied RSS data; thin or unsupported stories should be rejected.
- WordPress posts are always created with status draft. Nothing is auto-published.
- Podcast/audio generation is disabled and removed from the newsroom workflow.
- Duplicate checks use normalized source URLs and RSS titles.
- Apps Script schedules the next run with after(80 * 60 * 1000); Apps Script treats this as a minimum delay, so exact wall-clock timing can drift.

## Source files

- Apps Script: apps-script/Agyan360_Newsroom_Autopilot.gs
- Render API: api/server.js
- Render API setup: api/README.md
- Operational status: NEWSROOM_AUTOMATION_STATUS.md

GitHub commits do not automatically update the separate Google Apps Script project. Copy/import the reviewed Apps Script source into the actual Apps Script editor.

## Security

Never commit API keys, WordPress OAuth secrets, access tokens, Telegram bot tokens, or the shared image-API token. Rotate any credentials previously exposed. Configure secrets only in Apps Script Project Settings or Render Environment.

## Verification status

The repair branch contains source changes and static syntax parsing was performed. Live OAuth, WordPress media/post creation, AI provider calls, Sheets writes, and Telegram delivery still require the owner's credentials and an end-to-end run.
