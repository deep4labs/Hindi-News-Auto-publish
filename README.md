# अGyan360 Newsroom

Google Apps Script newsroom automation with a small Node.js API on Render.

## Current pipeline

AI-only RSS discovery across major launches/research/tools plus separate work, students/kids, home/family, older-adult/accessibility, small-business, creator, healthcare, privacy/safety and agentic-AI angles → publisher article fetch → source extraction → high-importance Hindi explainer/news → numeric/source consistency checks → fresh AI featured image or relevant non-repeating WordPress gallery image → public post → Google Sheets → Telegram channel `@agyan360`.

- Current Apps Script entry point: `apps-script/Agyan360_Newsroom_Autopilot.gs`.
- AI text provider order: Groq (`openai/gpt-oss-120b`) → Gemini (`gemini-3.8-flash`) → OpenRouter. A provider is skipped when its key is not configured.
- RSS feeds are fetched in a parallel batch; transient HTTP 429/5xx responses receive one retry. Each feed has its own diagnostic row.
- Candidates must have a readable publication date and be no more than 48 hours old. The first 24 hours are preferred; 24–48-hour stories are admitted only at a higher importance score. Undated, stale and future-dated items are rejected. Candidates are scored for a material development, AI relevance, real-world impact, evidence quality and publisher authority; a minimum score is required before article fetching. Freshness breaks ties after importance. Google News resolver HTTP 429 activates a 30-minute cooldown for Google News links only.
- The publisher article page is fetched. Article text is extracted from JSON-LD `articleBody` or article/main HTML. Source text shorter than 700 characters is rejected.
- The AI prompt protects chronology, quotes, legal/official status, disputed claims and material outcomes. It must not invent facts or change the meaning of actions.
- A conservative source-number check compares numbers in the generated title, slug, meta description and article body with numbers present in the publisher headline/date/article text. This is a consistency safeguard, not independent proof that the publisher's data is true.
- Editorial filters reject low-value/clickbait/rumor, vague non-AI stories, low-scoring candidates and stories without verifiable dates. The scoring weights material developments, evidence, real-world impact and source authority; the 24–48-hour reserve window has a stricter threshold. Virtual-wedding/romance/viral hooks are penalized unless the source clearly documents a substantive technical safety incident. Daily coverage tracks both audience angles and major AI companies to reduce repetition. The script caps public posts at **18 per calendar day**. Candidate processing has a runtime budget. A candidate is sent to WordPress with `status=publish` only after source extraction, editorial eligibility and output checks pass. The response must confirm `status=publish`; an uncertain response stops the candidate loop. Sheet or Telegram errors after a confirmed post cannot make the run publish a second candidate.
- Fresh featured-image generation is attempted first. If it fails, the script selects a source-relevant symbolic illustration from the tagged WordPress AI gallery. **Image-less publication is now blocked**: if both generation and gallery fallback fail, that candidate is skipped. Existing published posts can be repaired with `repairMissingFeaturedImages(3)`, which adds up to three original topic illustrations per run without changing article text or publication status. A 25-topic gallery catalog is included; `seedAIGalleryAll()` still requires a working image provider/quota and WordPress permissions.
- News publishing automation is off by default. `startAutoRun()` enables the recurring 80-minute minimum-delay news schedule; `stopAutoRun()` disables it and removes its news trigger. The separate image-gallery seeder is started manually with `seedAIGalleryAll()` and schedules its own continuation trigger every 2 minutes until all 25 images are uploaded. `continueAIGallerySeed()` resumes from the saved index after a failure; `resetAIGallerySeedProgress()` resets only the index and does not delete already uploaded media.

## Homepage editorial rules

- The Render homepage is a separate static front end; it reads published posts from the public WordPress.com posts API. It is not the WordPress.com theme homepage.
- The hero uses the most recent post by default. To promote a manually selected story, add one of these WordPress tags to a recent post: `editor-pick`, `editors-pick`, `editor-choice`, or `featured-story`. A recent WordPress sticky post is also eligible.
- The update strip is labelled "ब्रेकिंग" only when at least one post has a `breaking-news`, `breaking`, or `urgent-news` tag. Otherwise it is labelled "ताज़ा अपडेट".
- Categories are grouped into visible homepage topics; the original WordPress category still appears in the post itself.
- Only published posts appear on the public homepage. Only published posts are returned by the public homepage; drafts and pending posts remain private to editors.
- The homepage loads published posts from the public WordPress.com API in 60-post pages and fetches further pages as the reader requests them. Search uses WordPress's server-side `search` parameter across the archive rather than only filtering the currently displayed cards.
- Topic grouping prioritizes Science, How-To, AI/Technology, Entertainment, Gaming, Reviews and general News. Unrecognized categories are labelled `अन्य`, not falsely labelled as News.
- The public page is client-rendered; verify search-engine indexing and social previews separately.

## Components

- Apps Script: `apps-script/Agyan360_Newsroom_Autopilot.gs`
- Render API: `api/server.js`
- Fact Check interface: `fact-check.html`
- News website: `index.html`
- CI: `.github/workflows/validate-newsroom.yml`

## Required private configuration

Apps Script Script Properties: `WP_ACCESS_TOKEN`, `WP_SITE`, optional `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `SHEET_ID` or `NEWS_LOG_SHEET_ID`, `AGYAN360_API_URL`, `AGYAN360_AUTOMATION_TOKEN`, and optional `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHANNEL_ID`. `TELEGRAM_CHANNEL_ID` defaults to `@agyan360` but can be overridden; verify this is the actual channel username. The bot must be a channel admin with Post Messages permission. The old `TELEGRAM_CHAT_ID` is not used for public broadcast.

Render environment: `GEMINI_API_KEY`, `GOOGLE_FACT_CHECK_API_KEY`, `AGYAN360_AUTOMATION_TOKEN`, optional `OPENAI_API_KEY`, `CORS_ORIGIN`, and WordPress OAuth variables when the OAuth callback is used.

Never put access tokens, API keys, OAuth secrets or Telegram bot tokens in GitHub or chat.

## One-time Apps Script import

A GitHub commit does not sync a separate Apps Script project. Import the complete current Apps Script file once into the target Apps Script editor, replacing its old contents. Save it, run `stopAutoRun()` once to remove any old triggers, run `setup()`, `testWPToken()`, `testTelegramToken()`, and `testTelegramBroadcast()`. Then run `seedAIGalleryAll()` once. It uploads up to 2 images per batch and schedules the next batch after 2 minutes until all 25 catalog images are saved. If a provider/quota failure stops seeding, run `continueAIGallerySeed()` to resume from the saved index. Check `AI_GALLERY_SEEDED` log rows and `AI_GALLERY_SEED_INDEX`; do not run `resetAIGallerySeedProgress()` unless you intentionally want to restart and risk duplicate uploads. A manual `runNewsPipeline()` publishes one public post. Keep automatic scheduling off until one post, its image, and channel broadcast are verified. The 80-minute minimum-delay schedule may run more often than the daily cap allows; code caps public posts at 18/day.

## Verification boundary

GitHub Actions checks Apps Script syntax and numeric safeguards, homepage/Fact Check inline JavaScript syntax, and local API HTTP routes. Those tests do not exercise the user's private Script Properties, live Google account permissions, real AI quotas, WordPress media/post creation, Google Sheets or Telegram. A passing CI run is not proof of a completed live newsroom run. Automatic publication is enabled in the code: every accepted story is made public immediately after the configured checks. Those checks do not independently verify every fact, quote or implication; monitor published articles and maintain a rapid correction/removal process.
