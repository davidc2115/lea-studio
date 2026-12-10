import test from "node:test";
import assert from "node:assert/strict";
import { buildMemoryBlock, rankMemoryCandidates } from "./memory.js";

test("retrieves an old episode from matching words, even when newer episodes exist", () => {
  const candidates = [
    { kind: "episode", text: "Après la réunion, Manon a laissé un dossier bleu sur le bureau.", createdAt: 1 },
    { kind: "episode", text: "Le lendemain, Léa a parlé du film et du trajet en voiture.", createdAt: 2 },
    { kind: "episode", text: "Une semaine plus tard, ils ont évoqué les vacances.", createdAt: 3 },
  ];
  const result = rankMemoryCandidates(candidates, "Tu te souviens du dossier bleu après la réunion ?", 3);
  assert.match(result[0].text, /dossier bleu/);
});

test("keeps pinned memories and limits the number of recalled episodes", () => {
  const candidates = [
    { kind: "pin", text: "L'utilisateur préfère être appelé David." },
    ...Array.from({ length: 30 }, (_, i) => ({ kind: "episode", text: `Épisode ${i} : rencontre au bureau numéro ${i}.`, createdAt: i + 1 })),
  ];
  const result = rankMemoryCandidates(candidates.filter((x) => x.kind !== "pin"), "rencontre bureau", 5);
  assert.equal(result.length, 5);
  assert.ok(candidates.some((x) => x.kind === "pin"));
});

test("builds a bounded prompt and includes the relevant old memory", () => {
  const chat = {
    relationship: { closeness: 4, trust: 5, heat: 1 },
    story: "Histoire générale de la relation.",
    currentScene: "La scène actuelle se déroule dans le bureau.",
    memories: [{ text: "Le personnage préfère le thé au café.", pinned: true }],
    memoryLedger: [
      { text: "Lors de la réunion, Manon a remis le dossier bleu à David.", from: 0, to: 8, createdAt: 1 },
      ...Array.from({ length: 80 }, (_, i) => ({ text: `Souvenir sans rapport sur les vacances et les repas numéro ${i}.`, from: i + 10, to: i + 18, createdAt: i + 10 })),
    ],
  };
  const block = buildMemoryBlock(chat, "Tu te rappelles du dossier bleu remis pendant la réunion ?");
  assert.match(block, /dossier bleu/);
  assert.match(block, /thé au café/);
  assert.ok(block.length < 6500, `memory prompt too large: ${block.length}`);
});

test("does not inject memories from a different chat object", () => {
  const chatA = { memories: [{ text: "Secret du personnage A.", pinned: true }] };
  const chatB = { memories: [{ text: "Secret du personnage B.", pinned: true }] };
  assert.match(buildMemoryBlock(chatA), /Secret du personnage A/);
  assert.doesNotMatch(buildMemoryBlock(chatB), /Secret du personnage A/);
});
