import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { generate, keyStatus, reloadPools } from "./providers.js";
import { loadCharacters, getChat, saveChat, loadSettings, saveSettings } from "./store.js";
import { buildMemoryBlock, maybeExtractMemory, recentWindow } from "./memory.js";
import { parseKeys } from "./keys.js";
import { buildSystem } from "./roleplay-prompt.js";
import { shouldRepairPositiveWithdrawal } from "./roleplay-continuity.js";
import { buildDialogueRequest } from "./dialogue-turn.js";
import { mergeConversationMessages } from "./conversation-state.js";
import { updateConversationLedger } from "./conversation-ledger.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const PORT = process.env.PORT || 3000;

const memoryJobs = new Map();
let activeChatGenerations = 0;

// Serialize turns per character so two quick messages cannot overwrite one another's replies.
const chatTurnQueues = new Map();
async function acquireChatTurn(characterId) {
  const id = String(characterId || "");
  const previous = chatTurnQueues.get(id) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const tail = previous.then(() => gate);
  chatTurnQueues.set(id, tail);
  await previous;
  return () => {
    release();
    if (chatTurnQueues.get(id) === tail) chatTurnQueues.delete(id);
  };
}
function scheduleMemoryExtraction(characterId, provider) {
  const id = String(characterId || "");
  if (!id || memoryJobs.has(id)) return;
  // Never compete with a live chat response; retry during the next idle window.
  if (activeChatGenerations > 0) {
    const timer = setTimeout(() => {
      memoryJobs.delete(id);
      scheduleMemoryExtraction(id, provider);
    }, 1800);
    memoryJobs.set(id, timer);
    return;
  }
  const initial = getChat(id);
  const meta = initial.memoryMeta || {};
  if ((initial.messages || []).length < 8 ||
      (initial.messages || []).length - (Number(meta.lastExtractedMessageCount) || 0) < 8) return;
  let extractionProgressed = false;
  const job = (async () => {
    const snapshot = getChat(id);
    const beforeCount = Number((snapshot.memoryMeta || {}).lastExtractedMessageCount) || 0;
    const extracted = await maybeExtractMemory(snapshot, provider);
    extractionProgressed = (Number((extracted.memoryMeta || {}).lastExtractedMessageCount) || 0) > beforeCount;
    const latest = getChat(id);
    // Merge only memory fields so a concurrent user turn can never be overwritten.
    for (const key of ["relationship", "wardrobe", "story", "currentScene", "relationshipSummary", "openThreads", "promises", "memoryMeta", "memoryLedger", "summaries"]) {
      if (Object.prototype.hasOwnProperty.call(extracted, key)) latest[key] = extracted[key];
    }
    // Preserve pins or edits made while the background extractor was running.
    const combinedMemories = new Map();
    for (const item of [...(latest.memories || []), ...(extracted.memories || [])]) {
      if (!item || !item.text) continue;
      const normalized = String(item.text).toLocaleLowerCase("fr").replace(/[\s.,;:!?]+/g, " ").trim();
      const previous = combinedMemories.get(normalized);
      combinedMemories.set(normalized, previous
        ? { ...item, ...previous, pinned: !!(previous.pinned || item.pinned) }
        : item);
    }
    latest.memories = Array.from(combinedMemories.values());
    saveChat(id, latest);
  })().catch((error) => {
    console.warn("[memory] Background extraction failed:", String(error && error.message || error).slice(0, 180));
  }).finally(() => {
    memoryJobs.delete(id);
    // Continue with the next bounded batch only after a successful extraction.
    const latest = getChat(id);
    const meta = latest.memoryMeta || {};
    const last = Number(meta.lastExtractedMessageCount) || 0;
    if (extractionProgressed && (latest.messages || []).length - last >= 8) {
      scheduleMemoryExtraction(id, provider);
    } else if (meta.lastExtractionError && (Number(meta.retryCount) || 0) <= 2 &&
               (latest.messages || []).length - last >= 8) {
      const timer = setTimeout(() => {
        memoryJobs.delete(id);
        scheduleMemoryExtraction(id, provider);
      }, 30000);
      memoryJobs.set(id, timer);
    }
  });
  memoryJobs.set(id, job);
}

function sanitizeManualMemory(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const limits = { scene: 500, wardrobe: 500, clothesLocation: 500, relationship: 600, intimacy: 700, promises: 600, facts: 800, story: 1600 };
  const clean = {};
  for (const [key, max] of Object.entries(limits)) {
    if (typeof value[key] === "string") clean[key] = value[key].trim().slice(0, max);
  }
  return clean;
}

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(PUBLIC));

