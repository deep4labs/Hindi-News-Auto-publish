const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 10000);
const SITE_ORIGIN = process.env.CORS_ORIGIN || "https://agyan360.onrender.com";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const FACTCHECK_KEY = process.env.GOOGLE_FACT_CHECK_API_KEY || "";
const IMAGE_TOKEN = process.env.AGYAN360_AUTOMATION_TOKEN || "";
const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || "";
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || "";
const CLOUDFLARE_IMAGE_MODEL = process.env.CLOUDFLARE_IMAGE_MODEL || "@cf/black-forest-labs/flux-1-schnell";
const MAX_BODY = 24 * 1024 * 1024;
const counters = new Map();

function reply(res, code, value) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}
function cors(req, res) {
  const origin = req.headers.origin;
  const allowed = SITE_ORIGIN.split(",").map(function (x) { return x.trim(); });
  if (!origin || allowed.indexOf(origin) >= 0) res.setHeader("Access-Control-Allow-Origin", origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-AGYAN360-TOKEN");
}
function readJson(req) {
  return new Promise(function (resolve, reject) {
    let size = 0;
    const chunks = [];
    req.on("data", function (part) {
      size += part.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("Request is larger than 24 MB."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(part);
    });
    req.on("end", function () {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); }
      catch (_) { reject(Object.assign(new Error("Invalid JSON request."), { status: 400 })); }
    });
    req.on("error", reject);
  });
}
function secureTokenMatch(provided, expected) {
  if (!expected || typeof provided !== "string") return false;
  const supplied = Buffer.from(provided, "utf8");
  const configured = Buffer.from(expected, "utf8");
  return supplied.length > 0 && supplied.length === configured.length &&
    crypto.timingSafeEqual(supplied, configured);
}
function allowRate(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0];
  const now = Date.now();
  let entry = counters.get(ip);
  if (!entry || now - entry.started > 600000) entry = { started: now, count: 0 };
  entry.count += 1;
  counters.set(ip, entry);
  // Bound the in-memory limiter map on long-lived instances.
  if (counters.size > 5000) {
    for (const [key, value] of counters) {
      if (now - value.started > 600000) counters.delete(key);
    }
    while (counters.size > 6000) counters.delete(counters.keys().next().value);
  }
  return entry.count <= 20;
}
async function gemini(model, parts, imageOutput) {
  if (!GEMINI_KEY) throw Object.assign(new Error("GEMINI_API_KEY Render backend में सेट नहीं है।"), { status: 503, code: "GEMINI_API_KEY_MISSING" });
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
  let generationConfig = { responseModalities: ["TEXT"], temperature: 0.1 };
  if (imageOutput) generationConfig = { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "16:9" } };
  const r = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify({ contents: [{ role: "user", parts: parts }], generationConfig: generationConfig }),
    signal: AbortSignal.timeout(90000)
  });
  const data = await r.json().catch(function () { return {}; });
  if (!r.ok) throw Object.assign(new Error((data.error && data.error.message) || "Gemini request failed."), { status: 502 });
  return data;
}
function geminiText(data) {
  const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || [];
  return parts.map(function (p) { return p.text || ""; }).join("\n").trim();
}
function parseClaims(raw) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  let obj;
  try { obj = JSON.parse(raw.slice(start, end + 1)); } catch (_) { return []; }
  if (!Array.isArray(obj.claims)) return [];
  return obj.claims.map(function (x) { return String(x).trim(); }).filter(function (x) { return x.length >= 8 && x.length <= 600; }).slice(0, 3);
}
async function readMediaClaims(body, kind) {
  const bytes = Buffer.from(String(body.mediaBase64 || ""), "base64");
  let limit = 8 * 1024 * 1024;
  if (kind === "video") limit = 16 * 1024 * 1024;
  if (!bytes.length || bytes.length > limit) throw Object.assign(new Error("Media file size limit exceeded."), { status: 413 });
  let allowed = ["image/jpeg", "image/png", "image/webp"];
  if (kind === "video") allowed = ["video/mp4", "video/quicktime", "video/webm"];
  if (allowed.indexOf(body.mimeType) < 0) throw Object.assign(new Error("Unsupported media format."), { status: 415 });
  const context = String(body.context || "").trim().slice(0, 500);
  const instruction = "Extract only factual claims explicitly visible or spoken in this media. Do not infer context, identify people or decide truth. Return only JSON { claims: [claim] } with up to three checkable claims." +
    (context ? "\\nUser-provided context for disambiguation only; it is not evidence and must not be turned into a claim: " + context : "");
  const data = await gemini("gemini-3.8-flash", [
    { inlineData: { mimeType: body.mimeType, data: bytes.toString("base64") } },
    { text: instruction }
  ], false);
  const claims = parseClaims(geminiText(data));
  if (!claims.length) throw Object.assign(new Error("इस media से जाँच योग्य स्पष्ट दावा नहीं मिला। दावा अलग से लिखें।"), { status: 422 });
  return claims;
}
async function searchFactChecks(claim) {
  if (!FACTCHECK_KEY) throw Object.assign(new Error("GOOGLE_FACT_CHECK_API_KEY Render backend में सेट नहीं है।"), { status: 503, code: "FACTCHECK_KEY_MISSING" });
  const url = new URL("https://factchecktools.googleapis.com/v1alpha1/claims:search");
  url.searchParams.set("query", claim);
  url.searchParams.set("pageSize", "10");
  url.searchParams.set("key", FACTCHECK_KEY);
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  const data = await r.json().catch(function () { return {}; });
  if (!r.ok) throw Object.assign(new Error((data.error && data.error.message) || "Google Fact Check search failed."), { status: 502 });
  const output = [];
  (data.claims || []).forEach(function (claimResult) {
    (claimResult.claimReview || []).forEach(function (review) {
      output.push({
        matchedClaim: claimResult.text || "",
        publisher: (review.publisher && review.publisher.name) || "",
        publisherSite: (review.publisher && review.publisher.site) || "",
        title: review.title || "Published fact-check",
        rating: review.textualRating || "Rating not supplied",
        date: review.reviewDate || "",
        language: review.languageCode || "",
        url: review.url || ""
      });
    });
  });
  return output;
}
async function factCheck(body) {
  const kind = String(body.type || "text").toLowerCase();
  let claims = [];
  const sourceUrl = String(body.url || "").trim();
  if (kind === "text" || kind === "url") {
    const claim = String(body.claim || "").trim();
    if (claim.length < 8) throw Object.assign(new Error("कम-से-कम 8 अक्षरों का दावा लिखें। URL के साथ दावा भी लिखें।"), { status: 400 });
    if (kind === "url") {
      if (!sourceUrl) throw Object.assign(new Error("Social Post या Webpage का URL दर्ज करें।"), { status: 400 });
      let parsed;
      try { parsed = new URL(sourceUrl); } catch (_) { throw Object.assign(new Error("Valid URL दर्ज करें।"), { status: 400 }); }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw Object.assign(new Error("केवल HTTP/HTTPS URL स्वीकार है।"), { status: 400 });
    }
    claims = [claim.slice(0, 600)];
  } else if (kind === "image" || kind === "video") {
    claims = await readMediaClaims(body, kind);
  } else {
    throw Object.assign(new Error("Choose text, image, video or url."), { status: 400 });
  }
  const results = await Promise.all(claims.map(async function (claim) {
    return { claim: claim, reviews: await searchFactChecks(claim) };
  }));
  const unique = new Map();
  results.forEach(function (item) {
    item.reviews.forEach(function (review) {
      const key = review.url || (review.publisher + "|" + review.title + "|" + review.date);
      if (!unique.has(key)) unique.set(key, review);
    });
  });
  const reviews = Array.from(unique.values()).slice(0, 20);
  let status = "NO_MATCHING_PUBLISHED_FACT_CHECKS";
  let explanation = "Google Fact Check डेटाबेस में मेल खाता प्रकाशित fact-check नहीं मिला। इसका अर्थ यह नहीं कि दावा सही या गलत है।";
  if (reviews.length) {
    status = "PUBLISHED_FACT_CHECKS_FOUND";
    explanation = "नीचे पहले से प्रकाशित fact-check reviews हैं। रेटिंग संबंधित publisher की है, अGyan360 का नया verdict नहीं।";
  }
  return {
    checkedAt: new Date().toISOString(),
    inputType: kind,
    submittedUrl: sourceUrl || null,
    claims: results.map(function (item) { return item.claim; }),
    status: status,
    reviews: reviews,
    explanation: explanation,
    limitation: "यह टूल पहले से प्रकाशित ClaimReview fact-checks खोजता है। यह अपने-आप किसी दावे को सही या गलत घोषित नहीं करता।"
  };
}

