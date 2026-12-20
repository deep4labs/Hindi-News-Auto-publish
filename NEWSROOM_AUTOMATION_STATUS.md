# Agyan360 Newsroom Automation

**Automation source is Google Apps Script, not n8n.** The Apps Script code is stored in `apps-script/Agyan360_Newsroom_Autopilot.gs`.

## Planned/implemented in source
- AI knowledge articles: tools, how-to, hacks, success stories, updates, careers, automation, AI business.
- Main hard news and live/developing news: public affairs/government decisions, politics, economy/business, courts/law, crime/security, accidents/disasters, weather, health, education, science/technology.
- Category list intentionally has **no National or International category**.
- RSS discovery feeds: AI topic search, broad hard-news search, live updates, business/economy, tech/science/health/education, plus Vaibhav Sisinty public YouTube channel RSS.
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
The Render static homepage uses the WordPress.com public REST feed. Its newest post is shown as the lead story and breaking strip; category filters are aligned to the newsroom taxonomy. This repository change does not itself prove Render has finished deploying.

## Important completion checklist
- Code committed to GitHub: yes.
- Homepage source redesigned and committed: yes.
- Apps Script imported/updated in the actual Google Apps Script project: not verified.
- Script Properties/API keys set in Apps Script/Render: not verified.
- Google categories created/matched in WordPress: not verified.
- RSS/Groq/image upload/WordPress publish/Telegram end-to-end run: not verified.
- Render homepage deployment status after latest commit: not verified.

## Editorial and copyright guardrails
RSS headlines/snippets are discovery leads, not sufficient proof for every detail. Do not fabricate quotes, dates, figures, eyewitness accounts or claims; do not copy source articles or transcripts. Use original writing and link/credit the source. Attribution does not automatically grant reuse rights; review publisher terms and permissions. The Google News RSS aggregator can still return sources with different reuse terms, so the source filter is not a universal legal guarantee. AI generated news images are illustrations, not documentary photographs or evidence.

## Deployment
The repository is `deep4labs/Hindi-News-Auto-publish`; Render static site is `https://agyan360.onrender.com`. GitHub commits, Render deployment, Apps Script activation, and a successful live test are separate milestones.