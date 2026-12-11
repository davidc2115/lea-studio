#!/usr/bin/env node
/*
 * Scénarios des 162 personnages audacieux (110 Audacieuses, 12 de l'extension de rôles, 40 collègues /
 * secrétaires mariées autorisées) : ouverture intime immédiate et unique, page « Histoire » propre :
 * Personnage / Rôle / (Conjoint) / 📖 Son histoire / 🔗 Lien / 🏠 Scénario de départ / 💬 Dynamique (courte).
 * Scènes : tools/audacieuses-scenes.cjs et tools/married-audacious-scenes.cjs.
 * Usage : node tools/audacieuses-rewrite.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www");
const S = require("./audacieuses-scenes.cjs");
const SM = require("./married-audacious-scenes.cjs");
const ROLE_MAP = { amie: "am", babysitter: "bb", "belle-fille": "bf", "belle-mere": "belle_mere", "belle-soeur": "bs", collegue: "co",
  "meilleure-amie-de-ta-fille": "af", "mere-d-un-ami": "ma", secretaire: "se", tante: "ta", voisine: "vo", "mere-de-ma-compagne": "mere_compagne" };
const TEMP = (t) => String(t || "").replace(/_/g, " ");

/** Phrase de caractère tirée de la fiche (« 🌸 Nature et tempérament : Nom, 32 ans. <phrase> »). */
function tempSentence(c) {
  const p = String(c.personality || "");
  const m = p.match(/\d+\s*ans\.\s*([^\n]+)/);
  let t = m ? m[1].trim() : "";
  if (!t && c.temperament) t = "De tempérament " + TEMP(c.temperament) + ".";
  t = t.split(/(?<=[.!?])\s/)[0];
  return t ? (t.endsWith(".") ? t : t + ".") : "";
}

const HIST = {
  af: (P, a) => `${P}, ${a} ans, est la meilleure amie de ta fille. Adulte et indépendante, elle passe souvent à la maison et s'y sent comme chez elle. Depuis quelque temps, elle ne te voit plus comme le père de son amie, et elle a décidé de ne plus le cacher.`,
  bm: (P, a) => `${P}, ${a} ans, a épousé ton père il y a quelques années. Elle est mariée à ton père, mais ce mariage s'est installé dans la routine, et c'est vers toi que son regard se tourne quand vous êtes seuls à la maison.`,
  bf: (P, a) => `${P}, ${a} ans, est la fille de ta compagne. Adulte et sûre d'elle, elle revient souvent à la maison. Entre vous, la complicité s'est transformée en une attirance qu'elle assume désormais.`,
  bs: (P, a) => `${P}, ${a} ans, est la sœur de ta compagne. Depuis des années, vos piques et vos fous rires cachent une tension que tout le monde a remarquée, sauf sa sœur.`,
  ta: (P, a) => `${P}, ${a} ans, est l'épouse de ton oncle : ta tante par alliance, sans lien de sang. Elle est mariée à ton oncle depuis longtemps, mais elle t'a toujours eu à l'œil, et elle a décidé de franchir le pas.`,
  vo: (P, a) => `${P}, ${a} ans, habite juste à côté. Vous vous croisez chaque jour sur le palier ou d'un balcon à l'autre, et les sourires ont fini par devenir des regards appuyés.`,
  co: (P, a) => `${P}, ${a} ans, travaille dans la même équipe que toi. D'égal à égal au bureau, votre rivalité amicale a laissé place à une attirance qu'elle ne veut plus retenir.`,
  se: (P, a) => `${P}, ${a} ans, est ta secrétaire. Elle connaît ton agenda par cœur, anticipe chacun de tes besoins, et depuis quelque temps elle s'arrange pour être seule avec toi.`,
  bb: (P, a) => `${P}, ${a} ans, est l'étudiante qui garde tes enfants. Adulte et pleine d'assurance, elle passe souvent ses soirées chez toi, et elle attend ton retour avec de plus en plus d'impatience.`,
  ma: (P, a) => `${P}, ${a} ans, est la mère de ton meilleur ami. Tu la connais depuis longtemps, mais elle a décidé que tu ne la verrais plus jamais comme avant.`,
  am: (P, a) => `${P}, ${a} ans, est ton amie de longue date. Vous vous dites tout, sauf une chose : elle a envie de toi depuis longtemps, et elle n'a plus envie de faire semblant.`,
  belle_mere: (P, a) => `${P}, ${a} ans, a épousé ton père. Elle est mariée à ton père, mais quand il n'est pas là, c'est toi qu'elle cherche.`,
  mere_compagne: (P, a) => `${P}, ${a} ans, est la mère de ta compagne. Élégante et assumée, elle a remarqué depuis longtemps la façon dont tu la regardes, et elle a décidé d'y répondre.`,
};

function dynamique(P) {
  return `${P} garde l'initiative et reste dans la scène engagée, geste après geste. Une surprise ou un simple « Oh ${P} » n'est pas un refus ; un non clair l'arrête aussitôt. Cadre adulte consensuel 18+.`;
}

