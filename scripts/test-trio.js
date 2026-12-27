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
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "conversation.js", "trio.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const D = ctx.leaDuo, A = (content) => ({ role: "assistant", content }), U = (content) => ({ role: "user", content }), J = (x) => JSON.parse(JSON.stringify(x));
const ask = async (c, msgs, r) => { bodies.length = 0; reply = r; Object.keys(store).forEach((k) => delete store[k]); const out = await ctx.__x.generateReply(c, msgs.map((m, i) => Object.assign({ ts: i + 1 }, m)), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }); return { n: bodies.length, sys: bodies[0].messages[0].content, last: bodies[0].messages.at(-1).content, hist: bodies[0].messages, out: String((out && out.reply) || out) }; };
const sofia = duos.find((c) => c.id === "duo_amies_01");
const TROIS = [A(sofia.greeting), U("je prend Sofia par la taille et je tends la main vers Élodie"),
  A("[Sofia] : *Je me serre contre toi et je t'embrasse dans le cou.* « Enfin. J'ai envie de toi depuis tout à l'heure. »\n[Élodie] : *Je prends la main que tu me tends et je m'assois à côté de toi.* « J'attendais que tu te décides. »"),
  U("j'embrasse Sofia , et je pose ma main sur la cuisse de Élodie"),
  A("[Sofia] : *Je pose ma main sur ta ceinture.* « Ne t'arrête pas. »\n[Élodie] : *Je me penche à ton oreille.* « Continue, ta main est bien là. »"),
  U("je remonte ma main sous la robe de Élodie et je murmure à Sofia de venir plus près")];

