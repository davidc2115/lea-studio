import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const api = fs.readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const bridge = fs.readFileSync(new URL("../android/app/src/main/java/com/leastudio/app/LeaBridge.java", import.meta.url), "utf8");

test("local profile generation uses SD.cpp img2img rather than MNN face paste", () => {
  const block = api.slice(api.indexOf('if (isMnn) {', api.indexOf('if ((path === "/api/image/cloudflare"')), api.indexOf("      if (isHorde) {", api.indexOf('if ((path === "/api/image/cloudflare"')));
  assert.match(block, /sdCppStatus/);
  assert.match(block, /sdCppGenerate/);
  assert.match(block, /sdCppPoll/);
  assert.match(block, /source_image:\s*sourceImage/);
  assert.match(block, /strength:\s*sourceImage\s*\?\s*0\.62/);
  assert.match(block, /negative:/);
  assert.doesNotMatch(block, /mnnGenerate|composeFaceOnto/);
});

test("profile reference is required when a saved reference exists", () => {
  const block = api.slice(api.indexOf('if (isMnn) {', api.indexOf('if ((path === "/api/image/cloudflare"')), api.indexOf("      if (isHorde) {", api.indexOf('if ((path === "/api/image/cloudflare"')));
  assert.match(block, /profileLayoutReferenceB64/);
  assert.match(block, /reference visage\/silhouette n’a pas pu être préparée/);
});

test("portrait regeneration preserves an existing local reference", () => {
  const start = app.indexOf("async function generatePortraitChoices");
  const end = app.indexOf("function openPortraitPicker", start);
  const block = app.slice(start, end);
  assert.match(block, /provider === "mnn" \? Object\.assign\(\{\}, c\)/);
  assert.match(block, /faceFix: provider === "mnn"/);
});

test("Android bridge accepts img2img source image and negative prompt", () => {
  const start = bridge.indexOf("public String sdCppGenerate");
  const end = bridge.indexOf("private boolean makeExecutable", start);
  const block = bridge.slice(start, end);
  assert.match(block, /source_image/);
  assert.match(block, /--negative-prompt/);
  assert.match(block, /--init-img/);
  assert.match(block, /--strength/);
});
