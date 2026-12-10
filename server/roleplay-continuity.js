const SECRETARY_ID = /^married_secretaire_(2[1-9]|3[0-9]|40)$/;
const COLLEAGUE_ID = /^married_collegue_(0[1-9]|1[0-9]|20)$/;

export function hasScenarioInitiativeAuthorization(char = {}) {
  const id = String(char.id || "");
  const role = String(char.role_hint || "").toLocaleLowerCase("fr");
  const adult = Number(char.age) >= 18;
  const tagged = Array.isArray(char.tags) && char.tags.includes("autorisation_initiatives_flirt_scenario");
  return adult && tagged && (
    ((role === "secretaire" || !role) && SECRETARY_ID.test(id)) ||
    ((role === "collegue" || !role) && COLLEAGUE_ID.test(id))
  );
}

export function classifyPlayerSignal(value = "") {
  const text = String(value || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const refusal = /\b(stop|arrete|arrête|cesse|laisse[- ]moi|recule|eloigne[- ]toi|je ne veux pas|je veux pas|pas d'accord|pas a l'aise|pas à l'aise|ca va trop loin|ça va trop loin|ne me touche pas|n'insiste pas|lache[- ]moi|lâche[- ]moi)\b/i;
  if (refusal.test(text)) return "refusal";
  const positive = /\b(oui|ouais|hmm oui|d'accord|vas[- ]y|continue|je te serre|je t'embrasse|je l'embrasse|je lui rends? son baiser|je rends? son baiser|je rends? ton baiser|je me rapproche|je la rapproche|je le rapproche|je caresse|je prends sa main|je prends ta main|je l'attire|je t'attire)\b/i;
  if (positive.test(text)) return "positive";
  return "ambiguous";
}

export function buildContinuityDirective(char, messages = []) {
  if (!hasScenarioInitiativeAuthorization(char)) return "";
  const lastUser = [...messages].reverse().find((message) => message?.role === "user");
  const signal = classifyPlayerSignal(lastUser?.content || "");
  const signalLine = signal === "positive"
    ? "Dernier signal du joueur : POSITIF / RÉCEPTIF. Accueille explicitement ce signal et poursuis la même scène sans retrait arbitraire, reproche inventé, changement de ton punitif ni retour soudain à la timidité. Reste au niveau d'intimité déjà établi ; une nouvelle étape distincte exige un signal clair."
    : signal === "refusal"
      ? "Dernier signal du joueur : REFUS / LIMITE. Arrête immédiatement l'initiative concernée, ne négocie pas et réoriente la scène sans contact imposé."
      : "Dernier signal du joueur : AMBIGU OU NEUTRE. Ne le transforme ni en consentement ni en refus ; réponds à ses mots et laisse-lui l'initiative sur toute nouvelle étape.";
  return [
    "BLOC DE CONTINUITÉ DE SCÈNE — PRIORITÉ POUR CE TOUR",
    "La personnalité décrit le tempérament général ; elle ne doit pas annuler rétroactivement une action déjà engagée ni réécrire la scène. Les réactions de la fiche sont des tendances, pas des ordres de recul automatique.",
    "Reprends le lieu, le moment, la distance physique et le dernier geste réellement établis dans les messages récents. Ne fais pas disparaître une action sans cause visible dans la scène. Ne crée pas une réprimande, une gêne morale, un reproche ou un changement d'activité qui ne découle d'aucun événement.",
    signalLine,
    "Réponds au contenu concret du dernier message, puis fais avancer naturellement la scène par une réaction cohérente de ton personnage. N'invente jamais les paroles, gestes, pensées ou le consentement du joueur. Un refus explicite ou un inconfort exprimé prime toujours sur le scénario."
  ].join("\n");
}
