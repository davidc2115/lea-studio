import { generate } from "./providers.js";

const EXTRACT_PROMPT = `Tu maintiens la mémoire durable et la continuité d'une conversation de fiction.
Réponds UNIQUEMENT avec un objet JSON valide, sans Markdown :
{
  "facts": ["faits durables nouveaux ou corrigés, 6 maximum"],
  "story": "résumé cumulatif compact de l'histoire et des événements dans leur ordre",
  "scene": "état exact de la scène en cours : lieu, moment, personnes présentes, action en cours",
  "relationship": "évolution réelle et nuancée de la relation, sans inventer",
  "openThreads": "promesses, sujets en attente, questions non résolues, projets annoncés",
  "promises": "promesses réellement faites et par qui",
  "wardrobe": "état actuel des vêtements et emplacement des vêtements retirés, uniquement si changé",
  "mood": "humeur actuelle clairement établie"
}
RÈGLES :
- Lis le résumé précédent, les faits et les derniers épisodes archivés avant de mettre à jour.
- Le résumé story conserve les événements majeurs antérieurs ; ne remplace jamais l'histoire par le seul dernier extrait.
- Ne transforme jamais une hypothèse, suggestion ou question en fait établi.
- Conserve noms, liens, préférences, limites, décisions, promesses, conséquences et changements de situation.
- En cas de correction, indique explicitement quelle information remplace l'ancienne.
- N'efface pas un fait durable parce qu'il n'est pas répété.
- scene décrit uniquement la situation actuelle ; ne change lieu ou moment que si le transcript l'établit.
- wardrobe ne change que si un changement est explicite.
- Les champs sans changement peuvent être omis. Max 6 faits courts, sans prose hors JSON.`;

const cleanText = (value, max) => String(value || "").trim().slice(0, max);
const list = (value, maxItems = 6, maxLength = 220) =>
  (Array.isArray(value) ? value : []).map((item) => cleanText(item, maxLength)).filter(Boolean).slice(0, maxItems);

const STOP_WORDS = new Set("alors ainsi avec avoir bien car ceci cela comme dans depuis donc elle elles encore être fait faire fois ici leur leurs mais même moi mon ma mes nous notre nos ou où par pas pour pourquoi quand que qui quoi sa ses son sont sous sur ta te tes toi ton tu un une vos votre vous y le la les des du de d au aux ce ces cet cette".split(" "));

function normalize(value) {
  return String(value || "").toLocaleLowerCase("fr")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

function tokens(value) {
  return normalize(value).split(/\s+/).filter((word) => word.length > 2 && !STOP_WORDS.has(word));
}

function memoryCandidates(chat = {}) {
  const candidates = [];
  for (const item of Array.isArray(chat.memories) ? chat.memories : []) {
    if (item?.text) candidates.push({ kind: item.pinned ? "pin" : "fact", text: cleanText(item.text, 260), pinned: !!item.pinned, createdAt: Number(item.createdAt) || 0 });
  }
  for (const item of Array.isArray(chat.memoryLedger) ? chat.memoryLedger : []) {
    if (item?.text) candidates.push({ kind: "episode", text: cleanText(item.text, 520), from: Number(item.from) || 0, to: Number(item.to) || 0, createdAt: Number(item.createdAt) || 0 });
  }
  for (const item of Array.isArray(chat.summaries) ? chat.summaries : []) {
    if (item?.text) candidates.push({ kind: "summary", text: cleanText(item.text, 320), createdAt: Number(item.createdAt) || 0 });
  }
  return candidates;
}

/** Cheap local retrieval: no embedding API, database service, or network call. */
export function rankMemoryCandidates(candidates, query, limit = 7) {
  const queryTokens = [...new Set(tokens(query))];
  const queryText = normalize(query);
  if (!queryTokens.length) return candidates.slice(-limit).reverse();
  const now = Date.now();
  return candidates.map((item, index) => {
    const body = normalize(item.text);
    const words = new Set(tokens(item.text));
    let overlap = 0;
    for (const word of queryTokens) if (words.has(word)) overlap++;
    const coverage = overlap / queryTokens.length;
    const density = overlap / Math.max(words.size, 1);
    const phrase = queryText.length > 5 && body.includes(queryText) ? 3 : 0;
    const ageDays = item.createdAt ? Math.max(0, (now - item.createdAt) / 86400000) : 365;
    const recency = Math.max(0, 0.6 - ageDays / 365);
    const typeWeight = item.kind === "pin" ? 2.5 : item.kind === "fact" ? 1.4 : item.kind === "episode" ? 1.2 : 1;
    const score = phrase + coverage * 4 + density * 1.5 + typeWeight + recency;
    return { ...item, score, index };
  }).filter((item) => item.score > 1.55)
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, limit);
}

