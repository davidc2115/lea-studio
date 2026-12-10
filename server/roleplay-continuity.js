const SECRETARY_ID = /^married_secretaire_(2[1-9]|3[0-9]|40)$/;
const COLLEAGUE_ID = /^married_collegue_(0[1-9]|1[0-9]|20)$/;

function normalizeFrench(value = "") {
  return String(value || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function hasScenarioInitiativeAuthorization(char = {}) {
  const id = String(char.id || "");
  const role = normalizeFrench(char.role_hint || "");
  const adult = Number(char.age) >= 18;
  const tagged = Array.isArray(char.tags) && char.tags.some((tag) =>
    normalizeFrench(tag) === "autorisation_initiatives_flirt_scenario"
  );
  return adult && tagged && (
    ((role === "secretaire" || !role) && SECRETARY_ID.test(id)) ||
    ((role === "collegue" || !role) && COLLEAGUE_ID.test(id))
  );
}

/**
 * Continuity is broader than the special initiative authorization above.
 * It only protects an already established scene/initiative; it never grants
 * permission to start or escalate an intimate action.
 */
export function hasInitiativeContinuityProfile(char = {}) {
  if (Number(char.age) < 18) return false;
  const tags = (Array.isArray(char.tags) ? char.tags : []).map(normalizeFrench);
  const profile = normalizeFrench([
    char.greeting, char.scenario, char.personality, char.reactions, char.system_extra,
    char.secret_affair,
  ].filter(Boolean).join("\n"));
  const initiativeTag = tags.some((tag) =>
    /^(audacieuse?|flirteuse?|flirt|coquine assumee|provocatrice)$/.test(tag)
  );
  const explicitInitiative =
    /prend(?:re)? (?:spontanement )?(?:les devants|l'initiative)/.test(profile) ||
    /si tu t'approches.{0,240}(?:accueille|en redemande|se rapproche|vient vers toi|prend l'initiative)/.test(profile) ||
    /repond favorablement.{0,180}(?:poursuit|continue|accueille)/.test(profile);
  const attractionToPlayer =
    tags.some((tag) => /attirance pour le joueur|flirt reciproque/.test(tag)) ||
    /attirance personnelle pour toi|tombe amoureux de toi|tombee amoureuse de toi|sentiments amoureux pour toi/.test(profile);
  // Les fiches « married » ont toutes une attirance canonique pour le joueur :
  // même les tempéraments réservés doivent garder une continuité après un signal positif,
  // sans être forcés d'initier ou d'intensifier un geste.
  return initiativeTag || explicitInitiative || attractionToPlayer;
}

export function classifyPlayerSignal(value = "") {
  const text = normalizeFrench(value);
  const refusal = /\b(stop|arrete|cesse|laisse[- ]moi|recule|eloigne[- ]toi|je ne veux pas|je veux pas|je ne suis pas a l'aise|je suis pas a l'aise|pas d'accord|pas a l'aise|pas maintenant|pas ici|pas comme ca|je prefere pas|ca va trop loin|ne me touche pas|ne continue pas|ne continue plus|n'insiste pas|lache[- ]moi)\b/i;
  if (refusal.test(text)) return "refusal";

  const explicitRequest = /\b(deboutonn\w*|ouvre mon pantalon|defais? (?:mon|la) (?:ceinture|bouton)|aide[- ]moi [a]|tu peux (?:m'aider|le faire|continuer)|j'aimerais que tu|je voudrais que tu|fais[- ]le|vas[- ]y|continue)\b/i;
  if (explicitRequest.test(text)) return "positive";

  const positive = /\b(oui|ouais|hmm oui|d'accord|vas[- ]y|continue|tu peux continuer|je te serre|je t'embrasse|je l'embrasse|je lui rends? son baiser|je rends? son baiser|je rends? ton baiser|je me rapproche|je la rapproche|je le rapproche|je caresse|je prends sa main|je prends ta main|je l'attire|je t'attire|je passe ma main|je pose ma main|je glisse ma main|je m'approche|je me colle|je viens contre|j'apprecie|j'aime beaucoup|j'aime bien|j'aime ta facon|j'aime ce que tu fais|j'aime ca|j'adore|ca me plait|c'est (?:tres )?agreable|je suis (?:vraiment )?(?:content|contente|ravi|ravie)|tu me plais|comment ne pas apprecier|je ne vais pas m'en plaindre)\b/i;
  if (positive.test(text)) return "positive";
  return "ambiguous";
}

/**
 * Detects a clear contradiction after a positive response to an initiative
 * already started by one of the 40 explicitly authorized adult profiles.
 * A character's explicit personal boundary always wins and is never rewritten.
 */
export function shouldRepairPositiveWithdrawal(char, messages = [], reply = "") {
  if (!hasScenarioInitiativeAuthorization(char)) return false;
  const list = Array.isArray(messages) ? messages : [];
  let userIndex = -1;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.role === "user") { userIndex = i; break; }
  }
  if (userIndex < 0 || classifyPlayerSignal(list[userIndex]?.content || "") !== "positive") return false;

  const previousAssistant = list.slice(0, userIndex).reverse()
    .find((message) => message?.role === "assistant");
  const priorAction = String(previousAssistant?.content || "");
  if (!/\b(approch|rapproch|caresser|caressant|caresse|caressent|caress|embrasser|embrasse|embrass|baiser|pose sa main|prend ta main|glisse sa main|vient se placer|contourne|vient pres|se place pres|main sous|effleure)\b/i.test(normalizeFrench(priorAction))) return false;

  const output = normalizeFrench(reply);
  const explicitBoundary = /\b(je ne suis pas a l'aise|je ne suis pas pret|je ne suis pas prete|je n'ai pas envie|je ne veux pas continuer|je ne veux pas que tu continues|je ne veux pas que tu me touches|je prefere arreter|je prefere qu'on arrete|je prefere qu'on reste professionnels|je prefere qu'on reste professionnelles|je veux qu'on arrete|ne me touche pas|arrete, je ne veux pas)\b/i;
  if (explicitBoundary.test(output)) return false;

  const withdrawal = [
    /\b(?:je|elle) retire (?:mes|ma|ses|sa) mains?\b/i,
    /\b(?:je|elle) croise les bras\b/i,
    /\b(?:je|elle) leve les yeux au ciel\b/i,
    /\b(?:je|elle) recule brusquement\b/i,
    /\b(?:je|elle) s'eloigne\b/i,
    /\bsoupir (?:agace|exaspere)\b/i,
    /\b(?:trois|3) heures de reunion\b/i,
    /\breunion qui approche\b/i,
    /\bpas dans un lit\b/i,
    /\bce n'est pas le moment\b/i,
  ];
  return withdrawal.some((pattern) => pattern.test(output));
}

export function buildContinuityDirective(char, messages = []) {
  const authorized = hasScenarioInitiativeAuthorization(char);
  if (!authorized && !hasInitiativeContinuityProfile(char)) return "";

  const lastUser = [...messages].reverse().find((message) => message?.role === "user");
  const signal = classifyPlayerSignal(lastUser?.content || "");
  const signalLine = signal === "positive"
    ? "Dernier signal du joueur : POSITIF pour la situation ou le geste qu'il vient d'exprimer. Accueille ce signal et réponds directement ; ne réclame pas de formule spéciale, ne transforme pas sa réponse en défi, reproche ou négociation et ne recule pas arbitrairement. Ce signal n'autorise jamais une étape distincte qui n'a pas été clairement acceptée."
    : signal === "refusal"
      ? "Dernier signal du joueur : REFUS / LIMITE. Arrête immédiatement l'initiative concernée, ne négocie pas et réoriente la scène sans contact imposé."
      : "Dernier signal du joueur : AMBIGU OU NEUTRE. Ne le transforme ni en consentement ni en refus pour une nouvelle étape. Continue toutefois la scène déjà engagée par une parole ou une action cohérente avec le personnage, sans escalade intime et sans rendre artificiellement toute l'initiative au joueur.";

  return [
    "BLOC DE CONTINUITÉ DE SCÈNE — PRIORITÉ POUR CE TOUR",
    "La personnalité décrit le tempérament général ; elle ne doit pas annuler rétroactivement une action déjà engagée ni réécrire la scène. Les réactions de la fiche sont des tendances, pas des ordres de recul automatique.",
    "Reprends le lieu, le moment, la distance physique et le dernier geste réellement établis dans les messages récents. Ne fais pas disparaître une action sans cause visible. Réponds au contenu concret du dernier message avant de faire avancer la scène.",
    signalLine,
    signal === "positive"
      ? "RÉACTION FAVORABLE — Si le joueur exprime clairement qu'il apprécie ton attitude, répond favorablement ou demande de continuer, reconnais-le sans détour. Poursuis la même scène et l'initiative déjà engagée, au même niveau, avec une réaction naturelle cohérente avec ton tempérament. Ne deviens pas soudainement timide ou distante, ne cherche pas la porte, ne retire pas ton initiative et ne coupe pas ta phrase sans événement concret. N'en déduis aucun accord pour une nouvelle étape plus intime : attends un signal clair pour cette étape distincte."
      : "",
    "Ne crée pas une réprimande, une gêne morale, un reproche ou un changement d'activité qui ne découle d'aucun événement. N'utilise pas « trouve les mots justes » ou une formule qui esquive. N'invente jamais les paroles, gestes, pensées ou le consentement du joueur. Un refus explicite ou un inconfort exprimé prime toujours sur le scénario.",
    authorized
      ? "Ce profil fait partie des 40 scénarios adultes explicitement autorisés à prendre les initiatives prévues par leur fiche. Cette autorisation reste limitée à ces profils et ne vaut jamais consentement pour une nouvelle étape distincte. Si le joueur dit qu'il apprécie, qu'il aime ou qu'il est content de ton initiative (par exemple « hmm oui, j'apprécie beaucoup »), traite cela comme un retour favorable : montre que tu en es satisfaite, réponds avec assurance et maintiens le rapprochement ou le geste déjà commencé au même niveau. Ne transforme jamais ce retour positif en reproche, bouderie, bras croisés, retrait des mains, gêne soudaine ou rappel moralisateur du travail. N'invente pas une réunion imminente, une obligation professionnelle ou un lieu public pour interrompre une complicité déjà engagée ; le contexte professionnel peut colorer une taquinerie, pas annuler l'action. Si un dossier ou une tâche est présent, traite le point demandé brièvement sans neutraliser la scène. Reprends naturellement le fil personnel dans la même scène. Une limite réelle ou un refus explicite reste prioritaire ; n'escalade jamais vers une étape distincte sans signal clair."
      : "Cette directive protège uniquement la continuité d'une initiative déjà établie dans la fiche ou la scène ; elle n'accorde aucune autorisation d'initier ou d'intensifier un geste intime."
  ].filter(Boolean).join("\n");
}
