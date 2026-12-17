import test from "node:test";
import assert from "node:assert/strict";
import { buildDialogueRequest } from "./dialogue-turn.js";

test("a spontaneous turn ends with a synthetic user instruction, not the character's own last reply", () => {
  const history = [
    { role: "assistant", content: "Je pose le dossier sur la table." },
    { role: "user", content: "Je souris." },
    { role: "assistant", content: "Je te rends ton sourire." },
  ];
  const request = buildDialogueRequest("system", history, { surprise: true });
  assert.equal(request.at(-1).role, "user");
  assert.match(request.at(-1).content, /NOUVEAU TOUR SPONTANÉ/);
  assert.match(request.at(-1).content, /Ne réponds pas à ton propre dernier message/);
  assert.equal(request.length, history.length + 2);
  assert.equal(history.length, 3, "the persisted conversation must remain unchanged");
  assert.equal(request.filter((message) => message.content.includes("NOUVEAU TOUR SPONTANÉ")).length, 1);
});

test("ordinary turns keep the original conversation without a synthetic instruction", () => {
  const history = [{ role: "user", content: "Bonjour." }, { role: "assistant", content: "Salut." }];
  const request = buildDialogueRequest("system", history);
  assert.deepEqual(request.map((message) => message.role), ["system", "user", "assistant"]);
  assert.ok(request.every((message) => !message.content.includes("NOUVEAU TOUR SPONTANÉ")));
});
