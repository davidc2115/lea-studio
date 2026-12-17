import test from "node:test";
import assert from "node:assert/strict";
import { buildLatestTurnDirective, mergeConversationMessages } from "./conversation-state.js";
import { buildSystem } from "./roleplay-prompt.js";

test("merges a stale client snapshot without dropping the latest persisted assistant reply", () => {
  const persisted = [
    { role: "user", content: "Bonjour", ts: 1 },
    { role: "assistant", content: "Bonjour, comment vas-tu ?", ts: 2 },
  ];
  const staleClient = [
    { role: "user", content: "Bonjour", ts: 1 },
    { role: "user", content: "Je vais bien", ts: 3 },
  ];
  const merged = mergeConversationMessages(persisted, staleClient);
  assert.deepEqual(merged.map((message) => message.content), [
    "Bonjour", "Bonjour, comment vas-tu ?", "Je vais bien",
  ]);
});

test("deduplicates stable message and spontaneous-event identifiers", () => {
  const merged = mergeConversationMessages(
    [{ role: "assistant", id: "m1", content: "Salut", ts: 1 }],
    [
      { role: "assistant", id: "m1", content: "Salut", ts: 1 },
      { role: "assistant", spontId: "s1", content: "Tu es là ?", ts: 2 },
      { role: "assistant", spontId: "s1", content: "Tu es là ?", ts: 2 },
    ]
  );
  assert.equal(merged.length, 2);
});

test("a stale WebView snapshot cannot restore messages deleted by a chat clear", () => {
  const merged = mergeConversationMessages(
    [],
    [{ role: "user", content: "Ancien message", ts: 10 }],
    20
  );
  assert.deepEqual(merged, []);
});

test("direct questions receive an explicit-answer directive", () => {
  const directive = buildLatestTurnDirective([
    { role: "assistant", content: "Je t'ai envoyé une photo." },
    { role: "user", content: "Tu voulais vraiment me l'envoyer ?" },
  ]);
  assert.match(directive, /réponds explicitement à la question précise/i);
  assert.match(directive, /ne l'esquive pas par du flirt/i);
  assert.match(directive, /Garde le lieu, le moment et la distance/i);
});

test("ordinary statements do not receive a question-only directive", () => {
  assert.equal(buildLatestTurnDirective([{ role: "user", content: "Je souris." }]), "");
});

test("the real character system prompt gives direct questions priority", () => {
  const system = buildSystem(
    { id: "lana_test", name: "Lana Tessier", age: 25, scenario: "Une rencontre au domicile." },
    { memories: [], summaries: [], relationship: {} },
    {},
    "",
    [
      { role: "assistant", content: "Je t'ai envoyé une photo." },
      { role: "user", content: "Tu voulais vraiment me l'envoyer ?" },
    ]
  );
  assert.match(system, /PRIORITÉ DU DERNIER TOUR — QUESTION À RÉSOUDRE/);
  assert.match(system, /ne l'esquive pas par du flirt/);
});

test("keeps image-only spontaneous events when histories are merged", () => {
  const merged = mergeConversationMessages([], [
    { role: "assistant", spontId: "image-1", content: "", image: "gallery:scene-1", ts: 5 },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].image, "gallery:scene-1");
});

test("a spontaneous turn does not reuse an older direct question as its focus", () => {
  const directive = buildLatestTurnDirective(
    [{ role: "user", content: "Tu voulais vraiment me l'envoyer ?" }],
    { surprise: true }
  );
  assert.equal(directive, "");
});
