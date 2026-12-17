import test from "node:test";
import assert from "node:assert/strict";
import { DIALOGUE_COHERENCE_RULES } from "./dialogue-coherence.js";
import { buildSystem } from "./roleplay-prompt.js";

test("shared dialogue rules preserve actor, recipient, physical continuity and canon anatomy", () => {
  assert.match(DIALOGUE_COHERENCE_RULES, /ne permute jamais l'agent et le destinataire/);
  assert.match(DIALOGUE_COHERENCE_RULES, /CONTINUITÉ PHYSIQUE/);
  assert.match(DIALOGUE_COHERENCE_RULES, /N'invente aucune anatomie/);
  assert.match(DIALOGUE_COHERENCE_RULES, /ne décide pas de son consentement/);
  assert.match(DIALOGUE_COHERENCE_RULES, /trois dernières réponses/);
});

test("the shared rules are injected into the actual character system prompt", () => {
  const system = buildSystem(
    { id: "test", name: "Personnage", age: 30, personality: "Calme." },
    { messages: [], memories: [], summaries: [], relationship: {} },
    {},
    "",
    [{ role: "user", content: "Je lui parle." }]
  );
  assert.match(system, /COHÉRENCE FACTUELLE DU TOUR/);
  assert.match(system, /CONTINUITÉ PHYSIQUE/);
  assert.match(system, /ANATOMIE ET IDENTITÉ/);
});
