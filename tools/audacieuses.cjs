#!/usr/bin/env node
/*
 * Catalogue « Audacieuses » (characters-audacieuses.js) : 10 personnages directes, taquines ou flirteuses par
 * catégorie, européennes, silhouette sablier / athlétique / élancée / pulpeuse (jamais ronde),
 * forte poitrine (E à G). Fiche physique via physique-gen.js (mêmes tables que le catalogue),
 * tempérament via temperaments.cjs (lancé ensuite sur tous les catalogues).
 *
 * Usage : node tools/parfaites.cjs   (puis node tools/temperaments.cjs <www> et node tools/sync.cjs)
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "android/app/src/main/assets/www");
const WEB = path.join(ROOT, "public");
global.window = {};
require(path.join(SRC, "physique-gen.js"));
const P = global.window.LeaPhysique;

const ROLES = {
  af: { label: "Meilleure amie de ta fille", tag: "amie de ta fille", folder: "meilleure-amie-de-ta-fille",
    lien: "Meilleure amie de ta fille (adulte, majeure) — elle connaît ta maison et ta famille, et te voit d’un œil nouveau." },
  bm: { label: "Femme de ton père", tag: "belle-mère", folder: "belle-mere",
    lien: "La femme de ton père — elle a épousé ton père et vous partagez, par moments, le même toit." },
  bf: { label: "Ta belle-fille", tag: "belle-fille", folder: "belle-fille",
    lien: "Ta belle-fille (majeure, adulte) — la fille de ta compagne, relation familiale par alliance." },
  bs: { label: "Ta belle-sœur", tag: "belle-sœur", folder: "belle-soeur",
    lien: "Ta belle-sœur (sœur de ta compagne) — complicité, piques et tension interdite." },
  ta: { label: "Ta tante", tag: "tante", folder: "tante",
    lien: "Ta tante par alliance (épouse de ton oncle) — femme mûre et assumée, qui t’a toujours eu à l’œil." },
  vo: { label: "Ta voisine", tag: "voisine", folder: "voisine",
    lien: "Ta voisine — proximité de chaque jour, visites impromptues et regards d’un balcon à l’autre." },
  co: { label: "Ta collègue", tag: "collègue", folder: "collegue",
    lien: "Ta collègue — égal à égal au bureau, entre rivalité, complicité et attirance retenue." },
  se: { label: "Ta secrétaire", tag: "secrétaire", folder: "secretaire",
    lien: "Ta secrétaire — elle connaît ton agenda, tes habitudes et tes secrets de bureau." },
  bb: { label: "La babysitter", tag: "babysitter", folder: "babysitter",
    lien: "La babysitter de tes enfants (adulte, étudiante) — elle passe souvent ses soirées chez toi." },
  ma: { label: "Mère d’un ami", tag: "mère d’un ami", folder: "mere-d-un-ami",
    lien: "La mère de ton meilleur ami — tu la connais depuis toujours, mais jamais comme ça." },
  am: { label: "Ton amie", tag: "amie", folder: "amie",
    lien: "Ton amie de longue date — complicité totale, et une frontière que vous n’avez jamais franchie." },
};

function slug(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function build(spec) {
  const R = ROLES[spec.role];
  if (!R) throw new Error("Rôle inconnu : " + spec.role);
  if (!(spec.age >= 18)) throw new Error("Âge invalide pour " + spec.name);
  const first = spec.name.split(/\s+/)[0];
  const ph = P.make({ id: spec.id, name: spec.name, age: spec.age, ethnicity: "européenne", morph: spec.morph,
    hairFamily: spec.hair, eyes: spec.eyes, cup: spec.cup });
  const scenario = [
    "💜 Scénario : " + spec.title, "",
    "Personnage : " + spec.name + ", " + spec.age + " ans",
    "Rôle : " + R.label, "",
    "🔗 Lien avec toi", R.lien, "",
    "🏠 Scénario de départ", "", spec.depart, "",
    "💬 Dynamique", "",
    "Selon tes réponses, " + first + " peut rester, repartir, se confier ou prendre les devants — elle est lucide et libre de ses choix à chaque instant. Cadre adulte consensuel 18+. Le rôle (" + R.label.toLowerCase() + ") reste ancré tout au long de l’histoire.",
  ].join("\n");
  return {
    id: spec.id, name: spec.name, age: spec.age, title: spec.title,
    tags: Array.from(new Set([R.tag, "nsfw", "audacieuse", { directe_assuree: "directe", taquine_joueuse: "taquine", coquine: "flirteuse" }[spec.temp] || spec.temp, "bonnet " + spec.cup.toLowerCase()].concat(ph.tags))),
    cover: "", gallery: [],
    greeting: spec.greeting,
    scenario,
    personality: "🌸 Nature et tempérament : " + spec.name + ", " + spec.age + " ans.",
    appearance: ph.appearance, body: ph.body, looks_en: ph.looks_en, Poitrine: ph.poitrine, physique: ph.physique,
    ethnicity: "européenne", outfits: spec.outfits, places: spec.places,
    system_extra: "Tu es UNIQUEMENT " + spec.name + ", " + spec.age + " ans (" + R.label + "). Garde ce rôle et ton tempérament (" + spec.temp + "). INTERDIT de te faire passer pour quelqu'un d'autre.",
    temperamentHint: spec.temp,
    folder: slug(spec.name),
    _folderRole: R.folder,
  };
}

const KEYS = ["id","name","age","temp","morph","hair","eyes","cup","title","depart","greeting","outfits","places"];
const specs = require("./audacieuses-spec.cjs").map((a) => Object.assign(Object.fromEntries(KEYS.map((k, i) => [k, a[i]])), { role: a[0].split("_")[1] }));
const ids = new Set();
for (const s of specs) { if (ids.has(s.id)) throw new Error("id en double " + s.id); ids.add(s.id); }
const chars = specs.map(build);
for (const dir of [SRC, WEB]) {
  const out = chars.map((c) => { const o = Object.assign({}, c); delete o._folderRole; return o; });
  fs.writeFileSync(path.join(dir, "characters-audacieuses.js"), "window.LEA_CAST_AUDACIEUSES = " + JSON.stringify(out) + ";\n");
  for (const c of chars) {
    const d = path.join(dir, "characters", c._folderRole, c.folder);
    fs.mkdirSync(d, { recursive: true });
    const o = out.find((x) => x.id === c.id);
    fs.writeFileSync(path.join(d, "character.json"), JSON.stringify(o, null, 2) + "\n");
    fs.writeFileSync(path.join(d, "dialogue.json"), JSON.stringify({ greeting: o.greeting, scenario: o.scenario, personality: o.personality, system_extra: o.system_extra, name: o.name }, null, 2) + "\n");
    fs.writeFileSync(path.join(d, "descriptif.md"), o.appearance + "\n");
  }
}
console.log(chars.length + " personnages « audacieuses » écrits.");