async function botbooruFetch(pathname, params = {}) {
  const url = new URL("https://botbooru.com" + pathname);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && String(value) !== "") {
      url.searchParams.set(key, String(value));
    }
  });
  const response = await fetch(url, {
    headers: { Accept: pathname.startsWith("/download/") ? "application/json" : "application/json", Referer: "https://botbooru.com/" },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Botbooru HTTP ${response.status}`);
  return response;
}

app.get("/api/import/botbooru/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").slice(0, 180);
    const params = {
      sort: "downloaded",
      q: q || "female",
      limit: Math.min(Math.max(parseInt(req.query.limit, 10) || 24, 1), 24),
      offset: Math.max(parseInt(req.query.offset, 10) || 0, 0),
      sfw_only: "true",
    };
    const response = await botbooruFetch("/posts/", params);
    res.json(await response.json());
  } catch (error) {
    res.status(502).json({ error: String(error.message || error) });
  }
});

app.get("/api/import/botbooru/card/:id", async (req, res) => {
  try {
    if (!/^\d{1,12}$/.test(req.params.id)) return res.status(400).json({ error: "ID Botbooru invalide." });
    const response = await botbooruFetch(`/download/json/${req.params.id}`);
    res.json(await response.json());
  } catch (error) {
    res.status(502).json({ error: String(error.message || error) });
  }
});

app.get("/api/import/botbooru/image/:id", async (req, res) => {
  try {
    if (!/^\d{1,12}$/.test(req.params.id)) return res.status(400).json({ error: "ID Botbooru invalide." });
    const response = await botbooruFetch(`/download/png/${req.params.id}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 10 * 1024 * 1024) return res.status(413).json({ error: "Carte trop volumineuse." });
    res.json({ dataUrl: `data:image/png;base64,${bytes.toString("base64")}` });
  } catch (error) {
    res.status(502).json({ error: String(error.message || error) });
  }
});


app.get("/api/characters", (_req, res) => {
  res.json(loadCharacters());
});

app.get("/api/status", (_req, res) => {
  res.json({ ok: true, keys: keyStatus() });
});

app.get("/api/chat/:id", (req, res) => {
  res.json(getChat(req.params.id));
});

/** Append background/spontaneous events without invoking the language model. */
app.post("/api/chat/:id/events", (req, res) => {
  try {
    const id = req.params.id;
    const incoming = Array.isArray(req.body.messages) ? req.body.messages : [req.body.message].filter(Boolean);
    const chat = getChat(id);
    chat.messages = Array.isArray(chat.messages) ? chat.messages : [];
    const keyOf = (m) => String(m.id || m.spontId || [
      m.role || "", Number(m.ts) || 0, String(m.content || ""), String(m.image || "")
    ].join("|"));
    const known = new Set(chat.messages.map(keyOf));
    let added = 0;
    for (const raw of incoming.slice(0, 20)) {
      if (!raw || !["assistant", "user"].includes(raw.role)) continue;
      const message = {
        ...raw,
        content: String(raw.content || ""),
        ts: Number(raw.ts) || Date.now(),
      };
      if (message.id) message.id = String(message.id).slice(0, 180);
      if (message.spontId) message.spontId = String(message.spontId).slice(0, 180);
      if (chat.messagesResetAt && message.ts < chat.messagesResetAt) continue;
      const key = keyOf(message);
      if (known.has(key)) continue;
      known.add(key);
      chat.messages.push(message);
      added++;
    }
    chat.messages.sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
    const character = loadCharacters().find((item) => item.id === id) || {};
    updateConversationLedger(chat, chat.messages, character);
    saveChat(id, chat);
    res.json({ ok: true, added, messages: chat.messages });
    if (added > 0) {
      const settings = loadSettings();
      scheduleMemoryExtraction(id, settings.chatEngine || settings.provider || process.env.DEFAULT_PROVIDER);
    }
  } catch (error) {
    console.error("[chat/events] Sync failure:", error);
    res.status(500).json({ error: "Impossible d'enregistrer cet événement." });
  }
});

app.delete("/api/chat/:id", async (req, res) => {
  const releaseChatTurn = await acquireChatTurn(req.params.id);
  try {
    const chat = getChat(req.params.id);
    chat.messages = [];
    chat.messagesResetAt = Date.now();
    saveChat(req.params.id, chat);
    res.json({ ok: true });
  } finally {
    releaseChatTurn();
  }
});

