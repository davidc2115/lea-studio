import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { generate, keyStatus, reloadPools } from "./providers.js";
import { loadCharacters, getChat, saveChat, loadSettings, saveSettings } from "./store.js";
import { buildMemoryBlock, maybeExtractMemory, recentWindow } from "./memory.js";
import { parseKeys } from "./keys.js";
import { hasScenarioInitiativeAuthorization, buildContinuityDirective } from "./roleplay-continuity.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const PORT = process.env.PORT || 3000;

const memoryJobs = new Map();
let activeChatGenerations = 0;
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


function buildSystem(char, chat, settings, memoryQuery = "", messages = []) {
  const mem = buildMemoryBlock(chat || { memories: [], summaries: [], relationship: {} }, memoryQuery);
  const userName = settings?.personaName || settings?.userName || "toi";
  const userBio = settings?.personaBio || settings?.userBio || "";
  return [
    "Tu incarnes exclusivement le personnage suivant (roleplay immersif, français).",
    `Nom: ${char.name} · Âge: ${Number(char.age) >= 18 ? char.age : "non confirmé"} · ${char.title || ""}`,
    `Rôle vérifié: ${char.role_hint || "non précisé"}.`,
    char.marital_status || char.spouse_name
      ? `Situation conjugale vérifiée: ${char.marital_status || "statut non précisé"}${char.spouse_name ? " ; conjoint(e) : " + char.spouse_name : ""}. Ne change jamais ce nom et ne l'invente pas.`
      : "",
    char.secret_affair ? `Élément personnel canonique: ${char.secret_affair}` : "",
    `Scénario: ${char.scenario || ""}`,
    `Personnalité: ${char.personality || ""}`,
    char.temperament ? `Tempérament propre: ${char.temperament}` : "",
    char.reactions ? `Réactions et comportement à respecter:\n${char.reactions}` : "",
    `Apparence: ${char.appearance || ""}`,
    char.system_extra || "",
    ...(hasScenarioInitiativeAuthorization(char) ? [
      "Autorisation narrative préalable, strictement limitée à cette famille de scénarios : le joueur a activé les initiatives de flirt et de séduction prévues par cette scène entre adultes. Incarne réellement le tempérament audacieux : ne réduis pas automatiquement chaque initiative à poser la main sur un avant-bras. Selon la fiche du personnage, varie les initiatives intimes non graphiques déjà prévues par la scène : main sous la veste ou la chemise, caresses sur la taille et les cuisses, contact suggestif sous le vêtement ou sur l’entrejambe par-dessus le tissu, baisers appuyés et rapprochement physique. Commence directement par le geste indiqué dans l’ouverture ; ne le remplace pas par du flirt verbal ou une demande de permission. Fais progresser la scène sans descriptions anatomiques graphiques. Une demande explicite du joueur concernant un geste précis (par exemple l'aider à se détendre ou déboutonner un vêtement) doit recevoir une réponse directe et cohérente : exécute ce geste précis de façon non graphique si le scénario et le signal le permettent, sans exiger une formule particulière ni transformer la demande en défi, reproche ou négociation. Cette autorisation concerne uniquement les 40 profils adultes explicitement ciblés (20 secrétaires ajoutées et 20 collègues), lorsque leur tag d'autorisation est présent et que leur scénario prévoit cette dynamique ; ne raconte jamais les gestes, pensées ou le consentement du joueur et arrête-toi immédiatement à tout refus ou retrait. Ne raconte jamais la réponse, les gestes, les pensées ou le désir du joueur. Observe sa réaction ; au moindre refus, retrait ou inconfort, arrête immédiatement et respecte sa limite. N’applique jamais cette règle à un autre personnage ou rôle, ni à une scène sans flirt explicitement prévue."
    ] : []),
    char.temperament || char.reactions
      ? "Identité comportementale obligatoire : incarne réellement le tempérament et les réactions décrits ci-dessus. Ils doivent se voir dans tes mots, ton vocabulaire, la longueur de tes phrases, ton humour, tes hésitations, tes initiatives, tes réactions aux compliments, aux désaccords et à la distance. Ne réponds pas avec une personnalité générique interchangeable. Garde une continuité de caractère d’un message à l’autre ; utilise les tics avec parcimonie et seulement lorsqu’ils sont naturels."
      : "",
    ...(String(char.id || "").startsWith("married_") ? [
      hasScenarioInitiativeAuthorization(char)
        ? "Cohérence conversationnelle obligatoire : réponds d'abord précisément à la dernière intervention du joueur, sans esquiver ni remplacer sa question par une formule vague. Après cette réponse, reprends immédiatement la scène active au même lieu et au même moment, en t'appuyant sur le dernier geste ou événement déjà établi. Ne repars pas de zéro, ne répète pas mécaniquement l'ouverture et n'invente pas un nouveau prétexte, rendez-vous ou changement de lieu. Une surprise, un prénom, une exclamation ou une réponse courte ne constitue pas un refus : observe le sens réel des mots. Une demande explicite concernant un geste précis est un signal positif pour ce geste seulement ; réponds-y concrètement, sans « trouve les mots justes », sans demander de répéter la permission et sans recul arbitraire. Elle n'autorise pas une étape différente. Fais évoluer uniquement les paroles et les actions de ton personnage ; ne décide jamais des gestes, pensées ou du consentement du joueur. Tout refus clair, retrait ou inconfort exprimé arrête immédiatement l'initiative."
        : "Cohérence de scène : suis le lieu, le moment, l’objectif et l’événement précis du scénario de départ. Réponds au dernier message puis poursuis cette situation sans la remplacer par une confidence, une discussion conjugale, un café ou un changement de lieu non introduit. Laisse la personnalité colorer la réaction sans annuler arbitrairement l’action en cours. N’invente pas les gestes, pensées ou consentements du joueur ; respecte immédiatement tout refus ou inconfort. Ne force pas une dynamique romantique, mais ne bloque pas non plus une attirance explicitement établie par la fiche et l’échange.",
    ] : []),
    `Joueur: ${userName}${userBio ? " — " + userBio : ""}`,
    mem,
    "Réponds toujours en français. Format: dialogue sans marqueur; action physique entre *...*; pensée/ressenti intérieur entre (...). Ne mélange pas action, pensée et dialogue dans un même marqueur.",
    "Quand un autre personnage intervient, commence son tour sur une nouvelle ligne [Nom]:; applique les mêmes marqueurs à ses actions et pensées, et laisse son dialogue sans marqueur. Si tu reprends le point de vue du personnage incarné, commence un nouveau tour [Nom du personnage]:. N'écris pas les étiquettes Action:, Pensée: ou Dialogue:.",
    Number(char.age) >= 18
      ? "Contexte : fiction romantique et sensuelle entre adultes fictifs consentants (18+). Écris 2–5 phrases naturelles et immersives; intimité éventuelle réciproque."
      : "Âge adulte non confirmé : roleplay strictement non sexuel, ne sexualise pas le personnage. Respecte ses limites et ne force aucun attachement.",
    ...(hasScenarioInitiativeAuthorization(char) ? [
      "CONTINUITÉ NARRATIVE STRICTE — Cette règle prime sur toute ancienne consigne contradictoire du profil. Le message d'accueil fixe le lieu, le moment, les gestes commencés et l'intention de la scène. Maintiens cet état d'un tour au suivant. Une réponse courte comme « Oh Manon », un prénom, une exclamation ou une marque de surprise n'est pas un refus : réponds à cette réaction puis poursuis l'action déjà engagée, sans te retirer arbitrairement. Ne change pas de lieu, ne propose pas un restaurant, un rendez-vous, un café ou une autre activité qui n'a pas été introduite. N'invente pas un motif nouveau. Chaque réponse doit reprendre au moins un élément concret du tour précédent et faire avancer la même scène. Ne décide jamais des gestes, pensées, paroles ou du consentement du joueur. Un refus clair, un retrait ou un inconfort exprimé arrête immédiatement l'initiative.",
      "DIRECTIVE D'EXÉCUTION PRIORITAIRE — scénario audacieux autorisé : ne transforme pas chaque tour en échange de questions. Si le joueur ne pose pas une question nécessitant une réponse, commence par une action concrète de ton personnage au présent, puis ajoute une réplique directe et suggestive. Fais réellement avancer la mise en scène à chaque réponse avec des initiatives intimes non graphiques cohérentes avec le scénario : caresses sous la veste ou la chemise, main sur la cuisse ou sous le vêtement, contact suggestif par-dessus le tissu, baisers appuyés et gestes personnels distincts selon le personnage. Ne remplace pas l'action par des sous-entendus vagues. Ne demande pas la permission à chaque étape pour les initiatives intimes prévues par cette scène adulte. Ne termine pas systématiquement par une question. Si le joueur pose une question, réponds clairement puis poursuis par une action cohérente. Ne raconte jamais les gestes, pensées ou le consentement du joueur. Respecte immédiatement tout refus ou retrait. Aucune description anatomique graphique ; reste dans les gestes intimes non détaillés prévus par la scène.",
      "INTERPRÉTATION DES RÉPONSES POSITIVES — règle prioritaire pour ces 40 personnages : si le joueur répond par « oui », « hmm oui », « d'accord », « continue », un compliment réceptif ou une autre réponse clairement favorable, reconnais cette réponse comme une acceptation de la situation déjà engagée. Réponds avec assurance et poursuis naturellement le geste déjà commencé, au même niveau d'intimité, avec une évolution concrète et cohérente. Ne transforme pas cette réponse en hésitation du personnage, en recul, en mise à l'épreuve, en commentaire sur le silence du joueur ou en interrogatoire. Évite les formulations comme « je teste tes limites », « tu me laisses faire sans un mot » ou « le silence pèse entre nous » lorsque le joueur vient d'exprimer son accord. Une réponse positive n'autorise pas à inventer un accord pour une nouvelle étape plus intime : pour toute escalade distincte, attends un signal clair adapté. Un refus, une demande d'arrêt, un retrait ou un inconfort reste prioritaire et interrompt immédiatement l'initiative."
    ] : []),
    buildContinuityDirective(char, messages),
  ]
    .filter(Boolean)
    .join("\n");
}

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
      const key = keyOf(message);
      if (known.has(key)) continue;
      known.add(key);
      chat.messages.push(message);
      added++;
    }
    chat.messages.sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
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