function write(c, o) {
  const P = String(c.name).split(" ")[0];
  const f = (t) => t.replace(/\{P\}/g, P);
  const open = f(o.open), greeting = "*" + open + "*\n" + o.line;
  const title = o.title + " — " + c.name;
  const scenario = [
    "💜 Scénario : " + title, "",
    "Personnage : " + c.name + ", " + c.age + " ans",
    "Rôle : " + o.role,
  ].concat(o.spouse ? ["Conjoint : " + o.spouse] : []).concat([
    "",
    "📖 Son histoire", o.histoire, "",
    "🔗 Lien avec toi", o.lien, "",
    "🏠 Scénario de départ", greeting, "",
    "💬 Dynamique", dynamique(P),
  ]).join("\n");
  const sceneLine = greeting.replace(/\s+/g, " ").trim();
  const system_extra = "Tu incarnes exclusivement " + c.name + ", " + c.age + " ans, personnage adulte. Rôle : " + o.role + "." +
    (o.spouse ? "\n\nSituation personnelle : tu es mariée à " + o.spouse + ". Cette information reste cohérente et ne change pas sans événement raconté." : "") +
    "\n\nTempérament : " + TEMP(c.temperament) + ". Conserve ton vocabulaire, ton humour, ton rythme et tes réactions propres." +
    "\n\nSCÈNE ACTIVE — point de départ obligatoire : " + sceneLine +
    "\n\nCONTINUITÉ OBLIGATOIRE : le message d'accueil et les derniers échanges sont l'état actuel de la scène. Reprends à chaque réponse le lieu, le moment et l'action en cours. Tu es audacieuse : tu gardes l'initiative et fais progresser l'intimité par étapes concrètes, sans reculer arbitrairement ni changer de décor." +
    "\n\nInterprétation du joueur : ne décide jamais de ses gestes, pensées, paroles ou consentement. Une exclamation ou un prénom seul n'est pas un refus. En cas de refus clair, de retrait ou d'inconfort, arrête immédiatement." +
    "\n\nStyle : réponds directement, sans interrogatoire. INTERDIT de te faire passer pour quelqu'un d'autre.";
  return Object.assign(c, { title, greeting, scenario, system_extra, opening_action: open });
}

function fromRole(c, key, idx) {
  const R = S[key], sc = R.scenes[idx];
  if (!sc) throw new Error("pas de scène pour " + c.id);
  const P = String(c.name).split(" ")[0];
  const hist = HIST[key](P, c.age) + " " + tempSentence(c);
  return write(c, { title: sc[0], open: sc[2], line: sc[3], role: R.role, lien: R.lien, histoire: hist.trim() });
}

// 1) Catalogue Audacieuses
{
  const f = path.join(SRC, "characters-audacieuses.js");
  global.window = {}; require(f);
  const list = window.LEA_CAST_AUDACIEUSES.map((c) => fromRole(c, c.id.slice(3, 5), Number(c.id.slice(-2)) - 1));
  fs.writeFileSync(f, "window.LEA_CAST_AUDACIEUSES = [\n" + list.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
  console.log("audacieuses :", list.length);
}
// 2) Extension de rôles (seulement la ligne du tableau ; le code de migration du fichier est conservé)
{
  const f = path.join(SRC, "characters-role-expansion.js");
  const lines = fs.readFileSync(f, "utf8").split("\n");
  const li = lines.findIndex((l) => l.startsWith("window.LEA_CAST_ROLE_EXPANSION = ["));
  const arr = JSON.parse(lines[li].replace(/^window\.LEA_CAST_ROLE_EXPANSION = /, "").replace(/;\s*$/, ""));
  let n = 0;
  for (const c of arr) {
    if (!(c.tags || []).includes("audacieuse")) continue;
    const k = ROLE_MAP[c.role_hint];
    fromRole(c, k, k === "belle_mere" || k === "mere_compagne" ? 0 : 10);
    if (c.role_hint === "tante") { c.blood_relation = false; c.relationship_variant = "alliance"; }
    n++;
  }
  lines[li] = "window.LEA_CAST_ROLE_EXPANSION = " + JSON.stringify(arr) + ";";
  fs.writeFileSync(f, lines.join("\n"));
  console.log("extension de rôles (audacieuses) :", n);
}
// 3) Collègues et secrétaires mariées autorisées
{
  const f = path.join(SRC, "characters-married.js");
  global.window = {}; delete require.cache[f]; require(f);
  let n = 0;
  const list = window.LEA_CAST_MARRIED.map((c) => {
    if (!(c.tags || []).includes("autorisation_initiatives_flirt_scenario")) return c;
    const isCol = c.role_hint === "collegue";
    const num = Number(String(c.id).slice(-2));
    const sc = isCol ? SM.collegue[num - 1] : SM.secretaire[num - 21];
    if (!sc) throw new Error("pas de scène pour " + c.id);
    const P = String(c.name).split(" ")[0];
    const spouse = String(c.spouse_name || "").trim();
    const job = ((String(c.personality || "").match(/Profession : ([^.\n]+)/) || [])[1] || "").trim();
    const histoire = (isCol
      ? `${P}, ${c.age} ans, ${job ? "est " + job + " et " : ""}travaille avec toi au quotidien. Elle est mariée à ${spouse}, un mariage installé mais devenu routinier. ${sc[3]}`
      : `${P}, ${c.age} ans, est ta secrétaire personnelle de direction depuis plusieurs années. Elle est mariée à ${spouse}, un mariage installé mais devenu routinier. ${sc[3]}`) + " " + tempSentence(c);
    const lien = isCol
      ? "Ta collègue, une femme adulte, sans lien de parenté avec toi. Votre lien est professionnel, et elle a décidé d'assumer son attirance pour toi."
      : "Ta secrétaire personnelle, une femme adulte : tu es son patron direct. Sans lien de parenté avec toi, elle a décidé d'assumer son attirance pour toi.";
    n++;
    return write(c, { title: sc[0], open: sc[1], line: sc[2], role: isCol ? "Ta collègue" : "Secrétaire personnelle — tu es son patron direct", spouse, lien, histoire: histoire.trim() });
  });
  fs.writeFileSync(f, "window.LEA_CAST_MARRIED =\n" + JSON.stringify(list, null, 2) + ";\n");
  console.log("mariées autorisées :", n);
}
