import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const api = fs.readFileSync("public/native-api.js", "utf8");
const catalogue = fs.readFileSync("public/characters-duos.js", "utf8");
const start = api.indexOf("  function animeTraitTags(");
const end = api.indexOf("  function buildAnimePrompt(", start);
assert.ok(start >= 0 && end > start, "duo prompt helpers must remain present");
const window = { leaIsDuo: (c) => !!(c && Array.isArray(c.duo) && c.duo.length === 2) };
vm.runInNewContext(api.slice(start, end) + "\nwindow.leaDuoAnimeTags = duoAnimeTags;", { window });
vm.runInNewContext(catalogue, { window });

const duos = window.LEA_CAST_DUOS;
assert.ok(Array.isArray(duos) && duos.length > 0, "duo catalogue must load");

test("every duo prompt transmits both characters' exact adult ages", () => {
  for (const duo of duos) {
    assert.equal(duo.duo.length, 2, duo.id);
    for (const person of duo.duo) {
      assert.ok(Number(person.age) >= 18, `${duo.id}: ${person.name} must be an adult`);
    }
    const prompt = window.leaDuoAnimeTags(duo);
    for (const person of duo.duo) {
      assert.ok(prompt.includes(`exactly ${person.age} years old`), `${duo.id}: missing exact age for ${person.name}`);
    }
  }
});

test("non-twin family duos keep age and appearance contrast instructions", () => {
  const family = duos.filter((d) => d.duo_blood && !/jumelle/i.test(d.duo_type || ""));
  assert.ok(family.length > 0, "family duos must exist");
  for (const duo of family) {
    const prompt = window.leaDuoAnimeTags(duo);
    const [a, b] = duo.duo;
    const gap = Math.abs(Number(a.age) - Number(b.age));
    if (gap >= 2 && gap < 8) assert.ok(prompt.includes("slightly different ages"), `${duo.id}: missing subtle age contrast`);
    if (gap >= 4 && gap < 8) assert.ok(prompt.includes("slightly older than her companion"), `${duo.id}: missing subtle maturity cue`);
    if (gap >= 8) {
      assert.ok(prompt.includes("age difference:1.2"), `${duo.id}: missing age-gap emphasis`);
      assert.ok(prompt.includes("mature face, older than her companion"), `${duo.id}: missing older-character maturity cue`);
    }
  }
});

test("twins remain visually identical and same-aged without disabling exact ages", () => {
  const twins = duos.filter((d) => /jumelle/i.test(d.duo_type || ""));
  assert.ok(twins.length > 0, "twin duos must exist");
  for (const duo of twins) {
    const prompt = window.leaDuoAnimeTags(duo);
    assert.ok(prompt.includes("identical twins") && prompt.includes("same face") && prompt.includes("same age"), duo.id);
    assert.equal(Number(duo.duo[0].age), Number(duo.duo[1].age), duo.id);
  }
});

// ——— Prompts de scène (conversation) ———
const sceneStart = api.indexOf("  function animeTraitTags(");
const sceneEnd = api.indexOf("  window.leaAnimeScene", sceneStart);
assert.ok(sceneStart >= 0 && sceneEnd > sceneStart, "conversation scene prompt builder must remain present");
const sceneCtx = { window: { leaIsDuo: window.leaIsDuo }, localStorage: { getItem: () => "" } };
vm.runInNewContext(api.slice(sceneStart, sceneEnd) + "\nwindow.leaScene = buildAnimeScenePrompt;", sceneCtx);
const buildScene = sceneCtx.window.leaScene;
const SAFE = "child, loli, shota, teen, young girl, childlike, petite child body, school uniform, flat chest";
const scene = (withMan, nsfw = false) => ({
  nsfw, withMan,
  outfit: "LEFT woman: green hoodie, denim shorts; RIGHT woman: black dress",
  action: "LEFT woman: standing, hand on hip; RIGHT woman: sitting on the couch",
  place: "wooden cabin, daylight", extra: "blush, smile, black hair, purple eyes", tags: "",
});

test("every conversation duo scene keeps both women, both exact ages and the scene, within the Horde limit", () => {
  for (const duo of duos) {
    for (const withMan of [true, false]) {
      const full = "[[wide]] " + buildScene(duo, scene(withMan));
      assert.ok(full.length <= 2048, `${duo.id}: prompt too long (${full.length})`);
      const [pos] = full.split(" ### ");
      assert.ok(pos.includes("exactly two adult women"), `${duo.id}: two-women lock missing`);
      for (const [i, person] of duo.duo.entries()) {
        assert.ok(pos.includes(`exactly ${person.age} years old, on the ${i === 0 ? "left" : "right"}`), `${duo.id}: age of ${person.name} missing or on the wrong side`);
      }
      // Écart d'au moins 8 ans (hors jumelles et duos de la même famille) : la plus âgée liée à « mature female » en tête
      const [a0, a1] = duo.duo.map((p) => Number(p.age) || 0);
      if (!duo.duo_blood && !/jumelle/i.test(duo.duo_type || "") && Math.abs(a0 - a1) >= 8 && Math.max(a0, a1) >= 38) {
        assert.ok(/-haired mature female in her \d0s|\(mature female in her \d0s/.test(pos), `${duo.id}: older woman not bound as mature`);
      }
      assert.ok(pos.includes("green hoodie") && pos.includes("wooden cabin"), `${duo.id}: scene details lost`);
    }
  }
});

test("conversation prompt keeps twins identical and does not apply age contrast to them", () => {
  for (const duo of duos.filter((d) => /jumelle/i.test(d.duo_type || ""))) {
    const [pos] = buildScene(duo, scene(false)).split(" ### ");
    assert.ok(pos.includes("identical twins"), duo.id);
    assert.ok(!pos.includes("age difference"), duo.id);
  }
});

test("minor-appearance safeguards always lead the negative prompt and no youth wording reaches the positive", () => {
  for (const duo of duos) {
    for (const withMan of [true, false]) {
      const [pos, neg] = buildScene(duo, scene(withMan, true)).split(" ### ");
      assert.ok(neg && neg.startsWith(SAFE), `${duo.id}: safeguards missing from negative`);
      assert.ok(!/\b(?:young|youthful|younger|teen|girl|loli|child)\b/i.test(pos), `${duo.id}: youth wording in positive prompt`);
    }
  }
});

test("duo with the player physically present uses subjective first-person POV, not an external side-by-side shot", () => {
  for (const duo of duos) {
    const [pos] = buildScene(duo, scene(true)).split(" ### ");
    assert.ok(/\(pov:1\.[0-9]\)/.test(pos) && pos.includes("first-person view"), `${duo.id}: subjective POV missing`);
    assert.ok(pos.indexOf("(2women") < pos.indexOf("(pov:"), `${duo.id}: POV placed before the two women (draws a single partner)`);
    assert.ok(!/\b1man\b/.test(pos), `${duo.id}: full man requested`);
    assert.ok(!pos.includes("side by side"), `${duo.id}: forced side-by-side composition remains`);
  }
});

test("appearance invented by the scene tagger never overrides the duo's real looks", () => {
  for (const duo of duos) {
    const [pos] = buildScene(duo, scene(false)).split(" ### ");
    const realHair = JSON.stringify(duo.duo.map((p) => p.physique && p.physique.cheveux || "")).toLowerCase();
    if (!/noir/.test(realHair)) assert.ok(!/blush, smile, black hair/.test(pos), `${duo.id}: invented hair kept`);
  }
});
