/* Les 200 fiches de characters-scenes.js : trios, soirées à plusieurs, dernier homme sur Terre, belle-mère et ses deux
 * amies, réveils coquins (tools/scenes.cjs). Fiches complètes et toutes différentes, puis scènes à plus de deux femmes. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
const W = "android/app/src/main/assets/www/", all = loadCatalogue(W), S = all.filter((c) => c._file === "characters-scenes.js"), tag = (t) => S.filter((c) => c.tags.includes(t));
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { coreSystem, generateReply, kinLine, turnNote }; window.leaIsDuo = (c) =>");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} }), bodies = []; let reply = "";
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async (u, o) => { if (!/chat\/completions/.test(u)) return { ok: false, status: 404, text: async () => "", json: async () => ({}), headers: { get: () => "" } }; bodies.push(JSON.parse(o.body)); const t = JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: "stop" }] }); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t), headers: { get: () => "" } }; },
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "conversation.js", "trio.js", "decor.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const D = ctx.leaDuo, V = ctx.leaVoix, A = (content) => ({ role: "assistant", content }), U = (content) => ({ role: "user", content }), J = (x) => JSON.parse(JSON.stringify(x));
const femmes = (c) => (c.duo ? c.duo.concat(c.autres || []) : [c]), none = (bad) => assert.deepEqual(bad.slice(0, 10), [], bad.length + " fiche(s)");
const uniq = (l, what) => assert.equal(new Set(l).size, l.length, what);

test("cinq séries de 40, textes et noms tous différents, aussi du reste du catalogue", () => {
  assert.equal(S.length, 200); for (const t of ["trio", "orgie", "dernier homme", "belle-mère et ses amies", "réveil coquin"]) assert.equal(tag(t).length, 40, t);
  uniq(S.map((c) => c.greeting), "accueil"); uniq(S.map((c) => c.title.split(" — ")[0]), "titre"); uniq(S.map((c) => ctx.__x.kinLine(c)), "lien"); uniq(S.map((c) => c.name), "nom affiché");
  const F = S.flatMap(femmes), old = new Set(all.filter((c) => c._file !== "characters-scenes.js").flatMap(femmes).map((p) => p.name)); uniq(F.map((p) => p.name), "nom"); assert.equal(F.length, 448); none(F.filter((p) => old.has(p.name)).map((p) => p.name));
  uniq(F.map((p) => p.appearance.split("\n").slice(1).join()), "physique");
  const T = new Set(all.filter((c) => c._file !== "characters-scenes.js").map((c) => String(c.greeting))); none(S.filter((c) => T.has(c.greeting)).map((c) => c.id));
});
test("toutes adultes (24 ans et plus), sans lien de sang, ni vocabulaire d'école, ni contrainte ; caractères et tenues reconnus", () => {
  none(S.flatMap((c) => femmes(c).flatMap((p) => [[Number(p.age) >= 24, "âge"], [p.temperament && V.CARDS[V.family(p)], "voix"], [p.physique && p.physique.bonnet && p.physique.prompt_en, "corps"], [p.looks_en.includes(p.age + " years old"), "âge de la description"]].filter((x) => !x[0]).map((x) => c.id + " " + p.name + " : " + x[1]))));
  none(S.filter((c) => c.blood_relation !== false || c.duo_blood === true).map((c) => c.id));
  const BAD = /lycée|collégienne|écolière|étudiante|mineure?s?\b|(?:fillette|gamine)|séquestr|kidnapp|de force|\bviol(?:e|er|ée?s?)?\b|droguée|inconsciente|ivre morte|endormie contre son gré/i;
  none(S.filter((c) => BAD.test(c.scenario + c.personality + c.greeting)).map((c) => c.id + " " + (c.scenario + c.personality + c.greeting).match(BAD)[0]));
  // Dans un groupe : prénoms qui ne commencent pas pareil, noms de famille et corps différents
  none(S.filter((c) => c.duo).filter((c) => { const f = femmes(c); return new Set(f.map((p) => p.name[0])).size < f.length || new Set(f.map((p) => p.name.split(" ").slice(1).join(" "))).size < f.length || new Set(f.map((p) => p.physique.morph)).size < f.length; }).map((c) => c.id));
  assert.ok(tag("belle-mère et ses amies").every((c) => c.duo && c.autres.length === 1 && c.duo[0].age >= 43 && /sans aucun lien de famille/.test(c.scenario))); assert.ok(tag("orgie").every((c) => c.duo && c.autres.length === 2)); assert.ok(tag("trio").every((c) => c.duo && !c.autres));
});
test("belle-mère : femme de ton père ou mère de ta compagne ; tipsy mais lucides", () => {
  for (const c of tag("belle-mère et ses amies")) { assert.match(ctx.__x.kinLine(c), /femme de ton père|mère de (?:ta|ton ancienne) compagne/, c.id); const s = D.system(c, { user: "David", messages: [A(c.greeting), U("ok")], memory: [] }); assert.match(s, /pompettes au début.*lucides/, c.id); }
});
test("réveils : convenus la veille, elle demande avant d'aller plus loin, et la scène est déjà lancée pour le modèle", () => {
  const R = tag("réveil coquin"); assert.ok(R.every((c) => !c.duo && c.age >= 25));
  for (const c of R) {
    assert.match(c.scenario, /🤝 Ce que vous aviez convenu\n[^\n]{60,}/, c.id); assert.match(c.scenario, /Elle attend ton « oui » avant d'aller plus loin/); assert.match(c.scenario, /elle s'arrête aussitôt/);
    const s = ctx.__x.coreSystem(c, { userName: "David" }, c.id, [A(c.greeting), U("oui")], "nvidia", ""); assert.match(s, /la situation est déjà lancée, continue-la telle quelle/, c.id); assert.match(s, /S'il dit non(?: ou|,) hésite[^.]*, tu t'arrêtes/);
  }
  // Dès le premier « oui », elle continue ; dès le premier « attends », elle s'arrête : même quand l'accueil finit sans « ? »
  for (const c of R) for (const [u, w] of [["oui , continue", "OUI"], ["attends", "NON"]]) { const m = [A(c.greeting), U(u)]; assert.match(ctx.__x.turnNote(c, c.id, m, m, { userName: "David" }), new RegExp("il répond " + w + " : tu"), c.id + " " + u); }
  const by = (r) => R.filter((c) => c.role_hint === r).length; assert.ok(by("belle-mere") + by("mere-de-ma-compagne") >= 10 && by("belle-soeur") >= 10 && by("belle-fille") >= 8);
  const who = (id) => ctx.__x.coreSystem(R.find((c) => c.id === id), { userName: "David" }, id, [A("*Je te souris.*")], "nvidia", "").match(/- Toi : ([^\n]*)/)[1];
  assert.match(who("reveil_13"), /FEMME DE SON FRÈRE.*EX-MARI/); assert.match(who("reveil_20"), /tu es veuve/); assert.match(who("reveil_12"), /SŒUR DE SON ANCIENNE COMPAGNE/); assert.match(who("reveil_11"), /SŒUR DE SA COMPAGNE.*sa compagne est TA SŒUR/); assert.match(who("reveil_06"), /MÈRE de sa compagne/);
});
test("« Alors, je peux ? » : « oui » ou « vas-y » la fait continuer, « attends » l'arrête ; une vraie question garde l'ancienne consigne", () => {
  const a = (q, r) => ctx.leaConv.answer([A("*Je souris.* « " + q + " »"), U(r)]);
  for (const r of ["oui", "vas-y", "continue"]) assert.match(a("Alors, je peux ?", r), /il répond OUI : tu vas au bout/); for (const r of ["non", "attends", "stop"]) assert.match(a("Tu me laisses faire ?", r), /il répond NON : tu t'arrêtes tout de suite/);
  assert.match(a("Tu as vu ce film ?", "oui"), /c'est OUI\. Tu as ta réponse/); assert.match(ctx.leaConv.answer([A("[Ana] : « On continue ? »"), U("oui")], { duo: true }), /elles vont au bout/);
});
test("dernier homme sur Terre : dit au modèle à chaque message, seule ou à deux ; nulle part ailleurs", () => {
  const sys = (c, m) => (c.duo ? D.system(c, { user: "David", messages: m, memory: [] }) : ctx.__x.coreSystem(c, { userName: "David" }, c.id, m, "nvidia", "")), W1 = /plus aucun autre homme que lui sur Terre.*Lui reste libre/;
  for (const c of tag("dernier homme")) assert.match(sys(c, [A(c.greeting), U("bonjour")]), W1, c.id); assert.ok(!W1.test(sys(tag("trio")[0], [A("ok"), U("ok")]))); assert.ok(!W1.test(sys(tag("réveil coquin")[0], [A("ok"), U("ok")])));
});

const G = S.find((c) => c.id === "orgie_12"), n = D.names(G), g = n.g, all4 = J(D.cast(n));
test("à quatre : chacune est présentée, deux au premier plan, une seule des autres par réponse, consigne courte", () => {
  assert.equal(n.length, 2); assert.equal(g.length, 2); assert.equal(all4.length, 4);
  for (const c of S.filter((x) => x.autres)) {
    const m = [A(c.greeting), U("je m'assois au milieu de vous")], s = D.system(c, { user: "David", messages: m, memory: [] }), t = D.note({ c, user: "David", messages: m, etat: {} }), k = D.names(c), tot = ["", "", "", "", "quatre", "cinq"][femmes(c).length + 1];
    for (const p of D.cast(k)) assert.ok(s.includes("- [" + p + "] : "), c.id + p); assert.ok(s.length < 9000 && t.length < 1300, c.id + " " + s.length + " " + t.length); assert.match(s, new RegExp("à " + tot + " : celle qui agit")); assert.match(s, /ne jouent pas à en avoir un/);
    assert.ok(!/undefined|\bnull\b|NaN|\bDeux corps|Trois corps/.test(s + t), c.id); assert.equal(k.g.filter((p) => t.includes("passage court de [" + p + "]")).length, 1, c.id + t);
    assert.match(D.memoryRule(k), new RegExp("où est chacun des " + tot)); for (const p of k.g) assert.ok(D.memoryRule(k).includes(p + " : …"), c.id);
  }
});
test("à quatre : la main sur l'une n'est pas sur l'autre, et celle à qui il parle répond la première", () => {
  const [a, b] = n, [x, y] = g, M = [A(G.greeting), U("je prends " + a + " par la taille et je pose ma main sur la cuisse de " + x), A("[" + a + "] : *Je me serre contre toi.* « Enfin. »\n[" + b + "] : *Je m'assois en face de vous.* « Et moi ? »\n[" + x + "] : *Je pose ma main sur la tienne.* « Doucement. »"), U(y + ", viens m'embrasser")];
  const t = D.note({ c: G, user: "David", messages: M, etat: {} }); assert.match(t, new RegExp(x.toUpperCase() + " \\(second plan\\) — [^\\n]*sa main à lui est sur sa cuisse")); assert.ok(!new RegExp(b.toUpperCase() + " — [^\\n]*cuisse").test(t), t);
  assert.match(t, new RegExp("dans cet ordre : \\[" + y + "\\] : … \\(c'est à elle qu'il parle\\)")); assert.ok(!/répond à ta question/.test(t), t); assert.match(t, new RegExp(y + ", à qui il parle, passe au premier plan"));
  assert.equal(D.hisPart("je caresse " + x + " et je regarde " + a, 1, n), ""); assert.match(D.hisPart("je caresse " + x + " et je regarde " + a, 2, n), /caresse/); assert.match(D.hisPart("je vous embrasse toutes les quatre", 3, n), /embrasse/);
});
test("à quatre : réponse découpée par femme, au « je », une seule génération", async () => {
  const [a, b] = n, [x] = g; bodies.length = 0; reply = "[" + a + "] : *Je pose la lampe et je m'approche de toi.* « Je t'avais prévenu. »\n*" + x + " referme la porte derrière elle.*\n[" + x + "] : « Page neuf, monsieur. »\n[" + b + "] : *Je m'assois au bord de ton lit.* « Alors, tu la lis à voix haute ? »";
  const out = await ctx.__x.generateReply(G, [A(G.greeting), U("entrez donc")].map((m, i) => Object.assign({ ts: i + 1 }, m)), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }), t = String(out.reply || out);
  assert.equal(bodies.length, 1); assert.match(t, new RegExp("\\[" + a + "\\] : \\*Je pose la lampe")); assert.match(t, new RegExp("\\[" + x + "\\] : \\*Je referme la porte derrière moi\\.\\*")); assert.match(t, new RegExp("\\[" + b + "\\] : \\*Je m'assois au bord de ton lit"));
  // une du premier plan et une du second ont parlé : on ne relance pas le moteur pour la troisième
  bodies.length = 0; reply = "[" + a + "] : *Je ris et je te fais une place à côté de moi.* « Viens, il fait froid dans ce couloir. »\n[" + x + "] : *Je pose ma lampe sur la commode.* « Et moi, je garde la porte. »"; await ctx.__x.generateReply(G, [A(G.greeting), U("restez")].map((m, i) => Object.assign({ ts: i + 1 }, m)), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }); assert.equal(bodies.length, 1);
});
test("moins de 21 ans ou lien de famille chez une seule des quatre : aucune consigne intime", () => {
  const HOT = /celle qui agit et celle qui accompagne/, sys = (c, m) => D.system(c, { user: "David", messages: m || [A(G.greeting), U("ok")], memory: [] }); assert.match(sys(G), HOT);
  assert.ok(!HOT.test(sys(Object.assign({}, G, { autres: [Object.assign({}, G.autres[0], { age: 20 }), G.autres[1]] })))); assert.ok(!HOT.test(sys(G, [A(G.greeting), U("ok"), A("[" + n[0] + "] : « Ma fille " + g[0] + " est jalouse. »"), U("viens")])));
});
test("point de vue des fiches : verbes et possessifs justes (« David cherchait le manteau de David », « David et Hanna finissez »)", () => {
  const p = (t) => V.pov(t, "David");
  assert.equal(p("Tu cherchais ton manteau."), "David cherchait son manteau."); assert.equal(p("Elle cherche ton manteau, tu la regardes."), "Elle cherche le manteau de David, David la regarde.");
  assert.equal(p("Hanna et toi finissez la fondue."), "Hanna et David finissent la fondue."); assert.equal(p("Elle t'a gardé une place. Elles t'ont dit oui."), "Elle lui a gardé une place. Elles lui ont dit oui.");
  assert.equal(p("Avant de t'endormir, tu lui as parlé."), "Avant de s'endormir, David lui a parlé."); assert.equal(p("Elle rêvait de te réveiller."), "Elle rêvait de le réveiller."); assert.equal(p("Ta voisine de palier serre ton verre contre le tien."), "La voisine de palier de David serre le verre de David contre celui de David.");
  assert.equal(p("Tu rentres et la trouves seule."), "David rentre et la trouve seule.");
});
test("Découvrir : un bouton par série, et les autres femmes affichées dans la fiche et dans leurs bulles", () => {
  const app = fs.readFileSync(W + "app.js", "utf8"); for (const t of ["trio", "orgie", "dernier homme", "belle-mère et ses amies", "réveil coquin"]) assert.ok(app.includes('["' + t + '", "'), t);
  assert.match(app, /f\.scene && m\.ix\.tags\.indexOf\(normText\(f\.scene\)\) < 0/); assert.match(app, /autres: Array\.isArray\(source\.autres\)/); assert.equal((app.match(/LEA_CAST_SCENES/g) || []).length, 3); assert.match(app, /c\.duo\.concat\(Array\.isArray\(c\.autres\)/);
});
