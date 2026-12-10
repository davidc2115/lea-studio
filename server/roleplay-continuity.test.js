import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
import {
  hasScenarioInitiativeAuthorization,
  hasInitiativeContinuityProfile,
  classifyPlayerSignal,
  buildContinuityDirective,
} from "./roleplay-continuity.js";

const secretary = {
  id: "married_secretaire_24",
  role_hint: "secretaire",
  age: 24,
  tags: ["autorisation_initiatives_flirt_scenario"],
};
const colleague = {
  id: "married_collegue_12",
  role_hint: "collegue",
  age: 27,
  tags: ["autorisation_initiatives_flirt_scenario"],
};
const nina = {
  id: "au_af_07",
  name: "Nina Bertrand",
  age: 20,
  tags: ["flirt", "coquine assumée", "audacieuse"],
  greeting: "Elle vient s'asseoir tout près de toi.",
  personality: "Si tu t'approches : accueille avec un grand sourire et en redemande.",
};

test("special initiative authorization stays restricted to the 40 tagged adult profiles", () => {
  assert.equal(hasScenarioInitiativeAuthorization(secretary), true);
  assert.equal(hasScenarioInitiativeAuthorization(colleague), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: undefined }), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, age: 17 }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, tags: [] }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_20" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_01" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_40" }), true);
  for (let n = 21; n <= 40; n++) {
    const id = "married_secretaire_" + String(n).padStart(2, "0");
    assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id }), true, id);
  }
  for (let n = 1; n <= 20; n++) {
    const id = "married_collegue_" + String(n).padStart(2, "0");
    assert.equal(hasScenarioInitiativeAuthorization({ ...colleague, id }), true, id);
  }
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: "amie" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "other_24" }), false);
});

test("positive physical response is recognized", () => {
  assert.equal(classifyPlayerSignal("Je passe ma main sur tes hanches, continue, j'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("Hmm oui Camille"), "positive");
  assert.equal(classifyPlayerSignal("Je lui rends son baiser"), "positive");
  assert.equal(classifyPlayerSignal("J'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("Tu peux m'aider à me détendre ?"), "positive");
});

test("explicit refusal takes priority over positive wording", () => {
  assert.equal(classifyPlayerSignal("Oui, mais arrête maintenant"), "refusal");
  assert.equal(classifyPlayerSignal("Je ne veux pas continuer"), "refusal");
  assert.equal(classifyPlayerSignal("Ça va trop loin"), "refusal");
  assert.equal(classifyPlayerSignal("Ne continue pas."), "refusal");
});

test("surprise or a neutral response is not consent or refusal", () => {
  assert.equal(classifyPlayerSignal("Oh Camille..."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je souris."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je ne sais pas trop"), "ambiguous");
});

test("Nina Bertrand receives continuity without special intimate initiative authorization", () => {
  assert.equal(hasInitiativeContinuityProfile(nina), true);
  assert.equal(hasScenarioInitiativeAuthorization(nina), false);
  const directive = buildContinuityDirective(nina, [{ role: "user", content: "Oui, j'aime beaucoup." }]);
  assert.match(directive, /poursuis la même scène/i);
  assert.match(directive, /n'accorde aucune autorisation/i);
  assert.match(directive, /ne deviens pas soudainement timide ou distante/i);
});

test("all 110 audacious catalogue characters receive scene continuity", () => {
  const window = {};
  vm.runInNewContext(
    readFileSync(new URL("../public/characters-audacieuses.js", import.meta.url), "utf8"),
    { window }
  );
  const cast = window.LEA_CAST_AUDACIEUSES;
  assert.equal(cast.length, 110);
  assert.ok(cast.every((character) => hasInitiativeContinuityProfile(character)));
  const ninaBertrand = cast.find((character) => character.name === "Nina Bertrand" && character.id === "au_af_07");
  assert.ok(ninaBertrand);
  assert.equal(ninaBertrand.title, "La panne de chauffage");
});

test("all adult married profiles with canonical attraction receive continuity", () => {
  const reserved = {
    id: "married_amie_07",
    age: 37,
    tags: ["attirance pour le joueur"],
    secret_affair: "Elle est tombée amoureuse de toi mais reste réservée.",
    personality: "Elle hésite à se dévoiler.",
  };
  assert.equal(hasInitiativeContinuityProfile(reserved), true);
  const directive = buildContinuityDirective(reserved, [{ role: "user", content: "J'aime beaucoup ta présence." }]);
  assert.match(directive, /RÉACTION FAVORABLE/);
  assert.match(directive, /n'accorde aucune autorisation/i);
});

test("the 40 professional profiles retain their bounded authorization and respect refusal", () => {
  const directive = buildContinuityDirective(secretary, [
    { role: "user", content: "Je te serre contre moi." },
  ]);
  assert.match(directive, /BLOC DE CONTINUITÉ DE SCÈNE/);
  assert.match(directive, /RÉACTION FAVORABLE/);
  assert.match(directive, /ne retire pas ton initiative/);

  const refusal = buildContinuityDirective(secretary, [
    { role: "user", content: "Arrête, je ne veux pas." },
  ]);
  assert.match(refusal, /REFUS \/ LIMITE/);
});

test("non-eligible characters do not receive initiative continuity", () => {
  assert.equal(hasInitiativeContinuityProfile({ id: "ordinary", age: 30, tags: ["timide"] }), false);
  assert.equal(buildContinuityDirective({ id: "ordinary", age: 30, tags: ["timide"] }, []), "");
});


test("discover filter exposes all 110 audacious catalogue characters, not only the 40 initiative-authorized profiles", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const match = app.match(/function isAudaciousProfile\(c\) \{[\s\S]*?\n    \}/);
  assert.ok(match, "isAudaciousProfile must exist in the Web catalogue view");
  const window = {};
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-audacieuses.js"), "utf8"), { window });
  const context = {
    window,
    normText: (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(),
  };
  vm.runInNewContext(match[0] + "\nthis.isAudaciousProfile = isAudaciousProfile;", context);
  const audacious = window.LEA_CAST_AUDACIEUSES;
  assert.equal(audacious.length, 110);
  assert.equal(audacious.filter((character) => context.isAudaciousProfile(character)).length, 110);
  assert.equal(context.isAudaciousProfile({ id: "married_collegue_01", age: 30, tags: ["autorisation_initiatives_flirt_scenario"] }), false);
  assert.equal(context.isAudaciousProfile({ id: "minor", age: 17, tags: ["audacieuse"] }), false);
});

test("opening a character from discovery prefers their most recent saved conversation", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const start = app.indexOf("function openCharacter(id, view)");
  assert.ok(start >= 0);
  const end = app.indexOf("\n  }", start);
  const body = app.slice(start, end);
  assert.match(body, /readSavedChats\(\)/);
  assert.match(body, /latestSaved/);
  assert.match(body, /switchStory\(selected, String\(latestSaved\.storyId\)\)/);
});
