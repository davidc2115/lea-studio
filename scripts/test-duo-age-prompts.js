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

test("conversation scene prompts preserve both exact ages and visual age cues", () => {
  const sceneStart = api.indexOf("  function buildAnimeScenePrompt(");
  const sceneEnd = api.indexOf("  window.leaAnimeScene", sceneStart);
  assert.ok(sceneStart >= 0 && sceneEnd > sceneStart, "conversation scene prompt builder must remain present");
  const sceneWindow = { leaIsDuo: (d) => !!(d && Array.isArray(d.duo) && d.duo.length === 2) };
  const ageStart = api.indexOf("  function duoSceneIdentityBlock(");
  const ageEnd = api.indexOf("  function duoGirlPhrase(", ageStart);
  assert.ok(ageStart >= 0 && ageEnd > ageStart, "real age visual helper must remain present");
  const sceneContext = {
    window: sceneWindow,
    localStorage: { getItem: () => "" },
    normalizeAnimeAdultTags: (s) => String(s || ""),
    animeTraitTags: () => "adult woman",
    duoAnimeTags: window.leaDuoAnimeTags
  };
  vm.runInNewContext(api.slice(ageStart, ageEnd), sceneContext);
  vm.runInNewContext(api.slice(sceneStart, sceneEnd) + "\nwindow.build = buildAnimeScenePrompt;", sceneContext);
  const cases = duos;
  assert.ok(cases.length > 0, "different-age duos must exist");
  for (const duo of cases) {
    const prompt = sceneWindow.build(duo, { tags: "both women visible", outfit: "casual clothes", action: "standing together", place: "indoors", extra: "", withMan: false });
    const bounded = ("[[wide]] " + prompt).slice(0, 2048);
    for (const person of duo.duo) {
      assert.ok(bounded.includes("exactly " + person.age), duo.id + ": final conversation prompt lost " + person.name + "'s age");
    }
    assert.ok(bounded.indexOf("TWO DISTINCT ADULT CHARACTER IDENTITIES") >= 0 && bounded.indexOf("TWO DISTINCT ADULT CHARACTER IDENTITIES") < 500, duo.id + ": age block must stay near the beginning of the bounded final prompt");
    const gap = Math.abs(Number(duo.duo[0].age) - Number(duo.duo[1].age));
    if (gap < 4 && !/jumelle/i.test(duo.duo_type || "")) assert.ok(bounded.includes("keep their apparent ages close"), duo.id + ": near-age duo must not receive exaggerated visual age contrast");
    if (gap >= 4 && !/jumelle/i.test(duo.duo_type || "")) assert.ok(bounded.includes("visibly older and more mature") || bounded.includes("clearly perceptible difference in adult facial maturity"), duo.id + ": larger age gap needs a maturity cue");
    if (gap >= 15 && !/jumelle/i.test(duo.duo_type || "")) assert.ok(/woman is visibly older and more mature/.test(bounded), duo.id + ": large age gap needs explicit older/younger ordering");
  }
});

test("conversation prompt keeps twins identical and does not apply age contrast to them", () => {
  const twins = duos.filter((d) => /jumelle/i.test(d.duo_type || ""));
  assert.ok(twins.length > 0);
  for (const duo of twins) {
    const prompt = window.leaDuoAnimeTags(duo);
    assert.ok(prompt.includes("identical twins") && prompt.includes("same face") && prompt.includes("same age"), duo.id);
    assert.equal(Number(duo.duo[0].age), Number(duo.duo[1].age), duo.id);
  }
});

test("Ines 49 and Elsa 26 receive unmistakably different adult face descriptions", () => {
  const duo = duos.find((d) => d.id === "duo_mere_fille_03");
  assert.ok(duo, "Inès & Elsa test duo must exist");
  assert.equal(Number(duo.duo[0].age), 49);
  assert.equal(Number(duo.duo[1].age), 26);
  const finalSceneContext = { window: { leaIsDuo: (d) => !!(d && Array.isArray(d.duo) && d.duo.length === 2) } };
  const ageStart = api.indexOf("  function duoAgeVisualBlock(");
  const ageEnd = api.indexOf("  function duoGirlPhrase(", ageStart);
  vm.runInNewContext(api.slice(ageStart, ageEnd) + "\nwindow.ageBlock = duoAgeVisualBlock;", finalSceneContext);
  const ageBlock = finalSceneContext.window.ageBlock(duo);
  assert.ok(ageBlock.includes("LEFT woman Inès Martin, exactly 49 years old"));
  assert.ok(ageBlock.includes("fine forehead lines"));
  assert.ok(ageBlock.includes("visible nasolabial folds"));
  assert.ok(ageBlock.includes("RIGHT woman Elsa Martin, exactly 26 years old"));
  assert.ok(ageBlock.includes("youthful adult face"));
  assert.ok(ageBlock.includes("strong visible difference in facial maturity") && ageBlock.includes("unmistakably the older adult woman") && ageBlock.includes("middle-aged adult woman in her late forties or early fifties"));
  const tagPrompt = window.leaDuoAnimeTags(duo);
  assert.ok(tagPrompt.includes("oval face"), "Inès face shape must be passed to the manga model");
  assert.ok(tagPrompt.includes("diamond-shaped face with high cheekbones"), "Elsa face shape must be passed to the manga model");
  assert.ok(!tagPrompt.includes("milf"), "duo prompt must not rely on sexualized age labels");
  const sceneStart = api.indexOf("  function buildAnimeScenePrompt(");
  const sceneEnd = api.indexOf("  window.leaAnimeScene", sceneStart);
  const finalPromptContext = {
    window: { leaIsDuo: (d) => !!(d && Array.isArray(d.duo) && d.duo.length === 2) },
    localStorage: { getItem: () => "" },
    normalizeAnimeAdultTags: (s) => String(s || ""),
    animeTraitTags: () => "adult woman",
    duoAnimeTags: window.leaDuoAnimeTags
  };
  vm.runInNewContext(api.slice(ageStart, ageEnd), finalPromptContext);
  vm.runInNewContext(api.slice(sceneStart, sceneEnd) + "\nwindow.build = buildAnimeScenePrompt;", finalPromptContext);
  const finalPrompt = ("[[wide]] " + finalPromptContext.window.build(duo, {
    tags: "both women visible", outfit: "casual clothes", action: "standing together",
    place: "indoors", extra: "", withMan: false
  })).slice(0, 2048);
  assert.ok(finalPrompt.includes("fine forehead expression lines"), "final Horde prompt must retain the older woman's visible age cues");
  assert.ok(finalPrompt.includes("younger adult face"), "final Horde prompt must retain the younger adult woman's contrasting face cues");
});


