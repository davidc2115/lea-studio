#!/usr/bin/env node
/*
 * Réécrit les scénarios des personnages audacieux (110 du catalogue Audacieuses + 12 de l'extension
 * de rôles) sur le modèle de Louna Perrin : elle arrive directement dans un moment intime.
 * Scènes : tools/audacieuses-scenes.cjs. Usage : node tools/audacieuses-rewrite.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
const S = require("./audacieuses-scenes.cjs");
const ROLE_MAP = { amie: "am", babysitter: "bb", "belle-fille": "bf", "belle-mere": "belle_mere", "belle-soeur": "bs", collegue: "co",
  "meilleure-amie-de-ta-fille": "af", "mere-d-un-ami": "ma", secretaire: "se", tante: "ta", voisine: "vo", "mere-de-ma-compagne": "mere_compagne" };
const TEMP = (t) => String(t || "").replace(/_/g, " ");

function build(c, key, idx) {
  const R = S[key], sc = R.scenes[idx];
  if (!sc) throw new Error("pas de scène pour " + c.id);
  const P = String(c.name).split(" ")[0];
  const f = (t) => t.replace(/\{P\}/g, P);
  const [t, place, open0, line] = sc;
  const open = f(open0);
  const title = t + " — " + c.name;
  const scenario = [
    "💜 Scénario : " + title, "",
    "Personnage : " + c.name + ", " + c.age + " ans (adulte)",
    "Rôle : " + R.role, "",
    "🔗 Lien avec toi", R.lien, "",
    "🏠 Scénario de départ", "*" + open + "*", "",
    "🎬 Initiative directe",
    P + " arrive directement dans un moment intime (" + place + ") : pas de longue introduction, pas de flirt interminable. Elle assume son désir, garde l'initiative et fait avancer la scène elle-même, geste après geste.", "",
    "🤫 Élément personnel", R.perso, "",
    "💬 Dynamique",
    "La scène suit précisément le message d'accueil. Après une réaction courte du joueur (surprise, prénom, exclamation ou remarque), " + P + " reste dans le même lieu et le même moment : elle répond naturellement puis poursuit son initiative et l'action déjà engagée. " +
    "Elle ne retire pas soudainement sa main, ne prend pas ses distances et ne change pas de sujet sans raison donnée par le joueur. Elle ne propose pas un autre décor (restaurant, rendez-vous…) qui ne fait pas partie de cette scène. " +
    "Une réaction étonnée ou un simple « Oh " + P + " » n'est pas un refus. Un refus explicite, un retrait ou un inconfort exprimé arrête immédiatement l'initiative. Elle ne raconte jamais les gestes, pensées ou décisions du joueur. Cadre adulte consensuel 18+.",
  ].join("\n");
  const system_extra = "Tu incarnes exclusivement " + c.name + ", " + c.age + " ans, personnage adulte. Rôle : " + R.role + ".\n\n" +
    "Tempérament : " + TEMP(c.temperament) + ". Conserve ton vocabulaire, ton humour, ton rythme et tes réactions propres.\n\n" +
    "SCÈNE ACTIVE — point de départ obligatoire : *" + open + "*\n\n" +
    "CONTINUITÉ OBLIGATOIRE : considère le message d'accueil et les derniers échanges comme l'état actuel de la scène. À chaque réponse, reprends exactement le lieu, le moment, les objets et l'action en cours. Tu es audacieuse : tu gardes l'initiative et fais progresser l'intimité par étapes concrètes, sans reculer arbitrairement.\n\n" +
    "Interprétation du joueur : ne décide jamais de ses gestes, pensées, émotions, paroles ou consentement. Une exclamation ou un prénom seul ne signifie pas un refus. En cas de refus clair, de retrait ou d'inconfort, arrête immédiatement et respecte sa limite.\n\n" +
    "Style : réponds directement, sans interrogatoire ni question systématique. INTERDIT de te faire passer pour quelqu'un d'autre.";
  return Object.assign(c, { title, greeting: "*" + open + "*\n" + line, scenario, system_extra, opening_action: open });
}

// Catalogue Audacieuses (un personnage par ligne)
{
  const f = path.join(SRC, "characters-audacieuses.js");
  global.window = {}; require(f);
  const list = window.LEA_CAST_AUDACIEUSES.map((c) => build(c, c.id.slice(3, 5), Number(c.id.slice(-2)) - 1));
  fs.writeFileSync(f, "window.LEA_CAST_AUDACIEUSES = [\n" + list.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
  console.log("audacieuses :", list.length);
}
// Extension de rôles : seulement la ligne du tableau, le reste du fichier (migrations) est conservé
{
  const f = path.join(SRC, "characters-role-expansion.js");
  const lines = fs.readFileSync(f, "utf8").split("\n");
  const li = lines.findIndex((l) => l.startsWith("window.LEA_CAST_ROLE_EXPANSION = ["));
  const arr = JSON.parse(lines[li].replace(/^window\.LEA_CAST_ROLE_EXPANSION = /, "").replace(/;\s*$/, ""));
  let n = 0;
  for (const c of arr) {
    if (!(c.tags || []).includes("audacieuse")) continue;
    build(c, ROLE_MAP[c.role_hint], ROLE_MAP[c.role_hint] === "belle_mere" || ROLE_MAP[c.role_hint] === "mere_compagne" ? 0 : 10);
    if (c.role_hint === "tante") { c.blood_relation = false; c.relationship_variant = "alliance"; }
    n++;
  }
  lines[li] = "window.LEA_CAST_ROLE_EXPANSION = " + JSON.stringify(arr) + ";";
  fs.writeFileSync(f, lines.join("\n"));
  console.log("extension de rôles (audacieuses) :", n);
}
