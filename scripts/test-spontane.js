// Messages spontanés : la photo arrive avec le message (tenue habillée, photo gardée, refaite, rattachée au bon personnage).
import fs from "node:fs";
import vm from "node:vm";
import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const R = fileURLToPath(new URL("../android/app/src/main/", import.meta.url)), W = R + "assets/www/";
const extras = fs.readFileSync(W + "app-extras.js", "utf8"), native = fs.readFileSync(W + "native-api.js", "utf8"), app = fs.readFileSync(W + "app.js", "utf8");
const bridge = fs.readFileSync(R + "java/com/leastudio/app/LeaBridge.java", "utf8"), spontJava = fs.readFileSync(R + "java/com/leastudio/app/Spont.java", "utf8");
const part = extras.slice(extras.indexOf("// ===================== 2. Messages spontanés"), extras.indexOf("function openSpontSheet(c)"));

/** L'appli réduite à ce que les messages spontanés utilisent, avec un téléphone simulé. */
function phone({ image = () => ({ image: "gallery:a/ok.jpg" }) } = {}) {
  const store = {}, pending = [], delivered = [], jobs = {}, sent = [], composed = [], kept = [], deleted = [];
  const ls = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; }, key: (i) => Object.keys(store)[i] ?? null, get length() { return Object.keys(store).length; } };
  const people = {};
  for (const id of ["a", "b", "c", "d"]) people[id] = { id, name: "Nom " + id, age: 30 };
  let n = 0;
  const android = {
    spontSchedule(j) { const e = JSON.parse(j); const i = pending.findIndex((x) => x.charId === e.charId); if (i >= 0) pending.splice(i, 1); pending.push(e); return true; },
    spontPending: () => JSON.stringify(pending), spontDelivered: () => JSON.stringify(delivered),
    spontCancel(id) { const i = pending.findIndex((x) => x.charId === id); return i < 0 ? "" : pending.splice(i, 1)[0].imageKey || ""; },
    spontAck(id) { const i = delivered.findIndex((x) => x.id === id); if (i >= 0) delivered.splice(i, 1); },
    hordePipelineStart() {}, deleteGalleryImage: (k) => deleted.push(k), httpPostJsonPoll: (id) => jobs[id] || "missing",
  };
  const ctx = { localStorage: ls, console, setTimeout: () => 0, LA: () => android, state: {}, Math, Date, JSON,
    xLoad: (k, d) => { try { return store[k] ? JSON.parse(store[k]) : d; } catch (_) { return d; } }, xSave: (k, v) => { store[k] = JSON.stringify(v); },
    findCharacterById: (id) => people[id] || null, loadSettings: () => ({}), promptCharacterPayload: (c) => ({ ...c }), bgBegin() {}, bgEnd() {}, paintMessages() {},
    api: async (path, o) => { const b = JSON.parse(o.body); if (/compose/.test(path)) { composed.push(b); return { text: "Coucou toi" }; } return {}; },
    hordeEnqueue: async (b) => { sent.push(b); return { jobId: "job" + ++n }; }, hordeAwait: async (q) => image(q),
    persistGeneratedImage: (id, k) => k, persistImageToCharacter: (id, k) => kept.push([id, k]) };
  ctx.window = ctx; vm.createContext(ctx);
  const look = native.slice(native.indexOf("  const SPONT_WEAR = ["), native.indexOf("  function cfPhotoText(c, o) {"));
  vm.runInContext("const duoCharOf = (c) => !!(c && c.duo);\n" + look, ctx);
  vm.runInContext(part, ctx);
  const chat = (id, list) => { store["lea.chat." + id] = JSON.stringify({ messages: list }); }, read = (id) => JSON.parse(store["lea.chat." + id]).messages;
  return { ctx, store, pending, delivered, jobs, sent, composed, kept, deleted, people, chat, read };
}
const talk = (ts) => [{ role: "assistant", content: "Bonsoir", ts: ts - 1000 }, { role: "user", content: "Salut", ts }];

