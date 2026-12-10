import test from "node:test";
import assert from "node:assert/strict";
import {
  hasScenarioInitiativeAuthorization,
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

test("authorization stays restricted to the 40 tagged adult profiles", () => {
  assert.equal(hasScenarioInitiativeAuthorization(secretary), true);
  assert.equal(hasScenarioInitiativeAuthorization(colleague), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: undefined }), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, age: 17 }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, tags: [] }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_20" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: "amie" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "other_24" }), false);
});

test("explicit refusal takes priority over positive wording", () => {
  assert.equal(classifyPlayerSignal("Oui, mais arrête maintenant"), "refusal");
  assert.equal(classifyPlayerSignal("Je ne veux pas continuer"), "refusal");
  assert.equal(classifyPlayerSignal("Ça va trop loin"), "refusal");
});

test("recognizes affirmative and reciprocal scene responses", () => {
  assert.equal(classifyPlayerSignal("Hmm oui Camille"), "positive");
  assert.equal(classifyPlayerSignal("Je te serre contre moi"), "positive");
  assert.equal(classifyPlayerSignal("Je lui rends son baiser"), "positive");
  assert.equal(classifyPlayerSignal("Je souris"), "ambiguous");
});

test("ambiguous messages are not interpreted as consent", () => {
  assert.equal(classifyPlayerSignal("Oh Camille..."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je ne sais pas trop"), "ambiguous");
});

test("injects a turn-specific continuity directive only for eligible profiles", () => {
  const positive = buildContinuityDirective(secretary, [
    { role: "assistant", content: "Elle te sourit." },
    { role: "user", content: "Je te serre contre moi." },
  ]);
  assert.ok(positive.includes("BLOC DE CONTINUITÉ DE SCÈNE"));
  assert.ok(positive.includes("Dernier signal du joueur :"));
  const refusal = buildContinuityDirective(secretary, [
    { role: "user", content: "Arrête, je ne veux pas." },
  ]);
  assert.ok(refusal.includes("Dernier signal du joueur :"));
  assert.doesNotMatch(buildContinuityDirective({ id: "other", age: 30, tags: [] }, []), /BLOC DE CONTINUITÉ/);
});