app.post("/api/chat/:id", async (req, res) => {
  let releaseChatTurn = null;
  try {
    const id = req.params.id;
    releaseChatTurn = await acquireChatTurn(id);
    const chars = loadCharacters();
    const char = req.body.character || chars.find((c) => c.id === id) || chars[0];
    const settings = { ...loadSettings(), ...(req.body.settings || {}) };

    if (req.body.init && Array.isArray(req.body.messages)) {
      const chat = getChat(id);
      chat.messages = mergeConversationMessages(chat.messages, req.body.messages, chat.messagesResetAt);
      chat.messagesResetAt = 0;
      updateConversationLedger(chat, chat.messages, char);
      saveChat(id, chat);
      res.json({ messages: chat.messages });
      const provider = settings.chatEngine || settings.provider || process.env.DEFAULT_PROVIDER;
      scheduleMemoryExtraction(id, provider);
      return;
    }

    const chat = getChat(id);
    const manualMemory = sanitizeManualMemory(req.body.memory);
    if (manualMemory) chat.manualMemory = manualMemory;
    let messages = Array.isArray(req.body.messages)
      ? mergeConversationMessages(chat.messages, req.body.messages, chat.messagesResetAt)
      : chat.messages.slice();

    if (req.body.message) {
      const last = messages[messages.length - 1];
      if (!last || last.role !== "user" || last.content !== req.body.message) {
        messages.push({ role: "user", content: req.body.message, ts: Date.now() });
      }
    }

    // Persist the complete conversation before calling an external model.
    // A provider error must never erase the user's latest message or older turns.
    chat.messages = messages;
    updateConversationLedger(chat, messages, char);
    saveChat(id, chat);

    const memoryQuery = messages.slice(-6).map((m) => String(m.content || "")).join(" ");
    const system = buildSystem(char, chat, settings, memoryQuery, messages, { surprise: !!req.body.surprise });
    const window = recentWindow(messages, 16);
    // Les tours spontanés doivent terminer le contexte fournisseur par un vrai tour USER.
    // L'instruction est transitoire : elle n'est jamais ajoutée à l'historique ni à la mémoire.
    const apiMessages = buildDialogueRequest(system, window, { surprise: !!req.body.surprise });

    const provider = settings.chatEngine || settings.provider || process.env.DEFAULT_PROVIDER;
    activeChatGenerations += 1;
    let reply;
    try {
      reply = await generate(apiMessages, provider);
      // One bounded repair pass only when the model contradicts a clear positive
      // response by abruptly withdrawing an initiative it had already started.
      if (shouldRepairPositiveWithdrawal(char, messages, reply)) {
        try {
          const repairMessages = [
            ...apiMessages,
            { role: "assistant", content: reply },
            {
              role: "user",
              content: "RÉÉCRITURE DE CONTINUITÉ : ta réponse précédente contredit le signal positif explicite du joueur et annule sans motif l'initiative que tu avais commencée. Réécris entièrement ce tour : réponds favorablement à ses mots, reste dans le même lieu et poursuis le geste ou le rapprochement déjà engagé au même niveau. N'invente ni réunion imminente, ni urgence professionnelle, ni reproche, ni bouderie, ni retrait des mains ou bras croisés. N'ajoute aucune nouvelle étape intime. Une limite personnelle explicite déjà établie dans la scène reste prioritaire. Écris uniquement la réponse naturelle du personnage."
            }
          ];
          const repaired = await generate(repairMessages, provider);
          if (repaired) reply = repaired;
        } catch (repairError) {
          console.warn("[chat] Positive-scene repair failed; keeping original response:", repairError.message);
        }
      }
    } finally {
      activeChatGenerations = Math.max(0, activeChatGenerations - 1);
    }
    // Merge once more with the latest persisted state: spontaneous events may have arrived
    // while the provider was generating, and must not be erased by this response.
    const latestChat = getChat(id);
    messages = mergeConversationMessages(latestChat.messages, messages, latestChat.messagesResetAt);
    messages.push({ role: "assistant", content: reply, ts: Date.now() });
    latestChat.messages = messages;
    updateConversationLedger(latestChat, messages, char);
    saveChat(id, latestChat);
    // Long-term extraction runs after the reply is ready; it must not add latency to chat responses.
    res.json({ reply, messages: latestChat.messages });
    scheduleMemoryExtraction(id, provider);
  } catch (e) {
    console.error("[chat] Provider failure:", e);
    res.status(503).json({
      error: "Je n'arrive pas à répondre pour le moment. Ta conversation est conservée ; tu peux réessayer dans un instant.",
      retryable: true,
    });
  } finally {
    if (releaseChatTurn) releaseChatTurn();
  }
});

