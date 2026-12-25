"use strict";
const sharp = require("sharp");
const WIDTH = 1024;
const HEIGHT = 576;
async function normalizeEditorialImage(image) {
  if (!image || typeof image.imageBase64 !== "string" || !image.imageBase64 || image.imageBase64.length > 32 * 1024 * 1024) throw new Error("Missing or oversized editorial image");
  const input = Buffer.from(image.imageBase64, "base64");
  const output = await sharp(input, { limitInputPixels: 32 * 1024 * 1024, failOn: "error" })
    .rotate().resize(WIDTH, HEIGHT, {fit:"cover", position:"centre"})
    .flatten({background:"#ffffff"}).jpeg({quality:85}).toBuffer({resolveWithObject:true});
  if (output.info.width !== WIDTH || output.info.height !== HEIGHT) throw new Error("Editorial image dimension check failed");
  return {...image, mimeType:"image/jpeg", imageBase64:output.data.toString("base64"), width:WIDTH, height:HEIGHT};
}
module.exports = {normalizeEditorialImage};
