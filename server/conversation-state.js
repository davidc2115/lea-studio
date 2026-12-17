/**
 * Helpers for preserving the ordered conversation when client syncs overlap
 * and for making the model answer the user's actual latest question.
 */
export function mergeConversationMessages(persisted = [], incoming = [], resetAt = 0) {
  const cutoff = Number(resetAt) || 0;
  const merged = [];
  const seen = new Set();
  const add = (raw) => {
    if (!raw || typeof raw !== "object") return;
    const role = raw.role === "assistant" ? "assistant" : "user";
    const content = String(raw.content || "");
    if (!content.trim() && !raw.image && !raw.imageUrl) return;
    const ts = Number(raw.ts) || 0;
    // A deliberate chat clear must not be undone by a stale WebView snapshot.
    if (cutoff && ts && ts < cutoff) return;
    const id = raw.id ? "id:" + String(raw.id) : raw.spontId ? "spont:" + String(raw.spontId) : "";
    const key = id || [role, ts, content, String(raw.image || raw.imageUrl || "")].join("|");
    if (seen.has(key)) return;
    seen.add(key);
    const message = { ...raw, role, content };
    if (ts) message.ts = ts;
    merged.push({ message, order: merged.length });
  };
  for (const message of Array.isArray(persisted) ? persisted : []) add(message);
  for (const message of Array.isArray(incoming) ? incoming : []) add(message);
  // Persisted order is authoritative; append only turns missing from a stale client snapshot.
  // This keeps a reply before a later user turn even when that turn was submitted while generation was running.
  return merged.map((item) => item.message);
}

export function buildLatestTurnDirective(messages = [], options = {}) {
  if (options.surprise) return "";
  const lastUser = [...(Array.isArray(messages) ? messages : [])]
    .reverse().find((message) => message?.role === "user");
  const text = String(lastUser?.content || "").trim();
  if (!text) return "";
  const directQuestion = /[?？]/.test(text) ||
    /^(est-ce que|qui\b|quoi\b|quand\b|où\b|ou\b|comment\b|pourquoi\b|combien\b|lequel\b|laquelle\b|as-tu\b|avez-vous\b|est-il\b|est-elle\b)/i.test(text);
  if (!directQuestion) return "";
  return [
    "PRIORITÉ DU DERNIER TOUR — QUESTION À RÉSOUDRE",
    "Réponds explicitement à la question précise du joueur dès le début de ta réponse. Si elle porte sur un fait, une intention, un choix ou un événement déjà évoqué, donne une réponse claire et cohérente avec l'historique ; ne l'esquive pas par du flirt, une plaisanterie, un sous-entendu, une action physique ou un changement de sujet. Si plusieurs points sont demandés, réponds à chacun. Si tu ne connais réellement pas la réponse, dis-le simplement au lieu d'inventer.",
    "Après cette réponse seulement, poursuis éventuellement la scène d'un seul pas naturel. Garde le lieu, le moment et la distance déjà établis ; aucun déplacement, entrée chez le joueur, changement de pièce ou contact nouveau sans transition réellement introduite par l'échange. N'écris jamais les gestes, pensées ou décisions du joueur."
  ].join("\n");
}
