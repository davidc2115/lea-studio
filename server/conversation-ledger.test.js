import test from "node:test";
import assert from "node:assert/strict";
import { updateConversationLedger, buildConversationLedgerBlock } from "./conversation-ledger.js";
import { buildSystem } from "./roleplay-prompt.js";

const lana = {
  id: "lana_tessier_test",
  name: "Lana Tessier",
  age: 31,
  role_hint: "belle-soeur",
  scenario: "Lana a envoyé une photo par erreur.",
  personality: "Curieuse, taquine et joueuse.",
  temperament: "Curieuse et provocatrice, avec un humour ironique.",
  reactions: "Elle garde le fil des échanges et ne se contredit pas sans raison.",
};

test("Lana dialogue keeps the photo sender, promise and chronological order", () => {
  const chat = { messages: [] };
  const messages = [
    { role: "assistant", content: "Je t'ai envoyé cette photo par erreur.", ts: 1 },
    { role: "user", content: "Je ne l'ai pas effacée, un cadeau pareil se conserve précieusement.", ts: 2 },
    { role: "assistant", content: "Tu es vraiment un homme dangereux, David.", ts: 3 },
    { role: "user", content: "Ça peut rester notre petit secret.", ts: 4 },
    { role: "assistant", content: "Je t'enverrai un nouveau message…", ts: 5 },
    { role: "user", content: "Alors j'attendrai avec impatience.", ts: 6 },
  ];
  updateConversationLedger(chat, messages, lana);
  const block = buildConversationLedgerBlock(chat);
  assert.match(block, /Je t'ai envoyé cette photo par erreur/);
  assert.match(block, /Je t'enverrai un nouveau message/);
  assert.match(block, /ENGAGEMENTS EN ATTENTE/);
  assert.match(block, /Une promesse n'est pas un événement accompli/);
  assert.ok(chat.conversationLedger.events.findIndex((e) => e.text.includes("envoyé cette photo")) <
    chat.conversationLedger.events.findIndex((e) => e.text.includes("attendrai")));
});

test("an announced message remains pending until the character actually sends it", () => {
  const chat = {};
  updateConversationLedger(chat, [
    { role: "assistant", content: "Je t'enverrai un nouveau message demain.", ts: 10 },
    { role: "user", content: "Je vais attendre.", ts: 11 },
  ], lana);
  assert.equal(chat.conversationLedger.promises.filter((p) => p.status === "pending").length, 1);
  updateConversationLedger(chat, [
    { role: "assistant", content: "Je t'enverrai un nouveau message demain.", ts: 10 },
    { role: "user", content: "Je vais attendre.", ts: 11 },
    { role: "assistant", content: "Je viens de t'envoyer le message promis.", ts: 12 },
  ], lana);
  assert.equal(chat.conversationLedger.promises[0].status, "fulfilled");
});

test("the continuity ledger is injected into the actual character system prompt", () => {
  const chat = { messages: [] };
  updateConversationLedger(chat, [
    { role: "assistant", content: "Lana pose son téléphone sur la table.", ts: 1 },
    { role: "user", content: "Je lui demande si elle m'écrira.", ts: 2 },
    { role: "assistant", content: "Je t'écrirai ce soir.", ts: 3 },
  ], lana);
  const system = buildSystem(lana, chat, {}, "", chat.messages);
  assert.match(system, /REGISTRE DE CONTINUITÉ/);
  assert.match(system, /ENGAGEMENTS EN ATTENTE/);
  assert.match(system, /Tempérament propre: Curieuse et provocatrice/);
});

test("event ledger is scoped to the current chat and bounded in size", () => {
  const chatA = {};
  const chatB = {};
  updateConversationLedger(chatA, [{ role: "user", content: "Je suis à la maison.", ts: 1 }], lana);
  updateConversationLedger(chatB, [{ role: "user", content: "Je suis au travail.", ts: 1 }], { ...lana, id: "other", name: "Autre" });
  assert.doesNotMatch(buildConversationLedgerBlock(chatB), /à la maison/);
  const many = Array.from({ length: 80 }, (_, i) => ({ role: i % 2 ? "user" : "assistant", content: "Échange " + i, ts: i + 1 }));
  updateConversationLedger(chatA, many, lana);
  assert.ok(chatA.conversationLedger.events.length <= 48);
});
