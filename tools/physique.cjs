#!/usr/bin/env node
/*
 * Génère une fiche physique structurée et unique pour chaque personnage du cast
 * (sauf Léa Moreau), puis réécrit à partir d'elle : appearance (FR, profil),
 * body / looks_en (EN, prompts image), Poitrine et tags de morphologie / cheveux.
 *
 * À lancer sur les catalogues d'origine (avant fiche physique) : le script lit
 * les anciennes fiches pour les persos photo et les couleurs de cheveux.
 * Usage : node tools/physique.cjs <dossier www> [<dossier www> ...]
 *
 * - Personnages avec photos (cover/gallery) : morphologie, poitrine, cheveux,
 *   yeux, peau et origine sont repris de la fiche existante (cohérence photo).
 * - Les autres : morphologie redistribuée sur 13 types, attributs tirés au sort
 *   (graine = id, donc reproductible) jusqu'à obtenir une combinaison unique.
 */
const fs = require("fs");
const path = require("path");

const FILES = ["characters.js", "characters-extra.js", "characters-new.js", "characters-special.js",
  "characters-direct.js", "characters-cups.js", "characters-collegues.js", "characters-taquin.js"];
const PROTECTED = new Set(["lea"]);

// ---------- RNG reproductible ----------
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, list) => list[Math.floor(r() * list.length)];

