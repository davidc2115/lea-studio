import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const api = fs.readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const bridge = fs.readFileSync(new URL("../android/app/src/main/java/com/leastudio/app/LeaBridge.java", import.meta.url), "utf8");
const start = api.indexOf("if (isMnn) {\\n        if (duoChar)");
const end = api.indexOf("      if (isHorde) {", start);
const block = api.slice(start, end);

test("local profile generation uses SD.cpp img2img rather than MNN face paste", () => {
  assert.ok(start >= 0 && end > start, "local generation block exists");
  assert.match(block, /sdCppStatus/);
  assert.match(block, /sdCppGenerate/);
  assert.match(block, /sdCppPoll/);
  assert.match(block, /source_image:\\s*sourceImage/);
  assert.match(block, /strength:\\s*sourceImage\\s*\\?\\s*0\\.62/);
  assert.match(block, /negative:/);
  assert.doesNotMatch(block, /mnnGenerate|composeFaceOnto/);
});

test("profile reference is required when a saved reference exists", () => {
  assert.match(block, /profileLayoutReferenceB64/);
  assert.match(block, /reference visage\\/silhouette n’a pas pu être préparée/);
});

test("portrait regeneration preserves an existing local reference", () => {
  const p = app.indexOf("async function generatePortraitChoices");
  const q = app.indexOf("function openPortraitPicker", p);
  const portrait = app.slice(p, q);
  assert.match(portrait, /provider === "mnn" \\? Object\\.assign\\(\\{\\}, c\\)/);
  assert.match(portrait, /faceFix: provider === "mnn"/);
});

test("Android bridge accepts img2img source image and negative prompt", () => {
  const p = bridge.indexOf("public String sdCppGenerate");
  const q = bridge.indexOf("private boolean makeExecutable", p);
  const sd = bridge.slice(p, q);
  assert.match(sd, /source_image/);
  assert.match(sd, /--negative-prompt/);
  assert.match(sd, /--init-img/);
  assert.match(sd, /--strength/);
});
