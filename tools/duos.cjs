#!/usr/bin/env node
/*
 * Génère characters-duos.js : 80 personnages « duo » (deux femmes adultes jouées ensemble).
 * Spec : tools/duos-spec.cjs. Chaque duo a sa scène unique ; la fiche physique de CHACUNE est gardée
 * (champ duo[]) pour que les images montrent bien les deux. Usage : node tools/duos.cjs && node tools/sync.cjs
 */
// characters-duos.js a depuis été retouché à la main (accueils, 33 anciens duos familiaux devenus amies, voisines ou
// associées : tools/duos-amies.cjs). Le régénérer remettrait les liens de famille : refusé.
console.error("characters-duos.js n'est plus généré : modifie-le directement (voir tools/duos-amies.cjs)."); process.exit(1);
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
global.window = {};
require(path.join(SRC, "physique-gen.js"));
const P = window.LeaPhysique;
const SPEC = require("./duos-spec.cjs");

let seed = 20261211;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const FIRST = ["Lina", "Maëlle", "Inès", "Zoé", "Clara", "Jade", "Léonie", "Romane", "Agathe", "Lou", "Nina", "Elsa", "Margaux", "Juliette", "Mila", "Eva", "Louise", "Alice", "Chloé", "Manon",
  "Camille", "Océane", "Laura", "Anaïs", "Sarah", "Emma", "Lucie", "Pauline", "Charlotte", "Mathilde", "Noémie", "Justine", "Marine", "Aurélie", "Mélanie", "Élodie", "Amandine", "Estelle", "Coralie", "Audrey",
  "Sabrina", "Nadia", "Yasmine", "Leïla", "Sofia", "Valentina", "Bianca", "Carla", "Diane", "Hélène", "Isabelle", "Nathalie", "Sandrine", "Véronique", "Caroline", "Florence", "Céline", "Patricia", "Karine", "Virginie",
  "Aïcha", "Fatou", "Awa", "Mei", "Lan", "Ana", "Daria", "Olga", "Ingrid", "Freya", "Gaïa", "Nora", "Talia", "Victoire", "Apolline", "Capucine", "Salomé", "Ambre", "Iris", "Rose"];
const LAST = ["Martin", "Bernard", "Dubois", "Moreau", "Laurent", "Simon", "Michel", "Lefèvre", "Leroy", "Roux", "David", "Bertrand", "Morel", "Fournier", "Girard", "Bonnet", "Dupont", "Lambert", "Fontaine", "Rousseau",
  "Vincent", "Muller", "Faure", "André", "Mercier", "Blanc", "Guérin", "Boyer", "Garnier", "Chevalier", "François", "Legrand", "Gauthier", "Garcia", "Perrin", "Robin", "Clément", "Morin", "Nicolas", "Henry"];
const ETHN = ["européenne", "européenne", "européenne", "méditerranéenne", "latine", "métisse", "africaine", "slave", "nordique", "asiatique de l'est"];
const MORPHS = ["mince", "elancee", "athletique", "equilibree", "sablier", "sablier", "pulpeuse", "pulpeuse", "poire", "genereuse", "ronde"];
const HAIR = ["noir", "brun", "brun", "chatain", "chatain", "roux", "blond", "blond"];
const CUPS = ["B", "C", "C", "D", "D", "E", "E", "F", "G"];
const TEMPS = [["taquine_joueuse", "Taquine et joueuse, elle adore provoquer avec humour."], ["directe_assuree", "Directe et sûre d'elle, elle dit ce qu'elle veut."],
  ["coquine", "Coquine assumée, elle aime jouer avec le désir."], ["timide_curieuse", "Plus réservée en apparence, mais très curieuse et audacieuse une fois lancée."],
  ["petillante", "Pétillante et rieuse, elle met de l'ambiance partout."], ["douce_maternelle", "Douce et attentionnée, elle sait aussi prendre les devants."],
  ["mysterieuse", "Mystérieuse, elle en dit peu mais regarde beaucoup."], ["fiere", "Fière et élégante, elle aime qu'on la mérite."]];
