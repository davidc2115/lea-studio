#!/usr/bin/env node
/*
 * Corrige les incohérences relevées par tools/audit.cjs (sauf Léa Moreau) :
 *  1. Activité incompatible avec la silhouette (boxeuse « sablier », danseuse « ronde »…)
 *     → silhouette athlétique / élancée (fiches sans photo uniquement : la photo fait foi).
 *  2. Bonnet très éloigné de la silhouette (bonnet H sur « silhouette naturelle »…)
 *     → silhouette qui porte ce bonnet (sablier / pulpeuse / généreuse) ; le bonnet annoncé est gardé.
 *  3. Origine nord-africaine rendue « Black woman » (bug corrigé dans physique.cjs) → fiche refaite.
 *  4. Prénom / nom incompatibles avec l'origine (« Ling Traore, européenne ») → prénom et/ou nom
 *     remplacés par un nom cohérent, partout dans la fiche (scénario, accueil, caractère…).
 * Usage : node tools/coherence.cjs   (puis node tools/temperaments.cjs ? non : les tempéraments
 *         sont gardés, seuls les noms y sont remplacés) puis node tools/sync.cjs
 */
const fs = require("fs");
const path = require("path");
const DIR = path.join(__dirname, "../android/app/src/main/assets/www");
global.window = {};
require(path.join(DIR, "physique-gen.js"));
const P = global.window.LeaPhysique;

