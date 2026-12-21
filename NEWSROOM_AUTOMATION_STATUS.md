# Agyan360 Newsroom Automation — Repair Status

## Architecture

Google Apps Script is the automation runtime (not n8n). Render hosts the protected image/fact-check API and WordPress OAuth callback.

## Required pipeline

RSS → publisher and evidence gate → Hindi article → optional image → WordPress public post → Google Sheets → Telegram channel broadcast.

## Repairs committed to main

- Fixed the duplicate-check bug: Script Properties are iterated with `Object.keys(getProperties())`.
- Added direct publisher feeds for technology, AI, entertainment and gaming: The Verge, Ars Technica, TechCrunch, BBC, Engadget, Variety, The Hollywood Reporter, PC Gamer and IGN, alongside OpenAI, Google and Hugging Face.
- Candidate articles are sorted by publication time (newest first); a direct publisher URL is a tie-breaker only. Up to 10 candidates are attempted per run.
- A Google News resolver HTTP 429 sets a 30-minute cooldown for Google News links only; direct publisher feeds continue to be processed.
- Added per-feed FEED_SCAN diagnostics: fetched, accepted, duplicate, rejected-for-source-quality, blocked, and missing-URL counts.
- Removed the minimum RSS teaser-length requirement. Google News RSS descriptions are often just a short headline/publisher fragment, not article text.
- Added Google News URL resolution using the current page-signature plus batchexecute method; then fetches the resolved publisher page and extracts articleBody from JSON-LD or text from article/main HTML. Source text shorter than 700 characters is rejected.
- Added ARTICLE_CONTENT_READY and ARTICLE_FETCH_REJECT logs so the run shows the original publisher URL, extracted-text length, or specific fetch/extraction failure.
- Reworked the Hindi writing prompt to reject promotional teasers and thin source material, and to avoid generic filler and unsupported claims.
- Corrected the Telegram numeric chat-ID regex and actual newline characters in messages.
- Added explicit `startAutoRun()` and `stopAutoRun()` controls. Scheduling is off by default; the 80-minute trigger is only created when `AUTO_RUN_ENABLED=true`.
- Changed the WordPress token test to use the site's posts endpoint. The OAuth flow requests `posts media taxonomy`, not the special `auth` scope required by `/me/`.
- At the earlier repair stage, WordPress post status was hardcoded to draft. The public-publishing release described below supersedes that setting. The featured-image field is omitted when image upload failed.
- Google Sheets supports `NEWS_LOG_SHEET_ID` and falls back to `SHEET_ID`.
- RSS requests retry with exponential backoff. The YouTube creator feed was removed from automated article input because a creator-video teaser is not sufficient evidence for a news article.
- Podcast generation remains disabled; the legacy audio route returns HTTP 410.
- Added a GitHub Actions workflow to parse the Apps Script source and check key invariants.

## Apps Script import and first test

1. Open the repository's `apps-script/Agyan360_Newsroom_Autopilot.gs` file and copy the complete current file into the actual Google Apps Script project, replacing the old source.
2. Save the Apps Script project.
3. Run `stopAutoRun()` once and authorize it. This removes any previously created `runNewsPipeline` triggers.
4. Run `setup()` once.
5. Run `testWPToken()`. It checks read access to the site's posts endpoint and does not create a post.
6. Run `testTelegramToken()` to validate the raw BotFather token with a read-only `getMe` call.
7. Set TELEGRAM_CHANNEL_ID to the public channel username or private channel ID (starting -100), add the bot as an admin with Post Messages permission, and run testTelegramBroadcast(); this performs read-only getChat and getChatMember checks.
8. Run runNewsPipeline() manually only when ready to publish a public WordPress post and send a channel broadcast.
9. Check the published post, Newsroom Log, image status, and Telegram channel message.
9. Only after a successful manual test, run `startAutoRun()` to enable the recurring schedule.

## Latest cross-system repairs

### Apps Script newsroom
- Added parallel RSS retrieval with isolated feed parsing and one retry for transient HTTP 429/5xx responses.
- Added bounded request timeouts: RSS 12s, Google News resolver page/batch 18s each, publisher page 15s, each AI provider 25s, Render image API 150s, WordPress media/post 20s, Telegram 15s and WordPress token check 15s.
- The candidate loop stops before starting another candidate after its four-minute processing budget.
- After WordPress confirms a public post, Sheet/deduplication/Telegram errors are isolated; they cannot make the loop continue to another candidate and create a second post in the same run.
- If WordPress returns success without a post ID, the run stops with `WP_POST_RESULT_UNCERTAIN` instead of trying another candidate.
- Missing channel configuration is logged as `TELEGRAM_BROADCAST_SKIPPED`.
- Numeric source-consistency checking includes the title, slug, meta description and article body. Hindi digits, western comma groups and Indian comma groups are normalized.
- Image filenames now use an extension matching the returned MIME type. WordPress media remains optional.

