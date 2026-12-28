/* Duos : deux femmes et le joueur dans la même scène (trio.js), sur TOUS les duos du catalogue puis dans la chaîne réelle. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
const W = "android/app/src/main/assets/www/", all = loadCatalogue(W), duos = all.filter((c) => Array.isArray(c.duo) && c.duo.length === 2);
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply }; window.leaIsDuo = (c) =>");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} }), bodies = []; let reply = "";
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async (u, o) => { if (!/chat\/completions/.test(u)) return { ok: false, status: 404, text: async () => "", json: async () => ({}), headers: { get: () => "" } }; bodies.push(JSON.parse(o.body)); const t = JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: "stop" }] }); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t), headers: { get: () => "" } }; },
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const D = ctx.leaDuo, A = (content) => ({ role: "assistant", content }), U = (content) => ({ role: "user", content }), J = (x) => JSON.parse(JSON.stringify(x));
const ask = async (c, msgs, r) => { bodies.length = 0; reply = r; Object.keys(store).forEach((k) => delete store[k]); const out = await ctx.__x.generateReply(c, msgs.map((m, i) => Object.assign({ ts: i + 1 }, m)), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }); return { n: bodies.length, sys: bodies[0].messages[0].content, last: bodies[0].messages.at(-1).content, hist: bodies[0].messages, out: String((out && out.reply) || out) }; };
const sofia = duos.find((c) => c.id === "duo_amies_01");
const TROIS = [A(sofia.greeting), U("je prend Sofia par la taille et je tends la main vers Élodie"),
  A("[Sofia] : *Je me serre contre toi et je t'embrasse dans le cou.* « Enfin. J'ai envie de toi depuis tout à l'heure. »\n[Élodie] : *Je prends la main que tu me tends et je m'assois à côté de toi.* « J'attendais que tu te décides. »"),
  U("j'embrasse Sofia , et je pose ma main sur la cuisse de Élodie"),
  A("[Sofia] : *Je pose ma main sur ta ceinture.* « Ne t'arrête pas. »\n[Élodie] : *Je me penche à ton oreille.* « Continue, ta main est bien là. »"),
  U("je remonte ma main sous la robe de Élodie et je murmure à Sofia de venir plus près")];

test("catalogue : duos adultes, sans blocage duo_blood, et duos jumelles/sœurs/mères-filles restaurés", () => {
  assert.ok(duos.length >= 304);
  for (const c of duos) {
    assert.ok(!c.duo_blood && c.blood_relation !== true, c.id);
    assert.ok(c.duo.every((p) => p.age >= 18), c.id);
    if (/^duo_(?:jumelles|soeurs|mere_fille)_|^rosy_duo|^rp_duo_voisines/.test(c.id)) {
      assert.ok(c.duo.every((p) => p.age >= 24 && p.role.length > 5), c.id); assert.notEqual(c.duo[0].physique.cheveux, c.duo[1].physique.cheveux, c.id);
      assert.match(c.scenario, /sans aucun lien de famille/); assert.equal((c.greeting.match(/^\[/gm) || []).length, 2, c.id);
      for (const p of c.duo) { assert.ok(c.appearance.includes(p.name + ", " + p.age + " ans"), c.id + p.name); assert.ok(p.looks_en.includes(p.age + " years old"), c.id); }
    }
  }
});
test("tous les duos : consigne pour deux voix, qui est qui, mémo court", () => {
  const same = [];
  for (const c of duos) {
    const n = D.names(c), msgs = [A(c.greeting), U("je m'assois entre vous deux")], s = D.system(c, { user: "David", messages: msgs, memory: [] }), m = D.note({ c, user: "David", messages: msgs, etat: {} });
    for (const k of n) { assert.ok(s.includes("- [" + k + "] : "), c.id); assert.ok(m.includes("[" + k + "] : …"), c.id); }
    if (c.duo.every((p) => Number(p.age) >= 21)) assert.match(s, c.autres ? /à (?:quatre|cinq) : celle qui agit/ : /à trois : celle qui agit/, c.id);
    assert.ok(!/undefined|\bnull\b|NaN|Tu incarnes/.test(s + m), c.id); assert.ok(s.length < 9000, c.id + s.length); assert.ok(m.length < (c.autres ? 1300 : 1200), c.id + m.length);
    const v = [...s.matchAll(/Ta façon de parler : ([^\n]+)/g)].map((x) => x[1]); assert.equal(v.length, 2, c.id); if (v[0] === v[1]) same.push(c.id);
  }
  assert.deepEqual(same, []);
});
test("qui dit quoi : étiquettes sous toutes leurs formes, geste de l'autre rendu à l'autre, joueur jamais joué", () => {
  const n = ["Sofia", "Élodie"], P = (t) => J(D.parse(t, n)).map((s) => s.who + "|" + s.text);
  assert.deepEqual(P("*[Sofia] :* « Enfin. »\n\n*Élodie prend la main.*\n\n*[Élodie] :* « J'attendais. »"), ["Sofia|« Enfin. »", "Élodie|*Élodie prend la main.*\n« J'attendais. »"]);
  assert.deepEqual(P("**Sofia** : *Je ris.* « Oui. »\n[ELODIE]: *je souris*"), ["Sofia|*Je ris.* « Oui. »", "Élodie|*je souris*"]);
  assert.deepEqual(P("[Sofia] : *Je te souris.* [Élodie] : *Je ris.* « Allez. »\n[David] : « ok »"), ["Sofia|*Je te souris.*", "Élodie|*Je ris.* « Allez. »"]);
});
test("chacune a son suivi : la main sur la cuisse d'Élodie n'est pas sur celle de Sofia", async () => {
  const r = await ask(sofia, TROIS, "[Élodie] : *Je retiens mon souffle.* « Continue. »\n[Sofia] : *Je m'approche et je défais ta ceinture.* « Comme ça ? »");
  assert.equal(r.n, 1); const so = r.last.match(/• SOFIA — [^\n]*/)[0], el2 = r.last.match(/• ÉLODIE — [^\n]*/)[0];
  assert.match(el2, /sa main à lui est sur sa cuisse, sous sa robe/); assert.ok(!/cuisse|robe/.test(so), so); assert.match(so, /sur la ceinture de David/); assert.ok(!/ceinture/.test(el2));
  assert.match(so, /elle lui a dit oui \(« Ne t'arrête pas »\)/); assert.match(r.last, /dans cet ordre : \[Élodie\] : … puis \[Sofia\]/);
  assert.equal((r.last.match(/\n\[Mémo/g) || []).length, 1); assert.ok(r.last.length < 1700, String(r.last.length)); assert.match(r.sys, /"position" \(où est chacun des trois : Sofia, Élodie, lui\)/);
  assert.match(r.out, /^\[Élodie\] : \*Je retiens mon souffle\.\* « Continue\. »\n\[Sofia\] : \*Je m'approche et je défais ta ceinture\.\*/);
});
test("il parle d'elle à la 3e personne : « je l'embrasse, ma main dans son dos » compte pour Mathilde, pas pour Audrey", () => {
  const c = duos.find((x) => x.id === "fam_duo_jumelles_02"), m = D.note({ c, user: "David", messages: [A(c.greeting), U("je me penche vers Mathilde et je l’embrasse doucement , ma main dans son dos")], etat: {} });
  assert.match(m, /MATHILDE — sa main à lui est dans son dos/); assert.ok(!/AUDREY —/.test(m), m);
  assert.equal(D.opening(c.greeting, ["Audrey", "Mathilde"]), "[Audrey] : « On a parié sur toi. Il va falloir nous départager. »");
  assert.equal(D.mine("*Elle éclata de rire et posa sa main sur ton bras.* « Oui. »", "Audrey"), "*J'éclate de rire et pose ma main sur ton bras.* « Oui. »"); assert.equal(D.mine("*Elle te sourit pendant que je t'embrasse.*", "Audrey"), "*Elle te sourit pendant que je t'embrasse.*");
});
test("réponse : gestes remis au « je » de chacune, redites retirées, les deux gardées même si c'est long", async () => {
  const r = await ask(sofia, TROIS, "*Sofia glisse sa main sur ta nuque.*\n[Sofia] : « Ne t'arrête pas. Viens contre moi, j'ai froid sans toi ce soir. »\n*Élodie se mord la lèvre et sourit.*\n[Élodie] : « Elle ment, elle n'a jamais froid. »");
  assert.match(r.out, /^\[Sofia\] : \*Je glisse ma main sur ta nuque\.\*/); assert.match(r.out, /\n\[Élodie\] : \*Je me mords la lèvre et souris\.\*|\n\[Élodie\] : \*Je me mords/); assert.ok(!/Ne t'arrête pas/.test(r.out), r.out);
  const long = Array.from({ length: 30 }, (_, i) => "Phrase numéro " + i + " assez longue pour remplir la page ce soir."), t = "[Sofia] : *Je ris.* « " + long.join(" ") + " »\n[Élodie] : « Bon, à moi maintenant, elle a assez parlé. »";
  const o = D.clean(t, [A(sofia.greeting), U("ok")], sofia, {}); assert.match(o, /\[Élodie\] : « Bon, à moi/); assert.ok(o.split(/\s+/).length < 230, String(o.split(/\s+/).length)); assert.match(o, / »\n\[Élodie\]/);
});
test("âge minimum : jamais de consigne intime pour des moins de 21 ans, et plus de blocage familial sur les duos", () => {
  const HOT = /à trois : celle qui agit|Dans un rapprochement/, sys = (c, m) => D.system(c, { user: "David", messages: m || [A(sofia.greeting), U("ok")], memory: [] });
  assert.match(sys(sofia), HOT);
  assert.match(sys(Object.assign({}, sofia, { duo_blood: true })), HOT);
  assert.doesNotMatch(sys(Object.assign({}, sofia, { duo_blood: true })), /jamais aucun geste intime ni sensuel entre elles/);
  assert.ok(!HOT.test(sys(Object.assign({}, sofia, { duo: [Object.assign({}, sofia.duo[0], { age: 20 }), sofia.duo[1]] }))));
  for (const t of ["[Sofia] : « Ma sœur Élodie est jalouse. »", "[Élodie] : « Maman, arrête. »", "[Sofia] : « On est jumelles, tu ne l'avais pas vu ? On est sœurs. »"]) assert.match(sys(sofia, [A(sofia.greeting), U("ok"), A(t), U("viens")]), HOT, t);
});
test("fin de scène : le plaisir de l'une n'arrête pas les autres ; son « on souffle » à lui, si", () => {
  const acte = TROIS.concat([A("[Sofia] : « Je jouis… »\n[Élodie] : *Je t'embrasse.*")]);
  assert.equal(D.phase(acte.concat([U("je continue de caresser Élodie")])), "acte"); assert.equal(D.phase(acte.concat([U("je jouis avec vous , on souffle")])), "apres");
  assert.match(D.note({ c: sofia, user: "David", messages: acte.concat([U("je jouis avec vous , on souffle")]), etat: {} }), /TERMINÉE : vous reprenez votre souffle tous les trois/);
});
test("pensée : demandée chez l'une des deux tant qu'elles n'en ont pas", () => {
  const m = D.note({ c: sofia, user: "David", messages: TROIS, etat: {} }); assert.match(m, /Une \(pensée\) entre parenthèses, chez (?:Sofia|Élodie) : une phrase courte, ce qu/); assert.ok(!/ta vie|que tu /.test(m.match(/Une \(pensée\)[^\n]*/)[0]), m);
  const av = [A(sofia.greeting), U("ok"), A("[Sofia] : *Je ris.* (Enfin.. il ose.)\n[Élodie] : « Oui. »"), U("ok"), A("[Sofia] : *Je souris.*\n[Élodie] : « Non. » (Je mens très mal.)"), U("ok")]; assert.ok(!/\(pensée\)/.test(D.note({ c: sofia, user: "David", messages: av, etat: {} })));
  const o = D.clean("[Sofia] : *Je prends ta main.* « Viens. » (Il tremble autant que moi.)\n[Élodie] : *Je ferme la porte.* « Enfin seuls. »", [A(sofia.greeting), U("ok")], sofia, {}); assert.match(o, /\(.{3,12}tremble/);
});
test("duos : « vos culottes » compte pour chacune, sa proposition va à la bonne, et le compte des mains ne s'écrit pas", () => {
  const n = (m) => D.note({ c: sofia, user: "David", messages: m, etat: {} }), B0 = [A(sofia.greeting), U("je vous embrasse"), A("[Sofia] : *Je ris, ma jupe froissée.* « Encore. »\n[Élodie] : *Je me colle à toi, dans ma robe.* « À moi. »")];
  const a = n(B0.concat([U("je fais glisser vos culotte au sol")])); assert.equal((a.match(/retiré : culotte/g) || []).length, 2, a); assert.match(a, /jamais récités/); assert.ok(!/le mouvement s'écrit/.test(D.system(sofia, { user: "David", messages: B0, memory: [] })));
  const p = n(B0.concat([U("je souris à Sofia puis Élodie que dirais tu de prendre sa place")])); assert.match(p, /Il propose quelque chose à Élodie \(« que dirais tu de prendre sa place »\)/); assert.match(p, /dans cet ordre : \[Élodie\]/);
  assert.match(n(B0.concat([U("alors embrasser moi toutes les deux")])), /Il vous demande quelque chose \(« embrassez-moi »\) : vous le faites/);
});
test("duos : réponses trop courtes et mots d'ordre qui passent de l'une à l'autre", () => {
  const s = [A(sofia.greeting), U("ok"), A("[Sofia] : *Je ferme les yeux.* « Continue. »\n[Élodie] : *Je t'embrasse.* « Ne t'arrête pas. »"), U("ok"), A("[Élodie] : *Je me serre.* « Continue. »\n[Sofia] : *Je ris.* « Ne t'arrête pas. »"), U("ok")], m = D.note({ c: sofia, user: "David", messages: s, etat: {} });
  assert.match(m, /Répliques usées, plus aucune des deux ne les dit : « Continue », « Ne t'arrête pas »/); assert.match(m, /Vos dernières réponses étaient trop courtes \(\d+ et \d+ mots\)/);
  const o = D.clean("[Sofia] : *J'attrape ton bras et je t'attire vers la fenêtre.* « Ne t'arrête pas. »\n[Élodie] : *Je tire le rideau d'un coup sec et je viens dans ton dos.* « Ne t'arrête pas. On a toute la nuit. »", [A(sofia.greeting), U("ok")], sofia, { user: "David" }); assert.equal((o.match(/Ne t'arrête pas/g) || []).length, 1, o); assert.match(o, /On a toute la nuit/);
  const q = D.clean("[Sofia] : *Ma main quitte ton poignet pour remonter vers ton poignet, et je me penche vers ton oreille.* « Tu as trouvé ? »\n[Élodie] : *Ma main quitte ton bras pour pousser la porte de la chambre.* « C'est ici. »", [A(sofia.greeting), U("ok")], sofia, { user: "David" }); assert.ok(!/quitte/.test(q), q); assert.match(q, /Je pousse la porte de la chambre/);
});
const DUO2 = duos.find((c) => c.id === "duo_jumelles_02"), [K1, K2] = D.names(DUO2);
const PRIS = [A(DUO2.greeting), U("je vous embrasse toutes les deux"), A(`[${K1}] : *Je t'embrasse.* « Encore. »\n[${K2}] : *Je défais ta ceinture.* « Continue. »`), U(`je glisse ma queue dans la chatte de ${K1} et mes doigts dans ${K2}`)];
test("duos : qui le sent où, suivi séparé pour chacune et tenu d'un message à l'autre", () => {
  const n = [K1, K2], b = J(D.bodies(PRIS, n)); assert.equal(b.q, 0); assert.ok(b.hand[1]); assert.ok(!b.hand[0]);
  assert.equal(D.phase(PRIS, n), "acte");
  const m = D.note({ c: DUO2, user: "David", messages: PRIS, etat: {} }); assert.match(m, new RegExp("QUI LE SENT OÙ[^\\n]*EN " + K1.toUpperCase())); assert.match(m, /Elles font quelque chose ENSEMBLE/);
  const plus = PRIS.concat([A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U(`je glisse ma bitte dans le cul de ${K2}`)]); assert.equal(D.bodies(plus, n).q, 1);
  const suite = plus.concat([A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U("je continue plus fort")]); assert.equal(D.bodies(suite, n).q, 1);
});
test("duos : celle qui n'est pas prise ne dit pas qu'elle le sent", () => {
  const o = D.clean(`[${K1}] : *Je m'accroche à la table et je ferme les yeux.* « Oui, comme ça. »\n[${K2}] : « Je sens ta queue au fond de moi. » *Je caresse les cheveux de ${K1} et je lui souris.* « Regarde-la, elle tremble. »`, PRIS.slice(0, 3).concat([U(`je glisse ma queue dans la chatte de ${K1}`)]), DUO2, {});
  assert.ok(!/au fond de moi/.test(o), o); assert.match(o, /elle tremble/);
});
test("duos avec lien de famille : ni suivi intime ni travail à deux ajoutés", () => {
  const fam = duos.filter((c) => /^(?:jumelles|mere-fille|soeurs)$/.test(String(c.duo_type || ""))); assert.ok(fam.length);
  for (const c of fam) { const [a, b] = D.names(c), msgs = [A(c.greeting), U(`je glisse ma queue dans la chatte de ${a} et mes doigts dans ${b}`)]; assert.ok(!/QUI LE SENT OÙ|font quelque chose ENSEMBLE/.test(D.note({ c, user: "David", messages: msgs, etat: {} })), c.id); }
});
test("tous les duos sans lien de famille : chacune garde sa place, sans mélange de prénoms", () => {
  for (const c of duos.filter((c) => !/^(?:jumelles|mere-fille|soeurs)$/.test(String(c.duo_type || "")) && c.duo.every((p) => Number(p.age) >= 21))) {
    const n = D.names(c), msgs = [A(c.greeting), U("je vous embrasse"), A(`[${n[0]}] : « Encore. »\n[${n[1]}] : « Continue. »`), U(`je glisse ma queue dans la chatte de ${n[1]} , ma main sur les seins de ${n[0]}`)], b = D.bodies(msgs, n);
    assert.equal(b.q, 1, c.id); const m = D.note({ c, user: "David", messages: msgs, etat: {} }); assert.ok(m.includes("EN " + n[1].toUpperCase()), c.id + m); assert.ok(!m.includes("EN " + n[0].toUpperCase() + " "), c.id); assert.ok(!/undefined|NaN/.test(m), c.id);
  }
});
test("duos : la même pose sans verbe ne passe pas de l'une à l'autre, la même pensée non plus", () => {
  const H = [A(DUO2.greeting), U("ok"), A(`[${K1}] : *Ma main sur ton poignet, je ris.* « Tu as fini ? » (Mon verre, il est où ?)\n[${K2}] : *Ma main sur ton poignet.* « Presque. »`), U("je vous regarde")];
  const o = D.clean(`[${K1}] : *Ma main sur ton poignet.* « On va marcher un peu, le bar me donne chaud. » *Je prends mon manteau sur la chaise.*\n[${K2}] : *Je pousse la porte et je sors la première.* « Venez, il ne pleut plus. » (Mon verre, il est où ?)`, H, DUO2, {});
  assert.ok(!/main sur ton poignet/.test(o), o); assert.ok(!/Mon verre/.test(o), o); assert.match(o, /il ne pleut plus/);
});
const ALTN = [A(DUO2.greeting), U("je vous veux toutes les deux, pourquoi choisir"), A(`[${K1}] : « D'accord. »\n[${K2}] : « On verra. »`), U("je caresse vos clito"), A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U(`derrière vous deux , vous êtes penché sur le comptoir , je pénètre ${K1} , profondément , puis rapidement ${K2} , en alternant entre vous deux`)];
test("duos (28/12) : il alterne, il est derrière elles, ses mains ne sont plus où elles étaient", () => {
  const n = [K1, K2], b = J(D.bodies(ALTN, n)); assert.equal(b.alt, true); assert.deepEqual(b.back, [true, true]); assert.equal(b.sup, "au comptoir"); assert.deepEqual(b.hand, ["", ""]); assert.equal(D.phase(ALTN, n), "acte");
  const m = D.note({ c: DUO2, user: "David", messages: ALTN, etat: {} }); assert.match(m, /va de l'une à l'autre/); assert.match(m, /DERRIÈRE elles deux[^\n]*penchées sur le comptoir/); assert.ok(!/EN AUDREY|EN MATHILDE|Ses doigts sont/.test(m), m); assert.match(m, /jupe|réglé/); assert.ok(!/undefined|NaN/.test(m));
  const plus = ALTN.concat([A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U("je continue plus fort")]); assert.equal(D.bodies(plus, n).alt, true);
  const une = plus.concat([A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U(`je glisse ma queue dans la chatte de ${K2}`)]); assert.equal(D.bodies(une, n).alt, false); assert.equal(D.bodies(une, n).q, 1);
  const face = plus.concat([A(`[${K1}] : « Oui. »\n[${K2}] : « Encore. »`), U("je vous retourne et je vous allonge sur le lit")]); assert.deepEqual(J(D.bodies(face, n).back), [false, false]);
});
test("duos (28/12) : dos à lui, pas de mains sur ses épaules ; « il » devient « tu » ; plus de « qui en premier ? »", () => {
  const o = D.clean(`[${K1}] : *Je pose mes mains sur tes épaules et je retiens mon souffle.* « Il ne va pas s'arrêter. J'ai chaud partout. Dis-nous qui tu touches en premier. »\n[${K2}] : *Je m'appuie contre le comptoir et je ferme les yeux.* « Tu changes de moi à ${K1} sans prévenir. Mes jambes tremblent, et je m'en moque. » (Il a les deux mains sur nous.)`, ALTN, DUO2, { user: "David" });
  assert.ok(!/épaules/.test(o), o); assert.match(o, /m'agrippe au comptoir/); assert.match(o, /Tu ne vas pas t'arrêter/); assert.ok(!/en premier|changes de moi/.test(o), o); assert.match(o, /Mes jambes tremblent/); assert.match(o, /\(Tu as les deux mains sur nous\.\)/);
  const S = (t) => D.sayTu(t, 0, [K1, K2], {}); assert.equal(S(`« Il a déjà sa main entre mes cuisses, ${K2}. »`), `« Il a déjà sa main entre mes cuisses, ${K2}. »`); assert.equal(S("« Tu crois qu'il va choisir ? »"), "« Tu crois qu'il va choisir ? »"); assert.equal(S("« Le premier qui parvient à te faire rire. »"), "« La première qui parvient à te faire rire. »");
});
test("duos : pas de souvenir d'hier quand elles viennent de le rencontrer", () => {
  assert.ok(D.inconnu(DUO2)); for (let i = 1; i <= 8; i++) { const m = [A(DUO2.greeting)]; for (let k = 0; k < i; k++) m.push(U("oui"), A(`[${K1}] : « Bien. »\n[${K2}] : « Bon. »`)); m.push(U("et alors")); assert.ok(!/avant aujourd'hui/.test(D.note({ c: DUO2, user: "David", messages: m, etat: {} }))); }
});
test("duos avec lien de famille (28/12) : rien de ces ajouts dans le mémo", () => {
  for (const c of duos.filter((c) => /^(?:jumelles|mere-fille|soeurs)$/.test(String(c.duo_type || "")) || c.duo_blood === true)) { const m = D.note({ c, user: "David", messages: [A(c.greeting)].concat(ALTN.slice(1)), etat: {} }); assert.ok(!/va de l'une à l'autre|PLACES : il est|C'est réglé/.test(m), c.id); }
});
test("duos : « je lui tape l'épaule » adressé au joueur devient « je te tape l'épaule », coordination vêtements", () => {
  const estelle = duos.find((c) => c.id === "belle_mere_amies_03");
  const o = D.clean("[Estelle] : *Je lui tape l'épaule en riant.* « Tu te souviens ? »\n[Apolline] : *Je souris.* « Raconte ! »", [A(estelle.greeting), U("oui")], estelle, { user: "David" });
  assert.match(o, /Je te tape l'épaule en riant/);
  const s = D.system(sofia, { user: "David", messages: TROIS, memory: [] });
  assert.match(s, /une seule touche ou défait un même vêtement à la fois/);
});
