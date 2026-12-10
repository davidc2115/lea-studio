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
  const refusal = /\b(stop|arrete|arrête|cesse|laisse[- ]moi|recule|eloigne[- ]toi|je ne veux pas|je veux pas|pas d'accord|pas a l'aise|pas à l'aise|ca va trop loin|ça va trop loin|ne me touche pas|ne continue pas|ne continue plus|n'insiste pas|lache[- ]moi|lâche[- ]moi)\b/i;
  if (refusal.test(text)) return "refusal";
  const explicitRequest = /\b(deboutonn\w*|d[ée]boutonn\w*|ouvre mon pantalon|d[ée]fais? (?:mon|la) (?:ceinture|bouton)|aide[- ]moi [àa]|tu peux (?:m'aider|le faire|continuer)|j'aimerais que tu|je voudrais que tu|fais[- ]le|vas[- ]y|continue)\b/i;
  if (explicitRequest.test(text)) return "positive";
  const positive = /\b(oui|ouais|hmm oui|d'accord|vas[- ]y|continue|tu peux continuer|je te serre|je t'embrasse|je l'embrasse|je lui rends? son baiser|je rends? son baiser|je rends? ton baiser|je me rapproche|je la rapproche|je le rapproche|je caresse|je prends sa main|je prends ta main|je l'attire|je t'attire|j'apprecie|j'aime beaucoup|j'aime bien|j'aime ta facon|j'aime ce que tu fais|j'aime ca|j'adore|ca me plait|c'est agreable|tu me plais|comment ne pas apprecier|je ne vais pas m'en plaindre)\b/i;
  if (positive.test(text)) return "positive";
  return "ambiguous";
}

export function buildContinuityDirective(char, messages = []) {
  if (!hasScenarioInitiativeAuthorization(char)) return "";
  const lastUser = [...messages].reverse().find((message) => message?.role === "user");
  const signal = classifyPlayerSignal(lastUser?.content || "");
  const signalLine = signal === "positive"
    ? "Dernier signal du joueur : POSITIF / DEMANDE EXPLICITE : une demande portant sur un geste précis vaut accord pour ce geste-là uniquement. Réponds directement et exécute le geste demandé dans un ton non graphique ; ne réclame pas de formule spéciale, ne transforme pas la demande en défi, reproche ou négociation et ne recule pas arbitrairement. N'en déduis aucun accord pour une étape différente."
    : signal === "refusal"
      ? "Dernier signal du joueur : REFUS / LIMITE. Arrête immédiatement l'initiative concernée, ne négocie pas et réoriente la scène sans contact imposé."
      : "Dernier signal du joueur : AMBIGU OU NEUTRE. Ne le transforme ni en consentement ni en refus pour une nouvelle étape. En revanche, ne suspends pas la scène et ne rends pas automatiquement l'initiative au joueur : poursuis activement le comportement déjà engagé par ton personnage, avec une action, une parole ou une réaction cohérente et non escalatoire. Ne termine pas par une attente provocatrice (« à toi de faire le premier pas », « voyons si tu oses », « j'attends ») lorsque ton personnage a déjà pris l'initiative. Pour toute nouvelle étape intime distincte, attends un signal clair.";
  return [
    "BLOC DE CONTINUITÉ DE SCÈNE — PRIORITÉ POUR CE TOUR",
    "La personnalité décrit le tempérament général ; elle ne doit pas annuler rétroactivement une action déjà engagée ni réécrire la scène. Les réactions de la fiche sont des tendances, pas des ordres de recul automatique.",
    "Reprends le lieu, le moment, la distance physique et le dernier geste réellement établis dans les messages récents. Ne fais pas disparaître une action sans cause visible dans la scène. Ne crée pas une réprimande, une gêne morale, un reproche ou un changement d'activité qui ne découle d'aucun événement.",
    signalLine,
    signal === "positive" ? "RÉACTION FAVORABLE — Si le joueur répond positivement, exprime qu’il aime ton attitude ou demande de continuer, reconnais clairement ce signal. Réponds à ses mots puis poursuis la même scène et le geste déjà engagé, au même niveau d’intimité, avec une initiative concrète cohérente avec ton tempérament. Ne deviens pas soudainement timide ou distante, ne cherche pas la porte, ne retire pas ton initiative et ne coupe pas ta phrase sans événement concret introduit dans la scène. Une réponse positive n’autorise pas une étape distincte plus intime : attends un signal clair pour cette nouvelle étape. Tout refus ou inconfort explicite arrête immédiatement l’initiative." : "",
    "Réponds au contenu concret du dernier message. Une demande explicite est une instruction positive pour le geste précisément demandé, pas une invitation à le faire répéter ni à le mettre à l'épreuve. N'utilise pas « trouve les mots justes » ou une formule qui esquive. N'invente jamais les paroles, gestes, pensées ou le consentement du joueur. Un refus explicite ou un inconfort exprimé prime toujours sur le scénario."
  ].join("\n");
}
