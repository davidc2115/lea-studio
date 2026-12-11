#!/usr/bin/env node
/*
 * Fiches physiques des catalogues ajoutés en PR 43 (characters-married.js, characters-role-expansion.js).
 * - Mariées : la fiche existait mais en français libre (prompt « brune, yeux noisette… », morphologie non
 *   reconnue, pas de bonnet) → les moteurs d'image inventaient. On la convertit au format standard
 *   (morph clé, bonnet, prompt_en anglais pondéré) en gardant EXACTEMENT les traits déclarés.
 * - Extension de rôles : aucune apparence → fiche complète générée (physique-gen.js), stable par id.
 * Usage : node tools/normalize-new.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
global.window = {};
require(path.join(SRC, "physique-gen.js"));
const P = window.LeaPhysique;

const MORPH = {
  "silhouette élancée et sportive": "athletique", "silhouette pulpeuse et harmonieuse": "pulpeuse",
  "silhouette moyenne aux courbes naturelles": "equilibree", "silhouette ronde et douce": "ronde",
  "silhouette athlétique et tonique": "athletique", "silhouette en sablier naturelle": "sablier",
  "silhouette grande et longiligne": "elancee",
};
const SKIN = {
  "peau claire": ["European woman, fair skin", "européenne"],
  "peau brune": ["Black woman, African features, rich dark brown skin", "africaine"],
  "peau caramel": ["mixed-race woman, warm caramel skin", "métisse"],
  "peau claire avec taches de rousseur": ["European woman, fair skin with natural freckles", "européenne"],
  "peau mate": ["Mediterranean woman, olive tan skin", "méditerranéenne"],
};
const HAIR = {
  "cheveux bruns mi-longs ondulés": ["(brown shoulder-length hair, wavy:1.3)", "brun"],
  "cheveux noirs naturels en boucles": ["(black natural curly hair, voluminous curls:1.3)", "noir"],
  "cheveux noirs longs": ["(long straight black hair:1.3)", "noir"],
  "cheveux roux cuivré aux épaules": ["(copper red shoulder-length hair:1.3)", "roux"],
  "cheveux châtain en chignon souple": ["(chestnut brown hair in a soft loose bun:1.3)", "chatain"],
};
const EYES = { "yeux noisette": ["hazel eyes", "noisette"], "yeux marron foncé": ["dark brown eyes", "marron"], "yeux marron": ["brown eyes", "marron"], "yeux verts": ["green eyes", "verts"] };
const FACE = { "ovale": "oval face", "cœur": "heart-shaped face", "allongé": "long face", "rond": "round face", "carré": "square face" };

function heightEn(cm) { return cm < 160 ? "petite, short height" : cm >= 172 ? "tall" : "average height"; }
/** Segment « silhouette » et « bonnet » du générateur standard pour une morphologie et un bonnet. */
function bodyParts(id, morph, cup) {
  const r = P.make({ id, name: "x", age: 30, morph, cup });
  const items = r.physique.prompt_en.split(/,\s*(?![^()]*\))/);
  const cupIdx = items.findIndex((x) => /-cup|cup\b/i.test(x));
  const body = items.slice(2, cupIdx).join(", ");
  return { body, cupTxt: items[cupIdx], neg: r.physique.negative_en, label: r.physique.morphologie };
}

function fixMarried(c) {
  const ph = c.physique || {};
  if (ph.bonnet && /\(/.test(String(ph.prompt_en || ""))) return c; // déjà au format standard
  const morph = MORPH[ph.morph] || MORPH[ph.morphologie];
  const skin = SKIN[ph.peau], hair = HAIR[ph.cheveux], eyes = EYES[ph.yeux];
  if (!morph || !skin || !hair || !eyes) throw new Error("trait non reconnu pour " + c.id + " : " + [ph.morph, ph.peau, ph.cheveux, ph.yeux].join(" / "));
  const poitrine = String(ph.poitrine || ph.taille_poitrine || c.breast_size || "85C").toUpperCase();
  const cup = poitrine.replace(/^\d+/, "")[0];
  const face = (String(c.appearance || "").match(/visage (ovale|cœur|allongé|rond|carré)/) || [])[1] || "ovale";
  const bp = bodyParts(c.id, morph, cup);
  const prompt_en = [skin[0], bp.body, bp.cupTxt, heightEn(ph.taille_cm || 165), hair[0], "(" + eyes[0] + ":1.15)", FACE[face]].filter(Boolean).join(", ");
  c.physique = {
    morph, morphologie: bp.label, taille_cm: ph.taille_cm || 165, poitrine, bonnet: cup,
    cheveux: ph.cheveux.replace(/^cheveux /, ""), yeux: ph.yeux.replace(/^yeux /, ""), peau: ph.peau, visage: face,
    signes: [], prompt_en, negative_en: bp.neg, photo: false,
  };
  c.breast_size = poitrine;
  c.ethnicity = skin[1];
  c.looks_en = "(adult woman, " + c.age + " years old:1.4), " + prompt_en + ", photorealistic adult woman, full body visible";
  delete c.prompt_cloudflare; delete c.prompt_horde;
  return c;
}

const ETHN = ["européenne", "européenne", "européenne", "méditerranéenne", "latine", "métisse", "africaine", "slave", "asiatique de l'est"];
function hash(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function fixRole(c) {
  if (c.physique && c.physique.prompt_en) return c;
  const ethnicity = ETHN[hash(c.id + ":eth") % ETHN.length];
  const r = P.make({ id: c.id, name: c.name, age: c.age, ethnicity });
  c.appearance = r.appearance; c.body = r.body; c.looks_en = r.looks_en; c.Poitrine = r.poitrine;
  c.physique = r.physique; c.ethnicity = ethnicity;
  c.tags = Array.from(new Set((c.tags || []).concat(r.tags || [])));
  return c;
}

// Mariées (JSON indenté)
{
  const f = path.join(SRC, "characters-married.js");
  window.LEA_CAST_MARRIED = null; delete require.cache[f]; require(f);
  const list = window.LEA_CAST_MARRIED.map(fixMarried);
  fs.writeFileSync(f, "window.LEA_CAST_MARRIED =\n" + JSON.stringify(list, null, 2) + ";\n");
  console.log("mariées :", list.length);
}
// Extension de rôles : le fichier contient aussi du code (migration des fiches « Autre ») après le tableau ;
// on ne remplace QUE la ligne du tableau.
{
  const f = path.join(SRC, "characters-role-expansion.js");
  const lines = fs.readFileSync(f, "utf8").split("\n");
  const li = lines.findIndex((l) => l.startsWith("window.LEA_CAST_ROLE_EXPANSION = ["));
  const arr = JSON.parse(lines[li].replace(/^window\.LEA_CAST_ROLE_EXPANSION = /, "").replace(/;\s*$/, ""));
  const list = arr.map(fixRole);
  lines[li] = "window.LEA_CAST_ROLE_EXPANSION = " + JSON.stringify(list) + ";";
  fs.writeFileSync(f, lines.join("\n"));
  console.log("extension de rôles :", list.length);
}
