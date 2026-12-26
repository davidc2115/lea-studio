/* Décor des photos : un vrai lieu meublé, tiré de l'histoire, pour chaque personnage et chaque façon de demander l'image. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const W = "android/app/src/main/assets/www/";
const java = fs.readFileSync("android/app/src/main/java/com/leastudio/app/LeaBridge.java", "utf8");
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.__leaImg = {", "window.__b = buildPhysicalImagePrompt; window.__d = buildDuoImagePrompt; window.__again = cfDecorAgain; window.__leaImg = {");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController, fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "decor.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const all = [];
for (const f of fs.readdirSync(W).filter((x) => /^characters.*\.js$/.test(x))) { const m = fs.readFileSync(W + f, "utf8").match(/^window\.\w+\s*=\s*([\s\S]*?);?\s*$/); if (m) { try { all.push(...JSON.parse(m[1])); } catch (_) { /* autre format */ } } }
const solo = all.filter((c) => !ctx.leaIsDuo(c)), by = (n) => solo.find((c) => c.name === n), L = ctx.leaDecor;
const cf = (c, o, extra) => ctx.__b(c, extra || "natural smile", "cloudflare", o || {});
const place = (p) => (p.match(/(?:The photo is taken|The set is) ([^.]+)\./) || [])[1] || "";

test("chaque personnage a un décor meublé, tiré de son histoire", () => {
  assert.ok(solo.length > 2300);
  for (const c of all) { const d = L.of(c); assert.ok(d && d.name && d.obj.length > 15 && d.seat && /^(?:in|on|at|beside|inside)$/.test(d.prep), c.name); assert.ok(!/kid|child|school|class ?room|nursery/i.test(d.name + d.obj), c.name + d.name); }
  assert.ok(new Set(all.map((c) => L.of(c).key)).size > 40);
});
test("Noélie : le lit de son studio ; autres scènes connues", () => {
  assert.equal(L.of(by("Noélie Rocher")).key, "studio"); assert.match(place(cf(by("Noélie Rocher"))), /one-room flat, a bed with pillows/);
  for (const [t, k] of [["Le jacuzzi privé", "jacuzzi"], ["Le train de nuit", "train"], ["La cave à vin", "cave"], ["L’alarme incendie", "chambre"], ["Le refuge de montagne", "chalet"], ["La salle de sport", "gym"], ["La plage nudiste", "plage"], ["Le barbecue raté", "terrasse"], ["Le vernissage de son atelier", "atelier"], ["Rencontre dans l'avion", "avion"]]) {
    const c = all.find((x) => !x.style && String(x.title).split("—")[0].trim() === t); assert.ok(c, t); assert.equal(L.of(c).key, k, t + " " + c.name);
  }
});
test("un lieu seulement cité ne devient pas le décor", () => {
  const k = (greeting, scenario) => L.of({ id: greeting, greeting, scenario: scenario || "" }).key;
  assert.equal(k("*Elle te tend la bouteille, assise sur ton canapé* « Il a encore pris son avion pour Genève. »"), "salon");
  assert.equal(k("*En sortant du bureau, elle s'installe au volant de sa voiture et t'ouvre la portière.*"), "voiture");
  assert.equal(k("*Elle se gare devant chez elle et te fait entrer dans la cuisine.*"), "cuisine");
  assert.equal(k("*Elle est en train de lire, allongée sur ton lit.*"), "chambre");
  assert.equal(k("*L'ascenseur s'arrête net.* « On est coincés. »"), "ascenseur");
  assert.equal(k("*Elle entre et referme la porte de ton bureau.*"), "bureau");
});
test("toutes les fiches × toutes les façons de demander : décor meublé, tenue, corps, jamais de fond vide", () => {
  const ways = [{}, { outfit: "lingerie", pose: "bretelle" }, { outfit: "nuit", pose: "lit" }, { pose: "assise" }, { pose: "selfie" }, { pose: "mur", outfit: "bureau" }, { place: "plage", outfit: "plage", pose: "penchee" }, { place: "cuisine", pose: "assise" },
    { outfitEn: "red wool dress", poseEn: "sitting on the sofa", placeEn: "Living room, sofa", lightEn: "lamp light" }, { outfitText: "robe noire", placeText: "chambre" }];
  for (const c of solo) for (const o of ways) {
    const p = cf(c, o), w = place(p), id = c.name + " " + JSON.stringify(o) + "\n" + p;
    assert.ok(w.length > 25 && w.split(",").length >= 2, id); assert.ok(p.length < 1590, p.length + id); assert.match(p, /She is dressed in [^.]+\./, id); assert.ok(!/undefined|null|NaN|\bkids?\b|studio backdrop|grey background/i.test(p), id);
    if (o.outfit === "lingerie" || o.outfit === "nuit") assert.ok(!/office|landing|lift|car park|street|restaurant|shop|garden|swimming/.test(w), id);
    if (o.pose === "lit") assert.ok(/bed|sofa|mattress/.test(w), id);
    if (o.pose === "assise" && !/\bbed\b/.test(w)) assert.ok(!/\bbed\b/.test(p.replace(w, "")), id);
  }
});
test("lieu choisi ou lieu de la conversation : respecté, et meublé", () => {
  const c = by("Noélie Rocher");
  assert.match(place(cf(c, { placeEn: "Rooftop bar at sunset" })), /^in a rooftop bar at sunset, /); assert.match(place(cf(c, { place: "bureau" })), /office.*desk|meeting room.*table/); assert.match(place(cf(c, { placeEn: "modern kitchen" })), /^in a modern kitchen, the counter/);
  assert.match(place(cf(c, { placeEn: "abandoned lighthouse" })), /lighthouse, with its real furniture/);
});
test("AI Horde : même lieu, prompt dans ses limites ; duos sans lien de sang : lieu de leur histoire", () => {
  for (const c of solo.filter((_, i) => i % 7 === 0)) { const p = ctx.__b(c, "", "horde", { outfitEn: "red wool dress", pose: "mur" }), pos = p.split(" ### ")[0], d = L.of(c); assert.ok(pos.length <= 1130, c.name); assert.ok(pos.includes(d.name.replace(/^(?:an?|the) /, "").split(",")[0].slice(0, 40)), c.name + pos); }
  for (const c of all.filter((x) => ctx.leaIsDuo(x) && !x.duo_blood)) { const p = ctx.__d(c, "cloudflare", { pose: "assise" }); assert.ok(p.includes(L.of(c).name + ", ") && / behind them/.test(p) && !/behind her|around her/.test(p), c.name); assert.match(p, /exactly two people in the picture\.$/, c.name); }
});
test("fond uni : une seule relance, décor en première phrase, jamais pour un vrai studio photo", () => {
  const p = cf(by("Noélie Rocher")), a = ctx.__again(p); assert.match(a, /^The photo is taken in [^.]+\. Full-length photograph/); assert.equal((a.match(/The photo is taken/g) || []).length, 1);
  assert.equal(ctx.__again(cf(by("Noélie Rocher"), { placeEn: "photo studio with a white backdrop" })), "");
  assert.match(java, /@JavascriptInterface\s+public boolean plainBackdrop/); assert.match(java, /return bad \? k : k2;/); assert.equal((java.match(/cfSceneOnDecor\(c/g) || []).length, 2);
});
