/* Tempérament, cohérence et profil du joueur, sur TOUS les personnages seuls du catalogue. */
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadCatalogue } from "./lib/catalogue.mjs";
const W = fileURLToPath(new URL("../android/app/src/main/assets/www/", import.meta.url));
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaCoreSystem = coreSystem;", "window.leaCoreSystem = coreSystem; window.__note = turnNote; window.__ctx = profilCtx;");
const store = { "lea.settings": "{}" }, el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController, fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js", "decor.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const T = ctx.leaTemp, K = ctx.leaCoh, P = ctx.leaProfil, C = ctx.leaConv;
const solo = loadCatalogue(W).filter((c) => !ctx.leaIsDuo(c)), by = (id) => solo.find((c) => c.id === id);
const U = (t) => ({ role: "user", content: t }), A = (t) => ({ role: "assistant", content: t }), st = { userName: "David", userGender: "homme" };
const helene = by("married_mere_de_ma_compagne_11"), grp = (c) => ctx.leaTempGroup(c);

test("chaque personnage seul a un tempérament décrit à chaque étape, et le mémo le rappelle en dernier", () => {
  const seen = {};
  for (const c of solo) {
    const f = T.family(c, grp(c)), F = T.FAM[f]; seen[f] = (seen[f] || 0) + 1;
    assert.equal(F.p.length, 5, f); assert.ok(F.p.every((x) => x.length > 25), f);
    const m = [A(c.greeting || "Salut."), U("Salut, ça va ?"), A("*Je te regarde.*\n« Ça va. Et toi ? »"), U("je me rapproche de toi, tu es belle")];
    const n = ctx.__note(c, "t_" + c.id, m, m, st), i = n.indexOf("• TON CARACTÈRE, avant tout le reste"), z = n.indexOf("Écris maintenant");
    assert.ok(i > 0 && z > i && n.slice(i, z).split("\n").length === 2, c.name + "\n" + n);
    assert.ok(!/undefined|\bnull\b|NaN/.test(n), c.name); assert.ok(n.length < 3300, c.name + " " + n.length);
  }
  assert.ok(Object.keys(seen).length >= 28, Object.keys(seen).join());
});

