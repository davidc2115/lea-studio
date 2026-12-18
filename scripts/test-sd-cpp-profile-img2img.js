import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const api = fs.readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const bridge = fs.readFileSync(new URL("../android/app/src/main/java/com/leastudio/app/LeaBridge.java", import.meta.url), "utf8");
const start = api.indexOf('if (isMnn) {\\n        if (duoChar)');
const end = api.indexOf("      if (isHorde) {", start);
const block = api.slice(start, end);

test("local profile generation uses SD.cpp img2img rather than MNN face paste", () => {
  assert.ok(start >= 0 && end > start, "local generation block exists");
  for (const token of ["sdCppStatus", "sdCppGenerate", "sdCppPoll", "source_image: sourceImage", "negative:", "--"]) {
    if (token !== "--") assert.ok(block.includes(token), "missing " + token);
  }
  assert.ok(!block.includes("mnnGenerate") && !block.includes("composeFaceOnto"));
});

test("profile reference is required when a saved reference exists", () => {
  assert.ok(block.includes("profileLayoutReferenceB64"));
  assert.ok(block.includes("référence visage/silhouette n’a pas pu être préparée"));
});

test("portrait regeneration preserves an existing local reference", () => {
  const p = app.indexOf("async function generatePortraitChoices");
  const q = app.indexOf("function openPortraitPicker", p);
  const portrait = app.slice(p, q);
  assert.ok(portrait.includes('provider === "mnn" ? Object.assign({}, c)'));
  assert.ok(portrait.includes('faceFix: provider === "mnn"'));
});

test("Android bridge accepts img2img source image and negative prompt", () => {
  const p = bridge.indexOf("public String sdCppGenerate");
  const q = bridge.indexOf("private boolean makeExecutable", p);
  const sd = bridge.slice(p, q);
  for (const token of ["source_image", "--negative-prompt", "--init-img", "--strength"]) assert.ok(sd.includes(token));
});