### Website and Fact Check
- Fixed the homepage inline JavaScript parse error caused by a literal backslash-n sequence.
- Added the missing breaking-news link/text elements referenced by the homepage script.
- Fact Check form required fields now follow the selected tab; hidden fields no longer block the active form.
- Fact Check health messaging distinguishes Text/URL lookup keys from Gemini media-claim extraction requirements.
- Social-post URL mode now requires both a valid HTTP/HTTPS URL and a claim. Optional image/video context is passed as disambiguation only, never as evidence.
- WordPress OAuth callback failures now produce a short non-secret Render log reference.

### CI and documentation
- GitHub Actions now parses the homepage and Fact Check inline JavaScript, checks the missing homepage element IDs, runs local API route smoke tests, tests RSS batch retries and checks WordPress Draft payload safety.
- Updated the root, Apps Script and API setup guides. Removed old instructions referring to obsolete script behavior, old OAuth helper examples and the incorrect WordPress `/me/` token test.

### Limits of automated fact checks
- Generated numbers are compared to values present in publisher title/date/article text. This is a conservative **source-number consistency check**, not independent verification that the publisher's data is true or that each figure is attached to the correct metric.
- No CI test can use the user's private Apps Script properties or prove WordPress/Sheets/Telegram delivery. A passing GitHub run is not an end-to-end account test.
- WordPress was Draft-only in the earlier repair release. The later public-publishing update below changes this.

## Known external dependencies / limitations

- The prior image failure was a provider quota error: Gemini reported a Free Tier input-token limit of zero. That is not fixed by changing Apps Script code. The Render image endpoint already has an OpenAI fallback when `OPENAI_API_KEY` is configured; without available Gemini quota or an OpenAI fallback key, a public post can still be created without a featured image because image generation is optional.
- The AI receives extracted publisher article text. A further editorial prompt update prioritizes accurate action verbs, faithful quote meaning, chronology, legal/official-status caveats, disputes, and material outcomes; it targets 350–550 Hindi words when the source supports that length. This is a prompt safeguard, not automated fact-by-fact verification.
- A YouTube RSS HTTP 503 is an upstream feed failure, not an Apps Script syntax error.

### Homepage and deployment audit — 21 December 2026

- Rebuilt the Render static homepage into a magazine-style Hindi newsroom: responsive masthead/navigation, a lead story plus supporting stories, topic filters, editorial sidebar, reduced-motion support, accessible labels, and progressive loading.
- The lead story defaults to the newest published post. A recent post can be promoted using a WordPress sticky setting or one of the tags `editor-pick`, `editors-pick`, `editor-choice`, or `featured-story`.
- The update strip is labelled "ब्रेकिंग" only when a post has `breaking-news`, `breaking`, or `urgent-news`; otherwise it shows "ताज़ा अपडेट".
- Removed the fake Most Read placeholder. Real Most Read ranking requires analytics data and is not claimed by this site.
- Hero and card image treatments are 16:9. Broken or missing images have an on-brand fallback. The OpenAI image fallback requests 1536 × 864 JPEG output; a provider key and working quota are still required.
- Homepage fetches additional WordPress posts with offset pagination rather than only revealing posts from a single initial batch.
- Added per-run RSS deduplication across feeds, chronological candidate ranking (newest publisher date first), and a read-only Apps Script `testTelegramToken()` check using Telegram `getMe`.
- AI-generated article HTML is restricted to a small allowlist of editorial tags and link attributes; article links must use HTTP/HTTPS.
- Render image API credentials are compared in constant time. GitHub Actions now uses current Node 24-compatible checkout/setup-node actions and runs its checks on Node 24.
- The homepage supports WordPress archive search and offset pagination, and its taxonomy now separates Science, How-To, AI/Technology, Reviews, Entertainment, Gaming, general News and unknown categories.
- CI checks the revised homepage structure, image-ratio rules, pagination and archive search, topic taxonomy, accessibility guardrails, API route smoke tests, constant-time token matching, Telegram token diagnostics, chronological candidate ranking, and article HTML/tag/attribute safety.
- Latest complete CI run: `https://github.com/deep4labs/Hindi-News-Auto-publish/actions/runs/50793310373` — success on commit `9b23a5122ea80c1e76f0c5b2b60ddfd3f0465dbd`.
- At the first production audit on 21 December 2026, Render's latest live static/API deployment was still commit `43877d3666b1c19ef46c81affcf7ba43e806bde4`, while GitHub main had moved 53 commits ahead. Auto-deploy was enabled but the live services had not caught up at that check. Re-check Render deploy history after the latest commits before treating the redesign as live.
- Render environment-name inspection found `GOOGLE_FACT_CHECK_API_KEY` and `OPENAI_API_KEY` absent at audit time. The Gemini key was present, but the user's run log showed image model quota was zero on the Free Tier. Therefore published fact-check search and reliable featured-image creation are not production-ready until these provider dependencies are configured and tested.

## Not yet verified live

