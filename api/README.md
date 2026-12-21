# अGyan360 API

This small Node service powers the Fact Check page and a protected Gemini image-generation endpoint.

## Render Web Service settings

- Repository: deep4labs/Hindi-News-Auto-publish
- Branch: main
- Root directory: api
- Runtime: Node
- Build command: npm install
- Start command: npm start
- Health check path: /healthz
- Plan: Free
- Region: Singapore

## Environment variables

Set these in Render Dashboard > Environment:

- GEMINI_API_KEY: required for Gemini image generation and extracting claims from image/video uploads.\n- OPENAI_API_KEY: optional image-generation fallback when Gemini image generation fails; image fallback order is Gemini → OpenAI.\n- GOOGLE_TTS_SERVICE_ACCOUNT_JSON: required for podcast audio. Paste the complete Google Cloud service-account JSON as one Render secret environment variable. The service account needs permission to call Cloud Text-to-Speech. Enable the Cloud Text-to-Speech API and billing in the Google Cloud project.\n- GOOGLE_TTS_VOICE: optional voice override; default `hi-IN-Standard-A`.
- GOOGLE_FACT_CHECK_API_KEY: required to search published ClaimReview fact-check records. Enable Google's Fact Check Tools API for the Google Cloud project.
- AGYAN360_AUTOMATION_TOKEN: a long random secret shared only between Render and Google Apps Script. Never put it in browser code or GitHub.
- CORS_ORIGIN: https://agyan360.onrender.com

The public /healthz response reveals only whether keys exist, never their values.

## Routes

GET /healthz
Returns service status and feature availability.

POST /api/fact-check
Accepts one of these JSON inputs:

- Text: { "type": "text", "claim": "Exact claim to check" }
- Social post or URL: { "type": "url", "url": "https://...", "claim": "Exact claim to check" }
- Image: { "type": "image", "mimeType": "image/jpeg", "mediaBase64": "..." }
- Video: { "type": "video", "mimeType": "video/mp4", "mediaBase64": "..." }

Image input supports JPG, PNG and WEBP up to 8 MB. Video input supports MP4, MOV and WEBM up to 16 MB.

The service searches previously published fact-checks through Google's Fact Check Tools API. If a published review is found, the response shows its publisher, rating, date and original review link. The publisher's rating is not an Agyan360 verdict. No matching result does not mean a claim is true or false.

Image/video analysis extracts the claims explicitly present in the media. It does not identify people or certify media authenticity.

POST /api/generate-image
Protected with the X-AGYAN360-TOKEN header. JSON body: { "prompt": "..." }. Returns a base64 image and MIME type. It tries Gemini image generation first, then OpenAI if configured. This endpoint is intended for the trusted Apps Script workflow, not direct browser use.\n\nPOST /api/generate-audio\nProtected with the X-AGYAN360-TOKEN header. JSON body: `{ "text": "Podcast narration" }`. Returns MP3 audio as base64. Uses Google Cloud Text-to-Speech with a Hindi voice; long narration is split into safe-size chunks and combined. Apps Script uploads the MP3 to WordPress and embeds a player in the article draft. The voice is synthetic and should be disclosed as AI-generated.


## WordPress.com OAuth callback for the newsroom

The Render API also hosts the server-side WordPress.com OAuth 2.0 Authorization Code callback. This implementation uses the existing native Node HTTP server (not Express).

Before using it, register this exact Redirect URI in the WordPress.com Developer Console:

`https://agyan360-factcheck-api.onrender.com/auth/wp/callback`

Set these Render environment variables:

- `WP_CLIENT_ID`: WordPress.com application client ID.
- `WP_CLIENT_SECRET`: newly rotated WordPress.com client secret. Never commit it or paste it into chat.
- `WP_REDIRECT_URI`: the exact callback URI above, character-for-character.
- `WP_OAUTH_STATE_SECRET`: a new random secret of at least 32 bytes, used to sign and validate OAuth state.
- `WP_SITE_SLUG`: `agyan360.wordpress.com`.

Open `https://agyan360-factcheck-api.onrender.com/auth/wp/start`, approve the requested `posts media` permissions, and copy the one-time token shown by the callback page directly into Apps Script Script Properties as `WP_ACCESS_TOKEN`. The callback does not log or persist the access token on Render. The callback response is marked no-store.

The Apps Script `testWPToken()` function validates the token using the WordPress.com `/rest/v1.1/me/` endpoint before the newsroom pipeline is run.

## Podcast status

Podcast generation is disabled and removed from the newsroom Apps Script path. The old `/api/generate-audio` endpoint returns HTTP 410. No Google Cloud Text-to-Speech credentials or billing are required for the newsroom pipeline.