const DEFAULT_CF_IMAGE_MODELS = [
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/black-forest-labs/flux-2-dev",
  "@cf/leonardo/lucid-origin",
  "@cf/leonardo/phoenix-1.0",
  "@cf/black-forest-labs/flux-1-schnell",
];

function parseCfCreds(st) {
  const defaultAccount = String(st?.cfAccount || process.env.CF_ACCOUNT_ID || "").trim();
  const lines = String(st?.cfKeys || st?.cfToken || process.env.CF_API_TOKEN || "")
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean);
  const out = [];
  for (const line of lines) {
    if (line.includes("|")) {
      const [a, t] = line.split("|").map((s) => s.trim());
      if (a && t) out.push({ account: a, token: t });
    } else if (defaultAccount) {
      out.push({ account: defaultAccount, token: line });
    }
  }
  return out;
}

function parseCfModelsPayload(data) {
  if (!data || !Array.isArray(data.result)) return [];
  const seen = new Set();
  const out = [];
  for (const item of data.result) {
    const name = String(item?.name || "").trim();
    if (!name || seen.has(name) || /stable-diffusion-xl|dreamshaper-8-lcm|stable-diffusion-v1-5/i.test(name)) continue;
    const props = Array.isArray(item?.properties) ? item.properties : [];
    const deprecated = props.some((p) => String(p?.property_id || "") === "deprecated" && String(p?.value || "").toLowerCase() === "true");
    if (deprecated) continue;
    const tName = String(item?.task?.name || "");
    const tId = String(item?.task?.id || "");
    const isGen = /^text-to-image$/i.test(tName) || /^image generation$/i.test(tName) || /text-to-image/i.test(tId);
    if ((tName || tId) && !isGen) continue;
    seen.add(name);
    out.push(name);
  }
  const rank = new Map(DEFAULT_CF_IMAGE_MODELS.map((m, idx) => [m, idx]));
  return out.sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : 999;
    const rb = rank.has(b) ? rank.get(b) : 999;
    return ra !== rb ? ra - rb : a.localeCompare(b);
  });
}

app.all("/api/cloudflare/models", async (req, res) => {
  try {
    const merged = { ...loadSettings(), ...(req.body?.settings || {}) };
    const creds = parseCfCreds(merged);
    if (!creds.length) {
      return res.status(400).json({ error: "Renseigne Account ID + Token Cloudflare dans Réglages." });
    }
    let lastErr = "Impossible de récupérer les modèles Cloudflare.";
    for (const cred of creds) {
      for (const qs of ["task=Text-to-Image&per_page=100", "per_page=100"]) {
        const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cred.account)}/ai/models/search?${qs}`, {
          headers: { Accept: "application/json", Authorization: `Bearer ${cred.token}` },
          signal: AbortSignal.timeout(20000),
        });
        const data = await response.json().catch(() => null);
        if (!response.ok || (data && data.success === false)) {
          lastErr = data?.errors?.[0]?.message || `HTTP ${response.status}`;
          continue;
        }
        const models = parseCfModelsPayload(data);
        if (models.length) {
          return res.json({ ok: true, models, defaultModel: DEFAULT_CF_IMAGE_MODELS[0] });
        }
      }
    }
    return res.status(502).json({ error: lastErr });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
});

app.get("/api/settings", (_req, res) => res.json(loadSettings()));
app.post("/api/settings", (req, res) => {
  const next = saveSettings(req.body || {});
  if (req.body?.geminiKeys || req.body?.openaiKeys || req.body?.groqKeys) {
    if (req.body.geminiKeys) process.env.GEMINI_API_KEYS = req.body.geminiKeys;
    if (req.body.openaiKeys) process.env.OPENAI_API_KEYS = req.body.openaiKeys;
    if (req.body.groqKeys) process.env.GROQ_API_KEYS = req.body.groqKeys;
    reloadPools();
  }
  res.json(next);
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(PUBLIC, "index.html"));
});

app.listen(PORT, () => {
  console.log(`💜 Léa Studio → http://localhost:${PORT}`);
  console.log("Clés:", keyStatus());
});
