#!/usr/bin/env node
/*
 * Réécrit les 30 duos « de la même famille » (jumelles, sœurs, mère & fille) en duos SANS lien de parenté :
 * jumelles → meilleures amies, sœurs → colocataires, mère & fille → voisines. Seuls les TEXTES changent (titre,
 * scène d'ouverture, scénario, personnalité, consignes du modèle, nom de famille de la seconde, tags) : identifiant,
 * photos, galerie, physique et âges sont conservés. Les autres duos ne sont pas touchés.
 * Usage : node tools/duos-sans-famille.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
const FILE = path.join(SRC, "characters-duos.js");
const SPEC = require("./duos-spec.cjs");

global.window = {};
eval(fs.readFileSync(FILE, "utf8").replace(/^window\./, "global.window."));
const duos = window.LEA_CAST_DUOS;

const TARGET = { jumelles: "amies", soeurs: "colocs", "mere-fille": "voisines" };
const TEMPS = { taquine_joueuse: "Taquine et joueuse, elle adore provoquer avec humour.", directe_assuree: "Directe et sûre d'elle, elle dit ce qu'elle veut.",
  coquine: "Coquine assumée, elle aime jouer avec le désir.", timide_curieuse: "Plus réservée en apparence, mais très curieuse et audacieuse une fois lancée.",
  petillante: "Pétillante et rieuse, elle met de l'ambiance partout.", douce_maternelle: "Douce et attentionnée, elle sait aussi prendre les devants.",
  mysterieuse: "Mystérieuse, elle en dit peu mais regarde beaucoup.", fiere: "Fière et élégante, elle aime qu'on la mérite." };
const TL = { taquine_joueuse: "taquine", directe_assuree: "directe", coquine: "coquine", timide_curieuse: "timide", petillante: "pétillante", douce_maternelle: "douce", mysterieuse: "mystérieuse", fiere: "fière" };
const LAST = ["Garnier", "Rousseau", "Blanc", "Guérin", "Legrand", "Gauthier", "Robin", "Morin", "André", "Vincent", "Roux", "Morel", "Simon", "Dubois", "Bernard", "Moreau", "Fontaine", "Faure", "Perrin", "Mercier"];
const PLACE_TAGS = [[/bo[iî]te de nuit|carré VIP/i, "boîte de nuit"], [/\bbar\b|cocktail|karaoké|afterwork/i, "bar"], [/restaurant|dîner/i, "restaurant"], [/plage|crique|piscine|jacuzzi|spa/i, "plage & spa"],
  [/panne|fuite|meuble|araignée|box internet|serrurier|courses|chat/i, "besoin d'aide"], [/hôtel|train|croisière|ferry|voilier|chalet|refuge|road trip|motel|festival/i, "voyage"], [/bureau|séminaire|collègue|open space|stand/i, "travail"]];

let changed = 0;
for (const d of duos) {
  if (!d.duo_blood && !/^(jumelles|soeurs|mere-fille)$/.test(String(d.duo_type || ""))) continue;
  const T = SPEC.find((t) => t.key === TARGET[d.duo_type]);
  if (!T) throw new Error("type inconnu : " + d.duo_type);
  const idx = (parseInt(String(d.id).match(/(\d+)$/)[1], 10) - 1) % T.scenes.length;
  const sc = T.scenes[idx];
  const [pa, pb] = d.duo;
  const A = pa.name.split(" ")[0], B = pb.name.split(" ")[0];
  const famA = pa.name.split(" ").slice(1).join(" ");
  const oldFullB = pb.name;
  const famB = (() => { const l = LAST.filter((x) => x !== famA); return l[(parseInt(String(d.id).match(/(\d+)$/)[1], 10) * 7 + d.duo_type.length) % l.length]; })();
  const fullA = pa.name, fullB = B + " " + famB;
  const ageA = pa.age, ageB = pb.age;
  const tA = [pa.temperament, TEMPS[pa.temperament] || "Elle a du caractère."], tB = [pb.temperament, TEMPS[pb.temperament] || "Elle a du caractère."];
  const f = (s) => s.replace(/\{A\}/g, A).replace(/\{B\}/g, B);
  const open = f(sc[2]), line = f(sc[3]);
  const name = A + " & " + B;
  const title = sc[0] + " — " + name;
  const greeting = "*" + open + "*\n[" + A + "] : « " + line + " »";
  const relTxt = A + " et " + B + " sont " + T.rel;
  const histoire = `${A}, ${ageA} ans : ${tA[1].charAt(0).toLowerCase() + tA[1].slice(1)} ${B}, ${ageB} ans : ${tB[1].charAt(0).toLowerCase() + tB[1].slice(1)} ${relTxt}, sans aucun lien de parenté, et elles forment un duo inséparable.`;
  const scenario = [
    "💜 Scénario : " + title, "",
    "Personnages : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans)",
    "Relation : " + T.rel + " (aucun lien de parenté)", "",
    "📖 Leur histoire", histoire, "",
    "🔗 Lien avec toi", f(T.lien), "",
    "🏠 Scénario de départ", greeting, "",
    "💬 Dynamique",
    "Les deux jouent la scène ensemble, chacune avec sa voix et son caractère ; elles prennent des initiatives et peuvent se taquiner. Un non clair arrête tout. Cadre adulte consensuel 18+.",
  ].join("\n");
  const personality = "🌸 Duo : " + fullA + " (" + ageA + " ans) et " + fullB + " (" + ageB + " ans), " + T.rel + ", sans lien de parenté.\n\n" +
    "- " + A + " : " + tA[1] + "\n- " + B + " : " + tB[1] + "\n\nElles parlent chacune à leur tour, avec des voix bien distinctes, et peuvent accepter, refuser ou faire attendre selon leur caractère. Cadre adulte 18+.";
  const system_extra = "Tu incarnes DEUX personnages adultes à la fois : " + fullA + " (" + ageA + " ans, " + String(tA[0]).replace(/_/g, " ") + ") et " + fullB + " (" + ageB + " ans, " + String(tB[0]).replace(/_/g, " ") + "), " + T.rel + ". Elles n'ont AUCUN lien de parenté : jamais « ma sœur », « ma mère », « ma fille », « jumelle » ni « famille » entre elles.\n\n" +
    "Écris chaque réplique sur sa ligne, précédée du prénom entre crochets ([" + A + "] : « … » / [" + B + "] : « … »), avec les gestes de chacune entre astérisques. Les deux participent à chaque réponse, avec deux voix bien différentes.\n\n" +
    "SCÈNE ACTIVE — point de départ obligatoire : " + greeting.replace(/\s+/g, " ") + "\n\n" +
    "Ne décide jamais des gestes, paroles ou pensées du joueur. Un refus clair arrête immédiatement l'initiative.";
  const place = (PLACE_TAGS.find(([re]) => re.test(sc[0] + " " + sc[1] + " " + sc[2])) || [])[1];
  // Fiche de la seconde : son nouveau nom de famille partout (les jumelles avaient une fiche copiée de la première)
  const swapName = (t) => String(t || "").split(oldFullB).join(fullB);
  Object.assign(pb, { name: fullB, role: "", appearance: swapName(pb.appearance) });
  pa.role = "";
  Object.assign(d, {
    name, title, duo_type: T.key, greeting, scenario, personality, system_extra, opening_action: open,
    tags: Array.from(new Set(["duo", "2 femmes", T.label.toLowerCase(), TL[tA[0]], TL[tB[0]], place, "nsfw"].filter(Boolean))),
    appearance: "👯 " + fullA + "\n" + pa.appearance + "\n\n👯 " + fullB + "\n" + pb.appearance,
    blood_relation: false, duo_blood: false,
  });
  changed++;
}
fs.writeFileSync(FILE, "window.LEA_CAST_DUOS = [\n" + duos.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
console.log("duos réécrits sans lien de parenté :", changed);
