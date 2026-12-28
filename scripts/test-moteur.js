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
  assert.match(q.system, /une seule scène, pas trois monologues/); assert.match(q.messages[1].content, /deux ou trois passages, un par femme concernée ; « je » = celle dont le prénom ouvre le passage/); assert.match(q.system, /un seul passage par femme/); assert.match(q.messages[1].content, /David répond à Yseult, qui demandait « Tu fais du combien de tour de cou \? »/);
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
  assert.equal(M.clean("*Apolline fait glisser le mètre autour de ta nuque pendant qu'Estelle lit le chiffre.*\n**Estelle** : « Quarante ! »\n*[Yseult] :* « Adjugé. »\n[Estelle & Apolline] : *Elles rient.*", G), "[Apolline] : *Je fais glisser le mètre autour de ta nuque pendant qu'Estelle lit le chiffre.*\n[Estelle] : « Quarante ! »\n[Yseult] : « Adjugé. » *Elles rient.*");
  assert.equal(M.clean("*Apolline serre le nœud. Estelle, assise sur le canapé, lève un sourcil en riant : « Oh, il va se dénouer tout seul, chéri. » Elle attrape son verre.*\n[Yseult] : « J'ai des règles de sécurité. » *(elle mime un casque avec ses mains)* « Un plan B ? »", Object.assign({}, G, { fmt: ctx.leaNormalizeRp })),
    "[Apolline] : *Je serre le nœud.*\n[Estelle] : *Assise sur le canapé, je lève un sourcil en riant :* « Oh, il va se dénouer tout seul, chéri. » *J'attrape mon verre.*\n[Yseult] : « J'ai des règles de sécurité. » *Je mime un casque avec mes mains* « Un plan B ? »");
  assert.equal(M.clean("[Yseult] : « Je joue la sirène ! » Elle ouvre grand les bras. « Au sérieux ? »\nEstelle ricane dans son coin.\n[Apolline] : *tire une chaise* « Assieds-toi. »", G), "[Yseult] : « Je joue la sirène ! » *J'ouvre grand les bras.* « Au sérieux ? »\n[Estelle] : *Je ricane dans mon coin.*\n[Apolline] : *tire une chaise* « Assieds-toi. »");
});