test("une réservée ne reçoit plus d'idées de gestes qui la devancent ; une audacieuse mène toujours", () => {
  const PUSH = /défaire un vêtement|la guider|goûter sa peau|guider sa main|tu guides son geste|tu le lui enlèves/;
  for (const c of solo) {
    const g = grp(c), t = T.tier(c, g), m = [A(c.greeting || "Salut."), U("je m'assois à côté de toi"), A("*Je souris.*\n« Tu veux un café ? »"), U("je pose ma main sur ta cuisse"), A("*Je retiens mon souffle.*\n« Ta main… »"), U("je remonte un peu ma main sur ta cuisse")];
    const n = ctx.__note(c, "u_" + c.id, m, m, st), r = T.read(m);
    assert.equal(r.cur, 3, c.name);
    if (t === 0) { assert.ok(!PUSH.test(n), c.name + "\n" + n); if (Number(c.age) >= 21 && c.blood_relation !== true && !(c.tags || []).includes("réveil coquin")) assert.match(n, /C'est lui qui fait les pas/, c.name); }
    if (g === "audace") { assert.equal(t, 3, c.name); assert.equal(T.cap(3, r), 6); assert.ok(!/C'est lui qui fait les pas|n'enlèves aucun vêtement/.test(n), c.name); }
  }
});

test("extrait d'Hélène : elle ne se déshabille plus d'elle-même, elle suit ce qu'il fait ou demande", () => {
  const m = [A(helene.greeting), U("Vas entre"), A("*Je m'assieds.*\n« Ma fille s'emporte vite. »"), U("je pose ma main sur ta cuisse"), A("*Je me fige.*\n« Ta main… »"), U("ma main remontant légèrement sous ta jupe")], o = { c: helene, group: grp(helene), grown: true, turn: 3 };
  const a = T.fix("*Je dénoue le premier bouton de mon chemisier, puis le suivant, lentement.* « Je te regarde aussi. Tu es beau. Je te veux. » *Je soulève mes hanches pour que tu puisses glisser ma jupe bleu marine, et je laisse tomber le tissu au sol.*", m, o);
  assert.ok(!/dénoue|soulève mes hanches|tomber le tissu|Je te veux/.test(a), a); assert.match(a, /mon chemisier/); assert.match(a, /Je te regarde aussi\. Tu es beau\./);
  const b = T.fix("*Je passe une main sur ton torse et je t'enlève ton t-shirt.* « Attends. »", m, o); assert.match(b, /Je passe une main sur ton torse/);
  // Il le demande : elle peut
  const ask = m.slice(0, -1).concat(U("enlève ton chemisier Hélène")); assert.equal(T.read(ask).ask, 5);
  const c = "*Je déboutonne mon chemisier, les doigts un peu raides.* « Ne me regarde pas comme ça. »"; assert.equal(T.fix(c, ask, o), c);
  // En pleine scène, ou pour une audacieuse, rien n'est retenu
  assert.equal(T.fix(c, m, Object.assign({}, o, { act: true })), c);
  const co = solo.find((x) => x.temperament === "coquine" && Number(x.age) >= 21); assert.equal(T.fix(c, m, { c: co, group: grp(co), grown: true, turn: 3 }), c);
});

test("retour en arrière du joueur, refus, invitation : l'échelle suit", () => {
  const m = [A("« Bonsoir. »"), U("je t'embrasse"), A("*Je ferme les yeux.*"), U("ma main sous ton pull")];
  assert.equal(T.read(m).cur, 4); assert.equal(T.read(m.concat(A("« Oui. »"), U("je retire ma main et je recule"))).cur, 0);
  assert.equal(T.read(m.concat(A("*Je repousse ta main.*\n« Non. »"), U("pardon"))).cur, 1);
  assert.equal(T.read([A("« Bonsoir. »"), U("je retire ma chemise")]).ask, 0);
  assert.equal(T.read([A("« Bonsoir. »"), U("retire ta chemise")]).ask, 5);
});

test("elle ne parle plus de lui à la 3e personne", () => {
  const f = (t) => K.nameFix(t, "David");
  assert.equal(f("« Ma fille ne mesure pas toujours la valeur de David. Tu mérites mieux. »"), "« Ma fille ne mesure pas toujours ta valeur. Tu mérites mieux. »");
  assert.equal(f("« Je parle de David tous les jours. »"), "« Je parle de toi tous les jours. »"); assert.equal(f("« Je suis bien avec David. »"), "« Je suis bien avec toi. »");
  assert.equal(f("« Je sais que David mérite mieux. »"), "« Je sais que tu mérites mieux. »");
  for (const same of ["« Écoute, David, je reste. »", "« David. Regarde-moi. »", "« Tu es beau, David. »", "« Merci, David. »"]) assert.equal(f(same), same);
});

test("la main, le moment et les vêtements restent ceux de l'histoire", () => {
  const m = [A("*Je repense à cet après-midi où tu as réparé la porte de ma cuisine, ton t-shirt serré sur tes épaules.*"), U("dis-moi tout")];
  assert.match(K.fix("« J'ai aimé ton t-shirt qui serrait tes épaules, ce matin-là. »", m, {}), /cet après-midi-là/); assert.match(K.fix("« Il pleuvait, ce matin-là. »", m, {}), /ce matin-là/);
  const h = K.handSwap("*Je pose ma main sur ton genou.* *Je baisse le regard sur ta main qui repose sur ma cuisse.*", m, ""); assert.match(h, /ma main qui repose sur ton genou/);
  const t = [A("« Oui. »"), U("je pose ma main sur ta cuisse")], same = "*Je regarde ta main qui repose sur ma cuisse.*"; assert.equal(K.handSwap(same, t, "sur ta cuisse"), same); assert.equal(K.handSwap(same, t, ""), same);
  assert.match(K.clothes("*Je défais un bouton de ton t-shirt.*"), /soulève un peu le bas de ton t-shirt/); assert.equal(K.clothes("*Je défais un bouton de ta chemise.*"), "*Je défais un bouton de ta chemise.*");
  assert.equal(C.youFix("*Je m'écarte d'un pas, pour le laisser venir, sans le laisser deviner que j'ai reculé.*", false), "*Je m'écarte d'un pas, pour te laisser venir, sans te laisser deviner que j'ai reculé.*");
  assert.equal(C.youFix("*Je garde la main là, juste assez pour qu'il sente la chaleur.*", false), "*Je garde la main là, juste assez pour que tu sentes la chaleur.*");
  assert.match(C.pourFix("*Je pose ma main là pour te sentir, je serre ta manche — pas pour te retenir, mais pour rester.*", 40), /pas pour te retenir, mais/);
  assert.equal(C.quoteFix("« Elle a de la chance, avec toi », murmuré-je en regardant un cadre."), "« Elle a de la chance, avec toi » je murmure en regardant un cadre."); assert.equal(C.quoteFix("([« Ce pull est trop fin. »])"), "(Ce pull est trop fin.)");
  assert.ok(!/nue sous/.test(K.fix("*Je me recale contre le dossier, nue sous mes vêtements encore portés.* « Viens. »", m, {})));
  assert.match(K.sense([A("« Oui. »"), U("j'ai vu comme tu le regardais quand j'ai réparé la porte")], {}), /tu ME regardais/); assert.equal(K.sense([A("« Mon mari est là. »"), U("j'ai vu comme tu le regardais")], {}), "");
  // Jupe dite enlevée, mais il écrit « sous ta jupe » : elle la porte encore
  const R = ctx.leaLong.register([A("*Je soulève mes hanches pour que tu puisses glisser ma jupe sur mes cuisses, et je laisse tomber le tissu au sol.*")]); assert.equal(R.fait["elle|jupe"].st, "retiré");
  assert.ok(!ctx.leaLong.register([A("*J'enlève ma jupe.*"), U("je glisse ma main sous ta jupe")]).fait["elle|jupe"]);
});

test("mémo d'Hélène : tenue stable et en couleurs, point de départ rappelé, plus de « valeur de David »", () => {
  const m = [A(helene.greeting), U("Vas entre , mais , je n'est pas grand chose a dire tu sais")]; let n = ctx.__note(helene, "h1", m, m, st);
  assert.match(n, /chemisier crème, jupe bleu marine/); assert.match(n, /sa valeur \(à lui, à qui tu parles\)/); assert.ok(!/valeur de David/.test(n), n);
  for (const x of [["*Mon chemisier crème me serre un peu.*\n« Oui. »", "Tu crois ?"], ["« Oui, je crois. »", "Ah"]]) m.push(A(x[0]), U(x[1]));
  n = ctx.__note(helene, "h1", m, m, st); assert.match(n, /chemisier crème, jupe bleu marine/); assert.match(n, /la dispute avec ta fille/);
});

test("profil : l'ancienne biographie remplit les cases, l'histoire du personnage passe avant", () => {
  const b = "Homme, hetero , 38 ans , musclé , bite de 20 cm bien épaisse", p = P.parse(b, false);
  assert.deepEqual(JSON.parse(JSON.stringify(p)), { age: 38, orient: "hetero", morph: "muscle", long: 20, epais: "epaisse" }); assert.equal(P.rest(b + ", j'adore la moto", false, p), "j'adore la moto");
  assert.equal(P.parse("16 ans").age, undefined);
  const s = Object.assign({}, st, { userBio: b, profil: Object.assign({}, p, { taille: 182, statut: "marie", partenaire: "Julie", enfants: 2, enfants_noms: "Léo et Emma", traits: ["doux"], limites: "pas de violence" }) });
  const g = (c) => ctx.leaCoreSystem(c, s, "p_" + c.id, [A(c.greeting || "Salut.")], "nvidia", "");
  const h = g(helene); assert.match(h, /38 ans, 1 m 82, musclé/); assert.match(h, /Tu as 12 ans de plus que lui/); assert.match(h, /Sa compagne, ta fille, s'appelle Julie/); assert.ok(!/il est marié à Julie/.test(h)); assert.match(h, /pas de violence/);
  const col = by("collegue_06"); assert.match(g(col), /il est marié à Julie ; tu le sais/);
  let young = 0, blood = 0;
  for (const c of solo) { const t = g(c); assert.ok(!/undefined|NaN|\bnull\b/.test(t.slice(0, 2600)), c.name); if (Number(c.age) < 21) { young++; assert.ok(!/côté intime/.test(t), c.name); } if (c.blood_relation === true) { blood++; assert.ok(!/côté intime/.test(t), c.name); } }
  assert.ok(young > 0);
  const w = Object.assign({}, st, { userGender: "femme", profil: { age: 30, bonnet: "D", tour: 90, statut: "celibataire" } }); assert.match(P.lines(w, col, ctx.__ctx(col)).join("\n"), /poitrine 90D/);
  assert.ok(!/<|>/.test(P.lines(Object.assign({}, st, { profil: { metier: "<img src=x>" } }), col, ctx.__ctx(col)).join("")));
});

test("profil : l'onglet s'affiche pour un homme et pour une femme, sans texte injecté", () => {
  const h = P.html({ userName: "<b>x</b>", userGender: "homme", profil: { statut: "marie", partenaire: "\"><script>" } }), f = P.html({ userGender: "femme" });
  assert.match(h, /Longueur du sexe/); assert.ok(!/Bonnet/.test(h)); assert.match(f, /Bonnet/); assert.ok(!/Barbe|Longueur du sexe/.test(f)); assert.ok(!/<script>|<b>x/.test(h));
  const app = fs.readFileSync(W + "app.js", "utf8"); assert.match(app, /\["profil", "Mon profil"\]/); assert.match(app, /profil: \(loadSettings\(\) \|\| \{\}\)\.profil/);
  assert.equal((app.match(/id="set-bio"/g) || []).length, 0);
});
