#!/usr/bin/env node
/*
 * Aligne les fiches physiques sur leurs photos d'origine (contrôle visuel des 78 personnages
 * qui ont une photo). Pour chaque correction : morphologie, bonnet, cheveux, signes, origine,
 * âge — fiche physique, prompt d'image, négatifs, tags et texte « Physique » mis à jour.
 *
 * Usage : node tools/photo-fixes.cjs   (puis node tools/sync.cjs)
 */
const fs = require("fs");
const path = require("path");
const SRC = path.join(__dirname, "../android/app/src/main/assets/www");
const genText = fs.readFileSync(path.join(SRC, "physique-gen.js"), "utf8");
const MORPHS = eval("(" + genText.match(/const MORPHS = (\{[\s\S]*?\n\});/)[1] + ")");
const CUP_DESC = eval("(" + genText.match(/const CUP_DESC = (\{[\s\S]*?\n\});/)[1] + ")");
const CUP_EN = { A: "small A-cup", B: "small B-cup", C: "medium C-cup", D: "full D-cup", E: "large E-cup", F: "very large F-cup", G: "huge G-cup", H: "huge H-cup" };
const HAIR_TAG = { noir: "cheveux noirs", brun: "brune", chatain: "châtaine", roux: "rousse", blond: "blonde", gris: "cheveux argentés" };

// id : { morph, cup, hair:[FR, EN, famille], add:[signes FR, EN], eth:[FR, EN, peauFR, peauEN], age }
const FIX = {
  ines:      { morph: "mince", cup: "D", hair: ["brun foncé, longs dans le dos, ondulés", "dark brown long back-length hair, wavy", "brun"] },
  aya:       { age: 32 },
  sofia:     { hair: ["châtain clair, longs dans le dos, ondulés", "light brown long back-length hair, wavy", "chatain"] },
  jade:      { morph: "mince", cup: "C", hair: ["châtain cuivré, longs, souvent en chignon", "copper brown long hair, in a messy bun", "chatain"], add: [["lunettes à monture noire", "black-rimmed glasses"], ["taches de rousseur", "freckles"]] },
  lina:      { morph: "mince", cup: "C" },
  zoe:       { morph: "mince", cup: "D", hair: ["châtain foncé, longs, avec frange", "dark chestnut brown long hair with bangs", "chatain"] },
  fatou:     { morph: "pulpeuse", cup: "E" },
  hana:      { morph: "mince", cup: "B", hair: ["noirs, longs dans le dos, lisses", "black long back-length hair, straight", "noir"] },
  lucia:     { morph: "sablier", cup: "E" },
  marine:    { cup: "D" },
  noemie:    { hair: ["châtain, longs dans le dos, lisses", "brown long back-length hair, straight", "chatain"] },
  elise:     { morph: "sablier", cup: "F" },
  sasha:     { morph: "tres_mince", cup: "A" },
  monique:   { morph: "ronde", cup: "H" },
  brigitte:  { morph: "pulpeuse", cup: "F" },
  eileen:    { morph: "ronde", hair: ["blond vénitien, longs, bouclés", "strawberry blonde long hair, curly", "roux"] },
  amira:     { morph: "sablier", cup: "E" },
  yuki_bm:   { morph: "mince", cup: "C", hair: ["bruns foncés, mi-longs aux épaules, ondulés", "dark brown shoulder-length hair, wavy", "brun"] },
  ingrid:    { hair: ["blond cendré, carré aux épaules, ondulés", "ash blonde shoulder-length bob hair, wavy", "blond"] },
  fatima:    { morph: "pulpeuse", cup: "G" },
  patricia:  { cup: "G" },
  marie_bm:  { morph: "ronde", cup: "F", hair: ["gris argenté, mi-longs, ondulés", "silver grey shoulder-length hair, wavy", "gris"], add: [["lunettes", "glasses"]] },
  olga_bm:   { morph: "pulpeuse", cup: "G" },
  sylvie:    { hair: ["châtain clair, souvent en chignon", "light brown hair in a bun", "chatain"], add: [["lunettes", "glasses"]] },
  priya_bm:  { morph: "ronde", cup: "E" },
  chantal:   { morph: "sablier", cup: "G", hair: ["châtain foncé, longs dans le dos, ondulés", "dark chestnut brown long back-length hair, wavy", "chatain"] },
  aisha_bm:  { morph: "ronde", eth: ["européenne", "European woman", "peau claire légèrement hâlée", "lightly tanned fair skin"] },
  carmen:    { cup: "F", hair: ["châtain clair méché, mi-longs, ondulés", "light brown highlighted shoulder-length hair, wavy", "chatain"] },
  noura:     { morph: "pulpeuse", cup: "F" },
  beatrice:  { add: [["lunettes", "glasses"]] },
  marta:     { morph: "ronde", cup: "G" },
  lea_bs:    { cup: "B", hair: ["châtain cuivré clair, longs, lisses", "light copper brown long hair, straight", "chatain"] },
  julia_bs:  { morph: "sablier", cup: "G" },
  maya_bs:   { cup: "B" },
  sofia_bs:  { morph: "sablier", cup: "G" },
  zoe_bs:    { morph: "mince", cup: "C", hair: ["roux cuivré, mi-longs, ondulés, avec frange", "copper red shoulder-length hair, wavy, with bangs", "roux"] },
  priya_bs:  { morph: "pulpeuse", cup: "F" },
  luna:      { hair: ["châtain cuivré, longs dans le dos, bouclés", "copper brown long back-length hair, curly", "chatain"] },
  hana_bs:   { morph: "mince", cup: "B" },
  elise_bs:  { cup: "G" },
  victoria:  { hair: ["châtain foncé, longs dans le dos, ondulés", "dark chestnut brown long back-length hair, wavy", "chatain"] },
  fatou_bs:  { morph: "pulpeuse", cup: "F" },
  amelie_bs: { cup: "G", hair: ["bruns foncés, mi-longs, ondulés", "dark brown shoulder-length hair, wavy", "brun"] },
};

