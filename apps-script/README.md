# Agyan360 AI News Autopilot — Apps Script

This is a **Google Apps Script implementation**, not an n8n workflow. It uses Google News RSS searches about AI and Vaibhav Sisinty's public YouTube channel RSS as topic leads, Groq to draft original Hindi AI explainers, WordPress.com to save them as **Drafts**, a Google Sheet for run/deduplication logs, and optional Telegram draft alerts.

## What it does
- Re-schedules itself approximately every 80 minutes (target cadence ≈18 runs/day; Apps Script trigger timing can drift).
- Reads two public RSS feeds and chooses a fresh item.
- Uses Groq model `openai/gpt-oss-120b` to produce a structured, original Hindi AI-focused article.
- Rejects unrelated/general hard-news topics and restricts category to AI Tools, AI How-To, AI Hacks, AI Success Stories, AI Updates, AI Careers, AI Automation, AI Business.
- Saves WordPress posts as **draft**, not public posts.
- Logs source/article/status/post ID in the `AI News Log` sheet and avoids repeating URLs already drafted.
- Sends Telegram notification only if bot token and chat ID are set.

## Setup (one-time)
1. Open Google Apps Script, create/open the project that should run this automation.
2. Copy the contents of `Agyan360_AI_News_Autopilot.gs` into its editor and save.
3. In **Project Settings → Script Properties**, add:
   - `GROQ_API_KEY` — your Groq API key
   - `WP_ACCESS_TOKEN` — WordPress.com OAuth access token with permission to create posts on `agyan360.wordpress.com`
   - `WP_SITE` — `agyan360.wordpress.com`
   - `SHEET_ID` — target Google Sheet ID (optional if the script is bound to that Sheet)
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — optional; bot must be able to message the channel/group
4. Run `setup()` once and approve Google permissions.
5. Run `runNewsPipeline()` manually once. Check the `AI News Log` tab and WordPress Drafts.
6. If the test succeeds, the script creates a one-shot trigger and reschedules itself after each run.

## Important safety and accuracy notes
- Draft-only is intentional. Review the article, factual claims, category, and source before publishing.
- RSS provides headline/summary/link, not full article or video transcript. The AI must not claim it read/watched the full source.
- Public RSS items are discovery leads; this script generates new writing and links/credits the source. Do not republish source text or transcript without permission.
- The 80-minute cadence is a target, not a guarantee of 18 publishable articles/day. Feed volume, duplicates, model rejection, quota and API errors can reduce output.
- Test WordPress OAuth permissions and category mapping in your actual WordPress site. This source file has been committed to GitHub, but it has **not** been installed into your Apps Script project, authorized, triggered, or run end-to-end by this commit.
