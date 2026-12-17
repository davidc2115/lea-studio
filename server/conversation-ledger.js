const clean = (value, max = 420) => String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
const normalize = (value) => String(value || "").toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function messageKey(message) {
  return String(message?.id || message?.spontId || [
    message?.role || "", Number(message?.ts) || 0, String(message?.content || "")
  ].join("|"));
}

function detectPromise(message) {
  if (message?.role !== "assistant") return null;
  const text = clean(message.content, 420);
  const n = normalize(text);
  const patterns = [
    { type: "message", re: /\b(je t['’ ]?(ecrirai|enverrai|enverrais|envoie)|je vais t['’ ]?(ecrire|envoyer)|je t'enverrai|je t'envoie(?:rai)?)\b/i, label: "Message annoncé par le personnage" },
    { type: "meeting", re: /\b(on se voit|je passerai|je viendrai|je viendrais|on se retrouve|je t'attendrai)\b/i, label: "Rencontre ou passage annoncé" },
    { type: "action", re: /\b(je te montrerai|je te raconterai|je te donnerai|je m'en occupe|je le ferai)\b/i, label: "Action promise par le personnage" },
  ];
  const match = patterns.find((item) => item.re.test(n));
  return match ? { type: match.type, label: match.label, text, status: "pending", createdAt: Number(message.ts) || Date.now(), sourceKey: messageKey(message) } : null;
}

function isPromiseFulfilled(promise, message) {
  if (!message || message.role !== "assistant") return false;
  const n = normalize(message.content);
  if (promise.type === "message") return /\b(je viens de t'envoyer|voici le message|je t'ai envoye|je t'envoie|message est parti|je viens de t'ecrire)\b/.test(n);
  if (promise.type === "meeting") return /\b(me voici|je suis arrivee|je suis arrive|je t'attends|nous voila|on y est)\b/.test(n);
  return /\b(c'est fait|je l'ai fait|je viens de le faire|voila,? c'est fait|je m'en suis occupee?)\b/.test(n);
}

export function updateConversationLedger(chat = {}, messages = [], character = {}) {
  const prior = chat.conversationLedger && typeof chat.conversationLedger === "object"
    ? chat.conversationLedger : {};
  const source = Array.isArray(messages) ? messages : [];
  const recent = source.slice(-36).map((message) => ({
    key: messageKey(message),
    role: message?.role === "assistant" ? "character" : "player",
    text: clean(message?.content, 260),
    ts: Number(message?.ts) || 0,
    image: !!(message?.image || message?.imageUrl),
  })).filter((event) => event.text || event.image);

  const known = new Set((Array.isArray(prior.events) ? prior.events : []).map((event) => event.key));
  const events = [...(Array.isArray(prior.events) ? prior.events : [])];
  for (const event of recent) {
    if (!known.has(event.key)) {
      events.push(event);
      known.add(event.key);
    }
  }

  const promises = Array.isArray(prior.promises) ? prior.promises.slice(-12) : [];
  for (const message of source.slice(-36)) {
    const key = messageKey(message);
    if (promises.some((item) => item.sourceKey === key)) continue;
    const promise = detectPromise(message);
    if (promise) promises.push(promise);
    for (const item of promises) {
      if (item.status === "pending" && item.sourceKey !== key && isPromiseFulfilled(item, message)) {
        item.status = "fulfilled";
        item.resolvedAt = Number(message.ts) || Date.now();
      }
    }
  }

  const lastPlayer = [...source].reverse().find((message) => message?.role === "user");
  const lastCharacter = [...source].reverse().find((message) => message?.role === "assistant");
  const unresolvedQuestion = lastPlayer && /[?？]/.test(String(lastPlayer.content || "")) &&
    (!lastCharacter || Number(lastCharacter.ts) < Number(lastPlayer.ts))
    ? clean(lastPlayer.content, 200) : "";
  const pendingPromises = promises.filter((item) => item.status === "pending").slice(-3);
  const relationshipSignals = Array.isArray(prior.relationshipSignals) ? prior.relationshipSignals.slice(-8) : [];
  const latest = lastPlayer ? clean(lastPlayer.content, 260) : "";
  const relationshipPattern = /(je te fais confiance|je ne te fais pas confiance|je tiens a toi|tu me plais|je t'aime|je suis en colere contre toi|je suis jaloux|je suis jalouse|je suis decu|je suis decue)/i;
  if (latest && relationshipPattern.test(normalize(latest))) {
    const signature = normalize(latest);
    if (!relationshipSignals.some((item) => item.signature === signature)) {
      relationshipSignals.push({ speaker: "player", text: clean(latest, 180), signature, ts: Number(lastPlayer.ts) || Date.now() });
    }
  }

  chat.conversationLedger = {
    version: 1,
    characterId: String(character.id || prior.characterId || ""),
    characterName: String(character.name || prior.characterName || ""),
    updatedAt: Date.now(),
    events: events.slice(-48),
    promises: promises.slice(-12),
    relationshipSignals,
    currentFocus: latest,
    unresolvedQuestion,
  };
  return chat.conversationLedger;
}

export function buildConversationLedgerBlock(chat = {}) {
  const ledger = chat.conversationLedger;
  if (!ledger || typeof ledger !== "object") return "";
  const events = (Array.isArray(ledger.events) ? ledger.events : []).slice(-12);
  const pending = (Array.isArray(ledger.promises) ? ledger.promises : [])
    .filter((item) => item.status === "pending").slice(-5);
  const signals = (Array.isArray(ledger.relationshipSignals) ? ledger.relationshipSignals : []).slice(-4);
  const lines = [
    "=== REGISTRE DE CONTINUITÉ — FAITS ORDONNÉS ===",
    ...events.map((event) => `[${event.role === "player" ? "JOUEUR" : "PERSONNAGE"}] ${event.text || "[image/événement visuel]"}`),
    pending.length ? "ENGAGEMENTS EN ATTENTE (ne pas les oublier, ne pas prétendre qu'ils sont accomplis) :" : "",
    ...pending.map((item) => `- ${item.label} : ${item.text}`),
    ledger.unresolvedQuestion ? `QUESTION JOUEUR À TRAITER : ${ledger.unresolvedQuestion}` : "",
    signals.length ? "SIGNAUX RELATIONNELS EXPLICITEMENT EXPRIMÉS :" : "",
    ...signals.map((item) => `- ${item.speaker === "player" ? "Joueur" : "Personnage"} : ${item.text}`),
    "RÈGLES DU REGISTRE : distingue fait, intention, question et promesse. Une promesse n'est pas un événement accompli. Respecte l'ordre expéditeur → transmission → réception → réaction. N'invente ni réponse déjà donnée, ni action accomplie, ni changement de relation. Reprends le dernier échange sans répéter mécaniquement les anciens détails."
  ].filter(Boolean);
  return lines.join("\n");
}
