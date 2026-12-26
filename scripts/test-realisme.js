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
