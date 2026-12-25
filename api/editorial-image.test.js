"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const sharp = require("sharp");
const {normalizeEditorialImage} = require("./editorial-image");
for (const [width,height] of [[1024,1024],[1536,1024],[1024,576],[576,1024]]) {
 test("normalize "+width+"x"+height,async ()=>{
   const input=await sharp({create:{width,height,channels:3,background:"#2771ad"}}).png().toBuffer();
   const r=await normalizeEditorialImage({mimeType:"image/png",imageBase64:input.toString("base64"),provider:"synthetic",model:"fixture"});
   const meta=await sharp(Buffer.from(r.imageBase64,"base64")).metadata();
   assert.equal(meta.width,1024);assert.equal(meta.height,576);assert.equal(meta.format,"jpeg");
   assert.equal(r.provider,"synthetic");assert.equal(r.model,"fixture");assert.equal(r.mimeType,"image/jpeg");
   assert.equal(r.width*9,r.height*16);
 });
}
test("reject invalid image",async()=>assert.rejects(normalizeEditorialImage({imageBase64:Buffer.from("invalid file").toString("base64")})));
test("reject missing image",async()=>assert.rejects(normalizeEditorialImage({})));
