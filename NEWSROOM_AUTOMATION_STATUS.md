# Agyan360 Newsroom Automation

**Automation source is Google Apps Script, not n8n.** The Apps Script code is stored in `apps-script/Agyan360_Newsroom_Autopilot.gs`.

## Current editorial scope
- AI-only newsroom: AI News/Updates, AI Tools and Reviews, AI How-To, Tutorials, Hacks/Tips, Comparisons, Explainers, Research, Models/Releases, Agents, Automation, AI Business/Economy, Careers/Jobs, Education, Startups, Success Stories, Use Cases, Product Reviews and Events.
- General Hard News, Live News, politics, crime, accidents and unrelated stories are excluded.
- RSS discovery feeds focus on AI news, AI how-to/tutorials, new AI tools and AI creator YouTube feed.
- Groq writes original Hindi article from RSS headline/summary/link; does not claim to read the full source or video. Source attribution and original URL required.
- Gemini editorial image generation via protected Render API; image is uploaded to WordPress media and attached as featured image.
- WordPress post publishing, Google Sheet newsroom log/dedupe, optional Telegram notification.
- Indian Express and Times of India URLs are filtered out of the selected feed items in the script.

## Setup and credentials
Set Apps Script Project Settings → Script Properties:
- `GROQ_API_KEY`
- `WP_ACCESS_TOKEN` (WordPress.com OAuth token with media and post creation permissions)
- `WP_SITE` = `agyan360.wordpress.com`
- `SHEET_ID` (optional if script is bound to a Google Sheet)
- `AGYAN360_API_URL` = `https://agyan360-factcheck-api.onrender.com`
- `AGYAN360_AUTOMATION_TOKEN` (same secret as Render API service)
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (optional)

Run `setup()` once, authorize it, then manually run `runNewsPipeline()` to test. It schedules another run roughly 80 minutes later. Apps Script trigger timing can drift, and 18 successful stories/day is not guaranteed.

## Homepage
The Render static homepage uses the WordPress.com public REST feed. Homepage navigation, SEO title/description, AI editorial positioning and category chips are updated for an AI tools/news/how-to publication; general Hard/Live news labels and breaking strip are removed. AI categories include Tools, How-To, Tutorials, Hacks, Research, Models, Agents, Automation, Business, Careers, Education, Startups and Success Stories. GitHub commit does not itself prove Render has finished deploying.

## Important completion checklist
- Code committed to GitHub: yes.
- Homepage source redesigned and committed: yes.
- Apps Script imported/updated in the actual Google Apps Script project: not verified.
- Script Properties/API keys set in Apps Script/Render: not verified.
- Google categories created/matched in WordPress: not verified.
- RSS/Groq/image upload/WordPress publish/Telegram end-to-end run: not verified.
- Render homepage deployment status after latest commit: not verified.

## Related video and social embeds\n- Article body may append a related YouTube video or public X/Twitter post only when a real relevant URL is present in source/editor research. Do not invent video/post URLs or claim the clip was watched based on RSS metadata. Prefer WordPress-supported native embeds/oEmbed or official embed cards; link out if embedding fails. Keep the embed after the article and source attribution.\n\n## Editorial and copyright guardrails
RSS headlines/snippets are discovery leads, not sufficient proof for every detail. Do not fabricate quotes, dates, figures, eyewitness accounts or claims; do not copy source articles or transcripts. Use original writing and link/credit the source. Attribution does not automatically grant reuse rights; review publisher terms and permissions. The Google News RSS aggregator can still return sources with different reuse terms, so the source filter is not a universal legal guarantee. AI generated news images are illustrations, not documentary photographs or evidence.

## Deployment
The repository is `deep4labs/Hindi-News-Auto-publish`; Render static site is `https://agyan360.onrender.com`. GitHub commits, Render deployment, Apps Script activation, and a successful live test are separate milestones.

## Image API failover and podcast status
- Image API provider order: Gemini image model first, OpenAI Image API fallback when `OPENAI_API_KEY` is configured.
- If both image providers fail, the Apps Script flow logs the image error and continues with a text-only WordPress draft (`imageRequired:false`).
- New protected endpoint: `POST /api/generate-audio`.
- Podcast audio provider: Google Cloud Text-to-Speech, Hindi `hi-IN-Standard-A` by default. Long narration is split into UTF-8-safe chunks, returned as MP3, uploaded to WordPress media, and embedded as an audio player/download link in the article draft.
- Required Render secret: `GOOGLE_TTS_SERVICE_ACCOUNT_JSON` (complete service-account JSON). Enable Cloud Text-to-Speech API and billing; grant the service account permission to call the API. Optional `GOOGLE_TTS_VOICE`.
- Optional image fallback secret: `OPENAI_API_KEY`. Existing `GEMINI_API_KEY` remains primary image provider.
- Required shared secret: `AGYAN360_AUTOMATION_TOKEN` on Render and Apps Script.
- Not yet verified: Render deployment, secret configuration, live provider calls, WordPress media upload, audio playback, and importing the latest Apps Script file into the actual Google Apps Script project.
- Audio is synthetic; the embedded player labels it as AI-generated. This is not yet a standalone podcast RSS feed or a separate podcast distribution submission.


## Repair branch: `fix/newsroom-oauth-and-pipeline`

- Adds a server-side WordPress.com Authorization Code callback to the existing native Node HTTP server (no Express dependency).
- Adds retry/backoff and official AI-source backup RSS feeds.
- Removes podcast generation from Apps Script and Render.
- Corrects Sheets ID fallback, URL/title duplicate checks, Telegram draft wording and recipient validation.
- Keeps the WordPress post status fixed to `draft`.
- The OAuth callback requires new Render environment variables and a matching WordPress Developer Console redirect URI. See `api/README.md`.
- This branch has not been deployed or tested against live WordPress credentials, provider API keys, Google Sheets or Telegram.