test("conversation duo POV appears only for explicit intimate scenes", () => {
  const sceneStart = api.indexOf("  function buildAnimeScenePrompt(");
  const sceneEnd = api.indexOf("  window.leaAnimeScene", sceneStart);
  const identityStart = api.indexOf("  function duoSceneIdentityBlock(");
  const identityEnd = api.indexOf("  function duoAgeVisualBlock(", identityStart);
  assert.ok(sceneStart >= 0 && sceneEnd > sceneStart);
  assert.ok(identityStart >= 0 && identityEnd > identityStart);
  const ctx = {
    window: { leaIsDuo: (d) => !!(d && Array.isArray(d.duo) && d.duo.length === 2) },
    localStorage: { getItem: () => "" },
    normalizeAnimeAdultTags: (s) => String(s || ""),
    animeTraitTags: () => "adult woman"
  };
  vm.runInNewContext(api.slice(identityStart, identityEnd), ctx);
  vm.runInNewContext(api.slice(sceneStart, sceneEnd) + "\nwindow.build = buildAnimeScenePrompt;", ctx);
  const duo = duos.find((d) => !/jumelle/i.test(d.duo_type || "") && Math.abs(Number(d.duo[0].age) - Number(d.duo[1].age)) >= 15);
  assert.ok(duo, "a large-age-gap duo must exist");
  const common = {
    tags: "two adult women",
    outfit: "left woman in a dress, right woman in a blouse",
    place: "indoors", extra: ""
  };
  const ordinary = ("[[wide]] " + ctx.window.build(duo, {
    ...common, nsfw: false, withMan: true,
    action: "both women standing together and smiling at the viewer"
  })).slice(0, 2048);
  const ordinaryPositive = ordinary.split(" ### ")[0];
  const ordinaryNegative = ordinary.split(" ### ")[1] || "";
  assert.ok(ordinaryPositive.includes("non-explicit scene"));
  assert.ok(ordinaryPositive.includes("no viewer body and no visible man"));
  assert.ok(!ordinaryPositive.includes("first-person POV from the viewer"));
  assert.ok(/viewer's hands/.test(ordinaryNegative), "ordinary scene excludes viewer body parts");

  const explicit = ("[[wide]] " + ctx.window.build(duo, {
    ...common, nsfw: true, withMan: true,
    action: "explicit sexual intercourse, both women interacting intimately with the viewer"
  })).slice(0, 2048);
  const explicitPositive = explicit.split(" ### ")[0];
  const explicitNegative = explicit.split(" ### ")[1] || "";
  assert.ok(explicitPositive.includes("first-person POV from the viewer"));
  assert.ok(explicitPositive.includes("only relevant parts of the viewer may enter the frame in first-person perspective"));
  assert.ok(explicitPositive.includes("exactly two adult women in frame"));
  assert.ok(!/visible man|male head|male torso/i.test(explicitPositive));
  assert.ok(/male face or head/.test(explicitPositive));
  assert.ok(/full male body/.test(explicitNegative));
  assert.ok(/third character/.test(explicitNegative));
});


test("duo conversation prompt locks two separate women and keeps left/right scene details", () => {
  assert.ok(api.includes("exactly 2 adult women, two separate female characters"));
  assert.ok(api.includes("LEFT woman fully present, RIGHT woman fully present"));
  assert.ok(api.includes("cropped second woman, missing second woman"));
  assert.ok(api.includes("two separately specified outfits"));
  assert.ok(api.includes("two separately specified poses and actions"));
  assert.ok(api.includes("LEFT woman: ...; RIGHT woman: ..."));
  assert.ok(api.includes("const splitDuoPair = (value, fallbackText) =>"));
});

// Ensure CI revalidates the final prompt-order and assertion corrections.
