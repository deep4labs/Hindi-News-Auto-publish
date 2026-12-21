# अGyan360 Newsroom

Agyan360 Hindi newsroom automation uses Google Apps Script and a small Node API hosted on Render.

## Pipeline

RSS discovery → source-quality gate → Hindi article generation → optional featured image → WordPress **Draft** → Google Sheets log → Telegram notification.

- Text provider order: Groq (OpenAI GPT-OSS 120B) → Gemini 3.8 Flash → OpenRouter.
- RSS feeds retry with backoff. The YouTube creator feed is not used for article publishing because its RSS teasers are not sufficient source evidence.
- RSS teaser length is no longer treated as proof of article substance. Google News article links are resolved to the real publisher URL; the publisher page is fetched and structured article text is extracted from JSON-LD or the article/main HTML before AI writing. Publisher text shorter than 700 characters is rejected.
- Direct publisher feeds (OpenAI, Google AI, Hugging Face, The Verge, Ars Technica, TechCrunch, BBC, Engadget, Variety, The Hollywood Reporter, PC Gamer and IGN) are prioritized over Google News aggregator links.
- Up to 10 candidates are tried per run. On a Google News HTTP 429, the resolver is paused for 30 minutes; direct publisher feeds continue to be processed.
- Each feed logs fetched, accepted, duplicate, source-rejected and blocked counts. Each candidate logs ARTICLE_CONTENT_READY, ARTICLE_FETCH_REJECT or ARTICLE_FETCH_SKIP with the reason. Social-platform posts/creator feeds are rejected as article sources.
- AI must reject thin teasers and cannot claim to have opened or read the full linked article. Articles are limited to facts in the supplied RSS title and summary.
- WordPress posts are always created with status `draft`. Nothing is auto-published.
- Featured-image generation is optional. The Render API tries Gemini image generation first and OpenAI image generation second when the relevant keys are configured. When the image provider has no quota and no fallback key is configured, the draft may be created without an image.
- Duplicate checks use normalized source URLs and RSS titles; stored URL properties are read as an object, not as an array.
- Automatic scheduling is **off by default**. Run `startAutoRun()` to enable the 80-minute minimum-delay schedule, or `stopAutoRun()` to disable it and remove its triggers.

## Source files

- Apps Script: `apps-script/Agyan360_Newsroom_Autopilot.gs`
- Render API: `api/server.js`
- Render API setup: `api/README.md`
- Operational status: `NEWSROOM_AUTOMATION_STATUS.md`

GitHub commits do not automatically update the separate Google Apps Script project. Copy/import the reviewed Apps Script source into the actual Apps Script editor, then run `stopAutoRun()` once to remove any old recurring trigger before testing.

## Security

Never commit API keys, WordPress OAuth secrets, access tokens, Telegram bot tokens, or the shared image-API token. Rotate any credentials previously exposed. Configure secrets only in Apps Script Project Settings or Render Environment.

## Verification status

The Apps Script source was parsed and its key safety invariants were checked. A GitHub Actions workflow has also been added for ongoing syntax checks. Live WordPress scope access, media/post creation, AI provider calls, Sheets writes, and Telegram delivery still require the owner's credentials and an end-to-end run. A successful GitHub commit is not proof of a live pipeline run.
