const http = require("node:http");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT || 10000);
const SITE_ORIGIN = process.env.CORS_ORIGIN || "https://agyan360.onrender.com";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const FACTCHECK_KEY = process.env.GOOGLE_FACT_CHECK_API_KEY || "";
const IMAGE_TOKEN = process.env.AGYAN360_AUTOMATION_TOKEN || "";
const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
const GOOGLE_TTS_SERVICE_ACCOUNT_JSON = process.env.GOOGLE_TTS_SERVICE_ACCOUNT_JSON || "";
let googleTtsTokenCache = { token: "", expiresAt: 0 };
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
function allowRate(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "unknown").split(",")[0];
  const now = Date.now();
  let entry = counters.get(ip);
  if (!entry || now - entry.started > 600000) entry = { started: now, count: 0 };
  entry.count += 1;
  counters.set(ip, entry);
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
  const instruction = "Extract only factual claims explicitly visible or spoken in this media. Do not infer context, identify people or decide truth. Return only JSON { claims: [claim] } with up to three checkable claims.";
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
    if (kind === "url" && sourceUrl) {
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
  if (OPENAI_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: { "Authorization": "Bearer " + OPENAI_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-flare", prompt: safePrompt, size: "1536x1024", quality: "low", n: 1 }),
        signal: AbortSignal.timeout(120000)
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((data.error && data.error.message) || ("OpenAI image HTTP " + r.status));
      const encoded = data.data && data.data[0] && data.data[0].b64_json;
      if (!encoded) throw new Error("OpenAI image output missing.");
      return { mimeType: "image/png", imageBase64: encoded, model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-2.5-flare", provider: "OpenAI" };
    } catch (e) { failures.push("OpenAI: " + e.message); }
  }
  throw Object.assign(new Error("All image providers failed. " + failures.join(" | ")), { status: 502, code: "IMAGE_PROVIDERS_FAILED" });
}
async function getGoogleTtsAccessToken() {
  if (googleTtsTokenCache.token && googleTtsTokenCache.expiresAt > Date.now() + 60000) return googleTtsTokenCache.token;
  if (!GOOGLE_TTS_SERVICE_ACCOUNT_JSON) throw Object.assign(new Error("GOOGLE_TTS_SERVICE_ACCOUNT_JSON Render backend में सेट नहीं है।"), { status: 503, code: "GOOGLE_TTS_CREDENTIALS_MISSING" });
  let account;
  try { account = JSON.parse(GOOGLE_TTS_SERVICE_ACCOUNT_JSON); } catch (_) { throw Object.assign(new Error("Google TTS service account JSON invalid है।"), { status: 503 }); }
  if (!account.client_email || !account.private_key) throw Object.assign(new Error("Google TTS service account में client_email/private_key missing है।"), { status: 503 });
  const enc = value => Buffer.from(value).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = enc(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + enc(JSON.stringify({
    iss: account.client_email, scope: "https://www.googleapis.com/auth/cloud-platform",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600
  }));
  const signer = crypto.createSign("RSA-SHA256");
  signer.update(unsigned);
  const assertion = unsigned + "." + signer.sign(account.private_key, "base64url");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(20000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw Object.assign(new Error("Google OAuth token error: " + ((data.error_description || data.error) || response.status)), { status: 502 });
  googleTtsTokenCache = { token: data.access_token, expiresAt: Date.now() + Number(data.expires_in || 3600) * 1000 };
  return data.access_token;
}
function splitTextByBytes(text, maxBytes) {
  const chunks = [];
  let current = "";
  let bytes = 0;
  for (const char of text) {
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > maxBytes && current) { chunks.push(current); current = ""; bytes = 0; }
    current += char; bytes += size;
  }
  if (current) chunks.push(current);
  return chunks;
}
async function generateAudio(body) {
  const text = String(body.text || "").trim();
  if (text.length < 80 || text.length > 24000) throw Object.assign(new Error("Podcast narration 80 से 24,000 अक्षरों के बीच होनी चाहिए।"), { status: 400 });
  const token = await getGoogleTtsAccessToken();
  const chunks = splitTextByBytes(text, 4500);
  const audioParts = [];
  for (const chunk of chunks) {
    const response = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
      method: "POST",
      headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({
        input: { text: chunk },
        voice: { languageCode: "hi-IN", name: process.env.GOOGLE_TTS_VOICE || "hi-IN-Standard-A" },
        audioConfig: { audioEncoding: "MP3", speakingRate: 1.0 }
      }),
      signal: AbortSignal.timeout(60000)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.audioContent) throw Object.assign(new Error("Google Cloud TTS HTTP " + response.status + ": " + ((data.error && data.error.message) || "Audio response missing")), { status: 502 });
    audioParts.push(Buffer.from(data.audioContent, "base64"));
  }
  return { mimeType: "audio/mpeg", audioBase64: Buffer.concat(audioParts).toString("base64"), format: "mp3", provider: "Google Cloud Text-to-Speech", voice: process.env.GOOGLE_TTS_VOICE || "hi-IN-Standard-A", chunks: chunks.length };
}

const WP_CLIENT_ID = process.env.WP_CLIENT_ID || "";
const WP_CLIENT_SECRET = process.env.WP_CLIENT_SECRET || "";
const WP_REDIRECT_URI = process.env.WP_REDIRECT_URI || "";
const WP_OAUTH_STATE_SECRET = process.env.WP_OAUTH_STATE_SECRET || "";

function safeEqual(a, b) {
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function signOAuthState(payload) {
  return crypto.createHmac("sha256", WP_OAUTH_STATE_SECRET).update(payload).digest("base64url");
}
function htmlEscape(value) {
  return String(value || "").replace(/[&<>"']/g, function(ch) {
    return ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch];
  });
}
function oauthPage(res, status, html) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, private",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"
  });
  res.end(html);
}
function startWordPressOAuth(res) {
  if (!WP_CLIENT_ID || !WP_REDIRECT_URI || !WP_OAUTH_STATE_SECRET) {
    return oauthPage(res, 503, "<h2>OAuth setup incomplete</h2><p>Set WP_CLIENT_ID, WP_REDIRECT_URI and WP_OAUTH_STATE_SECRET in Render.</p>");
  }
  const payload = Buffer.from(String(Date.now()) + "." + crypto.randomBytes(24).toString("hex")).toString("base64url");
  const state = payload + "." + signOAuthState(payload);
  const params = new URLSearchParams({
    client_id: WP_CLIENT_ID,
    redirect_uri: WP_REDIRECT_URI,
    response_type: "code",
    scope: "posts media",
    blog: process.env.WP_SITE_SLUG || "agyan360.wordpress.com",
    state: state
  });
  res.writeHead(302, { Location: "https://public-api.wordpress.com/oauth2/authorize?" + params.toString(), "Cache-Control": "no-store" });
  res.end();
}
async function finishWordPressOAuth(url, res) {
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const error = url.searchParams.get("error") || "";
  if (error) return oauthPage(res, 400, "<h2>WordPress authorization denied</h2><p>" + htmlEscape(error) + "</p>");
  if (!code || !state || !WP_CLIENT_ID || !WP_CLIENT_SECRET || !WP_REDIRECT_URI || !WP_OAUTH_STATE_SECRET) {
    return oauthPage(res, 400, "<h2>OAuth callback incomplete</h2><p>Restart at /auth/wp/start.</p>");
  }
  const split = state.lastIndexOf(".");
  if (split < 1) return oauthPage(res, 400, "<h2>Invalid OAuth state</h2>");
  const payload = state.slice(0, split);
  const signature = state.slice(split + 1);
  if (!safeEqual(signature, signOAuthState(payload))) return oauthPage(res, 400, "<h2>OAuth state validation failed</h2>");
  let decoded;
  try { decoded = Buffer.from(payload, "base64url").toString("utf8"); } catch (_) {}
  const timestamp = Number(String(decoded || "").split(".")[0]);
  if (!timestamp || Date.now() - timestamp > 10 * 60 * 1000 || timestamp > Date.now() + 30000) {
    return oauthPage(res, 400, "<h2>OAuth state expired</h2><p>Restart at /auth/wp/start.</p>");
  }
  const form = new URLSearchParams({
    client_id: WP_CLIENT_ID,
    client_secret: WP_CLIENT_SECRET,
    code: code,
    grant_type: "authorization_code",
    redirect_uri: WP_REDIRECT_URI
  });
  const tokenResponse = await fetch("https://public-api.wordpress.com/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
    signal: AbortSignal.timeout(20000)
  });
  const data = await tokenResponse.json().catch(function() { return {}; });
  if (!tokenResponse.ok || !data.access_token) {
    return oauthPage(res, 502, "<h2>WordPress token exchange failed</h2><p>HTTP " + tokenResponse.status + ". Verify Client ID, rotated Client Secret and exact Redirect URI in WordPress Developer Console. No credentials were logged.</p>");
  }
  const token = htmlEscape(data.access_token);
  return oauthPage(res, 200,
    "<!doctype html><html><head><meta charset='utf-8'><title>Agyan360 WordPress OAuth</title></head><body style='font:16px system-ui;max-width:720px;margin:40px auto;padding:0 16px'>" +
    "<h2>WordPress authorization completed</h2><p>Copy this token directly into Apps Script → Project Settings → Script Properties → <code>WP_ACCESS_TOKEN</code>. Do not send it in chat or save it in GitHub.</p>" +
    "<textarea readonly rows='5' style='width:100%;font:13px monospace'>" + token + "</textarea>" +
    "<p>Close this page after copying. This response is not cached and the token is not written to server logs.</p></body></html>"
  );
}

