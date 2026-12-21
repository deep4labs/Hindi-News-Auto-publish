# अGyan360 Render API

Node.js HTTP service for Agyan360 Fact Check, newsroom image generation and WordPress.com OAuth callback.

## Render settings

- Repository: `deep4labs/Hindi-News-Auto-publish`
- Branch: `main`
- Root directory: `api`
- Build: `npm install`
- Start: `npm start`
- Health check: `/healthz`
- Runtime: Node.js 20+

## Environment variables

Required for published fact-check lookups:
- `GOOGLE_FACT_CHECK_API_KEY`

Required for media claim extraction:
- `GEMINI_API_KEY`

Required for Apps Script featured-image requests:
- `AGYAN360_AUTOMATION_TOKEN`: must match the value in Apps Script Script Properties.

Optional:
- `OPENAI_API_KEY`: fallback image provider when Gemini image generation fails.
- `OPENAI_IMAGE_MODEL`: defaults to `gpt-image-2.5-flare`.
- `CORS_ORIGIN`: comma-separated allowed browser origins.

The image fallback returns a 16:9 landscape JPEG (1536 × 864, compression 85) when OpenAI is used. Gemini output may be PNG or WebP depending on provider response. The health endpoint reports whether a key is configured; it does not consume a generation request and cannot guarantee quota, billing, model access or provider availability. A configured Gemini key alone is not proof that the image model can be used.

WordPress OAuth callback variables, only when using this service to obtain a new WordPress token:
- `WP_CLIENT_ID`
- `WP_CLIENT_SECRET`
- `WP_REDIRECT_URI`: `https://agyan360-factcheck-api.onrender.com/auth/wp/callback`
- `WP_OAUTH_STATE_SECRET`: random secret of at least 32 bytes.
- `WP_SITE_SLUG`: `agyan360.wordpress.com`

## WordPress OAuth

Register the redirect URI exactly as above in the WordPress.com Developer Console. Set the OAuth variables in Render, then open:

`https://agyan360-factcheck-api.onrender.com/auth/wp/start`

Approve the requested `posts media taxonomy` permissions. The callback verifies that all three scopes were granted and performs a read-only request against the selected site's posts endpoint before displaying the token. The callback displays the access token once over HTTPS; copy it privately into Apps Script Script Properties as `WP_ACCESS_TOKEN`. Set `WP_SITE` to `agyan360.wordpress.com`. A ChatGPT/WordPress connector consent token, Client ID, Client Secret or authorization code is not the `WP_ACCESS_TOKEN` required by this Apps Script. Never place the token in GitHub, logs or chat.

The Apps Script `testWPToken()` function checks the site's authenticated `/rest/v1.1/sites/{site}/posts?number=1` endpoint using the `posts` scope. It does not create a post. Do not use `/me/` for this test because the token is not requested with the separate `auth` scope.

## Endpoints

- `GET /healthz`: non-secret health/configuration flags.
- `POST /api/fact-check`: search previously published ClaimReview reports. A missing match does not establish truth or falsity.
- `POST /api/generate-image`: protected editorial image generation; requires `X-AGYAN360-TOKEN`.
- `GET /auth/wp/start`: start WordPress.com OAuth Authorization Code Flow.
- `GET /auth/wp/callback`: verify signed state and exchange the authorization code.
- `POST /api/generate-audio`: returns HTTP 410. Podcast generation is intentionally disabled.

## Runtime tests

The CI workflow imports the Node server without binding the Render port, starts it on an ephemeral local port and tests `/healthz`, URL-mode validation, claim validation and image authorization. The CI tests do not use private provider keys.
