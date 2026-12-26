// Réglages › Réalisme : retouche locale, mention IA toujours présente, fichier chargé par l'app.
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
const W = new URL("../android/app/src/main/assets/www/", import.meta.url);
const ctx = { atob, btoa }; ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL("realisme.js", W), "utf8"), ctx);
const R = ctx.leaRealism, w = 96, h = 144;
const flat = (r, g, b) => { const p = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < p.length; i += 4) p.set([r, g, b, 255], i); return p; };
test("intensité 0 = image identique ; sinon couleurs vives adoucies, grain léger, opacité intacte", () => {
  assert.deepEqual(R.pixels(flat(220, 30, 40), w, h, { force: 0 }), flat(220, 30, 40));
  const p = R.pixels(flat(220, 30, 40), w, h, { force: 100, couleurs: 100, peau: 0, grain: 40, flou: 0 });
  let sat = 0, y = 0; for (let i = 0; i < p.length; i += 4) { sat += p[i] - p[i + 1]; y += 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; assert.equal(p[i + 3], 255); }
  assert.ok(sat / (w * h) < 175 && sat / (w * h) > 100); assert.ok(Math.abs(y / (w * h) - 88) < 8);
});
test("la copie porte toujours la mention « image générée par IA »", () => {
  const jpg = "data:image/jpeg;base64," + btoa("\xff\xd8\xff\xe0\x00\x04ab\xff\xdb\x00\x02\xff\xd9");
  const out = atob(R.labelJpeg(jpg).split(",")[1]);
  assert.ok(out.startsWith("\xff\xd8\xff\xe0\x00\x04ab\xff\xe1")); assert.match(out, /trainedAlgorithmicMedia/); assert.ok(out.endsWith("\xff\xdb\x00\x02\xff\xd9"));
  const len = out.charCodeAt(10) * 256 + out.charCodeAt(11); assert.equal(out.slice(10 + len, 12 + len), "\xff\xdb");
});
test("chargé avant app.js, y compris dans la version web", () => {
  for (const f of [new URL("index.html", W), new URL("../public/index.html", import.meta.url)]) { const s = fs.readFileSync(f, "utf8"); assert.ok(s.indexOf("realisme.js") > 0 && s.indexOf("realisme.js") < s.indexOf('"app.js"')); }
  assert.ok(fs.existsSync(new URL("../public/realisme.js", import.meta.url)));
});
test("réglages de départ : la peau garde sa couleur, pas de flou", () => {
  const p = R.pixels(flat(222, 176, 152), w, h, {}); let r = 0, b = 0; for (let i = 0; i < p.length; i += 4) { r += p[i]; b += p[i + 2]; }
  assert.ok((r - b) / (w * h) > 64, "peau grisée"); assert.equal(R.DEF.flou, 0);
});
test("ambiance d'une photo : luminosité et teinte rapprochées avec des bornes ; ni grain, ni flou, ni EXIF repris", () => {
  const ramp = (f) => { const p = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) p.set(f(i % w / w * 255), i * 4); for (let i = 3; i < p.length; i += 4) p[i] = 255; return p; };
  const mean = (p) => { const t = [0, 0, 0]; for (let i = 0; i < p.length; i += 4) for (let c = 0; c < 3; c++) t[c] += p[i + c] / (w * h); return t; };
  const src = ramp((v) => [v, v, v, 255]), dark = R.lookOf(ramp((v) => [v * 0.45, v * 0.35, v * 0.25, 255]), w, h);
  assert.deepEqual(Object.keys(dark).sort(), ["sat", "tint", "tones"]);
  const out = R.pixels(src.slice(), w, h, { force: 0, ambiance: 100 }, null, dark), a = mean(src), z = mean(out);
  assert.ok(z[1] < a[1] - 15, "plus sombre"); assert.ok(z[0] > z[2] + 5, "plus chaud"); assert.ok(z[1] > a[1] - 60, "borné");
  assert.deepEqual(R.pixels(src.slice(), w, h, { force: 0, ambiance: 0 }, null, dark), src);
  assert.ok(!/exif/i.test(fs.readFileSync(new URL("realisme.js", W), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")));
});
test("photo modèle : contraste, ombres et chaleur repris, sans aplat ni peau brûlée ; résumé lisible", () => {
  const ramp = (f) => { const p = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) p.set([...f((i % w) / (w - 1) * 255), 255], i * 4); return p; };
  const src = ramp((v) => [v, v, v]), soft = R.lookOf(ramp((v) => [90 + v * 0.35, 84 + v * 0.35, 74 + v * 0.35]), w, h), out = R.pixels(src.slice(), w, h, { force: 0, ambiance: 100 }, null, soft);
  const Y = (p, x) => 0.299 * p[x * 4] + 0.587 * p[x * 4 + 1] + 0.114 * p[x * 4 + 2], x1 = Math.round(w * 0.1), x9 = Math.round(w * 0.9);
  assert.ok(Y(out, x9) - Y(out, x1) < (Y(src, x9) - Y(src, x1)) * 0.8, "contraste adouci"); assert.ok(Y(out, x1) > Y(src, x1) + 15, "ombres relevées");
  for (let x = 1; x < w; x++) assert.ok(Y(out, x) >= Y(out, x - 1) - 1, "dégradé croissant");
  assert.match(R.lookText(R.lookOf(src, w, h), soft, 1), /^Repris de la photo : luminosité .+ contraste −\d+, ombres \+\d+, .+ chaleur \+\d+, saturation /);
  const peau = R.pixels(flat(222, 176, 152), w, h, { force: 0, ambiance: 100 }, null, R.lookOf(ramp((v) => [200 + v * 0.2, 200 + v * 0.2, 200 + v * 0.2]), w, h)); assert.ok(peau[0] < 252 && peau[0] > peau[2] + 45, "peau préservée");
});
test("réglages fins : neutres à 0, chacun dans le bon sens", () => {
  const g = flat(120, 120, 120), z = (o, p = g) => R.pixels(p.slice(), w, h, Object.assign({ force: 0 }, o));
  assert.deepEqual(z({}), g); assert.ok(z({ lum: 30 })[0] > 130); assert.ok(z({ lum: -30 })[0] < 108);
  assert.ok(z({ ombres: 40 }, flat(50, 50, 50))[0] > 56); assert.ok(z({ clairs: -40 }, flat(200, 200, 200))[0] < 196);
  const c = z({ chaleur: 30 }); assert.ok(c[0] > c[2] + 8); const f = z({ chaleur: -30 }); assert.ok(f[2] > f[0] + 8);
  const d = z({ satur: -50 }, flat(60, 140, 70)); assert.ok(d[1] - d[0] < 60);
  assert.ok(z({ contraste: 40 }, flat(60, 60, 60))[0] < 55 && z({ contraste: 40 }, flat(190, 190, 190))[0] > 194);
});