const app = http.createServer(async function (req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/auth/wp/start") return startWordPressOAuth(res);
  if (req.method === "GET" && url.pathname === "/auth/wp/callback") {
    try { return await finishWordPressOAuth(url, res); }
    catch (_) { return oauthPage(res, 502, "<h2>OAuth callback failed</h2><p>Check Render service logs for a non-secret error reference.</p>"); }
  }
  if (req.method === "POST" && url.pathname === "/api/generate-audio") {
    return reply(res, 410, { error: "Podcast generation is disabled for Agyan360 Newsroom." });
  }
  if (req.method === "GET" && url.pathname === "/healthz") {
    return reply(res, 200, {
      ok: true,
      service: "agyan360-fact-check-api",
      configured: { gemini: Boolean(GEMINI_KEY), googleFactCheck: Boolean(FACTCHECK_KEY), imageAutomationToken: Boolean(IMAGE_TOKEN), openaiImage: Boolean(OPENAI_KEY), googleTts: Boolean(GOOGLE_TTS_SERVICE_ACCOUNT_JSON) },
      capabilities: {
        textFactCheck: Boolean(FACTCHECK_KEY),
        urlFactCheck: Boolean(FACTCHECK_KEY),
        imageFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        videoFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        newsImageGeneration: Boolean((GEMINI_KEY || OPENAI_KEY) && IMAGE_TOKEN), podcastAudioGeneration: false
      }
    });
  }
  if (req.method !== "POST" || (url.pathname !== "/api/fact-check" && url.pathname !== "/api/generate-image")) return reply(res, 404, { error: "Not found" });
  if (!allowRate(req)) return reply(res, 429, { error: "Too many requests. Try again later." });
  try {
    const body = await readJson(req);
    if (url.pathname === "/api/generate-image" || url.pathname === "/api/generate-audio") {
      if (!IMAGE_TOKEN || req.headers["x-agyan360-token"] !== IMAGE_TOKEN) return reply(res, 401, { error: "Media automation is not authorized." });
      return reply(res, 200, url.pathname === "/api/generate-image" ? await generateImage(body) : await generateAudio(body));
    }
    return reply(res, 200, await factCheck(body));
  } catch (err) {
    return reply(res, Number(err.status) || 500, { error: err.message || "Unexpected server error.", code: err.code || "REQUEST_FAILED" });
  }
});
app.listen(PORT, "0.0.0.0", function () { console.log("Agyan360 API listening on " + PORT); });
