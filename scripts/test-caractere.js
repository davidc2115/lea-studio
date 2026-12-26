// Voix et caractère de chaque personnage, point de vue unique dans la consigne (« tu » = elle), pour TOUTES les fiches.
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
const V = ctx.leaVoix, solo = chars.filter((c) => !ctx.leaIsDuo(c)), by = (t) => solo.find((c) => c.temperament === t);
const noQ = (t) => String(t).replace(/«[^»]*»|"[^"]*"/g, " ");

test("chaque tempérament du catalogue a sa voix, avec trois exemples bien formés", () => {
  for (const c of solo) assert.ok(V.CARDS[V.family(c, ctx.leaTempGroup(c))], c.name + " " + c.temperament);
  const temps = new Set(solo.map((c) => c.temperament).filter(Boolean)); for (const t of temps) assert.ok(V.CARDS[V.family({ id: "x", temperament: t, personality: "" })] && (V.CARDS[t] || /^(?:sensuelle_langoureuse|sarcastique_piquante|timide_troublee)$/.test(t)), t); assert.equal(V.family(lea), "lea");
  const all3 = Object.values(V.CARDS).flatMap((k) => k.ex); assert.equal(new Set(all3).size, all3.length);
  for (const x of all3) { assert.ok(/«/.test(x), x); assert.equal((x.match(/\*/g) || []).length % 2, 0, x); assert.equal((x.match(/«/g) || []).length, (x.match(/»/g) || []).length, x); }
  // Personnage importé ou créé à la main : lu dans son texte
  assert.equal(V.family({ id: "x", personality: "Ironique et piquante, elle cache tout derrière une vanne." }), "sarcastique"); assert.equal(V.family({ id: "x", personality: "Une femme." }, "vive"), "petillante");
});
test("la réaction prévue par la fiche arrive au bon moment, sinon un trait différent à chaque tour", () => {
  const c = by("sarcastique"), g = A("« Quoi encore ? »"), o = { user: "David" };
  assert.match(V.cue(c, [g, U("tu es très belle ce soir")], o), /compliment → ta réaction à toi : /); assert.match(V.cue(c, [g, U("j'ai revu mon ex hier")], o), /autre femme → /); assert.match(V.cue(c, [g, U("ok")], o), /répond à peine → /);
  const seen = new Set(); const h = [g]; for (let i = 0; i < 6; i++) { h.push(U("je t'écoute, raconte un peu ta journée")); seen.add(V.cue(c, h, o)); h.push(A("« Bof. »")); } assert.ok(seen.size >= 5, [...seen].join(" / "));
});
test("point de vue : dans la fiche, « tu » devient le prénom du joueur, jamais dans les répliques", () => {
  const p = (t) => V.pov(t, "David");
  assert.equal(p("Elle frappe à ta porte. Ta fille n'est pas là. Tu ouvres et tu la fais entrer."), "Elle frappe à la porte de David. La fille de David n'est pas là. David ouvre et David la fait entrer.");
  assert.equal(p("Te demande si tu viens, puis te regarde. T'envoie un message."), "Lui demande si David vient, puis le regarde. Lui envoie un message.");
  assert.equal(p("La femme de ton père, chez toi. Dit « et toi, tu viens ? »"), "La femme du père de David, chez David. Dit « et toi, tu viens ? »"); assert.equal(p("Ton neutre et mesuré, te le reproche plus tard."), "Ton neutre et mesuré, le lui reproche plus tard.");
  assert.equal(V.pov("Elle compte sur toi, à côté de ton lit.", ""), "Elle compte sur le joueur, à côté du lit du joueur.");
  let left = 0; for (const c of solo) left += (noQ(V.pov(c.scenario, "David")).match(/(?<![\wÀ-ÿ])(?:chez toi|tu|toi)(?![\wÀ-ÿ])/g) || []).filter(() => !/(?<![\wÀ-ÿ])(?:je|j')/i.test(noQ(c.scenario))).length; assert.equal(left, 0);
});
test("accueil à la 3e personne donné en « je » au modèle ; les accueils déjà en « je » restent intacts", () => {
  assert.equal(V.self1("*Nina se glisse sous ta couette, se blottit contre toi et laisse sa main descendre.* « Viens. »", "Nina"), "*Je me glisse sous ta couette, me blottis contre toi et laisse ma main descendre.* « Viens. »");
  assert.equal(V.self1("*Je passe tôt et je te croise.* « Désolée. »", "Lucie"), "*Je passe tôt et je te croise.* « Désolée. »");
  let n = 0; for (const c of solo) { const f = String(c.name).split(" ")[0], o = V.self1(c.greeting, f); if (o !== c.greeting) n++; assert.ok(!/undefined/.test(o)); assert.equal((o.match(/\*/g) || []).length, (String(c.greeting).match(/\*/g) || []).length, c.name); } assert.ok(n > 1600);
});
test("chaîne complète : la voix est le dernier rappel, l'invitée ne se croit pas chez elle, plus d'exemples identiques pour toutes", async () => {
  const lea0 = all.find((c) => c.id === "lea"); // les deux versions de Léa : intégrée et catalogue
  const l2 = await ask(lea, [A(lea.greeting), U("Oui Léa , entre vite")], "« Merci. »"); assert.match(l2.sys, /Au départ, vous êtes chez LUI/); assert.match(l2.sys, /- Tes réactions [^\n]*dit « arrête… »/); assert.ok(!/Je suis Léa/.test(lea.greeting + lea0.greeting));
  const l = await ask(lea0, [A(lea0.greeting), U("Oui Léa , entre vite te mettre a l'abri")], "« Merci. »");
  assert.match(l.sys, /Au départ, vous êtes chez LUI \(David\) : c'est TOI qui arrives/); assert.match(l.sys, /Elle frappe à la porte de David/); assert.match(l.sys, /TA VOIX/); assert.match(l.last, /\[TON CARACTÈRE D'ABORD, Léa : [^\]]*voix basse[^\]]*\]$/); assert.match(ctx.__cap.hist[0].content, /\*Je frappe timidement à la porte/);
  const ex = new Set(); for (const t of ["sarcastique", "clown", "dominante", "maladroite", "intello"]) { const c = by(t), r = await ask(c, [A(c.greeting), U("Bonsoir, tu vas bien ?")], "« Oui. »"); assert.ok(!/je mens\. Bon\. Voilà/.test(r.sys)); const m = r.sys.match(/Deux exemples de ta VOIX[^\n]*\n([\s\S]*?)\n- Ce caractère/); assert.ok(m, t); ex.add(m[1]); assert.ok(r.last.includes(V.CARDS[t].v), t); } assert.equal(ex.size, 5);
  // Relation avancée : la timide ose davantage, sans changer de voix
  assert.match(V.stage("lea", 2, 8), /intimidée/); assert.match(V.stage("lea", 20, 8), /oses une petite plaisanterie/);
});
test("une réponse riche n'est plus réduite à son premier geste ; paroles sans guillemets reconnues", async () => {
  const raw = "*Je me dépêche d'avancer d'un pas, les pieds qui tracent un sillon sur le sol humide, avant de me raviser et de poser une main sur la poignée pour vérifier qu'elle ne va pas se refermer.*\nTu… tu me fais une mauvaise blague, là, hein ? *Je souris malgré moi en regardant ses chaussures déjà trempées, puis je baisse les yeux vers mon jean qui goutte sur son carrelage.* Je veux dire… enfin, je préférerais pas être la première à inonder ton entrée. *Un rire nerveux m'échappe, trop fort, et je me mords la joue.*\n\n…Et puis ma chaussette gauche est trouée. *Je cache mon pied derrière l'autre, juste assez tard pour que tu l'aies vu.* Désolée pour les dégâts. *J'hésite, puis j'ajoute :* Tu as des serviettes, au moins ? Ou des trucs en papier, n'importe quoi ?";
  const r = await ask(lea, [A(lea.greeting), U("Oui Léa , entre vite te mettre a l'abri")], raw), n = r.out.split(/\s+/).length;
  assert.ok(n > 80 && n <= 150, String(n)); assert.match(r.out, /« Tu… tu me fais une mauvaise blague, là, hein \? »/); assert.match(r.out, /« Je veux dire… enfin/); assert.match(r.out, /tes chaussures déjà trempées/); assert.match(r.out, /[.!?…][»*)]?\s*[»*)]?$/); assert.equal((r.out.match(/\*/g) || []).length % 2, 0);
  // Narration nue sans aucune parole : reste un geste
  const g = await ask(lea, [A(lea.greeting), U("entre")], "*Je frissonne.* Je m'approche du feu, les mains tendues vers les flammes."); assert.ok(!/« Je m'approche/.test(g.out), g.out);
});
test("geste glissé dans une réplique, mot mis en valeur, « je rit » : remis en forme sans rien perdre", async () => {
  const run = async (t) => (await ask(lea, [A(lea.greeting), U("ça va toi ?")], t)).out;
  const a = await run("*Je pose le café devant toi.*\n« Adorable, c'est le mot ? *J'attrape mon stylo, je le repose.* Parce que moi, j'ai perdu le compte.\n\nEt toi ? *Je baisse la voix.* T'inquiète, je ne suis pas ton thérapeute. » *Je tourne la tête vers la fenêtre.*");
  assert.match(a, /« Adorable, c'est le mot \? » \*J'attrape mon stylo, je le repose\.\* « Parce que moi, j'ai perdu le compte\. »/); assert.match(a, /« T'inquiète, je ne suis pas ton thérapeute\. » \*Je tourne la tête/);
  const b = await run("*Je pose une main sur ton épaule, en pleine révérence.*\nAh, le complice ! Tu es un vrai *Mr. Bean* du stress, tu sais, tu fais ton sourire de réunion et tu crois que personne ne le voit. *Je rit en imitant ta voix.* \"Je suis *David* ! Homme d'affaires ! *Glou glou* !\" *Je fais des bulles avec les doigts.*");
  assert.match(b, /« Ah, le complice ! Tu es un vrai Mr\. Bean du stress/); assert.match(b, /\*Je ris en imitant ta voix\.\*/); assert.match(b, /« Je suis David ! Homme d'affaires ! Glou glou ! »/);
  for (const o of [a, b]) { assert.ok(!/«[^»]*\*[^»]*»/.test(o), o); assert.equal((o.match(/«/g) || []).length, (o.match(/»/g) || []).length); }
});