function hash(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function readCatalog(fp) {
  const t = fs.readFileSync(fp, "utf8");
  const m = t.match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
  return { head: m[1], arr: JSON.parse(m[2]) };
}

const { POOLS, COMPAT, originKey, originsOfFirst, originsOfLast, fits, norm } = require("./names.cjs");

// ---------- Silhouette ----------
const CUPS = { tres_mince: "AB", mince: "ABC", elancee: "ABC", athletique: "BCD", musclee: "BCD", equilibree: "BCD",
  sablier: "DEF", pulpeuse: "DEFG", poire: "ABC", genereuse: "EFGH", ronde: "CDEF", tres_ronde: "EFGHIJ", compacte: "CDE" };
const ORDER = "ABCDEFGHIJ";
const SPORTY = /\b(boxe|boxeuse|coach sportive|coach de|crossfit|fitness|musculation|haltéro|culturiste|marathon|triathl|nageuse|natation|athlète|prof de sport|professeure de sport|salle de sport|personal trainer|kickboxing|mma|judo|karaté|escalade|cycliste)\b/i;
const DANCE = /\b(danseuse|ballerine|danse classique|pole dance|yoga|pilates|gymnaste|mannequin|top model)\b/i;
const SPORTY_OK = ["athletique", "musclee", "elancee", "mince", "tres_mince"];
const DANCE_OK = ["elancee", "mince", "tres_mince", "athletique", "sablier"];
const cupDist = (morph, cup) => Math.min(...CUPS[morph].split("").map((x) => Math.abs(ORDER.indexOf(x) - ORDER.indexOf(cup))));
const HAIR_TAG = { "blonde": "blond", "brune": "brun", "châtaine": "chatain", "rousse": "roux", "cheveux noirs": "noir", "cheveux argentés": "gris" };
function eyesKey(y) {
  const t = norm(y);
  if (/^bleu/.test(t)) return "bleus"; if (/^vert/.test(t)) return "verts"; if (/^gris/.test(t)) return "gris";
  if (/^noisette/.test(t)) return "noisette"; if (/^(marron|brun)/.test(t)) return "marron"; if (/noir/.test(t)) return "noirs";
  if (/^ambre/.test(t)) return "ambre"; return "";
}
function lengthIdx(hair) {
  const L = P.lengths.map((l) => l.label);
  const i = L.findIndex((l) => String(hair || "").indexOf(l) >= 0);
  return i >= 0 ? i : null;
}

// ---------- Personnages avec photo : silhouette et bonnet relus sur la photo (contrôle visuel) ----------
// L'ancienne fiche annonçait souvent un bonnet H quelle que soit la photo.
const PHOTO_FIX = {
  ines: ["equilibree", "C"], sofia: ["sablier", "G"], chloe: ["mince", "B"], nina: ["sablier", "F"], camila: ["sablier", "F"],
  zoe: ["sablier", "E"], marine: ["athletique", "C"], thea: ["mince", "B"], noemie: ["equilibree", "C"], daria: ["sablier", "G"],
  maya: ["mince", "B"], valeria: ["genereuse", "G"], claire_bm: ["sablier", "F"], ingrid: ["equilibree", "C"], diane: ["sablier", "F"],
  sylvie: ["mince", "B"], lena_bm: ["equilibree", "D"], hannah: ["sablier", "F"], elise_bm: ["sablier", "E"], beatrice: ["equilibree", "D"],
  giulia: ["sablier", "F"], emma_bs: ["mince", "B"], chloe_bs: ["sablier", "G"], sara: ["sablier", "F"], ines_bs: ["sablier", "E"],
  aisha_bs: ["pulpeuse", "F"], camille_bs: ["sablier", "F"], bruna_bs: ["sablier", "E"], luna: ["equilibree", "D"],
  marine_bs: ["athletique", "C"], daria_bs: ["sablier", "G"], victoria: ["mince", "C"], lina_bs: ["mince", "B"], noemie_bs: ["mince", "C"],
};
const fileExists = (p) => /^https?:/.test(p) || fs.existsSync(path.join(DIR, p));

// ---------- Remplacement de nom dans les textes ----------
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function replaceName(text, oldFull, newFull, oldFirst, newFirst) {
  let t = String(text || "");
  if (!t) return t;
  t = t.replace(new RegExp(esc(oldFull), "g"), newFull);
  if (oldFirst !== newFirst) t = t.replace(new RegExp("(^|[^\\p{L}])" + esc(oldFirst) + "(?=[^\\p{L}]|$)", "gu"), "$1" + newFirst);
  return t;
}
const TEXT_FIELDS = ["title", "scenario", "greeting", "personality", "reactions", "system_extra", "appearance", "description", "sourceScenario"];

// ---------- Main ----------
const files = fs.readdirSync(DIR).filter((f) => /^characters.*\.js$/.test(f));
const cats = files.map((f) => ({ f, cat: readCatalog(path.join(DIR, f)) }));
const firstSeen = new Map();
for (const { cat } of cats) for (const c of cat.arr) if (!firstSeen.has(String(c.id))) firstSeen.set(String(c.id), c);
const usedNames = new Set([...firstSeen.values()].map((c) => norm(c.name)));
const plan = new Map(); // id → { physique options?, rename? }
const report = { activite: [], bonnet: [], origine: [], nom: [] };

for (const c of firstSeen.values()) {
  if (String(c.id) === "lea" || !c.physique) continue;
  const ph = c.physique;
  const text = [c.title, c.scenario, c.greeting, c.personality].join(" \n ");
  const parfaite = String(c.id).startsWith("pf_");
  let morph = ph.morph, cup = String(ph.bonnet || "").toUpperCase();
  let rebuild = false;
  // Images introuvables (absentes de l'appli) : on les retire, la fiche redevient « sans photo »
  const imgs = [c.cover].concat(c.gallery || []).filter(Boolean);
  const dropImages = imgs.length > 0 && imgs.every((p) => !fileExists(p));
  if (dropImages) report.images = (report.images || []).concat([c.name + " : " + imgs.length + " image(s) introuvable(s) retirée(s)"]);
  const hasPhoto = ph.photo && !dropImages;
  if (PHOTO_FIX[c.id] && hasPhoto) {
    const [m2, c2] = PHOTO_FIX[c.id];
    if (m2 !== morph || c2 !== cup) {
      report.photo = (report.photo || []).concat([c.name + " : " + ph.morphologie + " " + cup + " → " + P.morphs.find((m) => m.key === m2).label + " " + c2 + " (d'après la photo)"]);
      morph = m2; cup = c2; rebuild = true;
    }
  }
  if (!hasPhoto) {
    if (SPORTY.test(text) && SPORTY_OK.indexOf(morph) < 0) {
      report.activite.push(c.name + " : " + (text.match(SPORTY) || [])[0] + " — " + ph.morphologie + " → athlétique");
      morph = "athletique"; rebuild = true;
    } else if (DANCE.test(text) && DANCE_OK.indexOf(morph) < 0) {
      report.activite.push(c.name + " : " + (text.match(DANCE) || [])[0] + " — " + ph.morphologie + " → élancée");
      morph = "elancee"; rebuild = true;
    }
    if (rebuild && !parfaite && cupDist(morph, cup) >= 2) {
      // Poitrine ramenée à ce que porte la nouvelle silhouette (au plus un bonnet au-dessus)
      const top = CUPS[morph].slice(-1);
      cup = ORDER[Math.min(ORDER.indexOf(cup), ORDER.indexOf(top) + 1)];
    } else if (rebuild && parfaite) {
      cup = cup; // les « silhouettes de rêve » gardent leur forte poitrine
    }
    if (!rebuild && !parfaite && cupDist(morph, cup) >= 2 && (SPORTY.test(text) || DANCE.test(text))) {
      // Sportive / danseuse : on garde la silhouette, c'est la poitrine qui est ramenée à une taille plausible
      const top = CUPS[morph].slice(-1);
      report.bonnet.push(c.name + " : " + ph.morphologie + " + bonnet " + cup + " → bonnet " + ORDER[ORDER.indexOf(top) + 1]);
      cup = ORDER[ORDER.indexOf(top) + 1]; rebuild = true;
    }
    if (!rebuild && !parfaite && cupDist(morph, cup) >= 2) {
      const ci = ORDER.indexOf(cup);
      const to = ci >= 6 ? "genereuse" : ci >= 5 ? "pulpeuse" : ci >= 3 ? "sablier" : ci <= 1 ? "mince" : "equilibree";
      report.bonnet.push(c.name + " : " + ph.morphologie + " + bonnet " + cup + " → " + P.morphs.find((m) => m.key === to).label);
      morph = to; rebuild = true;
    }
  }
  const oe = originKey(c.ethnicity);
  if (oe === "mena" && /Black woman/.test(String(ph.prompt_en || ""))) {
    report.origine.push(c.name + " : " + c.ethnicity + " rendue « Black woman » → corrigé");
    rebuild = true;
  }
  // Nom
  const parts = String(c.name || "").trim().split(/\s+/);
  const first = parts[0], last = parts.slice(1).join(" ");
  const ok = COMPAT[oe] || [oe];
  const fO = originsOfFirst(first), lO = last ? originsOfLast(last) : null;
  let newFirst = first, newLast = last;
  const pool = POOLS[oe === "metisse" ? "europe" : oe] || POOLS.europe;
  const r = hash("nom:" + c.id);
  // Prénom : un prénom français/européen va avec toutes les origines (Françaises d'origines diverses) ;
  // seul un prénom très marqué d'une autre origine est remplacé (ex. « Ling » pour une Européenne).
  const firstOk = fits(fO, ok) || (fO && fO.has("europe"));
  if (!firstOk) newFirst = pool.first[r % pool.first.length];
  if (last && !fits(lO, ok)) newLast = pool.last[(r >>> 8) % pool.last.length];
  // Prénom et nom d'origines incompatibles entre elles (hors métisse)
  if (oe !== "metisse" && fO && lO && !fO.has("europe") && ![...fO].some((o) => [...lO].some((x) => (COMPAT[o] || []).indexOf(x) >= 0)) && newFirst === first && newLast === last) {
    newLast = pool.last[(r >>> 8) % pool.last.length];
  }
  let rename = null;
  if (newFirst !== first || newLast !== last) {
    let full = (newFirst + " " + newLast).trim();
    let k = 0;
    while (usedNames.has(norm(full)) && k < 60) { k++; newLast = pool.last[((r >>> 8) + k) % pool.last.length]; full = (newFirst + " " + newLast).trim(); }
    usedNames.add(norm(full));
    rename = { oldFull: c.name, newFull: full, oldFirst: first, newFirst };
    report.nom.push(c.name + " (" + (c.ethnicity || "?") + ") → " + full);
  }
  if (rebuild || rename || dropImages) {
    const tagHair = (c.tags || []).map((t) => HAIR_TAG[t]).find(Boolean) || "";
    plan.set(String(c.id), { rebuild, morph, cup, hair: tagHair, eyes: eyesKey(ph.yeux), length: lengthIdx(ph.cheveux), rename, dropImages, hasPhoto });
  }
}

for (const { f, cat } of cats) {
  let changed = 0;
  for (const c of cat.arr) {
    const pl = plan.get(String(c.id));
    if (!pl) continue;
    if (pl.rename) {
      const { oldFull, newFull, oldFirst, newFirst } = pl.rename;
      for (const k of TEXT_FIELDS) if (typeof c[k] === "string") c[k] = replaceName(c[k], oldFull, newFull, oldFirst, newFirst);
      c.name = newFull;
    }
    if (pl.dropImages) { c.cover = ""; c.gallery = []; }
    if (pl.rebuild) {
      const out = P.make({ id: c.id, name: c.name, age: c.age, ethnicity: c.ethnicity, morph: pl.morph, cup: pl.cup,
        hairFamily: pl.hair || undefined, eyes: pl.eyes || undefined, length: pl.length, tags: c.tags });
      c.appearance = out.appearance; c.body = out.body; c.looks_en = out.looks_en; c.Poitrine = out.poitrine;
      if ("poitrine" in c) c.poitrine = out.poitrine;
      c.tags = out.tags; c.physique = out.physique;
      c.physique.photo = !!pl.hasPhoto;
    }
    changed++;
  }
  fs.writeFileSync(path.join(DIR, f), cat.head + JSON.stringify(cat.arr) + ";\n");
  if (changed) console.log(f + " : " + changed + " fiches corrigées");
}
for (const [k, v] of Object.entries(report)) {
  console.log("\n== " + k + " (" + v.length + ")");
  v.slice(0, 15).forEach((x) => console.log("  " + x));
}
fs.writeFileSync(path.join(__dirname, "coherence-report.json"), JSON.stringify(report, null, 1));