async function generateImage(body) {
  const prompt = String(body.prompt || "").trim();
  if (prompt.length < 20 || prompt.length > 4000) throw Object.assign(new Error("Image prompt 20 से 4,000 अक्षरों के बीच होना चाहिए."), { status: 400 });
  const safePrompt = "Create an original 16:9 editorial illustration for a Hindi news website. It is an illustration, not documentary evidence or a real photograph of an event. Do not invent real people, official insignia, readable text, logos or watermarks. Avoid graphic violence. " + prompt;
  const failures = [];
  if (GEMINI_KEY) {
    try {
      const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
        body: JSON.stringify({
          model: "gemini-3.1-flash-image",
          input: [{ type: "text", text: safePrompt }],
          response_format: { type: "image", aspect_ratio: "16:9" }
        }),
        signal: AbortSignal.timeout(120000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((data.error && data.error.message) || ("Gemini image HTTP " + response.status));
      let image = data.output_image || null;
      if (!image && Array.isArray(data.steps)) {
        for (const step of data.steps) {
          for (const part of (step.content || [])) {
            if (part.type === "image" && part.data) image = { data: part.data, mime_type: part.mime_type };
          }
        }
      }
      if (!image || !image.data) throw new Error("Gemini image output missing.");
      return { mimeType: image.mime_type || image.mimeType || "image/png", imageBase64: image.data, model: "gemini-3.1-flash-image", provider: "Gemini" };
    } catch (e) { failures.push("Gemini: " + e.message); }
  }
  if (CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN) {
    try {
      const endpoint = "https://api.cloudflare.com/client/v4/accounts/" +
        encodeURIComponent(CLOUDFLARE_ACCOUNT_ID) + "/ai/run/" + CLOUDFLARE_IMAGE_MODEL;
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "Authorization": "Bearer " + CLOUDFLARE_API_TOKEN, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: safePrompt, steps: 4 }),
        signal: AbortSignal.timeout(120000)
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || data.success === false) {
        const detail = (data.errors && data.errors[0] && data.errors[0].message) || ("Cloudflare image HTTP " + r.status);
        throw new Error(detail);
      }
      const encoded = data.result && data.result.image;
      if (!encoded) throw new Error("Cloudflare image output missing.");
      return { mimeType: "image/jpeg", imageBase64: encoded, model: CLOUDFLARE_IMAGE_MODEL, provider: "Cloudflare Workers AI" };
    } catch (e) { failures.push("Cloudflare Workers AI: " + e.message); }
  }
  if (OPENAI_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { "Authorization": "Bearer " + OPENAI_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-flare", prompt: safePrompt, size: "1536x864", quality: "low", output_format: "jpeg", output_compression: 85, n: 1 }),
        signal: AbortSignal.timeout(120000)
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((data.error && data.error.message) || ("OpenAI image HTTP " + r.status));
      const encoded = data.data && data.data[0] && data.data[0].b64_json;
      if (!encoded) throw new Error("OpenAI image output missing.");
      return { mimeType: "image/jpeg", imageBase64: encoded, model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-flare", provider: "OpenAI" };
    } catch (e) { failures.push("OpenAI: " + e.message); }
  }
  throw Object.assign(new Error("All image providers failed. " + failures.join(" | ")), { status: 502, code: "IMAGE_PROVIDERS_FAILED" });
}

