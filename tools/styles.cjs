#!/usr/bin/env node
/*
 * Catalogue « Styles » (characters-styles.js, window.LEA_CAST_STYLES) : geek, gothique, extravagante, ultra sexy.
 * 20 personnages par style et par rôle (secrétaire, collègue, voisine, amie, mère de ta compagne, femme de ton père,
 * belle-sœur, belle-fille) + 20 duos d'amies par style. Toutes adultes (23 ans et plus), aucun lien de sang.
 * Spec : tools/styles-spec.cjs. Fiche physique : physique-gen.js ; tempérament : temperaments.cjs.
 * Usage : node tools/styles.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
global.window = {};
require(path.join(SRC, "physique-gen.js"));
const P = window.LeaPhysique;
const T = require("./temperaments.cjs");
const { STYLES, ROLES } = require("./styles-spec.cjs");

let seed = 20261215;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));

// Noms déjà pris dans les autres catalogues : jamais deux personnages du même nom
const taken = new Set();
for (const f of fs.readdirSync(SRC).filter((x) => /^characters.*\.js$/.test(x) && x !== "characters-styles.js")) {
  const t = fs.readFileSync(path.join(SRC, f), "utf8");
  for (const m of t.matchAll(/"name"\s*:\s*"([^"]+)"/g)) taken.add(m[1]);
}
const FIRST = ["Alix", "Ambre", "Anaïs", "Apolline", "Ariane", "Astrid", "Aude", "Aurore", "Axelle", "Bérénice", "Blanche", "Calypso", "Capucine", "Cassandre", "Céleste", "Chiara", "Clémence", "Colombe", "Cyrielle", "Daphné",
  "Delphine", "Diane", "Eléonore", "Elsa", "Émeline", "Estelle", "Eugénie", "Ève", "Faustine", "Félicie", "Flavie", "Gabrielle", "Garance", "Gwendoline", "Hortense", "Héloïse", "Ilona", "Inès", "Iris", "Isaure",
  "Jade", "Joséphine", "Judith", "Juliette", "Kenza", "Lana", "Laure", "Léa", "Léna", "Lise", "Lou", "Louna", "Lucile", "Ludivine", "Lysandre", "Maëlys", "Maïa", "Manon", "Margaux", "Marion",
  "Mathilde", "Maud", "Mélissa", "Mila", "Morgane", "Myriam", "Nadège", "Naïs", "Nell", "Nina", "Noa", "Océane", "Olympe", "Ophélie", "Oriane", "Paloma", "Pénélope", "Perrine", "Philippine", "Rachel",
  "Raphaëlle", "Rebecca", "Romane", "Rosalie", "Sabine", "Salomé", "Sasha", "Séverine", "Sibylle", "Solène", "Soraya", "Stella", "Suzanne", "Tess", "Thaïs", "Victoire", "Violette", "Yasmina", "Zélie", "Zoé",
  "Agnès", "Albane", "Alma", "Anouk", "Bettina", "Carmen", "Cléo", "Dora", "Edith", "Elena", "Fanny", "Gaëlle", "Ingrid", "Jeanne", "Karla", "Leïla", "Livia", "Malika", "Nora", "Olga"];
const LAST = ["Arnaud", "Aubert", "Barbier", "Baron", "Benoît", "Blanchard", "Bouvier", "Brun", "Carpentier", "Charpentier", "Collet", "Colin", "Cordier", "Da Silva", "Delmas", "Deschamps", "Devaux", "Duval", "Fabre", "Ferrand",
  "Fleury", "Gaillard", "Garnier", "Gilbert", "Giraud", "Guillot", "Hamel", "Hoarau", "Hubert", "Jacob", "Joly", "Klein", "Lacroix", "Langlois", "Lebrun", "Leclerc", "Lemaire", "Leroux", "Lucas", "Maillard",
  "Marchal", "Masson", "Meunier", "Millet", "Monnier", "Noël", "Olivier", "Paris", "Perret", "Picard", "Poulain", "Prévost", "Renard", "Rey", "Riviere", "Roche", "Rolland", "Royer", "Sanchez", "Schmitt",
  "Tessier", "Thomas", "Vasseur", "Vidal", "Weber", "Valentin", "Lemoine", "Bailly", "Caron", "Hervé", "Laine", "Morvan", "Navarro", "Ollivier", "Pons", "Quentin", "Rémy", "Sauvage", "Tanguy", "Vallée"];
const ETHN = ["européenne", "européenne", "européenne", "méditerranéenne", "latine", "métisse", "africaine", "slave", "nordique", "asiatique de l'est"];
const EYES = ["bleus", "verts", "gris", "noisette", "marron", "marron", "noirs", "ambre"];
const used = new Set();
function fullName() {
  for (let n = 0; n < 5000; n++) {
    const name = pick(FIRST) + " " + pick(LAST);
    if (!taken.has(name) && !used.has(name)) { used.add(name); return name; }
  }
  throw new Error("plus de noms disponibles");
}

/** Le style dans l'apparence (images) : avant « photorealistic adult woman » et en fin de prompt manga. */
function addLook(ph, st, i) {
  const look = st.tag === "geek" && i % 5 >= 3 ? "geek chic style, casual nerdy accessories" : st.look;
  ph.looks_en = /, photorealistic adult woman/.test(ph.looks_en) ? ph.looks_en.replace(/, photorealistic adult woman/, ", " + look + ", photorealistic adult woman") : ph.looks_en + ", " + look;
  if (ph.physique && ph.physique.prompt_en) ph.physique.prompt_en += ", " + look;
  ph.appearance += "\n🎨 Style : " + (st.tag === "geek" && i % 5 >= 3 ? "style geek décontracté, accessoires de fan" : st.lookFr) + ".";
}
const sub = (s, map) => String(s).replace(/\{(\w)\}/g, (m, k) => (map[k] != null ? map[k] : m));
const temps = {};
const tUsed = new Set();

