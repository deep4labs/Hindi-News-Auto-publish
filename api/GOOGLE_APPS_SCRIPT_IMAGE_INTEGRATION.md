# Apps Script ↔ Render API image integration

The current Apps Script implementation is stored at:

`apps-script/Agyan360_Newsroom_Autopilot.gs`

The image integration is already implemented in that file. Do not add a second OAuth flow or copy the old helper snippets from earlier versions of this document.

## Required private settings

In Apps Script → Project Settings → Script Properties:

- `AGYAN360_API_URL` = `https://agyan360-factcheck-api.onrender.com`
- `AGYAN360_AUTOMATION_TOKEN` = exactly the same private secret configured on the Render API service.
- `WP_ACCESS_TOKEN` = WordPress.com OAuth access token with `posts`, `media` and `taxonomy` permissions, created by the Agyan360 Render OAuth callback.
- `WP_SITE` = `agyan360.wordpress.com`

Keep AI provider keys and Sheet/Telegram settings in Script Properties too. Never put credentials in this repository.

## Current request flow

1. Apps Script creates a topic-accurate editorial illustration prompt from the publisher article evidence.
2. It calls `POST /api/generate-image` with `X-AGYAN360-TOKEN`.
3. Render tries Gemini image generation, then OpenAI if the relevant fallback key is configured.
4. Apps Script uploads the returned image to WordPress.com `/media/new` using `WP_ACCESS_TOKEN`.
5. The returned media ID is attached to the WordPress post as `featured_image`.

Image generation is optional in the current Apps Script configuration (`imageRequired:false`). If image generation or media upload fails, the error is logged and the article may still be saved as a WordPress Draft without a featured image.

## Verify without creating a public post

- Open `https://agyan360-factcheck-api.onrender.com/healthz` and inspect the non-secret `configured` and `capabilities` flags.
- Run Apps Script `testWPToken()`. It is read-only and tests the site's posts endpoint. On `invalid_token`, obtain a fresh token from `https://agyan360-fact-check-api.onrender.com/auth/wp/start`; the callback checks scopes and site access before showing the token. Do not use a ChatGPT connector token or OAuth app credentials in `WP_ACCESS_TOKEN`.
- A manual `runNewsPipeline()` creates WordPress Drafts only. Review the WordPress Drafts and Newsroom Log.

Do not use any legacy test helper that changes post status to `publish`. The current code's production post status is fixed to `draft`.
