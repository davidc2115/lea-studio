// Chaîne complète du dialogue (consigne envoyée + corrections de la réponse) avec un modèle simulé, pour TOUTES les fiches.
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const W = fileURLToPath(new URL("../android/app/src/main/assets/www/", import.meta.url));
let src = fs.readFileSync(W + "native-api.js", "utf8");
const hook = "await callNvidia(nvKeys, sys + ts, hist)";
assert.equal(src.split(hook).length, 2);
src = src.replace(hook, "(window.__cap = { sys: sys + ts, hist }, window.__reply)")
  .replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply, tempGroup }; window.leaIsDuo = (c) =>");
const store = {};
const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx); for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx); vm.runInContext(src, ctx);
const all = [];
all.push(...loadCatalogue(W));
const st = { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" };
async function run(c, msgs, reply) { ctx.__reply = reply; ctx.__cap = null; const r = await ctx.__x.generateReply(c, msgs, st, c.id); return { out: r.reply, sys: ctx.__cap.sys, last: ctx.__cap.hist[ctx.__cap.hist.length - 1].content }; }
const hero = all.find((c) => /Valérie Dorian/.test(c.name));
const base = [{ role: "assistant", content: "*Je pose ma tasse.*", ts: 1 }, { role: "user", content: "je continue de te caresser", ts: 2 }];

test("« il » impersonnel ou autre personne reste « il » ; le joueur devient « tu »", async () => {
  const keep = ["Il fait froid dehors. Il est tard.", "Mon mari dort encore. Il travaille trop.", "Elle est à l'étage. Elle ne nous entend pas."];
  for (const k of keep) { const { out } = await run(hero, base, "*Je regarde la porte. " + k + "*\n« Viens près de moi, on a le temps. »"); assert.ok(out.includes(k), out); }
  for (const [a, b] of [["Il ne recule pas, tant mieux.", "Tu ne recules pas, tant mieux."], ["Il joue avec le feu et il adore ça.", "Tu joues avec le feu et tu adores ça."], ["Il a franchi la porte, il ne recule plus.", "Tu as franchi la porte, tu ne recules plus."]]) {
    const { out } = await run(hero, base, "*Je pose ma main sur ton torse.*\n« Viens plus près. »\n(" + a + ")"); assert.ok(out.includes("(" + b + ")"), out);
  }
});
test("une pensée ou un geste sans marqueur n'est pas transformé en parole", async () => {
  const { out } = await run(hero, base, "« Tu as raison. » Tu ne recules pas, tant mieux.\n\n*Je me penche vers ton cou.*");
  assert.match(out, /\(Tu ne recules pas, tant mieux\.\)/);
});
test("les notes internes ne sont pas relues comme le message du joueur", async () => {
  const { sys } = await run(hero, [base[0], { role: "user", content: "je te rejoins", ts: 2 }, { role: "assistant", content: "*Je me mets à genoux devant toi et je prends ton sexe en bouche.*\n« Hmm. »" }, { role: "user", content: "Tu as pensé à appeler ta cousine pour Noël" }], "*Je me relève.*\n« Oui, demain. »");
  assert.doesNotMatch(sys, /Il parle de :/);
});
test("chaque fiche : adulte, lien, caractère, rythme de son tempérament, sans consigne contradictoire", async () => {
  const bad = [];
  for (const c of all) {
    if (!(Number(c.age) >= 18)) bad.push(c.id + " âge");
    if (ctx.leaIsDuo(c)) continue;
    const { sys, last, out } = await run(c, [{ role: "assistant", content: c.greeting || "*Je te regarde.*", ts: 1 }, { role: "user", content: "je pose ma main sur ta hanche , ça te dérange ?", ts: 2 }], "*Je pose ma main sur la tienne.*\n« Non. Enfin… je m'y attendais pas. »\n(Tu as les mains chaudes.)");
    const g = ctx.__x.tempGroup(c), lead = /- Tu mènes : à chaque réponse/.test(sys), brake = /Tu avances à ton rythme|PEU À PEU/.test(sys);
    if (!/TON CARACTÈRE/.test(sys)) bad.push(c.id + " caractère");
    if (!/- Toi : [^\n]* ; /.test(sys)) bad.push(c.id + " lien");
    if (lead !== (g === "audace") || (lead && brake)) bad.push(c.id + " rythme");
    if ((g === "reservee" || g === "froide") && /envie dite clairement/.test(sys)) bad.push(c.id + " poussée à se déclarer");
    if (!/60 à 120 mots/.test(sys) || !/60 à 120 mots/.test(last) || !/\]$/.test(last.trim())) bad.push(c.id + " longueur ou note coupée");
    if (!/pose sa main sur la tienne/.test(c.greeting || "") && (!/\*[^*]+\*/.test(out) || !/«[^»]+»/.test(out) || !/\([^)]+\)/.test(out))) bad.push(c.id + " forme");
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test("audacieuse : elle poursuit son propre geste, sans rendre la main ; un refus coupe l'initiative ; une réservée n'est pas poussée", async () => {
  const maelle = all.find((c) => c.id === "au_af_04");
  const conv = (u) => [{ role: "assistant", content: "*Je te pousse vers le canapé et je déboutonne ta chemise.*\n« Alors découvre. Je suis déjà à toi. »", ts: 1 }, { role: "user", content: u, ts: 2 }];
  const rep = "*Je finis d'ouvrir ta chemise et je m'assois sur toi, le regard planté dans le tien, sans te laisser le temps de répondre.*\n(Il ne perd pas de temps, celui-là. Ça lui plaît visiblement.)\n« Allez, ne te retiens pas. »";
  const a = await run(maelle, conv("je continue viens me découvrir"), rep);
  assert.match(a.last, /Ton dernier geste : « [Jj]e (?:déboutonne|te pousse)[^»]*» : il est FAIT\. Ne le refais pas/); assert.match(a.last, /c'est toi qui agis/); assert.match(a.last, /feu vert/);
  assert.match(a.out, /Tu ne perds pas de temps\. Ça te plaît visiblement/); assert.ok(!/ne te retiens pas/.test(a.out), a.out);
  for (const no of ["non, arrête", "attends, pas maintenant", "je ne veux pas"]) assert.ok(!/Ton dernier geste|feu vert/.test((await run(maelle, conv(no), rep)).last), no);
  const shy = all.find((c) => ctx.__x.tempGroup(c) === "reservee" && !ctx.leaIsDuo(c));
  assert.ok(!/Ton dernier geste|feu vert/.test((await run(shy, conv("viens"), rep)).last));
});

test("pensée répétée à un mot près retirée ; pensée nouvelle gardée ; « je coller » corrigé", async () => {
  const maelle = all.find((c) => c.id === "au_af_04");
  const conv = [{ role: "assistant", content: "*Je recule vers le canapé.*\n(Tu ne perds pas de temps.)", ts: 1 }, { role: "user", content: "je m'assois près de toi", ts: 2 }, { role: "assistant", content: "*Je pose ma tête sur ton épaule.*\n« J'aime bien ce canapé. »", ts: 3 }, { role: "user", content: "moi aussi", ts: 4 }];
  const base = "*Je prends ta main et je coller mes hanches contre toi.*\n\n« Alors reste un peu avec moi ce soir. »\n\n";
  const a = await run(maelle, conv, base + "(Tu ne perds vraiment pas de temps, David.)");
  assert.ok(!/perds/.test(a.out), a.out); assert.match(a.out, /je colle mes hanches/);
  assert.match((await run(maelle, conv, base + "(J'avais presque oublié cette odeur de café.)")).out, /odeur de café/);
});
