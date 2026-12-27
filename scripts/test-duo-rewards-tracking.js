import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nativeCode = fs.readFileSync(path.join(root, "public/native-api.js"), "utf8").replace(/\r\n/g, "\n");
const duosCode = fs.readFileSync(path.join(root, "public/characters-duos.js"), "utf8").replace(/\r\n/g, "\n");

const store = new Map();
const ctx = {
  console,
  Math,
  Date,
  JSON,
  RegExp,
  Array,
  Object,
  String,
  Number,
  Boolean,
  Set,
  Map,
  Promise,
  Error,
  URL,
  URLSearchParams,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
  setTimeout,
  clearTimeout,
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(String(k), String(v)); },
    removeItem: (k) => { store.delete(String(k)); },
  },
  navigator: { userAgent: "node-test" },
  location: { origin: "https://lea.local", protocol: "https:" },
};
ctx.window = ctx;
ctx.globalThis = ctx;
vm.runInNewContext(duosCode, ctx, { filename: "characters-duos.js" });
for (const f of ["caractere.js", "conversation.js"]) vm.runInNewContext(fs.readFileSync(path.join(root, "public", f), "utf8"), ctx, { filename: f });
vm.runInNewContext(nativeCode, ctx, { filename: "native-api.js" });

const duos = ctx.LEA_CAST_DUOS || [];
const bloodDuo = duos.find((d) => d && d.duo_blood === true);
assert.ok(bloodDuo, "Un duo familial (duo_blood) doit exister dans characters-duos.js");

// 1) Duos avec lien familial : images intimes / sexy autorisées (en gardant le filtre anti-yuri entre elles)
const sceneSlice = nativeCode.slice(
  nativeCode.indexOf("  function animeTraitTags("),
  nativeCode.indexOf("  window.leaLevelReward =")
);
const helpersCtx = Object.assign({}, ctx);
helpersCtx.window = helpersCtx;
vm.runInNewContext(sceneSlice, helpersCtx, { filename: "scene-helpers.js" });

const intimateMsgs = [
  { role: "user", content: "Je t'embrasse et tu te mets à genoux devant moi." },
  { role: "assistant", content: "[Femme 1] : *Je prends ta queue en bouche pendant que je te suce doucement.*" },
];
const extractedAct = helpersCtx.sceneActTags(bloodDuo, intimateMsgs);
assert.match(extractedAct, /fellatio|blowjob/i, "sceneActTags doit lire l'acte intime avec le joueur pour un duo familial");

const restMsgs = [{ role: "assistant", content: "*Je reste blottie contre toi sur le lit après l'amour, encore tout contre toi.*" }];
const extractedRest = helpersCtx.sceneRestTags(bloodDuo, restMsgs);
assert.ok(extractedRest.length > 0, "sceneRestTags doit détecter la pose après-amour pour un duo familial");

const focus = helpersCtx.duoFocusPrompt(bloodDuo, {
  action: "LEFT woman: fellatio; RIGHT woman: kneeling beside him smiling",
  outfit: "LEFT woman: nude; RIGHT woman: lace lingerie",
  place: "bedroom, soft light",
  withMan: true,
  nsfw: true,
}, intimateMsgs);
assert.ok(focus.length > 50, "duoFocusPrompt doit produire un prompt intime pour un duo familial");
const [focusPos, focusNeg] = focus.split(" ### ");
assert.match(focusPos, /fellatio|blowjob/i, "Le prompt focus duo familial doit contenir l'acte intime");
assert.match(focusNeg, /yuri/i, "Le négatif duo familial doit toujours exclure yuri / contacts entre elles");

const parts = helpersCtx.duoMangaParts(bloodDuo, "lingerie");
assert.ok(Array.isArray(parts) && parts.length === 2, "duoMangaParts doit gérer les deux femmes même pour duo_blood");

