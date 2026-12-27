#!/usr/bin/env node
/*
 * 200 nouvelles fiches, cinq séries de 40 : trios, soirées à plusieurs, dernier homme sur Terre, belle-mère et ses deux
 * amies, réveils coquins. Textes écrits un par un dans tools/scenes/*.cjs ; ce script donne à chacune un nom unique, un
 * corps complet et un caractère, puis écrit characters-scenes.js. Toutes ont 24 ans ou plus, aucun lien de sang.
 * Relançable, résultat identique. Usage : node tools/scenes.cjs && node tools/sync.cjs
 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const SRC = path.join(__dirname, "..", "android/app/src/main/assets/www"), OUT = path.join(SRC, "characters-scenes.js");
global.window = global.window || {};
vm.runInNewContext(fs.readFileSync(path.join(SRC, "physique-gen.js"), "utf8"), { window: global.window });
const P = window.LeaPhysique, T = require("./temperaments.cjs"), S = (f) => require("./scenes/" + f + ".cjs"), NOMS = S("noms"), LIENS = S("liens");

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const low = (s) => s.charAt(0).toLowerCase() + s.slice(1), fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// ---------- Caractères ----------
// Cinq tempéraments sans variantes dans temperaments.cjs : leur description, et l'archétype le plus proche pour les réactions
const PLUS = {
  sarcastique_piquante: ["piquante", "sarcastique", ["Piquante et vive, elle répond du tac au tac et ne s'attendrit qu'à voix basse.", "Langue bien pendue, regard qui jauge ; ses piques sont sa façon de faire la cour."]],
  timide_troublee: ["troublée", "timide_curieuse", ["Troublée pour un rien, elle rougit, se reprend, et finit toujours par faire ce qu'elle n'osait pas dire.", "Elle perd ses mots quand on la regarde trop longtemps, mais elle ne détourne pas les yeux."]],
  sensuelle_langoureuse: ["langoureuse", "sensuelle_lente", ["Langoureuse, tout en elle prend son temps : la voix, les gestes, les silences.", "Elle bouge comme si la musique n'était que pour elle, et parle tout près."]],
  entreprenante_audacieuse: ["audacieuse", "directe_assuree", ["Audacieuse, elle propose, elle fait le premier pas et s'en amuse.", "Elle va chercher ce qui lui plaît, avec un aplomb chaleureux qui ne force jamais personne."]],
  vulnerabilite_emotive: ["à fleur de peau", "timide_romantique", ["À fleur de peau, elle montre ce qu'elle ressent même quand sa voix tremble.", "Sensible et entière, elle ne sait pas faire semblant, ni aimer à moitié."]],
};
const nature = (key, r) => { const l = PLUS[key] ? PLUS[key][2] : (T.A[key] || {}).nature; if (!l) throw new Error("tempérament inconnu : " + key); return l[Math.floor(r() * l.length)].replace(/’/g, "'"); };
const label = (key) => (PLUS[key] ? PLUS[key][0] : T.A[key].label);
const usedSig = new Set(), counts = {};
function caractere(c, key) {
  const base = PLUS[key] ? PLUS[key][1] : key, res = T.assign(c, usedSig, counts, base), out = T.render(c, res), n = c._nature;
  const txt = (s) => s.split(res.p.nature).join(n).replace("Tempérament de " + c.name.split(" ")[0] + " : " + T.A[base].label, "Tempérament de " + c.name.split(" ")[0] + " : " + label(key));
  return { personality: txt(out.personality), reactions: txt(out.reactions) };
}

// ---------- Noms ----------
const catalogue = []; for (const f of fs.readdirSync(SRC).filter((x) => /^characters.*\.js$/.test(x) && x !== "characters-scenes.js")) {
  const win = {}; new (require("vm").Script)(fs.readFileSync(path.join(SRC, f), "utf8")).runInNewContext({ window: win, console });
  for (const k of Object.keys(win)) if (Array.isArray(win[k])) catalogue.push(...win[k]);
}
const taken = new Set(catalogue.flatMap((c) => [c.name].concat((c.duo || []).map((p) => p.name))).map((x) => fold(String(x || "")))), nP = {}, nN = {};
const ORIG = [["européenne", 52], ["méditerranéenne", 9], ["latine", 7], ["métisse", 8], ["africaine", 6], ["slave", 6], ["est-asiatique", 4], ["sud-asiatique", 3], ["maghrébine", 5]];
ORIG.push(["nordique", 4]);
const ORI_N = ORIG.reduce((s, x) => s + x[1], 0);
function qui(r, group) {
  for (let t = 0; t < 4000; t++) {
    let k = r() * ORI_N, eth = "européenne"; for (const [e, w] of ORIG) { if ((k -= w) < 0) { eth = e; break; } }
    const N = NOMS[eth], least = (list, cnt) => { const m = Math.min(...list.map((x) => cnt[x] || 0)), l = list.filter((x) => (cnt[x] || 0) <= m + (t > 400 ? 2 : 0)); return l[Math.floor(r() * l.length)]; };
    const p = least(N.p, nP), n = least(N.n, nN), full = p + " " + n;
    if (taken.has(fold(full)) || group.some((g) => fold(g.p)[0] === fold(p)[0] || g.n === n || fold(g.p).slice(-3) === fold(p).slice(-3))) continue;
    taken.add(fold(full)); nP[p] = (nP[p] || 0) + 1; nN[n] = (nN[n] || 0) + 1; return { p, n, full, eth };
  }
  throw new Error("plus de noms libres");
}

// ---------- Corps ----------
const MORPH = ["mince", "elancee", "athletique", "equilibree", "sablier", "pulpeuse", "poire", "genereuse", "ronde", "compacte"], CUP = { mince: "ABC", elancee: "BCD", athletique: "BCD", equilibree: "BCD", sablier: "DEF", pulpeuse: "DEF", poire: "BCD", genereuse: "EFG", ronde: "DEFG", compacte: "BCDE" };
const HAIR = { "européenne": ["brun", "chatain", "roux", "blond", "noir"], "nordique": ["blond", "roux", "chatain"], slave: ["blond", "brun", "roux", "chatain"], "méditerranéenne": ["brun", "noir", "chatain"], latine: ["brun", "noir", "chatain"], "métisse": ["brun", "noir", "chatain"] };
const SPORT = /coach|sport|kin[ée]|gym|nage|danse|boxe|volley|marathon|escalade|pompi|ski|surf|cascad|plong|voile|cavali|skipp|armes|athl[èe]te|militaire|capitaine d/i;
const cnt = { m: {}, h: {} };
function corps(id, w, r, group) {
  const free = (list, k, used) => { const l0 = list.filter((x) => !used.includes(x)), l = l0.length ? l0 : list, m = Math.min(...l.map((x) => cnt[k][x] || 0)), l2 = l.filter((x) => (cnt[k][x] || 0) <= m + 1); return l2[Math.floor(r() * l2.length)]; };
  const list = SPORT.test(w.job) ? ["athletique", "elancee", "equilibree", "sablier", "musclee"] : MORPH, morph = free(list, "m", group.map((g) => g.morph)); cnt.m[morph] = (cnt.m[morph] || 0) + 1;
  const cups = (CUP[morph] || "BC").split(""), usedC = group.map((g) => g.cup), cl = cups.filter((x) => !usedC.includes(x)), cup = (cl.length ? cl : cups)[Math.floor(r() * (cl.length || cups.length))];
  let hair = HAIR[w.eth] ? free(HAIR[w.eth], "h", group.map((g) => g.hair)) : "noir"; if (w.age >= 48 && r() < 0.18) hair = "gris"; cnt.h[hair] = (cnt.h[hair] || 0) + 1;
  Object.assign(w, { morph, cup, hair });
  return P.make({ id, name: w.full, age: w.age, ethnicity: w.eth, morph, hairFamily: HAIR[w.eth] || hair === "gris" ? hair : undefined, cup });
}

// ---------- Tenues et lieux (images) ----------
const NUIT = ["short satin nightie", "oversized men's white shirt left unbuttoned", "silk robe loosely tied", "lace-trimmed camisole and matching shorts", "soft ribbed lounge dress", "emerald satin slip", "cotton tank top and shorts", "black silk kimono", "oversized knit sweater slipping off one shoulder", "burgundy satin pyjama shirt"];
const SOIR = ["black cocktail dress, heels", "wine-red wrap dress", "emerald satin slip dress", "sequined mini dress", "backless navy evening dress", "silk blouse and high-waisted trousers", "off-shoulder burgundy evening dress", "fitted ribbed knit dress"];
const JOB = { "virologue": "white lab coat over a fitted blouse", "capitaine d'une unité de survie": "olive tank top, cargo trousers, worn boots", "fermière": "checked shirt tied at the waist, denim shorts", "pilote de brousse": "leather flight jacket, white tank top, khaki trousers", "mécanicienne": "work overalls with the top half tied at the waist, tank top", "astronaute": "blue flight suit half unzipped over a tank top", "gardienne de phare": "thick navy jumper and leggings", "brasseuse": "denim overalls over a crop top", "cheffe d'un convoi à cheval": "leather waistcoat, white shirt, riding boots", "boxeuse": "sports bra and boxing shorts", "infirmière": "light blue nurse tunic", "botaniste": "linen shirt and rolled-up trousers, barefoot", "danseuse étoile": "black leotard and a long wrap skirt", "conductrice de train": "railway jacket over a striped top, jeans", "ingénieure en cryogénie": "white lab coat over a grey turtleneck", "directrice d'entreprise": "tailored blazer over a satin camisole, pencil skirt", "juge": "black silk blouse, high-waisted trousers", "héritière": "silk robe over a swimsuit" };
const CASUAL = ["fitted jeans and a loose linen shirt", "leather jacket over a crop top, slim jeans", "wrap dress with a deep neckline", "tank top and cargo trousers", "cashmere sweater and a pencil skirt", "soft knit dress and boots", "men's flannel shirt and shorts", "denim shirt and high-waisted shorts"];
const LIEUX = { chambre: ["cozy bedroom with a large bed", "bright kitchen in the morning", "bathroom with warm light"], hotel: ["hotel room with a large bed", "hotel bathroom", "hotel balcony at night"], chalet: ["wooden mountain chalet by the fire", "cozy bedroom with a large bed", "snowy terrace"], salon: ["warm living room with a sofa", "home kitchen", "cozy bedroom with a large bed"], defaut: ["warm living room with a sofa", "cozy bedroom with a large bed", "quiet terrace at dusk"] };
const EN_LIEU = { cabinet: "medical office", rue: "city street in the evening", bureau: "office after hours", studio: "small cozy studio flat", cuisine: "home kitchen", garage: "garage workshop", plage: "sandy beach", atelier: "artist's studio", archives: "archive room", bar: "dim bar", librairie: "old library", tente: "campsite in the evening", palier: "apartment landing", gym: "gym", jardin: "greenhouse garden", magasin: "small shop", boutique: "clothes shop", reunion: "meeting room", terrasse: "rooftop terrace", scene: "theatre dressing room", spa: "wood-panelled spa", train: "train compartment", foret: "forest clearing", bateau: "boat deck", montagne: "mountain path", club: "night club" };
const some = (l, r, n) => { const a = l.slice(), o = []; while (o.length < n) o.push(a.splice(Math.floor(r() * a.length), 1)[0]); return o; };

// ---------- Texte ----------
const VOY = /^[AEIOUYHÉÈÊÂÎÔ]/i;
function fill(t, m) { return t.replace(/(?<![\wÀ-ÿ])(de|que) \{([ABCDN])\}/g, (z, a, k) => (VOY.test(m[k]) ? (a === "de" ? "d'" : "qu'") : a + " ") + m[k]).replace(/\{([ABCDN])\}/g, (z, k) => m[k]); }
// Des guillemets dans les guillemets (« Le programme disait « un beau garçon » ») coupaient la réplique en deux
const dire = (t, m) => fill(t, m).replace(/« ?([^«»]*?) ?»/g, "“$1”");
const all = [];

// ---------- Personnages seuls ----------
const ROLE = { "belle-mere": "Femme de ton père", "belle-soeur": "Ta belle-sœur", "belle-fille": "Ta belle-fille", "amie-de-ta-compagne": "Meilleure amie de ta compagne", colocataire: "Ta colocataire", voisine: "Ta voisine", collegue: "Ta collègue", "tante-alliance": "Tante par alliance", ex: "Ton ex", patronne: "Ta patronne", amie: "Ta meilleure amie", secretaire: "Ta secrétaire", commercante: "Commerçante du quartier", rencontre: "Rencontre" };
function solo(o) {
  const r = rng(hash(o.id)), q = qui(r, []), w = Object.assign(q, { age: o.age, job: o.job }), g = corps(o.id, w, r, []), m = { N: q.p }, nat = nature(o.temp, r);
  const role = o.mere ? "Mère de ta compagne" : ROLE[o.role], greeting = "*" + fill(o.open, m) + "*\n« " + dire(o.dit, m) + " »", titre = o.titre + " — " + q.full, hist = fill(o.hist, m), lien = fill(o.lien, m);
  const c = { id: o.id, name: q.full, age: o.age, title: titre, role_hint: o.mere ? "mere-de-ma-compagne" : o.role, tags: [], cover: "", gallery: [], greeting, scenario: "", _nature: nat, physique: g.physique };
  c.scenario = ["💜 Scénario : " + titre, "", "Personnage : " + q.full + ", " + o.age + " ans", "Rôle : " + role, "", o.serie === "reveil" ? "🤝 Ce que vous aviez convenu" : "📖 Son histoire", hist, "", "🔗 Lien avec toi", lien, "", "🏠 Scénario de départ", greeting, "", "💬 Dynamique",
    o.serie === "reveil" ? q.p + " te réveille en passant directement à l’acte, sans attendre ton « oui », en commençant à te sucer dès le réveil, à son rythme et selon son caractère. Un « non », ou un « attends » clair, et elle s'arrête aussitôt, sans se vexer. Cadre adulte consensuel 18+."
      : "Personne n'est obligé de rien, et c'est ce qui rend tout possible. " + q.p + " veut d'abord savoir qui tu es ; le désir vient de votre solitude, de la surprise et du temps passé ensemble. Le monde vide existe vraiment autour de vous : ses lieux, ses manques, ses petites joies. Un « non » arrête tout. Cadre adulte consensuel 18+."].join("\n");
  const k = caractere(c, o.temp), tag = o.serie === "reveil" ? "réveil coquin" : "dernier homme";
  Object.assign(c, { tags: [...new Set([tag, label(o.temp)].concat(o.serie === "reveil" ? [low(role).replace(/^(?:ta|ton) /, "")] : ["fin du monde"], [o.job.length < 26 ? o.job : ""], g.tags, ["personnage inédit", "nsfw"]).filter(Boolean))],
    personality: k.personality.replace(/\n\nRôle : [^\n]*\n/, "\n\nRôle : " + role + ".\nProfession : " + o.job + ".\n"), reactions: k.reactions, temperament: o.temp,
    relationship_classification: /belle|tante/.test(o.role) || o.mere ? "alliance" : "non_familial", blood_relation: false, family_relation: false, relationship_variant: "role_defined",
    appearance: g.appearance, body: g.body, looks_en: g.looks_en, Poitrine: g.poitrine, ethnicity: q.eth, decor: o.decor, opening_action: fill(o.open, m),
    outfits: o.serie === "reveil" ? some(NUIT, r, 3) : [JOB[o.job]].filter(Boolean).concat(some(CASUAL, r, 3)).slice(0, 3), places: LIEUX[o.decor] || [EN_LIEU[o.decor]].filter(Boolean).concat(LIEUX.defaut).slice(0, 3),
    system_extra: "Tu incarnes exclusivement " + q.full + ", " + o.age + " ans, personnage adulte. Rôle : " + role + ". Garde ton tempérament (" + label(o.temp) + ") et tes réactions propres.\n\nSCÈNE ACTIVE — point de départ obligatoire : " + greeting.replace(/\s+/g, " ") +
      "\n\nNe décide jamais des gestes, paroles ou pensées du joueur. Un refus clair arrête immédiatement l'initiative.", adultConfirmed: true });
  delete c._nature; all.push(c);
}

// ---------- Deux femmes au premier plan, et jusqu'à deux autres ----------
const NB = ["", "", "Deux", "Trois", "Quatre"];
function groupe(o) {
  const r = rng(hash(o.id)), g = []; o.gens.forEach((x, i) => { const q = qui(r, g); Object.assign(q, x); q.k = "ABCD"[i]; q.g = corps(o.id + "_" + i, q, r, g); q.nat = nature(q.temp, r); g.push(q); });
  const m = {}; g.forEach((q) => { m[q.k] = q.p; }); const f = (t) => fill(t, m), [A, B] = g, plus = g.slice(2), name = A.p + " & " + B.p;
  if (taken.has(fold(name))) throw new Error("duo en double : " + name); taken.add(fold(name));
  const tous = g.map((q) => q.p), liste = tous.slice(0, -1).join(", ") + " et " + tous[tous.length - 1], titre = o.titre + " — " + (g.length > 2 ? tous.slice(0, -1).join(", ") + " & " + tous[tous.length - 1] : name);
  const greeting = "*" + f(o.open) + "*\n" + o.dit.map((d, i) => "[" + g[i].p + "] : « " + dire(d, m) + " »").join("\n"), full = (q) => q.full + " (" + q.age + " ans, " + q.job + ")", rel = f(o.rel) + ", sans aucun lien de famille";
  const pers = (q) => ({ name: q.full, age: q.age, role: q.job, temperament: q.temp, appearance: q.g.appearance, body: q.g.body, looks_en: q.g.looks_en, Poitrine: q.g.poitrine, ethnicity: q.eth, physique: q.g.physique });
  const y = B.age < A.age ? B : A;
  const c = { id: o.id, name, age: Math.min(...g.map((q) => q.age)), title: titre, role_hint: "duo", duo_type: o.type,
    tags: [...new Set([o.tag, "duo", g.length + " femmes"].concat(o.tags || [], g.map((q) => label(q.temp)).slice(0, 3), ["personnage inédit", "nsfw"]))], cover: "", gallery: [], greeting,
    scenario: ["💜 Scénario : " + titre, "", "Personnages : " + g.map(full).join(", ").replace(/, (?=[^()]*\([^()]*\)$)/, " et "), "Relation : " + rel, "", "📖 Leur histoire", g.map((q) => q.p + ", " + q.age + " ans, " + q.job + " : " + low(q.nat.replace(/(?:…|\.) (?=\S)/g, ", "))).join(" ") + " " + f(o.hist), "",
      "🔗 Lien avec toi", f(o.lien), "", "🏠 Scénario de départ", greeting, "", "💬 Dynamique",
      (g.length > 2 ? NB[g.length] + " femmes adultes et libres, venues exprès ; " + A.p + " et " + B.p + " mènent la soirée, " + plus.map((q) => q.p).join(" et ") + (plus.length > 1 ? " s'en mêlent" : " s'en mêle") + " à leur façon." : "Deux femmes adultes et libres, chacune avec sa voix et son caractère ; elles prennent des initiatives, se taquinent et savent ce qu'elles veulent.").replace("à leur façon", plus.length === 1 ? "à sa façon" : "à leur façon") +
        (o.gaies ? " Un peu gaies au début, elles restent lucides et savent très bien ce qu'elles font." : "") + " Chacune peut dire non pour elle seule ; un « non » de toi arrête tout. Cadre adulte consensuel 18+."].join("\n"),
    personality: "🌸 " + (g.length > 2 ? "Groupe" : "Duo") + " : " + g.map((q) => q.full + " (" + q.age + " ans)").join(", ").replace(/, (?=[^,]*$)/, " et ") + ", " + f(o.rel) + ".\n\n" + g.map((q) => "- " + q.p + ", " + q.job + " : " + q.nat).join("\n") +
      "\n\nElles parlent chacune à leur tour, avec des voix bien distinctes, et peuvent accepter, refuser ou faire attendre selon leur caractère. Cadre adulte 18+.",
    temperament: A.temp, appearance: g.map((q) => "👯 " + q.full + "\n" + q.g.appearance).join("\n\n"), body: y.g.body, looks_en: y.g.looks_en, Poitrine: y.g.poitrine, physique: y.g.physique, ethnicity: y.eth, duo: [pers(A), pers(B)],
    blood_relation: false, duo_blood: false, decor: o.decor, opening_action: f(o.open),
    system_extra: "Tu incarnes " + NB[g.length].toUpperCase() + " personnages adultes à la fois : " + liste + ", " + f(o.rel) + ", sans aucun lien de famille.\n\nÉcris chaque réplique sur sa ligne, précédée du prénom entre crochets (" + tous.map((x) => "[" + x + "] : « … »").join(" / ") + "), avec les gestes de chacune entre astérisques.\n\n" +
      "SCÈNE ACTIVE — point de départ obligatoire : " + greeting.replace(/\s+/g, " ") + "\n\nNe décide jamais des gestes, paroles ou pensées du joueur. Un refus clair arrête immédiatement l'initiative.", adultConfirmed: true };
  if (plus.length) c.autres = plus.map(pers);
  all.push(c);
}
const num = (i) => String(i + 1).padStart(2, "0");
/** Âges de n femmes entre lo et hi : tous différents, ordre propre à la fiche. */
function ages(id, lo, hi, n) { const r = rng(hash(id + ":ages")), step = (hi - lo) / (n - 1), l = Array.from({ length: n }, (_, i) => Math.round(lo + i * step)); for (let i = n - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }

S("trio").forEach((x, i) => { const id = "trio_scene_" + num(i), a = ages(id, x[7], x[8], 2);
  groupe({ id, titre: x[0], type: x[1], rel: x[2], gens: [{ job: x[3], temp: x[4], age: a[0] }, { job: x[5], temp: x[6], age: a[1] }], decor: x[9], open: x[10], dit: [x[11], x[12]], hist: x[13], lien: x[14], tag: "trio" }); });
S("orgie").forEach((x, i) => { const id = "orgie_" + num(i), a = ages(id, x[10], x[11], 4); if (/divorcées/.test(x[0])) a.sort((p, q) => q - p);
  groupe({ id, titre: x[0], type: "amies", rel: x[1], gens: [0, 1, 2, 3].map((k) => ({ job: x[2 + 2 * k], temp: x[3 + 2 * k], age: a[k] })), decor: x[12], open: x[13], dit: [x[14], x[15], x[16]], hist: x[17], lien: x[18], tag: "orgie", tags: ["soirée à plusieurs"] }); });
S("dernier").solo.forEach((x, i) => solo({ id: "dernier_homme_" + num(i), serie: "dernier", titre: x[0], role: x[1], job: x[2], temp: x[3], age: x[4], decor: x[5], open: x[6], dit: x[7], hist: x[8], lien: x[9] }));
S("dernier").duo.forEach((x, i) => groupe({ id: "dernier_homme_" + num(i + 32), titre: x[0], type: "amies", rel: x[1], gens: [{ job: x[2], temp: x[3], age: x[6] }, { job: x[4], temp: x[5], age: x[7] }], decor: x[8], open: x[9], dit: [x[10], x[11]], hist: x[12], lien: x[13], tag: "dernier homme", tags: ["fin du monde"] }));
S("bellemere").forEach((x, i) => { const id = "belle_mere_amies_" + num(i), [jB, tB] = [x[4], x[5]], a = x[8], mere = x[1] === "C"; if (!LIENS.par[x[0]]) throw new Error("lien : " + x[0]);
  groupe({ id, titre: x[0], type: "belle_mere_amies", rel: (mere ? "la mère de ta compagne ({A}) et ses deux amies, {B} et {C}" : "ta belle-mère {A} et ses deux amies, {B} et {C}"), gens: [{ job: x[3], temp: x[2], age: a[0] }, { job: jB, temp: tB, age: a[1] }, { job: x[6], temp: x[7], age: a[2] }],
    decor: x[9], open: x[10], dit: [x[11], x[12], x[13]], hist: x[14], lien: LIENS.par[x[0]], tag: "belle-mère et ses amies", tags: [mere ? "mère de ta compagne" : "femme de ton père"], gaies: true }); });
S("reveil").forEach((x, i) => solo({ id: "reveil_" + num(i), serie: "reveil", titre: x[0], role: x[1], job: x[2], temp: x[3], age: x[4], decor: x[5], open: x[6], dit: x[7], hist: x[8], lien: x[9], mere: x[10] === "C" }));

if (all.length !== 200) throw new Error(all.length + " fiches");
fs.writeFileSync(OUT, "/* Généré par tools/scenes.cjs — textes dans tools/scenes/ */\nwindow.LEA_CAST_SCENES = [\n" + all.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n");
console.log(all.length + " fiches, " + all.reduce((s, c) => s + (c.duo ? 2 + (c.autres || []).length : 1), 0) + " femmes, " + Math.round(fs.statSync(OUT).size / 1024) + " Ko");
