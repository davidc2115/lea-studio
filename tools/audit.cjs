#!/usr/bin/env node
/*
 * Contrôle de cohérence de toutes les fiches (sauf Léa Moreau) :
 * morphologie ↔ bonnet, scénario/métier ↔ morphologie, poitrine annoncée dans le texte ↔ fiche,
 * tags ↔ fiche, champ Poitrine ↔ fiche, prénom/nom ↔ origine, origine ↔ prompt image.
 * Usage : node tools/audit.cjs [--json]
 */
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "../android/app/src/main/assets/www");
global.window = {};
for (const f of fs.readdirSync(DIR).filter((f) => /^characters.*\.js$/.test(f))) require(path.join(DIR, f));
const seen = new Map();
for (const k of ["CAST", "EXTRA_CAST"].concat(Object.keys(window).filter((k) => k.startsWith("LEA_CAST")))) {
  for (const c of window[k] || []) if (!seen.has(String(c.id))) seen.set(String(c.id), c);
}
const all = [...seen.values()].filter((c) => c.id !== "lea" && c.physique);

const CUPS = { tres_mince: "AB", mince: "ABC", elancee: "ABC", athletique: "BCD", musclee: "BCD", equilibree: "BCD",
  sablier: "DEF", pulpeuse: "DEFG", poire: "ABC", genereuse: "EFGH", ronde: "CDEF", tres_ronde: "EFGHIJ", compacte: "CDE" };
const ORDER = "ABCDEFGHIJ";
const MORPH_TAGS = ["très mince", "mince", "élancée", "athlétique", "musclée", "silhouette naturelle", "sablier", "pulpeuse",
  "en poire", "généreuse", "ronde", "très ronde", "compacte"];

// Métiers / activités qui imposent une silhouette
const SPORTY = /\b(boxe|boxeuse|coach sportive|coach de|crossfit|fitness|musculation|haltéro|culturiste|marathon|triathl|nageuse|natation|athlète|prof de sport|professeure de sport|salle de sport|personal trainer|kickboxing|mma|judo|karaté|escalade|cycliste)\b/i;
const DANCE = /\b(danseuse|ballerine|danse classique|pole dance|yoga|pilates|gymnaste|mannequin|top model)\b/i;
const SPORTY_OK = ["athletique", "musclee", "elancee", "mince", "tres_mince"];
const DANCE_OK = ["elancee", "mince", "tres_mince", "athletique", "sablier"];

// Poitrine annoncée dans les textes
function textCup(t) {
  const m = t.match(/\b(?:bonnet|cup)\s*([A-J])\b/i) || t.match(/\b(?:7|8|9|10|11)[05]\s*([A-J])\b/);
  return m ? m[1].toUpperCase() : "";
}
const SMALL_BUST = /petite poitrine|poitrine menue|poitrine discrète|poitrine plate|seins menus|petits seins/i;
const BIG_BUST = /forte poitrine|grosse poitrine|poitrine généreuse|poitrine opulente|gros seins|poitrine imposante|énorme poitrine/i;
const ROUND_WORDS = /\b(ronde|rondelette|plantureuse|bien en chair|grosse|forte corpulence|kilos en trop)\b/i;
const SLIM_WORDS = /\b(très mince|maigre|fluette|menue|frêle|filiforme)\b/i;

