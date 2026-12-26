// Mémoire longue (journal, rappel, chapitres) et registre des gestes : module seul, puis chaîne complète avec un modèle simulé.
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const W = fileURLToPath(new URL("../android/app/src/main/assets/www/", import.meta.url));
let src = fs.readFileSync(W + "native-api.js", "utf8");
for (const [k, e] of [["await callNvidia(nvKeys, sys + ts, hist)", "nvidia"], ["await callGroq(groqKeys, sys + ts, hist, { maxTokens: 950, skipOss: eco || cfText || intimate })", "groq"], ["await callGemini(geminiKeys, sys + ts, hist)", "gemini"]]) {
  assert.equal(src.split(k).length, 2, e); src = src.replace(k, `(window.__calls.push("${e}"), window.__cap = { sys: sys + ts, hist }, window.__reply)`);
}
src = src.replace("window.leaIsDuo = (c) =>", "window.__x = { generateReply, localEtatPatch, loadEtat }; window.leaIsDuo = (c) =>");
const store = {};
const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };
const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
const ctx = { localStorage: ls, __calls: [], addEventListener() {}, location: { href: "", search: "" }, navigator: { userAgent: "" }, setTimeout, clearTimeout, console, URL, TextEncoder, TextDecoder, AbortController,
  fetch: async () => ({ ok: false, text: async () => "", json: async () => ({}) }),
  document: { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: {} } };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(W + "memoire-longue.js", "utf8"), ctx); vm.runInContext(src, ctx);
const L = ctx.leaLong, U = (content, x) => Object.assign({ role: "user", content }, x), A = (content, x) => Object.assign({ role: "assistant", content }, x);
const all = [];
for (const f of fs.readdirSync(W).filter((x) => /^characters.*\.js$/.test(x))) { const m = fs.readFileSync(W + f, "utf8").match(/^window\.\w+\s*=\s*([\s\S]*?);?\s*$/); if (m) { try { all.push(...JSON.parse(m[1])); } catch (_) { /* autre format */ } } }
const maelle = all.find((c) => c.id === "au_af_04");
const reset = () => { for (const k of Object.keys(store)) delete store[k]; ctx.__calls.length = 0; };
const run = async (msgs, reply, keys) => { ctx.__reply = reply; ctx.__cap = null; const r = await ctx.__x.generateReply(maelle, msgs, Object.assign({ userName: "David" }, keys || { nvidiaKeys: "nvapi-testtesttest", chatEngine: "nvidia" }), maelle.id); return { out: r.reply, mem: r.memoryUpdate, cap: ctx.__cap, last: ctx.__cap.hist.at(-1).content }; };
const facts = (...m) => Object.fromEntries(Object.entries(L.register(m).fait).map(([k, v]) => [k, v.st]));

