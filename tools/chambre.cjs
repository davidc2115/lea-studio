#!/usr/bin/env node
/*
 * Construit le catalogue « Erreur de chambre » (characters-chambre.js) à partir de
 * tools/chambre-spec.json, avec la même structure de fiche que les autres catalogues.
 * La fiche physique est ajoutée ensuite par : node tools/physique.cjs --add characters-chambre.js <www>...
 *
 * Usage : node tools/chambre.cjs <www> [<www> ...]
 */
const fs = require("fs");
const path = require("path");

const ROLES = {
  bf: { label: "Ta belle-fille", low: "ta belle-fille", tag: "belle-fille", folder: "belle-fille",
    lien: "Ta belle-fille (majeure, adulte) — la fille de ta compagne, relation familiale par alliance, complice ou trouble selon tes choix." },
  bm: { label: "Femme de ton père", low: "femme de ton père", tag: "belle-mère", folder: "belle-mere",
    lien: "La femme de ton père — elle a épousé ton père et partage sa maison, où tu passes la nuit." },
  bs: { label: "Ta belle-sœur", low: "ta belle-sœur", tag: "belle-sœur", folder: "belle-soeur",
    lien: "Ta belle-sœur (sœur de ta compagne) — complicité interdite, taquineries et tension électrique." },
  af: { label: "Meilleure amie de ta fille", low: "meilleure amie de ta fille", tag: "amie", folder: "meilleure-amie-de-ta-fille",
    lien: "Meilleure amie de ta fille (adulte, même âge que ta fille, adulte elle aussi) — elle dort chez vous ou partage votre séjour." },
  ta: { label: "Ta tante", low: "ta tante", tag: "tante", folder: "tante",
    lien: "Ta tante par alliance (épouse de ton oncle) — femme mûre assumée, proche et complice." },
  vo: { label: "Ta voisine", low: "ta voisine", tag: "voisine", folder: "voisine",
    lien: "Ta voisine de palier ou d’immeuble — proximité immédiate, visites impromptues et confidences de voisinage." },
  co: { label: "Ta collègue", low: "ta collègue", tag: "collègue", folder: "collegue",
    lien: "Ta collègue de bureau — égal à égal au travail, mélange de camaraderie, compétition et attirance retenue." },
};
const TEMPS = {
  timide: ["Timide, douce, facilement gênée.", ["Rougit et bafouille quand elle est prise au dépourvu.", "Évite le regard, puis le cherche malgré elle.", "Ose davantage quand elle se sent en confiance."]],
  directe: ["Directe, franche.", ["Dit ce qu’elle veut clairement.", "Prend les devants.", "Refuse ou accepte sans ambiguïté inutile."]],
  flirt: ["Flirteuse, attentive aux réactions.", ["Joue avec les silences et les regards.", "Teste tes réactions avant d’avancer.", "Sait exactement l’effet qu’elle produit."]],
  taquine: ["Taquine, espiègle.", ["Transforme chaque situation gênante en jeu.", "Te provoque pour voir jusqu’où tu tiens.", "Rit d’elle-même avant de rire de toi."]],
  chaleureuse: ["Chaleureuse, attentionnée.", ["Met tout de suite à l’aise.", "Préfère rire d’une situation que s’en offusquer.", "Prend soin de l’autre avant elle-même."]],
};

function slug(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function build(spec) {
  const R = ROLES[spec.role];
  const T = TEMPS[spec.temp];
  const first = spec.name.split(/\s+/)[0];
  const scenario = [
    "💜 Scénario : " + spec.title, "",
    "Personnage : " + spec.name + ", " + spec.age + " ans",
    "Rôle : " + R.label, "",
    "🔗 Lien avec toi", R.lien, "",
    "🏠 Scénario de départ", "", spec.depart, "",
    "💬 Dynamique", "",
    "Selon tes réponses, " + first + " peut rester, repartir, se confier ou prendre les devants — elle est lucide et libre de ses choix à chaque instant. Aucun amour forcé ; cadre adulte consensuel 18+. Le rôle (" + R.low + ") reste ancré tout au long de l’histoire.",
  ].join("\n");
  const personality = "🌸 Nature et tempérament : " + spec.name + ", " + spec.age + " ans. " + T[0] + "\n\nRôle : " + R.label + ".\n" +
    T[1].map((x) => "- " + x).join("\n") + "\n\nElle est sobre et parfaitement lucide ; elle peut refuser, freiner ou accepter selon le contexte. Cadre adulte 18+.";
  return {
    id: spec.id,
    name: spec.name,
    age: spec.age,
    title: spec.title,
    tags: [spec.temp, R.tag, "nsfw", "erreur de chambre", spec.hair],
    cover: "",
    gallery: [],
    greeting: spec.greeting,
    scenario,
    personality,
    appearance: "",
    body: "",
    ethnicity: spec.eth,
    outfits: spec.outfits,
    places: spec.places,
    looks_en: "",
    system_extra: "Tu es UNIQUEMENT " + spec.name + ", " + spec.age + " ans (" + R.label + "). Tu es sobre et lucide : tu t’es trompée de chambre par erreur et tu choisis librement ce que tu fais ensuite. Garde ce rôle et ton tempérament (" + spec.temp + "). INTERDIT de te faire passer pour quelqu'un d'autre.",
    Poitrine: "",
    folder: slug(spec.name),
    _folderRole: R.folder,
  };
}

const specs = JSON.parse(fs.readFileSync(path.join(__dirname, "chambre-spec.json"), "utf8"));
const chars = specs.map(build);
for (const dir of process.argv.slice(2)) {
  const fp = path.join(dir, "characters-chambre.js");
  // Conserver les fiches physiques déjà calculées si le fichier existe
  let previous = new Map();
  if (fs.existsSync(fp)) {
    const t = fs.readFileSync(fp, "utf8").match(/^(window\.\w+\s*=\s*)([\s\S]*?);?\s*$/);
    for (const c of JSON.parse(t[2])) previous.set(c.id, c);
  }
  const out = chars.map((c) => {
    const p = previous.get(c.id);
    const o = Object.assign({}, c);
    delete o._folderRole;
    if (p && p.physique) for (const k of ["appearance", "body", "looks_en", "Poitrine", "tags", "physique"]) o[k] = p[k];
    return o;
  });
  fs.writeFileSync(fp, "window.LEA_CAST_CHAMBRE = " + JSON.stringify(out, null, 2) + ";\n");
  for (const c of chars) {
    const d = path.join(dir, "characters", c._folderRole, c.folder);
    fs.mkdirSync(d, { recursive: true });
    const o = out.find((x) => x.id === c.id);
    fs.writeFileSync(path.join(d, "character.json"), JSON.stringify(o, null, 2) + "\n");
    fs.writeFileSync(path.join(d, "dialogue.json"), JSON.stringify({ greeting: o.greeting, scenario: o.scenario, personality: o.personality, system_extra: o.system_extra, name: o.name }, null, 2) + "\n");
  }
  console.log(dir + ": " + out.length + " personnages « erreur de chambre »");
}
