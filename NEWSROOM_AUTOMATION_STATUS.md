# Agyan360 Newsroom Automation — Repair Status

## Architecture

Google Apps Script is the automation runtime (not n8n). Render hosts the protected image/fact-check API and WordPress OAuth callback.

## Required pipeline

RSS → publisher and evidence gate → Hindi article → optional image → WordPress Draft → Google Sheets → Telegram.

## Repairs committed to main

- Fixed the duplicate-check bug: Script Properties are iterated with `Object.keys(getProperties())`.
- Added direct publisher feeds for technology, AI, entertainment and gaming: The Verge, Ars Technica, TechCrunch, BBC, Engadget, Variety, The Hollywood Reporter, PC Gamer and IGN, alongside OpenAI, Google and Hugging Face.
- Direct article URLs are sorted before Google News redirect links. Up to 10 candidate articles are attempted per run instead of 6.
- A Google News resolver HTTP 429 sets a 30-minute cooldown for Google News links only; direct publisher feeds continue to be processed.
- Added per-feed FEED_SCAN diagnostics: fetched, accepted, duplicate, rejected-for-source-quality, blocked, and missing-URL counts.
- Removed the minimum RSS teaser-length requirement. Google News RSS descriptions are often just a short headline/publisher fragment, not article text.
- Added Google News URL resolution using the current page-signature plus batchexecute method; then fetches the resolved publisher page and extracts articleBody from JSON-LD or text from article/main HTML. Source text shorter than 700 characters is rejected.
- Added ARTICLE_CONTENT_READY and ARTICLE_FETCH_REJECT logs so the run shows the original publisher URL, extracted-text length, or specific fetch/extraction failure.
- Reworked the Hindi writing prompt to reject promotional teasers and thin source material, and to avoid generic filler and unsupported claims.
- Corrected the Telegram numeric chat-ID regex and actual newline characters in messages.
- Added explicit `startAutoRun()` and `stopAutoRun()` controls. Scheduling is off by default; the 80-minute trigger is only created when `AUTO_RUN_ENABLED=true`.
- Changed the WordPress token test to use the site's posts endpoint. The OAuth flow requests `posts media`, not the special `auth` scope required by `/me/`.
- WordPress post status remains hardcoded to draft. The featured-image field is omitted when image upload failed.
- Google Sheets supports `NEWS_LOG_SHEET_ID` and falls back to `SHEET_ID`.
- RSS requests retry with exponential backoff. The YouTube creator feed was removed from automated article input because a creator-video teaser is not sufficient evidence for a news article.
- Podcast generation remains disabled; the legacy audio route returns HTTP 410.
- Added a GitHub Actions workflow to parse the Apps Script source and check key invariants.

## Apps Script import and first test

1. Open the repository's `apps-script/Agyan360_Newsroom_Autopilot.gs` file and copy the complete current file into the actual Google Apps Script project, replacing the old source.
2. Save the Apps Script project.
3. Run `stopAutoRun()` once and authorize it. This removes any previously created `runNewsPipeline` triggers.
4. Run `setup()` once.
5. Run `testWPToken()`. It checks read access to the site's posts endpoint using the `posts` scope; it does not create or publish a post.
6. Run `runNewsPipeline()` manually once.
7. Check the Newsroom Log sheet for the source status, WordPress draft ID, image ID, and Telegram result.
8. Only after a successful manual test, run `startAutoRun()` to enable the recurring schedule.

## New source-number consistency safeguard

- Every generated number in the article title, meta description and HTML body is compared with numeric values present in the publisher title/date/article text. Hindi digits and comma-grouped numbers are normalized before comparison.
- If a generated number is not present in the supplied publisher evidence, that provider's draft is rejected and the next configured AI provider is tried. If no provider passes, the story is not sent to WordPress; a `FACT_CHECK_REJECT` row is written when numeric mismatches caused the rejection.
- Provider output now passes the existing structural, category, source URL, HTML-safety, article-length and numeric checks before it is accepted, so a parseable but invalid first response no longer prevents failover.
- This is a conservative **source-number consistency check**, not independent verification that the publisher's own figures are true. It does not prove that a number is attached to the correct event/metric, catch missing facts, or replace confirmation against an official/primary source. WordPress remains Draft-only.

## Known external dependencies / limitations

- The prior image failure was a provider quota error: Gemini reported a Free Tier input-token limit of zero. That is not fixed by changing Apps Script code. The Render image endpoint already has an OpenAI fallback when `OPENAI_API_KEY` is configured; without available Gemini quota or an OpenAI fallback key, a draft can be created without a featured image.
- The AI receives extracted publisher article text. A further editorial prompt update prioritizes accurate action verbs, faithful quote meaning, chronology, legal/official-status caveats, disputes, and material outcomes; it targets 350–550 Hindi words when the source supports that length. This is a prompt safeguard, not automated fact-by-fact verification.
- A YouTube RSS HTTP 503 is an upstream feed failure, not an Apps Script syntax error.

## Not yet verified live

- The modified Apps Script has not yet been imported into the user's Google Apps Script project.
- The user's actual WordPress token, feed-provider keys, Gemini quota, optional OpenAI image key, Sheets permissions, and Telegram chat ID have not been exercised from their Google account.
- WordPress media upload, draft creation, Telegram delivery, and a complete pipeline run still require one manual execution after import.

A GitHub commit or static syntax parse is not proof of a successful end-to-end newsroom run.