test("registre : ordre, intention, refus et geste réel sont distingués", () => {
  assert.deepEqual(facts(A("« Défais ta ceinture. »")), {});
  assert.deepEqual(facts(A("« Défais ta ceinture. »"), U("ok, voilà")), { "lui|ceinture": "ouvert" });
  assert.deepEqual(facts(U("enlève ta robe")), {}); assert.deepEqual(facts(U("tu veux que je retire ma chemise ?")), {});
  assert.deepEqual(facts(A("*Je ne défais pas ta ceinture.*"), A("*Je vais défaire ta ceinture.*")), {});
  assert.deepEqual(facts(A("*Je souris et défais lentement la boucle de ta ceinture.*")), { "lui|ceinture": "ouvert" });
  assert.deepEqual(facts(U("je retire mon pantalon")), { "lui|pantalon": "retiré", "lui|ceinture": "ouvert", "lui|braguette": "ouvert" });
  assert.deepEqual(facts(A("*Je défais ta ceinture.*"), U("je remets ma ceinture")), {}); assert.deepEqual(facts(A("*Je retire ta chemise.*"), U("On se rhabille en silence.")), {});
});
test("geste déjà fait : retiré de la réponse, le reste de la phrase est gardé", () => {
  const h = [A("*Je défais ta ceinture d'un geste sec.*"), U("continue")];
  const cases = [["*Je te regarde et je défais lentement ta ceinture, puis je glisse ma main dans ton pantalon.*\n« Tu en as envie autant que moi, avoue-le. »", /^\*Je te regarde, puis je glisse ma main dans ton pantalon\.\*/],
    ["*Je défais ta ceinture, le métal tinte, et glisse ma main contre ton ventre chaud.*\n« Reste comme ça, ne bouge plus. »", /^\*Je glisse ma main contre ton ventre chaud\.\*/],
    ["*Je défais ta ceinture avant de glisser ma main sous le tissu tendu.*\n« J'attends ça depuis ce matin. »", /^\*Je glisse ma main sous le tissu tendu\.\*/],
    ["« Défais ta ceinture. Je veux te voir tout entier, là, maintenant. »", /^« Je veux te voir/]];
  for (const [r, re] of cases) { const o = L.fixReply(r, h); assert.match(o, re); assert.ok(!/ceinture/.test(o), o); assert.equal((o.match(/\*/g) || []).length % 2, 0); }
  assert.equal(L.fixReply("« Défais ta ceinture, David, je n'en peux plus. » *Je tire sur ta chemise en riant.*", h), "« Je n'en peux plus. » *Je tire sur ta chemise en riant.*");
  assert.equal(L.fixReply("*Je défais ta ceinture et j'ouvre ton pantalon, le souffle court.*\n« Viens là, tout de suite. »", h), "*J'ouvre ton pantalon, le souffle court.*\n« Viens là, tout de suite. »");
  assert.ok(!/chemise/.test(L.fixReply("*Je me rapproche encore un peu de toi.*\n« Enlève ta chemise, vite. Je veux te sentir contre moi. »", [U("j'enlève ma chemise")])));
  for (const ok of ["*Je baisse ton pantalon jusqu'à tes chevilles.*\n« Voilà qui est mieux comme ça. »", "*Ta ceinture déjà défaite pend sur tes hanches.*\n« Tu trembles, ou c'est moi qui rêve ? »", "*Je pose ma tasse.*\n« Ta ceinture est jolie, tu l'as trouvée où ? »"]) assert.equal(L.fixReply(ok, h), ok);
});
test("ordre déjà donné et geste usé : pas une troisième fois", () => {
  const o = L.fixReply("« Défais ta ceinture. Allez, j'ai envie de sentir ta peau contre la mienne. »", [A("« Défais ta ceinture, David. »"), U("tu es belle")]); assert.ok(!/ceinture/.test(o), o);
  const h = [A("*Je passe une main dans ta nuque et je t'attire.*"), U("oui"), A("*Je passe mes doigts dans ta nuque.*"), U("viens")];
  assert.deepEqual([...L.usedGestures(h)], ["main dans sa nuque"]);
  const n = L.fixReply("*Je passe une main derrière ta nuque pour attirer ton visage contre le mien, et je m'assois sur toi en riant de ta surprise.*\n« Tu croyais que j'allais attendre toute la soirée que tu te décides ? Mauvaise pioche, mon cher. »", h);
  assert.match(n, /^\*J'attire ton visage contre le mien, et je m'assois sur toi/);
});
// Conversation de 400 messages, trois faits semés loin du présent
const long = []; for (let i = 0; i < 200; i++) {
  long.push(U(i === 20 ? "Ma sœur Capucine tient une librairie à Honfleur, on y va un jour ?" : "je te raconte ma journée numéro " + i + ", rien de spécial au travail", { ts: 1000 + i * 2 }));
  long.push(A(i === 20 ? "*Je note l'adresse.*\n« Honfleur, promis. Et tu me présentes Capucine. »" : i === 60 ? "« Je t'ai menti : le bracelet vient de Baptiste, mon ex. »" : "*Je t'écoute, sujet " + i + ".*\n« Raconte-moi la suite, le détail " + i + " m'intrigue. »", { ts: 1001 + i * 2 }));
}
test("journal : toute la conversation tient, la ligne du modèle est prioritaire, une modification l'invalide", () => {
  assert.equal(L.journal(long).length, 200);
  const m = A("*Je souris.*\n« D'accord pour samedi. »"); L.tag(m, "Elle a accepté le dîner de samedi après avoir hésité."); assert.equal(L.journal([U("on dîne samedi ?"), m])[0].t, "Elle a accepté le dîner de samedi après avoir hésité.");
  m.content = "« Non, pas samedi, j'ai changé d'avis. »"; assert.match(L.journal([U("on dîne samedi ?"), m])[0].t, /changé d'avis/);
});
test("souvenir vieux de 350 messages : retrouvé sur tous les moteurs, dans le budget, sans appel en plus", async () => {
  for (const [keys, eng, max] of [[{ nvidiaKeys: "nvapi-testtesttest" }, "nvidia", 34000], [{ groqKeys: "gsk_testtesttesttest", chatEngine: "groq" }, "groq", 19000], [{ geminiKeys: "AIzatesttesttesttest", chatEngine: "gemini" }, "gemini", 30000]]) {
    reset(); const { cap } = await run(long.concat([U("On irait voir Capucine ce week-end, tu te souviens ?", { ts: 9999 })]), "*Je souris.*\n« Honfleur, la librairie, oui. »", keys);
    assert.deepEqual([...ctx.__calls], [eng]); assert.match(cap.sys, /JOURNAL DE TOUTE L'HISTOIRE/); assert.match(cap.sys, /PASSAGES ANCIENS[\s\S]*Capucine tient une librairie à Honfleur/); assert.ok(cap.sys.length < max, eng + " " + cap.sys.length);
    if (eng !== "groq") assert.match(cap.sys, /bracelet vient de Baptiste/);
    assert.equal(cap.hist.length, eng === "groq" ? 12 : 30);
  }
});
test("chapitres : rien avant 120 échanges, puis 30 échanges d'un coup ; abandonnés si l'histoire change", () => {
  reset(); assert.equal(L.chapterTodo("x", long.slice(0, 230)), null);
  const todo = L.chapterTodo("x", long); assert.equal(todo.lines.split("\n").length, 30);
  assert.ok(L.saveChapter("x", long, todo, "Au début, il raconte ses journées et parle de sa sœur Capucine, libraire à Honfleur ; elle promet d'y aller avec lui."));
  assert.equal(L.chapters("x", long).length, 1); assert.equal(L.chapterTodo("x", long).from, todo.to + 1);
  const changed = long.map((m) => Object.assign({}, m)); changed[todo.to].content = "autre chose, plus court"; assert.equal(L.chapters("x", changed).length, 0);
});
test("chaîne complète : consigne avec le registre, réponse corrigée, une seule génération, ligne de journal reçue", async () => {
  reset(); const h = [A("*Je te pousse vers le canapé et je défais ta ceinture.*\n« Enfin. »", { ts: 1 }), U("je t'embrasse", { ts: 2 })];
  const { out, last, mem } = await run(h, "*Je défais ta ceinture et je m'assois à califourchon sur toi, un rire au bord des lèvres.*\n« Tu vois, quand tu veux, tu sais être convaincant. »\n<LEA_MEMORY>{\"affinite\":2,\"resume\":\"Il l'a embrassée ; elle s'est assise sur lui en riant.\"}</LEA_MEMORY>");
  assert.match(last, /DÉJÀ FAIT[^\n]*sa ceinture défaite/); assert.match(last, /il est FAIT\. Ne le refais pas/); assert.ok(!/ceinture/.test(out), out); assert.match(out, /Je m'assois à califourchon/); assert.equal(ctx.__calls.length, 1); assert.match(mem.resume, /embrassée/);
});
test("« Défais ta ceinture » (ordre) n'est plus noté comme déjà retiré ; le vrai geste l'est", () => {
  reset(); ctx.__x.localEtatPatch("z1", "bonsoir", "« Défais ta ceinture. »", [U("bonsoir")]); assert.deepEqual([...(ctx.__x.loadEtat("z1").retires || [])], []);
  ctx.__x.localEtatPatch("z2", "viens", "*Je défais ta ceinture.*", [U("viens")]); assert.deepEqual([...ctx.__x.loadEtat("z2").retires], ["lui : ceinture"]);
});
