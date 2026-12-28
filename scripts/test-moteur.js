// Moteur de dialogue (moteur.js) : consigne, historique, scène, carnet séparé, nettoyage — sur tous les personnages
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loadCatalogue } from "./lib/catalogue.mjs";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), W = path.join(root, "android/app/src/main/assets/www/");
const src = fs.readFileSync(W + "native-api.js", "utf8").replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply, moteurCtx, loadEtat, mergeEtat, parseCarnet, loadLongTermMemory }; window.leaIsDuo = (c) =>");
function world(answer) {
  const store = {}, bodies = [];
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
  const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
  const ctx = { localStorage: ls, addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout: (f, ms) => { const t = setTimeout(f, ms); if (ms > 5000) t.unref(); return t; }, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
    fetch: async (u, o) => { if (!/chat\/completions/.test(u)) return { ok: false, status: 404, text: async () => "", json: async () => ({}), headers: { get: () => "" } }; const b = JSON.parse(o.body); bodies.push(b); const t = JSON.stringify({ choices: [{ message: { content: answer(b, bodies.length) }, finish_reason: "stop" }] }); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t), headers: { get: () => "" } }; },
    document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
  ctx.window = ctx; vm.createContext(ctx);
  for (const f of ["memoire-longue.js", "suivi-scene.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "moteur.js", "trio.js", "decor.js"]) vm.runInContext(fs.readFileSync(W + f, "utf8"), ctx);
  vm.runInContext(src, ctx); return { ctx, bodies, store };
}
const all = loadCatalogue(W), by = (id) => all.find((c) => c.id === id);
const ST = { nvidiaKeys: "nvapi-test", userName: "David", userGender: "homme", profil: { age: 38, taille: 180, barbe: "trois_jours", long: 20 } };
const isCarnet = (b) => /carnet de continuité/.test(b.messages[0].content);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { ctx } = world(() => "x"), M = ctx.leaMoteur;
const build = (c, us, eng) => { const msgs = [{ role: "assistant", content: c.greeting || "*Je te souris.*", ts: 1 }].concat(us.map((m, i) => Object.assign({ ts: i + 2 }, typeof m === "string" ? { role: i % 2 ? "assistant" : "user", content: m } : m))); return M.build(ctx.__x.moteurCtx(c, msgs, ST, String(c.id), eng || "nvidia")); };

test("tous les personnages : consigne complète, courte, sans trou ni « tu » mal placé", () => {
  const bad = []; let max = 0;
  for (const c of all) {
    const q = build(c, ["Bah entre, rentre donc"]), s = q.system, last = q.messages[q.messages.length - 1].content; max = Math.max(max, s.length);
    const why = [];
    if (/undefined|(?<![\wÀ-ÿ])(?:null|NaN)(?![\wÀ-ÿ])|\[object/.test(s + last)) why.push("trou");
    if (s.length > 13500) why.push("trop longue " + s.length);
    if (last.length > 900) why.push("note " + last.length);
    if (!/^Bah entre, rentre donc\n\n\[/.test(last)) why.push("dernier message");
    if (/un geste, une parole|sujet :|Je tire ta chemise|Exemple de/.test(s)) why.push("dictée");
    if (/Son corps, côté intime/.test(s) && !/queue|bite|sexe|braguette|boxer|caleçon|déshabill|suce|baise/i.test(c.greeting)) why.push("corps intime du joueur donné d'emblée");
    if (Array.isArray(c.duo)) {
      const cast = s.split("# Les personnages que tu fais vivre")[1].split("## Entre elles")[0].replace(/«[^»]*»/g, "");
      const t = cast.match(/(?<![\wÀ-ÿ'-])(?:tu|toi|ton(?= [a-zà-ÿ])|ta|tes|te)(?![\wÀ-ÿ'-])[^.;]{0,30}/); if (t && !/^ton (?:neutre|altier|posé)/.test(t[0])) why.push("« tu » dans une fiche de groupe : " + t[0]);
      if (/Zykla|\u0001|\u0002|\u0003/.test(s)) why.push("marque de conversion");
      if (M.kinDuo(c) && /mots francs|Dans l'intimité/.test(s)) why.push("intimité dans une famille");
    } else if ((Number(c.age) < 21 || c.blood_relation === true) && /mots francs|Dans l'amour/.test(s)) why.push("intimité détaillée hors limites");
    if (why.length) bad.push(c.id + " : " + why.join(", "));
  }
  assert.ok(all.length > 2900, all.length + " personnages"); assert.deepEqual(bad.slice(0, 12), [], bad.length + " personnages en défaut");
  console.log("  consigne la plus longue : " + max + " caractères");
});

test("la conversation récente part entière, la narration de l'accueil d'un groupe aussi", () => {
  const c = by("belle_mere_amies_03"), q = build(c, ["Eh bien venez le mesurer vous-mêmes"]);
  assert.match(q.messages[0].content, /couronne en plastique/); assert.equal((q.system + q.messages[0].content).split("minuit quatre").length - 1, 1, "l'accueil n'est donné qu'une fois");
  assert.match(q.system, /une seule scène, pas trois monologues/); assert.match(q.messages[1].content, /Estelle, Apolline et Yseult/); assert.match(q.messages[1].content, /David répond à Yseult, qui demandait « Tu fais du combien de tour de cou \? »/);
});

test("ce qu'il lui demande de faire est dit en clair à la fin du message", () => {
  const c = by("married_mere_de_ma_compagne_11"), end = (t) => { const q = build(c, [t]); return q.messages[q.messages.length - 1].content; };
  assert.match(end("Bah entre , rentre donc"), /David te demande : « entre, rentre donc »\. On voit ce que tu en fais/); assert.match(end("Assis toi , tu veux boire quelque chose ?"), /« Assis toi, tu veux boire/);
  for (const t of ["Entre nous, c'est compliqué", "je suis fatigué ce soir", "Le reste viendra", "Exactement oui", "Il va bien, merci"]) assert.doesNotMatch(end(t), /te demande/, t);
  assert.match(end("(elle a l'air fatiguée)"), /n'a rien dit à voix haute/);
});

test("histoire longue : rien ne se perd entre les messages récents, le journal et les passages rappelés", () => {
  const c = by("married_mere_de_ma_compagne_11"), l = [{ role: "assistant", content: c.greeting, ts: 1 }];
  for (let i = 0; i < 260; i++) { l.push({ role: "user", content: i === 6 ? "Mon frère Bastien tient un garage à Beaune, il m'a prêté sa Triumph" : "Message numéro " + i + " : on parle du jardin et de la lumière du soir, tranquillement", ts: 10 + 2 * i });
    const a = { role: "assistant", content: "*Je pose ma tasse numéro " + i + " sur la table du jardin et je regarde les arbres.*\n« Réponse " + i + ", tout simplement, avec le vent du soir. »", ts: 11 + 2 * i }; ctx.leaLong.tag(a, i === 6 ? "David a parlé de son frère Bastien, garagiste à Beaune, et de la Triumph prêtée." : "Ils ont parlé du jardin, échange " + i + ", sans rien décider de nouveau."); l.push(a); }
  l.push({ role: "user", content: "Tu te souviens de la Triumph ?", ts: 9999 });
  const q = M.build(ctx.__x.moteurCtx(c, l, ST, c.id, "nvidia")), txt = q.system + q.messages.map((m) => m.content).join("\n");
  assert.ok(q.messages.length >= 60, q.messages.length + " messages entiers"); assert.match(q.system, /Bastien/); assert.match(q.system, /Triumph/);
  const seen = l.filter((m) => m.resume).filter((m) => txt.includes(m.content.slice(0, 40)) || q.system.includes(m.resume)).length; assert.ok(seen >= 250, seen + " échanges sur 260 retrouvés dans la demande");
  assert.ok(txt.length < 100000, txt.length + " caractères");
  const g = M.build(ctx.__x.moteurCtx(c, l, ST, c.id, "groq")); assert.ok((g.system + g.messages.map((m) => m.content).join("")).length < 21000, "Groq reste sous son quota par minute"); assert.match(g.system, /Triumph/);
});

test("les réponses ne s'allongent plus : rappels de posture et de tenue retirés, longueur suivie (extrait du 28/12)", () => {
  const n = (t) => (t.match(/[A-Za-zÀ-ÿ0-9]+/g) || []).length;
  const A = ["*Je me redresse légèrement, dépose mon sac dans l'entrée et viens m'asseoir sur le canapé, les mains posées sur mes genoux. Tu es encore debout, et je laisse mes yeux parcourir ton visage, à la recherche d'une fêlure.*\n« Je le veux, oui. Dis-moi. »",
    "*Je me tiens droite sur le canapé, les mains jointes, et je laisse mon regard s'attarder un instant sur ton visage.*\n« Je te vois, David. Vraiment. »\n*Je porte une main à ma bouche, comme pour retenir un mot.*\n« Tu mérites d'être regardé. »",
    "*Je ne bouge pas du canapé. Je sens le tissu de ma jupe bleu marine contre mes cuisses, le chemisier crème un peu serré à la gorge, et je reste assise, les mains toujours jointes sur mes genoux.*\n« Moi aussi, ça me trouble. »\n*Je pose une main sur mon cœur, comme pour calmer son rythme.*\n« Alors pourquoi est-ce que je ne peux pas m'empêcher de te regarder ? »"];
  const long = "*Je reste assise, mains jointes sur mes genoux, et je ne bouge pas. Je sens le tissu de ma jupe bleu marine contre mes cuisses, le chemisier crème un peu serré à la gorge, et je laisse mes yeux s'attarder sur ta main, sur ton visage.*\n« Depuis si longtemps… »\n*Je répète presque sans voix, comme si mes lèvres ne voulaient pas former les mots. Je détourne le regard, puis il revient.*\n« Moi aussi, je te regarde. Quand tu entres dans une pièce, quand tu répares quelque chose sans que personne ne le voie, quand tu ris de quelque chose qu'Angeline ne comprend même pas. »\n*Je porte une main à ma gorge, gênée d'avoir été si directe.*\n« Je ne devrais pas. Mais je le fais. »\n*Je rougis, baissant les yeux vers mes mains jointes.*\n« Et je ne sais pas quoi faire de tout ça, David. »";
  const said = "Je ne sais pas , mais , je te regarde aussi , .....depuis si longtemps", out = M.clean(long, { first: "Hélène", name: "Hélène Robert", user: "David", names: [], past: A, said, last: said, fmt: (t) => t });
  assert.ok(n(out) >= 55 && n(out) <= 110, n(out) + " mots"); assert.doesNotMatch(out, /Je reste assise|tissu de ma jupe|Depuis si longtemps…|Je répète/); assert.match(out, /quand tu répares quelque chose/); assert.match(out, /de tout ça, David/); assert.equal((out.match(/\*/g) || []).length % 2, 0);
  const c = by("married_mere_de_ma_compagne_11"), us = ["Oh belle-maman, entre", A[0], "J'en ai marre de faire des efforts", A[1], "Ça me trouble aussi", A[2], said].map((t, i) => ({ role: i % 2 ? "assistant" : "user", content: t })), q = build(c, us), note = q.messages[q.messages.length - 1].content;
  assert.match(note, /deux ou trois paragraphes courts, \d+ à \d+ mots/); assert.match(note, /à laisser de côté : [^.]*les mains sur les genoux/); assert.doesNotMatch(note, /chemisier|jupe/); assert.match(q.system, /Tenues, inchangées[^\n]*chemisier crème, jupe bleu marine/);
  assert.doesNotMatch(q.messages.slice(-2)[0].content, /les mains toujours jointes sur mes genoux/, "ce qu'elle relit n'a plus les rappels");
  const t = build(c, us.slice(0, -1).concat([{ role: "user", content: "je pose ma main sur ta taille, contre moi" }])); assert.match(t.messages[t.messages.length - 1].content, /Tu portes : chemisier crème, jupe bleu marine/);
});

test("nettoyage : mise en forme et redites seulement", () => {
  const o = { first: "Hélène", name: "Hélène Robert", user: "David", names: [], past: ["*Je pose mon sac sur la table basse.*\n« Je ne viens pas prendre parti, tu sais. »"], said: "Bah entre", fmt: (t) => t };
  assert.equal(M.clean("**Hélène :** *Je passe le seuil.*\n« Merci. »", o), "*Je passe le seuil.*\n« Merci. »".replace("*Je", "*Je"));
  assert.doesNotMatch(M.clean("*Je passe le seuil et je retire mes chaussures dans l'entrée.*\n« Merci. Ça sent le café. »\nDavid : « Assieds-toi. »\n*Tu souris.*", o), /Assieds-toi|Tu souris/);
  assert.doesNotMatch(M.clean("- *Je passe le seuil.*\n- « Merci. »\n## Scène", o), /^- |##/m);
  assert.doesNotMatch(M.clean("*Je passe le seuil, le manteau encore boutonné, et je cherche des yeux où poser mes affaires dans ton entrée. Je pose mon sac sur la table basse.*\n« Tu as repeint ? Je me trompe ? J'aimais bien le vert d'avant, il allait avec le carrelage. »", o), /Je pose mon sac sur la table basse/);
  assert.doesNotMatch(M.clean("*Je passe le seuil, le manteau encore boutonné, et je cherche des yeux où poser mes affaires dans ton entrée. Tu hoches la tête et tu souris.*\n« Tu as repeint ? Je me trompe ? J'aimais bien le vert d'avant, il allait avec le carrelage. »\n(Il faut que j'arrête de regarder les murs.)", o), /Tu hoches/);
  assert.match(M.clean("*Je passe le seuil. Tu hoches la tête.*\n« Tu as repeint ? Je me trompe ? J'aimais bien le vert d'avant, il allait avec le carrelage. »\n(Il faut que j'arrête de regarder les murs, ça se voit.) *Je défais mon manteau, lentement, un bouton après l'autre.*", Object.assign({}, o, { said: "je hoche la tête, entre" })), /Tu hoches/);
  assert.equal(M.clean("*Je passe le seuil.*\n« J'ai dit que je ne prenais pas parti. » *(ma voix est douce, un peu trop)* « Mais je t'écoute. » *(un temps)* « Commence. »", o), "*Je passe le seuil.*\n« J'ai dit que je ne prenais pas parti. » *ma voix est douce, un peu trop* « Mais je t'écoute. » *un temps* « Commence. »");
  assert.equal(M.clean("« Je te vois. »\nJe baisse les yeux, puis je te regarde à travers mes cils.*", o), "« Je te vois. »\n*Je baisse les yeux, puis je te regarde à travers mes cils.*");
  const G = Object.assign({}, o, { names: ["Estelle", "Apolline", "Yseult"], past: [], said: null });
  assert.equal(M.clean("*Apolline fait glisser le mètre autour de ta nuque pendant qu'Estelle lit le chiffre.*\n**Estelle** : « Quarante ! »\n*[Yseult] :* « Adjugé. »\n[Estelle & Apolline] : *Elles rient.*", G), "*Apolline fait glisser le mètre autour de ta nuque pendant qu'Estelle lit le chiffre.*\n[Estelle] : « Quarante ! »\n[Yseult] : « Adjugé. »\n*Elles rient.*");
  assert.equal(M.clean("*Apolline serre le nœud. Estelle, assise sur le canapé, lève un sourcil en riant : « Oh, il va se dénouer tout seul, chéri. » Elle attrape son verre.*\n[Yseult] : « J'ai des règles de sécurité. » *(elle mime un casque avec ses mains)* « Un plan B ? »", Object.assign({}, G, { fmt: ctx.leaNormalizeRp })),
    "*Apolline serre le nœud. Estelle, assise sur le canapé, lève un sourcil en riant :*\n[Estelle] : « Oh, il va se dénouer tout seul, chéri. » *Elle attrape son verre.*\n[Yseult] : « J'ai des règles de sécurité. » *elle mime un casque avec ses mains* « Un plan B ? »");
  assert.equal(M.clean("[Yseult] : « Je joue la sirène ! » Elle ouvre grand les bras. « Au sérieux ? »\nEstelle ricane dans son coin.\n[Apolline] : *tire une chaise* « Assieds-toi. »", G), "[Yseult] : « Je joue la sirène ! » *Elle ouvre grand les bras.* « Au sérieux ? »\n*Estelle ricane dans son coin.*\n[Apolline] : *tire une chaise* « Assieds-toi. »");
});

test("réponse puis carnet séparé : la scène notée sert au message suivant, et disparaît avec la réponse remplacée", async () => {
  const c = by("married_mere_de_ma_compagne_11"); let k = 0;
  const w = world((b) => (isCarnet(b) ? "```json\n" + JSON.stringify({ resume: "Hélène est entrée et a accepté un café, son sac sur les genoux.", etat: { lieu: "salon de David", position: { elle: "assise au bord du canapé", lui: "debout devant elle" }, elle_porte: "chemisier crème, jupe bleu marine", il_porte: "", acte: "", personnes: { Camille: "la fille d'Hélène", Julien: "l'ex de Camille", "leur nièce": "17 ans, en conflit avec lui" } }, suspens: ["pourquoi il a dormi au bureau"], facts: k > 1 ? "" : "David boit son café sans sucre · David a deux chats, Pixel et Moka, depuis 2019", affinite: 2, reaction: "accepte", raison: "il l'a fait entrer", suggestions: ["Tu veux du sucre ?", "Elle t'a parlé ?", "*Je m'assois près de toi*"] }) + "\n```" : (k++, "*Je passe le seuil derrière toi et je m'assois au bord du canapé, mon sac sur les genoux.*\n« Un café, oui, je veux bien. Tu le prends toujours sans sucre ? »\n(Il a l'air fatigué, version " + k + ".)")));
  const key = "lea.chat." + c.id, post = async (messages) => { w.ctx.localStorage.setItem(key, JSON.stringify({ messages })); return w.ctx.leaNativeApi("/api/chat/" + c.id, { method: "POST", body: JSON.stringify({ message: messages[messages.length - 1].content, messages, character: c, settings: ST }) }); };
  const start = [{ role: "assistant", content: c.greeting, ts: 1 }, { role: "user", content: "Bah entre, tu veux un café ? Camille dort encore", ts: 2 }];
  const r = await post(start.slice()); assert.match(r.reply, /Un café, oui/);
  assert.equal(w.bodies.length, 1, "la réponse s'affiche sans attendre le carnet"); assert.equal(w.bodies[0].model, "nvidia/nemotron-3.5-super-vl-120b-a12b"); assert.equal(w.bodies[0].chat_template_kwargs.enable_thinking, false); assert.doesNotMatch(JSON.stringify(w.bodies[0]), /LEA_MEMORY/);
  await wait(200); assert.equal(w.bodies.length, 2); assert.ok(isCarnet(w.bodies[1]));
  let chat = JSON.parse(w.store[key]).messages, last = chat[chat.length - 1]; assert.match(last.resume, /accepté un café/); assert.equal(last.suggest.length, 3);
  let e = w.ctx.__x.loadEtat(c.id); assert.equal(e.sc.lieu, "salon de David"); assert.match(e.sc.position, /assise au bord du canapé/); assert.equal(e.personnes.Camille, "la fille d'Hélène");
  assert.deepEqual(Object.keys(e.personnes), ["Camille"], "prénoms et âges inventés par le carnet : écartés"); assert.doesNotMatch(w.ctx.__x.loadLongTermMemory(c.id).facts, /Pixel|2019/);
  assert.match(w.bodies[1].messages[0].content, /Tous sont adultes\. Qui est qui : Hélène Robert, 50 ans\. elle est la mère de sa compagne/i);
  // Message suivant : la scène du carnet est dans la note, les faits dans la mémoire
  await post(chat.concat([{ role: "user", content: "Voilà, il est chaud", ts: 5 }])); const b = w.bodies[2], note = b.messages[b.messages.length - 1].content;
  assert.match(note, /Lieu : salon de David\. Positions \(« elle » = toi\) : elle assise au bord du canapé/); assert.match(b.messages[0].content, /sans sucre/); assert.match(b.messages[0].content, /dormi au bureau/);
  await wait(200);
  // « Autre réponse » : la mémoire revient à ce qu'elle était avant la réponse remplacée
  w.ctx.__x.mergeEtat(c.id, { lieu: "chambre", personnes: { Faux: "n'existe pas" } });
  await post(chat.concat([{ role: "user", content: "Voilà, il est chaud", ts: 5 }])); const b2 = w.bodies.filter((x) => !isCarnet(x)).pop(); assert.doesNotMatch(b2.messages[0].content + b2.messages[b2.messages.length - 1].content, /Faux|chambre/);
  await wait(200);
});

test("réglages NVIDIA : Ultra d'abord ou réflexion courte, et retour sans réflexion si le texte revient vide", async () => {
  const c = by("married_mere_de_ma_compagne_11"), ok = "*Je passe le seuil derrière toi et je pose mon manteau sur la chaise de l'entrée.*\n« Merci. Je n'en avais pas pour longtemps, enfin, je crois. »";
  const run = async (set, answer) => { const w = world(answer); w.ctx.localStorage.setItem("lea.settings", JSON.stringify(Object.assign({}, ST, set))); const r = await w.ctx.__x.generateReply(c, [{ role: "assistant", content: c.greeting, ts: 1 }, { role: "user", content: "Entre", ts: 2 }], Object.assign({}, ST, set), c.id); return { w, r }; };
  assert.match((await run({ nvModel: "ultra" }, () => ok)).w.bodies[0].model, /ultra-550b/);
  const t = await run({ nvThink: "low" }, (b, n) => (n === 1 ? "" : ok)); assert.equal(t.w.bodies[0].reasoning_effort, "low"); assert.equal(t.w.bodies[1].model, t.w.bodies[0].model); assert.equal(t.w.bodies[1].reasoning_effort, undefined); assert.match(t.r.reply, /passe le seuil/);
});