test("photo demandée : habillée, pose simple, et le texte du SMS connaît la même tenue", async () => {
  const p = phone(); p.store["lea.spont.a"] = JSON.stringify({ on: true, freq: "normal", photo: true }); p.chat("a", talk(Date.now()));
  await p.ctx.prepareSpontaneous();
  assert.equal(p.sent.length, 1); const b = p.sent[0], e = p.pending[0];
  assert.equal(b.kind, "spont"); assert.ok(b.outfitEn && b.placeEn && b.pose && b.poseEn);
  assert.doesNotMatch(JSON.stringify(b), /lingerie|nightie|bikini|provocative|biting|sexy|cleavage|buttocks/i);
  assert.equal(e.imageJobId, "job1"); assert.equal(e.wantsPhoto, true); assert.equal(p.composed[0].photoFr, e.look.fr);
  const fr = { robe: /dress/, jean: /jeans/, jupe: /skirt/, pantalon: /trousers/, pull: /sweater|knit/ };
  for (const k in fr) if (e.look.fr.startsWith("une " + k) || e.look.fr.startsWith("un " + k)) assert.match(b.outfitEn, fr[k]);
});

test("toutes les tenues, poses et lieux possibles restent habillés et possibles ensemble", () => {
  const p = phone(); const seen = new Set();
  for (let i = 0; i < 1500; i++) {
    const l = p.ctx.leaSpontLook({ id: "x" }); seen.add(l.fr);
    assert.ok(l.poseEn.length <= 140, l.poseEn);
    if (/sofa/.test(l.poseEn)) assert.match(l.placeEn, /sofa/); if (/edge of the bed/.test(l.poseEn)) assert.match(l.placeEn, /bedroom/);
    if (l.pose === "miroir") assert.doesNotMatch(l.placeEn, /balcony|kitchen/);
  }
  assert.ok(seen.size > 60);
  const d = p.ctx.leaSpontLook({ id: "x", duo: [{}, {}] }); assert.equal(d.poseEn, ""); assert.match(d.fr, /vous deux/);
});

test("elle écrit d'elle-même (niveau Proche) : une photo aussi, deux au plus par départ, conversations récentes d'abord", async () => {
  const p = phone(), now = Date.now();
  ["a", "b", "c"].forEach((id, i) => { p.store["lea.bond." + id] = '{"score":55}'; p.chat(id, talk(now - i * 1000)); });
  p.store["lea.bond.d"] = '{"score":10}'; p.chat("d", talk(now));
  await p.ctx.prepareSpontaneous();
  assert.deepEqual(p.sent.map((b) => b.character.id), ["a", "b"]); assert.equal(p.pending.length, 3);
  assert.equal(p.pending.find((x) => x.charId === "c").wantsPhoto, false); assert.equal(p.composed[2].photo, false);
});

test("la conversation continue : nouveau texte, même photo (prête ou en cours), rien de supprimé", async () => {
  for (const [key, state, same] of [["gallery:a/1.jpg", "", true], ["", "pending:queue=3,wait=60s", true], ["", "", false]]) {
    const p = phone(), old = Date.now() - 3600e3; p.store["lea.spont.a"] = '{"on":true,"freq":"normal","photo":true}'; p.chat("a", talk(Date.now()));
    p.pending.push({ id: "sp1", charId: "a", imageJobId: "jobX", imageKey: key, look: { fr: "robe noire", outfitEn: "black dress" }, wantsPhoto: true, basisTs: old, createdAt: old, fireAt: Date.now() + 9e6 });
    if (state) p.jobs.jobX = state;
    await p.ctx.prepareSpontaneous();
    assert.equal(p.sent.length, same ? 0 : 1); assert.equal(p.deleted.length, 0);
    assert.equal(p.pending[0].imageJobId, same ? "jobX" : "job1"); assert.equal(p.pending[0].imageKey, key);
    if (same) assert.equal(p.composed[0].photoFr, "robe noire");
  }
});

test("photo échouée avant l'heure prévue : refaite ; refusée : jamais renvoyée", async () => {
  for (const [refused, n] of [[false, 1], [true, 0]]) {
    const p = phone(), ts = Date.now(); p.store["lea.spont.a"] = '{"on":true,"freq":"normal","photo":true}'; p.chat("a", talk(ts));
    p.pending.push({ id: "sp1", charId: "a", imageJobId: "j0", imageKey: "", imageFailed: true, imageRefused: refused, look: { fr: "x", outfitEn: "black dress" }, text: "Coucou", wantsPhoto: true, basisTs: ts, createdAt: ts, fireAt: ts + 9e6 });
    await p.ctx.prepareSpontaneous();
    assert.equal(p.sent.length, n); assert.equal(p.pending[0].text, "Coucou");
    if (n) { assert.equal(p.pending[0].imageJobId, "job1"); assert.equal(p.pending[0].imageFailed, false); assert.equal(p.sent[0].outfitEn, "black dress"); }
  }
});