export function recentWindow(messages, n = 16) {
  return (Array.isArray(messages) ? messages : []).slice(-n);
}

export function buildMemoryBlock(chat = {}, query = "") {
  const rel = chat.relationship || {};
  const manual = chat.manualMemory || {};
  const allCandidates = memoryCandidates(chat);
  const pinned = allCandidates.filter((item) => item.kind === "pin").slice(-8);
  const queryText = String(query || "");
  const ranked = rankMemoryCandidates(
    allCandidates.filter((item) => item.kind !== "pin"),
    queryText,
    7
  );
  const fallback = ranked.length ? ranked : allCandidates.filter((item) => item.kind !== "pin").slice(-3).reverse();
  const selected = [...pinned, ...fallback];
  const seen = new Set();
  const selectedLines = [];
  let selectedChars = 0;
  for (const item of selected) {
    const key = normalize(item.text);
    if (!key || seen.has(key)) continue;
    const label = item.kind === "pin" ? "[ÉPINGLÉ]" : item.kind === "fact" ? "[FAIT]" : item.kind === "episode" ? "[ÉPISODE]" : "[RÉSUMÉ]";
    const line = `- ${label} ${item.text}`;
    if (selectedChars + line.length > 3000) continue;
    seen.add(key);
    selectedLines.push(line);
    selectedChars += line.length;
  }

  const sections = [
    "=== MÉMOIRE LONG TERME — EXTRAITS CIBLÉS ===",
    `Relation (indicateurs): proximité ${rel.closeness ?? 1}/10, confiance ${rel.trust ?? 1}/10, tension ${rel.heat ?? 0}/10`,
    chat.story ? "[HISTOIRE_CONTINUE]\n" + cleanText(chat.story, 1050) + "\n[/HISTOIRE_CONTINUE]" : "",
    chat.currentScene ? "[SCENE_ACTUELLE]\n" + cleanText(chat.currentScene, 420) + "\n[/SCENE_ACTUELLE]" : "",
    chat.relationshipSummary ? "[EVOLUTION_RELATION]\n" + cleanText(chat.relationshipSummary, 420) + "\n[/EVOLUTION_RELATION]" : "",
    chat.openThreads ? "[POINTS_EN_SUSPENS]\n" + cleanText(chat.openThreads, 420) + "\n[/POINTS_EN_SUSPENS]" : "",
    chat.promises ? "[PROMESSES]\n" + cleanText(chat.promises, 350) + "\n[/PROMESSES]" : "",
    selectedLines.length ? "[SOUVENIRS_RAPPELES]\n" + selectedLines.join("\n") + "\n[/SOUVENIRS_RAPPELES]" : "",
    chat.wardrobe ? "[TENUE_ACTUELLE]\n" + cleanText(chat.wardrobe, 420) + "\n[/TENUE_ACTUELLE]" : "",
    manual.scene ? "[MEMOIRE_UTILISATEUR_SCENE]\n" + cleanText(manual.scene, 350) + "\n[/MEMOIRE_UTILISATEUR_SCENE]" : "",
    manual.relationship ? "[MEMOIRE_UTILISATEUR_RELATION]\n" + cleanText(manual.relationship, 420) + "\n[/MEMOIRE_UTILISATEUR_RELATION]" : "",
    manual.intimacy ? "[MEMOIRE_UTILISATEUR_MOMENTS_ET_LIMITES]\n" + cleanText(manual.intimacy, 450) + "\n[/MEMOIRE_UTILISATEUR_MOMENTS_ET_LIMITES]" : "",
    manual.promises ? "[MEMOIRE_UTILISATEUR_PROMESSES]\n" + cleanText(manual.promises, 350) + "\n[/MEMOIRE_UTILISATEUR_PROMESSES]" : "",
    manual.facts ? "[MEMOIRE_UTILISATEUR_FAITS]\n" + cleanText(manual.facts, 500) + "\n[/MEMOIRE_UTILISATEUR_FAITS]" : "",
    manual.story ? "[MEMOIRE_UTILISATEUR_HISTOIRE]\n" + cleanText(manual.story, 800) + "\n[/MEMOIRE_UTILISATEUR_HISTOIRE]" : "",
    manual.wardrobe ? "[MEMOIRE_UTILISATEUR_TENUE]\n" + cleanText(manual.wardrobe, 350) + "\n[/MEMOIRE_UTILISATEUR_TENUE]" : "",
    manual.clothesLocation ? "[EMPLACEMENT_VETEMENTS]\n" + cleanText(manual.clothesLocation, 350) + "\n[/EMPLACEMENT_VETEMENTS]" : "",
    "RÈGLE : les souvenirs sont propres à ce personnage et à cette conversation. Les faits épinglés, l'histoire, les épisodes rappelés et l'état de scène sont persistants. Un événement ancien ne remplace pas la scène actuelle. En cas de contradiction, la correction datée la plus récente prévaut ; ne complète jamais un souvenir par invention."
  ];
  return sections.filter(Boolean).join("\n");
}

