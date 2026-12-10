import { generate } from "./providers.js";

const EXTRACT_PROMPT = `Tu maintiens la mémoire durable et la continuité d'une conversation de fiction.
Réponds UNIQUEMENT avec un objet JSON valide, sans Markdown :
{
  "facts": ["faits durables nouveaux ou corrigés, 6 maximum"],
  "story": "résumé cumulatif très compact de l'histoire, des événements importants et de leur ordre",
  "scene": "état exact de la scène en cours : lieu, moment, personnes présentes, action en cours",
  "relationship": "évolution réelle et nuancée de la relation, sans inventer",
  "openThreads": "promesses, sujets en attente, questions non résolues, projets annoncés",
  "promises": "promesses réellement faites et par qui",
  "wardrobe": "état actuel des vêtements et emplacement des vêtements retirés, uniquement si changé",
  "mood": "humeur actuelle clairement établie"
}
RÈGLES :
- Lis le résumé précédent et les faits existants avant de les mettre à jour. Le résumé "story" doit les conserver et intégrer les nouveaux événements sans effacer l'histoire antérieure.
- Ne transforme jamais une hypothèse, une suggestion ou une question en fait établi.
- Conserve les noms, liens entre personnages, événements marquants, préférences, limites, décisions, promesses et changements de situation.
- Si une information nouvelle corrige une ancienne, indique clairement la correction dans le résumé et les faits ; ne conserve pas les deux versions comme si elles étaient vraies.
- N'efface pas un fait durable parce qu'il n'est pas répété dans le dernier extrait.
- "scene" décrit uniquement la situation actuelle, pas une ancienne scène. Ne change le lieu ou le moment que si le transcript l'établit.
- Pour "wardrobe", ne retourne une valeur que si le transcript établit un changement explicite. Indique ce que le personnage porte et où sont les vêtements déplacés.
- Les champs sans changement peuvent être omis ou renvoyés à leur valeur précédente.
- Max 6 faits courts. Chaque champ doit rester concis et factuel. Pas de prose hors JSON.`;

const cleanText = (value, max) => String(value || "").trim().slice(0, max);
const list = (value, maxItems = 6, maxLength = 220) =>
  (Array.isArray(value) ? value : []).map((item) => cleanText(item, maxLength)).filter(Boolean).slice(0, maxItems);

export function recentWindow(messages, n = 16) {
  return (Array.isArray(messages) ? messages : []).slice(-n);
}