// Prénoms très marqués par une origine (liste courte, assez pour repérer les contresens évidents)
const NAME_ORIGIN = {
  asie_est: /^(ling|mei|yuki|sakura|hana|aiko|mai|lin|xiao|jia|yuna|min|ji-?woo|seo|eun|hyun|naomi-?ko|li|chen|kim|thi|linh|lan|ngoc|akemi|keiko|rin|haruka|soo)$/i,
  afro: /^(aminata|fatou|awa|aïssatou|aissatou|mariama|kadiatou|oumou|binta|adjoa|ama|nneka|chioma|amara|zola|nia|imani|ayo|kemi|fanta|nafi|coumba|rokia|khadija)$/i,
  mena: /^(yasmine|yasmina|leïla|leila|nour|samira|fatima|amira|salma|soraya|rania|nadia|inès|ines|sofia|myriam|meriem|hind|zineb|lina|sarah|dounia|kenza|malika|houda|samia)$/i,
  asie_sud: /^(priya|ananya|deepa|anjali|kavya|riya|sita|lakshmi|meera|neha|pooja|aisha)$/i,
  latine: /^(valentina|camila|lucía|lucia|gabriela|mariana|daniela|carmen|isabela|paola|ximena|luz|catalina|fernanda|juana|rosa)$/i,
  slave: /^(anastasia|natasha|svetlana|olga|irina|katya|ekaterina|tatiana|oksana|milena|yana|darya|alina|polina|ksenia|zofia|agnieszka)$/i,
};
const SURNAME_ORIGIN = {
  afro: /^(traor[eé]|diallo|diop|ndiaye|kon[eé]|camara|sow|ba|coulibaly|keita|tour[eé]|sylla|fofana|mensah|okafor|adeyemi|nwosu|kouassi|bamba|ciss[eé]|doumbia|sanogo)$/i,
  asie_est: /^(nguyen|tran|le|pham|wang|li|zhang|liu|chen|yang|huang|zhao|wu|kim|park|lee|choi|tanaka|suzuki|sato|takahashi|watanabe|yamamoto|nakamura|kobayashi|vu|hoang)$/i,
  mena: /^(benali|bensaïd|bensaid|haddad|khalil|mansour|amrani|el\w+|ben\w+|bouaziz|cherif|saïdi|saidi|belkacem|hamdi|nasri|zeroual)$/i,
  slave: /^(\w+ova|\w+eva|\w+ska|\w+enko|\w+vich|petrova|ivanova|kowalska|nowak)$/i,
};
const ETH_COMPAT = {
  europe: ["europe", "slave", "medit"], medit: ["medit", "europe", "mena", "latine"], slave: ["slave", "europe"],
  afro: ["afro", "metisse"], asie_est: ["asie_est", "metisse"], asie_sud: ["asie_sud", "metisse"], mena: ["mena", "medit", "metisse"],
  latine: ["latine", "medit", "metisse"], metisse: ["metisse", "afro", "latine", "mena", "asie_est", "asie_sud", "europe", "medit"],
};
function originKey(eth) {
  const e = String(eth || "").toLowerCase();
  if (/maghr|nord-africaine|moyen-orient/.test(e)) return "mena";
  if (/afro|africaine/.test(e)) return "afro";
  if (/est-asiatique|^asiatique/.test(e)) return "asie_est";
  if (/sud-asiatique/.test(e)) return "asie_sud";
  if (/latin/.test(e)) return "latine";
  if (/métisse/.test(e)) return "metisse";
  if (/méditerran/.test(e)) return "medit";
  if (/slave|de l'est/.test(e)) return "slave";
  return "europe";
}
function nameOrigin(word, table) { for (const [k, re] of Object.entries(table)) if (re.test(word)) return k; return ""; }

const issues = [];
const add = (c, type, detail) => issues.push({ id: c.id, name: c.name, type, detail });
for (const c of all) {
  const ph = c.physique;
  const cup = String(ph.bonnet || "").toUpperCase();
  const morph = ph.morph;
  const text = [c.title, c.scenario, c.greeting, c.personality].join(" \n ");
  const parfaite = String(c.id).startsWith("pf_");
  // 1. bonnet ↔ morphologie (les « silhouettes de rêve » ont volontairement une forte poitrine)
  if (!parfaite && CUPS[morph] && CUPS[morph].indexOf(cup) < 0) {
    const allowed = CUPS[morph];
    const dist = Math.min(...allowed.split("").map((x) => Math.abs(ORDER.indexOf(x) - ORDER.indexOf(cup))));
    if (dist >= 2) add(c, "bonnet/morpho", morph + " avec bonnet " + cup);
  }
  // 2. métier / activité ↔ morphologie
  if (SPORTY.test(text) && SPORTY_OK.indexOf(morph) < 0) add(c, "activité/morpho", (text.match(SPORTY) || [])[0] + " mais " + ph.morphologie);
  else if (DANCE.test(text) && DANCE_OK.indexOf(morph) < 0) add(c, "activité/morpho", (text.match(DANCE) || [])[0] + " mais " + ph.morphologie);
  // 3. poitrine annoncée dans le texte
  const tc = textCup(text);
  if (tc && tc !== cup) add(c, "poitrine texte", "texte bonnet " + tc + " / fiche " + cup);
  if (SMALL_BUST.test(text) && ORDER.indexOf(cup) >= 3) add(c, "poitrine texte", "texte « petite poitrine » / fiche " + cup);
  if (BIG_BUST.test(text) && ORDER.indexOf(cup) <= 1) add(c, "poitrine texte", "texte « forte poitrine » / fiche " + cup);
  // 4. silhouette annoncée dans le texte
  if (ROUND_WORDS.test(c.scenario + " " + c.title) && ["tres_mince", "mince", "elancee", "athletique", "musclee"].indexOf(morph) >= 0) add(c, "silhouette texte", (String(c.scenario + " " + c.title).match(ROUND_WORDS) || [])[0] + " / fiche " + ph.morphologie);
  if (SLIM_WORDS.test(c.scenario + " " + c.title) && ["ronde", "tres_ronde", "genereuse", "pulpeuse"].indexOf(morph) >= 0) add(c, "silhouette texte", (String(c.scenario + " " + c.title).match(SLIM_WORDS) || [])[0] + " / fiche " + ph.morphologie);
  // 5. tags ↔ fiche
  const tags = (c.tags || []).map(String);
  const tagMorphs = tags.filter((t) => MORPH_TAGS.indexOf(t) >= 0);
  if (tagMorphs.some((t) => t !== ph.morphologie)) add(c, "tags", "tag morpho " + tagMorphs.join("/") + " / fiche " + ph.morphologie);
  const tagCup = tags.map((t) => (t.match(/^bonnet ([a-j])$/i) || [])[1]).filter(Boolean).map((x) => x.toUpperCase());
  if (tagCup.some((x) => x !== cup)) add(c, "tags", "tag bonnet " + tagCup.join("/") + " / fiche " + cup);
  // 6. champ Poitrine
  if (c.Poitrine && String(c.Poitrine).replace(/\s/g, "").toUpperCase() !== String(ph.poitrine).toUpperCase()) add(c, "Poitrine", c.Poitrine + " / fiche " + ph.poitrine);
  // 7. prénom/nom ↔ origine
  {
    const N = require("./names.cjs");
    const parts = String(c.name || "").split(/\s+/);
    const oe2 = N.originKey(c.ethnicity);
    const okl = N.COMPAT[oe2] || [oe2];
    const fO = N.originsOfFirst(parts[0]), lO = parts.length > 1 ? N.originsOfLast(parts.slice(1).join(" ")) : null;
    const firstOk = N.fits(fO, okl) || (fO && fO.has("europe"));
    if (!firstOk || !N.fits(lO, okl)) add(c, "nom/origine", c.name + " (" + (c.ethnicity || "?") + ")");
  }
  const oe = originKey(c.ethnicity);
  // 8. origine ↔ prompt image
  const pe = String(ph.prompt_en || "");
  const want = { afro: /Black woman/, asie_est: /East Asian/, asie_sud: /South Asian/, mena: /North African|Middle Eastern/, latine: /Latina/, metisse: /mixed-race/, medit: /Mediterranean/, slave: /Slavic/, europe: /European woman/ }[oe];
  if (want && !want.test(pe)) add(c, "origine/prompt", (c.ethnicity || "?") + " / prompt « " + pe.split(",")[0] + " »");
}
const byType = {};
for (const i of issues) byType[i.type] = (byType[i.type] || 0) + 1;
if (process.argv.includes("--json")) { console.log(JSON.stringify(issues, null, 1)); process.exit(0); }
console.log(all.length + " fiches contrôlées, " + issues.length + " incohérences, " + new Set(issues.map((i) => i.id)).size + " personnages concernés");
console.log(byType);
for (const t of Object.keys(byType)) {
  console.log("\n== " + t);
  for (const i of issues.filter((x) => x.type === t).slice(0, 12)) console.log("  " + i.id + " · " + i.name + " : " + i.detail);
}
