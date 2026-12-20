const http = require("node:http");

const PORT = Number(process.env.PORT || 10000);
const SITE_ORIGIN = process.env.CORS_ORIGIN || "https://agyan360.onrender.com";
const GEMINI_KEY = process.env.GEMINI_API_KEY || "";
const FACTCHECK_KEY = process.env.GOOGLE_FACT_CHECK_API_KEY || "";
const IMAGE_TOKEN = process.env.AGYAN360_AUTOMATION_TOKEN || "";
const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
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
  if (prompt.length < 20 || prompt.length > 4000) throw Object.assign(new Error("Image prompt 20 से 4,000 अक्षरों के बीच होना चाहिए।"), { status: 400 });
  const safePrompt = "Create an original 16:9 editorial illustration for a Hindi news website. It is an illustration, not documentary evidence or a real photograph of an event. Do not invent real people, official insignia, readable text, logos or watermarks. Avoid graphic violence. " + prompt;
  const failures = [];
  if (GEMINI_KEY) {
    try {
      const data = await gemini("gemini-3.1-flash-image", [{ text: safePrompt }], true);
      const parts = data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || [];
      let image = null;
      for (const part of parts) {
        if (part.inlineData && part.inlineData.data) image = part.inlineData;
        if (part.inline_data && part.inline_data.data) image = part.inline_data;
      }
      if (!image) throw new Error("Gemini image output missing.");
      return { mimeType: image.mimeType || image.mime_type || "image/png", imageBase64: image.data, model: "gemini-3.1-flash-image", provider: "Gemini" };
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
async function generateAudio(body) {
  if (!OPENAI_KEY) throw Object.assign(new Error("OPENAI_API_KEY Render backend में सेट नहीं है।"), { status: 503, code: "OPENAI_API_KEY_MISSING" });
  const text = String(body.text || "").trim();
  if (text.length < 80 || text.length > 24000) throw Object.assign(new Error("Podcast narration 80 से 24,000 अक्षरों के बीच होनी चाहिए।"), { status: 400 });
  const chunks = text.match(/[\\s\\S]{1,3800}/g) || [];
  const audioParts = [];
  for (const chunk of chunks) {
    const r = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { "Authorization": "Bearer " + OPENAI_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: body.voice || "coral", input: chunk, instructions: "Speak clearly in natural Hindi. Use a warm, professional news-podcast presenter style. Pronounce names and numbers carefully." }),
      signal: AbortSignal.timeout(120000)
    });
    if (!r.ok) {
      const detail = await r.text();
      throw Object.assign(new Error("OpenAI TTS HTTP " + r.status + ": " + detail.slice(0, 300)), { status: 502 });
    }
    audioParts.push(Buffer.from(await r.arrayBuffer()));
  }
  const audio = Buffer.concat(audioParts);
  return { mimeType: "audio/mpeg", audioBase64: audio.toString("base64"), format: "mp3", provider: "OpenAI", chunks: chunks.length };
}
const app = http.createServer(async function (req, res) {
  cors(req, res);
  if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/healthz") {
    return reply(res, 200, {
      ok: true,
      service: "agyan360-fact-check-api",
      configured: { gemini: Boolean(GEMINI_KEY), googleFactCheck: Boolean(FACTCHECK_KEY), imageAutomationToken: Boolean(IMAGE_TOKEN), openai: Boolean(OPENAI_KEY) },
      capabilities: {
        textFactCheck: Boolean(FACTCHECK_KEY),
        urlFactCheck: Boolean(FACTCHECK_KEY),
        imageFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        videoFactCheck: Boolean(FACTCHECK_KEY && GEMINI_KEY),
        newsImageGeneration: Boolean((GEMINI_KEY || OPENAI_KEY) && IMAGE_TOKEN), podcastAudioGeneration: Boolean(OPENAI_KEY && IMAGE_TOKEN)
      }
    });
  }
  if (req.method !== "POST" || (url.pathname !== "/api/fact-check" && url.pathname !== "/api/generate-image" && url.pathname !== "/api/generate-audio")) return reply(res, 404, { error: "Not found" });
  if (!allowRate(req)) return reply(res, 429, { error: "Too many requests. Try again later." });
  try {
    const body = await readJson(req);
    if (url.pathname === "/api/generate-image") {
      if (!IMAGE_TOKEN || req.headers["x-agyan360-token"] !== IMAGE_TOKEN) return reply(res, 401, { error: "Image automation is not authorized." });
      return reply(res, 200, await generateImage(body));
    }
    return reply(res, 200, await factCheck(body));
  } catch (err) {
    return reply(res, Number(err.status) || 500, { error: err.message || "Unexpected server error.", code: err.code || "REQUEST_FAILED" });
  }
});
app.listen(PORT, "0.0.0.0", function () { console.log("Agyan360 API listening on " + PORT); });
