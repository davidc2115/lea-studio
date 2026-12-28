// Suivi de la scène (position, meuble, fin) : module seul, puis chaîne complète avec un modèle simulé.
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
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
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const S = ctx.leaScene, U = (content, ts) => ({ role: "user", content, ts }), A = (content, ts) => ({ role: "assistant", content, ts });
const all = [];
all.push(...loadCatalogue(W));
const maelle = all.find((c) => c.id === "au_af_04"), O = { role: "meilleure-amie-de-ta-fille", first: "Maëlle", user: "David" };
const st = (...m) => { const s = S.state(m); return [s.pos, s.sup, s.phase].join("|"); };
const dos = [A("*Je te chevauche sur le canapé.*"), U("puis je te retourne sur le dos sur le canapé et je te percute")];

test("position : le joueur fait foi, « retournée sur le dos » n'est pas « de dos »", () => {
  assert.equal(st(...dos), "face|canape|acte");
  assert.equal(st(U("je te retourne à quatre pattes sur le lit et je te pénètre")), "derriere|lit|acte");
  assert.equal(st(...dos, A("*Je cambre, toi derrière moi.*")), "face|canape|acte"); // phrase incohérente : ignorée
  assert.equal(st(...dos, A("*Je me mets à quatre pattes.*")), "derriere|canape|acte"); // vrai mouvement : suivi
  const p = ctx.__x.positionNow(dos); assert.equal(p[0], "missionnaire"); assert.match(p[2], /sur le canapé \(pas de lit/); assert.match(p[2], /SUR LE DOS/);
});
test("réponse incohérente remise dans la bonne position et sur le bon meuble", () => {
  const r = S.fix("*Je tourne la tête par-dessus mon épaule et je cambre davantage, reculant contre toi.* « J'aime que ce soit toi, là, derrière moi. » *J'agrippe les draps et je sens le matelas grincer.*", dos, O);
  assert.match(r, /^\*Je plante mes yeux dans les tiens/); assert.match(r, /là, sur moi/); assert.match(r, /les coussins/); assert.match(r, /le canapé grincer/); assert.ok(!/épaule|derrière|draps|matelas/.test(r), r);
  const b = [U("je te retourne à quatre pattes sur le lit et je te pénètre")]; assert.ok(!/droit dans les yeux/.test(S.fix("*Je cambre et je te regarde droit dans les yeux, les doigts crispés.* « Reste, ne bouge pas trop vite. »", b, O)));
});
test("liens, prénom et « il » : qui est qui", () => {
  assert.match(S.fix("« Le père de ta meilleure amie, c'est moi. Et ça me fait rire, tu vois. »", dos, O), /père de ma meilleure amie, c'est toi/);
  assert.match(S.fix("« Le père de ta meilleure amie, c'est moi qui décide ce soir, tu vois. »", dos, O), /père de ma meilleure amie, c'est moi qui décide/);
  assert.match(S.fix("« Toi, Maëlle… t'as pas tort, je dois bien l'admettre ce soir. »", dos, O), /Toi, David…/);
  assert.match(S.fix("*Je souris contre ta joue.*\n(Tu crois mener la danse, mais il se trompe lourdement.)", dos, O), /mais tu te trompes lourdement/);
  for (const ok of ["« Tu crois qu'il va venir ce soir, ton frère ? »", "« Tu connais son nom, au moins ? »", "« Je m'appelle Maëlle, au cas où tu aurais oublié. »", "*Je pose mon sac.* « J'ai même pas fait le lit ce matin, ne regarde pas. »"]) assert.equal(S.fix(ok, [U("bonsoir, tu vas bien ?")], O), ok);
  // Pendant ou après une scène : ce qui ne parle pas de lui, ou n'est pas une relance, reste intact
  const fini = [...dos, A("*Mes spasmes s'apaisent, doucement, contre toi.*"), U("je te laisse te relever, ça va ?")];
  for (const ok of ["*Tu poses ton verre sur la table basse, mais il tombe et roule jusqu'au mur.* « Raté. »", "(Tu as l'air fatigué, mais il reste du café à la cuisine, je peux t'en faire.)", "« Mets-toi à l'aise, je reviens avec deux verres d'eau et un plaid. »", "« Allonge-toi près de moi, on parle un peu. J'ai pas envie que tu partes. »", "« Mon père ? Tu le connais, mais il se trompe souvent sur les gens, crois-moi. »"]) assert.equal(S.fix(ok, fini, O), ok);
  assert.match(S.fix("*Je sursaute : la porte claque derrière moi, dans le couloir, et je retiens mon souffle contre toi.*", dos, O), /claque derrière moi/);
});
test("fin de scène : tenue jusqu'à une vraie relance du joueur", () => {
  const fin = [...dos, A("*Mes spasmes s'apaisent.* « On a bien mérité une pause. »"), U("ma queue pulsant au fond de toi je te laisse te relever")];
  assert.equal(S.state(fin).phase, "apres"); assert.match(S.phaseNote(S.state(fin)), /TERMINÉE/); assert.equal(ctx.__x.positionNow(fin), null);
  const suite = [...fin, A("*Je ramasse ma robe.* « J'ai soif, pas toi ? »"), U("je vais nous chercher de l'eau"), A("*Je m'assieds sur le bord du canapé.* « Merci. »"), U("tu penses à quoi ?")];
  assert.equal(S.state(suite).phase, "apres"); assert.match(S.phaseNote(S.state(suite)), /retour à la vraie histoire/);
  assert.equal(S.state([...suite, A("« À nous. »"), U("je te retourne et je te prends encore")]).phase, "acte");
  for (const [u, ph] of [["je te prends la main", "apres"], ["je t'embrasse sur le front et je souris", "apres"], ["je continue plus fort", "acte"], ["je n'ai pas encore joui moi", "acte"], ["oui encore", "acte"]]) assert.equal(S.state([...fin, A("« Ça va ? »"), U(u)]).phase, ph, u);
  assert.equal(S.happened(fin), true); assert.equal(S.happened([U("bonjour")]), false);
  const r = S.fix("*Je me relève et je ramasse ma robe sur le tapis, encore un peu essoufflée.* « Ça alors. Je m'attendais pas à ça en venant ici ce soir. » *Je glisse entre tes jambes.* « Allonge-toi là, on recommence. »", fin, O);
  assert.match(r, /ramasse ma robe/); assert.ok(!/Allonge-toi|entre tes jambes/.test(r), r);
});
test("conversation ordinaire : aucun effet (2 105 accueils, postures sans intimité)", () => {
  let n = 0; for (const c of all) { const g = String(c.greeting || c.first_message || ""); if (!g || ctx.leaIsDuo(c)) continue; n++; assert.equal(S.fix(g, [], { role: ctx.__x.roleKeyOf(c, c.personality), first: String(c.name).split(" ")[0], user: "David" }), g, c.name); }
  assert.ok(n > 1500);
  for (const u of ["je te prends dans mes bras", "je m'enfonce dans le canapé et je soupire", "je te prends la main et je t'embrasse", "j'ai défoncé la porte pour entrer", "je t'allonge sur le canapé, tu as de la fièvre", "je te baise la main comme un vieux monsieur"]) assert.equal(S.state([A("*Je souris.*"), U(u)]).phase, "", u);
  const s = S.state([A("*Je m'assieds sur la table et je balance mes jambes.*"), U("tu veux un café ?")]); assert.equal(S.position(s), null); assert.equal(s.phase, "");
});
test("chaîne complète : consigne juste, une seule génération, état enregistré", async () => {
  assert.equal(ctx.__x.roleKeyOf(maelle, maelle.personality), "meilleure-amie-de-ta-fille");
  const run = async (m, r) => { ctx.__reply = r; ctx.__n = 0; const x = await ctx.__x.generateReply(maelle, m.map((y, i) => Object.assign({}, y, { ts: i + 1 })), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }, maelle.id); return { out: x.reply, sys: ctx.__cap.sys, last: ctx.__cap.hist.at(-1).content }; };
  const a = await run(dos, "*Je cambre davantage, un cri au bord des lèvres.*\n« J'aime que ce soit toi, là, derrière moi, à cet instant. »");
  assert.match(a.last, /OÙ VOUS ÊTES : [^\n]*Vous êtes sur le canapé[^\n]*SUR LE DOS/); assert.match(a.last, /C'est LUI qui vient de vous mettre/); assert.ok(!/levrette/i.test(a.last)); assert.match(a.out, /là, sur moi/); assert.equal(ctx.__n, 1);
  const fin = [...dos, A("*Mes spasmes s'apaisent.* « On a bien mérité une pause. »"), U("ma queue pulsant au fond de toi je te laisse te relever")], b = await run(fin, "*Je ramasse ma robe.*\n« J'ai soif. Tu as de l'eau ? »");
  assert.match(b.last, /LA SCÈNE INTIME EST TERMINÉE/); assert.ok(!/Tu mènes :|OÙ VOUS ÊTES : [^\n]*SUR LE DOS|Ton dernier geste/.test(b.last), b.last); assert.match(b.sys, /la scène intime est TERMINÉE/); assert.ok(!/c'est toi qui as lancé ce jeu/.test(b.sys)); assert.ok(!/reste dans la scène engagée|tu mènes le jeu|Rien ne s'est encore passé|au moins une action à TOI/.test(b.sys)); assert.match(b.sys, /déjà eu un moment intime/); assert.match(a.sys, /reste dans la scène engagée/);
  store["lea.memory.k.etat"] = "{}"; ctx.__x.sceneToEtat("k", fin, "*Je me rhabille.*"); assert.equal(ctx.__x.loadEtat("k").acte, "");
});
test("blocage : « je me relève sur toi » n'est pas la fin de la scène ; son plaisir à elle non plus", () => {
  const acte = [A("*Je suis allongée sur le canapé, ta bouche entre mes cuisses.* « Continue. »"), U("je lèche ton clito , mes doigts dans ta chatte"), A("*Je serre tes cheveux.* « Là. »")], ph = (...m) => S.state([...acte, ...m]).phase;
  const s = S.state([...acte, U("Hmmm Hélène puis je me relève sur toi , capture tes lèvres en glissant ma queue dans ta chatte")]); assert.equal(s.phase, "acte"); assert.equal(s.pos, "face"); assert.equal(s.act, "penetration"); assert.equal(S.phaseNote(s), "");
  for (const u of ["je me relève et je t'embrasse", "je me retire et je te retourne", "je me lève en te portant contre moi", "on se relève sans se lâcher"]) assert.equal(ph(U(u)), "acte", u);
  for (const u of ["je me relève et je vais chercher de l'eau", "je me rhabille", "on arrête là", "je jouis en toi", "je continue plus fort , nous faisant explosé ensemble"]) assert.notEqual(ph(U(u), A("*Je souris.*")), "acte", u);
  // elle jouit, lui continue ; « ta queue pulse dans ma main » et « je veux ton sperme » ne sont pas sa fin
  for (const a of ["*Je me cambre.* « Je jouis… »", "*Ta queue pulse dans ma main.*", "« Je veux ton sperme sur moi. »", "*Mes spasmes s'apaisent.* « Encore. »"]) assert.equal(ph(A(a)), "acte", a);
  assert.equal(ph(U("je te lèche jusqu'à ton orgasme"), A("« Je jouis ! »"), U("je continue doucement")), "acte");
  // après sa fin à lui, un geste explicite relance ; un geste tendre, non
  const fini = [U("je jouis au fond de toi"), A("*Je reste contre toi.*")]; assert.equal(ph(...fini), "apres"); assert.equal(ph(...fini, U("je glisse ma queue dans ta bouche")), "acte"); assert.equal(ph(...fini, U("je te serre contre moi")), "apres");
});
test("position : dite en faits, jamais en suggestions de gestes, et en deux mots quand rien n'a bougé", () => {
  const d = [A("*Je suis allongée sur le canapé.*"), U("je t'allonge sur le dos et je te pénètre"), A("*Je gémis.*")], s1 = S.state(d.slice(0, 2)); assert.ok(!/tu peux|t'agripper|serrer tes jambes/.test(S.position(s1)[2]), S.position(s1)[2]); assert.equal(S.brief(s1), "");
  const s2 = S.state(d.concat([U("je continue plus fort"), A("« Oui. »"), U("hmm")])); assert.match(S.brief(s2), /Vous n'avez pas bougé, sur le canapé : toi allongée SUR LE DOS/);
  const list = fs.readFileSync("android/app/src/main/assets/www/native-api.js", "utf8").match(/const POS_LIST = \[[\s\S]*?\n  \];/)[0]; assert.ok(!/Tu peux l'embrasser|croiser les jambes|agripper les draps/.test(list));
});