const arrive = (p, more) => { p.chat("a", talk(Date.now() - 5000)); p.delivered.push(Object.assign({ id: "sp1", charId: "a", text: "Coucou", firedAt: Date.now(), wantsPhoto: true, imageKey: "", imageJobId: "j9", look: { outfitEn: "black dress", fr: "x" } }, more)); p.ctx.adoptSpontaneous(); return p.read("a").at(-1); };
const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };

test("message livré sans photo : celle qui tourne encore est suivie, sinon refaite et rattachée à CE message", async () => {
  let p = phone(); let m = arrive(p); assert.equal(m.photoPending, true); assert.equal(m.photoJob, "j9");
  p.ctx.spontPhotoResume(); p.ctx.spontPhotoResume(); await settle();
  assert.equal(p.sent.length, 0); m = p.read("a").at(-1); assert.equal(m.image, "gallery:a/ok.jpg"); assert.ok(!m.photoPending && !m.photoJob);
  p = phone({ image: (q) => { if (q.jobId === "j9") throw new Error("Le travail AI Horde n’est plus disponible."); return { image: "gallery:a/2.jpg" }; } });
  arrive(p); p.ctx.spontPhotoResume(); await settle();
  assert.equal(p.sent.length, 1); assert.equal(p.sent[0].outfitEn, "black dress"); assert.equal(p.read("a").at(-1).image, "gallery:a/2.jpg");
});

test("serveurs saturés : trois essais au plus, puis le bouton ; refus : aucun nouvel essai", async () => {
  let p = phone({ image: () => { throw new Error("AI Horde est saturé"); } }); arrive(p, { imageFailed: true });
  for (let i = 0; i < 5; i++) { p.ctx.spontPhotoResume(); await settle(); }
  assert.equal(p.sent.length, 3); let m = p.read("a").at(-1); assert.ok(m.photoFailed && !m.photoPending && !m.photoRefused && !m.image);
  p = phone({ image: () => { throw new Error("AI Horde a refusé cette demande : son filtre de sécurité l’a jugée non conforme à ses règles."); } }); arrive(p, { imageFailed: true });
  for (let i = 0; i < 3; i++) { p.ctx.spontPhotoResume(); await settle(); }
  assert.equal(p.sent.length, 1); m = p.read("a").at(-1); assert.ok(m.photoRefused && !m.photoPending);
  p = phone(); m = arrive(p, { imageFailed: true, imageRefused: true }); assert.ok(!m.photoPending);
});

test("photo finie appli fermée : rattachée par son numéro, jamais à un autre message", () => {
  const p = phone(); arrive(p);
  assert.equal(p.ctx.spontPhotoAdopt("a", "autre", "gallery:b/9.jpg"), false); assert.ok(!p.read("a").at(-1).image);
  assert.equal(p.ctx.spontPhotoAdopt("a", "j9", "gallery:a/9.jpg"), true); assert.equal(p.read("a").at(-1).image, "gallery:a/9.jpg");
  assert.match(app, /r\.kind === "spont" && typeof spontPhotoAdopt/); assert.match(app, /data-x="spont-photo"/); assert.match(extras, /x === "spont-photo"/);
});

test("Android : numéro de travail unique après un redémarrage, 2e essai jamais après un refus", () => {
  assert.match(bridge, /"hpipe" \+ Long\.toString\(System\.currentTimeMillis\(\), 36\) \+ "_" \+ HTTP_SEQ/);
  assert.match(bridge, /\(spont \? SPONT_QUEUE : GEN_QUEUE\)\.execute/);
  const c = bridge.slice(bridge.indexOf("final boolean refused = hordeStop(e)"), bridge.indexOf("else Spont.moveJob(ctx, id, next);"));
  assert.match(c, /if \(!refused && spontTry < 1 && Spont\.waitsFor\(ctx, id\)\)/); assert.match(c, /onImageDone\(ctx, id, null, hordeStop\(e\)\)/);
  assert.match(bridge, /if \(!Spont\.onImageDone\(ctx, id, key, false\)\) inboxAdd/);
  assert.match(spontJava, /job\.equals\(o\.optString\("imageJobId"\)\) && entry\.optString\("imageKey"\)\.isEmpty\(\)/);
  assert.match(spontJava, /new String\[\] \{ "pending", "delivered" \}/);
});