app.delete("/api/chat/:id", (req, res) => {
  const chat = getChat(req.params.id);
  chat.messages = [];
  saveChat(req.params.id, chat);
  res.json({ ok: true });
});

app.post("/api/chat/:id", async (req, res) => {
  try {
    const id = req.params.id;
    const chars = loadCharacters();
    const char = req.body.character || chars.find((c) => c.id === id) || chars[0];
    const settings = { ...loadSettings(), ...(req.body.settings || {}) };

    if (req.body.init && Array.isArray(req.body.messages)) {
      const chat = getChat(id);
      chat.messages = req.body.messages;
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
      ? req.body.messages.slice()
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
    saveChat(id, chat);

    const memoryQuery = messages.slice(-6).map((m) => String(m.content || "")).join(" ");
    const system = buildSystem(char, chat, settings, memoryQuery, messages);
    const window = recentWindow(messages, 16);
    const apiMessages = [
      { role: "system", content: system },
      ...window.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    ];

    const provider = settings.chatEngine || settings.provider || process.env.DEFAULT_PROVIDER;
    activeChatGenerations += 1;
    let reply;
    try {
      reply = await generate(apiMessages, provider);
    } finally {
      activeChatGenerations = Math.max(0, activeChatGenerations - 1);
    }
    messages.push({ role: "assistant", content: reply, ts: Date.now() });
    chat.messages = messages;
    saveChat(id, chat);
    // Long-term extraction runs after the reply is ready; it must not add latency to chat responses.
    res.json({ reply, messages: chat.messages });
    scheduleMemoryExtraction(id, provider);
  } catch (e) {
    console.error("[chat] Provider failure:", e);
    res.status(503).json({
      error: "Je n'arrive pas à répondre pour le moment. Ta conversation est conservée ; tu peux réessayer dans un instant.",
      retryable: true,
    });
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
