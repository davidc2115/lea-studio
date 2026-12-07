#!/usr/bin/env node
/**
 * Génère www/physique-gen.js (window.LeaPhysique) à partir des tables de tools/physique.cjs,
 * pour que le créateur de personnage produise des fiches physiques du même niveau que le catalogue.
 * Usage : node tools/physique-browser.cjs   (puis node tools/sync.cjs)
 */
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "physique.cjs"), "utf8");
const start = src.indexOf("// ---------- RNG reproductible ----------");
const end = src.indexOf("// ---------- Main ----------");
if (start < 0 || end < 0) throw new Error("Repères introuvables dans physique.cjs");
const core = src.slice(start, end);
const out = `/* Généré par tools/physique-browser.cjs — ne pas modifier à la main. */
(function () {
${core}
  const EYE_CHOICES = {
    bleus: ["bleus", "blue"], verts: ["verts", "green"], gris: ["gris", "grey"], noisette: ["noisette", "hazel"],
    marron: ["marron", "brown"], noirs: ["presque noirs", "nearly black"], ambre: ["ambre", "amber"],
  };
  const CUPS = ["A", "B", "C", "D", "E", "F", "G", "H"];
  /** Fiche physique complète à partir des choix du créateur (les champs absents sont tirés au sort). */
  function make(o) {
    const c = { id: String(o.id), name: String(o.name || ""), age: Number(o.age) || 25, ethnicity: o.ethnicity || "européenne",
      tags: Array.isArray(o.tags) ? o.tags.slice() : [], cover: "", gallery: [] };
    const morph = MORPHS[o.morph] ? o.morph : MORPH_KEYS[hash(c.id) % MORPH_KEYS.length];
    const p = build(c, morph, new Set());
    const r = rng(hash(c.id + ":choix"));
    if (o.hairFamily && HAIR_FAMILY[o.hairFamily]) { p.hairFamily = o.hairFamily; p.hairShade = pick(r, HAIR_FAMILY[o.hairFamily].shades); }
    if (o.cup && CUPS.indexOf(String(o.cup).toUpperCase()) >= 0) p.cup = String(o.cup).toUpperCase();
    if (o.eyes && EYE_CHOICES[o.eyes]) p.eyes = EYE_CHOICES[o.eyes];
    if (o.length != null && LENGTHS[o.length]) p.length = LENGTHS[o.length];
    const res = render(c, p);
    res.tags = retag(c, res, p);
    return res;
  }
  window.LeaPhysique = {
    make,
    morphs: MORPH_KEYS.map((k) => ({ key: k, label: MORPHS[k].label })),
    hair: Object.keys(HAIR_FAMILY).map((k) => ({ key: k, label: HAIR_FAMILY[k].tag })),
    eyes: Object.keys(EYE_CHOICES).map((k) => ({ key: k, label: EYE_CHOICES[k][0] })),
    cups: CUPS,
    lengths: LENGTHS.map((l, i) => ({ key: i, label: l[0] })),
  };
})();
`;
const dest = path.join(__dirname, "..", "android/app/src/main/assets/www/physique-gen.js");
fs.writeFileSync(dest, out);
console.log("physique-gen.js écrit (" + out.length + " octets)");