export function buildMemoryBlock(chat = {}) {
  const memories = Array.isArray(chat.memories) ? chat.memories : [];
  const summaries = Array.isArray(chat.summaries) ? chat.summaries : [];
  const pinned = memories.filter((m) => m && m.pinned).slice(-30).map((m) => `- [PIN] ${cleanText(m.text, 240)}`);
  const facts = memories.filter((m) => m && !m.pinned).slice(-40).map((m) => `- ${cleanText(m.text, 220)}`);
  const ledger = Array.isArray(chat.memoryLedger) ? chat.memoryLedger : [];
  const ledgerLines = ledger.slice(-12).map((entry) => {
    const range = Number.isFinite(Number(entry.from)) && Number.isFinite(Number(entry.to))
      ? `[échanges ${entry.from + 1}–${entry.to}]` : "[chronologie]";
    return `- ${range} ${cleanText(entry.text, 420)}`;
  });
  const rel = chat.relationship || {};
  const manual = chat.manualMemory || {};
  const sections = [
    "=== MÉMOIRE LONG TERME — SOURCE DE CONTINUITÉ ===",
    `Relation (indicateurs): proximité ${rel.closeness ?? 1}/10, confiance ${rel.trust ?? 1}/10, tension ${rel.heat ?? 0}/10`,
    chat.story ? "[HISTOIRE_CONTINUE]\n" + cleanText(chat.story, 1800) + "\n[/HISTOIRE_CONTINUE]" : "",
    chat.currentScene ? "[SCENE_ACTUELLE]\n" + cleanText(chat.currentScene, 600) + "\n[/SCENE_ACTUELLE]" : "",
    chat.relationshipSummary ? "[EVOLUTION_RELATION]\n" + cleanText(chat.relationshipSummary, 600) + "\n[/EVOLUTION_RELATION]" : "",
    chat.openThreads ? "[POINTS_EN_SUSPENS]\n" + cleanText(chat.openThreads, 700) + "\n[/POINTS_EN_SUSPENS]" : "",
    chat.promises ? "[PROMESSES]\n" + cleanText(chat.promises, 600) + "\n[/PROMESSES]" : "",
    pinned.length ? "[SOUVENIRS_EPINGLES]\n" + pinned.join("\n") + "\n[/SOUVENIRS_EPINGLES]" : "",
    facts.length ? "[FAITS_MEMORISES]\n" + facts.join("\n") + "\n[/FAITS_MEMORISES]" : "",
    ledgerLines.length ? "[CHRONOLOGIE_DURABLE]\n" + ledgerLines.join("\n") + "\n[/CHRONOLOGIE_DURABLE]" : "",
    chat.wardrobe ? "[TENUE_ACTUELLE]\n" + cleanText(chat.wardrobe, 700) + "\n[/TENUE_ACTUELLE]" : "",
    summaries.length ? "[RESUMES_SCENES]\n" + summaries.slice(-8).map((s) => "- " + cleanText(s && s.text, 260)).join("\n") + "\n[/RESUMES_SCENES]" : "",
    manual.scene ? "[MEMOIRE_UTILISATEUR_SCENE]\n" + cleanText(manual.scene, 500) + "\n[/MEMOIRE_UTILISATEUR_SCENE]" : "",
    manual.relationship ? "[MEMOIRE_UTILISATEUR_RELATION]\n" + cleanText(manual.relationship, 600) + "\n[/MEMOIRE_UTILISATEUR_RELATION]" : "",
    manual.intimacy ? "[MEMOIRE_UTILISATEUR_MOMENTS_ET_LIMITES]\n" + cleanText(manual.intimacy, 700) + "\n[/MEMOIRE_UTILISATEUR_MOMENTS_ET_LIMITES]" : "",
    manual.promises ? "[MEMOIRE_UTILISATEUR_PROMESSES]\n" + cleanText(manual.promises, 600) + "\n[/MEMOIRE_UTILISATEUR_PROMESSES]" : "",
    manual.facts ? "[MEMOIRE_UTILISATEUR_FAITS]\n" + cleanText(manual.facts, 800) + "\n[/MEMOIRE_UTILISATEUR_FAITS]" : "",
    manual.story ? "[MEMOIRE_UTILISATEUR_HISTOIRE]\n" + cleanText(manual.story, 1600) + "\n[/MEMOIRE_UTILISATEUR_HISTOIRE]" : "",
    manual.wardrobe ? "[MEMOIRE_UTILISATEUR_TENUE]\n" + cleanText(manual.wardrobe, 500) + "\n[/MEMOIRE_UTILISATEUR_TENUE]" : "",
    manual.clothesLocation ? "[EMPLACEMENT_VETEMENTS]\n" + cleanText(manual.clothesLocation, 500) + "\n[/EMPLACEMENT_VETEMENTS]" : "",
    "RÈGLE DE MÉMOIRE : les faits, la chronologie, les promesses et l'état de scène ci-dessus sont persistants. Ne les contredis pas et ne réinitialise pas la relation ou la scène sans événement explicite. En cas de doute, conserve le dernier état établi et pose une seule question ciblée si nécessaire."
  ];
  return sections.filter(Boolean).join("\n");
}

function parseJson(raw) {
  const text = String(raw || "").replace(/```json|\`\`\`/g, "").trim();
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
  // Extract after each 8 newly accumulated messages, not on fragile modulo boundaries.
  if (chat.messages.length < 8 || chat.messages.length - lastExtracted < 8) return chat;

  // Process every pending message in bounded batches; never skip a long stretch of conversation.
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
    "FAITS DURABLES DÉJÀ ARCHIVÉS : " + (chat.memories || []).slice(-30).map((m) => m.text).join(" | "),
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
      const normalized = fact.toLocaleLowerCase("fr").replace(/[\s.,;:!?]+/g, " ").trim();
      const exists = chat.memories.some((m) =>
        String(m.text || "").toLocaleLowerCase("fr").replace(/[\s.,;:!?]+/g, " ").trim() === normalized
      );
      if (!exists) chat.memories.push({ id: "mem-" + Date.now() + "-" + chat.memories.length, text: fact, pinned: false, createdAt: Date.now() });
    }
    // Keep the complete memory archive; only the compact active view is sent to the model.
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
    // Keep all existing memory and let the server schedule a bounded background retry.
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
