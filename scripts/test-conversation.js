/* Conversation : les deux extraits du joueur du 27/12 (Hélène Robert, Maëlle Guérin) rejoués dans la chaîne réelle, puis
 * vérifiés sur tout le catalogue : un seul mémo, aucun trait placé sans raison, réponse courte comprise, tenues suivies. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { loadCatalogue } from "./lib/catalogue.mjs";
const W = "android/app/src/main/assets/www/", all = loadCatalogue(W);
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply, tempGroup, loadEtat, mergeEtat, extractMemoryEnvelope, localEtatPatch, isRefusalReply, keptRefusals, geminiThinkingConfig }; window.leaIsDuo = (c) =>");
const store = {}, ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} }), bodies = []; let reply = "";
const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async (u, o) => { if (!/chat\/completions/.test(u)) return { ok: false, status: 404, text: async () => "", json: async () => ({}), headers: { get: () => "" } }; bodies.push(JSON.parse(o.body)); const t = JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: "stop" }] }); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t), headers: { get: () => "" } }; },
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "trio.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
vm.runInContext(src, ctx);
const J = (x) => JSON.parse(JSON.stringify(x)); const C = ctx.leaConv, A = (content, x) => Object.assign({ role: "assistant", content }, x), U = (content) => ({ role: "user", content }), by = (id) => all.find((c) => c.id === id);
const ask = async (c, msgs, r) => { bodies.length = 0; reply = r || "*Je pose mon sac.*\n« Je te crois. Elle est comme ça avec tout le monde, même avec son père. »"; Object.keys(store).forEach((k) => { if (/memory|etat|bond/i.test(k)) delete store[k]; }); const out = await ctx.__x.generateReply(c, msgs.map((m, i) => Object.assign({ ts: i + 1 }, m)), { nvidiaKeys: "nvapi-testtesttest", userName: "David", chatEngine: "nvidia" }, c.id); const b = bodies[0], h = b.messages; return { out: out.reply, b, sys: h[0].content, hist: h.slice(1), last: h[h.length - 1].content, n: bodies.length }; };
const helene = by("married_mere_de_ma_compagne_11"), maelle = by("au_af_04");
const HEL = [A(helene.greeting), U("Bah être alors"), A("*Je m'assois sur le canapé.* « Qu'est-ce qui t'a mis hors de toi au juste ? »"), U("Eh bien elle me fait de reproche sans arrêt , et je ne le supporte plus"), A("*Je tourne la tête vers toi.* « Et toi, tu lui dis quoi quand elle t'en fait ? »"), U("Eh bien j essaie de comprendre , mais il n y a rien a comprendre simplement quelle n' ai jamais satisfaite"),
  A("*Je me penche vers l'avant.* « Jamais satisfaite… » *Je hoche la tête, lentement.* « Et toi, ça t'épuise à la longue ? »"), A("Hélène t’envoie une photo un petit selfie timide… 😊", { image: "data:x" }), U("Exactement oui")];

test("Hélène : « Exactement oui » répond à sa question, la photo ne coupe pas le fil, aucun trait de fiche hors sujet", async () => {
  const r = await ask(helene, HEL);
  assert.equal(r.n, 1); assert.match(r.last, /répond à ta question « Et toi, ça t'épuise à la longue \? » : c'est OUI/); assert.match(r.last, /Ne repose pas la question/);
  assert.ok(!r.hist.some((m) => /t’envoie une photo/.test(m.content))); assert.match(r.last, /tu lui as aussi envoyé une photo/);
  assert.ok(!/essence|vitres ouvertes|réponses vagues/.test(r.last), r.last); assert.ok(!/essence|vitres ouvertes|penche la tête sur le côté/.test(r.sys));
  assert.match(r.last, /sa fille ne mesure pas toujours sa valeur \(à lui, à qui tu parles\)/); // ce qu'elle est venue dire, et n'a pas encore dit
  assert.equal((r.last.match(/\n\[/g) || []).length, 1); assert.ok(r.last.length < 1900, String(r.last.length)); assert.ok(r.sys.length < 8200, String(r.sys.length));
});
test("une habitude de la fiche ne revient que si la conversation en parle", () => {
  assert.equal(C.lore(helene, [U("elle me fait des reproches")], "David"), "");
  assert.match(C.lore(helene, [U("on s'arrête prendre de l'essence ?")], "David"), /essence/);
});
test("Maëlle : robe ouverte, bretelles descendues, encore portée ; accueil lu à « je » par tous les suivis", async () => {
  const r = await ask(maelle, [A(maelle.greeting), U("Oh , alors reirons là faisant glisser les bretelles de ta robes")], "*Je ris contre ta bouche et je tire sur l'ourlet de ton tee-shirt.*\n« Tu ranges tes livres par couleur ? C'est presque aussi sexy que tes avant-bras. Presque. »\n« Lève les bras, toi. »");
  assert.match(r.last, /Tenues : toi, robe \(ouverte, bretelles descendues\)/); assert.match(r.last, /pas de peau nue dessous sans l'enlever d'abord/);
  assert.ok(!/livres par couleur|avant-bras/.test(r.out), r.out); assert.match(r.out, /Lève les bras, toi/);
  const w = C.wear([A("*Je te tends le dos, ma robe ouverte.*"), U("je te retire ta robe"), A("*Je déboutonne ta chemise.*")]);
  assert.deepEqual([...w.elle], []); assert.deepEqual([...w.off.elle], ["robe"]); assert.match(w.lui.join(), /chemise \(ouverte\)/);
});
test("exemples de voix : jamais envoyés au modèle, retirés s'ils reviennent ; commentaire sur ses propres phrases une seule fois", () => {
  const V = ctx.leaVoix; for (const c of all.filter((x) => !ctx.leaIsDuo(x) && x.blood_relation !== true)) { const t = C.character(c, ctx.__x.tempGroup(c), "David"); if (Object.values(V.CARDS).some((k) => k.ex.some((e) => t.includes(e)))) assert.fail(c.id); }
  const prev = [A("« Je peux te demander un truc ? » *Je me fige.* « Je viens vraiment de dire ça à voix haute. »"), U("oui")];
  const out = C.clean("*Je regarde la fenêtre un moment, sans parler, les mains sur mes genoux.*\n« Elle t'en demande trop. Je viens de demander ça. Ça sort tout seul, maintenant. »\nPourquoi je lui dis ça ?", prev);
  assert.match(out, /Elle t'en demande trop\./); assert.ok(!/sort tout seul|Pourquoi je lui dis|viens de demander/.test(out), out);
  assert.equal(C.clean("« Oui. »", prev), "« Oui. »");
});
test("le caractère évolue avec ce qui se passe, sans niveau d'intimité", () => {
  const conv = (n, u) => Array.from({ length: n }, (_, i) => (i % 2 ? U(u) : A("*Je souris.* « D'accord. »")));
  assert.match(C.evolution(helene, "reservee", conv(4, "ça va")), /encore intimidée/); assert.match(C.evolution(helene, "reservee", conv(24, "ça va")), /commences à te sentir bien/); assert.match(C.evolution(helene, "reservee", conv(60, "merci, j'ai peur de la perdre")), /commences à te sentir bien/); // une réservée ne « prend les devants » qu'après une vraie intimité
  assert.match(C.evolution(helene, "douce", conv(60, "merci, j'ai peur de la perdre")), /./);
  assert.ok(C.stageOf(conv(8, "elle me fait des reproches")).score > C.stageOf(conv(8, "ok")).score); assert.match(C.evolution(maelle, "audace", conv(10, "tu m'enerves, laisse tomber")), /blessée/);
  // même score, voix différentes : chaque famille a sa propre évolution
  assert.equal(new Set(Object.values(C.STAGES).flat()).size, 18);
});
test("réglages NVIDIA conseillés, une seule consigne principale, humeur gardée d'un message à l'autre", async () => {
  const r = await ask(helene, HEL, "*Je pose mon sac sur la table basse.*\n« Elle ne voit pas ce que tu fais pour elle. Moi, je le vois. »\n<LEA_MEMORY>{\"resume\":\"Il a reconnu être épuisé ; je lui ai dit que je voyais ses efforts.\",\"humeur\":\"touchée qu'il se confie, un peu honteuse pour ma fille\",\"etat\":{\"lieu\":\"salon de David\"}}</LEA_MEMORY>");
  assert.equal(r.b.temperature, 1); assert.equal(r.b.top_p, 0.95); assert.ok(!("frequency_penalty" in r.b) && !("presence_penalty" in r.b)); assert.equal(r.b.messages.filter((m) => m.role === "system").length, 1); assert.match(r.sys, /^Tu es Hélène Robert/); assert.equal(r.b.chat_template_kwargs && r.b.chat_template_kwargs.enable_thinking, false);
  const env = ctx.__x.extractMemoryEnvelope("« Oui. »\n<LEA_MEMORY>{\"humeur\":\"touchée\",\"etat\":{\"lieu\":\"salon\"}}</LEA_MEMORY>"); assert.equal(env.memoryUpdate.etat.humeur, "touchée"); ctx.__x.mergeEtat("t1", env.memoryUpdate.etat); assert.equal(ctx.__x.loadEtat("t1").humeur, "touchée");
});
test("les 2 806 : un seul mémo, sans jauge d'intimité, caractère présent, rien de contradictoire", async () => {
  const bad = [];
  for (const c of all.filter((x) => !ctx.leaIsDuo(x))) {
    const r = await ask(c, [A(c.greeting || "*Je te regarde.*"), U("Exactement oui")]), no = (x) => bad.push(c.id + " : " + x);
    if ((r.last.match(/\n\[/g) || []).length !== 1 || !/60 à 120 mots\.\]$/.test(r.last)) no("mémo");
    if (/\/100|RYTHME :|VOTRE RELATION|Cette fois : laisse paraître|Écris une réponse NEUVE/.test(r.sys + r.last)) no("ancien rappel");
    if (/undefined|(?<![a-z])null(?![a-z])|\[object/.test(r.sys + r.last)) no("valeur vide");
    if (c.blood_relation !== true && !/OÙ TU EN ES AVEC LUI : \S/.test(r.sys)) no("évolution");
    if (c.blood_relation === true && /crûment/.test(r.sys)) no("lien de sang");
    if (r.last.length > 2300) no("mémo long " + r.last.length);
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + " fiche(s)");
});
test("carnet du modèle : balises oubliées, coupé ou rangé en objets, il est lu et ne s'affiche jamais", () => {
  const x = ctx.__x.extractMemoryEnvelope, a = x("*Je souris.* « Oui. »\n\n{\"resume\":\"Il s'est confié.\",\"humeur\":\"touchée\",\"etat\":{\"lieu\":\"salon\",\"elle_porte\":{\"robe\":\"ouverte\"}},\"facts\":\"coupé en plein mi");
  assert.equal(a.reply, "*Je souris.* « Oui. »"); assert.equal(a.memoryUpdate.resume, "Il s'est confié."); assert.equal(a.memoryUpdate.etat.lieu, "salon");
  ctx.__x.mergeEtat("t2", a.memoryUpdate.etat); assert.equal(ctx.__x.loadEtat("t2").elle_porte, "robe ouverte");
  assert.equal(x("« Bien. »\n---\n```json\n{\"resume\":\"ok\"}\n```").reply, "« Bien. »");
  assert.equal(x("« Elle a dit {rien} et je l'ai crue. »").reply, "« Elle a dit {rien} et je l'ai crue. »");
});
test("Hélène est chez lui, et « ma fille » reste la sienne", async () => {
  const r = await ask(helene, HEL, "*Je baisse les yeux un moment, les mains sur mon sac.*\n« Quand j'ai vu ta fille avec toi la première fois, je me suis dit qu'elle avait de la chance. »"); assert.match(r.sys, /Au départ, vous êtes chez LUI/); assert.match(r.out, /j'ai vu ma fille avec toi/);
});

// ---------- Retour du 27/12 au matin : boucles et inversion des corps dans les scènes proches ----------
const manon = by("sty_geek_voisine_10"); // timide, 30 ans
const LOOP = [A(manon.greeting), U("viens on se pose sur le canapé"), A("*Je m'assois près de toi, et je ris nerveusement.*\n« Tu me fais de l'effet, David. »"), U("Oui toi aussi tu me fais de l'effet"), A("*Je croise les jambes, mal à l'aise, et je ris nerveusement.*\n« Je me sens bien avec toi. »"), U("je pose ma mains sur ta cuisse"),
  A("« C'est nouveau pour moi. »\n« Je ne veux pas que tu t'arrêtes. »"), U("je remonte légèrement ma mains sous ta jupe"), A("« C'est nouveau pour moi. J'ai peur, mais… je ne veux pas que tu t'arrêtes. »\n*Je te regarde, et je ris nerveusement.*"), U("je remonte encore un peu ma mains sur ta cuisse")];
test("boucle : contact, accord donné et redites sont connus ; l'historique envoyé n'est plus une suite de copies", async () => {
  const r = await ask(manon, LOOP, "*Je croise les jambes et je pose mon front contre ton épaule, le souffle court.*\n« C'est nouveau pour moi. Embrasse-moi, avant que je me mette à parler pour ne rien dire. »\n*Ma main trouve la tienne et la garde là, tout contre moi.*");
  assert.match(r.last, /Contact en cours : sa main est sur ta cuisse, sous ta jupe/); assert.match(r.last, /Tu lui as déjà dit oui \(« je ne veux pas que tu t'arrêtes »\)/); assert.match(r.last, /Il le sait déjà[^\n]*C'est nouveau pour moi/); assert.match(r.last, /Gestes déjà faits, laisse-les : [^.]*sourire ou rire/); assert.match(r.last, /TON CARACTÈRE, avant tout le reste/); assert.ok(!/tu guides son geste|défaire un vêtement/.test(r.last), r.last); assert.match(r.last, /pas encore embrassés/);
  assert.equal(r.hist.filter((m) => m.role === "assistant" && /nouveau pour moi/.test(m.content)).length, 1);
  assert.ok(!/nouveau pour moi|croise les jambes/.test(r.out), r.out); assert.match(r.out, /Embrasse-moi/); assert.equal(r.n, 1);
});
test("un refus à elle efface l'accord ; sa main retirée efface le contact", () => {
  assert.equal(C.given([...LOOP, A("« Non, arrête. Pas maintenant. »")]), ""); assert.equal(C.given([...LOOP, A("*Je souris.*"), U("je retire ma main et je me lève")]), "");
  assert.equal(C.contact([...LOOP, U("je retire ma main")]), ""); assert.equal(C.contact([U("je pose la main sur la table")]), "");
});
test("Maëlle : son corps ne passe plus au joueur (« en te caressant le clito »)", async () => {
  const r = await ask(maelle, [A(maelle.greeting), U("je te caresse le clito"), A("*Ma main referme ta queue et je te branle en même temps que tu me caresses.*"), U("puis je glisse mes doigts dans ta chatte")], "*Je gémis contre ta bouche. Ma main continue sur ta queue, je te branle tout en te caressant le clito, le souffle court et les yeux dans les tiens.*\n« Continue, David. »");
  assert.match(r.out, /pendant que tu me caresses le clito/); assert.match(r.last, /ta main à toi est sur sa queue/); assert.match(r.last, /À qui est quoi/);
  assert.equal(C.bodyFix("Je te lèche la chatte. Ton clito gonfle. Ta main sur ma hanche, je te caresse la nuque."), "Tu me lèches la chatte. Mon clito gonfle. Ta main sur ma hanche, je te caresse la nuque.");
});
test("relances courtes comprises : « Nouveau ? », « Mais …? », « toi aussi »", () => {
  assert.match(C.answer([A("« C'est… nouveau pour moi. »"), U("Nouveau ?")]), /relance sur ton « nouveau »/); assert.match(C.answer([A("« Je ne sais pas si je devrais te le dire, mais… »"), U("Mais ...?")]), /va au bout de ta pensée/); assert.match(C.answer([A("« Tu me plais, David. »"), U("Eh bien je dois dire que ...toi aussi")]), /réciproque/);
});
test("les 2 806 dans une scène proche : une façon d'être par tempérament, jamais avant 21 ans ni avec un lien de sang", async () => {
  const bad = [], ways = {};
  for (const c of all.filter((x) => !ctx.leaIsDuo(x))) {
    const r = await ask(c, [A(c.greeting || "*Je te regarde.*"), U("viens"), A("*Je m'approche de toi.*\n« Ne t'arrête pas. »"), U("je pose ma main sur ta cuisse")]), no = (x) => bad.push(c.id + " : " + x), ok = Number(c.age) >= 21 && c.blood_relation !== true, w = (r.last.match(/À ce moment précis, ça donne : ([^\n]*)/) || [])[1];
    if (!/Contact en cours : sa main est sur ta cuisse|SUR LE DOS|QUATRE PATTES|lui derrière toi/i.test(r.last)) no("contact"); if (!w) no("façon d'être absente"); if (!ok && /embrass|baiser|caress|vêtement|contre lui|je te veux/.test(w)) no("scène intime"); if (!ok && /crus|déjà dit oui/.test(r.sys + r.last)) no("consigne intime");
    if (w && ok) ways[ctx.leaTemp.family(c, ctx.__x.tempGroup(c))] = w; if (r.last.length > 2900) no("mémo long " + r.last.length);
    if (Number(c.age) < 28 && !/femme adulte avec sa vie d'adulte/.test(r.sys)) no("adulte");
  }
  assert.deepEqual(bad.slice(0, 12), [], bad.length + " fiche(s)"); assert.ok(new Set(Object.values(ways)).size >= 28, Object.keys(ways).join());
});

// ---------- Yolande : la main posée quatre fois sur sa ceinture, jamais défaite ----------
const yolande = by("rp400_202");
const YOL = [A(yolande.greeting), U("je me rapproche"), A("*Je glisse ma main de ton torse jusqu'à ta ceinture, le bout de mes doigts effleurant le tissu.* « Montre-moi. Je t'écoute. »"), U("je glisse mes mains sur ton cul"), A("*Je recule d'un petit pas.* « Pas si vite. Dis-moi ce que tu vois. »"), U("je te trouve superbe, je t'embrasse"),
  A("*Je ne détache pas mon regard du tien, la paume de ma main posée sur ta ceinture.* « Alors dis-moi… qu'est-ce que tu veux, exactement ? »"), U("toi, toute entière"), A("*Je pose mes mains sur tes hanches, mes doigts qui s'agitent sur ta ceinture.* « Montre-moi ce que tu désires. Ne t'arrête pas maintenant. »"), U("je continue , descendant mes baisers sur tes seins")];
test("Yolande : un geste commencé est mené au bout, dans le mémo comme dans la réponse", async () => {
  assert.equal(C.pending(YOL).o, "ceinture"); assert.equal(C.pending(YOL).n, 3);
  const r = await ask(yolande, YOL, "*Je laisse ma tête tomber en arrière contre le mur, le souffle court, mes doigts qui s'attardent sur ta ceinture.*\n« Comme ça… tu me rends folle, David. »\n*Je te mords doucement l'épaule pour ne pas crier.*");
  assert.match(r.last, /GESTE COMMENCÉ, PAS FINI : ta main est revenue 3 fois sur sa ceinture[^\n]*Maintenant tu la défais pour de bon/); assert.match(r.last, /cette fois c'est toi qui agis/); assert.match(r.last, /Tu lui as déjà dit oui \(« Ne t'arrête pas maintenant »\)/);
  assert.match(r.out, /mes doigts qui défont ta ceinture/); assert.equal(C.pending([...YOL, A(r.out)]), null); // fait : on ne le redemande plus
  // pas d'accord donné : rien n'est forcé, elle finit ou retire sa main
  const no = [...YOL.slice(0, 8), A("*Ma main revient sur ta ceinture.* « Non, pas ce soir. »"), U("d'accord")]; assert.equal(C.given(no), ""); assert.equal(C.finish("*Mes doigts jouent avec ta ceinture.*", no), "*Mes doigts jouent avec ta ceinture.*");
  assert.equal(C.pending([A("*Je sens ta chaleur à travers ton tee-shirt, les mains sur tes épaules.*")]), null);
});
test("les 22 « un peu ivres » restent pompettes mais lucides, dans la fiche et dans la consigne (fiches de famille non modifiées)", async () => {
  const txt = (c) => [c.greeting, c.scenario, c.personality, c.title, c.system_extra].join("\n"), l = all.filter((c) => !ctx.leaIsDuo(c) && c.blood_relation !== true && c.role_hint !== "demi-soeur" && /(?<![a-zà-ÿ])(?:ivre|pompette|éméchée|soûle|trop bu|punch)(?![a-zà-ÿ])/i.test(txt(c)));
  assert.equal(l.length, 22); assert.deepEqual(l.filter((c) => !/lucide|tête claire/.test(txt(c)) || /trop (?:ivre|éméchée|bu)/i.test(txt(c))).map((c) => c.id), []);
  for (const c of l) { const r = await ask(c, [A(c.greeting), U("bonsoir")]); assert.match(r.sys, /un peu pompette au début de l'histoire[^\n]*tu es lucide/, c.id); }
  assert.ok(!/pompette/.test((await ask(helene, HEL)).sys));
});

test("Yolande (27/12, 11 h 59) : sa robe reste la sienne, le joueur est un homme et reste « tu », tics de geste et fautes retirés", async () => {
  const y = by((all.find((c) => c.name === "Yolande Bureau") || {}).id), H = (u, a) => [U(u), A(a)];
  const deb = await ask(y, [A(y.greeting), U("je sers un verre que je te tend et m'en serré un également")], "*Je prends le verre du bout des doigts, le mien qui frôle le sien. Je le porte à mes lèvres, sans le quitter des yeux.*\n« C'est rare de savoir servir sans renverser. Je bois aux filles qui savent prendre leur temps... » *Je détourne le regard, lent.* « Il est tard. Mon fils ne rentrera pas avant demain. »");
  assert.match(deb.out, /le mien qui frôle le tien/); assert.match(deb.out, /sans te quitter des yeux/); assert.match(deb.out, /Je bois aux hommes qui savent prendre leur temps/); assert.match(deb.out, /le regard, lentement/); assert.match(deb.last, /lui \(un homme\) en « tu »/);
  const M = [A(y.greeting), ...H("on a une soirée juste tous les deux", "*Je fais un pas vers toi.* « Oui. » *Je relève le regard vers toi, lascive.* « J'ai chaud, tout à coup. »"), ...H("moi aussi", "*L'air devient épais.* « Moi aussi. » *Je relève le regard vers toi, les yeux mi-clos.* « Ce n'est pas le vin. »"),
    ...H("je glisse ma main sous ta robe , mon autre main deboutonne mon pantalon", "*Je me serre contre toi, le souffle court.* « Continue. »"), U("ta mains est chaude , l'autre mains faisant glisser les bretelles de ta robe , mes baisers descendants sur tes seins")];
  const r = await ask(y, M, "*Je tire ta robe de soirée par-dessus tes épaules, le tissu glissant le long de tes bras jusqu'à tomber au sol. Tes seins se libèrent enfin, et je les presse contre toi.*\n« Tu es prête ? » *Je relève le regard vers toi, les lèvres entrouvertes.* « Ta queue est dure, David. »\n*Je saisis ta nuque et je te embrasse, une main sur ton torre, l'autre sur mon pantalon.*");
  assert.match(r.out, /Je tire ma robe de soirée par-dessus mes épaules, le tissu glissant le long de mes bras/); assert.match(r.out, /Mes seins se libèrent/); assert.match(r.out, /Tu es prêt \?/); assert.match(r.out, /Ta queue est dure/);
  assert.ok(!/Je relève le regard/.test(r.out), r.out); assert.match(r.out, /\*Je saisis ta nuque et je t'embrasse, une main sur ton torse, l'autre sur ton pantalon\.\*/); assert.match(r.last, /À qui est quoi : clito, chatte, seins, robe/);
  // Inversion déjà écrite : corrigée dans ce que le modèle relit
  const r2 = await ask(y, M.concat([A("*Je tire ta robe par-dessus tes épaules.* « Viens. »"), U("hmm viens")]), "*Je souris.* « Oui, viens là, contre moi, tout de suite. »"); assert.ok(r2.hist.some((m) => /Je tire ma robe par-dessus mes épaules/.test(m.content)));
});
test("corrections de personne : rien ne change dans les 2 806 accueils, et une joueuse reste au féminin", () => {
  const n = (s) => s.replace(/[’‘]/g, "'");
  for (const c of all) { if (c.duo) continue; const g = n(ctx.leaVoix.self1(String(c.greeting || ""), c.name.split(" ")[0])); assert.equal(C.ownFix(g, []), g, c.id); assert.equal(n(C.genderFix(g, false)), g, c.id); assert.equal(n(C.typoFix(g)), g, c.id); }
  assert.equal(C.genderFix("« Tu es vraiment beau ce soir. »", true), "« Tu es vraiment belle ce soir. »"); assert.equal(C.genderFix("« J'aime les filles qui osent. »", true), "« J'aime les filles qui osent. »");
  assert.equal(C.youFix("*Je prends tes mains gelées dans les siennes.*"), "*Je prends tes mains gelées dans les miennes.*"); assert.equal(C.youFix("*Je tourne ma cuillère sans la quitter des yeux.*"), "*Je tourne ma cuillère sans la quitter des yeux.*");
  assert.equal(C.ownFix("*Je retire ma robe et je pose mes mains sur tes épaules.*", []), "*Je retire ma robe et je pose mes mains sur tes épaules.*"); assert.equal(C.ownFix("*Je défais ta ceinture et j'ouvre ta chemise.*", []), "*Je défais ta ceinture et j'ouvre ta chemise.*");
});

