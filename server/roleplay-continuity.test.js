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

test("authorization is restricted to the 40 tagged adult profiles", () => {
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

test("explicit refusal takes priority over positive wording", () => {
  assert.equal(classifyPlayerSignal("Oui, mais arrête maintenant"), "refusal");
  assert.equal(classifyPlayerSignal("Je ne veux pas continuer"), "refusal");
  assert.equal(classifyPlayerSignal("Ça va trop loin"), "refusal");
  assert.equal(classifyPlayerSignal("Ne continue pas."), "refusal");
});

test("recognizes affirmative and reciprocal scene responses", () => {
  assert.equal(classifyPlayerSignal("Hmm oui Camille"), "positive");
  assert.equal(classifyPlayerSignal("Je te serre contre moi"), "positive");
  assert.equal(classifyPlayerSignal("Je lui rends son baiser"), "positive");
  assert.equal(classifyPlayerSignal("Hmmm Alicia, comment ne pas apprécier"), "positive");
  assert.equal(classifyPlayerSignal("Ça me plaît, continue"), "positive");
  assert.equal(classifyPlayerSignal("Je passe ma main sur tes hanches et te dis tout près de moi : continue, j'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("J'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("Je n'aime pas ça."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je souris"), "ambiguous");
  assert.equal(classifyPlayerSignal("Tu peux m'aider à me détendre en déboutonnant mon pantalon ?"), "positive");
  assert.equal(classifyPlayerSignal("J'aimerais que tu déboutonnes mon pantalon"), "positive");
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
  const compliment = buildContinuityDirective(secretary, [{ role: "user", content: "Hmmm Alicia, comment ne pas apprécier" }]);
  assert.ok(compliment.includes("RÉACTION FAVORABLE"));
  assert.ok(compliment.includes("ne retire pas ton initiative"));
  assert.ok(compliment.includes("ne cherche pas la porte"));
  assert.ok(compliment.includes("poursuis la même scène"));
  const refusal = buildContinuityDirective(secretary, [
    { role: "user", content: "Arrête, je ne veux pas." },
  ]);
  assert.ok(refusal.includes("Dernier signal du joueur :"));
  assert.doesNotMatch(buildContinuityDirective({ id: "other", age: 30, tags: [] }, []), /BLOC DE CONTINUITÉ/);
});

test("explicit requests are acted on directly and only for the requested gesture", () => {
  const directive = buildContinuityDirective(secretary, [
    { role: "user", content: "Tu peux m'aider à me détendre en déboutonnant mon pantalon ?" },
  ]);
  assert.ok(directive.includes("DEMANDE EXPLICITE"));
  assert.ok(directive.includes("geste-là uniquement"));
  assert.ok(directive.includes("N’utilise pas") || directive.includes("N'utilise pas"));
});

test("neutral replies do not make an already proactive character hand initiative back", () => {
  const directive = buildContinuityDirective(secretary, [
    { role: "user", content: "Je souris." },
  ]);
  assert.ok(directive.includes("ne suspends pas la scène"));
  assert.ok(directive.includes("ne rends pas automatiquement l'initiative au joueur"));
  assert.ok(directive.includes("Pour toute nouvelle étape intime distincte, attends un signal clair."));
});
