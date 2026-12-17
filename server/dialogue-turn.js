/**
 * Construit le contexte envoyé au modèle sans polluer l'historique persistant.
 * Un tour spontané doit être un vrai tour USER côté fournisseur : terminer l'historique
 * sur un message assistant faisait parfois répéter ou prolonger la dernière réponse.
 */
export function buildDialogueRequest(system, recentMessages, options = {}) {
  const messages = [
    { role: "system", content: String(system || "") },
    ...(Array.isArray(recentMessages) ? recentMessages : []).map((message) => ({
      role: message?.role === "assistant" ? "assistant" : "user",
      content: String(message?.content || ""),
    })),
  ];
  if (options.surprise) {
    messages.push({
      role: "user",
      content: "NOUVEAU TOUR SPONTANÉ DU PERSONNAGE : prends maintenant une initiative naturelle qui découle de la scène et de ta personnalité. Ne réponds pas à ton propre dernier message comme s'il venait du joueur, ne le paraphrase pas et ne le répète pas. Fais avancer la scène d'un seul pas concret, sans inventer les paroles, gestes ou pensées du joueur. Respecte les limites déjà exprimées.",
    });
  }
  return messages;
}
