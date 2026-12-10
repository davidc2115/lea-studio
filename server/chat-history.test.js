import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
class MemoryStorage {
  constructor(entries = {}) { this.data = new Map(Object.entries(entries)); }
  get length() { return this.data.size; }
  key(index) { return [...this.data.keys()][index] ?? null; }
  getItem(key) { return this.data.has(key) ? this.data.get(key) : null; }
  setItem(key, value) { this.data.set(String(key), String(value)); }
  removeItem(key) { this.data.delete(key); }
}

function extractFunction(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, "function source markers must exist");
  return source.slice(start, end);
}

test("Nina Bertrand's archived s1 conversation remains visible even when the active chat is empty", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const source = extractFunction(app, "function readSavedChats() {", "\nfunction renderChatHistory()");
  const oldMessages = [
    { role: "assistant", content: "Le chauffage est en panne chez moi.", ts: 100 },
    { role: "user", content: "Je peux t'aider à trouver une solution.", ts: 200 },
  ];
  const storage = new MemoryStorage({
    "lea.chat.au_af_07": JSON.stringify({ messages: [], storyId: "s1" }),
    "lea.storydata.au_af_07.s1": JSON.stringify({ chat: JSON.stringify({ messages: oldMessages, storyId: "s1" }) }),
  });
  const context = {
    localStorage: storage,
    state: { character: { id: "au_af_07" }, chat: { messages: [] } },
    getChatStoryState: () => ({ active: "s1", list: [{ id: "s1", title: "Histoire 1" }] }),
    resolveCharacterForChat: (id) => id === "au_af_07" ? { id, name: "Nina Bertrand" } : null,
    mergeChatMessageLists: (a, b) => [...a, ...b.filter((m) => !a.some((x) => x.ts === m.ts && x.content === m.content))],
    Date,
  };
  vm.runInNewContext(source + "\nthis.readSavedChats = readSavedChats;", context);
  const entries = context.readSavedChats();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].id, "au_af_07");
  assert.equal(entries[0].character.name, "Nina Bertrand");
  assert.equal(entries[0].storyId, "s1");
  assert.equal(entries[0].archived, true);
  assert.equal(entries[0].messages.length, 2);
});

test("active and archived copies of the same story are merged rather than one hiding the other", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const source = extractFunction(app, "function readSavedChats() {", "\nfunction renderChatHistory()");
  const active = [{ role: "assistant", content: "Accueil", ts: 100 }];
  const archived = [
    { role: "assistant", content: "Accueil", ts: 100 },
    { role: "user", content: "Notre ancienne conversation.", ts: 200 },
  ];
  const storage = new MemoryStorage({
    "lea.chat.au_af_07": JSON.stringify({ messages: active, storyId: "s1" }),
    "lea.storydata.au_af_07.s1": JSON.stringify({ chat: JSON.stringify({ messages: archived, storyId: "s1" }) }),
  });
  const context = {
    localStorage: storage,
    state: { character: null, chat: { messages: [] } },
    getChatStoryState: () => ({ active: "s1", list: [{ id: "s1", title: "Histoire 1" }] }),
    resolveCharacterForChat: (id) => ({ id, name: "Nina Bertrand" }),
    mergeChatMessageLists: (a, b) => {
      const out = [];
      for (const m of [...a, ...b]) if (!out.some((x) => x.ts === m.ts && x.content === m.content)) out.push(m);
      return out;
    },
    Date,
  };
  vm.runInNewContext(source + "\nthis.readSavedChats = readSavedChats;", context);
  const entries = context.readSavedChats();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].archived, true);
  assert.equal(entries[0].messages.length, 2);
  assert.equal(entries[0].messages[1].content, "Notre ancienne conversation.");
});

test("an archive whose ID matches the active default story is restored without overwriting newer active messages", () => {
  const extras = readFileSync(resolve(root, "public/app-extras.js"), "utf8");
  const source = extractFunction(extras, "function switchStory(c, sid) {", "\nfunction newStory(c)");
  const storage = new MemoryStorage({
    "lea.storydata.au_af_07.s1": JSON.stringify({
      chat: JSON.stringify({ messages: [{ role: "assistant", content: "Nina, ancienne histoire", ts: 200 }], storyId: "s1" }),
      memory: null,
      bond: null,
    }),
    "lea.chat.au_af_07": JSON.stringify({ messages: [], storyId: "s1" }),
  });
  const storyState = { active: "s1", list: [{ id: "s1", title: "Histoire 1" }] };
  let reopened = false;
  const context = {
    localStorage: storage,
    storiesOf: () => storyState,
    xLoad: (key, fallback) => {
      try { return JSON.parse(storage.getItem(key) || "null") ?? fallback; } catch { return fallback; }
    },
    xSave: (key, value) => { storage.setItem(key, JSON.stringify(value)); return true; },
    restoreStory: (id, sid) => {
      const archived = context.xLoad("lea.storydata." + id + "." + sid, null);
      if (!archived) return false;
      storage.setItem("lea.chat." + id, archived.chat);
      return true;
    },
    saveStories: () => true,
    toast: () => {},
    cancelSpontFor: () => {},
    reopenChat: () => { reopened = true; },
    archiveActiveStory: () => true,
    Date,
  };
  vm.runInNewContext(source + "\nthis.switchStory = switchStory;", context);
  const restored = context.switchStory({ id: "au_af_07" }, "s1");
  assert.equal(restored, true);
  const chat = JSON.parse(storage.getItem("lea.chat.au_af_07"));
  assert.equal(chat.messages[0].content, "Nina, ancienne histoire");
  assert.ok(storage.getItem("lea.storydata.au_af_07.s1"),
    "the original archived conversation remains as a recovery copy");
  const backup = JSON.parse(storage.getItem("lea.storydata.au_af_07.s1"));
  assert.equal(JSON.parse(backup.chat).messages[0].content, "Nina, ancienne histoire");
  assert.equal(reopened, true);
});

test("opening a saved archived character conversation does not skip restoration when its story ID matches the active ID", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const start = app.indexOf("function openCharacter(id, view)");
  const end = app.indexOf("\n  }", start);
  assert.ok(start >= 0 && end > start);
  const body = app.slice(start, end);
  assert.match(body, /latestSaved\.archived/);
  assert.match(body, /switchStory\(selected, String\(latestSaved\.storyId\)\)/);
  assert.match(body, /if \(state\.view !== "chat"\) showView\(view\)/);
});