const duoAnimeNude = helpersCtx.buildAnimePrompt(bloodDuo, "nude");
assert.match(duoAnimeNude, /both completely nude[\s\S]*###[\s\S]*yuri/i, "Le manga récompense nude d'un duo familial doit rester autorisé avec garde-fou anti-yuri");

// 2) Récompenses adaptées au scénario / rôle et au tempérament
const def30 = ctx.leaLevelReward(30);
assert.ok(def30 && def30.outfitEn, "Appel sans personnage rétrocompatible");

const secretaryBold = {
  id: "sec_test",
  name: "Élise",
  age: 29,
  title: "Ta secrétaire dévouée",
  role_hint: "secrétaire de direction",
  scenario: "Lieu : bureau le soir après les dossiers.",
  temperament: "coquine",
  places: ["sleek modern executive office at dusk"],
};
const motherShy = {
  id: "bm_test",
  name: "Hélène",
  age: 46,
  title: "Ta belle-mère attentionnée",
  role_hint: "belle-mère",
  scenario: "Dans son salon confortable le soir.",
  temperament: "timide_romantique",
};
const rSec40 = ctx.leaLevelReward(40, secretaryBold);
const rBm40 = ctx.leaLevelReward(40, motherShy);
assert.notEqual(rSec40.outfitEn, rBm40.outfitEn, "Les tenues de récompense doivent varier selon le scénario/rôle");
assert.notEqual(rSec40.pose, rBm40.pose, "Les poses de récompense doivent varier selon le tempérament");
assert.notEqual(rSec40.caption, rBm40.caption, "Les légendes doivent refléter le tempérament");
assert.match(rSec40.placeEn, /office/i, "Le lieu de repli doit suivre le scénario / char.places");
assert.match(rBm40.placeEn, /bedroom|lounge/i, "Le lieu de repli belle-mère doit suivre son scénario");

const rSec70 = ctx.leaLevelReward(70, secretaryBold);
const animeCustom = helpersCtx.buildAnimePrompt(secretaryBold, "lingerie", { outfitExtra: rSec70.outfitExtra, moodEn: rSec70.moodEn });
assert.match(animeCustom, /office|blouse|smirk/i, "Le prompt manga récompense doit intégrer les détails du scénario et du tempérament");

// 3) Suivi des messages et cohérence sans surcoût tokens/mémoire (bout-en-bout via leaNativeApi)
const memExtractCode = nativeCode.slice(
  nativeCode.indexOf("  function extractMemoryHintsFromTurn("),
  nativeCode.indexOf("  function scenarioForPrompt(")
);
const memCtx = Object.assign({}, ctx);
vm.runInNewContext(memExtractCode, memCtx, { filename: "mem-extract.js" });

const hint = memCtx.extractMemoryHintsFromTurn(
  "Tu suces doucement pendant que je te caresse les hanches.",
  "(Il me rend dingue…) *Je gémis contre toi.* Oui, ne t'arrête pas."
);
assert.ok(hint && hint.intimacy && hint.intimacy.length <= 220 && !/\(Il me rend/.test(hint.intimacy),
  "extractMemoryHintsFromTurn doit nettoyer les pensées et rester compact (<= 220 car.)");

const captured = [];
ctx.fetch = async (url, init) => {
  if (String(url).includes("/models")) {
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ data: [{ id: "llama-3.3-70b-versatile" }] }),
      json: async () => ({ data: [{ id: "llama-3.3-70b-versatile" }] }),
    };
  }
  const body = JSON.parse(init && init.body ? init.body : "{}");
  captured.push(body);
  const reply = "*Je pose mon stylo sur le bureau et te fixe droit dans les yeux.*\nTu veux vraiment savoir pourquoi je souris ?\n(Il vient de remarquer mon regard…)\n*Je m'approche d'un pas lent.* Approche et demande-moi encore.";
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify({ choices: [{ message: { content: reply }, finish_reason: "stop" }] }),
    json: async () => ({ choices: [{ message: { content: reply }, finish_reason: "stop" }] }),
  };
};

store.set("lea.memory.sec_test", JSON.stringify({ storyUpTo: 9, wardrobe: "chemisier blanc, jupe crayon" }));

const msgsWithBlankAndQuestion = [
  { role: "user", content: "Bonjour Élise, tu restes tard ce soir ?" },
  { role: "assistant", content: "*Je relève la tête de mes dossiers.* Oui, il reste deux contrats à boucler." },
  { role: "user", content: "Je pose un café devant toi." },
  { role: "assistant", content: "*Je souris et bois une gorgée.* Merci, c'est exactement ce qu'il me fallait." },
  { role: "assistant", content: "", image: "gallery:img1" },
  { role: "user", content: "Tu retires tes chaussures ?" },
  { role: "assistant", content: "*Je marche pieds nus sur la moquette avec ma robe dos nu.*" },
  { role: "user", content: "Tu n'as pas froid pieds nus ?" },
  { role: "assistant", content: "*Je ris doucement en m'appuyant au bureau.* Pas du tout." },
  { role: "user", content: "Pourquoi tu me regardes comme ça ce soir ?" },
];

await ctx.leaNativeApi("/api/chat/sec_test", {
  method: "POST",
  body: JSON.stringify({
    character: secretaryBold,
    messages: msgsWithBlankAndQuestion,
    settings: { chatEngine: "groq", groqKeys: "gsk_fake_test_key_1234567890" },
  }),
});

assert.ok(captured.length >= 1, "leaNativeApi doit appeler le moteur avec les consignes système");
const lastReq = captured[captured.length - 1];
const sysMsg = lastReq.messages[0].content;
const sentHist = lastReq.messages.slice(1);

assert.doesNotMatch(sysMsg, /VOUS ÊTES NUS/i, "« pieds nus / dos nu » ne doit pas injecter un faux état de nudité");
assert.match(sentHist[sentHist.length - 1].content, /Il te pose une question : réponds-y franchement/, "Une question directe du joueur doit déclencher le suivi exact");
assert.ok(sentHist.every((m) => m.content && m.content.trim().length > 0), "Les bulles d'image vides ne doivent pas polluer hist");
assert.ok(sentHist.length >= 8 && sentHist.length <= 16, "La fenêtre hist doit garder >= 8 messages récents malgré storyUpTo et <= 16 au total (reçu " + sentHist.length + ")");
assert.ok(sysMsg.length <= 12150, "Le prompt système complet (SYSTEM_BUDGET 11000 + turnStyle) ne doit pas gonfler : reçu " + sysMsg.length);

console.log("OK — Duos familiaux intimes, récompenses scénario/tempérament, et suivi dialogue vérifiés.");
