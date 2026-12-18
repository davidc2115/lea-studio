import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync("public/native-api.js", "utf8");
const androidAsset = readFileSync("android/app/src/main/assets/www/native-api.js", "utf8");

test("MNN uses a dedicated fully-clothed prompt path", () => {
  assert.match(source, /const promptEngine = isMnn \? "mnn"/);
  assert.match(source, /const forMnn = String\(engine \|\| ""\)\.toLowerCase\(\) === "mnn"/);
  assert.match(source, /const outfits = forMnn \? \[/);
  assert.match(source, /opaque burgundy short-sleeve midi dress/);
  assert.match(source, /const mnnPrompt = .*full-body vertical realistic photograph/s);
  assert.match(source, /opaque fully covering clothing, no nudity/);
  assert.match(source, /prompt: mnnPrompt/);
});

test("MNN does not inherit automatic lingerie or provocative defaults", () => {
  const start = source.indexOf("if (isMnn) {", source.indexOf("const promptEngine"));
  const end = source.indexOf("\n        } else {", start);
  assert.ok(start >= 0 && end > start, "MNN-specific branch exists");
  const branch = source.slice(start, end);
  assert.doesNotMatch(branch, /body\.outfit = .*lingerie|provocative sexy pose|seductive confident expression/);
});

test("Android packaged native-api.js stays byte-identical to public source", () => {
  assert.equal(androidAsset, source);
});