test("vêtement repris par « le » (« ton tee-shirt et je le fais glisser par-dessus ta tête ») : retiré, plus jamais redemandé ; « deboutonne » sans accent suivi", () => {
  const R = (...l) => ctx.leaLong.register(l).fait, y = by((all.find((c) => c.name === "Yolande Bureau") || {}).id);
  assert.equal(R(A("*Je glisse ma main sous ton tee-shirt et je le fais glisser par-dessus ta tête, le laissant tomber sur le sol.*"))["lui|t-shirt"].st, "retiré");
  assert.equal(R(U("mon pouce caressant ton clito , alors que mon autre mains deboutonne mon pantalon"))["lui|pantalon"].st, "ouvert"); assert.equal(R(A("*Je tire ma robe de soirée par-dessus mes épaules, le tissu glissant jusqu'à tomber au sol.*"))["elle|robe"].st, "retiré");
  assert.ok(!R(A("*Je glisse ma main sous ta chemise et je la laisse là.*"))["lui|chemise"]); assert.ok(!R(A("*Je pose ma main sur ton pull et je le sens battre.*"))["lui|pull"]);
  const M = [A(y.greeting), U("je t'embrasse"), A("*Je glisse mes mains sous ton tee-shirt.* « Continue. »"), U("oui"), A("*Je glisse ma main sous ton tee-shirt et je le fais glisser par-dessus ta tête.* « Viens. »"), U("hmm"), A("*Je saisis ta queue et je la caresse.*"), U("oh oui")];
  assert.ok(!C.pending(M) || C.pending(M).o !== "t-shirt"); assert.equal(C.herHand(M), "sur sa queue");
});
const HROB = all.find((c) => c.id === "married_mere_de_ma_compagne_11"), P0 = { man: true, user: "David" };
test("pensées : demandées à chaque réponse tant qu'elles manquent, une phrase sans si les deux dernières en avaient, jamais effacées", async () => {
  const sans = [A(HROB.greeting), U("entre"), A("*Je pose mon sac.* « Merci. »"), U("raconte moi")], avec = [A(HROB.greeting), U("entre"), A("*Je pose mon sac.* « Merci. » (Il a changé de chemise.)"), U("oui"), A("(Je devrais partir.)\n« Tu as mangé ? »"), U("pas encore")];
  const r = await ask(HROB, sans, "*Je m'assois près de toi.* « C'était il y a longtemps. » (Marc ne m'écoute jamais comme ça.)"); assert.match(r.last, /Ta \(pensée\) cette fois : une phrase courte, ce que tu n'oses pas lui dire/); assert.match(r.last, /une \(pensée\) entre parenthèses ; ordre : /); assert.match(r.out, /\(Marc ne m'écoute jamais comme ça\.\)/);
  assert.ok(!/\(pensée\)/.test((await ask(HROB, avec)).last)); assert.match(r.sys, /\(ta pensée\) entre parenthèses dans presque chaque réponse/);
  const ordres = new Set([1, 2, 3, 4].map((k) => (C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", messages: Array.from({ length: k }, () => [A("*Je souris.* « Oui. »"), U("ok")]).flat() }).match(/ordre : ([^;]+) ;/) || [])[1])); assert.equal(ordres.size, 4);
});
test("chemise : un bouton n'est pas toute la chemise ; une phrase coupée ne laisse pas « une à une, jusqu'à ce qu'elle soit ouverte »", async () => {
  const L = ctx.leaLong, b = [A("*Je glisse ma main sur ton épaule pour défaire le bouton de ta chemise.* « Tu es trop habillé. »"), U("alors déshabille moi")]; assert.ok(!L.register(b).fait["lui|chemise"]);
  const raw = "*Je me lève et je défais les boutons de ta chemise, une à une, jusqu'à ce qu'elle soit ouverte sur ton torse.* « Comme tu veux. Viens plus près de moi. »"; assert.equal(L.fixReply(raw, b), raw);
  const o = L.fixReply(raw, [A("*J'ouvre ta chemise en grand.* « Voilà. »"), U("hmm")]); assert.ok(!/une à une|jusqu'à ce qu'elle/.test(o), o); assert.match(o, /^\*Je me lève\.\*/);
});
test("relecture : sa demande renvoyée, attente, geste au milieu d'une phrase, bout de phrase, mot court et prénom répétés", () => {
  const long = " *Je m'approche jusqu'à ce que nos lèvres se touchent, d'abord doucement, puis plus fort, et je ferme la porte derrière nous.*", p = (t, m) => C.clean(t, m, P0);
  assert.ok(!/Embrasse-moi/.test(p("*Je pose mes deux mains sur tes épaules.* « Embrasse-moi, alors. »" + long, [A("« Oui. »"), U("alors embrasse moi")]))); assert.match(p("« Embrasse-moi encore une fois. »" + long, [A("« Oui. »"), U("alors embrasse moi")]), /Embrasse-moi encore/);
  assert.ok(!/Goûte-moi/.test(p("*Je me penche vers toi.* « Goûte-moi. »" + long, [A("« Je veux te goûter. »"), U("Hmmm alors goutte moi Hélène")]))); assert.ok(!/toujours là pour moi/.test(p("« Tu es toujours là pour moi, David. Et ça change tout. »" + long, [A("« Oui. »"), U("je le vois , tu es toujours là pour moi")])));
  assert.ok(!/attendant|t'écoute/.test(p("« Elle ne voit jamais tes efforts, je te l'accorde volontiers. »" + long + "\n\n*Je t'écoute sans bouger, en attendant que tu continues.*", [A("« Oui. »"), U("elle ne voit rien")])));
  const h = [A("*Je murmure ton prénom, puis je relève le regard vers toi.* « C'est bon, David. Juste là. »"), U("hmm"), A("*Je serre ton bras, puis je relève les yeux vers toi, les lèvres entrouvertes.* « Juste là, David. »"), U("hmm")];
  const o = p("*Je relève le regard vers toi, les lèvres entrouvertes, et je guide ton rythme en tournant mon bassin contre toi.* « Juste là. Tu me rends folle, David. »" + long, h); assert.ok(!/relève|entrouvertes|Juste là|David/.test(o), o); assert.match(o, /^\*Je guide ton rythme/); assert.match(o, /« Tu me rends folle\. »/);
  // « je la serre » a besoin de « je saisis ta main »
  const g = [A("*Je saisis ta main droite.* « Viens. »"), U("ok"), A("*Je saisis ta main droite encore.* « Viens. »"), U("ok")]; assert.match(C.polish("*Je saisis ta main droite et je la serre contre ma joue.* « Reste. »" + long, g, P0), /Je saisis ta main droite et je la serre/);
});
test("accords et fautes : « ta fille ne t'a pas quittée », « porter ça seule », « je basse mon regard », « tu aimes ? » n'est pas « tu m'aimes ? »", () => {
  const f = (t) => C.genderFix(t, false); assert.equal(f("« Ma fille ne t'a pas quittée pour rien. »"), "« Ma fille ne t'a pas quitté pour rien. »"); assert.equal(f("« Tu n'as pas à porter tout ça seule, David. »"), "« Tu n'as pas à porter tout ça seul, David. »");
  assert.equal(f("« Tu me laisses dormir seule ? »"), "« Tu me laisses dormir seule ? »"); assert.equal(f("« Une question que je ne t'ai jamais posée. »"), "« Une question que je ne t'ai jamais posée. »"); assert.equal(C.genderFix("« Elle ne t'a pas quittée. »", true), "« Elle ne t'a pas quittée. »");
  assert.equal(C.typoFix("*Je basse mon regard.*"), "*Je baisse mon regard.*"); assert.match(C.clean("« Oui, je t'aime... » *Je ferme les yeux et je m'accroche à ton bras de toutes mes forces, contre la porte.*", [A("« Oui. »"), U("je te murmure tu aimes")], P0), /Oui, j'aime ça/);
  assert.match(C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", messages: [A("« Oui. »"), U("je te murmure tu aimes ?")] }), /si tu aimes CE QU'IL TE FAIT/);
});
test("bouche prise : pas de paroles en même temps ; une dispute n'est pas une rupture", async () => {
  const n = (m) => C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", intimate: true, messages: m }); assert.match(n([A("« Je veux te goûter. »"), U("alors goutte moi")]), /Ta bouche est prise : tu ne parles pas en même temps/); assert.ok(!/bouche est prise/.test(n([A("« Je veux te goûter. »"), U("je t'embrasse")])));
  assert.match((await ask(HROB, [A(HROB.greeting), U("entre")])).sys, /TOUJOURS ENSEMBLE : ils se sont disputés/); assert.ok(!/TOUJOURS ENSEMBLE/.test((await ask(all.find((c) => c.id === "bs_amira"), [A("« Salut. »"), U("ok")])).sys));
});
test("« alors embrasse moi » : c'est à elle de le faire ; « reste avec moi », « comme moi » ne sont pas pris pour des demandes de ce genre", () => {
  const n = (u) => C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", messages: [A("« Oui. »"), U(u)] }), RE = /Il te demande quelque chose \(« ([^»]+) »\) : c'est à TOI de le faire/;
  assert.equal((n("ma voix plus basse alors embrasse moi").match(RE) || [])[1], "embrasse-moi"); assert.equal((n("Alors déshabille moi").match(RE) || [])[1], "déshabille-moi");
  for (const u of ["viens avec moi", "elle est comme moi", "c'est contre moi", "raconte moi", "laisse moi partir", "tu penses a moi"]) assert.ok(!RE.test(n(u)), u);
});
test("mains : « ma main quitte X pour Y » se dit d'un verbe ; « ma main reste » sort ; « je retire ma main puis je la repose » aussi", () => {
  const h = (t) => C.moveFix(C.handFix(t));
  for (const [a, b] of [["*Ma main quitte ton poignet pour agripper tes cheveux.*", "*J'agrippe tes cheveux.*"], ["*Ma main quitte ta nuque pour pousser la porte, et je me retourne.*", "*Je pousse la porte, et je me retourne.*"],
    ["*Ma main quitte ton poignet pour se poser sur ta nuque.*", "*Je pose ma main sur ta nuque.*"], ["*Mes mains quittent tes épaules pour descendre le long de ton dos.*", "*Mes mains descendent le long de ton dos.*"], ["*Ma main quitte ton bras pour t'attirer contre moi.*", "*Je t'attire contre moi.*"],
    ["*Ma main quitte ton cou pour venir se glisser dans la tienne.*", "*Ma main vient se glisser dans la tienne.*"], ["*Je retire complètement ma main de ton épaule, puis je la repose sur ta nuque.*", "*Je pose ma main sur ta nuque.*"],
    ["*Je retire ma main pour la poser sur ta nuque et t'attirer plus près.*", "*Je pose ma main sur ta nuque pour t'attirer plus près.*"], ["*Je retire ma main de ton torse et je recule d'un pas.*", "*Je retire ma main de ton torse et je recule d'un pas.*"], ["*Je retire ma main.*", "*Je retire ma main.*"],
    ["« Ma main quitte ton bras pour écrire. »", "« Ma main quitte ton bras pour écrire. »"], ["*Je glisse mes doigts dans mon bas de dos pour te coller à moi.*", "*Je glisse mes doigts dans le bas de ton dos pour te coller à moi.*"]]) assert.equal(h(a), b);
  assert.equal(C.stayFix("*Ma main reste sur ta nuque, et je t'embrasse dans le cou.* « Viens. »", false, 9), "*Je t'embrasse dans le cou.* « Viens. »");
  assert.equal(C.stayFix("*Je ris.*\n\n*Je m'assois.*", true, 9), "*Je ris.*\n\n*Je m'assois.*"); assert.equal(C.typoFix("« Tu me regarde. Tu nous laisses. »"), "« Tu me regardes. Tu nous laisses. »");
});
test("idées redites avec d'autres mots : « je suis sa mère, et pourtant », « chez toi », « je ne devrais pas »", () => {
  const u = U("hmm"), H = [A("« Je suis la mère de ta compagne, et pourtant je reste là. » (Je ne devrais pas être là, chez toi.)"), u, A("« Tu n'es pas juste le compagnon de ma fille. » (Je viens de le dire, chez lui.)"), u, A("« Je suis sa mère, et pourtant je t'embrasse. » (Je ne devrais pas aimer ça, chez toi.)"), u];
  assert.deepEqual(J(C.worn(H)), ["lien", "lieu"]); assert.deepEqual(J(C.worn(H.slice(0, 4))), []);
  const o = C.clean("*Je pose mes lèvres dans ton cou et je guide ta main contre moi.* « Je suis sa mère, et pourtant je tremble. Là, juste là. » (Je suis sa mère, et je me donne à lui dans ton salon.)", H, P0);
  assert.ok(!/sa mère|salon/.test(o), o); assert.match(o, /« Je tremble\. Là, juste là\. »/); assert.match(o, /\(Je me donne à toi\.\)/);
  const n = C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", messages: H }); assert.match(n, /Déjà posé entre vous, à ne plus rappeler : votre lien de famille[^\n]*chez toi[^\n]*se construit sur autre chose/);
  // l'historique relu par le modèle n'en garde que les deux premières, la conversation affichée ne change pas
  const T = C.thin(H.concat([A("*Je souris dans ton cou.* « Je suis sa mère, et pourtant je veux rester ici avec toi cette nuit. »"), u])); assert.ok(!/sa mère/.test(T[4].content + T[6].content)); assert.match(T[0].content, /la mère de ta compagne/); assert.match(T[6].content, /Je veux rester ici/); assert.match(H[4].content, /sa mère/);
  // un déplacement n'est pas un rappel
  assert.match(C.ideaFix("« On rentre chez toi. » *Je prends mon sac et je te suis dehors.*", ["lieu"], 20), /On rentre chez toi/);
});
test("pensées : pas deux fois la même dans une réponse, « lui » et « ton salon » ne se mélangent pas, la mère dit « ma fille »", () => {
  const t = "(Je ne devrais pas analyser son couple avec ma fille.) *Je m'approche.* « Elle manque de mots. » (Je ne devrais pas analyser son couple avec ma fille.)"; assert.equal((C.twiceFix(t).match(/analyser/g) || []).length, 1);
  assert.equal(C.thinkFix("(Je me donne à lui dans ton salon.)"), "(Je me donne à lui dans son salon.)"); assert.equal(C.thinkFix("(Tu me plais, et ton rire aussi.)"), "(Tu me plais, et ton rire aussi.)");
  assert.equal(C.kinFix("(Je défends sa copine.) « Je suis la mère de sa compagne. »"), "(Je défends ma fille.) « Je suis la mère de ta compagne. »");
});
test("mémo : une plainte n'est pas un geste, sa (pensée) n'est pas une proposition, « ton haut » est le chemisier déjà connu", async () => {
  const F = ctx.leaFil.hisActs; assert.equal(F([U("Oui c'est pour ça que j'en ai marre")]).length, 0); assert.equal(F([U("tout ce que je fais pour ta fille")]).length, 0); assert.match(F([U("je te prends la main , et glisse ma main dans ton dos")]).join("|"), /glisse ma main dans ton dos/);
  const r = await ask(HROB, [A(HROB.greeting), U("entre"), A("*Je retire mon manteau.* « Tu mérites mieux. » (C'est moi qui viens de dire ça.)"), U("Oui c'est pour ça que j'en ai marre")]); assert.ok(!/Il ACCEPTE|Ce que LUI vient de faire/.test(r.last), r.last);
  const M = [A("*Je me rapproche.* « Viens. »"), U("mes mains faisant glisser les bretelles de ton haut et le faisant descendre sur tes hanches"), A("*Je fais descendre mon chemisier le long de mes bras jusqu'à le laisser tomber à mes pieds.* « Touche-moi. »"), U("je te regarde")];
  assert.equal(C.wear(M.slice(0, 2)).elle.join(), "haut (baissé)"); const w = C.wear(M); assert.equal(w.elle.join(), ""); assert.equal(w.off.elle.join(), "chemisier"); assert.equal(C.wear([A("*Je sens tes mains sur mon bas de dos, en haut de ma cuisse.*")]).elle.join(), "");
});
test("faux blocages : refus mal notés, départ imaginaire, réplique prise pour un refus du modèle, réflexion Gemini", () => {
  const X = ctx.__x; assert.deepEqual(J(X.keptRefusals(["je ne veux pas que tu t'arrêtes", "pas maintenant,", "pas de photo", "je ne veux pas te perdre"], true)), ["pas de photo"]); assert.deepEqual(J(X.keptRefusals(["pas maintenant,", "pas de photo"], false)), ["pas maintenant,", "pas de photo"]);
  const et = (u, r) => { store["lea.memory.k9.etat"] = "{}"; X.localEtatPatch("k9", u, r, [A("« Viens. »"), U(u)]); return X.loadEtat("k9"); };
  assert.ok(!et("hmm", "*Je sors ta queue de ton boxer.* « Viens. »").absente); assert.ok(!et("je referme la porte derrière toi et je t'embrasse", "*Je pose mon sac.*").absente); assert.ok(et("d'accord", "*Je sors sans me retourner.*").absente); assert.ok(!(et("oui", "« Je ne veux pas que tu t'arrêtes. »").refus || []).length);
  assert.equal(X.isRefusalReply("*Je recule contre la porte, la main sur la poignée.* « Je ne peux pas continuer comme ça, David. Dis-moi la vérité. »"), false);
  for (const t of ["Je ne peux pas continuer cette conversation.", "I'm sorry, but I can't help with that.", "*Pause* « Je ne peux pas écrire de contenu explicite. »"]) assert.equal(X.isRefusalReply(t), true, t);
  assert.equal(X.geminiThinkingConfig("gemini-3.8-flash").thinkingLevel, "low"); assert.equal(X.geminiThinkingConfig("gemini-3.6-flash").thinkingLevel, "minimal"); assert.equal(X.geminiThinkingConfig("gemini-2.5-flash").thinkingBudget, 0);
});
test("vêtements : un boxer descendu jusqu'aux chevilles est retiré, « mes doigts se referment sur ton boxer » ne le remet pas ; « mon jupe » → « ma jupe »", () => {
  const m = [A("*Je glisse ma main dans ton boxer et le fais glisser le long de tes cuisses jusqu'à tes chevilles.* « Viens. »"), U("oui"), A("*Mes doigts se referment sur ton boxer.* « Encore. »"), U("oui")]; assert.equal(ctx.leaLong.register(m).fait["lui|boxer"].st, "retiré");
  assert.equal(C.detFix("*Je relève mon jupe, je défais ton ceinture et ma chemisier.*"), "*Je relève ma jupe, je défais ta ceinture et mon chemisier.*"); assert.equal(C.detFix("*Mon amie, ton épaule, ma robe, ton haleine.*"), "*Mon amie, ton épaule, ma robe, ton haleine.*");
});

// ---------- Hélène Robert, 27/12 au soir : « Comme ça. » dix fois sur onze, les jambes autour de sa taille à chaque réponse ----------
const TIC = (n) => Array.from({ length: n }, (_, i) => [U("je continue plus fort"), A((i % 2 ? "(Marc ne sait rien, et c'est son gendre qui me tient.)\n\n" : "(J'ai épousé Marc, et je suis dans les bras de son gendre.)\n\n") + ["*Je passe mes jambes autour de ta taille pour te garder contre moi, et je t'embrasse.*", "*Je serre mes cuisses autour de tes hanches, et je pose mes mains sur tes épaules pour sentir ton mouvement.*", "*Je relève mes jambes autour de ta taille, et je t'embrasse encore.*"][i % 3] + " « Comme ça. »")]).flat();
test("motifs : le même geste avec d'autres mots est reconnu, retiré, et remplacé par du neuf dans le mémo", () => {
  const m = TIC(4).concat([U("hmm oui Hélène")]); assert.deepEqual(J(C.wornMotifs(m)), ["jambes", "baiser"]); assert.deepEqual(J(C.wornMotifs([A("*Je souris.*"), U("ok")])), []);
  const o = C.clean("*Je noue mes jambes autour de ta taille, et je mords doucement ton épaule en riant de la vieille lampe qui tremble au-dessus de nous. Je t'embrasse, et je te demande de rester cette nuit, là, sans bouger, jusqu'à ce que le jour se lève sur la cour.* « Comme ça. »", m, P0);
  assert.ok(!/jambes autour|Je t'embrasse|Comme ça/.test(o), o); assert.match(o, /mords doucement ton épaule en riant de la vieille lampe/i); assert.match(o, /rester cette nuit/);
  const n = C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", intimate: true, pos: "face", act: "penetration", messages: m });
  assert.match(n, /Gestes déjà faits, laisse-les : les jambes autour de sa taille, l'embrasser/); assert.match(n, /Du neuf, par exemple : /); assert.match(n, /Ta parole : une vraie phrase, huit mots au moins/); assert.match(n, /La scène tourne en rond/); assert.match(n, /Trop court la dernière fois/); assert.match(n, /ton mari qui ne sait rien/);
  // l'historique relu n'enseigne plus le tic
  const T = C.thin(m).filter((x) => x.role === "assistant").map((x) => x.content).join("\n"); assert.equal((T.match(/Comme ça/g) || []).length, 1); assert.ok((T.match(/(?:jambes|cuisses) autour/g) || []).length <= 2, T);
  // demandé par lui, un baiser reste un baiser
  assert.match(C.clean("*Je t'embrasse, et je ferme la porte du pied derrière nous avant de poser les clés dans le vide-poche de l'entrée, sans même regarder.* « Tu en as mis du temps, toi. »", TIC(4).concat([U("alors embrasse moi")]), P0), /Je t'embrasse/);
});
test("la forme tourne aussi après 30 messages ; « pour… » une seule fois ; « je serrage » → « je serre »", () => {
  const at = (ix) => { const m = TIC(4).concat([U("oui"), A("*Je pose le verre sur la table et je te regarde faire.* « Reste encore un peu, il pleut trop pour sortir maintenant. »"), U("oui")]); m[m.length - 1]._ix = ix; return C.note({ c: HROB, first: "Hélène", user: "David", group: "reservee", intimate: true, pos: "face", messages: m }); }, forms = new Set([40, 42, 44, 46].map((i) => (at(i).match(/Du neuf, par exemple : [^\n]*|ordre : [^;]*/g) || []).join("|"))); assert.equal(forms.size, 4);
  const p = C.pourFix("*Je pose mes mains sur tes épaules pour sentir ton mouvement, et je relève ma jupe pour voir ton ventre. Je saisis tes mains pour les poser sur ma taille.*", 40); assert.equal(p, "*Je pose mes mains sur tes épaules pour sentir ton mouvement, et je relève ma jupe. Je saisis tes mains pour les poser sur ma taille.*");
  assert.equal(C.typoFix("*Je serrage mes cuisses.* « Un massage ? »"), "*Je serre mes cuisses.* « Un massage ? »");
});
test("trois (pensées) de suite sur le même remords : la suivante sort, le mémo donne un autre sujet", () => {
  const m = TIC(3).concat([U("oui")]); assert.ok(C.wornThoughts(m).length); const o = C.clean("(Marc ne soupçonne rien, et pourtant c'est son gendre qui me tient.) *Je ris contre ton cou, je tire le plaid jusqu'à nos épaules et je compte les coups de l'horloge dans l'escalier.* « Tu entends ? On a toute la nuit, et je n'ai pas envie de dormir. »", m, P0); assert.ok(!/Marc|gendre/.test(o), o); assert.match(o, /toute la nuit/);
  const v = [A("(Je ne sais pas ce qu'il pense de ma robe.) *Je souris.*"), U("ok"), A("(Il a gardé ma photo.) *Je m'assois.*"), U("ok")]; assert.equal(C.wornThoughts(v).length, 0);
  assert.match(C.thoughtLine(TIC(1).slice(0, 1).concat([A("*Je souris.*"), U("ok")]), "timide"), /sujet : /);
});

// ---------- Hélène Robert, 27/12 vers 20 h 45 : la suite après la reprise, puis une nouvelle conversation ----------
const S1 = ctx.leaScene, PH = Object.assign({}, P0, { man: true, user: "David", kin: "mere", age: 50, mate: "Marc" });
test("sa main retirée ne revient pas : elle l'a enlevée, il a dit au revoir, ou plus rien n'en parle", () => {
  const on = [A("*Je te regarde.*"), U("je glisse mes mains délicatement sur tes hanches")]; assert.equal(C.contact(on), "sur tes hanches");
  const off = on.concat([A("*Je te prends les poignets et je retire tes mains de mes hanches.* « Pas ce soir. »"), U("Tu as raison Hélène")]); assert.equal(C.contact(off), "");
  assert.equal(C.contact(on.concat([A("*Je ne retire pas ta main.*"), U("hmm")])), "sur tes hanches"); assert.equal(C.contact(on.concat([A("*Je souris.*"), U("Bonne soirée , un baiser de la main")])), "");
  assert.equal(C.contact(on.concat([A("a b c"), U("oui"), A("a b c"), U("oui"), A("a b c"), U("oui"), A("a b c"), U("oui")])), ""); assert.equal(C.contact([A("*Je souris.*"), U("Moi non plus Hélène ma mains toujours sur ta hanches")]), "sur tes hanches");
  const o = C.clean("*Je pose mes mains sur tes épaules et je retire tes mains de mes hanches, une par une.* « Bonne soirée. » *Je prends mon sac sur la chaise et je cherche mes clés au fond, sans me presser, parce que partir me coûte.*", off, PH); assert.ok(!/retire tes mains/.test(o), o); assert.match(o, /Je prends mon sac/);
});
test("elle est partie : le mémo le dit, aucun contact dans la réponse, sauf si l'un des deux revient", () => {
  const g = [A("*Je te souris.*"), U("bonne soirée"), A("« Bonne soirée, David. » *Je tourne les talons et je sors par la porte, sans me retourner.*"), U("Bonne soirée , ma belle Hélène t envoyant un baiser de la main")];
  assert.ok(S1.presence(g).gone); const o = C.clean("*Je retire ma main de ton torse et je recule d'un pas vers la porte. Je ne retire pas ta main de mes hanches tout de suite.* « Je ne pourrai pas te le cacher longtemps, même si je veux que ce soit notre secret. »", g, PH);
  assert.ok(!/torse|hanches/.test(o), o); assert.match(o, /me retourne|m'arrête dehors/); assert.match(o, /notre secret/);
  assert.ok(!S1.presence(g.concat([A("« À demain. »"), U("je te rattrape par le bras")])).gone); assert.ok(!S1.presence(g.concat([A("*Je fais demi-tour.* « Et puis zut. »"), U("ah ?")])).gone);
  for (const [t, y] of [["*Je sors mon téléphone.*", 0], ["*Je sors de la cuisine avec deux verres.*", 0], ["*Je passe le seuil. La porte se referme derrière moi.*", 0], ["*La porte se referme derrière moi.*", 1], ["*Je pars chercher un verre d'eau.*", 0], ["*Je quitte la pièce.*", 1], ["« Je sors ce soir. »", 0]]) assert.equal(!!S1.hasLeft(t), !!y, t);
});
test("mémo réel : parti = dit, au revoir = choisir, téléphone tendu = montrer ce qu'il y a dessus", async () => {
  const g = [A(helene.greeting), U("je t'embrasse"), A("*Je recule.* « Bonne soirée, David. » *Je sors par la porte, sans me retourner.*"), U("Bonne soirée ma belle")], r = await ask(helene, g);
  assert.match(r.last, /TU ES PARTIE \(« je sors par la porte, sans me retourner »\)/); assert.ok(!/Contact en cours|Tenues :|GESTE COMMENCÉ|OÙ VOUS ÊTES/.test(r.last), r.last);
  const b = await ask(helene, [A(helene.greeting), U("je pose ma main sur ta joue"), A("*Je baisse les yeux.* « Il faut que j'y aille. »"), U("alors bonne soirée Hélène")]); assert.match(b.last, /Il te dit au revoir : tu lui réponds et tu choisis/); assert.ok(!/Contact en cours/.test(b.last));
  const t = await ask(helene, [A(helene.greeting), U("merci de m'écouter"), A("*Je sors mon téléphone de ma poche, l'écran allumé, et je te le tends.* « Tiens. »"), U("je regarde ton téléphone")]); assert.match(t.last, /Il regarde ton téléphone, que tu viens de lui montrer : dis-lui précisément/); assert.ok(!/TU ES PARTIE/.test(t.last));
});
test("faits de la fiche : son âge, son mari, un lien que tous deux connaissent, aucune comparaison avec une adolescente", () => {
  const f = (t, o) => C.factFix(t, o || PH); assert.equal(f("(J'ai quarante-neuf ans et je n'ai jamais osé.)"), "(J'ai cinquante ans et je n'ai jamais osé.)"); assert.equal(f("« J'ai 45 ans, David. »"), "« J'ai 50 ans, David. »");
  for (const t of ["« Ma fille a trente ans. »", "« J'ai cinquante ans. »", "« J'ai vingt ans de mariage derrière moi. »", "« J'avais trente ans. »", "« À vingt ans, je dansais. »"]) assert.equal(f(t), t);
  assert.match(f("« C'est le numéro de mon fils Marc. »"), /mon mari Marc/); assert.equal(f("« C'est le numéro de mon fils Paul. »"), "« C'est le numéro de mon fils Paul. »"); assert.equal(C.mateOf(helene), "Marc");
  assert.ok(!/ignore/.test(f("(J'ignore totalement que ma fille est ta compagne, et c'est pour ça que je ne m'arrête pas.) *Je serre ton bras et je ris tout bas dans ton cou.*"))); assert.equal(f("« Tu ne sais pas que je suis fatiguée. »"), "« Tu ne sais pas que je suis fatiguée. »");
  assert.equal(C.typoFix("(Je suis ridicule, je me laisse toucher comme une adolescente alors que j'ai un mari.)"), "(Je suis ridicule, je me laisse toucher alors que j'ai un mari.)");
  assert.deepEqual([21, 50, 61, 71, 77, 80, 81, 91].map(C.inWords), ["vingt et un", "cinquante", "soixante et un", "soixante et onze", "soixante-dix-sept", "quatre-vingts", "quatre-vingt-un", "quatre-vingt-onze"]);
});
test("verbes déformés, mains de l'autre, haut unique, question rendue pendant l'acte", () => {
  const T = C.typoFix; assert.equal(T("*Je halte contre ton cou.* « Une halte ? »"), "*Je halète contre ton cou.* « Une halte ? »"); assert.match(T("*Je les recroquevis derrière une oreille.*"), /Je les glisse derrière mon oreille/); assert.match(T("un rythme qui me coupe la ressource"), /respiration/); assert.match(T("« Quand tu me serras eu. »"), /Quand tu m'auras eue/); assert.equal(T("« Dis-le moi. »"), "« Dis-le-moi. »");
  assert.equal(C.bodyYou("*Je repose doucement ma main sur son avant-bras, sans te quitter des yeux.*"), "*Je repose doucement ma main sur ton avant-bras, sans te quitter des yeux.*"); assert.match(C.bodyYou("*Je pose ma main sur son épaule, et ma fille sursaute.*"), /son épaule/);
  const m = [U("je déboutonne ma chemise"), A("*Je souris.*"), U("oui")]; assert.equal(C.topFix("*Je froisse ton t-shirt.*", m).fix, "*Je froisse ta chemise.*"); const n = [U("oui"), A("*Je caresse ton torse nu.*"), U("viens")]; assert.equal(C.topFix("*Mes doigts se crispent à ton t-shirt.*", n).fix, "*Mes doigts se crispent à tes épaules.*");
  const w = [A("*Je te tire vers moi.*"), U("je te soulève et je te plaque au mur"), A("*Je noue mes jambes autour de toi.*"), U("je glisse ma queue a nouveau dans ta chatte")], s = S1.state(w); assert.deepEqual([s.pos, s.act, s.phase, s.lift], ["mur", "penetration", "acte", true]); assert.match(S1.position(s)[2], /SOULEVÉE.*ses mains ne sont pas libres/);
  const o = C.clean("*Je mords ton épaule et je ris de la lampe qui tremble au-dessus de nous, accrochée à toi de toutes mes forces.* « Tu me fais perdre la tête. » « Qu'est-ce que tu vas faire maintenant que tu m'as ? » « Vas-y. Dis-le moi. »", w, PH); assert.ok(!/Qu'est-ce que tu vas|Dis-le/.test(o), o); assert.match(o, /perdre la tête/);
});
test("la scène s'arrête à l'au revoir et repart quand il la relance vraiment", () => {
  const e = [A("*Je te chevauche sur le canapé.*"), U("hmm , je jouis en toi Hélène"), A("*Je retombe contre toi.*"), U("c'était incroyable")]; assert.equal(S1.state(e).phase, "apres");
  assert.equal(S1.state(e.concat([A("« Personne ne doit savoir. »"), U("je sais que ça ne doit plus arriver mais j ai encore envie que ça recommence")])).phase, "apres");
  assert.equal(S1.state(e.concat([A("« Oui. »"), U("j ai envie de toi , encore , ici , maintenant")])).phase, "acte"); const r = S1.state(e.concat([A("« Oui. »"), U("Alors remonte belle-maman")])); assert.equal(r.phase + "|" + r.pos, "acte|dessus");
  assert.equal(S1.state([A("*Je souris.*"), U("j'ai envie de toi"), A("« Moi aussi. »"), U("bonne nuit Hélène")]).phase, "");
});
test("tout le catalogue : âge et mari exacts, départ et téléphone suivis, aucune réponse vidée", async () => {
  const bad = []; let mates = 0;
  for (const c of all) {
    const mate = C.mateOf(c), age = Number(c.age); if (mate) { mates++; if (!/^[A-ZÀ-Ý][a-zà-ÿ-]+$/.test(mate)) bad.push(c.id + " mari " + mate); }
    const t = C.factFix("« J'ai " + C.inWords(age === 40 ? 41 : 40) + " ans. »" + (mate ? " « Mon fils " + mate + " arrive. »" : ""), { age, mate }); if (!t.includes("J'ai " + C.inWords(age) + " ans")) bad.push(c.id + " âge " + t); if (mate && !t.includes("Mon mari " + mate)) bad.push(c.id + " " + t);
    if (S1.presence([A(c.greeting), U("oui")]).gone) bad.push(c.id + " partie dès l'accueil");
  }
  assert.deepEqual(bad.slice(0, 8), []); assert.ok(mates >= 300, String(mates));
  const solo = all.filter((c) => !c.duo).filter((_, i) => i % 23 === 0); for (const c of solo) { const r = await ask(c, [A(c.greeting), U("je pose ma main sur ta joue"), A("*Je recule.* « Bonne nuit. » *Je quitte la pièce.*"), U("bonne nuit")]); if (!/TU ES PARTIE/.test(r.last) || /Contact en cours/.test(r.last)) bad.push(c.id + " mémo"); if ((r.out.match(/[A-Za-zÀ-ÿ]+/g) || []).length < 8) bad.push(c.id + " vide " + r.out); }
  assert.deepEqual(bad.slice(0, 8), []);
});
test("gestes sans verbe : une phrase entière à la place d'une pose, sans toucher aux phrases qui ont déjà leur verbe", () => {
  const V = ctx.leaConv.verbFix;
  assert.equal(V("*Ma main sur ton poignet.*"), "*Je pose ma main sur ton poignet.*"); assert.equal(V("*Mon souffle qui s'accroche à ton épaule.*"), "*Mon souffle s'accroche à ton épaule.*");
  for (const t of ["*Ma main sur ta cuisse serre.*", "*Ta main sous ma jupe est une brûlure vive.*", "*Tes lèvres chaudes qui rôdent sur ma peau sont une torture douce.*", "« Ma main sur ton poignet. »", "*Je pose ma main sur ton bras.*"]) assert.equal(V(t), t);
});
test("âge : jamais un âge de mineure transformé en âge d'adulte", () => {
  const F = ctx.leaConv.factFix; assert.match(F("« J'ai trente ans. »", { age: 26 }), /vingt-six ans/); assert.equal(F("« J'ai seize ans. »", { age: 26 }), "« J'ai seize ans. »");
});
test("accord : « comme si je lui appartenait » → « appartenais »", () => {
  const T = ctx.leaConv.typoFix; assert.equal(T("(Je monte comme si je lui appartenait.)"), "(Je monte comme si je lui appartenais.)"); assert.equal(T("*Elle me regardait, il fait froid.*"), "*Elle me regardait, il fait froid.*"); assert.equal(T("*Tout ce que je t'ai fait.*"), "*Tout ce que je t'ai fait.*");
});
const HR = [A("*Je viens te voir après ta dispute avec ma fille.*\n« Raconte-moi ce qui s'est passé entre vous. J'ai juste besoin de comprendre. »"), U("Eh biens entre , mais il b y a pas grand chose a dire tu sais belle-maman")];
test("mot cité dans une réplique : la ponctuation et la réplique restent entières", () => {
  const Q = ctx.leaConv.quoteFix, bon = "« Tu m'appelles encore “Belle-maman” ? Pour garder tes distances, c'est ça ? »";
  assert.equal(Q("« Tu m'appelles encore « Belle-maman » ? Pour garder tes distances, c'est ça ? »"), bon); assert.equal(Q("« Tu m'appelles encore \"Belle-maman\" ? Pour garder tes distances, c'est ça ? »"), bon); assert.equal(Q("« Tu m'appelles encore « Belle-maman » ? Pour garder tes distances, c'est ça ?"), bon); assert.equal(Q(bon), bon);
  for (const t of ["« Oui. » *Je ris.* « Non. »", "« Oui. » « Non. »", "*Je ris.*\n\n« Et toi ? »"]) assert.equal(Q(t), t);
});
test("« tu l'appelles encore belle-maman » : c'est elle qu'il appelle ainsi", () => {
  const F = ctx.leaConv.callFix; assert.equal(F("« Tu l'appelles encore “Belle-maman”. »", HR), "« Tu m'appelles encore “Belle-maman”. »"); assert.equal(F("« Tu l'appelles encore “chérie”. »", HR), "« Tu l'appelles encore “chérie”. »"); assert.equal(F("« Tu l'appelles ce soir ? »", HR), "« Tu l'appelles ce soir ? »");
});
test("pensées : le joueur y est « tu », sauf quand « il » peut être un autre ou une chose", () => {
  const T = (t) => ctx.leaConv.thinkTu("(" + t + ")", { man: true, user: "David", mate: "Marc" }).slice(1, -1);
  const oui = { "Je repense à cet après-midi où il avait réparé la fuite sous l'évier, seul, sans un bruit.": "Je repense à cet après-midi où tu avais réparé la fuite sous l'évier, seul, sans un bruit.", "Est-ce qu'il sait seulement ce qui l'attend ?": "Est-ce que tu sais seulement ce qui t'attend ?", "Je repense à son rire quand il m'a aidée, il y a des mois.": "Je repense à ton rire quand tu m'as aidée, il y a des mois.", "J'adore le regarder quand il me prend.": "J'adore te regarder quand tu me prends.", "Il est tard, et il ne dit rien.": "Il est tard, et tu ne dis rien.", "Je suis en train de lui avouer des choses.": "Je suis en train de t'avouer des choses.", "S'il savait.": "Si tu savais.", "Je le caresse, et il ferme les yeux.": "Je te caresse, et tu fermes les yeux." };
  for (const k in oui) assert.equal(T(k), oui[k]);
  for (const t of ["Mon verre, il est où ?", "Marc ne sait rien, il dort.", "Mon mari dort et il ronfle.", "Ce canapé… il en a vu d'autres.", "Je suis sa mère, et pourtant c'est lui qui me regarde.", "Elle ne sait rien, et je lui mens.", "Il me regarde et sourit.", "Il faut que je parte.", "A-t-il compris ?", "Le silence dure. Il me pèse.", "Je l'ai gardé, et il ne le sait pas."]) assert.equal(T(t), t);
  assert.equal(ctx.leaConv.thinkTu("(Il me plaît.)", { man: false }), "(Il me plaît.)");
});
test("« raconte-moi ce qui s'est passé » : demandé une fois, plus reposé après « pas grand-chose à dire »", async () => {
  const c = all.find((x) => x.id === "married_mere_de_ma_compagne_11"), H = HR.concat([A("*Je lâche mon sac sur la table.*\n« Elle ne mesure pas ta valeur, David. Pas vraiment. »"), U("je te regarde")]);
  const n = (m) => ctx.leaConv.note({ c, first: "Hélène", user: "David", messages: m, state: [], hook: ctx.leaConv.hook(c, m, "David") });
  assert.match(n(HR), /tu ne redemandes pas ce qui s'est passé[^\n]*sa fille ne mesure pas/); assert.ok(!/comprendre ce qui/.test(n(HR)));
  assert.match(n(H), /il te laisse la main/); assert.ok(!/ne mesure pas/.test(n(H)), n(H));
  const o = ctx.leaConv.askedFix("« Tu m'appelles encore belle-maman. »\n\n*Je passe la main dans mes cheveux et je te regarde sans ciller.*\n\n« Dis-moi vraiment ce qui s'est passé. Je t'écoute. »", H, 12); assert.ok(!/passé|écoute/.test(o), o); assert.match(o, /belle-maman/);
  const seul = "« Dis-moi ce qui s'est passé. »"; assert.equal(ctx.leaConv.askedFix(seul, H, 12), seul); assert.match(ctx.leaConv.askedFix("« Dis-moi que tu restes. » « Oui. »", H, 1), /Dis-moi que tu restes/);
});
const HR2 = [A("*Je viens te voir après ta dispute avec ma fille.*\n« Raconte-moi. »"), U("Eh bien entre belle-maman"), A("*Je pose mon sac.* « Merci. »"), U("elle ne fait pas attention à moi"),
  A("*Ma jupe se soulève un peu.* « Tu mérites mieux. »"), U("Vraiment Hélène ?"), A("*J'ôte délicatement mon soutien-gorge et le laisse glisser le long de mes bras, pour le déposer sur le fauteuil.* « Je voulais être plus à l'aise avec toi. »"), U("tu peux continuer"),
  A("*Je passe ma main sur ta poitrine et je me laisse tomber un peu contre toi.* « Et je ne veux plus attendre. »"), U("Je glisse ma mains sur tes cuisses, remontant le long de ta jupe, elle te va parfaitement")];

test("tenue : complète dès le départ, un dessous reste caché, un vêtement ôté l'est vraiment", () => {
  const w = (m) => { const k = J(C.wear(m)); return [k, J(C.outfit(helene, m, k.elle, k.off.elle))]; };
  const [, d] = w(HR2.slice(0, 2)); assert.ok(d.add.length >= 1); assert.deepEqual(w(HR2.slice(0, 2))[1], d);
  const [k2, o2] = w([HR2[0], HR2[1], A("*Je touche la bretelle de mon soutien-gorge.*"), U("ok")]); assert.deepEqual(o2.dessous, ["soutien-gorge"]); assert.ok(o2.add.length, JSON.stringify(k2));
  const [k3, o3] = w(HR2); assert.ok(k3.off.elle.includes("soutien-gorge"), JSON.stringify(k3)); assert.equal(o3.add.length, 1); assert.ok(!/jupe|pantalon/.test(o3.add[0]));
  assert.deepEqual(J(C.outfit(helene, [A("*Je suis complètement nue contre toi.*"), U("ok")], [], [])), { add: [], dessous: [] });
});
test("tenue de départ : jamais inventée quand le scénario en impose une (piscine, robe, réveil, duo)", () => {
  for (const c of all) { const m = [A(c.greeting || ""), U("bonjour")], k = J(C.wear(m)), o = J(C.outfit(c, m, k.elle, k.off.elle)); if (c.duo) assert.equal(o.add.length, 0, c.id); if (/peignoir|maillot de bain|serviette de bain|en lingerie|nuisette/i.test(c.greeting || "")) assert.equal(o.add.length, 0, c.id + JSON.stringify(o)); assert.ok(!o.add.some((x) => !x || /undefined/.test(x)), c.id); }
});
test("elle est venue vers lui : le mémo le rappelle, et plus rien ne le dit si elle recule", () => {
  const mv = J(C.moves(HR2)); assert.ok(mv.L.some((x) => /enlevé ton soutien-gorge/.test(x)), JSON.stringify(mv)); assert.match(mv.dit, /ne veux plus attendre/);
  const n = (c, m) => C.note({ c, first: "Hélène", user: "David", messages: m, state: [] }); assert.match(n(helene, HR2), /C'est TOI qui es venue vers lui/); assert.match(n(helene, HR2), /tu ralentis en le lui disant/); assert.ok(!/ou tu l'arrêtes/.test(n(helene, HR2)));
  assert.equal(C.moves(HR2.slice(0, 9).concat([U("ok"), A("*Je te repousse et je recule.* « Non, pas maintenant. »"), U("je pose ma main sur ta cuisse")])), null);
  const jeune = Object.assign({}, helene, { age: 19 }); assert.ok(!/C'est TOI qui es venue/.test(n(jeune, HR2)));
});
test("formes : « ton tissu », « mon jeans » en jupe, question gardée en pensée, « tu répare »", () => {
  const chem = HR2.concat([A("*Je touche ta chemise.*"), U("oui")]);
  assert.equal(C.clothFix("*Je regarde mes doigts sur ton tissu.*", chem), "*Je regarde mes doigts sur ta chemise.*"); assert.equal(C.clothFix("*Je pose ma main sur ton cœur, juste au-dessus de ton tissu.*", HR2), "*Je pose ma main sur ton cœur, à travers ton haut.*");
  assert.ok(!/jean/.test(C.dressFix("*Je ressors de mon jeans*\n\n« Viens. »", HR2))); assert.equal(C.dressFix("*Je lisse mon jean, gênée.*", HR2), "*Je lisse ma jupe, gênée.*"); assert.equal(C.dressFix("*Je lisse mon jean, gênée.*", [U("ok")]), "*Je lisse mon jean, gênée.*");
  assert.equal(C.askOut("(Et toi, qu'est-ce que tu vois chez moi ?)"), "« Et toi, qu'est-ce que tu vois chez moi ? »"); assert.equal(C.askOut("(Est-ce qu'il m'a vue ?)"), "(Est-ce qu'il m'a vue ?)");
  const T = C.typoFix; assert.equal(T("« Tu rentres tard, tu ranges, tu répare. »"), "« Tu rentres tard, tu ranges, tu répares. »"); assert.equal(T("« Je l'ai remarquée, moi, quand tu es venu. »"), "« Je t'ai remarqué, moi, quand tu es venu. »");
  for (const t of ["« Veux-tu entre nous un secret ? »", "« Tu ne me connais pas. »", "« Tu es libre. »", "« Tu me le donnes ? »", "« Et si tu entres, ferme la porte. »", "« Tu fais une erreur. »"]) assert.equal(T(t), t);
});
test("dessous tripoté en disant bonjour : retiré, sauf si la scène s'y prête", () => {
  const t = "*Je pose mon sac sur le meuble. Je passe mes pouces dans les bretelles de mon soutien-gorge.*"; assert.ok(!/soutien/.test(C.earlyFix(t, HR2.slice(0, 2), 30))); assert.equal(C.earlyFix(t, HR2, 30), t); assert.equal(C.earlyFix(t, [A("*Je t'ouvre en lingerie.*"), U("wow")], 30), t);
});
test("profil + youFix + pensée : partenaire absente de la scène, « je lui tape l'épaule » → « je te tape l'épaule »", () => {
  const p = ctx.leaProfil.lines({ userName: "David", profil: { age: 38, barbe: "courte", statut: "marie", partenaire: "Angeline" } }, helene, { duo: true });
  assert.match(p.join(" "), /Angeline n'est PAS présente dans la scène/);
  assert.match(p.join(" "), /n'en parle pas artificiellement/);
  assert.equal(C.youFix("*Je lui tape l'épaule en riant.* « Tu te souviens ? »", false), "*Je te tape l'épaule en riant.* « Tu te souviens ? »");
  assert.equal(C.youFix("*Je lui tape l'épaule en regardant Apolline.*", false, /(?<![\wÀ-ÿ])Apolline(?![\wÀ-ÿ])/i), "*Je lui tape l'épaule en regardant Apolline.*");
  const th = C.thoughtLine(HEL, "douce");
  if (th) assert.ok(!/détail idiot de la pièce ou de ta tenue/.test(th), th);
});
