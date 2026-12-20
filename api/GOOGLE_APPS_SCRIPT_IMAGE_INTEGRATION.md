# Apps Script integration — generated news image

The Apps Script source is not part of this GitHub repository. This document describes the exact merge needed; it is not an automatic edit of the live Apps Script project.

## A. Set Script Properties

In Google Apps Script, open Project Settings > Script Properties and add:

- AGYAN360_API_URL = the Render API service URL, without a trailing slash
- AGYAN360_AUTOMATION_TOKEN = the same secret stored in the API Render service

Do not paste either secret into chat or commit them to GitHub.

Keep the existing GROQ_API_KEY, WordPress OAuth settings, NEWS_LOG_SHEET_ID, and Telegram settings.

## B. Add image_prompt to the Groq article JSON

The article-generation response must include a string named image_prompt. It should describe a neutral, original, 16:9 editorial illustration related only to the verified facts in the article. No readable text, logos, watermarks, fabricated real-person likenesses, or invented documentary scene.

Do not ask Groq to invent extra event details for the picture. The prompt must be based only on the approved article.

## C. Add this helper function

function generateAndUploadFeaturedImage_(article, oauthService) {
  const props = PropertiesService.getScriptProperties();
  const apiUrl = props.getProperty("AGYAN360_API_URL");
  const token = props.getProperty("AGYAN360_AUTOMATION_TOKEN");
  if (!apiUrl || !token) throw new Error("Agyan360 image API settings are missing.");

  const prompt = String(article.image_prompt || "").trim();
  if (prompt.length < 20) throw new Error("Article image_prompt is missing.");

  const imageResponse = UrlFetchApp.fetch(apiUrl + "/api/generate-image", {
    method: "post",
    contentType: "application/json",
    headers: { "X-AGYAN360-TOKEN": token },
    payload: JSON.stringify({ prompt: prompt }),
    muteHttpExceptions: true
  });
  if (imageResponse.getResponseCode() !== 200) {
    throw new Error("Image generation failed: " + imageResponse.getContentText());
  }

  const generated = JSON.parse(imageResponse.getContentText());
  const mimeType = generated.mimeType || "image/png";
  const extension = mimeType === "image/jpeg" ? "jpg" : "png";
  const blob = Utilities.newBlob(
    Utilities.base64Decode(generated.imageBase64),
    mimeType,
    "agyan360-news-" + Date.now() + "." + extension
  );

  const mediaUrl = "https://public-api.wordpress.com/rest/v1.1/sites/agyan360.wordpress.com/media/new";
  const mediaResponse = UrlFetchApp.fetch(mediaUrl, {
    method: "post",
    headers: { Authorization: "Bearer " + oauthService.getAccessToken() },
    payload: { "media[]": blob },
    muteHttpExceptions: true
  });
  if (mediaResponse.getResponseCode() < 200 || mediaResponse.getResponseCode() >= 300) {
    throw new Error("WordPress image upload failed: " + mediaResponse.getContentText());
  }

  const mediaJson = JSON.parse(mediaResponse.getContentText());
  const media = (mediaJson.media && mediaJson.media[0]) || mediaJson;
  const mediaId = Number(media.ID || media.id);
  if (!mediaId) throw new Error("WordPress did not return a media ID.");
  return mediaId;
}

## D. Attach the image to the post

Inside the existing publishToWordPress_ function, after obtaining the existing WordPress OAuth service and before posting, call:

const featuredImageId = generateAndUploadFeaturedImage_(article, service);

Add this field to the existing post payload:

featured_image: featuredImageId

Use the same OAuth service instance already created by the current script. Do not create a second OAuth flow.

## E. Add a safe fallback

Do not publish if image generation or upload fails. Log the error and leave the item unprocessed for a later retry. Never publish an image-less story if the editorial settings require an image.

## F. Do not run the old draft test

The current Apps Script configuration previously showed WP_STATUS set to publish. A function named testWordPressDraft could therefore create a public post. Do not run it as a test.

The helper cannot be merged safely until the exact current Apps Script source is available for inspection. The source code is not stored in this GitHub repository.