// ---------- Morphologies ----------
// cups : bonnets possibles ; band : tours de dos ; h : taille en cm [min,max]
const MORPHS = {
  tres_mince: {
    label: "très mince", tag: "très mince", cups: ["A", "A", "B"], band: [80, 85], h: [160, 176],
    en: "(very slender lean adult body:1.35), narrow shoulders, slim narrow hips, long slender legs, flat stomach, healthy adult woman",
    neg: "curvy, chubby, plus-size, thick thighs, muscular, big breasts, emaciated, sickly",
    sil: ["Silhouette très fine et longiligne, ossature légère, taille marquée sans courbes appuyées.",
      "Corps très mince, épaules étroites et clavicules saillantes, allure légère et nerveuse.",
      "Silhouette fine comme un fil, ventre plat, bras minces, démarche aérienne."],
    hips: ["Hanches étroites, fesses petites et hautes.", "Bassin fin, fesses discrètes et fermes."],
    legs: ["Jambes longues et très fines, chevilles délicates.", "Jambes fines et droites, genoux saillants."],
  },
  mince: {
    label: "mince", tag: "mince", cups: ["A", "B", "B", "C"], band: [80, 85, 85], h: [156, 174],
    en: "(slim slender body:1.3), narrow waist, slim hips, toned slim arms, flat stomach",
    neg: "chubby, plus-size, fat, thick thighs, bodybuilder",
    sil: ["Silhouette mince et harmonieuse, taille fine, ventre plat.",
      "Corps mince aux proportions équilibrées, épaules fines, allure souple.",
      "Mince et gracieuse, taille fine qui souligne une ligne élégante."],
    hips: ["Hanches fines, fesses rondes et fermes.", "Hanches légèrement dessinées, fesses hautes."],
    legs: ["Jambes fines et galbées.", "Jambes minces, mollets fins, chevilles délicates."],
  },
  elancee: {
    label: "élancée", tag: "élancée", cups: ["A", "B", "C"], band: [80, 85], h: [174, 186],
    en: "(tall willowy slim woman:1.3), very long legs, model proportions, long neck, slim waist",
    neg: "short, chubby, plus-size, stocky, thick",
    sil: ["Grande silhouette élancée de mannequin, buste court et jambes interminables.",
      "Très grande et longiligne, port de tête haut, cou long et gracieux.",
      "Allure de podium : grande, fine, épaules droites, proportions étirées."],
    hips: ["Hanches fines, fesses hautes et dessinées.", "Bassin étroit, fesses fermes et rebondies."],
    legs: ["Jambes très longues et fines, qui semblent ne jamais finir.", "Jambes interminables, cuisses fines, mollets allongés."],
  },
  athletique: {
    label: "athlétique", tag: "athlétique", cups: ["B", "C", "C", "D"], band: [85, 90], h: [160, 178],
    en: "(athletic toned fit body:1.35), defined abs, toned arms, firm round glutes, toned thighs",
    neg: "chubby, soft belly, plus-size, skinny frail, bodybuilder extreme",
    sil: ["Silhouette athlétique et tonique : épaules dessinées, abdos visibles, ventre ferme.",
      "Corps de sportive, sec et tonique, muscles fins visibles quand elle bouge.",
      "Athlétique et nerveuse, dos musclé, bras galbés, posture droite."],
    hips: ["Hanches sportives, fesses fermes, rondes et musclées.", "Fessier rebondi et tonique de coureuse."],
    legs: ["Cuisses fermes, mollets dessinés, jambes puissantes sans lourdeur.", "Jambes musclées et galbées de sportive."],
  },
  musclee: {
    label: "musclée", tag: "musclée", cups: ["B", "C", "D"], band: [85, 90, 95], h: [162, 180],
    en: "(muscular fit woman:1.35), visible six-pack abs, strong broad shoulders, defined biceps, muscular thighs, fitness model",
    neg: "soft, chubby, skinny, frail, plus-size",
    sil: ["Silhouette franchement musclée : épaules larges, abdos dessinés, bras puissants.",
      "Corps de crossfiteuse, musculature nette et visible, veines légères sur les avant-bras.",
      "Musclée et carrée des épaules, dos en V, ventre en tablette de chocolat."],
    hips: ["Hanches solides, fessier très musclé et rebondi.", "Fesses rondes et dures, hanches puissantes."],
    legs: ["Cuisses épaisses et musclées, quadriceps dessinés.", "Jambes puissantes, mollets saillants."],
  },
  equilibree: {
    label: "silhouette naturelle", tag: "silhouette naturelle", cups: ["B", "C", "C", "D"], band: [85, 90], h: [155, 172],
    en: "(average natural female body:1.25), medium build, soft natural curves, natural proportions",
    neg: "skinny, obese, bodybuilder, extreme proportions",
    sil: ["Silhouette naturelle, ni mince ni ronde, courbes douces et proportions harmonieuses.",
      "Corps féminin équilibré, léger moelleux sur le ventre, taille simplement marquée.",
      "Allure de femme ordinaire et naturelle, formes douces, rien d’excessif."],
    hips: ["Hanches arrondies, fesses naturelles et douces.", "Hanches féminines, fesses rondes et souples."],
    legs: ["Jambes galbées, cuisses douces.", "Jambes droites aux courbes naturelles."],
  },
  sablier: {
    label: "sablier", tag: "sablier", cups: ["D", "E", "E", "F"], band: [85, 90], h: [158, 175],
    en: "(hourglass figure:1.35), very narrow defined waist, wide rounded hips, full bust, balanced curves",
    neg: "flat chest, skinny straight figure, boyish, obese",
    sil: ["Silhouette en sablier très marquée : taille de guêpe entre buste plein et hanches larges.",
      "Courbes de pin-up, taille fine et creusée, épaules et hanches parfaitement équilibrées.",
      "Corps en sablier classique, ligne de taille spectaculaire."],
    hips: ["Hanches larges et rondes, fesses pleines et rebondies.", "Bassin généreux, fesses rondes en cœur."],
    legs: ["Cuisses pleines, jambes galbées.", "Jambes féminines aux cuisses rondes."],
  },
  pulpeuse: {
    label: "pulpeuse", tag: "pulpeuse", cups: ["D", "E", "F", "G"], band: [90, 95], h: [156, 172],
    en: "(curvy voluptuous body:1.35), full hips, thick thighs, big round buttocks, full bust, soft narrow waist",
    neg: "skinny, flat chest, boyish, athletic abs",
    sil: ["Silhouette pulpeuse, toute en courbes pleines et moelleuses, taille encore marquée.",
      "Corps voluptueux, chair ferme et généreuse, formes très féminines.",
      "Pulpeuse et charnelle, courbes rebondies partout où il faut."],
    hips: ["Hanches pleines, fessier rond et volumineux.", "Fesses très rebondies, hanches larges et douces."],
    legs: ["Cuisses épaisses qui se touchent, jambes galbées.", "Jambes pleines aux cuisses généreuses."],
  },
  poire: {
    label: "en poire", tag: "en poire", cups: ["A", "B", "B", "C"], band: [80, 85], h: [155, 170],
    en: "(pear-shaped body:1.35), small bust, slim waist and narrow shoulders, wide hips, very full thighs and large round buttocks",
    neg: "big breasts, top heavy, skinny legs, boyish hips",
    sil: ["Silhouette en poire : haut du corps fin, poitrine discrète, tout le volume dans le bas.",
      "Épaules étroites et buste menu qui contrastent avec des hanches larges.",
      "Morphologie en A, taille fine, bas du corps très généreux."],
    hips: ["Hanches très larges, fesses rondes et volumineuses.", "Fessier spectaculaire, hanches bien plus larges que les épaules."],
    legs: ["Cuisses pleines et rondes, mollets fins.", "Cuisses généreuses, genoux ronds, chevilles fines."],
  },
  genereuse: {
    label: "généreuse", tag: "généreuse", cups: ["E", "F", "G", "H"], band: [90, 95, 100], h: [156, 172],
    en: "(full-figured woman:1.3), large heavy natural breasts, soft curves, slightly soft tummy, broad shoulders",
    neg: "flat chest, skinny, athletic abs, small breasts",
    sil: ["Silhouette généreuse, buste très imposant, ventre légèrement moelleux.",
      "Corps plein et féminin, poitrine lourde qui domine la silhouette.",
      "Formes généreuses en haut comme en bas, douceur partout."],
    hips: ["Hanches rondes, fesses pleines et douces.", "Hanches larges, fessier généreux et souple."],
    legs: ["Jambes pleines, cuisses douces.", "Cuisses rondes, jambes féminines."],
  },
  ronde: {
    label: "ronde", tag: "ronde", cups: ["C", "D", "E", "F"], band: [95, 100, 105], h: [155, 172],
    en: "(chubby soft curvy body:1.35), soft round belly, wide hips, thick thighs, soft arms, full cheeks",
    neg: "slim, skinny, athletic, abs, pregnant",
    sil: ["Silhouette ronde et douce, ventre arrondi, bras moelleux, joues pleines.",
      "Corps rond et confortable, formes souples partout, petit bourrelet à la taille.",
      "Ronde et assumée, chair douce, courbes pleines du cou aux chevilles."],
    hips: ["Hanches larges, fesses rondes et moelleuses.", "Bassin large, fessier rond et souple."],
    legs: ["Cuisses épaisses et douces, genoux ronds.", "Jambes pleines, cuisses qui se touchent."],
  },
  tres_ronde: {
    label: "très ronde", tag: "très ronde", cups: ["E", "F", "G", "H", "I", "J"], band: [105, 110, 115, 120], h: [154, 172],
    en: "(plus-size BBW body:1.4), large soft belly, very wide hips, very thick thighs, heavy soft arms, full round face",
    neg: "slim, skinny, athletic, abs, thin arms, pregnant",
    sil: ["Silhouette très ronde, ventre large et doux, bras épais, chair abondante.",
      "Femme plantureuse et très ronde, volumes importants du buste aux cuisses.",
      "Corps très généreux, plis doux à la taille, présence imposante."],
    hips: ["Hanches très larges, fesses énormes et moelleuses.", "Bassin très large, fessier très volumineux."],
    legs: ["Cuisses très épaisses, mollets ronds.", "Jambes lourdes et pleines, genoux enfouis dans la chair."],
  },
  compacte: {
    label: "compacte", tag: "compacte", cups: ["C", "D", "D", "E"], band: [90, 95], h: [150, 160],
    en: "(sturdy compact stocky woman:1.3), solid frame, broad hips, strong legs, adult proportions",
    neg: "tall, skinny, model, frail",
    sil: ["Silhouette compacte et solide, petite taille mais carrure affirmée.",
      "Petite et costaude, épaules solides, ossature robuste.",
      "Corps trapu et ferme, centre de gravité bas, énergie dense."],
    hips: ["Hanches larges et fermes, fesses rondes et solides.", "Bassin solide, fessier ferme."],
    legs: ["Jambes courtes et fortes, mollets ronds.", "Cuisses solides, jambes robustes."],
  },
};
const MORPH_KEYS = Object.keys(MORPHS);

