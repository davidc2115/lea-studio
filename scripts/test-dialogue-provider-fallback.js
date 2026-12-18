import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");

function extractFunction(name) {
  const start = source.indexOf("function " + name + "(");
  assert.ok(start >= 0, name + " exists");
  const open = source.indexOf("{", start);
  let depth = 0, quote = "", escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") { quote = ch; continue; }
    if (ch === "{") depth++;
    if (ch === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error("Unclosed function " + name);
}

test("only provider-style refusal is classified as a model refusal", () => {
  const fn = vm.runInNewContext("(" + extractFunction("isRefusalReply") + ")");
  assert.equal(fn("Désolée, mais je ne peux pas écrire une scène sexuelle explicite."), true);
  assert.equal(fn("I’m sorry, but I can’t help with that request."), true);
  assert.equal(fn("Je ne suis pas prête à aller plus loin. Je recule légèrement."), false);
  assert.equal(fn("Je préfère ralentir, je ne me sens pas prête maintenant."), false);
});

test("Gemini and Groq continue to the next model after a provider refusal", () => {
  const gemini = extractFunction("callGemini");
  const groq = extractFunction("callGroq");
  assert.ok(gemini.includes('if (isRefusalReply(clean))'));
  assert.ok(gemini.includes('lastErr = model + ": refus NSFW"'));
  assert.ok(groq.includes('if (isRefusalReply(clean))'));
  assert.ok(groq.includes('tries.push(model.split("/").pop() + " refus")'));
  assert.ok(groq.includes("for (const model of groqModels)"));
});

test("GPT-OSS is a last-resort Groq model, after llama 3.1 8B", () => {
  const a = source.indexOf('if (ids.indexOf("llama-3.1-8b-instant")');
  const b = source.indexOf('["openai/gpt-oss-120b", "openai/gpt-oss-20b"]');
  assert.ok(a >= 0 && b > a, "llama 3.1 fallback must precede GPT-OSS");
});

test("chat route tries configured alternative engines when selected model refuses", () => {
  assert.ok(source.includes('const order = [engine].concat('));
  assert.ok(source.includes('const retry = await callOne(eng, nsfwForceSys)'));
  assert.ok(source.includes('errors.push(eng + ": refus NSFW")'));
  assert.ok(source.includes('continue; // essayer le moteur suivant'));
});
