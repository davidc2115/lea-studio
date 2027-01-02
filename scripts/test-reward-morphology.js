import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync("public/native-api.js", "utf8");
const start = source.indexOf("  function rewardMorphologyProfile(char)");
const end = source.indexOf("  async function profileLayoutReferenceB64", start);
assert.ok(start >= 0 && end > start, "reward morphology helper must remain present");
const window = {};
// Fonction voisine utilisée par les deux extraits (buste de la fiche accordé au bonnet)
const fixAt = source.indexOf("  function cfFixBust("), fixBust = source.slice(fixAt, start);
assert.ok(fixAt > 0 && fixAt < start);
vm.runInNewContext(fixBust + source.slice(start, end) + "\nwindow.profile = rewardMorphologyProfile;", { window });

test("reward morphology maps every supported body type to distinct shoulder, waist, hip and thigh proportions", () => {
  const types = ["tres_mince", "mince", "elancee", "athletique", "musclee", "equilibree", "sablier", "pulpeuse", "poire", "genereuse", "ronde", "tres_ronde", "compacte"];
  const profiles = types.map((morph) => window.profile({ physique: { morph } }));
  for (const profile of profiles) {
    assert.ok(profile.shoulder > 0 && profile.waist > 0 && profile.hips > 0 && profile.thighs > 0);
    assert.ok(profile.prompt.includes("CANONICAL CHARACTER BODY MORPHOLOGY"));
    assert.ok(profile.prompt.includes("Do not slim, flatten, enlarge"));
  }
  assert.notEqual(window.profile({ physique: { morph: "tres_mince" } }).hips,
    window.profile({ physique: { morph: "tres_ronde" } }).hips);
  assert.notEqual(window.profile({ physique: { morph: "sablier" } }).waist,
    window.profile({ physique: { morph: "poire" } }).waist);
});

test("reward morphology preserves the exact profile height, bust and detailed physical description", () => {
  const profile = window.profile({
    age: 23,
    physique: {
      morph: "tres_ronde",
      taille_cm: 164,
      poitrine: "105H",
      bonnet: "H",
      prompt_en: "soft full-figured body, broad hips, thick thighs",
    },
  });
  assert.equal(profile.height, 164);
  assert.equal(profile.bust, "105H");
  assert.match(profile.prompt, /164 cm/);
  assert.match(profile.prompt, /H/);
  assert.match(profile.prompt, /broad hips, thick thighs/);
  assert.match(profile.prompt, /very round plus-size figure/);
});

test("missing morphology falls back to balanced proportions without inventing a height", () => {
  const profile = window.profile({ physique: {} });
  assert.equal(profile.morph, "");
  assert.equal(profile.height, 0);
  assert.equal(profile.shoulder, 86);
  assert.match(profile.prompt, /balanced natural proportions/);
});

test("Horde keeps large profile cup geometry explicit within the compact positive prompt budget", () => {
  const start = source.indexOf("  function buildHordePromptFromPhysique(c, o)");
  const end = source.indexOf("  /** Prompt du gros plan visage", start);
  assert.ok(start >= 0 && end > start, "Horde physical prompt builder must remain present");
  const window = {};
  const stub = "function sanitizeForHordePrompt(value) { return String(value || \"\"); }\nconst photoAge = (c) => c.age;\n";
  const lk = source.indexOf("  function lookNeg(people)"), look = source.slice(lk, source.indexOf("\n  }\n", lk) + 5); // couleurs contraires à la fiche
  vm.runInNewContext(stub + look + fixBust + source.slice(start, end) + "\nwindow.build = buildHordePromptFromPhysique;", { window });
  const cases = [
    ["105H", "H", /exceptionally large heavy H-cup bust/],
    ["110J", "J", /exceptionally massive natural J-cup bust/],
    ["100F", "F", /very large heavy F-cup bust/],
  ];
  for (const [size, cup, expected] of cases) {
    const prompt = window.build({
      age: 30,
      physique: { bonnet: cup, poitrine: size, morph: "pulpeuse", prompt_en: "curvy adult woman, full hips, (large breasts:1.3)", negative_en: "" },
    }, { outfit: "fitted dress", pose: "standing", scene: "studio", hasRef: false });
    const positive = prompt.split(" ### ")[0];
    assert.match(positive, expected);
    assert.ok(positive.length <= 1100, "positive Horde prompt must remain <= 1100 chars");
    assert.ok(prompt.includes("###"));
  }
});


test("prompt compaction preserves each character's temperament, reactions and daily mood", () => {
  const compactStart = source.indexOf("  function compactSystemPrompt(sys, target)");
  const compactEnd = source.indexOf("\n\n  async function callGroq", compactStart);
  assert.ok(compactStart >= 0 && compactEnd > compactStart, "system prompt compactor must remain present");
  const window = {};
  vm.runInNewContext(source.slice(compactStart, compactEnd) + "\nwindow.compact = compactSystemPrompt;", { window });
  const temperament = "Tempérament propre: réservée, observatrice, mais spontanément taquine lorsqu'elle est en confiance.";
  const reactions = "Réactions et comportement à respecter: elle rougit facilement, répond avec humour et garde une voix douce.";
  const identity = "Identité comportementale obligatoire : adapte réellement le vocabulaire, le rythme et les initiatives à ce tempérament précis.";
  const mood = "HUMEUR DU JOUR : d'humeur joueuse et taquine, elle cherche le jeu et la provocation.";
  const longPrompt = [
    "Nom: Personnage de test",
    "Scénario: Une scène ordinaire qui doit rester cohérente.",
    temperament,
    reactions,
    identity,
    mood,
    "LIBERTÉ & PEU DE QUESTIONS: " + "style secondaire répétitif ".repeat(900),
  ].join("\n");
  assert.ok(longPrompt.length > 11000, "fixture must trigger prompt compaction");
  const compacted = window.compact(longPrompt, 11000);
  assert.ok(compacted.length <= 11000, "system prompt must respect the existing 11,000-character budget");
  for (const required of [temperament, reactions, identity, mood]) {
    assert.ok(compacted.includes(required), "protected behavioral block was lost: " + required);
  }
});