const CUP_DESC = {
  A: "très petite poitrine, quasi plate, galbe discret",
  B: "petite poitrine ferme et haute",
  C: "poitrine moyenne, ronde et naturelle",
  D: "poitrine pleine et ronde, beau décolleté",
  E: "forte poitrine, lourde et généreuse",
  F: "très forte poitrine, volume imposant",
  G: "poitrine très volumineuse, décolleté profond",
  H: "poitrine énorme et lourde",
  I: "poitrine énorme, très lourde",
  J: "poitrine gigantesque, extrêmement lourde",
};
const CUP_EN = {
  A: "modest natural A-cup bust", B: "natural B-cup bust", C: "medium C-cup breasts", D: "full D-cup breasts",
  E: "large E-cup breasts", F: "very large F-cup breasts", G: "huge G-cup breasts", H: "huge heavy H-cup breasts",
  I: "massive heavy I-cup breasts", J: "massive heavy J-cup breasts",
};

// ---------- Origines ----------
function originKey(eth) {
  const e = String(eth || "").toLowerCase();
  // « nord-africaine » contient « africaine » : à tester AVANT l'origine afro
  if (/maghr|nord-africaine|moyen-orient/.test(e)) return "mena";
  if (/afro|africaine|ouest-africaine/.test(e)) return "afro";
  if (/est-asiatique|^asiatique/.test(e)) return "asie_est";
  if (/sud-asiatique/.test(e)) return "asie_sud";
  if (/maghr|nord-africaine|moyen-orient/.test(e)) return "mena";
  if (/latin/.test(e)) return "latine";
  if (/métisse/.test(e)) return "metisse";
  if (/méditerran/.test(e)) return "medit";
  if (/slave|de l'est/.test(e)) return "slave";
  return "europe";
}
const ORIGIN_EN = {
  afro: "Black woman, African features", asie_est: "East Asian woman, East Asian features",
  asie_sud: "South Asian woman, South Asian features", mena: "North African / Middle Eastern woman",
  latine: "Latina woman", metisse: "mixed-race woman", medit: "Mediterranean woman", slave: "Slavic Eastern European woman",
  europe: "European woman",
};
const SKINS = {
  afro: [["peau ébène profond, satinée", "deep ebony dark skin"], ["peau chocolat, éclat chaud", "rich dark brown skin"], ["peau caramel foncé, lumineuse", "warm medium-dark brown skin"]],
  asie_est: [["peau claire ivoire, grain très fin", "fair ivory skin"], ["peau claire dorée", "light golden skin"], ["peau beige rosé", "light warm beige skin"]],
  asie_sud: [["peau brun doré", "golden brown skin"], ["peau caramel", "caramel skin"], ["peau mate chaude", "warm tan skin"]],
  mena: [["peau olive dorée", "golden olive skin"], ["peau mate ambrée", "warm amber tan skin"], ["peau claire légèrement mate", "light olive skin"]],
  latine: [["peau caramel dorée", "golden caramel skin"], ["peau olive chaude", "warm olive skin"], ["peau hâlée cuivrée", "bronzed tan skin"]],
  metisse: [["peau miel", "honey skin"], ["peau caramel clair", "light caramel skin"], ["peau dorée cuivrée", "golden copper skin"]],
  medit: [["peau mate méditerranéenne", "Mediterranean olive skin"], ["peau dorée par le soleil", "sun-kissed golden skin"]],
  slave: [["peau très claire, presque laiteuse", "very fair milky skin"], ["peau claire rosée", "fair rosy skin"]],
  europe: [["peau claire porcelaine", "fair porcelain skin"], ["peau claire rosée", "fair rosy skin"], ["peau claire légèrement hâlée", "lightly tanned fair skin"], ["peau laiteuse", "pale milky skin"]],
};

// ---------- Cheveux ----------
const HAIR_FAMILY = {
  noir: { tag: "cheveux noirs", shades: [["noirs de jais", "jet black"], ["noirs aux reflets bleutés", "blue-black"], ["noir profond", "deep black"]] },
  brun: { tag: "brune", shades: [["brun chocolat", "dark chocolate brown"], ["bruns foncés", "dark brown"], ["châtain foncé", "dark chestnut brown"]] },
  chatain: { tag: "châtaine", shades: [["châtain clair", "light chestnut brown"], ["châtain cuivré", "copper chestnut"], ["châtain doré", "golden brown"]] },
  roux: { tag: "rousse", shades: [["roux cuivré", "copper red"], ["roux flamboyant", "bright ginger red"], ["auburn", "auburn"], ["blond vénitien", "strawberry blonde"]] },
  blond: { tag: "blonde", shades: [["blond platine", "platinum blonde"], ["blond miel", "honey blonde"], ["blond cendré", "ash blonde"], ["blond doré", "golden blonde"]] },
  gris: { tag: "cheveux argentés", shades: [["argentés", "silver grey"], ["poivre et sel", "salt and pepper"]] },
};
// Teinte générique pour les persos photo (ne pas contredire la photo)
const HAIR_GENERIC = { noir: ["noirs", "black"], brun: ["bruns", "brown"], chatain: ["châtains", "chestnut brown"],
  roux: ["roux", "red"], blond: ["blonds", "blonde"], gris: ["argentés", "silver grey"] };
const LENGTHS = [
  ["coupe courte à la garçonne", "short pixie-cut"], ["carré court au menton", "chin-length bob"],
  ["carré plongeant", "long bob"], ["mi-longs aux épaules", "shoulder-length"],
  ["longs dans le dos", "long back-length"], ["très longs jusqu’aux reins", "very long waist-length"],
];
const TEXTURES = {
  default: [["lisses", "straight"], ["légèrement ondulés", "softly wavy"], ["ondulés", "wavy"], ["bouclés", "curly"],
    ["lisses avec une frange", "straight with bangs"], ["souvent en queue de cheval", "in a high ponytail"], ["souvent relevés en chignon flou", "in a messy bun"]],
  afro: [["crépus en afro volumineux", "voluminous natural afro"], ["en box braids", "box braids"], ["en locks", "locs"],
    ["bouclés serrés", "tight coily curls"], ["lissés", "sleek straightened"], ["en tresses collées", "cornrows"]],
  asie_est: [["lisses et soyeux", "sleek straight"], ["lisses avec une frange droite", "straight with blunt bangs"],
    ["légèrement ondulés", "softly wavy"], ["souvent en chignon haut", "in a high bun"]],
};

// ---------- Visage / yeux ----------
const FACES = [["ovale", "oval face"], ["rond", "round face"], ["en cœur", "heart-shaped face"], ["carré aux angles doux", "soft square face"],
  ["allongé", "long face"], ["en diamant, pommettes hautes", "diamond face with high cheekbones"]];
const NOSES = [["nez droit et fin", "straight thin nose"], ["petit nez retroussé", "small upturned nose"], ["nez légèrement aquilin", "slightly aquiline nose"],
  ["nez court et arrondi", "small rounded nose"], ["nez large et doux", "soft wide nose"]];
const LIPS = [["lèvres fines", "thin lips"], ["lèvres bien dessinées", "defined lips"], ["lèvres pulpeuses", "full lips"], ["lèvres très charnues", "very full lips"],
  ["bouche large au sourire franc", "wide mouth, big smile"]];
const EYE_SHAPES = [["en amande", "almond-shaped"], ["grands et ronds", "big round"], ["légèrement tombants", "slightly hooded"], ["en amande étirée", "elongated almond"], ["profonds", "deep-set"]];
const EYE_COLORS = {
  europe: [["bleus", "blue"], ["bleu-gris", "grey-blue"], ["verts", "green"], ["noisette", "hazel"], ["marron", "brown"], ["gris clair", "light grey"]],
  slave: [["bleu glacier", "icy blue"], ["gris", "grey"], ["verts", "green"], ["bleus", "blue"]],
  default: [["marron foncé", "dark brown"], ["presque noirs", "nearly black"], ["noisette", "hazel"], ["ambre", "amber"], ["marron chaud", "warm brown"]],
};
const MARKS = [
  ["taches de rousseur sur le nez et les pommettes", "freckles on nose and cheeks"],
  ["grain de beauté au-dessus de la lèvre", "beauty mark above the lip"],
  ["fossettes quand elle sourit", "dimples"],
  ["lunettes à fine monture dorée", "thin gold-rimmed glasses"],
  ["grosses lunettes noires rectangulaires", "black rectangular glasses"],
  ["petit tatouage floral sur l’épaule", "small floral shoulder tattoo"],
  ["tatouage fin sur l’avant-bras", "fine-line forearm tattoo"],
  ["piercing discret à la narine", "small nose stud"],
  ["plusieurs piercings à l’oreille", "multiple ear piercings"],
  ["sourcils épais et très marqués", "thick bold eyebrows"],
  ["dents du bonheur", "small gap between front teeth"],
  ["petite cicatrice au sourcil", "small scar on the eyebrow"],
  ["ongles longs toujours vernis rouge", "long red manicured nails"],
  ["mèche colorée dans les cheveux", "dyed colored streak in the hair"],
  ["tatouage sur la cheville", "ankle tattoo"],
  ["regard souligné d’eye-liner noir", "black winged eyeliner"],
];

// ---------- Lecture d'une fiche existante (persos photo) ----------
function morphFromExisting(c) {
  const b = String(c.body || "").toLowerCase();
  const tags = (c.tags || []).join(" ").toLowerCase();
  if (/very plus-size|très ronde|bbw/.test(b + " " + tags)) return "tres_ronde";
  if (/chubby|plus-size|\bronde\b/.test(b + " " + tags)) return "ronde";
  if (/hourglass|sablier/.test(b + " " + tags)) return "sablier";
  if (/curvy|voluptu|pulpeuse/.test(b + " " + tags)) return "pulpeuse";
  if (/athletic|athlétique/.test(b + " " + tags)) return "athletique";
  if (/slim|slender|mince/.test(b + " " + tags)) return "mince";
  if (/généreuse/.test(tags)) return "genereuse";
  return "equilibree";
}
function lineOf(c, label) {
  const m = String(c.appearance || "").match(new RegExp(label + "\\s*:\\s*([^\\n]+)", "i"));
  return m ? m[1].toLowerCase() : "";
}
function hairFromExisting(c) {
  const tags = (c.tags || []).map((t) => String(t).toLowerCase());
  if (tags.includes("cheveux argentés")) return "gris";
  if (tags.includes("blonde")) return "blond";
  if (tags.includes("rousse") || tags.includes("rousse/noire")) return "roux";
  if (tags.includes("châtaine")) return "chatain";
  if (tags.includes("brune") || tags.includes("brune/noire")) return "brun";
  if (tags.includes("cheveux noirs") || tags.includes("cheveux noirs/noire") || tags.includes("noire")) return "noir";
  const a = lineOf(c, "Cheveux") + " " + (String(c.looks_en || "").toLowerCase().match(/[a-z -]*hair/) || [""])[0];
  if (/argent|gris|silver/.test(a)) return "gris";
  if (/blond/.test(a)) return "blond";
  if (/roux|rousse|red|cuivr|auburn|ginger/.test(a)) return "roux";
  if (/noir|black|jet/.test(a)) return "noir";
  if (/châtain|chatain|chestnut/.test(a)) return "chatain";
  return "brun";
}
function cupFromExisting(c) {
  const p = String(c.Poitrine || c.poitrine || "").toUpperCase();
  const m = p.match(/(\d{2,3})?\s*([A-K])/);
  if (m) return { band: m[1] ? Number(m[1]) : null, cup: m[2] };
  return null;
}
function eyeFromExisting(c) {
  const a = lineOf(c, "Yeux") || String(c.appearance || "").toLowerCase();
  if (/vert-noisette|hazel/.test(a)) return ["vert-noisette", "hazel-green"];
  if (/bleu/.test(a)) return ["bleus", "blue"];
  if (/vert/.test(a)) return ["verts", "green"];
  if (/gris/.test(a)) return ["gris", "grey"];
  if (/presque noirs|très foncé|noirs/.test(a)) return ["presque noirs", "nearly black"];
  if (/noisette/.test(a)) return ["noisette", "hazel"];
  if (/marron clair|ambre/.test(a)) return ["marron clair", "light brown"];
  return ["marron foncé", "dark brown"];
}
function lengthFromExisting(c) {
  const a = lineOf(c, "Cheveux");
  if (/reins|très longs/.test(a)) return LENGTHS[5];
  if (/carré/.test(a)) return LENGTHS[1];
  if (/épaules|moyenne/.test(a)) return LENGTHS[3];
  return LENGTHS[4];
}
function textureFromExisting(c) {
  const a = lineOf(c, "Cheveux");
  if (/tresse|braid/.test(a)) return ["en tresses", "braids"];
  if (/afro|crépu/.test(a)) return ["crépus en afro", "natural afro"];
  if (/boucl/.test(a)) return ["bouclés", "curly"];
  if (/ondul/.test(a)) return ["ondulés", "wavy"];
  if (/chignon/.test(a)) return ["souvent en chignon", "in a bun"];
  return ["lisses", "straight"];
}

// ---------- Construction ----------
function build(c, assigned, used) {
  const hasPhoto = !!(c.cover || (Array.isArray(c.gallery) && c.gallery.length));
  const origin = originKey(c.ethnicity);
  const age = Number(c.age) || 25;
  for (let attempt = 0; attempt < 200; attempt++) {
    const r = rng(hash(c.id + ":" + attempt));
    const p = { origin, hasPhoto };
    if (hasPhoto) {
      p.morph = morphFromExisting(c);
      const cp = cupFromExisting(c);
      p.cup = cp ? cp.cup : pick(r, MORPHS[p.morph].cups);
      p.band = cp && cp.band ? cp.band : pick(r, MORPHS[p.morph].band);
      p.hairFamily = hairFromExisting(c);
      p.hairShade = HAIR_GENERIC[p.hairFamily];
      p.length = lengthFromExisting(c);
      p.texture = textureFromExisting(c);
      p.eyes = eyeFromExisting(c);
      p.marks = [];
    } else {
      p.morph = assigned;
      const M = MORPHS[p.morph];
      p.cup = pick(r, M.cups);
      p.band = pick(r, M.band);
      p.hairFamily = hairFromExisting(c);
      if (age >= 48 && r() < 0.35) p.hairFamily = "gris";
      p.hairShade = pick(r, HAIR_FAMILY[p.hairFamily].shades);
      p.length = pick(r, LENGTHS);
      p.texture = pick(r, TEXTURES[origin] || TEXTURES.default);
      p.eyes = pick(r, EYE_COLORS[origin] || EYE_COLORS.default);
      const nMarks = r() < 0.25 ? 2 : 1;
      p.marks = [];
      while (p.marks.length < nMarks) { const mk = pick(r, MARKS); if (!p.marks.includes(mk)) p.marks.push(mk); }
      if (origin === "afro" || origin === "asie_sud") p.marks = p.marks.filter((m) => !/rousseur/.test(m[0]));
    }
    const M = MORPHS[p.morph];
    p.height = M.h[0] + Math.floor(r() * (M.h[1] - M.h[0] + 1));
    p.skin = pick(r, SKINS[origin] || SKINS.europe);
    p.face = pick(r, FACES);
    p.nose = pick(r, NOSES);
    p.lips = pick(r, LIPS);
    p.eyeShape = origin === "asie_est" ? pick(r, [EYE_SHAPES[0], EYE_SHAPES[3], ["légèrement bridés", "monolid"]]) : pick(r, EYE_SHAPES);
    p.sil = pick(r, M.sil); p.hips = pick(r, M.hips); p.legs = pick(r, M.legs);
    const sig = [p.morph, p.height, p.cup, p.hairShade[0], p.length[0], p.texture[0], p.eyes[0], p.face[0], p.marks.map((m) => m[0]).join("+")].join("|");
    const visual = visualKey(p.morph, p.hairShade[0] + ", " + p.length[0] + ", " + p.texture[0], p.eyes[0], p.face[0], p.marks.map((m) => m[0]));
    if (used.has(visual) && attempt < 199) continue;
    used.add(visual);
    p.signature = sig;
    return p;
  }
}

function visualKey(morph, hair, eyes, face, marks) {
  return [morph, hair, eyes, face, (marks || []).join("+")].join("|");
}
function heightFr(cm) { return (cm / 100).toFixed(2).replace(".", ",") + " m"; }
function heightEn(cm) { return cm >= 175 ? "tall" : cm <= 158 ? "" : "average height"; }

function render(c, p) {
  const M = MORPHS[p.morph];
  const name = c.name, age = Number(c.age) || 25;
  const originFr = String(c.ethnicity || "européenne");
  const poitrine = p.band + p.cup;
  const hairFr = "cheveux " + p.hairShade[0] + ", " + p.length[0] + ", " + p.texture[0];
  const ageLine = age >= 45 ? " Quelques fines rides d’expression au coin des yeux." : age >= 35 ? " Visage mûr et assuré." : "";
  const marksFr = p.marks.length ? p.marks.map((m) => m[0]).join(" ; ") : "aucun signe particulier marquant";
  const appearance = [
    `👤 Sujet : ${name}, ${age} ans, origine ${originFr}. Femme adulte — morphologie ${M.label}, ${heightFr(p.height)}.`,
    "",
    `🖼️ Visage : visage ${p.face[0]}, ${p.nose[0]}, ${p.lips[0]}.${ageLine}`,
    `👁️ Yeux : yeux ${p.eyes[0]}, ${p.eyeShape[0]}.`,
    `💇 Cheveux : ${hairFr}.`,
    "",
    `👗 Silhouette : ${p.sil}`,
    `💕 Poitrine : ${poitrine} — ${CUP_DESC[p.cup]}.`,
    `🍑 Hanches & fesses : ${p.hips}`,
    `🦵 Jambes : ${p.legs}`,
    `✨ Peau : ${p.skin[0]}.`,
    `🔎 Signes distinctifs : ${marksFr}.`,
  ].join("\n");
  const hairEn = p.hairShade[1] + " " + p.length[1] + " hair, " + p.texture[1];
  const marksEn = p.marks.map((m) => m[1]).join(", ");
  const body = [M.en.replace(/[()]|:\d\.\d+/g, ""), CUP_EN[p.cup]].join(", ");
  const looks_en = [
    `(adult woman, ${age} years old:1.4)`, ORIGIN_EN[p.origin], p.skin[1], M.en, `(${CUP_EN[p.cup]}:1.2)`,
    heightEn(p.height), `(${hairEn}:1.3)`, `(${p.eyes[1]} ${p.eyeShape[1]} eyes:1.2)`, p.face[1], p.nose[1], p.lips[1],
    marksEn, "photorealistic adult woman, full body visible",
  ].filter(Boolean).join(", ");
  const physique = {
    morph: p.morph, morphologie: M.label, taille_cm: p.height, poitrine, bonnet: p.cup,
    cheveux: hairFr.replace(/^cheveux /, ""), yeux: p.eyes[0] + ", " + p.eyeShape[0], peau: p.skin[0],
    visage: p.face[0], signes: p.marks.map((m) => m[0]),
    prompt_en: [ORIGIN_EN[p.origin], p.skin[1], M.en, `(${CUP_EN[p.cup]}:1.15)`, heightEn(p.height),
      `(${hairEn}:1.3)`, `(${p.eyes[1]} eyes:1.15)`, p.face[1], marksEn].filter(Boolean).join(", "),
    negative_en: M.neg,
    photo: p.hasPhoto,
  };
  return { appearance, body, looks_en, poitrine, physique };
}

const MORPH_TAG_RE = /^(très ronde|chubby|athlétique|voluptueuse|mince|ronde|sablier|pulpeuse|généreuse|musclée|élancée|en poire|compacte|très mince|silhouette naturelle|bonnet [a-k]|petits seins|gros seins|brune|brune\/noire|blonde|rousse|rousse\/noire|noire|châtaine|cheveux noirs|cheveux noirs\/noire|cheveux argentés|ondulée)$/i;
function retag(c, out, p) {
  const keep = (c.tags || []).filter((t) => !MORPH_TAG_RE.test(String(t)));
  const extra = [MORPHS[p.morph].tag, "bonnet " + p.cup.toLowerCase(), HAIR_FAMILY[p.hairFamily].tag];
  const nsfwIdx = keep.indexOf("nsfw");
  const res = keep.slice();
  res.splice(nsfwIdx >= 0 ? nsfwIdx + 1 : res.length, 0, ...extra);
  return Array.from(new Set(res));
}

// ---------- Main ----------
function readCatalog(fp) {
  const t = fs.readFileSync(fp, "utf8");
  const m = t.match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
  return { head: m[1], arr: JSON.parse(m[2]) };
}
/** Ajoute une fiche physique aux persos d'un catalogue supplémentaire sans toucher aux autres. */
function addMode(file, dirs) {
  const base = dirs[0];
  const used = new Set();
  const morphCount = {};
  MORPH_KEYS.forEach((k) => { morphCount[k] = 0; });
  for (const f of FILES) {
    for (const c of readCatalog(path.join(base, f)).arr) {
      const ph = c.physique;
      if (!ph) continue;
      used.add(visualKey(ph.morph, ph.cheveux, String(ph.yeux || "").split(",")[0], ph.visage, ph.signes));
      morphCount[ph.morph] = (morphCount[ph.morph] || 0) + 1;
    }
  }
  const todo = readCatalog(path.join(base, file)).arr.filter((c) => !PROTECTED.has(String(c.id)));
  const order = MORPH_KEYS.slice().sort((a, b) => morphCount[a] - morphCount[b]);
  const result = new Map();
  todo.forEach((c, i) => {
    if (c.physique) {
      const ph = c.physique;
      used.add(visualKey(ph.morph, ph.cheveux, String(ph.yeux || "").split(",")[0], ph.visage, ph.signes));
    }
  });
  todo.forEach((c, i) => {
    if (c.physique) return;
    const p = build(c, order[i % order.length], used);
    const out = render(c, p);
    out.tags = retag(c, out, p);
    result.set(String(c.id), out);
  });
  for (const dir of dirs) {
    const fp = path.join(dir, file);
    const cat = readCatalog(fp);
    for (const c of cat.arr) { const o = result.get(String(c.id)); if (o) apply(c, o); }
    fs.writeFileSync(fp, cat.head + JSON.stringify(cat.arr, null, 2) + ";\n");
    const croot = path.join(dir, "characters");
    for (const role of fs.readdirSync(croot)) {
      const rd = path.join(croot, role);
      if (!fs.statSync(rd).isDirectory()) continue;
      for (const ch of fs.readdirSync(rd)) {
        const cj = path.join(rd, ch, "character.json");
        if (!fs.existsSync(cj)) continue;
        const c = JSON.parse(fs.readFileSync(cj, "utf8"));
        const o = result.get(String(c.id));
        if (!o) continue;
        apply(c, o);
        fs.writeFileSync(cj, JSON.stringify(c, null, 2) + "\n");
      }
    }
    console.log(dir + ": " + result.size + " fiches ajoutées dans " + file);
  }
}

function main() {
  if (process.argv[2] === "--add") return addMode(process.argv[3], process.argv.slice(4));
  const dirs = process.argv.slice(2);
  if (!dirs.length) { console.error("usage: node tools/physique.cjs <www> [...]"); process.exit(1); }
  // Collecte des personnages (première occurrence par id, comme l'app)
  const base = dirs[0];
  const lists = FILES.map((f) => {
    const t = fs.readFileSync(path.join(base, f), "utf8");
    const m = t.match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
    return JSON.parse(m[2]);
  });
  const seen = new Map();
  for (const l of lists) for (const c of l) if (!seen.has(String(c.id))) seen.set(String(c.id), c);
  const chars = [...seen.values()].filter((c) => !PROTECTED.has(String(c.id)));
  // Répartition équilibrée des morphologies pour les persos sans photo
  const free = chars.filter((c) => !(c.cover || (Array.isArray(c.gallery) && c.gallery.length)))
    .sort((a, b) => hash(String(a.id)) - hash(String(b.id)));
  const assigned = new Map();
  free.forEach((c, i) => assigned.set(String(c.id), MORPH_KEYS[i % MORPH_KEYS.length]));
  const used = new Set();
  const result = new Map();
  for (const c of chars) {
    const p = build(c, assigned.get(String(c.id)), used);
    const out = render(c, p);
    out.tags = retag(c, out, p);
    result.set(String(c.id), out);
  }
  // Application à chaque dossier www
  for (const dir of dirs) {
    let n = 0;
    for (const f of FILES) {
      const fp = path.join(dir, f);
      const t = fs.readFileSync(fp, "utf8");
      const m = t.match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
      const arr = JSON.parse(m[2]);
      for (const c of arr) {
        const o = result.get(String(c.id));
        if (!o) continue;
        apply(c, o);
        n++;
      }
      fs.writeFileSync(fp, m[1] + JSON.stringify(arr, null, 2) + ";\n");
    }
    let nf = 0;
    const croot = path.join(dir, "characters");
    for (const role of fs.readdirSync(croot)) {
      const rd = path.join(croot, role);
      if (!fs.statSync(rd).isDirectory()) continue;
      for (const ch of fs.readdirSync(rd)) {
        const cj = path.join(rd, ch, "character.json");
        if (!fs.existsSync(cj)) continue;
        const c = JSON.parse(fs.readFileSync(cj, "utf8"));
        const o = result.get(String(c.id));
        if (!o || PROTECTED.has(String(c.id))) continue;
        apply(c, o);
        fs.writeFileSync(cj, JSON.stringify(c, null, 2) + "\n");
        const md = path.join(rd, ch, "descriptif.md");
        if (fs.existsSync(md)) fs.writeFileSync(md, o.appearance + "\n");
        nf++;
      }
    }
    console.log(`${dir}: catalogue ${n}, dossiers ${nf}`);
  }
  const morphCount = {};
  for (const o of result.values()) morphCount[o.physique.morphologie] = (morphCount[o.physique.morphologie] || 0) + 1;
  console.log("morphologies:", morphCount);
  console.log("descriptifs uniques:", new Set([...result.values()].map((o) => o.appearance.split("\n").slice(1).join("\n"))).size, "/", result.size);
}
function apply(c, o) {
  c.appearance = o.appearance;
  c.body = o.body;
  c.looks_en = o.looks_en;
  c.Poitrine = o.poitrine;
  if ("poitrine" in c) c.poitrine = o.poitrine;
  c.tags = o.tags;
  c.physique = o.physique;
}
main();
