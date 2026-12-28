/* Contrôle de TOUS les personnages tels que l'appli les charge (3 006) : âge et lien possibles, voix, accueil, tenues,
 * lieux, corps, consigne envoyée au modèle. Un fichier non lu fait échouer le test (voir lib/catalogue.mjs). */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue, TOTAL_MIN } from "./lib/catalogue.mjs";
const W = "android/app/src/main/assets/www/", all = loadCatalogue(W);
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { roleKeyOf, coreSystem, kinLine }; window.leaIsDuo = (c) =>");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController, fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js", "decor.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const solo = all.filter((c) => !ctx.leaIsDuo(c)), role = (c) => ctx.__x.roleKeyOf(c, c.personality), lien = (c) => ctx.__x.kinLine(c), first = (c) => c.name.split(" ")[0];
const speech = (g) => String(g || "").replace(/\*[^*]*\*/g, " ").trim(), acts = (g) => (String(g || "").match(/\*[^*]+\*/g) || []).join(" ");
const none = (bad) => assert.deepEqual(bad.slice(0, 12), [], bad.length + " fiche(s)");

test("les 3 006 personnages sont lus, aucun fichier oublié", () => { assert.ok(all.length >= TOTAL_MIN && TOTAL_MIN >= 3006); assert.equal(new Set(all.map((c) => c._file)).size, 20); assert.equal(all.filter((c) => c._file === "characters-role-expansion.js").length, 240); });
test("chacune a une voix reconnue, un corps complet, des tenues et des lieux (sans enfants)", () => {
  none(solo.flatMap((c) => { const p = c.physique || {}, b = []; if (c.blood_relation !== true && !(ctx.leaVoix.card(c) && ctx.leaVoix.CARDS[ctx.leaVoix.family(c)])) b.push("voix " + c.temperament); if (!p.morph || !p.bonnet || !p.prompt_en || !p.taille_cm) b.push("corps");
    if (!(c.outfits || []).length) b.push("tenues"); if (!(c.places || []).length || c.places.some((x) => /\bkids?\b|enfants/i.test(x))) b.push("lieux"); if (!(Number(c.age) >= 18)) b.push("âge"); return b.map((x) => c.id + " : " + x); }));
});
test("âge possible pour le lien : une mère de ta compagne n'a pas 25 ans, une amie de ta fille n'en a pas 55", () => {
  const R = { "mere-de-ma-compagne": [40, 60], "mere-d-un-ami": [38, 60], "mere-ami": [38, 60], "mere-compagne": [40, 60], "meilleure-amie-de-ta-fille": [18, 38], "belle-fille": [18, 38], "fille-d-un-ami": [18, 35], tante: [28, 60] };
  none(solo.filter((c) => c.blood_relation !== true && R[role(c)] && (c.age < R[role(c)][0] || c.age > R[role(c)][1])).map((c) => c.id + " " + role(c) + " " + c.age));
  none(solo.filter((c) => { const m = String(c.scenario).match(/Personnage : [^\n,]+, (\d+) ans/); return m && Number(m[1]) !== Number(c.age); }).map((c) => c.id + " : âge du scénario"));
  none(solo.filter((c) => { const m = String(c.looks_en || "").match(/(\d+) years old/); return m && Number(m[1]) !== Number(c.age); }).map((c) => c.id + " : âge de la description"));
});
test("accueil : une action, des paroles à elle (jamais « Elle vient récupérer… » entre guillemets), pas de texte passe-partout", () => {
  none(solo.flatMap((c) => { const g = String(c.greeting || ""), s = speech(g), b = []; if (c.id === "lea") return []; if (!acts(g)) b.push("sans action"); if (s.length < 8) b.push("sans paroles");
    if (/dans le contexte de|prend l'initiative|J'aimerais qu'on (?:s'en occupe|en parle) ensemble/.test(g)) b.push("passe-partout");
    if (/^[«"\s]*Elle (?:vient|revient|propose|veut|prépare|organise|cherche|demande|souhaite|apporte|débarque|lance|compare|coordonne|retrouve)(?![\wÀ-ÿ])/.test(s)) b.push("3e personne : " + s.slice(0, 60)); return b.map((x) => c.id + " : " + x); }));
});
test("accueils des 240 et des 60 professionnelles : uniques, à son prénom, gardés au chargement", () => {
  const ex = all.filter((c) => /^role_|^married_(?:secretaire|collegue|autre)_/.test(c.id)); assert.ok(ex.length >= 300);
  const role240 = ex.filter((c) => /^role_/.test(c.id)); assert.equal(new Set(role240.map((c) => c.greeting)).size, 240); for (const c of role240) { assert.ok(c.greeting.startsWith("*" + first(c) + " "), c.id); assert.match(c.greeting, /\*\n« [\s\S]+ »$/, c.id); assert.ok(ctx.leaDecor.of(c).key === c.decor, c.id); }
  const raw = JSON.parse(fs.readFileSync(W + "characters-married.js", "utf8").match(/=\s*(\[[\s\S]*\]);?\s*$/)[1]); const R = new Map(raw.map((c) => [c.id, c]));
  none(ex.filter((c) => R.has(c.id) && R.get(c.id).greeting.replace(/Manon/g, first(c)) !== c.greeting.replace(/Manon/g, first(c))).map((c) => c.id));
  for (const c of ex.filter((x) => /married_secretaire/.test(x.id))) assert.ok(c.scenario.includes("💜 Scénario : " + c.title) && c.system_extra.includes(c.greeting.replace(/\s+/g, " ").slice(0, 60)), c.id);
});
test("consigne envoyée au modèle : le lien est celui de la fiche, le vouvoiement de l'accueil est repris", () => {
  const bad = [];
  for (const c of solo) {
    const s = ctx.__x.coreSystem(c, { userName: "David" }, c.id, [{ role: "assistant", content: c.greeting || "Bonsoir." }, { role: "user", content: "Bonsoir" }], "nvidia", false), who = (s.match(/- Toi : ([^\n]*)/) || [])[1] || "", k = lien(c), no = (w) => bad.push(c.id + " : " + w + " | " + who.slice(0, 120));
    if (!who.includes(";")) no("sans lien");
    if (/m[èe]re (?:adulte )?de (?:ta|ma) (?:compagne|femme)/i.test(k) && !/MÈRE de (?:sa|son ancienne) compagne/.test(who)) no("mère de ta compagne");
    if (/femme de ton p[èe]re/i.test(k) && !/FEMME DE SON PÈRE/.test(who) && !/demi/i.test(k + who)) no("femme de ton père");
    if (/(?:[ée]pouse|femme) de ton fils/i.test(k) && !/FEMME DE SON FILS/.test(who)) no("épouse de ton fils");
    if (/^[^.]*(?:[ée]pouse|femme) de ton fr[èe]re/i.test(k) && !/FEMME DE SON FRÈRE/.test(who)) no("femme de ton frère");
    const sp = speech(c.greeting), v = /(?<![\wÀ-ÿ])(?:vous|votre|vos)(?![\wÀ-ÿ])/i.test(sp) && !/(?<![\wÀ-ÿ])(?:tu|te|toi|ton|ta|tes)(?![\wÀ-ÿ])/i.test(sp); if (v !== /vouvoyé en l'accueillant/.test(s)) no("vouvoiement");
    if (c.blood_relation !== true && !/- Ta façon de parler : /.test(s)) no("voix absente");
    if (/mariée à (?:ton|ta|son) /i.test(who)) no("conjoint du point de vue du joueur");
  }
  none(bad);
});
test("les descriptions d'une même fiche disent la même chose (cheveux, bonnet) ; deux femmes d'un duo n'ont pas le même prénom", () => {
  const hair = (x) => (String(x).replace(/[()]/g, "").match(/[^,]*\bhair\b[^,]*/) || [""])[0].trim().replace(/:[\d.]+/, ""), cup = (x) => (String(x).match(/\b([A-K])-cup/) || [])[1];
  none(solo.filter((c) => c.id !== "lea" && c.physique && ((hair(c.looks_en) && hair(c.looks_en) !== hair(c.physique.prompt_en)) || (cup(c.looks_en) && cup(c.looks_en) !== cup(c.physique.prompt_en)) || (cup(c.physique.prompt_en) && cup(c.physique.prompt_en) !== c.physique.bonnet))).map((c) => c.id));
  none(all.filter((c) => c.duo && c.duo[0].name.split(" ")[0] === c.duo[1].name.split(" ")[0]).map((c) => c.id));
});
test("l'accueil envoyé au modèle est entièrement à « je » (ni prénom suivi d'un verbe, ni suite à la 3e personne)", () => {
  const V = Object.keys(ctx.leaVoix.V31).filter((v) => ctx.leaVoix.V31[v] !== v && !/^(?:a|est|part|bat|fait|lit|écrit|avait|était|sort|court|dort|sent)$/.test(v)).join("|");
  none(solo.flatMap((c) => { const r = acts(ctx.leaVoix.self1(c.greeting, first(c))), b = [];
    if (new RegExp("(?<![\\wÀ-ÿ])" + first(c) + " (?:te |t'|se |s'|le |la |les |l'|lui )?(?:" + V + ")(?![\\wÀ-ÿ])").test(r)) b.push("prénom + verbe");
    if (/(?:^|\*)\s*(?:Je |J')/.test(r) && new RegExp("(?:,| et| puis) (?:te |t'|le |la |les |l'|lui |en )?(?:" + V + ")(?![\\wÀ-ÿ])").test(r)) b.push("suite à la 3e personne");
    return b.map((x) => c.id + " : " + x + " : " + r.slice(0, 160)); }));
});
test("rôle reconnu pour chacune (22 mères de compagne et 28 mères d'ami recevaient « rôle : mere compagne ») ; lien bien écrit", () => {
  none(solo.flatMap((c) => { const s = ctx.__x.coreSystem(c, { level: 20 }, c.id, [{ role: "assistant", content: c.greeting }], "nvidia", ""), b = [];
    if (/- Toi : [^\n]*rôle : /.test(s)) b.push("rôle non reconnu"); if (/du joueur ou (?:compagne|petite amie)/.test(s)) b.push("lien mal écrit");
    return b.map((x) => c.id + " : " + x); }));
});
test("hors des *gestes*, ses paroles ne sont pas réécrites (« Elle arrive samedi », la fille du joueur, devenait « J'arrive samedi »)", () => {
  const out = (g) => String(g).replace(/’/g, "'").replace(/\*[^*]*\*/g, "¤");
  none(solo.filter((c) => out(ctx.leaVoix.self1(c.greeting, first(c))) !== out(c.greeting)).map((c) => c.id));
  assert.equal(ctx.leaVoix.self1("*Sofia pose un cactus sur ton bureau et vient s'asseoir sans se presser*\nElle s'appelle Gérard.", "Sofia"), "*Je pose un cactus sur ton bureau et viens m'asseoir sans me presser*\nElle s'appelle Gérard.");
});
