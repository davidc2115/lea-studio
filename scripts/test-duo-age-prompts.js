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
      assert.ok(pos.includes("exactly two women"), `${duo.id}: two-women lock missing`);
      for (const person of duo.duo) assert.ok(pos.includes(`exactly ${person.age} years old`), `${duo.id}: missing age of ${person.name}`);
      assert.ok(pos.includes("green hoodie") && pos.includes("wooden cabin"), `${duo.id}: scene details lost`);
    }
  }
});

test("family duo prompts allow non-sexual nudity but reject sexual acts and erotic framing", () => {
  const family = duos.filter((d) => d.duo_blood);
  assert.ok(family.length > 0, "family duos must exist");
  const nonSexualNudity = {
    nsfw: false, withMan: false,
    outfit: "LEFT woman: tasteful non-sexual topless artistic study; RIGHT woman: nude figure study",
    action: "both standing naturally, non-sexual classical figure-study pose",
    place: "bright artist studio, daylight",
    extra: "non-sexual artistic nudity, natural anatomy",
    tags: "nude, naked, topless, nipples",
  };
  const sexual = {
    nsfw: true, withMan: true,
    outfit: "LEFT woman: black lace lingerie; RIGHT woman: nude",
    action: "LEFT woman: doggystyle sex; RIGHT woman: topless and seductive",
    place: "bedroom, soft light",
    extra: "hentai, erotic, nipples",
    tags: "sexual, nsfw",
  };
  for (const duo of family) {
    const [artPos] = buildScene(duo, nonSexualNudity).split(" ### ");
    assert.ok(/nude|naked|topless/i.test(artPos), duo.id + ": non-sexual nudity was unexpectedly removed");
    assert.ok(artPos.includes("exactly two women"), duo.id + ": two-character composition was lost");
    const [safePos] = buildScene(duo, sexual).split(" ### ");
    assert.ok(safePos.includes("fully clothed everyday outfits"), duo.id + ": erotic outfit was not replaced");
    assert.ok(safePos.includes("friendly non-intimate interaction"), duo.id + ": sexual action was not replaced");
    assert.ok(!/\b(?:hentai|nsfw|doggystyle|sexual|erotic|seductive|lingerie)\b/i.test(safePos), duo.id + ": sexualized tags remain in positive prompt");
    for (const person of duo.duo) assert.ok(safePos.includes("exactly " + person.age + " years old"), duo.id + ": exact age was lost");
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

test("duo with the player in the scene uses first-person POV and never draws a full man", () => {
  for (const duo of duos) {
    const [pos] = buildScene(duo, scene(true)).split(" ### ");
    assert.ok(pos.includes("pov"), `${duo.id}: POV missing`);
    assert.ok(!/\b1man\b/.test(pos), `${duo.id}: full man requested`);
  }
});

test("appearance invented by the scene tagger never overrides the duo's real looks", () => {
  for (const duo of duos) {
    const [pos] = buildScene(duo, scene(false)).split(" ### ");
    const realHair = JSON.stringify(duo.duo.map((p) => p.physique && p.physique.cheveux || "")).toLowerCase();
    if (!/noir/.test(realHair)) assert.ok(!/blush, smile, black hair/.test(pos), `${duo.id}: invented hair kept`);
  }
});
