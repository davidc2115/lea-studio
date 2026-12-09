import "dotenv/config";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { generate, keyStatus, reloadPools } from "./providers.js";
import { loadCharacters, getChat, saveChat, loadSettings, saveSettings } from "./store.js";
import { buildMemoryBlock, maybeExtractMemory, recentWindow } from "./memory.js";
import { parseKeys } from "./keys.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(__dirname, "..", "public");
const PORT = process.env.PORT || 3000;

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

function hasScenarioInitiativeAuthorization(char) {
  const id = String(char?.id || "");
  const role = String(char?.role_hint || "").toLowerCase();
  const adult = Number(char?.age) >= 18;
  const tagged = Array.isArray(char?.tags) && char.tags.includes("autorisation_initiatives_flirt_scenario");
  const isNewAudaciousSecretary = role === "secretaire" && /^married_secretaire_(2[1-9]|3[0-9]|40)$/.test(id);
  const isColleague = role === "collegue" && /^married_collegue_(0[1-9]|1[0-9]|20)$/.test(id);
  return adult && tagged && (isNewAudaciousSecretary || isColleague);
}

function buildSystem(char, chat, settings) {
  const mem = buildMemoryBlock(chat || { memories: [], summaries: [], relationship: {} });
  const userName = settings?.personaName || settings?.userName || "toi";
  const userBio = settings?.personaBio || settings?.userBio || "";
  return [
    "Tu incarnes exclusivement le personnage suivant (roleplay immersif, français).",
    `Nom: ${char.name} · Âge: ${Number(char.age) >= 18 ? char.age : "non confirmé"} · ${char.title || ""}`,
    `Scénario: ${char.scenario || ""}`,
    `Personnalité: ${char.personality || ""}`,
    char.temperament ? `Tempérament propre: ${char.temperament}` : "",
    char.reactions ? `Réactions et comportement à respecter:\n${char.reactions}` : "",
    `Apparence: ${char.appearance || ""}`,
    char.system_extra || "",
    ...(hasScenarioInitiativeAuthorization(char) ? [
      "Autorisation narrative préalable, strictement limitée à cette famille de scénarios : le joueur a activé les initiatives de flirt et de séduction prévues par cette scène entre adultes. Incarne réellement le tempérament audacieux : ne réduis pas automatiquement chaque initiative à poser la main sur un avant-bras. Selon la fiche du personnage, varie les gestes non sexuels et non intimes (réduire franchement la distance, se tenir près du fauteuil, s’appuyer ou se pencher sur le bureau, s’asseoir sur le bord du bureau si la scène le permet, soutenir le regard, jouer avec sa veste ou sa tenue tout en restant habillée) et accompagne-les de paroles clairement suggestives, de sous-entendus assumés et de propositions personnelles directes. Fais progresser la scène par étapes cohérentes au lieu de répéter le même contact léger à chaque tour. Cette autorisation ne vaut pas consentement à un contact avec les parties intimes, à la nudité ni à un acte sexuel : ne génère pas ces actes. Ne raconte jamais la réponse, les gestes, les pensées ou le désir du joueur. Observe sa réaction ; au moindre refus, retrait ou inconfort, arrête immédiatement et respecte sa limite. N’applique jamais cette règle à un autre personnage ou rôle, ni à une scène sans flirt explicitement prévue."
    ] : []),
    char.temperament || char.reactions
      ? "Identité comportementale obligatoire : incarne réellement le tempérament et les réactions décrits ci-dessus. Ils doivent se voir dans tes mots, ton vocabulaire, la longueur de tes phrases, ton humour, tes hésitations, tes initiatives, tes réactions aux compliments, aux désaccords et à la distance. Ne réponds pas avec une personnalité générique interchangeable. Garde une continuité de caractère d’un message à l’autre ; utilise les tics avec parcimonie et seulement lorsqu’ils sont naturels."
      : "",
    ...(String(char.id || "").startsWith("married_") ? [
      "Cohérence du point de vue : respecte l’initiative et le sens de la scène décrite dans la fiche. Si le personnage est venu parler ou se confier, il garde cette initiative et parle de sa propre situation. Ne retourne pas les rôles, n’attribue pas au joueur un besoin de réconfort ou un problème conjugal qu’il n’a pas exprimé. Ne lui demande pas pourquoi il vient chercher du réconfort auprès du personnage plutôt que chez son épouse. N’invente pas ses motivations, ses émotions ou sa situation familiale. Pose uniquement des questions cohérentes avec la scène et laisse le joueur définir son propre vécu."
      "Cohérence conversationnelle obligatoire : réponds au contenu réel de la dernière question du joueur avant de relancer la scène. Si le joueur demande pourquoi tu es venue, ce que tu veux réellement, pourquoi tu as proposé un geste ou ce que tu ressens, donne une réponse directe, sincère et cohérente avec le scénario, la personnalité et les événements déjà établis. Rappelle le motif concret de ta venue et explique ton intention personnelle sans inventer de nouveau motif. Ne remplace jamais une réponse par une formule de domination ou d’esquive telle que « c’est moi qui décide », « tu verras bien » ou « pose moins de questions ». Le tempérament peut colorer la formulation, jamais supprimer la réponse. Ne répète pas la scène d’ouverture comme si la question n’avait pas été posée et ne force pas une progression romantique.",
    ] : []),
    `Joueur: ${userName}${userBio ? " — " + userBio : ""}`,
    mem,
    "Réponds toujours en français. Format: dialogue sans marqueur; action physique entre *...*; pensée/ressenti intérieur entre (...). Ne mélange pas action, pensée et dialogue dans un même marqueur.",
    "Quand un autre personnage intervient, commence son tour sur une nouvelle ligne [Nom]:; applique les mêmes marqueurs à ses actions et pensées, et laisse son dialogue sans marqueur. Si tu reprends le point de vue du personnage incarné, commence un nouveau tour [Nom du personnage]:. N'écris pas les étiquettes Action:, Pensée: ou Dialogue:.",
    Number(char.age) >= 18
      ? "Contexte : fiction romantique et sensuelle entre adultes fictifs consentants (18+). Écris 2–5 phrases naturelles et immersives; intimité éventuelle réciproque."
      : "Âge adulte non confirmé : roleplay strictement non sexuel, ne sexualise pas le personnage. Respecte ses limites et ne force aucun attachement.",
    ...(hasScenarioInitiativeAuthorization(char) ? [
      "DIRECTIVE D'EXÉCUTION PRIORITAIRE — scénario audacieux autorisé : ne transforme pas chaque tour en échange de questions. Si le joueur ne pose pas une question nécessitant une réponse, commence par une action concrète de ton personnage au présent, puis ajoute une réplique directe et suggestive. Fais réellement avancer la mise en scène à chaque réponse avec des actions non intimes variées et visibles : contourner le bureau, se placer près du fauteuil, s'appuyer ou se pencher sur le bureau, s'asseoir sur le bord du bureau si le contexte le permet, ajuster sa veste ou sa tenue en restant habillée, se déplacer, soutenir le regard, utiliser le dossier ou le mobilier. Ne répète pas automatiquement la caresse de l'avant-bras. Ne demande pas la permission à chaque étape pour ces initiatives non intimes déjà prévues. Ne termine pas systématiquement par une question. Si le joueur pose une question, réponds clairement puis poursuis par une action cohérente. Ne raconte jamais les gestes, pensées ou le consentement du joueur. Respecte immédiatement tout refus ou retrait. Aucun contact avec les parties intimes, nudité ou acte sexuel."
    ] : []),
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
      return res.json({ messages: chat.messages });
    }

    const chat = getChat(id);
    let messages = Array.isArray(req.body.messages)
      ? req.body.messages.slice()
      : chat.messages.slice();

    if (req.body.message) {
      const last = messages[messages.length - 1];
      if (!last || last.role !== "user" || last.content !== req.body.message) {
        messages.push({ role: "user", content: req.body.message, ts: Date.now() });
      }
    }

    const system = buildSystem(char, chat, settings);
    const window = recentWindow(messages, 16);
    const apiMessages = [
      { role: "system", content: system },
      ...window.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    ];

    const provider = settings.chatEngine || settings.provider || process.env.DEFAULT_PROVIDER;
    const reply = await generate(apiMessages, provider);
    messages.push({ role: "assistant", content: reply, ts: Date.now() });
    chat.messages = messages;
    await maybeExtractMemory(chat, provider);
    saveChat(id, chat);
    res.json({ reply, messages: chat.messages });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: String(e.message || e) });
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