async function runCloudflareImageSelfTest() {
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_API_TOKEN) {
    console.error("CLOUDFLARE_IMAGE_SELF_TEST_FAILED", "missing_credentials");
    return;
  }
  try {
    const endpoint = "https://api.cloudflare.com/client/v4/accounts/" +
      encodeURIComponent(CLOUDFLARE_ACCOUNT_ID) + "/ai/run/" + CLOUDFLARE_IMAGE_MODEL;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + CLOUDFLARE_API_TOKEN,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        prompt: "Editorial illustration of a modern Indian newsroom, journalists at computers, warm natural light, no text, no logos.",
        steps: 4
      }),
      signal: AbortSignal.timeout(120000)
    });
    const data = await response.json().catch(function () { return {}; });
    if (!response.ok || data.success === false) {
      const detail = data.errors && data.errors[0] && data.errors[0].message;
      console.error("CLOUDFLARE_IMAGE_SELF_TEST_FAILED", "http_status=" + response.status,
        "provider_error=" + String(detail || "unspecified").slice(0, 180));
      return;
    }
    const encoded = data.result && data.result.image;
    if (typeof encoded !== "string" || encoded.length < 1000) {
      console.error("CLOUDFLARE_IMAGE_SELF_TEST_FAILED", "image_payload_missing_or_invalid");
      return;
    }
    console.log("CLOUDFLARE_IMAGE_SELF_TEST_OK", "model=" + CLOUDFLARE_IMAGE_MODEL,
      "image_base64_chars=" + encoded.length);
  } catch (err) {
    // Never log error.message: malformed Authorization errors can include the token itself.
    console.error("CLOUDFLARE_IMAGE_SELF_TEST_FAILED", "exception_type=" +
      String(err && err.name || "UnknownError"));
  }
}

