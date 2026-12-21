# अGyan360 Render API

Node.js HTTP service used by the Agyan360 fact-check page and protected Gemini image-generation workflow.

## Render service

- Repository: deep4labs/Hindi-News-Auto-publish
- Branch: main (review the repair branch before changing Render's branch)
- Root directory: api
- Build command: npm install
- Start command: npm start
- Health check: /healthz
- Runtime: Node.js 20+

## Environment variables

- GEMINI_API_KEY: Gemini image generation and media claim extraction.
- GOOGLE_FACT_CHECK_API_KEY: published ClaimReview lookup.
- AGYAN360_AUTOMATION_TOKEN: shared secret for Apps Script → Render image requests.
- OPENAI_API_KEY: optional image-generation fallback.
- CORS_ORIGIN: allowed frontend origin.

## WordPress.com OAuth callback

The API uses its existing native Node HTTP server; no Express dependency is required.

Register this exact Redirect URI in the WordPress.com Developer Console:

https://agyan360-factcheck-api.onrender.com/auth/wp/callback

Set these Render secrets/configuration values:

- WP_CLIENT_ID: WordPress.com application client ID.
- WP_CLIENT_SECRET: newly rotated client secret.
- WP_REDIRECT_URI: exact callback URI above.
- WP_OAUTH_STATE_SECRET: cryptographically random secret (at least 32 bytes).
- WP_SITE_SLUG: agyan360.wordpress.com.

Then open:

https://agyan360-factcheck-api.onrender.com/auth/wp/start

Approve the requested posts media permissions. The callback displays the resulting token once over HTTPS with no-store headers. Copy it directly into Apps Script Script Properties as WP_ACCESS_TOKEN; do not put it in GitHub, logs, or chat. The callback does not persist the access token on Render.

In Apps Script, run testWPToken(). It validates the token against WordPress.com's authenticated /rest/v1.1/me/ endpoint. Run the newsroom only after that check returns HTTP 200.

## Routes

- GET /healthz: non-secret service/configuration status.
- POST /api/fact-check: searches published ClaimReview records.
- POST /api/generate-image: protected image generation endpoint; requires X-AGYAN360-TOKEN.
- GET /auth/wp/start: starts WordPress.com OAuth Authorization Code Flow.
- GET /auth/wp/callback: validates signed OAuth state and exchanges the authorization code server-side.
- POST /api/generate-audio: returns HTTP 410; podcast generation is disabled.

## Podcast

Podcast generation has been disabled. The TTS implementation and Google Cloud Text-to-Speech dependency have been removed from this service. No TTS credentials or billing are required for newsroom automation.