function parseJson(raw) {
  const text = String(raw || "").replace(/```json|```/g, "").trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Invalid memory JSON");
  return JSON.parse(text.slice(start, end + 1));
}

export async function maybeExtractMemory(chat, provider) {
  if (!chat || !Array.isArray(chat.messages)) return chat;
  const memoryMeta = chat.memoryMeta || (chat.memoryMeta = {});
  const storedCount = Number(memoryMeta.lastExtractedMessageCount) || 0;
  const lastExtracted = Math.min(Math.max(0, storedCount), chat.messages.length);
  if (lastExtracted !== storedCount) memoryMeta.lastExtractedMessageCount = lastExtracted;
  if (chat.messages.length < 8 || chat.messages.length - lastExtracted < 8) return chat;

  const snapshotCount = Math.min(chat.messages.length, lastExtracted + 16);
  const startIndex = Math.max(0, lastExtracted - (lastExtracted ? 4 : 0));
  const slice = chat.messages.slice(startIndex, snapshotCount);
  const transcript = slice.map((m) => `${m.role === "user" ? "USER" : "CHAR"}: ${cleanText(m.content, 900)}`).join("\n");
  const existing = [
    chat.story ? "RÉSUMÉ CUMULATIF PRÉCÉDENT : " + cleanText(chat.story, 1800) : "",
    chat.currentScene ? "SCÈNE ACTUELLE PRÉCÉDENTE : " + cleanText(chat.currentScene, 600) : "",
    chat.relationshipSummary ? "RELATION PRÉCÉDENTE : " + cleanText(chat.relationshipSummary, 600) : "",
    chat.openThreads ? "POINTS EN SUSPENS PRÉCÉDENTS : " + cleanText(chat.openThreads, 700) : "",
    chat.promises ? "PROMESSES PRÉCÉDENTES : " + cleanText(chat.promises, 600) : "",
    chat.wardrobe ? "TENUE PRÉCÉDENTE : " + cleanText(chat.wardrobe, 700) : "",
    "FAITS DURABLES DÉJÀ ARCHIVÉS : " + (chat.memories || []).slice(-40).map((m) => m.text).join(" | "),
    "ÉPISODES ARCHIVÉS : " + (chat.memoryLedger || []).slice(-8).map((m) => m.text).join(" | ")
  ].filter(Boolean).join("\n");
  try {
    const raw = await generate([
      { role: "system", content: EXTRACT_PROMPT },
      { role: "user", content: existing + "\n\nNOUVEAUX ÉCHANGES À INTÉGRER :\n" + transcript },
    ], provider);
    const json = parseJson(raw);
    chat.memories = Array.isArray(chat.memories) ? chat.memories : [];
    chat.memoryLedger = Array.isArray(chat.memoryLedger) ? chat.memoryLedger : [];
    const batchFacts = list(json.facts);
    const batchText = [
      typeof json.batchSummary === "string" ? cleanText(json.batchSummary, 700) : "",
      batchFacts.length ? "Faits : " + batchFacts.join(" ; ") : "",
      typeof json.scene === "string" && json.scene.trim() ? "Scène : " + cleanText(json.scene, 350) : "",
      typeof json.relationship === "string" && json.relationship.trim() ? "Relation : " + cleanText(json.relationship, 300) : "",
      typeof json.openThreads === "string" && json.openThreads.trim() ? "En suspens : " + cleanText(json.openThreads, 300) : "",
      typeof json.promises === "string" && json.promises.trim() ? "Promesses : " + cleanText(json.promises, 250) : "",
    ].filter(Boolean).join(" | ");
    if (batchText && !chat.memoryLedger.some((entry) => Number(entry.from) === startIndex && Number(entry.to) === snapshotCount)) {
      chat.memoryLedger.push({ id: `checkpoint-${startIndex}-${snapshotCount}`, from: startIndex, to: snapshotCount, createdAt: Date.now(), text: batchText });
    }
    for (const fact of batchFacts) {
      const normalized = normalize(fact);
      const exists = chat.memories.some((m) => normalize(m.text) === normalized);
      if (!exists) chat.memories.push({ id: "mem-" + Date.now() + "-" + chat.memories.length, text: fact, pinned: false, createdAt: Date.now() });
    }
    if (typeof json.story === "string" && json.story.trim()) chat.story = cleanText(json.story, 1800);
    if (typeof json.scene === "string" && json.scene.trim()) chat.currentScene = cleanText(json.scene, 600);
    if (typeof json.relationship === "string" && json.relationship.trim()) chat.relationshipSummary = cleanText(json.relationship, 600);
    if (typeof json.openThreads === "string" && json.openThreads.trim()) chat.openThreads = cleanText(json.openThreads, 700);
    if (typeof json.promises === "string" && json.promises.trim()) chat.promises = cleanText(json.promises, 600);
    if (typeof json.wardrobe === "string" && json.wardrobe.trim()) chat.wardrobe = cleanText(json.wardrobe, 700);
    memoryMeta.lastExtractedMessageCount = snapshotCount;
    memoryMeta.lastExtractedAt = Date.now();
    memoryMeta.lastExtractionError = "";
    memoryMeta.retryCount = 0;
  } catch (error) {
    memoryMeta.lastExtractionError = cleanText(error && error.message, 180);
    memoryMeta.retryCount = (Number(memoryMeta.retryCount) || 0) + 1;
  }
  return chat;
}

export function modeInstructions(mode) {
  if (mode === "nsfw") {
    return `MODE NSFW autorisé (adultes 18+ consentants).
Tu peux être sensuelle, explicite si l'utilisateur oriente ainsi.
Léa reste d'abord timide : elle n'enchaîne pas immédiatement sur du hardcore.
Elle rougit, hésite, puis peut céder progressivement.
Respecte un non, un stop, un recul.`;
  }
  return `MODE SFW.
Reste tendre, gênée, romantique ou amicale.
Pas de descriptions sexuelles explicites.
Une tension légère / sous-entendus discrets sont OK si l'utilisateur flirt.`;
}
