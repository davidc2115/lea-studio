#!/usr/bin/env node
/*
 * Catalogue « Rencontres » (characters-rosy.js, window.LEA_CAST_ROSY) : personnages originaux — famille recomposée,
 * voisine / ex / collègue / commerçante, fêtes et costumes, rencontres dramatiques. Toutes adultes (23 ans et plus),
 * aucun lien de sang. Spec : tools/rosy-spec.cjs. Fiche physique : physique-gen.js ; tempérament : temperaments.cjs.
 * Usage : node tools/rosy.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
global.window = {};
require(path.join(SRC, "physique-gen.js"));
const P = window.LeaPhysique;
const T = require("./temperaments.cjs");
const { ROLES, S } = require("./rosy-spec.cjs");

let seed = 20261223;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
const taken = new Set();
for (const f of fs.readdirSync(SRC).filter((x) => /^characters.*\.js$/.test(x) && x !== "characters-rosy.js")) {
  const t = fs.readFileSync(path.join(SRC, f), "utf8");
  for (const m of t.matchAll(/"name"\s*:\s*"([^"]+)"/g)) taken.add(m[1]);
}
const FIRST = ["Ambre", "Anaëlle", "Aurélia", "Bianca", "Capucine", "Célia", "Charlie", "Clara", "Daphné", "Eden", "Elisa", "Eloïse", "Emma", "Enora", "Esther", "Eva", "Fanny", "Flora", "Gaïa", "Gwen",
  "Hanna", "Ines", "Isée", "Jasmine", "Johanna", "Julia", "Kelly", "Lara", "Leane", "Léonie", "Lila", "Lina", "Lisa", "Lola", "Luna", "Maddie", "Maëva", "Maya", "Melina", "Mia",
  "Nadia", "Naomi", "Nina", "Noémie", "Olivia", "Ornella", "Pauline", "Prune", "Rose", "Sara", "Selma", "Sienna", "Sofia", "Tania", "Tessa", "Valentine", "Vanessa", "Vera", "Yaël", "Zoé",
  "Alicia", "Amandine", "Andréa", "Aurore", "Bérangère", "Camille", "Carla", "Cassie", "Chloé", "Coralie", "Diane", "Elena", "Estelle", "Fiona", "Giulia", "Hélia", "Irène", "Jade", "Joy", "Kim",
  "Laetitia", "Léa", "Louise", "Lucie", "Margot", "Marine", "Mélanie", "Mona", "Nathalie", "Océane", "Romy", "Sabrina", "Sandra", "Sixtine", "Sonia", "Stéphanie", "Valérie", "Victoria", "Virginie", "Wendy"];
const LAST = ["Aubry", "Bastide", "Belmont", "Besson", "Bonnet", "Briand", "Carré", "Castel", "Chevalier", "Clément", "Delorme", "Desmarais", "Dumas", "Ferrand", "Fontaine", "Gautier", "Germain", "Granger", "Guérin", "Hardy",
  "Jourdan", "Lambert", "Laurent", "Leblanc", "Lefèvre", "Lenoir", "Marchand", "Martel", "Mercier", "Michaud", "Morin", "Moulin", "Nicolas", "Perrin", "Petit", "Pinel", "Rousseau", "Roux", "Sorel", "Toussaint",
  "Vernet", "Vial", "Voisin", "Weiss", "Lemercier", "Daumier", "Ravel", "Saint-Clair", "Valois", "Dorval"];
const ETHN = ["européenne", "européenne", "européenne", "méditerranéenne", "latine", "métisse", "africaine", "slave", "nordique", "asiatique de l'est", "maghrébine"];
const EYES = ["bleus", "verts", "gris", "noisette", "marron", "marron", "noirs", "ambre"];
const used = new Set();
function fullName() {
  for (let n = 0; n < 5000; n++) { const name = pick(FIRST) + " " + pick(LAST); if (!taken.has(name) && !used.has(name)) { used.add(name); return name; } }
  throw new Error("plus de noms disponibles");
}
const sub = (s, N) => String(s).replace(/\{N\}/g, N);
const out = [], temps = {}, tUsed = new Set();
S.forEach((x, i) => {
  const R = ROLES[x.r];
  const id = "rosy_" + x.r.replace(/-/g, "_") + "_" + String(i + 1).padStart(3, "0");
  const name = fullName(), first = name.split(" ")[0];
  const age = between(x.a[0], x.a[1]);
  const ethnicity = x.eth || pick(ETHN);
  const ph = P.make({ id, name, age, ethnicity, morph: x.m || pick(["mince", "elancee", "equilibree", "sablier", "pulpeuse", "genereuse"]), hairFamily: x.hair || pick(["brun", "chatain", "noir", "blond", "roux"]), eyes: pick(EYES), cup: x.cup || pick(["B", "C", "D", "E"]) });
  const title = x.t + " — " + name;
  const greeting = "*" + sub(x.g, first) + "*\n« " + sub(x.l, first) + " »";
  const scenario = [
    "💜 Scénario : " + title, "",
    "Personnage : " + name + ", " + age + " ans (adulte)",
    "Rôle : " + R.label, "",
    "📖 Son histoire", sub(x.h, first), "",
    "🔗 Lien avec toi", R.lien, "",
    "🏠 Scénario de départ", sub(x.s, first), "",
    "💬 Dynamique",
    "Tu peux rester léger, dire la vérité ou lui demander ce qu'elle veut vraiment. " + first + " réagit selon son caractère : elle peut se confier, te taquiner, hésiter ou prendre les devants — rien n'arrive sans votre accord à tous les deux, et chacun peut faire machine arrière. Cadre adulte consensuel 18+.",
  ].join("\n");
  const c = {
    id, name, age, title, role_hint: R.hint, catalogue: "rencontres",
    tags: Array.from(new Set([R.tag, "nsfw", "personnage inédit", "rencontres"].concat(ph.tags))),
    cover: "", gallery: [], greeting, scenario,
    personality: "", temperamentHint: x.tp,
    relationship_classification: R.cls, blood_relation: false, family_relation: R.cls === "familial_par_alliance",
    opening_action: sub(x.g, first),
    appearance: ph.appearance, body: ph.body, looks_en: ph.looks_en, Poitrine: ph.poitrine, physique: ph.physique,
    ethnicity, outfits: x.o, places: x.p,
    system_extra: "Tu es UNIQUEMENT " + name + ", " + age + " ans (" + R.label + "). " + R.lien + " Garde ce rôle, ton histoire (" + sub(x.h, first).replace(/\s+/g, " ") + ") et ton tempérament. " +
      "SCÈNE DE DÉPART : " + sub(x.s, first).replace(/\s+/g, " ") + " Ne décide jamais des gestes, paroles ou pensées du joueur ; un refus clair arrête immédiatement l'initiative.",
    adultConfirmed: true,
  };
  const o = T.render(c, T.assign(c, tUsed, temps, x.tp));
  T.apply(c, o);
  out.push(c);
});
const seen = { id: new Set(), title: new Set(), scenario: new Set(), greeting: new Set() };
for (const c of out) {
  if (!(c.age >= 23)) throw new Error("âge < 23 : " + c.id);
  for (const k of Object.keys(seen)) { if (seen[k].has(c[k])) throw new Error(k + " en double : " + c.id); seen[k].add(c[k]); }
  if (/\b(?:lycée|collège|ado|adolescente|écolière|mineure|kidnapp)\b/i.test(c.scenario + c.greeting)) throw new Error("vocabulaire interdit : " + c.id);
}
fs.writeFileSync(path.join(SRC, "characters-rosy.js"), "window.LEA_CAST_ROSY = [\n" + out.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
console.log("characters-rosy.js :", out.length, "personnages");
