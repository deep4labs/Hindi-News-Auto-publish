# अGyan360 News

Free-first Hindi newsroom frontend for WordPress.com site agyan360.wordpress.com. Supports AI explainers, main hard news and live updates.

## Live components

- Render Static Site: https://agyan360.onrender.com
- WordPress public REST feed integration, category filters, search and dark mode.
- Breaking News strip links to the newest published WordPress story.
- Homepage editorial-policy panel and navigation item have been removed as requested.
- Featured images are shown from the WordPress post featured_image field. The frontend displays a neutral fallback when a post has no image.
- Dedicated Fact Check page: https://agyan360.onrender.com/fact-check.html
- Fact Check API service: https://agyan360-factcheck-api.onrender.com

## Fact Check scope and configuration

The Fact Check page accepts text claims, image files, video files and a social-post/page URL plus the exact claim. Gemini extracts claims from media. The API searches previously published ClaimReview records using Google's Fact Check Tools API and displays the original publisher, rating, date and report link.

Important limits:
- A publisher's rating is not an Agyan360 verdict.
- No matching report does not mean that a claim is true or false.
- This is a lookup of already-published fact checks, not yet a newsroom system that independently cross-verifies each incoming news article against multiple primary sources.
- Render API environment variables still need to be configured: GEMINI_API_KEY and GOOGLE_FACT_CHECK_API_KEY.
- The browser never receives these API keys.

## News image failover and podcast audio\n\n- Protected image API tries Gemini image generation first, then OpenAI Image API when `OPENAI_API_KEY` is configured.\n- Apps Script uploads the returned image to WordPress and attaches it as the featured image. If all image providers fail, the article draft can still be created without an image.\n- Protected podcast API uses Google Cloud Text-to-Speech to create Hindi MP3 audio. Apps Script uploads the MP3 to WordPress and embeds an audio player plus download link in the article draft.\n- Render secrets required: `OPENAI_API_KEY` (optional image fallback), `GOOGLE_TTS_SERVICE_ACCOUNT_JSON` (podcast), and existing `AGYAN360_AUTOMATION_TOKEN`. Enable Cloud Text-to-Speech and billing in Google Cloud; service account must have Text-to-Speech access.\n- Google Cloud Standard voices have a published monthly free allowance, but billing must still be enabled and usage beyond free quota can incur charges. See Google Cloud pricing.\n\n## AI news images — Apps Script connection

The backend contains a protected Gemini image-generation endpoint using the Gemini 3.1 Flash Image model selected in the earlier workflow. It is not yet connected to the live Apps Script publishing function.

To complete automatic news images:
1. Set GEMINI_API_KEY and AGYAN360_AUTOMATION_TOKEN in the API Render service.
2. Set AGYAN360_API_URL and the same AGYAN360_AUTOMATION_TOKEN in Apps Script Script Properties.
3. Merge the helper in api/GOOGLE_APPS_SCRIPT_IMAGE_INTEGRATION.md into the existing Apps Script function that publishes WordPress posts.
4. Add the returned WordPress media ID as featured_image in the post request.
5. Test one controlled article and confirm its image appears on Render.

The Apps Script source itself is not stored in this GitHub repository, so the integration document is a merge guide, not a claim that the live script has already been edited.

## Render API service

The API is a separate lightweight Node service:
- Root directory: api
- Build command: npm install
- Start command: npm start
- Health check: /healthz
- Plan: Free
- Region: Singapore

See api/README.md for endpoints and configuration.

## Still pending

- Import the updated Apps Script source into the actual Apps Script project, configure Render/Script Properties, and run an end-to-end image + audio test.
- Implement the newsroom fact-verification workflow for incoming articles, including source collection, claim extraction, independent source comparison, evidence logging and a publish gate.
- True Most Read analytics, NewsArticle metadata, sitemap automation and other editorial operations.
- The existing n8n workflow export is a prior inactive workflow and is not the live Apps Script automation.

## Editorial safety

Google News RSS is used for story discovery only. RSS titles and snippets are not sufficient evidence for a long-form news report. Do not invent missing facts, quotes, figures or background. Attribute and link source publications, and write original summaries rather than reproducing full copyrighted articles.


## Latest combined newsroom source
- Apps Script: `apps-script/Agyan360_Newsroom_Autopilot.gs` (combined AI + Hard/Live News, AI image generation, WordPress publish, Sheets log, optional Telegram).
- Full current scope and deployment checklist: `NEWSROOM_AUTOMATION_STATUS.md`.
- The Apps Script source still needs to be copied/imported into the live Google Apps Script project, Script Properties configured, and end-to-end run tested. The latest code supports Gemini → OpenAI image failover and Google Cloud TTS podcast generation, but Render secrets and the actual Apps Script deployment still need configuration and end-to-end verification.