- The modified Apps Script still has to be imported into the user's Google Apps Script project after each code update.
- The user subsequently reported that the WordPress token and Telegram bot token tests passed; the private Script Properties were not inspected directly.
- WordPress media upload, public post creation, channel permission verification and Telegram broadcast still require a controlled manual pipeline run after import.

A GitHub commit or static syntax parse is not proof of a successful end-to-end newsroom run.


## Public publishing and Telegram channel broadcast update — 21 December 2026

- WordPress post status is now publish, not draft. The API response must include a post ID and explicitly report status=publish; otherwise the candidate loop stops with WP_POST_RESULT_UNCERTAIN to avoid creating a second post.
- Existing DRAFT_CREATED log rows remain part of deduplication, so stories already drafted by the earlier version are not automatically republished by the new version.
- Telegram public broadcast uses a separate TELEGRAM_CHANNEL_ID property. The previous TELEGRAM_CHAT_ID is not reused, to avoid sending a public broadcast to a private operator chat.
- testTelegramBroadcast() verifies the bot, channel type, channel membership and posting permission using read-only Telegram methods. It sends no message.
- After WordPress confirms publication, the bot sends the title, summary, category, published permalink and original publisher source link to the configured channel. Channel failure does not cause another WordPress post.
- Automatic scheduling remains disabled until startAutoRun() is explicitly run. A manual runNewsPipeline() now publishes one public post.
- The homepage redesign adds quick actions, story sharing, refresh control, mobile bottom navigation and a back-to-top button. The reporting policy is explicit that generated reports are AI-assisted and the automated number checks are not independent fact verification.
- Important: a successful token test is not a live publish/broadcast test. The owner must configure TELEGRAM_CHANNEL_ID, import this full Apps Script file, run testTelegramBroadcast() and then perform one controlled manual run. Automatic publication means content becomes public without a separate human approval action.


## AI newsroom editorial and image gallery upgrade — 21 December 2026

- RSS list is now AI-focused: major AI releases/research/tools and separate query feeds for professional workflows, students/kids/AI literacy, home/family/homemaker planning, older adults/accessibility, small business/workforce, creators, healthcare, privacy/safety, and agents/automation. Official OpenAI, Google AI and Hugging Face feeds plus The Verge AI, Ars Technica Technology Lab, TechCrunch AI and BBC technology are additional discovery sources. Google News RSS is discovery only; the publisher article page remains the source evidence.
- Candidate selection now applies an importance score and rejects low-value, vague AI relevance, clickbait/rumor and non-AI general entertainment. It favors major releases, research, benchmarks, safety/policy, verified real-world use and useful workflows.
- Article prompt requires one source-supported editorial angle from a controlled list, with distinct audiences: work/professionals, students/kids, home/family/homemakers, older adults, small business, creators, health/accessibility, safety/privacy, agents and research. It explicitly forbids inventing use cases, tips or product claims not supported by the publisher article.
- Published-angle counts favor less-covered audience angles; a hard daily cap of 18 public posts is enforced. The 80-minute recurring schedule is about 18 runs/day, but schedule remains off until manually enabled.
- Fresh image generation is attempted first. On provider failure, the script queries the WordPress media library for items tagged `AGYAN360_AI_GALLERY`, ranks by topic/angle relevance, and excludes the last 25 image IDs where possible.
- 25 distinct gallery topics/prompts are coded (models/research, multimodal, agents, coding, office productivity, small business, teachers, kids, study, home meal planning, household organization, seniors/voice, accessibility, healthcare workflow, agriculture, creators/video, writing/research, deepfake awareness, privacy/security, robotics, chips/compute, Indian languages, reskilling, bookkeeping, logistics and science). `seedAIGalleryAll()` starts a resumable automatic seed that generates/uploads 2 per batch with a 2-minute pause, continuing through time-based triggers until all 25 are saved. If a provider failure interrupts, `continueAIGallerySeed()` resumes at the saved index. This seed operation has not yet been executed in the user's Apps Script account; it needs an available Gemini image quota or configured OpenAI image key.
- Telegram channel default is `@agyan360`; read-only channel verification and real broadcast still need to be run with the user's bot credentials. Confirm this username is the intended public channel.


## Image enforcement and recovery — 21 December 2026
- New published posts now require a WordPress featured-image media ID. If image generation and gallery fallback both fail, the candidate is skipped rather than published text-only.
- Added `repairMissingFeaturedImages(3)` to create and attach up to three original topic illustrations per run to existing published posts that have no featured image. It changes only the featured image; it does not change post text or publication status.
- This repair function requires the live Apps Script project to contain this commit, a working Render image provider/quota, a valid WordPress token with media/edit permissions, and a manual run. GitHub CI cannot operate the user's private Google Script Properties.
- Added layout stabilization overrides: at tablet/mobile widths the hero and story cards stack cleanly; article cards use full-width 16:9 images instead of cramped image/text columns; navigation/search/header wrap without horizontal overflow.
