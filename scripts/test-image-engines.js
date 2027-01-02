// Moteurs d'images : NVIDIA (serveur simulé), scène en tête pour Cloudflare, marqueurs et censure AI Horde.
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const R = fileURLToPath(new URL("../android/app/src/main/", import.meta.url)), W = R + "assets/www/";
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.__leaImg = {", "window.__b = buildPhysicalImagePrompt; window.__m = rewardMorphologyProfile; window.__l = { animeTraitTags, buildAnimeScenePrompt, buildAnimePrompt, buildDuoImagePrompt, duoFocusPrompt, sceneActTags, sceneRestTags, duoFamily, charOneHair, lookNeg, adultSkirt, buildHordePromptFromPhysique }; window.__leaImg = {");
const java = fs.readFileSync(R + "java/com/leastudio/app/LeaBridge.java", "utf8");
const store = {}, el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout: (f) => setTimeout(f, 0), clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(fs.readFileSync(W + "decor.js", "utf8"), ctx);
vm.runInContext(src, ctx);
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
all.push(...loadCatalogue(W));
const solo = all.filter((c) => !ctx.leaIsDuo(c));
const cf = (c, o, extra) => ctx.__leaImg.leaSceneFirst(ctx.__leaImg.leaNoImageRef(ctx.__b(c, extra || "natural smile", "cloudflare", o || {})));
test("Cloudflare : le corps et la poitrine de la fiche d'abord, une seule fois, puis tenue, pose et lieu — toutes les fiches", () => {
  assert.ok(solo.length > 2300);
  for (const c of solo) {
    const p = cf(c, { outfitEn: "red wool dress", poseEn: "sitting on the sofa, legs crossed", placeEn: "quiet library" }), who = ctx.leaCfPerson(c), ph = c.physique, id = c.name + " : " + p;
    assert.ok(p.startsWith("Full-length photograph, head to shoes, of a" + (/^(?:8|18)/.test(ctx.leaPhotoAge(who)) ? "n" : "") + " " + ctx.leaPhotoAge(who) + "-year-old "), id); assert.match(p, /^[^.]+adult woman(?: with [^.]+)?\. /, id); assert.ok(who.age >= 18, id);
    assert.equal(who.morph, ph.morph, id); assert.equal(who.cup, ph.bonnet, id);
    assert.ok(p.indexOf(who.body) > 0 && p.indexOf(who.body) < 260, id); assert.equal(p.indexOf(who.bust), p.indexOf(who.body) + who.body.length + 2, id); assert.ok(p.indexOf(who.bust) + who.bust.length < 740, id);
    assert.equal((p.match(/(?:breasts are|chest is|bust is (?:full|very|huge|enormous|gigantic))\b/g) || []).length, 1, id);
    for (const x of ["red wool dress", ", opaque", "itting on the sofa", "quiet library"]) assert.ok(p.includes(x), id);
    assert.ok(p.length < 1450, p.length + " " + id); assert.ok(!/undefined|null|NaN|input_image|cf_strength|PRIORITY|\bNOT\b|\bnever\b|:\d\.\d|[()[\]]/.test(p), id);
    assert.ok(!/\b(?:young|youthful|teen|girl|baby|doll|child)\b/i.test(p.replace("babydoll", "")), id);
    // Rien ne contredit le bonnet
    if (/[A-C]/.test(ph.bonnet)) assert.ok(!/large|huge|enormous|gigantic|full bust|heavy, an?/.test(who.bust), id); else assert.ok(!/\bsmall\b|flat|medium/.test(who.bust) && who.bust.includes(ph.bonnet + "-cup"), id);
    // Cheveux, teint et yeux de la fiche
    for (const w of [/([a-z]+)(?:[^,()]*) hair\b/i, /([a-z]+) eyes\b/i, /([a-z]+) skin\b/i]) { const m = String(ph.prompt_en).match(w); if (m) assert.ok((who.who + who.looks).toLowerCase().includes(m[1].toLowerCase()), m[0] + " " + id); }
    if (/\bhair\b/.test(ph.prompt_en)) assert.ok(p.split(". ")[0].includes(" hair"), id);
  }
});
test("Cloudflare : une silhouette = une description, chaque bonnet = un volume, du plus petit au plus grand", () => {
  const base = solo.find((c) => c.physique.morph === "mince" && !c.style), mk = (morph, bonnet) => ctx.leaCfPerson(Object.assign({}, base, { physique: Object.assign({}, base.physique, { morph, bonnet }) }));
  const morphs = [...new Set(solo.map((c) => c.physique.morph))]; assert.equal(new Set(morphs.map((m) => mk(m, "C").body)).size, morphs.length);
  assert.equal(new Set([..."ABCDEFGH"].map((b) => mk("mince", b).bust)).size, 8); assert.match(mk("ronde", "F").bust, /tummy stays clearly smaller/); assert.match(mk("sablier", "B").bust, /small and light/);
});
test("Cloudflare : fiche sans physique (importée) — silhouette et poitrine lues dans ses textes ; gros plan demandé respecté", () => {
  const p = cf({ id: "imp", name: "Mia", age: 34, appearance: "Femme très ronde, cheveux roux, 110F", looks_en: "red hair, green eyes, fair skin" }, { pose: "mur" });
  assert.match(p, /34-year-old adult woman with red hair\. She is very plus-size/); assert.match(p, /F-cup breasts/); assert.match(p, /red hair/);
  assert.match(cf(solo[0], { pose: "selfie" }), /^Photograph of a/); assert.ok(!/head to shoes|room visible/.test(cf(solo[0], { pose: "decollete" })));
});
test("Cloudflare : la 2e étape garde les cheveux, le teint et le corps de la fiche ; modèle de secours signalé", () => {
  const c = solo.find((x) => x.name === "Noélie Rocher"); assert.match(cf(c, {}).split(". ")[0], /strawberry blonde.*chin-length bob hair/);
  assert.ok(!/hair colou?r and skin tone\)/.test(src + java)); assert.match(java, /cf\.optString\("keep"\)/); assert.match(java, /"fluxError/); assert.match(src, /keep: duo \? "" : cfKeepText\(char\)/);
});
test("Silhouette : aucune étiquette « gros buste » pour un bonnet A à C, aucun « small bust » pour un gros bonnet (Horde compris)", () => {
  for (const c of solo) {
    const m = ctx.__m(c), h = ctx.__b(c, "", "horde", { outfit: "robe", place: "salon", pose: "mur" }).split(" ### ")[0];
    if (/[A-C]/.test(c.physique.bonnet)) assert.ok(!/(?:full|heavy) bust|bust and hips/.test(m.label + m.prompt.split("Preserve")[0] + h), c.name + m.label); else assert.ok(!/small bust/.test(m.prompt + h), c.name);
  }
});
test("File Android : toute photo Cloudflare passe en 2 étapes, visage seul en référence (rondes comprises)", () => {
  const q = src.slice(src.indexOf("async function startHordePipeline"), src.indexOf("async function waitHordeJob"));
  assert.match(q, /twoStep: faceOnlyB64\.length > 500/); assert.ok(!/Preserve|CANONICAL|gray silhouette/.test(q)); assert.ok(!/plusSizeChar/.test(src.slice(src.indexOf("async function cloudflarePromptAndRef"), src.indexOf("CF_EDIT_ONE"))));
});
test("Android : retouche jamais envoyée sans image, marqueurs lus avant le prompt, aucune relance après censure", () => {
  assert.match(java, /if \(!isFlux2 && promptSafe\.contains\("\[\[edit\]\]"\)\) continue;/);
  assert.ok(java.indexOf('contains("[[nowai]]")') < java.indexOf("String positivePart = promptWork;"));
  assert.ok(!java.includes("retryPayload"));
  assert.equal((java.match(/if \(hordeStop\(\w+\)\) throw/g) || []).length, 3);
});

test("pont Android : toute fonction appelée par l'app est déclarée @JavascriptInterface", () => {
  const ann = new Set([...java.matchAll(/@JavascriptInterface\s+(?:@\w+(?:\([^)]*\))?\s+)*public\s+(?:final\s+|synchronized\s+)*[\w<>[\].]+\s+(\w+)\s*\(/g)].map((m) => m[1]));
  const pub = new Set([...java.matchAll(/public\s+(?:static\s+|final\s+|synchronized\s+)*[\w<>[\].]+\s+(\w+)\s*\(/g)].map((m) => m[1]));
  const bad = new Set();
  for (const f of fs.readdirSync(W).filter((x) => /\.(js|html)$/.test(x) && !/^characters/.test(x)))
    for (const m of fs.readFileSync(W + f, "utf8").matchAll(/(?:LeaAndroid|(?<![\w.])(?:A|B|br|bridge))\.([a-z]\w+)/g)) if (pub.has(m[1]) && !ann.has(m[1])) bad.add(m[1]);
  assert.deepEqual([...bad], []);
});
test("Cloudflare : scène sans référence, puis retouche ; cadrage perdu ou retouche en échec → la scène est gardée", async () => {
  const c = Object.assign({}, all.find((x) => x.id === "au_af_04"), { cover: "data:image/jpeg;base64," + "Q".repeat(4000), gallery: [] });
  const go = async (same, editOk) => {
    reset(); const log = [], del = []; let last = "";
    const st = (prompt, ref, face) => { log.push({ prompt, ref, face }); last = log.length === 1 ? "done:" + JSON.stringify({ galleryKey: "gallery:x/scene.jpg" }) : editOk ? "done:" + JSON.stringify({ galleryKey: "gallery:x/edit.jpg" }) : "error:{}"; return "j"; };
    ctx.LeaAndroid = { cloudflareImageStart: (a, t, m, p, i, r) => st(p, r, ""), cloudflareImageStartX: (a, t, m, p, i, r, f) => st(p, r, f), httpPostJsonPoll: () => last,
      loadGalleryImage: () => "data:image/jpeg;base64," + "S".repeat(4000), cfFaceCompose: () => "C".repeat(4000), sameComposition: () => same, deleteGalleryImage: (k) => { del.push(k); return true; } };
    ctx.Image = class { set src(_) { setTimeout(() => this.onload && this.onload(), 0); } get width() { return 768; } get height() { return 1152; } get naturalWidth() { return 768; } get naturalHeight() { return 1152; } };
    ctx.document.createElement = () => ({ style: {}, width: 0, height: 0, setAttribute() {}, appendChild() {}, getContext: () => new Proxy({}, { get: () => () => ({ data: new Uint8ClampedArray(4) }), set: () => true }), toDataURL: () => "data:image/jpeg;base64," + "R".repeat(4000) });
    const img = await ctx.__leaImg.generateCloudflareImage(ctx.__b(c, "natural smile", "cloudflare", { outfit: "robe", place: "salon", pose: "mur" }), { cfAccount: "a".repeat(32), cfToken: "t".repeat(40), cfTokens: "" }, c, { faceOnlyRef: true });
    return { img, log, del };
  };
  const a = await go(true, true);
  assert.equal(a.log.length, 2); assert.equal(a.log[0].ref, ""); assert.ok(!/input_image/.test(a.log[0].prompt)); assert.match(a.log[1].prompt, /^\[\[edit\]\]/); assert.match(a.log[1].ref, /^C+$/); assert.equal(a.log[1].face, ""); assert.match(a.log[1].prompt, /Her hair stays [^.]+\. Her skin stays [^.]+\. Her bust and body shape stay/);
  assert.equal(a.img, "gallery:x/edit.jpg"); assert.deepEqual(a.del, ["gallery:x/scene.jpg"]);
  const b = await go(false, true); assert.equal(b.img, "gallery:x/scene.jpg"); assert.deepEqual(b.del, ["gallery:x/edit.jpg"]);
  assert.equal((await go(true, false)).img, "gallery:x/scene.jpg");
});
test("NVIDIA : demande ordinaire pour toutes les fiches (adulte, habillée, sans mise en valeur du corps)", () => {
  for (const c of all) {
    if (ctx.leaIsDuo(c)) continue;
    const p = ctx.__leaImg.nvidiaPlainPrompt(c, "PRIORITY LOCATION: modern living room sofa.", { outfit: "decontracte" });
    assert.match(p, /adult woman, (?:1[89]|[2-9]\d) years old/, c.name);
    assert.ok(!/breast|bust|cleavage|sexy|nud|lingerie|micro|sultry|sensual|undefined/i.test(p), c.name + " " + p); assert.ok(p.length < 900, c.name);
  }
});

test("Scène : « appuyée contre le coussin du canapé » = assise, robe tombée absente de la tenue, sous-vêtements", () => {
  const msgs = [{ role: "assistant", content: "*Je soulève mes bras et la robe tombe autour de mes chevilles. Je reste en sous-vêtements.*" }, { role: "user", content: "Attends la suite *je glisse à côté sur le canapé*" }, { role: "assistant", content: "*Je me laisse glisser en arrière contre le dossier.*" }];
  const d = ctx.__leaImg.fixSceneDesc({ outfitEn: "Black silk nightwear set, robe discarded on floor around ankles.", placeEn: "Living room, seated on sofa edge with man beside her.", poseEn: "Leaning back against sofa cushion, grasping his wrist." }, msgs, "zz");
  assert.equal(d.outfitEn, "black lace bra and matching panties"); assert.equal(d.placeEn, "Living room, sofa"); assert.match(d.poseEn, /^sitting on the sofa, leaning back/);
  assert.equal(ctx.__leaImg.layoutFromSceneText(d.placeEn, d.poseEn, "").pose, "assise"); assert.equal(ctx.__leaImg.layoutFromSceneText("", "Leaning back against sofa cushion", "").pose, "assise");
  const c = all.find((x) => x.id === "au_af_04"), p = ctx.__b(c, "", "horde", { poseEn: d.poseEn, outfitEn: d.outfitEn, placeEn: d.placeEn });
  assert.ok(p.indexOf("sitting on the sofa") < p.indexOf("wearing black lace")); assert.match(p, /### .*standing pose/);
  // Scènes déjà justes : inchangées
  const s2 = ctx.__leaImg.fixSceneDesc({ outfitEn: "red summer dress, white sandals", placeEn: "kitchen", poseEn: "standing by the counter, holding a cup" }, [{ role: "user", content: "tu veux un café ?" }], "zz");
  assert.equal(s2.outfitEn, "red summer dress, white sandals"); assert.equal(s2.placeEn, "kitchen"); assert.equal(s2.poseEn, "standing by the counter, holding a cup");
  const s3 = ctx.__leaImg.fixSceneDesc({ outfitEn: "blue dress", placeEn: "terrace", poseEn: "leaning against the railing" }, [{ role: "assistant", content: "*Je m'appuie à la rambarde.*" }], "zz");
  assert.equal(s3.poseEn, "leaning against the railing"); assert.equal(s3.outfitEn, "blue dress");
});
test("Selfie de récompense : tête entière demandée, plus de « plein pied » contradictoire, visage vérifié côté Android", () => {
  for (const c of solo) {
    const r = ctx.leaLevelReward(10, c); assert.ok(!/[éèêàùç]|\b(?:son|sa|ton|le|la|les|du|des|une|dans|chez)\b/i.test(r.placeEn.replace(/café/gi, "")), c.name + " : " + r.placeEn);
    if (r.pose !== "selfie") continue;
    const [pos, neg] = ctx.__b(c, r.moodEn, "horde", { pose: r.pose, outfitEn: r.outfitEn, placeEn: r.placeEn }).split(" ### ");
    assert.match(pos, /^\[\[frame:selfie\]\] \([^)]*whole head, hair and face/); assert.ok(!/full body shot|head to feet|wide angle/.test(pos), c.name); assert.match(neg, /headless, head cut off/); assert.ok(!/close-up, portrait crop, headshot/.test(neg));
    assert.ok(pos.includes("eyes visible") && !/undefined/.test(pos), c.name); assert.equal(pos.split("(").length, pos.split(")").length, c.name);
  }
  assert.match(java, /selfieFrame \? "waist-up selfie, whole head in frame, "/); assert.match(java, /Visage hors du cadre, je refais la photo/); assert.match(java, /mo\.put\("face", faceSeen\)/);
  assert.ok(java.indexOf('contains("[[frame:selfie]]")') < java.indexOf("String positivePart = promptWork;")); assert.match(src, /wantFace: !o\.baseKey && !duo/);
});
test("Photo sans choix du joueur : habillée d'emblée ; choix explicite envoyé tel quel ; lieu français traduit", async () => {
  const c = solo.find((x) => x.name === "Yolande Bureau"), RISK = /lingerie|nightie|babydoll|\bbra\b|panties|strap off|biting|provocative|sexy/i;
  for (let i = 0; i < 40; i++) for (const x of solo.slice(i * 7, i * 7 + 2)) if (!x.style) assert.ok(!RISK.test(ctx.__b(x, "confident playful expression", "cloudflare", { poseEn: "standing with one hand on her hip" })), x.name);
  assert.match(cf(c, { outfit: "lingerie", pose: "mur" }), /lingerie|bra/); // ce que le joueur choisit n'est pas changé en douce
  assert.match(ctx.__b(c, "", "horde", { pose: "mur", placeEn: "son grand salon éclairé par une lampe basse" }), /living room/); assert.ok(!/grand salon|lampe basse/.test(ctx.__b(c, "", "cloudflare", { pose: "mur", placeEn: "son grand salon éclairé par une lampe basse" })));
  assert.ok(!/Math\.random\(\) < 0\.6 \? "lingerie"/.test(src));
});
test("Refus : la même demande n'est pas renvoyée à Cloudflare, chaque moteur dit pourquoi, une photo sans visage n'est pas mise en profil", () => {
  assert.match(java, /if \(!cfFirstWhy\.isEmpty\(\) && !cfFirstWhy\.contains\("délai"\)/);
  const x = fs.readFileSync(W + "app-extras.js", "utf8"), app = fs.readFileSync(W + "app.js", "utf8"), a = x.indexOf("function imageErrorText("), f = vm.runInNewContext("(" + x.slice(a, x.indexOf("\n}", a) + 2) + ")");
  const m = f("AI Horde a refusé cette image (filtre de sécurité). Aucune image n'a été affichée. Motif AI Horde : « censorship : nsfw » | Cloudflare : clé 1 : clé refusée · clé 2 : image refusée par le filtre", 300);
  assert.match(m, /^AI Horde a censuré l'image/); assert.match(m, /Cloudflare : clé 1 : clé refusée · clé 2 : image refusée par le filtre/); assert.match(f("AI Horde a refusé. Motif AI Horde : « censorship : csam »"), /censorship : csam/); assert.equal(f("quota épuisé", 5), "quota");
  assert.ok(!/lastError\.slice\(0, 140\)/.test(app)); assert.match(app, /\.face === false/); assert.ok(app.indexOf('faceFixed: !!r.faceFixed') < app.indexOf('noAutoCover: r.kind === "portrait" || r.kind === "reward"'));
});
test("Cloudflare : chaque jeton retrouve son compte, une raison par clé, jeton refusé mis de côté, aucun jeton dans le message", async () => {
  const A1 = "a".repeat(32), A2 = "b".repeat(32), T1 = "jeton-un-0123456789", T2 = "jeton-deux-0123456789", T3 = "jeton-trois-0123456789", own = { [T1]: A1, [T2]: A2 };
  reset(); const save = Object.assign({}, ctx.LeaAndroid), gets = []; let quota = {}; ctx.LeaAndroid.httpPostJsonPoll = () => ctx.LeaAndroid.r;
  ctx.LeaAndroid.httpGetStart = (url, h) => { const tok = h.match(/Bearer (\S+)/)[1], acc = (url.match(/accounts\/([^/?]+)\/ai/) || [])[1]; gets.push(acc || "liste"); ctx.LeaAndroid.r = acc ? (own[tok] === acc ? 'done:{"success":true,"result":[]}' : 'error:{"error":"http 401","body":"{\\"errors\\":[{\\"code\\":10000}]}"}') : 'done:{"success":true,"result":[]}'; return "g"; };
  ctx.LeaAndroid.cloudflareImageStart = (acc, tok) => { ctx.LeaAndroid.r = own[tok] !== acc ? "error:" + JSON.stringify({ error: "flux-2-klein-9b HTTP 401: 10000 Authentication error" }) : quota[tok] ? "error:" + JSON.stringify({ error: "HTTP 429: 4006 daily free allocation" }) : "done:" + JSON.stringify({ galleryKey: "gallery:x/ok.jpg" }); return "c"; };
  const run1 = async (st) => { const r = await ctx.leaNativeApi("/api/image/cloudflare", { method: "POST", body: JSON.stringify({ character: { id: "x", name: "Mia", age: 34, looks_en: "red hair" }, settings: st, kind: "profile", outfit: "bureau", pose: "mur", faceFix: false }) }); return r; };
  // Le 2e jeton, collé seul, partait avec le compte du 1er (401) : son compte est retrouvé parmi les comptes connus
  const st = { cfAccount: A1, cfKeys: T1 + "\n" + A2 + "|" + T3 + "\n" + T2 };
  const res = await ctx.leaResolveCfAccounts(st); assert.equal(res.find((x) => x.token === T2).account, A2); assert.equal(res.find((x) => x.token === T1).account, A1);
  assert.equal(ctx.leaCfCreds(st).find((x) => x.token === T2).account, A2); const n0 = gets.length; await ctx.leaResolveCfAccounts(st); assert.equal(gets.length, n0); // gardé en mémoire
  // Quota sur les deux bonnes clés, 3e jeton refusé : trois raisons, une par clé
  quota = { [T1]: 1, [T2]: 1 }; await assert.rejects(run1(st), (e) => /clé 1 : quota gratuit du jour épuisé/.test(e.message) && /clé 2 : jeton refusé \(401\)/.test(e.message) && /clé 3 : quota/.test(e.message) && !/jeton-(?:un|deux|trois)/.test(e.message));
  assert.deepEqual(Array.from(ctx.leaCfCreds(st), (c) => c.n), [1, 3]); // refusé il y a moins de 6 h : plus essayé
  quota = {}; assert.equal((await run1(st)).image, "gallery:x/ok.jpg");
  // Tout refusé : la marche à suivre
  Object.keys(own).forEach((k) => delete own[k]); reset(); await assert.rejects(run1(st), /Aucun jeton n'est accepté : crée-les avec le modèle « Workers AI »/);
  for (const k of ["httpGetStart", "cloudflareImageStart"]) delete ctx.LeaAndroid[k]; Object.assign(ctx.LeaAndroid, save); reset();
  const app = fs.readFileSync(W + "app.js", "utf8"); assert.match(app, /provider !== "cloudflare" \|\| \/filtre\|3030\|flagged\//); assert.match(app, /noCf: true/); assert.match(src, /cfPrompt: nudeScene \|\| body\.noCf \? ""/);
});

test("AI Horde : une seule horloge par image, une demande jamais renvoyée en bout de file, tous les modèles HD, pas de CodeFormers en HD", () => {
  const gen = java.slice(java.indexOf("private String hordeGenerateBlocking("), java.indexOf("private String extractImageB64("));
  // Priorité AI Horde = +50 toutes les 10 s d'attente : la demande n'est annulée que morte (panne, impossible) ou hors délai
  assert.equal((gen.match(/hordeRequest\("DELETE"/g) || []).length, 3); assert.equal((gen.match(/resend = true/g) || []).length, 2);
  assert.match(gen, /if \(!resend\) break;/); assert.match(gen, /if \(impossible >= 5\)/); assert.match(gen, /statusCode == 404\) \{ requestId = null; break; \}/);
  assert.match(gen, /Math\.min\(hordeLeft\(\), \(controlMode \? 8 : 21\) \* 60 \* 1000L\)/);
  // Modèles : plus de tri ni de filtre par attente annoncée (liste HD vidée aux heures chargées)
  assert.ok(!/eta <= 150|hordeXlModels|hordeAnimeModels/.test(java)); assert.match(gen, /hordeKnownModels\(HORDE_XL/);
  const list = (n) => [...java.slice(java.indexOf("String[] " + n + " ="), java.indexOf("};", java.indexOf("String[] " + n + " ="))).matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.ok(list("HORDE_XL").length >= 8); assert.ok(list("HORDE_ANIME").length >= 9);
  for (const m of [...list("HORDE_XL"), ...list("HORDE_ANIME")]) assert.ok(!/animagine|pony|turbo|bigasp|furry/i.test(m), m);
  // La retouche CodeFormers écarte la machine la plus rapide : jamais avec un modèle HD
  const xl = gen.slice(gen.indexOf("if (xlMode) {\n                // Format portrait"), gen.indexOf('payload.put("models", photoModels)'));
  assert.match(xl, /\n                params\.remove\("post_processing"\)/); assert.match(xl, /if \(faceMode\) \{ params\.put\("width", 832\)/);
  // Pipeline : limite commune, héritée par les fils, effacée à la fin ; pas de 2e attente après une file saturée
  assert.match(java, /InheritableThreadLocal<Long> HORDE_UNTIL/); assert.match(java, /HORDE_UNTIL\.remove\(\);/);
  assert.match(java, /contains\("saturé"\) \|\| hordeLeft\(\) < 6 \* 60 \* 1000L\) throw xlErr;/); assert.match(java, /boolean later = faceFix && faceDetail && !upscale && "AI Horde"\.equals\(provider\) && !baseKey/);
  // Visage affiné après livraison, dans le même fichier ; image supprimée entre-temps : rien n'est recréé
  assert.ok(java.indexOf('HTTP_JOBS.put(id, "done:" + res.toString());') < java.indexOf("if (later) faceLater(")); assert.match(java, /dst != null && dst\.isFile\(\) && src\.renameTo\(dst\)/);
  assert.match(src, /facePending: !!data\.facePending/); assert.match(java, /xlRef \? Math\.max\(0\.88, Math\.min\(0\.92/); assert.match(java, /xl \? Math\.min\(strength, 0\.38\)/);
  assert.match(gen, /AI Horde est saturé en ce moment\./);
  // Cloudflare après 12 min, sans annuler la demande ; jamais pour une scène nue ; oublié avant la retouche du visage
  assert.match(java, /if \(cfReady && !cfFirst && !\(anime && animeNsfw\)\) HORDE_PLAN_B\.set/); assert.match(gen, /started > 12 \* 60 \* 1000L/);
  assert.ok(java.indexOf("HORDE_PLAN_B.remove();\n                    boolean faceFixed") > 0); assert.match(java, /animeNsfw \|\| !cfReady \|\| planBWhy\[0\] != null \|\| hordeStop\(animeErr\)/);
  // Écran : le suivi couvre la durée maximale côté Android, sans compter l'attente derrière les autres images
  const wait = src.slice(src.indexOf("function hordeWaitText"), src.indexOf("const LONG_TERM_MEMORY_KEY"));
  assert.match(wait, /35 \* 60 \* 1000/); assert.match(wait, /"pending:queued"\) started = Date\.now\(\)/);
  const t = new Function(wait.slice(0, wait.indexOf("/** Attend la fin")) + "; return hordeWaitText;")();
  assert.equal(t("pending:queue=812,wait=540s"), "file AI Horde, encore environ 9 min"); assert.equal(t("pending:queue=0,wait=0s"), "AI Horde la dessine…"); assert.equal(t("pending"), "");
  assert.match(src, /faceXl: \(localStorage/);
});

// ——— Le physique de la fiche doit arriver jusqu'au moteur, pour tout le catalogue ———
const L = ctx.__l, sheet = (p) => String((p.physique && p.physique.prompt_en) || p.looks_en || "").toLowerCase().replace(/\(([^():]+):[0-9.]+\)/g, "$1");
const people = loadCatalogue(W).flatMap((c) => (Array.isArray(c.duo) ? c.duo : [c]));
const hairOf = (p) => (sheet(p).match(/[^,]*hair[^,]*/) || [""])[0], skinOf = (p) => (sheet(p).match(/[^,]*\bskin\b[^,]*/) || [""])[0];
const balanced = (t) => (t.match(/\(/g) || []).length === (t.match(/\)/g) || []).length;

test("manga : teint, coupe et lunettes de la fiche (« rectangular glasses » ne rend plus la peau mate)", () => {
  let bob = 0, specs = 0;
  for (const p of people) {
    const t = L.animeTraitTags(p), skin = skinOf(p), hair = hairOf(p);
    if (/\b(?:fair|pale|porcelain|ivory)\b/.test(skin)) assert.ok(!/tan skin|dark skin/.test(t), p.name + " " + skin + " → " + t);
    if (/caramel|bronzed|olive/.test(skin)) assert.ok(!/pale skin/.test(t), p.name + " " + skin + " → " + t);
    if (/\bbob\b/.test(hair)) { bob++; assert.ok(/bob cut/.test(t) && !/(?:^|, )(?:very )?long hair/.test(t), p.name + " " + hair + " → " + t); }
    if (/pixie/.test(hair)) assert.ok(/short hair/.test(t) && !/hair bun|ponytail|braid/.test(t), p.name + " → " + t);
    if (/glasses/.test(sheet(p)) && !/sunglasses/.test(sheet(p))) { specs++; assert.match(t, /glasses, (?:gold|black)-framed eyewear/, p.name); }
  }
  assert.ok(bob > 400 && specs > 400, bob + " " + specs);
});

test("manga d'une scène : l'essentiel du physique passe avant la scène, couleurs de cheveux fantaisie exclues", () => {
  const sc = { nsfw: false, withMan: false, outfit: "white blouse, navy skirt", action: "sitting on a chair", place: "kitchen", extra: "", tags: "" };
  for (const c of all) {
    const p = L.buildAnimeScenePrompt(c, sc), [pos, neg] = p.split(" ### ");
    assert.ok(p.length <= 2400 && balanced(pos), c.name + " " + p.length);
    assert.ok(neg.startsWith("child, loli, shota, teen, young girl, childlike, petite child body, school uniform, flat chest"), c.name);
    assert.match(neg, /pleated skirt/, c.name);
    if (ctx.leaIsDuo(c)) continue;
    const at = pos.indexOf("sitting on a chair"), skin = pos.search(/(?:pale|tan|light|dark|brown) skin/);
    assert.ok(at > 0 && pos.search(/ hair\b/) < at && pos.search(/ breasts/) < at && (skin < 0 || skin < at), c.name + " " + pos);
    assert.match(pos, /fitted pencil skirt/, c.name);
    if (!/pink|purple|blue|green|teal|dyed|streak|violet|ros[ée]|bleu|vert|mèche/.test(String(sheet(c).match(/[^,]*hair[^,]*/g)).replace(/blue-black/g, "") + String((c.physique || {}).cheveux || "").toLowerCase().replace(/noir bleut[ée]/g, ""))) assert.match(neg, /pink hair, purple hair/, c.name);
  }
  assert.equal(L.adultSkirt("black pencil skirt, leather skirt, skirt suit"), "black pencil skirt, leather skirt, skirt suit");
});

test("photos : les exclusions ne contredisent jamais la fiche", () => {
  for (const p of people) {
    const n = L.lookNeg([p]), hair = hairOf(p), skin = skinOf(p);
    if (/blond/.test(hair)) assert.ok(!/blonde hair/.test(n), p.name); if (/red|auburn|copper|ginger/.test(hair)) assert.ok(!/red hair/.test(n), p.name);
    if (/black|dark brown|chocolate/.test(hair)) assert.ok(!/dark brown hair|black hair/.test(n), p.name + n);
    if (/bob|pixie|short/.test(hair)) assert.ok(!/short hair/.test(n), p.name); if (/long back|very long/.test(hair)) assert.ok(!/long hair/.test(n), p.name);
    if (/fair|pale|porcelain|ivory|milky/.test(skin)) assert.ok(!/pale skin/.test(n), p.name); if (/dark|ebony|brown/.test(skin)) assert.ok(!/dark skin/.test(n), p.name);
  }
});

test("duos : les deux fiches en entier, avant la pose, avec les couleurs qu'aucune n'a en exclusion", () => {
  let n = 0;
  for (const c of all) {
    if (!ctx.leaIsDuo(c) || L.duoFamily(c)) continue;
    n++;
    const p = L.buildDuoImagePrompt(c, "horde", { poseEn: "sitting on bar stools", placeEn: "hotel bar", outfitEn: "cocktail dresses" }), [pos, neg] = p.split(" ### ");
    const at = pos.indexOf("sitting on bar stools");
    for (const w of c.duo.slice(0, 2)) { const h = hairOf(w).trim(); assert.ok(h && pos.toLowerCase().indexOf(h) > 0 && pos.toLowerCase().indexOf(h) < at, c.name + " " + h + " " + pos); if (/glasses/.test(sheet(w))) assert.match(pos, /glasses:1\.2\)/, c.name); }
    assert.ok(balanced(pos) && p.length <= 2300, c.name + p.length);
    if (c.duo.every((w) => !/blond|golden|honey|grey|silver|white|salt|dyed/.test(hairOf(w)))) assert.match(neg, /blonde hair/, c.name);
    const cf = L.buildDuoImagePrompt(c, "cloudflare", { pose: "assise" });
    assert.ok(cf.length <= 1590 && /exactly two people in the picture\.$/.test(cf), c.name + cf.length);
  }
  assert.ok(n > 250, String(n));
});

test("duo, moment intime : la femme de l'action entière, l'autre au bord de l'image, une seule consigne de cadrage", () => {
  const c = all.find((x) => x.id === "duo_jumelles_02"), msgs = [{ role: "user", content: "*je relève ta jupe doucement*" }];
  const p = L.duoFocusPrompt(c, { nsfw: true, withMan: true, outfit: "", action: "", place: "hotel room", extra: "", tags: "" }, msgs), [pos, neg] = p.split(" ### ");
  assert.match(pos, /multiple women, 2women, solo focus, \(one adult woman as the main subject, her whole head and body in the picture:1\.25\)/);
  assert.match(pos, /a second adult woman with black hair beside her at the (?:left|right) edge of the picture, seen from the side, cropped by the edge/);
  // sa coupe, ses lunettes et sa tenue passaient sur la femme principale
  assert.ok(!/bob cut|glasses/.test(pos) && !/both faces visible|smaller in the background/.test(pos), pos);
  assert.match(neg, /extra hands, extra arms/); assert.ok(!/2girls, 2women|single woman/.test(neg)); assert.ok(p.length <= 2400);
  // l'autre derrière le joueur (« une main sur son épaule ») : même cadrage, celle qui est devant lui en entier, sa tenue à elle
  const calm = { nsfw: false, withMan: true, hands: false, outfit: "LEFT woman: red dress; RIGHT woman: white blouse", action: "LEFT woman: standing behind viewer, hand on his shoulder; RIGHT woman: sitting on a bar stool", place: "bar", extra: "", tags: "" };
  const q = L.duoFocusPrompt(c, calm, [{ role: "user", content: "je vous regarde" }]);
  assert.match(q, /solo focus/); assert.match(q, /white blouse/); assert.ok(!/red dress/.test(q));
  // la dernière nommée est la femme principale ; sans le joueur dans la scène, les deux restent côte à côte
  assert.match(L.duoFocusPrompt(c, Object.assign({}, calm, { action: "LEFT woman: standing; RIGHT woman: sitting" }), [{ role: "assistant", content: "[Mathilde] : *Je ris.*\n[Audrey] : *Je me lève.*" }]), /red dress/);
  assert.equal(L.duoFocusPrompt(c, Object.assign({}, calm, { withMan: false }), [{ role: "user", content: "elles discutent" }]), "");
  // toutes les deux : chacune avec SA tenue et SON geste, écrits à la suite de ses cheveux
  const both = L.buildAnimeScenePrompt(c, Object.assign({}, calm, { action: "LEFT woman: standing by the window; RIGHT woman: sitting on a bar stool" }));
  assert.match(both, /on the left has [^#]*wearing red dress[^#]*standing by the window[^#]*on the right has [^#]*wearing white blouse[^#]*sitting on a bar stool/);
});

test("photo de scène : le dernier geste gagne, une seule personne à l'image, ses deux mains placées", () => {
  const I = ctx.__leaImg, d = { outfitEn: "grey V-neck sweater, raw denim jeans", placeEn: "room, holding hands on a bow handle", poseEn: "Close embrace, chest pressed against his back, gripping the bow tightly, looking directly into his eyes" };
  const msgs = [{ role: "user", content: "*mes mains glissent sur tes hanches*" }, { role: "assistant", content: "*Mon souffle s'arrête sous ta paume, avant que tu ne recules.* « Ça me fait quelque chose. » *Je pose mes mains sur mes hanches, et je te regarde.*" }];
  const f = I.fixSceneDesc(d, msgs, "zz");
  assert.equal(f.poseEn, "standing, both hands on her own hips, looking directly into his eyes"); assert.equal(f.placeEn, "");
  const A = ctx.leaPose;
  assert.equal(A.arms(A.alone(f.poseEn)), "standing, both hands on her own hips, looking straight into the camera");
  const k = A.arms(A.alone("standing, arms around his neck, kissing him, his hands on her waist"));
  assert.equal(k, "standing, leaning in toward the camera, lips slightly parted, her two arms relaxed at her sides");
  assert.match(A.arms("standing with one hand on her hip"), /her other arm relaxed at her side$/); assert.equal(A.arms("sitting, holding a mug"), "sitting, holding a mug");
  // sans rupture dans le texte, l'étreinte reste
  assert.match(I.fixSceneDesc({ outfitEn: "red dress", placeEn: "kitchen", poseEn: "standing, arms around his neck, kissing him" }, [{ role: "assistant", content: "*Je t'embrasse.*" }], "zz").poseEn, /kissing him/);
  assert.ok(!/pov shot:1\.25/.test(src), "plus de mains d'homme demandées dans une photo");
  assert.match(java, />= 0\.8 && changedShare\(a, b\) <= 0\.2/); assert.match(java, /return "couleurs brûlées"/);
});

test("manga de scène : cadrages du modèle de texte retirés, scène finie non redessinée, un seul acte, lieu juste", async () => {
  const c = all.find((x) => x.id === "duo_jumelles_02"), solo = all.find((x) => x.name === "Kira Marchand"); let J = null;
  const jobs = [], f0 = ctx.fetch, A0 = ctx.LeaAndroid;
  ctx.fetch = async () => { const t = JSON.stringify({ choices: [{ message: { content: JSON.stringify(J) } }] }); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t), headers: { get: () => "" } }; };
  ctx.LeaAndroid = Object.assign({}, A0, { hordePipelineStart: (s) => { jobs.push(JSON.parse(s)); return "j" + jobs.length; }, httpPostJsonPoll: () => "missing" });
  const go = async (ch, msgs, j) => { J = j; jobs.length = 0; await ctx.leaAnimeScene(ch, { wardrobe: "", scene: "" }, msgs, { groqKeys: "gsk_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }); return { p: jobs[0].prompt, m: JSON.parse(jobs[0].meta).scene }; };
  try {
    const U = (t) => ({ role: "user", content: t }), H = (t) => ({ role: "assistant", content: t });
    const a = await go(c, [U("je m'accoude au comptoir du bar"), H("[Audrey] : *Je m'assois sur le tabouret.*\n[Mathilde] : *Je ris à côté d'elle.*")], { nsfw: false, withMan: true, outfit: "LEFT woman: red dress; RIGHT woman: black blouse, skirt", action: "LEFT woman: sitting on a bar stool; RIGHT woman: standing next to her, laughing", place: "bar, soft natural light", tags: "first person POV, two women, back to back, clothing focus, hands only, no face, close up, tight space, playful smile" });
    assert.equal(a.m.extra, "playful smile"); assert.match(a.m.place, /^bar, soft indoor lamp light$/); assert.ok(!/\[\[wide\]\]/.test(a.p)); assert.match(a.p, /rows of bottles/); assert.match(a.p, /black blouse, fitted pencil skirt/); assert.ok(!/pov hands|red dress/.test(a.p));
    const b = await go(solo, [U("je te regarde cuisiner"), H("*Je m'appuie contre le plan de travail, les bras croisés.*")], { nsfw: false, withMan: true, outfit: "grey sweater, jeans", action: "leaning back against the kitchen counter, arms crossed", place: "kitchen, soft natural light", tags: "smirk, close-up" });
    assert.ok(!/pov hands? on her|pov hands/.test(b.p), "personne ne la touche : aucune main"); assert.match(b.p, /cupboards/); assert.ok(!/\bcum\b/.test(b.p));
    const e = await go(solo, [U("*mes mains sur tes hanches, je t'embrasse*"), H("*Je t'embrasse à mon tour.*")], { nsfw: false, withMan: true, outfit: "grey sweater, jeans", action: "standing, kissing him", place: "kitchen", tags: "" });
    assert.match(e.p, /pov hands?/);
    const end = [U("*je te pénètre*"), H("« Jusqu'au bout. » *Mon souffle revient, le dos encore appuyé au marbre froid.* « On a fini ici. »")];
    assert.equal(L.sceneActTags(solo, end), ""); assert.match(L.sceneRestTags(solo, end), /^leaning back against the marble counter, facing viewer, catching her breath/);
    assert.equal(L.sceneRestTags(solo, [U("je range"), H("*Je pose l'éponge.* « C'est fini. »")]), "");
  } finally { ctx.fetch = f0; ctx.LeaAndroid = A0; }
});

test("AI Horde, photo habillée : la taille de poitrine en mots que le modèle connaît, sans rien qui la contredise", () => {
  for (const [cup, morph, want, no] of [["E", "mince", /\(very busty, very large natural breasts:1\.5\)/, /-cup|\bband\b/], ["F", "sablier", /\(very busty, huge natural breasts:1\.5\)/, /-cup|\bband\b/], ["B", "equilibree", /small natural B-cup breasts/, /busty|fill out her clothes/]]) {
    const c = all.find((x) => !x.duo && x.age >= 30 && x.age < 40 && x.physique && x.physique.bonnet === cup && x.physique.morph === morph);
    const [pos, neg] = L.buildHordePromptFromPhysique(c, { plainBust: true, outfit: "grey sweater, jeans", pose: "standing", scene: "kitchen", sceneLong: true }).split(" ### ");
    assert.match(pos, want, c.name); assert.ok(!no.test(pos), c.name + " " + pos); assert.ok(!/wrinkles|aged face/.test(neg), "30 ans : pas rajeunie");
    if (cup === "E") assert.match(pos, /slim[^()]*:1\.1\)/);
    assert.equal(/wearing fitted grey sweater, jeans/.test(pos), cup !== "B");
  }
});

test("visage : posé seulement s'il se superpose à celui de l'image (échelle, inclinaison)", () => {
  assert.match(java, /if \(!FaceFit\.paste\(tp, W, H, t, rp, rw, rh, r\)\) return false;/);
  assert.ok(!/ovalMask|private static void colorMatch/.test(java));
  const fit = fs.readFileSync(R + "java/com/leastudio/app/FaceFit.java", "utf8");
  assert.match(fit, /m\[0\] < MIN \|\| Math\.abs\(m\[2\]\) > Math\.toRadians\(27\)/);
});

test("scène : cheveux, teint et silhouette inventés par le modèle de texte retirés, vêtements et gestes gardés", () => {
  const n = ctx.leaSceneNoLooks;
  for (const [a, b] of [["brunette woman with brown skin leaning against the counter, black hair falling on her shoulders", "woman leaning against the counter, hair falling on her shoulders"],
    ["the blonde leans on the desk", "the woman leans on the desk"], ["brunette sitting on the sofa, long pink hair down", "woman sitting on the sofa, hair down"], ["tender, tanned skin", "tender"],
    ["a young slim dark-skinned woman by the window", "a woman by the window"], ["warm light on her ebony skin", "warm light on her skin"], ["her long wavy, dark brown hair over one shoulder, green eyes sparkling", "her hair over one shoulder, eyes sparkling"]]) assert.equal(n(a), b);
  for (const t of ["black skin-tight dress, black skinny jeans", "red and black lace bra, white shirt", "brown leather sofa, red curtains, golden light", "with eyes closed, lips parted", "dark wood bedroom, tan leather armchair", "black stockings, deep red nails", "sitting on the bed, one hand in her hair"]) assert.equal(n(t), t);
});

test("rousse, auburn ou blonde à peau mate ou foncée : couleur des cheveux redite ; peau claire : rien d'ajouté", () => {
  const rare = ctx.leaRareHair, ppl = []; for (const c of all) for (const p of Array.isArray(c.duo) ? c.duo : [c]) if (p.physique) ppl.push(p);
  const red = (p) => /roux|auburn|vénitien/i.test(p.physique.cheveux || ""), dark = (p) => /ébène|chocolat|caramel|brun doré/i.test(p.physique.peau || ""), fair = (p) => /claire|porcelaine|laiteuse/i.test(p.physique.peau || "") && !/mate|olive/i.test(p.physique.peau);
  assert.ok(ppl.filter((p) => red(p) && dark(p)).length > 60);
  for (const p of ppl) { if (red(p) && dark(p)) assert.ok(rare(p), p.name); if (fair(p) || /^(?:noir|brun|châtain)/i.test(p.physique.cheveux || "")) assert.equal(rare(p), null, p.name + " " + p.physique.cheveux + " " + p.physique.peau); }
  const c = all.find((x) => x.id === "collegue_20"), t = ctx.leaCfPhotoText(c, { outfit: "a red dress", pose: "standing", place: "a kitchen" });
  assert.match(t, /^[^.]*copper red/); assert.match(t, /her vivid copper orange-red hair colour is bright and obvious/); assert.match(t, /brown skin/);
  assert.match(src, /for \(const k of \["outfitEn", "poseEn", "placeEn", "moodEn", "lightEn", "extra", "nudeOutfit"\]\)/);
});

test("photos : auburn et queue de cheval visibles, carrure compacte, visage adulte avant 30 ans, tatouage qui ne fleurit pas la robe", () => {
  const P = ctx.leaPhotoLooks, one = (t) => P({ physique: { prompt_en: t } }).physique.prompt_en;
  assert.equal(one("(auburn shoulder-length hair, in a high ponytail:1.3)"), "(deep auburn red shoulder-length hair, in a loose ponytail falling over one shoulder:1.3)");
  assert.equal(one("chestnut auburn long wavy hair"), "chestnut auburn long wavy hair"); assert.equal(one("small floral shoulder tattoo"), "small discreet shoulder tattoo");
  assert.equal(P(P({ physique: { prompt_en: "auburn long hair" } })).physique.prompt_en, "deep auburn red long hair");
  assert.match(src, /const char = photoLooks\(charOneHair\(body\.character \|\| LEA\)\);/); assert.doesNotMatch(src, /", fresh natural face"/); assert.doesNotMatch(src, /compact petite frame|compacte: "petite/);
  // La fiche manga, elle, ne change pas
  const c = all.find((x) => x.id === "rp400_241"); assert.match(ctx.leaAnimeTraits(c), /auburn hair, dark reddish brown hair/);
});

test("photo réaliste nue : option activée et 25 ans au moins (22 ans avait rendu un visage d'adolescente)", () => {
  ctx.localStorage.setItem("lea.realNudity", "1"); let n = 0;
  for (const c of all) { const ok = ctx.leaRealNudityOk(c); if (ok) n++; if (ok) assert.ok(Number(c.age) >= 25 && !c.duo, c.id); }
  assert.ok(n > 500); ctx.localStorage.removeItem("lea.realNudity"); assert.equal(all.some((c) => ctx.leaRealNudityOk(c)), false);
});

test("photo de scène : elle seule, jamais le corps ni les vêtements du joueur (torse d'homme avec le visage de Lyna, 02/01)", () => {
  const f = (d) => ctx.__leaImg.fixSceneDesc(Object.assign({ outfitEn: "", poseEn: "", placeEn: "bedroom", intensity: 1, pov: true }, d), [{ role: "user", content: "je retire ma chemise" }], "zz");
  assert.equal(f({ outfitEn: "shirtless, black jeans" }).outfitEn, ""); assert.equal(f({ outfitEn: "his black jeans, bare chest" }).outfitEn, "");
  assert.equal(f({ outfitEn: "burgundy knit dress; he is shirtless in black jeans" }).outfitEn, "burgundy knit dress");
  assert.equal(f({ outfitEn: "red dress and he wears a white shirt" }).outfitEn, "red dress");
  assert.equal(f({ outfitEn: "wearing nothing but his shirt" }).outfitEn, "an oversized men's shirt");
  assert.equal(f({ outfitEn: "black jeans, bare shoulders" }).outfitEn, "black jeans, bare shoulders, fitted top");
  for (const o of ["black lace bra, denim skirt", "white blouse, pencil skirt, heels", "green silk dress"]) assert.equal(f({ outfitEn: o }).outfitEn, o);
  assert.equal(f({ poseEn: "man standing shirtless in front of the bed, she leans on the door" }).poseEn, "she leans on the door");
  for (const p of ["sitting on his lap, looking at him", "standing in front of him, her hands on his bare chest", "leaning against the door, smiling"]) assert.equal(f({ poseEn: p }).poseEn, p);
  assert.match(src, /male body, male chest, shirtless man, masculine body, beard:1\.25/); assert.match(src, /outfit and pose describe the WOMAN only/);
});

test("moins de 25 ans : photo habillée dite « 25 ans » et tenue de ville, mais les limites d'âge gardent le vrai âge", () => {
  const A = ctx.leaPhotoAge; for (const [a, b] of [[18, 25], [21, 25], [24, 25], [25, 25], [31, 31], [58, 58]]) assert.equal(A({ age: a }), b);
  assert.equal(A({ age: 22 }, true), 22);
  const c = all.find((x) => x.id === "rp400_241"), t = ctx.leaCfPhotoText(c, { outfit: "a green dress", pose: "standing", place: "a kitchen" }); assert.match(t, /25-year-old/); assert.equal(c.age, 22);
  ctx.localStorage.setItem("lea.realNudity", "1"); assert.equal(ctx.leaRealNudityOk(c), false); assert.equal(ctx.leaRealNudityOk(ctx.leaPhotoLooks(c)), false); ctx.localStorage.removeItem("lea.realNudity");
  assert.match(src, /\(parseInt\(c\.age, 10\) \|\| 25\) < 25 \? CF_OUTFITS : outfits/);
});
