import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hasInitiativeContinuityProfile, hasScenarioInitiativeAuthorization, buildContinuityDirective } from "./roleplay-continuity.js";

const source = readFileSync(new URL("../public/characters-married.js", import.meta.url), "utf8");
const cast = JSON.parse(source.slice(source.indexOf("=") + 1).trim().replace(/;\s*$/, ""));
const isScoped40 = (character) =>
  /^married_(?:collegue_(?:0[1-9]|1[0-9]|20)|secretaire_(?:2[1-9]|3[0-9]|40))$/.test(character.id);
const revised = cast.filter((character) => !isScoped40(character));

test("married cast has stable, unique IDs and adult ages", () => {
  assert.equal(cast.length, 300);
  assert.equal(new Set(cast.map((character) => character.id)).size, cast.length);
  assert.ok(cast.every((character) => Number(character.age) >= 18));
});

test("the 40 secretary/colleague continuity profiles remain separately scoped", () => {
  assert.equal(cast.filter(isScoped40).length, 40);
  assert.ok(cast.filter(isScoped40).every((character) =>
    Array.isArray(character.tags) &&
    character.tags.includes("autorisation_initiatives_flirt_scenario")
  ));
});

test("all 300 attraction profiles receive scene continuity, but only 40 receive special initiative authorization", () => {
  assert.ok(cast.every((character) => hasInitiativeContinuityProfile(character)));
  assert.equal(cast.filter((character) => hasScenarioInitiativeAuthorization(character)).length, 40);
  assert.equal(revised.filter((character) => hasScenarioInitiativeAuthorization(character)).length, 0);
});

test("all other 260 profiles use one concise scenario directive, not duplicated confiding rules", () => {
  assert.equal(revised.length, 260);
  for (const character of revised) {
    assert.match(character.system_extra, /Continuité du scénario :/);
    assert.doesNotMatch(character.system_extra, /Initiative et cohérence de la scène :|Cohérence de rôle et initiative :|Consigne de cohérence :|Consigne narrative :/);
    assert.doesNotMatch(character.system_extra, /ne transforme pas automatiquement la conversation en séduction/i);
    assert.match(character.system_extra, /respecte immédiatement tout refus ou inconfort/i);
  }
});

test("the 240 formerly generic greetings now open on the character's scenario", () => {
  const formerlyGeneric = revised.filter((character) =>
    character.greeting.includes("J’avais envie de te parler. Tu as quelques minutes ?")
  );
  assert.equal(formerlyGeneric.length, 0);
  assert.equal(revised.filter((character) => character.greeting.includes("« ")).length, 260);
});

test("all 20 added secretaries keep their own name, age, spouse and professional appearance", () => {
  const secretaries = cast.filter((character) => /^married_secretaire_(2[1-9]|3[0-9]|40)$/.test(character.id));
  assert.equal(secretaries.length, 20);
  for (const character of secretaries) {
    const subject = String(character.appearance || "").match(/Sujet\\s*:\\s*([^,\\n]+),\\s*(\\d+)\\s*ans/i);
    assert.ok(subject, character.id + ": missing appearance identity");
    assert.equal(subject[1].trim(), character.name, character.id + ": appearance name mismatch");
    assert.equal(Number(subject[2]), Number(character.age), character.id + ": appearance age mismatch");
    assert.match(String(character.looks_en || ""), new RegExp("adult woman, " + character.age + " years old"), character.id + ": image identity age mismatch");
    const spouse = String(character.scenario || "").match(/Conjoint\\s*:\\s*([^\\n]+)/i);
    assert.ok(spouse, character.id + ": missing scenario spouse");
    assert.equal(spouse[1].trim(), character.spouse_name, character.id + ": scenario spouse mismatch");
    assert.match(String(character.appearance || ""), /secrétaire personnelle|tenue professionnelle soignée/i, character.id + ": professional appearance mismatch");
  }
});

test("web and Android character catalogues stay byte-for-byte synchronized", () => {
  const android = readFileSync(new URL("../android/app/src/main/assets/www/characters-married.js", import.meta.url), "utf8");
  assert.equal(android, source);
});


test("Louna Perrin has one consistent identity and keeps professional tasks inside the established scene", () => {
  const louna = cast.find((character) => character.id === "married_secretaire_38");
  assert.ok(louna);
  assert.equal(louna.name, "Louna Perrin");
  assert.equal(louna.age, 25);
  assert.match(louna.title, /La présentation derrière ton fauteuil/);
  assert.match(louna.scenario, /Scénario : La présentation derrière ton fauteuil/);
  assert.match(louna.scenario, /Conjoint : François/);
  assert.equal(louna.spouse_name, "François");
  assert.match(louna.system_extra, /mariée à François/);
  assert.match(louna.appearance, /Louna Perrin, 25 ans/);
  assert.doesNotMatch(louna.appearance + " " + louna.looks_en + " " + louna.prompt_cloudflare, /Mélanie Robert|54 ans/);
  assert.match(louna.reactions, /Question professionnelle pendant une scène complice/);
  const directive = buildContinuityDirective(louna, [
    { role: "user", content: "Tu ne perds pas ton temps, hein ?" },
  ]);
  assert.match(directive, /neutraliser la scène|pas annuler l'action/i);
  assert.match(directive, /traite le point demandé brièvement/i);
});
