// Fil du récit (lieux, gestes et sujets usés) et contrôle de TOUS les personnages, avec un modèle simulé.
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const W = fileURLToPath(new URL("../android/app/src/main/assets/www/", import.meta.url));
let src = fs.readFileSync(W + "native-api.js", "utf8");
const hook = "await callNvidia(nvKeys, sys + ts, hist)"; assert.equal(src.split(hook).length, 2);
src = src.replace(hook, "(window.__n = (window.__n || 0) + 1, window.__cap = { sys: sys + ts, hist }, window.__reply)").replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply, positionNow, roleKeyOf, sceneToEtat, loadEtat }; window.leaIsDuo = (c) =>");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController, fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const F = ctx.leaFil, U = (content, ts) => ({ role: "user", content, ts }), A = (content, ts) => ({ role: "assistant", content, ts }), O = { user: "David", known: true };
const all = [JSON.parse(JSON.stringify(vm.runInNewContext("(" + src.match(/const LEA = (\{[^\n]*\});/)[1] + ")")))];
for (const f of fs.readdirSync(W).filter((x) => /^characters.*\.js$/.test(x))) { const m = fs.readFileSync(W + f, "utf8").match(/^window\.\w+\s*=\s*([\s\S]*?);?\s*$/); if (m) { try { all.push(...JSON.parse(m[1])); } catch (_) { /* autre format */ } } }
const chars = [...new Map(all.map((c) => [String(c.id), c])).values()], lea = chars[0];
const ask = async (c, m, r) => { ctx.__reply = r; ctx.__n = 0; ctx.__cap = null; const x = await ctx.__x.generateReply(c, m.map((y, i) => Object.assign({}, y, { ts: i + 1 })), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }, c.id); return { out: x.reply, sys: ctx.__cap.sys, last: ctx.__cap.hist.at(-1).content }; };
const tour = [U("va te mettre dans le salon près du feu"), A("*Je m'installe sur le canapé, près de la cheminée.* « Merci. »"), U("tu peux aller voir dans la chambre de ma fille, il y a des vêtements secs"), A("*Je me lève et je me dirige vers le couloir.* « D'accord. » *J'hésite devant la porte, puis je pousse doucement pour entrer.*"), U("n'hésite pas à fouiller")];