test("scène à plusieurs : une bulle par femme, au « je », dans l'ordre (captures du 28/12, 19:23)", () => {
  const N = ["Audrey", "Mathilde"], o = { names: N, first: "Audrey", name: "Audrey & Mathilde", user: "David", past: [], said: "", last: "Oh vraiment", fmt: (t) => t };
  const hall = "*Au bar de l'hôtel, Audrey et Mathilde s'assoient de chaque côté de toi, commandent trois verres et posent chacune une main sur ton genou.*\n[Audrey] : « On a parié sur toi. »\n[Mathilde] : « C'était son idée… mais je tiens à gagner. »";
  const six = "*Mathilde retire lentement sa main des doigts d’Audrey, puis repose les deux coudes sur le comptoir. Audrey boit une gorgée, se rapproche et recule sa chaise d’un autre pouce.*\n[Audrey] : « Convaincante, c’est ça ? Tu vas voir. »\n*Elle pose son verre vide et laisse sa main sur ton genou.*\n[Mathilde] : « Elle va faire son numéro. » *Elle regarde sa main sur ton genou, puis les tiennes.* « Toi, tu ne dis rien. »";
  const flat = (t) => (t.replace(/\[[^\]]*\] :/g, "").match(/[A-Za-zÀ-ÿ]+/g) || []).length;
  assert.equal(M.passages(hall, N).map((p) => p.who).join(">"), ">Audrey>Mathilde", "l'ouverture commune reste au-dessus des bulles");
  assert.equal(M.passages(six, N).map((p) => p.who).join(">"), "Mathilde>Audrey>Mathilde"); assert.equal(flat(M.passages(six, N).map((p) => p.text).join(" ")), flat(six), "rien ne se perd");
  const out = M.clean(six, o).split("\n"); assert.equal(out.length, 3); assert.match(out[1], /^\[Audrey\] : \*Je bois une gorgée, me rapproche et recule ma chaise.*« Convaincante.*\*Je pose mon verre vide et laisse ma main sur ton genou\.\*$/); assert.match(out[2], /Je regarde la main d'Audrey sur ton genou/);
  assert.match(M.clean("*La main de Mathilde se pose sur ton bras.*\n[Audrey] : « Bon. »", o), /^\[Mathilde\] : \*Ma main se pose sur ton bras\.\*/);
  assert.equal(M.passages("[Audrey] : « Trois verres. »\n[Serveur] : « Tout de suite. »", N).map((p) => p.who).join(">"), "Audrey>Serveur");
  // Tous les groupes : l'accueil se découpe sans perte, et la demande dit la mise en page et qui commence
  const cast = all.filter((c) => ctx.leaIsDuo(c)); assert.ok(cast.length > 300);
  for (const c of cast) { const ns = c.duo.concat(c.autres || []).map((p) => p.name.split(/\s+/)[0]), P = M.passages(c.greeting, ns); assert.equal(flat(P.map((p) => p.text).join(" ")), flat(c.greeting), c.id); assert.ok(P.slice(1).every((p) => p.who), c.id); }
  const c = by("duo_jumelles_02"), H = [hall, "Et votre pari ?", "[Audrey] : *Je fais tourner mon verre.* « Toi. »\n[Mathilde] : « Absurde. »", "Ah oui ?", "[Audrey] : *Je ris.* « Oui. »\n[Mathilde] : « Non. »"], note = (t) => { const q = build(c, H.concat([t]).map((k, i) => ({ role: i % 2 ? "user" : "assistant", content: k }))); return q.messages[q.messages.length - 1].content; };
  assert.match(note("Vas-y, raconte"), /deux passages, \[Mathilde\] : … puis, à la ligne, \[Audrey\] : … ; .* ; Mathilde commence, cette fois/); assert.match(note("Audrey, à toi"), /Audrey commence, c'est à elle qu'il parle/);
  H[2] = "[Audrey] : « Toi. »"; H[4] = "[Audrey] : « Oui. »"; assert.match(note("Audrey, à toi"), /on n'a pas entendu Mathilde depuis un moment, elle a son passage/);
});

test("elle ne tourne plus en rond : traits non récités, surplace détecté, refus gardés (extraits du 28/12, 19:46)", () => {
  const c = by("married_mere_de_ma_compagne_11"), A = [
    "*Je ne bouge pas. Je ne me lève pas non plus. Je reste assise, mains crispées sur les accoudoirs, et je laisse mes yeux parcourir ton visage.*\n« Attends… »\n*Je ne t'embrasse pas. Je laisse venir, sans faire le dernier pas.*",
    "*Je ne bouge pas, je ne recule pas.*\n« Attends… j'ai besoin d'une minute. Je suis la mère d'Angeline. »\n*Je ferme les yeux un instant, les mains crispées sur les accoudoirs. Je ne fais pas le dernier pas.*",
    "*Je reste assise, les mains crispées sur les accoudoirs, et je laisse venir. Ton souffle, l'odeur de ton col : je ne fais pas le dernier pas.*\n« Je ne peux pas… »\n*Je n'embrasse pas en retour, mais je ne t'arrête pas non plus.*"];
  const H = [c.greeting, "Oh belle-maman, entre", A[0], "Tu es sûre ?", A[1], "Alors embrasse moi Hélène", A[2], "Pourquoi Hélène ?"].map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t })), q = build(c, H), note = q.messages[q.messages.length - 1].content;
  assert.match(note, /font du surplace.*Ou bien c'est oui.*ou bien c'est non, tu l'arrêtes, tu dis pourquoi/); assert.match(note, /formules usées[^\]]*« [^»]*crispées sur les accoudoirs »/);
  assert.match(q.system, /Une hésitation ne dure pas/); assert.doesNotMatch(q.system, /tu ne bouges pas, tu ne recules pas|sans faire le dernier pas|attends…|surprise de ne pas l'arrêter|en train de regarder/, "les gestes de la fiche ne sont plus dictés");
  const read = q.messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n"); assert.ok(read.split("accoudoirs").length - 1 <= 2, "ses boucles sortent de ce qu'elle relit"); assert.match(read, /Je ne peux pas…/); assert.match(read, /besoin d'une minute/); assert.match(read, /Je suis la mère d'Angeline/);
  // Une conversation qui avance n'est pas bousculée
  const ok = build(c, [c.greeting, "Entre", "*Je passe le seuil et je pose mon sac.*\n« Merci. Tu as dîné ? »", "Pas encore", "*J'ouvre ton frigo sans demander.*\n« Des œufs. On fera avec. »", "Tu cuisines ?", "*Je casse le premier œuf au bord du bol.*\n« Marc dit que non. »", "Haha"].map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t }))); assert.doesNotMatch(ok.messages[ok.messages.length - 1].content, /surplace|formules usées|ne font que l'encourager/);
  // Celle qui mène ne se contente pas d'encourager
  const m = by("au_af_04"), E = ["*Je relève le menton.*\nVas-y, continue. Ne t'arrête pas.", "*Je ris tout bas.*\nPlus vite. Je veux tout sentir."], g = build(m, [m.greeting, "Oui ?", "*Je t'attire par le col.*\nViens.", "je t'embrasse", E[0], "je continue", E[1], "encore"].map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t })));
  assert.match(g.messages[g.messages.length - 1].content, /c'est toi qui changes quelque chose à ce qui se passe, à ta manière/); assert.match(g.messages[4].content, /« Vas-y, continue\. Ne t'arrête pas\. »/, "ses paroles retrouvent leurs guillemets dans ce qu'elle relit");
  // Toutes les manières d'être existent, au « tu » et au « elle »
  for (const f of Object.keys(ctx.leaTemp.FAM)) if (f !== "lea") { assert.equal((M.MAN[f] || []).length, 2, f); for (const t of M.MAN[f]) assert.doesNotMatch(M.she(t).replace(/«[^»]*»/g, ""), /(?<![\wÀ-ÿ'-])(?:tu|toi|ta|tes|te)(?![\wÀ-ÿ'-])/, f); }
});