function oauthPage(res, code, html) {
  res.writeHead(code, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff"
  });
  res.end("<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Agyan360 WordPress connection</title></head><body style=\"font:16px system-ui;max-width:720px;margin:40px auto;padding:0 18px\">" + html + "</body></html>");
}
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, function (ch) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[ch];
  });
}
function signOAuthState(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.WP_OAUTH_STATE_SECRET).update(encoded).digest("hex");
  return encoded + "." + signature;
}
function verifyOAuthState(state) {
  if (!process.env.WP_OAUTH_STATE_SECRET || typeof state !== "string") return false;
  const parts = state.split(".");
  if (parts.length !== 2) return false;
  const expected = crypto.createHmac("sha256", process.env.WP_OAUTH_STATE_SECRET).update(parts[0]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], "hex"); } catch (_) { return false; }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
  let payload;
  try { payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); } catch (_) { return false; }
  return Boolean(payload && Number.isFinite(payload.iat) && Date.now() - payload.iat >= 0 && Date.now() - payload.iat <= 10 * 60 * 1000);
}
function startWordPressOAuth(res) {
  const required = ["WP_CLIENT_ID", "WP_CLIENT_SECRET", "WP_REDIRECT_URI", "WP_OAUTH_STATE_SECRET", "WP_SITE_SLUG"];
  const missing = required.filter(function (key) { return !process.env[key]; });
  if (missing.length) return oauthPage(res, 503, "<h2>WordPress connection is not configured</h2><p>Missing Render environment settings: " + escapeHtml(missing.join(", ")) + ".</p>");
  const state = signOAuthState({ iat: Date.now(), nonce: crypto.randomBytes(18).toString("hex") });
  const auth = new URL("https://public-api.wordpress.com/oauth2/authorize");
  auth.searchParams.set("client_id", process.env.WP_CLIENT_ID);
  auth.searchParams.set("redirect_uri", process.env.WP_REDIRECT_URI);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "posts media taxonomy");
  auth.searchParams.set("blog", process.env.WP_SITE_SLUG);
  auth.searchParams.set("state", state);
  res.writeHead(302, { Location: auth.toString(), "Cache-Control": "no-store" });
  res.end();
}
async function finishWordPressOAuth(url, res) {
  if (url.searchParams.get("error")) {
    return oauthPage(res, 400, "<h2>WordPress authorization was not completed</h2><p>" + escapeHtml(url.searchParams.get("error_description") || url.searchParams.get("error")) + "</p>");
  }
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !verifyOAuthState(state)) throw new Error("Missing authorization code or invalid/expired OAuth state.");
  const form = new URLSearchParams({
    client_id: process.env.WP_CLIENT_ID || "",
    client_secret: process.env.WP_CLIENT_SECRET || "",
    code: code,
    grant_type: "authorization_code",
    redirect_uri: process.env.WP_REDIRECT_URI || ""
  });
  const response = await fetch("https://public-api.wordpress.com/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
    signal: AbortSignal.timeout(30000)
  });
  const data = await response.json().catch(function () { return {}; });
  if (!response.ok || !data.access_token) {
    const reason = data.error_description || data.error || ("WordPress token endpoint returned HTTP " + response.status);
    throw new Error(String(reason).slice(0, 300));
  }
  const grantedScopes = new Set(String(data.scope || "").split(/[\s,]+/).filter(Boolean));
  const requiredScopes = ["posts", "media", "taxonomy"];
  const missingScopes = requiredScopes.filter(function (scope) { return !grantedScopes.has(scope); });
  if (missingScopes.length) {
    throw new Error("WordPress authorization did not grant all required permissions (" + missingScopes.join(", ") + "). Re-authorize and approve posts, media and taxonomy.");
  }

  const site = String(process.env.WP_SITE_SLUG || "").trim()
    .replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (!site || /[\/?#\s]/.test(site)) throw new Error("WP_SITE_SLUG must be a site address such as agyan360.wordpress.com, without https:// or a path.");

  // Verify this exact token against the selected site's posts endpoint before showing it to the user.
  const verifyResponse = await fetch(
    "https://public-api.wordpress.com/rest/v1.1/sites/" + encodeURIComponent(site) + "/posts?number=1",
    { method: "GET", headers: { Authorization: "Bearer " + data.access_token }, signal: AbortSignal.timeout(20000) }
  );
  const verifyData = await verifyResponse.json().catch(function () { return {}; });
  if (!verifyResponse.ok) {
    throw new Error("WordPress issued a token, but the selected site verification failed (HTTP " + verifyResponse.status + "): " +
      String(verifyData.message || verifyData.error || "Could not access the selected site's posts endpoint").slice(0, 220));
  }

  const token = escapeHtml(data.access_token);
  return oauthPage(res, 200,
    "<h2>WordPress authorization successful and verified</h2>" +
    "<p>The token was checked against <strong>" + escapeHtml(site) + "</strong> before display. Granted permissions: <strong>posts, media, taxonomy</strong>.</p>" +
    "<p>Copy only this access token into Google Apps Script → Project Settings → Script Properties → <code>WP_ACCESS_TOKEN</code>. Set <code>WP_SITE</code> to <code>" + escapeHtml(site) + "</code>. Do not use a ChatGPT connector token, Client ID, Client Secret or authorization code.</p>" +
    "<textarea id=\"token\" readonly autocomplete=\"off\" spellcheck=\"false\" style=\"box-sizing:border-box;width:100%;min-height:110px\">" + token + "</textarea>" +
    "<p><button onclick=\"document.getElementById('token').select();document.execCommand('copy');this.textContent='Copied'\">Copy verified token</button></p>" +
    "<p>You may close this page after saving the token privately. Never put it in GitHub, logs or chat.</p>"
  );
}

const app = http.createServer(async function (req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/auth/wp/start") return startWordPressOAuth(res);
  if (req.method === "GET" && url.pathname === "/auth/wp/callback") {
    try {
      return await finishWordPressOAuth(url, res);
    } catch (err) {
      // Log only a short error message; never log the OAuth code, access token or client secret.
      console.error("WORDPRESS_OAUTH_CALLBACK_FAILED", err && err.name ? err.name : "Error",
        String(err && err.message || "Unknown OAuth callback error").slice(0, 200));
      return oauthPage(res, 502, "<h2>OAuth callback failed</h2><p>Check Render service logs for the non-secret error reference.</p>");
    }
  }
  if (req.method === "POST" && url.pathname === "/api/generate-audio") {
    return reply(res, 410, { error: "Podcast generation is disabled for Agyan360 Newsroom." });
  }
  if (req.method === "GET" && url.pathname === "/healthz") {
    return reply(res, 200, {
      ok: true,
      service: "agyan360-fact-check-api",
      configured: {
        gemini: Boolean(GEMINI_KEY),
        googleFactCheck: Boolean(FACTCHECK_KEY),
        imageAutomationToken: Boolean(IMAGE_TOKEN),
        openaiImage: Boolean(OPENAI_KEY),
        cloudflareImage: Boolean(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN),
        wordpressOAuth: Boolean(process.env.WP_CLIENT_ID && process.env.WP_CLIENT_SECRET &&
          process.env.WP_REDIRECT_URI && process.env.WP_OAUTH_STATE_SECRET && process.env.WP_SITE_SLUG),
        googleTts: false
      },
      capabilities: {
        textFactCheck: Boolean(FACTCHECK_KEY),
        urlFactCheck: Boolean(FACTCHECK_KEY),
        imageFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        videoFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        newsImageGeneration: Boolean((GEMINI_KEY || OPENAI_KEY || (CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN)) && IMAGE_TOKEN),
        imageProviderQuotaVerified: false,
        podcastAudioGeneration: false
      },
      notes: {
        imageProviderQuota: "Health checks confirm that credentials are present; they do not test provider quota, billing, or image-generation availability.",
        factCheck: "Published ClaimReview lookup requires GOOGLE_FACT_CHECK_API_KEY. No match is not a truth verdict."

      }
    });
  }
  if (req.method !== "POST" || (url.pathname !== "/api/fact-check" && url.pathname !== "/api/generate-image")) return reply(res, 404, { error: "Not found" });
  if (!allowRate(req)) return reply(res, 429, { error: "Too many requests. Try again later." });
  try {
    const body = await readJson(req);
    if (url.pathname === "/api/generate-image") {
      if (!secureTokenMatch(req.headers["x-agyan360-token"], IMAGE_TOKEN)) return reply(res, 401, { error: "Media automation is not authorized." });
      return reply(res, 200, await generateImage(body));
    }
    return reply(res, 200, await factCheck(body));
  } catch (err) {
    return reply(res, Number(err.status) || 500, { error: err.message || "Unexpected server error.", code: err.code || "REQUEST_FAILED" });
  }
});
if (require.main === module) {
  app.listen(PORT, "0.0.0.0", function () {
    console.log("Agyan360 API listening on " + PORT);
    if (process.env.CLOUDFLARE_IMAGE_SELF_TEST === "true") {
      console.log("CLOUDFLARE_IMAGE_SELF_TEST_STARTED");
      runCloudflareImageSelfTest();
    }
  });
}

module.exports = { app, secureTokenMatch };