const out = [];
const styleKeys = Object.keys(STYLES);
styleKeys.forEach((sk, si) => {
  const st = STYLES[sk];
  Object.entries(ROLES).forEach(([rk, R], ri) => {
    st.acts.forEach((act, i) => {
      const id = "sty_" + sk.replace(/-/g, "_") + "_" + rk.replace(/-/g, "_") + "_" + String(i + 1).padStart(2, "0");
      const name = fullName(), first = name.split(" ")[0];
      const age = between(R.ages[0], R.ages[1]);
      const ethnicity = pick(ETHN);
      const ph = P.make({ id, name, age, ethnicity, morph: pick(st.morphs), hairFamily: pick(st.hair), eyes: pick(EYES), cup: pick(st.cups) });
      addLook(ph, st, i);
      const frame = R.frames[(i + si * 3 + ri) % R.frames.length];
      const scene = sub(act.s, { N: first });
      const depart = frame[0] + " " + scene;
      const greeting = "*" + sub(act.g, { N: first }) + "*\n« " + frame[1] + " " + act.l + " »";
      const title = act.t + " — " + name;
      const temp = st.temps[(i + ri) % st.temps.length];
      const scenario = [
        "💜 Scénario : " + title, "",
        "Personnage : " + name + ", " + age + " ans (adulte)",
        "Rôle : " + R.label,
        "Style : " + st.label + " " + st.emoji, "",
        "🔗 Lien avec toi", R.lien, "",
        "🏠 Scénario de départ", depart, "",
        "👗 Son style", "Elle est " + st.label + " jusqu'au bout des ongles : " + st.lookFr + ". Ses tenues restent dans ce style tout au long de l'histoire.", "",
        "💬 Dynamique",
        "Selon tes réponses, " + first + " peut rester, repartir, se confier ou prendre les devants — elle est lucide et libre de ses choix à chaque instant. Cadre adulte consensuel 18+. Le rôle (" + R.label.toLowerCase() + ") reste ancré tout au long de l'histoire.",
      ].join("\n");
      const c = {
        id, name, age, title, role_hint: R.hint, style: sk,
        tags: Array.from(new Set([R.tag, st.tag, "nsfw", "personnage inédit"].concat(ph.tags))),
        cover: "", gallery: [], greeting, scenario,
        personality: "", temperamentHint: temp,
        relationship_classification: R.cls, blood_relation: false, family_relation: R.cls === "familial_par_alliance",
        opening_action: sub(act.g, { N: first }),
        appearance: ph.appearance, body: ph.body, looks_en: ph.looks_en, Poitrine: ph.poitrine, physique: ph.physique,
        ethnicity, outfits: act.o, places: act.p,
        system_extra: "Tu es UNIQUEMENT " + name + ", " + age + " ans (" + R.label + "). Ton style : " + st.label + " (" + st.lookFr + ") ; tu t'habilles toujours dans ce style. Garde ce rôle et ton tempérament (" + temp + "). INTERDIT de te faire passer pour quelqu'un d'autre.",
        adultConfirmed: true,
      };
      const o = T.render(c, T.assign(c, tUsed, temps, temp));
      T.apply(c, o);
      out.push(c);
    });
  });

  // Duos d'amies (sans lien de famille), même style pour les deux
  st.acts.forEach((act, i) => {
    const id = "sty_duo_" + sk.replace(/-/g, "_") + "_" + String(i + 1).padStart(2, "0");
    const fullA = fullName(), fullB = fullName();
    const A = fullA.split(" ")[0], B = fullB.split(" ")[0];
    const ageA = between(24, 40), ageB = between(24, 40);
    const ethA = pick(ETHN), ethB = pick(ETHN);
    const pA = P.make({ id: id + "_a", name: fullA, age: ageA, ethnicity: ethA, morph: pick(st.morphs), hairFamily: pick(st.hair), eyes: pick(EYES), cup: pick(st.cups) });
    let hB = pick(st.hair); if (hB === pA.physique.hairFamily) hB = pick(st.hair);
    const pB = P.make({ id: id + "_b", name: fullB, age: ageB, ethnicity: ethB, morph: pick(st.morphs), hairFamily: hB, eyes: pick(EYES), cup: pick(st.cups) });
    addLook(pA, st, i); addLook(pB, st, i + 1);
    const tA = st.temps[i % st.temps.length], tB = st.temps[(i + 3) % st.temps.length];
    const open = sub(act.dg, { A, B });
    const greeting = "*" + open + "*\n[" + A + "] : « " + act.l + " »";
    const name = A + " & " + B;
    const title = act.t + " — " + name;
    const histoire = A + ", " + ageA + " ans, et " + B + ", " + ageB + " ans, sont deux amies " + st.label + "s inséparables, qui partagent tout — même leurs envies.";
    const scenario = [
      "💜 Scénario : " + title, "",
      "Personnages : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans)",
      "Relation : amies, sans aucun lien de famille",
      "Style : " + st.label + " " + st.emoji, "",
      "📖 Leur histoire", histoire, "",
      "🔗 Lien avec toi", "Deux amies que tu connais bien, deux femmes adultes libres et joueuses, chacune avec son caractère.", "",
      "🏠 Scénario de départ", open + ". " + A + " a eu l'idée de « " + act.t.toLowerCase() + " », et " + B + " a tout de suite suivi ; elles t'ont choisi pour partager la soirée.", "",
      "👗 Leur style", st.lookFr + " — toutes les deux, chacune à sa façon.", "",
      "💬 Dynamique",
      "Les deux jouent la scène ensemble, chacune avec sa voix et son caractère ; elles prennent des initiatives et peuvent se taquiner. Un non clair arrête tout. Cadre adulte consensuel 18+.",
    ].join("\n");
    const lbl = (k) => (T.A[k] ? T.A[k].label : k.replace(/_/g, " "));
    const system_extra = "Tu incarnes DEUX personnages adultes à la fois : " + fullA + " (" + ageA + " ans, " + lbl(tA) + ") et " + fullB + " (" + ageB + " ans, " + lbl(tB) + "), deux amies de style " + st.label + ".\n\n" +
      "Écris chaque réplique sur sa ligne, précédée du prénom entre crochets ([" + A + "] : « … » / [" + B + "] : « … »), avec les gestes de chacune entre astérisques. Les deux participent à chaque réponse, avec deux voix bien différentes.\n\n" +
      "SCÈNE ACTIVE — point de départ obligatoire : " + greeting.replace(/\s+/g, " ") + "\n\n" +
      "Ne décide jamais des gestes, paroles ou pensées du joueur. Un refus clair arrête immédiatement l'initiative.";
    const young = ageB < ageA ? pB : pA;
    out.push({
      id, name, age: Math.min(ageA, ageB), title, role_hint: "duo", duo_type: "amies", style: sk,
      tags: ["duo", "2 femmes", "amies", st.tag, "nsfw"], cover: "", gallery: [], greeting, scenario,
      personality: "🌸 Duo : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans), amies " + st.label + "s.\n\n- " + A + " : " + lbl(tA) + "\n- " + B + " : " + lbl(tB) +
        "\n\nElles parlent chacune à leur tour, avec des voix bien distinctes, et peuvent accepter, refuser ou faire attendre selon leur caractère. Cadre adulte 18+.",
      temperament: tA,
      appearance: "👯 " + fullA + "\n" + pA.appearance + "\n\n👯 " + fullB + "\n" + pB.appearance,
      body: young.body, looks_en: young.looks_en, Poitrine: young.poitrine, physique: young.physique, ethnicity: ageB < ageA ? ethB : ethA,
      outfits: act.o, places: act.p,
      duo: [
        { name: fullA, age: ageA, role: "", temperament: tA, appearance: pA.appearance, physique: pA.physique, looks_en: pA.looks_en },
        { name: fullB, age: ageB, role: "", temperament: tB, appearance: pB.appearance, physique: pB.physique, looks_en: pB.looks_en },
      ],
      blood_relation: false, duo_blood: false, opening_action: open, system_extra, adultConfirmed: true,
    });
  });
});

// Contrôles : adultes, aucun doublon d'identifiant, de titre, de scénario ou d'accueil
const seen = { id: new Set(), title: new Set(), scenario: new Set(), greeting: new Set() };
for (const c of out) {
  if (!(c.age >= 23)) throw new Error("âge < 23 : " + c.id);
  for (const k of Object.keys(seen)) { if (seen[k].has(c[k])) throw new Error(k + " en double : " + c.id); seen[k].add(c[k]); }
  if (/\b(?:lycée|collège|ado|adolescente|écolière|mineure)\b/i.test(c.scenario + c.greeting)) throw new Error("vocabulaire interdit : " + c.id);
}
fs.writeFileSync(path.join(SRC, "characters-styles.js"), "window.LEA_CAST_STYLES = [\n" + out.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
const by = {};
out.forEach((c) => { const k = c.style + "/" + c.role_hint; by[k] = (by[k] || 0) + 1; });
console.log("styles :", out.length, "personnages");
console.log(Object.entries(by).map(([k, n]) => k + " " + n).join(" · "));
