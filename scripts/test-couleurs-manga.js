// Couleurs des illustrations manga : prompt envoyé à AI Horde et mesure faite sur l'image reçue
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadCatalogue } from "./lib/catalogue.mjs";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), W = path.join(root, "android/app/src/main/assets/www/");
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { buildAnimeScenePrompt, buildAnimePrompt, softAnimeColors }; window.leaIsDuo = (c) =>");
const ls = { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 }, el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController, document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx); vm.runInContext(src, ctx);
const X = ctx.__x, all = loadCatalogue(W);
const scene = { nsfw: false, withMan: false, action: "standing, holding a coffee mug", outfit: "turtleneck sweater, trousers", place: "entrance hall, plants", extra: "soft daylight" };

test("tous les personnages : aucune couleur chassée par le négatif, poids modérés, protections entières", () => {
  const bad = [];
  for (const c of all) for (const p of [X.buildAnimeScenePrompt(c, scene), X.buildAnimePrompt(c, "lingerie")]) {
    const q = X.softAnimeColors(p), [pos, neg] = q.split(" ### "), n = (t, k) => t.split(k).length;
    for (const w of ["child", "loli", "shota", "teen", "young girl", "childlike", "petite child body", "school uniform", "serafuku", "sailor collar"]) if (!neg.split(/,\s*/).includes(w)) bad.push(c.id + " sans " + w);
    if (/tint|sepia|color cast|dull colors|flat colors|low contrast|(?<![a-z])(?:orange|red|blonde|pink|green) hair|(?:pale|dark) skin/.test(neg)) bad.push(c.id + " couleur dans le négatif");
    if (/pale skin/.test(pos)) bad.push(c.id + " pale skin");
    if ((q.match(/:([\d.]+)\)/g) || []).some((z) => Number(z.slice(1, -1)) > 1.3)) bad.push(c.id + " poids");
    if (n(pos, "(") !== n(pos, ")") || n(neg, "(") !== n(neg, ")")) bad.push(c.id + " parenthèses");
    if (!/adult-only cast/.test(pos)) bad.push(c.id + " adultes");
  }
  assert.deepEqual(bad.slice(0, 8), [], bad.length + " défauts");
});
test("la fiche reste lisible : cheveux, peau et silhouette de chacune", () => {
  const p = (id) => X.softAnimeColors(X.buildAnimeScenePrompt(all.find((c) => c.id === id), scene)).split(" ### ")[0];
  assert.match(p("married_mere_de_ma_compagne_11"), /\(brown hair:1\.1\)[\s\S]*fair skin[\s\S]*\(small breasts:1\.3\)/); assert.match(p("reveil_21"), /auburn hair[\s\S]*short hair[\s\S]*glasses/);
  assert.equal(X.softAnimeColors("sans séparateur"), "sans séparateur");
});
test("réglages manga du code Android : Euler a, sans karras ; une seule correction des couleurs", () => {
  const J = fs.readFileSync(path.join(root, "android/app/src/main/java/com/leastudio/app/LeaBridge.java"), "utf8");
  assert.match(J, /if \(animeMode\) \{ params\.put\("sampler_name", "k_euler_a"\); params\.put\("karras", false\);/); assert.doesNotMatch(J, /neutralizeColorCast/);
});
test("mesure de l'image : juste = intacte, teintée = corrigée, brûlée = signalée, jardin = intact", () => {
  const E = fs.readFileSync(W + "app-extras.js", "utf8"), a = E.indexOf("function mangaColorPlan"), plan = new Function(E.slice(a, E.indexOf("async function leaFixMangaColors")) + "return mangaColorPlan")();
  const px = (...l) => { const o = []; l.forEach(([r, g, b, n]) => { for (let i = 0; i < n; i++) o.push(r, g, b, 255); }); return Uint8ClampedArray.from(o); }, skin = [240, 200, 170, 9000], wall = [225, 222, 218, 9000];
  const ok = plan(px(skin, wall)); assert.deepEqual([ok.dcb, ok.dcr, ok.gamma], [0, 0, 1]); assert.match(ok.note, /d'origine/);
  assert.match(plan(px([150, 95, 65, 9000], wall)).note, /d'origine/, "peau foncée");
  assert.match(plan(px(skin, [70, 150, 60, 12000])).note, /d'origine/, "jardin");
  const bleu = plan(px([170, 190, 225, 9000], wall)); assert.ok(bleu.dcb > 5 && bleu.dcr < -5); assert.match(bleu.note, /teinte corrigée/);
  assert.match(plan(px([225, 205, 240, 6000], [240, 235, 120, 3000], [40, 130, 80, 12000])).note, /brûlées/); assert.match(plan(px([12, 12, 14, 9000], [120, 90, 75, 9000])).note, /éclaircie/);
});