test("catalogue : plus aucun duo de la même famille, ni nom commun, ni mot qui le dise, adultes à métier", () => {
  assert.ok(duos.length >= 304);
  const KIN = /jumelle|même famille|\bs[œo]e?urs (?:complices|jumelles)|sont (?:deux )?s[œo]e?urs|est la mère de|tes deux tantes|sa mère\b.{0,30}(?:Clara|Elena)/i;
  for (const c of duos) {
    const { _file, id, ...x } = c; assert.ok(!c.duo_blood && c.blood_relation !== true, c.id); assert.ok(!KIN.test(JSON.stringify(x)), c.id + " " + (JSON.stringify(x).match(KIN) || [])[0]);
    assert.notEqual(c.duo[0].name.split(" ").pop(), c.duo[1].name.split(" ").pop(), c.id); assert.ok(c.duo.every((p) => p.age >= 21), c.id);
    if (/^duo_(?:jumelles|soeurs|mere_fille)_|^rosy_duo|^rp_duo_voisines/.test(c.id)) {
      assert.ok(c.duo.every((p) => p.age >= 24 && p.role.length > 5), c.id); assert.notEqual(c.duo[0].physique.cheveux, c.duo[1].physique.cheveux, c.id);
      assert.match(c.scenario, /sans aucun lien de famille/); assert.equal((c.greeting.match(/^\[/gm) || []).length, 2, c.id);
      for (const p of c.duo) { assert.ok(c.appearance.includes(p.name + ", " + p.age + " ans"), c.id + p.name); assert.ok(p.looks_en.includes(p.age + " years old"), c.id); }
    }
  }
});
test("tous les duos : consigne pour deux voix, qui est qui, aucune famille jouée, mémo court", () => {
  const same = [];
  for (const c of duos) {
    const n = D.names(c), msgs = [A(c.greeting), U("je m'assois entre vous deux")], s = D.system(c, { user: "David", messages: msgs, memory: [] }), m = D.note({ c, user: "David", messages: msgs, etat: {} });
    for (const k of n) { assert.ok(s.includes("- [" + k + "] : "), c.id); assert.ok(m.includes("[" + k + "] : …"), c.id); }
    assert.match(s, /ne jouent pas à en avoir un \(ni sœurs, ni jumelles, ni mère et fille\)/); assert.match(s, c.autres ? /à (?:quatre|cinq) : celle qui agit/ : /à trois : celle qui agit/);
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
  const c = duos.find((x) => x.id === "duo_jumelles_02"), m = D.note({ c, user: "David", messages: [A(c.greeting), U("je me penche vers Mathilde et je l’embrasse doucement , ma main dans son dos")], etat: {} });
  assert.match(m, /MATHILDE — sa main à lui est dans son dos/); assert.ok(!/AUDREY —/.test(m), m);
  assert.equal(D.opening(c.greeting, ["Audrey", "Mathilde"]), "[Audrey] : « On a parié sur toi. Il va falloir nous départager. »\n[Mathilde] : « C'était son idée… mais je tiens à gagner. »");
  assert.equal(D.mine("*Elle éclata de rire et posa sa main sur ton bras.* « Oui. »", "Audrey"), "*J'éclate de rire et pose ma main sur ton bras.* « Oui. »"); assert.equal(D.mine("*Elle te sourit pendant que je t'embrasse.*", "Audrey"), "*Elle te sourit pendant que je t'embrasse.*");
});
test("réponse : gestes remis au « je » de chacune, redites retirées, les deux gardées même si c'est long", async () => {
  const r = await ask(sofia, TROIS, "*Sofia glisse sa main sur ta nuque.*\n[Sofia] : « Ne t'arrête pas. Viens contre moi, j'ai froid sans toi ce soir. »\n*Élodie se mord la lèvre et sourit.*\n[Élodie] : « Elle ment, elle n'a jamais froid. »");
  assert.match(r.out, /^\[Sofia\] : \*Je glisse ma main sur ta nuque\.\*/); assert.match(r.out, /\n\[Élodie\] : \*Je me mords la lèvre et souris\.\*|\n\[Élodie\] : \*Je me mords/); assert.ok(!/Ne t'arrête pas/.test(r.out), r.out);
  const long = Array.from({ length: 30 }, (_, i) => "Phrase numéro " + i + " assez longue pour remplir la page ce soir."), t = "[Sofia] : *Je ris.* « " + long.join(" ") + " »\n[Élodie] : « Bon, à moi maintenant, elle a assez parlé. »";
  const o = D.clean(t, [A(sofia.greeting), U("ok")], sofia, {}); assert.match(o, /\[Élodie\] : « Bon, à moi/); assert.ok(o.split(/\s+/).length < 230, String(o.split(/\s+/).length)); assert.match(o, / »\n\[Élodie\]/);
});
test("famille : jamais de consigne intime pour un duo du même sang, des moins de 21 ans, ou si l'histoire en fait une famille", () => {
  const HOT = /à trois : celle qui agit|Dans un rapprochement/, sys = (c, m) => D.system(c, { user: "David", messages: m || [A(sofia.greeting), U("ok")], memory: [] });
  assert.match(sys(sofia), HOT); assert.ok(!HOT.test(sys(Object.assign({}, sofia, { duo_blood: true })))); assert.match(sys(Object.assign({}, sofia, { duo_blood: true })), /jamais aucun geste intime ni sensuel entre elles/);
  assert.ok(!HOT.test(sys(Object.assign({}, sofia, { duo: [Object.assign({}, sofia.duo[0], { age: 20 }), sofia.duo[1]] }))));
  for (const t of ["[Sofia] : « Ma sœur Élodie est jalouse. »", "[Élodie] : « Maman, arrête. »", "[Sofia] : « On est jumelles, tu ne l'avais pas vu ? On est sœurs. »"]) assert.ok(!HOT.test(sys(sofia, [A(sofia.greeting), U("ok"), A(t), U("viens")])), t);
  assert.match(sys(sofia, [A(sofia.greeting), U("vous êtes mère et fille ?"), A("[Sofia] : « Non, associées ! »"), U("ok")]), HOT);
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