test("les pensées reviennent : demandées tant qu'elles manquent, plus changées en gestes (28/12, 20:18)", () => {
  const c = by("married_mere_de_ma_compagne_11"), end = (l) => { const q = build(c, l.map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t }))); return q.messages[q.messages.length - 1].content; }, R = "*Je pose mon sac.*\n« Merci. »", P = R + "\n(Il a repeint. C'est mieux qu'avant.)";
  assert.match(end([c.greeting, "Entre"]), /avec une de tes pensées, courte, entre \(parenthèses\)/); assert.match(end([c.greeting, "Entre", P, "Oui", R, "Ah"]), /une de tes pensées/); assert.doesNotMatch(end([c.greeting, "Entre", P, "Oui", P.replace("repeint", "tout rangé"), "Ah"]), /une de tes pensées/);
  const d = by("duo_jumelles_02"), q = build(d, ["Oh, quel est votre pari ?"]); assert.match(q.messages[q.messages.length - 1].content, /une vraie pensée de l'une d'elles, entre \(parenthèses\), que David n'entend pas/);
  const cl = (t) => M.clean(t, { first: "Hélène", name: "Hélène Robert", user: "David", names: [], past: [], said: null, fmt: (k) => k });
  assert.match(cl("*Je ris.*\n« T'as faim ? »\n(Je regarde sa bouche et je me dis que j'aurais dû venir plus tôt.)"), /\(Je regarde sa bouche/); assert.match(cl("*Je ris.* « Bon. » (Je souris malgré moi : il ne sait pas ce qu'il me fait.)"), /\(Je souris malgré moi/); assert.match(cl("*Je ris.*\n« Bon. »\n(Il a l'air fatigué."), /\(Il a l'air fatigué\.\)$/); assert.match(cl("*Je ris.*\n« Bon. »\n*Je pense : pourvu qu'il dise oui.*"), /\(Pourvu qu'il dise oui\.\)$/); assert.match(cl("*Je ris.*\n« Bon. »\n(Je pose mon sac.)"), /\*Je pose mon sac\.\*/);
});

test("après un moment intime, la vie revient : scène repliée, plus de relance, fiche apaisée (extrait du 28/12, 20:06)", () => {
  const c = by("au_af_04"), T = [c.greeting, "je t'embrasse et je te plaque contre le mur", "*Je t'attire contre moi, une jambe autour de ta hanche.*\nPlus près.", "je te pénètre lentement, debout contre le mur", "*Je gémis contre ton cou, la chatte serrée autour de ta queue.*\nContinue.", "je jouis en toi, ho putain Maëlle", "*Je sens ton sperme chaud me remplir, et je serre mes muscles autour de ta bite.*\nOh oui, David. Tu viens de remplir ma promesse. Et je crois que je n'ai pas fini avec toi.", "Oh Maëlle putain wow", "*Je reste appuyée contre le mur, ton sperme coule entre mes cuisses, et je laisse échapper un petit rire essoufflé.*\nT'as pas fini de me surprendre, David. J'ai encore plein d'idées pour toi.", "Oh mais j'espère bien Maëlle"];
  const at = (n) => { const l = T.slice(0, n).map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t, ts: i + 1 })); ctx.leaLong.tag(l[4] || {}, "David et Maëlle ont fait l'amour debout dans l'entrée, contre le mur."); return M.build(ctx.__x.moteurCtx(c, l, ST, c.id, "nvidia")); }, end = (q) => q.messages[q.messages.length - 1].content;
  // Pendant : rien ne change ; à la fin : tout retombe, sans suite annoncée
  assert.match(at(4).system, /Tu mènes/); assert.match(end(at(6)), /Le plaisir passe dans cette réponse, puis tout retombe.*Tu ne relances rien/); assert.match(at(6).messages.map((m) => m.content).join("\n"), /une jambe autour/, "la scène en cours reste entière");
  // Après : le moment est replié en une ligne, le reste de la vie revient
  for (const n of [8, 10]) { const q = at(n), all1 = q.messages.map((m) => m.content).join("\n"); assert.match(end(q), /Le moment intime est fini.*le reste de la vie revient, par exemple/); assert.match(all1, /\[Ici, un moment intime entre vous, vécu en entier et terminé : David et Maëlle ont fait l'amour debout/); assert.doesNotMatch(all1, /chatte|sperme|pas fini avec toi|plein d'idées/); assert.doesNotMatch(q.system, /Tu mènes : |Dans l'intimité : |mots francs|geste après geste|n'est pas un refus/); assert.match(q.system, /Ton allant ne change pas, mais il va ailleurs/); }
  // Il relance pour de vrai : la scène repart
  const again = T.concat(["*Je ris.*\nT'as faim ?", "je te retourne contre le mur et je te pénètre encore"]), q2 = M.build(ctx.__x.moteurCtx(c, again.map((t, i) => ({ role: i % 2 ? "user" : "assistant", content: t, ts: i + 1 })), ST, c.id, "nvidia")); assert.match(q2.system, /Tu mènes/); assert.doesNotMatch(end(q2), /moment intime est fini/);
  assert.equal(M.clean("*Je ramasse ma robe et je la secoue en riant, les cheveux en bataille.*\n« Tu as une tête à faire peur, David. Je n'ai pas fini avec toi. »", { first: "Maëlle", name: "Maëlle Guérin", user: "David", names: [], past: [], said: "", last: "Oh", after: 2, fmt: (t) => t }), "*Je ramasse ma robe et je la secoue en riant, les cheveux en bataille.*\n« Tu as une tête à faire peur, David. »");
  // Aucune fiche ne dit plus de rester dans la scène
  for (const k of all) { if (ctx.leaIsDuo(k)) continue; const s = M.build(ctx.__x.moteurCtx(k, [{ role: "assistant", content: k.greeting, ts: 1 }, { role: "user", content: "Oui", ts: 2 }], ST, k.id, "nvidia")).system; assert.doesNotMatch(s, /reste dans la scène engagée|n'est pas un refus ; un non clair/, k.id); }
});

test("tutoiement tenu, fautes du modèle, guillemets", () => {
  const o = { first: "Hélène", name: "Hélène Robert", user: "David", names: [], past: [], said: null, fmt: (t) => t, tu: true }, cl = (t, p) => M.clean(t, Object.assign({}, o, p));
  assert.equal(cl("« Ne dites pas ça. »\n*Je ne vous enlève pas votre main de la table, même si votre pouce me fait frissonner.*"), "« Ne dis pas ça. »\n*Je ne t'enlève pas ta main de la table, même si ton pouce me fait frissonner.*");
  assert.equal(cl("« Je sais que tu comptes pour elle, même quand vous vous disputez. »"), "« Je sais que tu comptes pour elle, même quand vous vous disputez. »"); assert.match(cl("« Vous êtes sûr ? »", { tu: false }), /Vous êtes sûr/);
  assert.ok(M.tutoie([{ role: "assistant", content: "« Tu veux un café ? »" }, { role: "user", content: "oui" }])); assert.ok(!M.tutoie([{ role: "assistant", content: "« Vous désirez, monsieur ? »" }, { role: "user", content: "un café" }]));
  assert.equal(cl("*Je détourne les yeux, puis je les reviens vers toi.*\n« Oui. »"), "*Je détourne les yeux, puis je les ramène vers toi.*\n« Oui. »");
  assert.equal(M.clean("*Je ris.* « Pas une question de « promesse », non : je veux te voir à *ton* rythme. » *Je file à la cuisine.*", Object.assign({}, o, { fmt: ctx.leaNormalizeRp })), "*Je ris.* « Pas une question de “promesse”, non : je veux te voir à ton rythme. » *Je file à la cuisine.*");
  assert.equal(cl("*Je relève le menton vers toi.*\nTu vas me laisser comme ça longtemps ?"), "*Je relève le menton vers toi.*\n« Tu vas me laisser comme ça longtemps ? »");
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