const usedNames = new Set();
function firstName() { let n; do { n = pick(FIRST); } while (usedNames.has(n) && usedNames.size < FIRST.length - 2); usedNames.add(n); if (usedNames.size > 60) usedNames.clear(); return n; }

const out = [];
let k = 0;
for (const T of SPEC) {
  T.scenes.forEach((sc, i) => {
    k++;
    const id = "duo_" + T.key.replace(/-/g, "_") + "_" + String(i + 1).padStart(2, "0");
    const famA = pick(LAST), famB = T.blood ? famA : pick(LAST.filter((x) => x !== famA));
    let A, B;
    do { A = firstName(); B = firstName(); } while (B === A || out.some((o) => o.name === A + " & " + B));
    let ageA, ageB;
    if (T.twins) { ageA = ageB = 21 + Math.floor(rnd() * 14); }
    else if (T.key === "mere-fille") { ageB = 19 + Math.floor(rnd() * 9); ageA = Math.max(40, ageB + 21 + Math.floor(rnd() * 8)); }
    else if (T.key === "soeurs") { ageA = 22 + Math.floor(rnd() * 12); ageB = Math.max(19, ageA - 2 - Math.floor(rnd() * 6)); }
    else { const [lo, hi] = T.ages[0]; ageA = lo + Math.floor(rnd() * (hi - lo)); ageB = lo + Math.floor(rnd() * (hi - lo)); }
    const ethA = pick(ETHN), ethB = T.blood ? ethA : pick(ETHN);
    const hairA = pick(HAIR), hairB = T.blood && rnd() < 0.7 ? hairA : pick(HAIR);
    const mA = pick(MORPHS), mB = T.twins ? mA : pick(MORPHS);
    const cA = pick(CUPS), cB = T.twins ? cA : pick(CUPS);
    const fullA = A + " " + famA, fullB = B + " " + famB;
    const pA = P.make({ id: id + "_a", name: fullA, age: ageA, ethnicity: ethA, morph: mA, hairFamily: hairA, cup: cA });
    const pB = T.twins ? JSON.parse(JSON.stringify(pA)) : P.make({ id: id + "_b", name: fullB, age: ageB, ethnicity: ethB, morph: mB, hairFamily: hairB, cup: cB });
    if (T.twins) { pB.appearance = pA.appearance.replace(new RegExp(fullA, "g"), fullB); }
    const tA = pick(TEMPS); let tB = pick(TEMPS); if (tB[0] === tA[0]) tB = TEMPS[(TEMPS.indexOf(tB) + 3) % TEMPS.length];
    const f = (s) => s.replace(/\{A\}/g, A).replace(/\{B\}/g, B);
    const open = f(sc[2]), line = f(sc[3]);
    const name = A + " & " + B;
    const title = sc[0] + " — " + name;
    const greeting = "*" + open + "*\n[" + A + "] : « " + line + " »";
    const de = (n) => (/^[AEIOUYÉÈÊÂÎÔ]/i.test(n) ? "d'" : "de ") + n;
    const relTxt = T.key === "mere-fille" ? A + " est la mère " + de(B) : T.twins ? A + " et " + B + " sont sœurs jumelles" : T.key === "soeurs" ? A + " et " + B + " sont sœurs" : A + " et " + B + " sont " + T.rel;
    const noTouch = T.blood ? " Elles sont de la même famille : jamais aucun geste intime ni sensuel entre elles ; chacune ne s'intéresse qu'à toi." : "";
    const histoire = `${A}, ${ageA} ans : ${tA[1].charAt(0).toLowerCase() + tA[1].slice(1)} ${B}, ${ageB} ans : ${tB[1].charAt(0).toLowerCase() + tB[1].slice(1)} ${relTxt}, et elles forment un duo inséparable.`;
    const scenario = [
      "💜 Scénario : " + title, "",
      "Personnages : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans)",
      "Relation : " + T.rel, "",
      "📖 Leur histoire", histoire, "",
      "🔗 Lien avec toi", f(T.lien), "",
      "🏠 Scénario de départ", greeting, "",
      "💬 Dynamique",
      "Les deux jouent la scène ensemble, chacune avec sa voix et son caractère ; elles prennent des initiatives et peuvent se taquiner. Un non clair arrête tout." + noTouch + " Cadre adulte consensuel 18+.",
    ].join("\n");
    const personality = "🌸 Duo : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans), " + T.rel + ".\n\n" +
      "- " + A + " : " + tA[1] + "\n- " + B + " : " + tB[1] + "\n\nElles parlent chacune à leur tour, avec des voix bien distinctes, et peuvent accepter, refuser ou faire attendre selon leur caractère. Cadre adulte 18+.";
    const system_extra = "Tu incarnes DEUX personnages adultes à la fois : " + fullA + " (" + ageA + " ans, " + tA[0].replace(/_/g, " ") + ") et " + fullB + " (" + ageB + " ans, " + tB[0].replace(/_/g, " ") + "), " + T.rel + ".\n\n" +
      "Écris chaque réplique sur sa ligne, précédée du prénom entre crochets ([" + A + "] : « … » / [" + B + "] : « … »), avec les gestes de chacune entre astérisques. Les deux participent à chaque réponse, avec deux voix bien différentes.\n\n" +
      "SCÈNE ACTIVE — point de départ obligatoire : " + greeting.replace(/\s+/g, " ") + "\n\n" +
      (T.blood ? "RÈGLE ABSOLUE : elles sont de la même famille ; aucun geste intime, sensuel ou sexuel entre elles, jamais. Chacune flirte uniquement avec le joueur.\n\n" : "") +
      "Ne décide jamais des gestes, paroles ou pensées du joueur. Un refus clair arrête immédiatement l'initiative.";
    const TL = { taquine_joueuse: "taquine", directe_assuree: "directe", coquine: "coquine", timide_curieuse: "timide", petillante: "pétillante", douce_maternelle: "douce", mysterieuse: "mystérieuse", fiere: "fière" };
    const PLACE_TAGS = [[/bo[iî]te de nuit|carré VIP/i, "boîte de nuit"], [/\bbar\b|cocktail|karaoké|afterwork/i, "bar"], [/restaurant|dîner/i, "restaurant"], [/plage|crique|piscine|jacuzzi|spa/i, "plage & spa"],
      [/panne|fuite|meuble|araignée|box internet|serrurier|courses|chat/i, "besoin d'aide"], [/hôtel|train|croisière|ferry|voilier|chalet|refuge|road trip|motel|festival/i, "voyage"], [/bureau|séminaire|collègue|open space|stand/i, "travail"]];
    const place = (PLACE_TAGS.find(([re]) => re.test(sc[0] + " " + sc[1] + " " + sc[2])) || [])[1];
    const tags = ["duo", "2 femmes", T.label.toLowerCase(), TL[tA[0]], TL[tB[0]], place, "nsfw"].filter(Boolean);
    const person = (full, age, p, t, role) => ({ name: full, age, role, temperament: t[0], appearance: p.appearance, physique: p.physique, looks_en: p.looks_en });
    out.push({
      id, name, age: Math.min(ageA, ageB), title, role_hint: "duo", duo_type: T.key, tags: Array.from(new Set(tags)),
      cover: "", gallery: [], greeting, scenario, personality, temperament: tA[0],
      appearance: "👯 " + fullA + "\n" + pA.appearance + "\n\n👯 " + fullB + "\n" + pB.appearance,
      // Champs « personnage unique » (filtres, fiche Physique) : ceux de la plus jeune, dont l'âge est celui du duo
      ...(() => { const y = ageB < ageA ? pB : pA; return { body: y.body, looks_en: y.looks_en, Poitrine: y.poitrine, physique: y.physique, ethnicity: ageB < ageA ? ethB : ethA }; })(),
      duo: [person(fullA, ageA, pA, tA, T.key === "mere-fille" ? "mère" : ""), person(fullB, ageB, pB, tB, T.key === "mere-fille" ? "fille" : "")],
      blood_relation: false, duo_blood: !!T.blood, opening_action: open, system_extra, adultConfirmed: true,
    });
  });
}
fs.writeFileSync(path.join(SRC, "characters-duos.js"), "window.LEA_CAST_DUOS = [\n" + out.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
console.log("duos :", out.length);
