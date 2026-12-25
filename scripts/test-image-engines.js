// Moteurs d'images : NVIDIA (serveur simulé), scène en tête pour Cloudflare, marqueurs et censure AI Horde.
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const R = fileURLToPath(new URL("../android/app/src/main/", import.meta.url)), W = R + "assets/www/";
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.__leaImg = {", "window.__b = buildPhysicalImagePrompt; window.__m = rewardMorphologyProfile; window.__leaImg = {");
const java = fs.readFileSync(R + "java/com/leastudio/app/LeaBridge.java", "utf8");
const store = {}, el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout: (f) => setTimeout(f, 0), clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const calls = [];
let server = () => ({});
ctx.LeaAndroid = {
  httpPostJsonStart(url, body) { calls.push({ url, body: JSON.parse(body) }); this.r = server(url, JSON.parse(body)); return "j1"; },
  httpPostJsonPoll() { return this.r; }, saveGalleryImage: () => "gallery:x/1.jpg",
};
const err = (code, detail, cut) => "error:" + JSON.stringify({ error: "http " + code, body: (typeof detail === "string" ? detail : JSON.stringify({ detail })).slice(0, cut || 12000) });
const ok = (fr) => "done:" + JSON.stringify({ artifacts: [{ base64: "A".repeat(400), finishReason: fr || "SUCCESS", seed: 1 }] });
const reset = () => { calls.length = 0; for (const k of Object.keys(store)) delete store[k]; };
const run = (keys) => ctx.leaNvidiaImage("PRIORITY POSE: sitting on a sofa. A woman of 33.", { nvidiaKeys: keys || "nvapi-aaa" }, { id: "x" });

test("NVIDIA : premier appel conforme à la documentation FLUX.2 klein", async () => {
  reset(); server = () => ok();
  assert.equal((await run()).image, "gallery:x/1.jpg");
  const { prompt, seed, ...b } = calls[0].body;
  assert.ok(Number.isInteger(seed) && seed > 0);
  assert.deepEqual(b, { mode: "Image Generation", width: 1024, height: 1024, steps: 4 });
  assert.match(calls[0].url, /flux\.2-klein-4b$/); assert.match(prompt, /^WIDE FULL-LENGTH PHOTO, [^.]+\. SCENE\. Pose: sitting on a sofa/);
});
for (const cut of [12000, 800]) test("NVIDIA : champs refusés puis manquants réparés, réponse limitée à " + cut, async () => {
  reset();
  server = (u, b) => ("mode" in b ? err(422, [{ type: "extra_forbidden", loc: ["body", "mode"], msg: "Extra inputs are not permitted", input: "Image Generation" }], cut)
    : b.steps !== 3 ? err(422, [{ type: "less_than_equal", loc: ["body", "steps"], msg: "Input should be less than or equal to 3", input: "x".repeat(3000) }], cut)
      : !("samples" in b) ? err(422, [{ type: "missing", loc: ["body", "samples"], msg: "Field required", input: { prompt: "y".repeat(3000) } }], cut) : ok());
  await run(); assert.equal(calls.length, 4); assert.equal(new Set(calls.map((c) => c.body.prompt)).size, 1);
});
test("NVIDIA : modèle fermé → modèle suivant ; filtre → prompt jamais réécrit ; tout fermé → pause", async () => {
  reset(); server = (u) => (/flux\.2/.test(u) ? err(404, "404 page not found") : ok());
  assert.match((await run("nvapi-a,nvapi-b")).model, /flux\.3/); assert.equal(calls.length, 2);
  reset(); server = () => ok("CONTENT_FILTERED"); await assert.rejects(run(), /filtre/); assert.ok(!store["lea.nvImgOff2"]);
  reset(); server = () => err(410, "Gone"); await assert.rejects(run(), /410/); assert.ok(store["lea.nvImgOff2"]);
});
test("NVIDIA : valeur à dépasser, prompt trop long raccourci, trace complète des refus", async () => {
  reset(); server = (u, b) => (b.prompt.length > 60 ? err(422, [{ type: "string_too_long", loc: ["body", "prompt"], msg: "String should have at most 60 characters" }])
    : b.steps < 6 ? err(422, [{ type: "greater_than", loc: ["body", "steps"], msg: "Input should be greater than 5" }]) : ok());
  await run(); assert.equal(calls.length, 3); assert.equal(calls[2].body.steps, 6); assert.ok(calls[0].body.prompt.startsWith(calls[2].body.prompt));
  reset(); server = () => err(422, [{ type: "value_error", loc: ["body", "prompt"], msg: "Value error, motif précis" }]);
  await assert.rejects(run(), /détail .*prompt : Value error, motif précis/);
});
test("NVIDIA : une clé refusée (401) laisse essayer la suivante", async () => {
  reset(); let n = 0; server = () => (n++ ? ok() : err(401, "Unauthorized")); await run("nvapi-a,nvapi-b"); assert.equal(calls.length, 2); assert.equal(calls[0].url, calls[1].url);
});
const all = [];
for (const f of fs.readdirSync(W).filter((x) => /^characters.*\.js$/.test(x))) {
  const m = fs.readFileSync(W + f, "utf8").match(/^window\.\w+\s*=\s*([\s\S]*?);?\s*$/);
  if (m) { try { all.push(...JSON.parse(m[1])); } catch (_) { /* autre format */ } }
}
test("Cloudflare : pose, lieu, tenue et habillage dans les 1 600 caractères envoyés, pour toutes les fiches", () => {
  let n = 0;
  for (const c of all) {
    if (ctx.leaIsDuo(c)) continue; n++;
    const m = ctx.__m(c), lock = "Her body: " + [m.label, m.bustWords, m.skin, m.hair].filter(Boolean).join(", ") + ". ";
    const raw = String(ctx.__b(c, "natural smile", "cloudflare", { outfit: "robe", place: "salon", pose: "mur" })).replace(/^((?:\s*\[\[[^\]]*\]\]\s*)*)/, (k) => k + lock);
    const p = ctx.__leaImg.leaSceneFirst(ctx.__leaImg.leaNoImageRef(raw)).replace(/\[\[[^\]]*\]\]\s*/g, "").slice(0, 1600);
    assert.match(p, /^WIDE FULL-LENGTH PHOTO, [^.]+\. SCENE\. Pose: .+ Place: .+ Outfit: .+she stays dressed \(no nudity\)\. /, c.name); assert.ok(p.includes(m.label), c.name);
    assert.ok(!/input_image|cf_strength/.test(p), c.name);
  }
  assert.ok(n > 1900);
});
test("Android : retouche jamais envoyée sans image, marqueurs lus avant le prompt, aucune relance après censure", () => {
  assert.match(java, /if \(!isFlux2 && promptSafe\.contains\("\[\[edit\]\]"\)\) continue;/);
  assert.ok(java.indexOf('contains("[[nowai]]")') < java.indexOf("String positivePart = promptWork;"));
  assert.ok(!java.includes("retryPayload"));
  assert.equal((java.match(/if \(hordeStop\(\w+\)\) throw/g) || []).length, 3);
});