test("lieux : elle n'entre pas deux fois dans la même pièce, et le modèle sait où ils sont", () => {
  const s = F.state(tour); assert.equal(s.room, "chambre"); assert.equal(s.inside, true); assert.equal(s.sit, false);
  const r = F.fix("*Je pousse la porte et je passe sur le seuil, les pieds encore humides.* « Tu crois qu'elle a des trucs à ma taille ? » *J'ouvre le premier tiroir et je cherche un pull.*", tour, O);
  assert.ok(!/seuil|pousse la porte|pieds encore/.test(r), r); assert.match(r, /J'ouvre le premier tiroir/);
  assert.match(F.note(tour, {}), /DÉJÀ dans la chambre/);
  const back = [...tour, A("*Je sors de la chambre et je regagne le salon.* « Voilà. »"), U("viens au chaud")]; assert.equal(F.state(back).room, "salon");
  assert.ok(!/sors de la chambre/.test(F.fix("*Je sors de la chambre, les vêtements serrés contre moi, et je m'approche du feu.* « Ça va déjà mieux, merci. »", back, O)));
  const deux = [A("*J'entre dans ma chambre et je jette mon sac.* « Attends-moi. »"), U("viens plutôt dans la mienne")], t = "*J'entre dans ta chambre derrière toi, sans allumer.* « C'est ici que tu dors ? »"; assert.equal(F.fix(t, deux, O), t); // deux chambres différentes
});
test("gestes, compléments et remerciements répétés retirés, sans phrase bancale", () => {
  const h = [A("*Je me cale contre le dossier du canapé et je tire les manches du sweat sur mes poignets.* « Merci, c'est gentil. »"), U("de rien"), A("*Je regarde le feu, un peu moins figée qu'au début.* « Merci encore. Tu es gentil. »"), U("c'est normal"), A("*Je m'appuie contre le dossier du canapé et je tire les manches du sweat.* « Je me sens bien ici. »"), U("tant mieux")];
  const r = F.fix("« Merci pour tout. J'ai appelé ma mère tout à l'heure, elle râlait encore. » *Je me cale contre le dossier du canapé et je tire les manches du sweat sur mes poignets.* « Elle voudrait que je rentre à Lyon pour les fêtes. » *Je ramasse un coussin tombé, un peu moins figée qu'au début.*", h, O);
  assert.ok(!/manches|dossier|Merci|figée/.test(r), r); assert.match(r, /J'ai appelé ma mère/); assert.match(r, /Je ramasse un coussin tombé\./);
  const n = F.note(h, {}); assert.match(n, /Gestes usés, interdits cette fois : .*tirer tes manches/); assert.match(n, /Sujets épuisés.*remerciements|remerciements/);
  const t = [1, 2, 3].flatMap(() => [A("*Je penche la tête sur le côté.* « Vraiment ? »"), U("oui")]);
  assert.equal(F.fix("« Tu es drôle, quand tu veux, tu le sais ? » *Je penche la tête sur le côté, haletante, et je m'agrippe à la rampe.*", t, O), "« Tu es drôle, quand tu veux, tu le sais ? » *Je m'agrippe à la rampe.*");
});
test("la scène tourne en rond : le modèle reçoit des pistes de l'histoire", () => {
  const h = [A("« Mon téléphone est presque mort, je n'ai pas pu prévenir ma sœur de mon retard. »"), U("entre")]; for (let i = 0; i < 6; i++) h.push(A("*Je me cale contre le dossier du canapé et je regarde le feu.* « Tu ne demandes rien en échange. »"), U("non"));
  assert.equal(F.stalled(h), true); assert.match(F.note(h, {}), /TOURNE EN ROND[\s\S]*téléphone est presque mort/); assert.ok(!/TOURNE EN ROND/.test(F.note(h, { over: true }))); assert.equal(F.stalled(tour), false);
});
test("langue : passé simple, « il » et « chez lui » pour le joueur, 3e personne, fautes ; rien d'autre", () => {
  const h = [A("« Bonsoir. »"), U("entre")];
  assert.match(F.fix("*Je m'enfonçai dans le canapé et je relevai la tête vers toi.* « On est bien, ici. »", h, O), /Je m'enfonce dans le canapé et je relève la tête/);
  assert.match(F.fix("« Je me change et je reviens. » (Il m'a vraiment laissé faire. Pourquoi je m'excuse d'être mouillée chez lui ?)", h, O), /\(Tu m'as vraiment laissé faire\. .* chez toi \?\)/);
  assert.match(F.fix("« Un torchon suffirait déjà… » (Pourquoi je m'excuse d'être mouillée chez lui ?)", [A("« Je peux rester là. »"), U("Ne t'en Fais pas ce n'est Rien"), A("« Mon téléphone est presque mort. »"), U("attend je vais te chercher une serviette")], O), /mouillée chez toi/);
  const jul = [A("« Julien m'a raccompagnée. »"), U("avec Julien ? ah")], tj = "« Oui, avec Julien. » (Il m'a attendue une heure sous la pluie, chez lui personne ne répondait.)"; assert.equal(F.fix(tj, jul, O), tj);
  assert.match(F.fix("*elle entre en hâte, les cheveux collés dans le dos.*\n« T'es sûr ? Je peux rester sur le seuil. »", [U("entre vite")], O), /^\*J'entre en hâte/);
  assert.match(F.fix("« Je vais m'essayer les cheveux, d'abord, si ça ne te gêne pas. »", h, O), /m'essuyer les cheveux/);
  for (const t of ["« Mon ex habitait là-bas. Il m'appelait tous les soirs, et chez lui il faisait froid. »", "« Je viendrai demain, promis. Je serai là vers huit heures et j'apporterai le vin. »", "*La porte claque derrière moi.* « Il me semble qu'on a de la visite, non ? »"]) assert.equal(F.fix(t, h, O), t);
});
test("qui fait quoi : ses gestes à lui ne sont pas refaits par elle, « il » devient « tu », position juste", async () => {
  const c = chars.find((x) => x.id === "au_af_04"), h = [A("*Je te suce plus fort, ma main serrée autour de la base.* « L'amie de ta fille, oui. »"), U("puis je te relève , me mettant a mon tour a genoux , descendant lentement ta culotte , pour te léché le clito")];
  const r = await ask(c, h, "« Tu te mets à genoux pour moi ? » *Je me laisse descendre sur le sol, je saisis ma culotte et je la fais glisser jusqu'à mes chevilles avant de l'écarter d'un pied.* « Vas-y, goûte-moi, j'attends que ça. » (Tu as une voix grave quand il est excité.) J'écarte un peu les cuisses, je pose une main sur ton épaule pour garder l'équilibre.");
  assert.ok(!/culotte|sol|chevilles/.test(r.out), r.out); assert.match(r.out, /quand tu es excité/); assert.match(r.out, /\*J'écarte un peu les cuisses/); assert.equal(ctx.__n, 1);
  assert.match(r.last, /tu es DEBOUT, lui à genoux devant toi/i); assert.match(r.last, /C'est LUI qui te lèche/); assert.match(r.last, /ta culotte baissée/); assert.match(r.last, /« je te relève », « me mettant a mon tour a genoux », « descendant lentement ta culotte »/);
  const I = Object.assign({ intimate: true, first: "Maëlle" }, O), fix = (t) => F.fix(t, h, I);
  assert.match(fix("*Je ferme les yeux, une main dans tes cheveux.* (Mon Dieu, il est si proche. J'ai envie de lui, il va me rendre folle.)"), /tu es si proche\. J'ai envie de toi, tu vas me rendre folle/);
  for (const t of ["*Le silence s'installe dans la pièce, il me pèse un peu.* « Dis quelque chose. »", "*Mon cœur bat si fort que j'ai peur qu'il s'arrête.* « Reste là, encore un peu. »", "(Mon ex ne m'a jamais regardée comme ça. Il me rendait transparente, c'est tout.)"]) assert.equal(fix(t), t);
});
test("scènes ordinaires jamais lues comme intimes", () => {
  const S = ctx.leaScene;
  for (const m of [A("*Je m'enfonçai plus profondément dans le canapé.*"), A("*Je m'agenouille près du feu et je remets une bûche.*"), U("tu viens de finir ton café ?"), A("« On a bien mérité une pause, non ? »"), U("mets ça dans ta bouche, c'est du chocolat"), A("*Le va-et-vient des essuie-glaces me berce.*"), U("je suis à genoux devant toi pour ramasser le verre")]) { assert.equal(S.state([m]).phase, "", m.content); assert.equal(S.happened([m]), false, m.content); }
});
test("tous les personnages : lien connu, consigne complète, accueil intact et jamais lu comme intime, une génération", async () => {
  assert.ok(chars.length > 2000); const bad = [];
  for (const c of chars) {
    const g = String(c.greeting || "Bonsoir."), duo = ctx.leaIsDuo(c), role = ctx.__x.roleKeyOf(c, c.personality), no = (w) => bad.push(c.name + " : " + w);
    const r = await ask(c, [A(g), U("Bonsoir, tu vas bien ?")], "*Je pose mon sac près de la porte.* « Bon. On fait quoi, maintenant ? J'ai une idée, mais tu vas rire. »");
    if (ctx.__n !== 1) no("générations " + ctx.__n); if (/undefined|\[object|NaN/.test(r.sys + r.last)) no("texte cassé");
    if (!(Number(c.age) >= 18)) no("âge"); if (duo) continue;
    if (!role) no("sans lien"); if (!/- Toi : [^\n]* ; /.test(r.sys)) no("QUI EST QUI"); if (!/TON CARACTÈRE/.test(r.sys) || !/DÉPART DE L'HISTOIRE/.test(r.sys) || !/TON CORPS :/.test(r.sys)) no("fiche incomplète");
    if (/En cours : |déjà eu un moment intime|SCÈNE INTIME EST/.test(r.sys + r.last)) no("accueil lu comme intime"); if (F.fix(g, [], O) !== g) no("accueil modifié");
  }
  assert.deepEqual(bad, []);
  const l = await ask(lea, tour, "« Ça ira. »"); assert.match(l.sys, /tu es la MEILLEURE AMIE de sa fille/); assert.match(l.last, /OÙ VOUS ÊTES : toi, tu es DÉJÀ dans la chambre/);
});