function splitTop(s) {
  const out = []; let depth = 0, cur = "";
  for (const ch of s) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && depth === 0) { out.push(cur.trim()); cur = ""; } else cur += ch; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

let changed = 0;
for (const f of fs.readdirSync(SRC).filter((x) => /^characters.*\.js$/.test(x))) {
  const fp = path.join(SRC, f);
  const t = fs.readFileSync(fp, "utf8");
  const m = t.match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
  const arr = JSON.parse(m[2]);
  let touched = false;
  for (const c of arr) {
    const fx = FIX[c.id];
    if (!fx || !c.physique) continue;
    const ph = c.physique;
    let items = splitTop(ph.prompt_en || "");
    const oldMorph = ph.morph;
    if (fx.morph && fx.morph !== ph.morph) {
      const oldEn = splitTop(MORPHS[oldMorph] ? MORPHS[oldMorph].en : "");
      items = items.filter((x) => oldEn.indexOf(x) < 0 && !/^\((?:[^()]*body|[^()]*figure|[^()]*woman)[^()]*:1\.\d+\)$/i.test(x) || /hair|eyes|skin/i.test(x));
      const at = items.findIndex((x) => /cup|breast/i.test(x));
      items.splice(at >= 0 ? at : 2, 0, ...splitTop(MORPHS[fx.morph].en));
      ph.morph = fx.morph; ph.morphologie = MORPHS[fx.morph].label;
      ph.negative_en = MORPHS[fx.morph].neg;
    }
    if (fx.cup) {
      ph.bonnet = fx.cup;
      ph.poitrine = String(ph.poitrine || "90").replace(/[A-K]$/i, "") + fx.cup;
      items = items.map((x) => /cup/i.test(x) ? "(" + CUP_EN[fx.cup] + " breasts:1.15)" : x);
      if (/^[AB]$/.test(fx.cup)) items = items.filter((x) => x !== "full bust");
    }
    if (fx.hair) {
      ph.cheveux = fx.hair[0];
      items = items.map((x) => /hair/i.test(x) && /^\(/.test(x) ? "(" + fx.hair[1] + ":1.3)" : x);
    }
    if (fx.eth) {
      c.ethnicity = fx.eth[0]; ph.peau = fx.eth[2];
      items = items.filter((x) => !/\b(woman|features)$/i.test(x) && !/skin$/i.test(x));
      items.unshift(fx.eth[1], fx.eth[3]);
    }
    if (fx.add) for (const [fr, en] of fx.add) {
      ph.signes = (ph.signes || []).filter((s) => s !== fr).concat([fr]);
      if (items.indexOf(en) < 0) items.push(en);
    }
    ph.prompt_en = items.join(", ");
    // Tags
    const tagMorph = MORPHS[ph.morph].tag;
    let tags = (c.tags || []).filter((x) => !Object.values(MORPHS).some((M) => M.tag === x) && !/^bonnet [a-k]$/.test(x) && !(fx.hair && Object.values(HAIR_TAG).indexOf(x) >= 0));
    tags.push(tagMorph, "bonnet " + ph.bonnet.toLowerCase());
    if (fx.hair) tags.push(HAIR_TAG[fx.hair[2]]);
    c.tags = Array.from(new Set(tags));
    c.Poitrine = c.poitrine = ph.poitrine;
    c.body = ph.prompt_en.replace(/[()]/g, "").replace(/:\d+(\.\d+)?/g, "");
    // Texte « Physique »
    if (typeof c.appearance === "string") {
      let a = c.appearance;
      const M = MORPHS[ph.morph];
      a = a.replace(/morphologie [^,]+,/, "morphologie " + M.label + ",");
      a = a.replace(/(👗 Silhouette : ).*/, "$1" + M.sil[0]);
      a = a.replace(/(🍑 Hanches & fesses : ).*/, "$1" + M.hips[0]);
      a = a.replace(/(🦵 Jambes : ).*/, "$1" + M.legs[0]);
      a = a.replace(/(💕 Poitrine : ).*/, "$1" + ph.poitrine + " — " + CUP_DESC[ph.bonnet] + ".");
      a = a.replace(/(💇 Cheveux : ).*/, "$1cheveux " + ph.cheveux + ".");
      a = a.replace(/(✨ Peau : ).*/, "$1" + ph.peau + ".");
      if (fx.eth) a = a.replace(/origine [^.]+\./, "origine " + fx.eth[0] + ".");
      if (fx.add) a = a.replace(/(🔎 Signes distinctifs : ).*/, "$1" + ph.signes.join(" · ") + ".");
      c.appearance = a;
    }
    if (fx.age) {
      const old = String(c.age);
      for (const k of ["appearance", "scenario", "personality", "system_extra", "greeting", "reactions"]) {
        if (typeof c[k] === "string") c[k] = c[k].replace(new RegExp("\\b" + old + " ans\\b", "g"), fx.age + " ans");
      }
      c.age = fx.age;
    }
    touched = true; changed++;
  }
  if (touched) fs.writeFileSync(fp, m[1] + JSON.stringify(arr) + ";\n");
}
console.log(changed + " fiches alignées sur leur photo.");
