/*
 * Conversation : ce que le modèle lit pour écrire comme une vraie personne.
 *
 * Avant : ~13 600 caractères de consignes, puis 5 à 7 rappels (jusqu'à 2 300 caractères) collés derrière un message du
 * joueur de quelques mots. Trois défauts venaient de là, relevés dans de vraies conversations :
 *   - un rappel tournant demandait de placer un trait de la fiche à chaque réponse, sans rapport avec la scène
 *     (« l'odeur de l'essence » pendant une dispute, « ça m'agace, les réponses vagues » après une réponse claire) ;
 *   - les exemples de voix étaient recopiés mot pour mot (« Tu ranges tes livres par couleur ? ») ;
 *   - des listes de phrases interdites, qui rappellent au modèle ce qu'il ne doit pas écrire.
 * Maintenant : un caractère fixe, des réactions « quand… » qui ne sortent que si la situation arrive, des habitudes citées
 * seulement si on en parle (comme les « lorebooks » des applis de jeu de rôle), une évolution selon ce qui s'est vraiment
 * passé, et UN seul mémo avant d'écrire.
 *   character(c, group, user) → bloc « TON CARACTÈRE »
 *   evolution(c, group, msgs) → où elle en est avec lui
 *   lore(c, msgs, user)       → habitudes liées à ce qui se dit
 *   answer(msgs)              → ce que sa réponse courte veut dire
 *   note(x)                   → mémo unique collé au dernier message
 *   clean(reply, msgs)        → retire exemples recopiés et commentaires sur ses propres phrases
 */
(function () {
  "use strict";
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe");
  const bare = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo|Note de jeu|Sens de son message|Il ACCEPTE|POSITION|Écris|TON CARACT|Déjà dit|ÉTAT)[\s\S]*$/, "");
  // Légende d'image (« Hélène t'envoie une photo… ») : un événement, pas une réplique
  const photo = (m) => !!(m && m.role === "assistant" && (m.image || m.images || m.kind === "image" || /^\s*\*?[^\n«]{2,40} t['’]envoie une (?:photo|image|vidéo)/i.test(String(m.content || ""))));
  const talk = (list) => (Array.isArray(list) ? list : []).filter((m) => m && (m.role === "user" || m.role === "assistant") && bare(m.content).trim() && !photo(m));
  const V = () => window.leaVoix || null;
  const low = (t) => String(t || "").trim().replace(/^([A-ZÀ-Ý])(?=[a-zà-ÿ])/, (m) => m.toLowerCase());

  // ---------- 1. Caractère ----------
  const WHEN = [["compliment", "Quand il te fait un compliment"], ["approche", "Quand il s'approche ou flirte"], ["limite", "Quand il insiste trop"], ["jalousie", "Quand il est question d'une autre femme"], ["dispute", "Quand le ton monte"], ["distant", "Quand il s'éloigne ou se ferme"], ["humour", "Ton humour"], ["rythme", "Dans l'intimité"], ["desarme", "Ce qui te désarme"], ["agace", "Ce qui peut t'agacer"]];
  function character(c, group, user) {
    const v = V(); if (!v) return "";
    const k = v.card(c, group), t = v.traits(c, user), out = [];
    out.push("- Ta façon de parler : " + k.v + ".");
    out.push("- Ton corps parle ainsi : " + k.g + " (un seul à la fois, quand la scène l'appelle).");
    out.push("- On ne te reconnaîtrait pas dans : " + k.j + ".");
    const r = WHEN.filter(([key]) => t[key]).map(([key, w]) => w + " : " + low(t[key]));
    if (r.length) out.push("- Tes réactions, seulement quand la situation se présente (« elle » = toi) :\n  · " + r.join("\n  · "));
    return out.join("\n");
  }

  // ---------- 2. Évolution ----------
  const ARC = { lea: "timide", timide_romantique: "timide", timide_curieuse: "timide", maladroite: "timide", reveuse: "timide", froide_distante: "froide", fiere: "froide", mysterieuse: "froide", calculatrice: "froide", sarcastique: "froide",
    douce_maternelle: "douce", devouee: "douce", protectrice: "douce", clown: "vive", bavarde: "vive", petillante: "vive", sportive: "vive", rebelle: "vive", taquine_joueuse: "vive", intello: "vive", directe_assuree: "vive", jalouse_possessive: "vive",
    coquine: "audace", provocatrice: "audace", dominante: "audace", entreprenante_audacieuse: "audace", sensuelle_lente: "audace", tiraillee: "trouble", vulnerabilite_emotive: "trouble" };
  const STAGES = {
    timide: ["Tu es encore intimidée par lui : tu cherches tes mots, tu en dis un peu moins que tu n'en penses, mais tu lui réponds pour de vrai.",
      "Tu commences à te sentir bien avec lui : toujours pudique, mais tu vas au bout de tes phrases, tu oses une plaisanterie, tu soutiens son regard.",
      "Tu es en confiance : ta timidité ne reste que dans des détails ; tu lui dis les choses, tu prends parfois les devants et tu t'étonnes d'aimer ça."],
    froide: ["Tu gardes tes distances : tu écoutes, tu juges sur pièces, tu ne donnes rien gratuitement.",
      "Il a gagné ton attention : la pique est toujours là, mais tu t'intéresses à lui et un mot plus doux t'échappe, vite repris.",
      "Il compte pour toi et tu le sais : tu restes toi-même, sèche ou ironique, mais tu lui montres ce que les autres ne voient pas."],
    douce: ["Tu es attentive et chaleureuse avec lui, sans en faire trop : tu apprends encore à le lire.",
      "Tu le connais mieux : tu devines ce qu'il ne dit pas, tu lui parles aussi de toi, pas seulement de lui.",
      "Il t'est cher : ta tendresse est franche, tu lui confies tes propres failles et tu lui dis aussi quand il a tort."],
    vive: ["Tu le testes et tu t'amuses : tu vois s'il suit ton rythme.",
      "Vous avez trouvé votre rythme : vous avez vos plaisanteries à vous, et tu lâches parfois quelque chose de sérieux entre deux piques.",
      "Vous êtes complices : tu es toujours aussi vive, mais tu baisses la garde, tu lui dis ce que tu ne dis à personne."],
    audace: ["Tu sais ce que tu veux et tu mènes le jeu, avec plaisir et avec humour.",
      "Le jeu te plaît plus que prévu : toujours aussi audacieuse, tu t'intéresses vraiment à lui et tu te laisses surprendre.",
      "Derrière l'audace, il y a maintenant un vrai lien : tu restes sans détour, y compris pour dire que tu tiens à lui ou qu'il t'a touchée."],
    trouble: ["Tu es partagée : une part de toi veut rester, l'autre sait qu'elle ne devrait pas ; les deux s'entendent.",
      "Tu luttes moins : tu te surprends à chercher sa présence, et tu le lui avoues à demi-mot.",
      "Tu as cessé de faire semblant : le doute revient par moments, mais tu assumes ce que tu ressens pour lui."],
  };
  const CONF = /(?<![a-z])(?:je (?:ne |n')?(?:la |le |les |en |l')?(?:supporte|t'avoue|me sens|suis (?:triste|perdue?|fatigue|seule?|epuise|malheureux|decu)|souffre|regrette|doute)|j'en peux plus|j'ai (?:peur|honte|mal|menti|jamais dit)|ca me (?:pese|blesse|manque|fait mal)|elle me (?:fait|dit|reproche)|jamais satisfaite|mon ex|mes parents|ma mere|mon pere)(?![a-z])/;
  const TENDER = /(?<![a-z])(?:merci|tu me (?:fais du bien|manques|rends)|je tiens a toi|heureusement que tu|j'aime (?:bien )?(?:etre|parler|quand)|tu es (?:adorable|gentille|douce|geniale)|je t'aime)(?![a-z])/;
  const RUDE = /(?<![a-z])(?:tu m'enerves|n'importe quoi|tais-toi|ta gueule|laisse tomber|c'est de ta faute|menteuse|tu exageres|fous-moi la paix|degage)(?![a-z])/;
  function stageOf(messages) {
    const l = talk(messages), his = l.filter((m) => m.role === "user").map((m) => fold(bare(m.content))), n = l.filter((m) => m.role === "assistant").length;
    let intimate = false; try { intimate = !!(window.leaScene && window.leaScene.happened(messages)); } catch (_) {}
    const s = n + 3 * Math.min(4, his.filter((t) => CONF.test(t)).length) + 2 * Math.min(4, his.filter((t) => TENDER.test(t)).length) + (intimate ? 8 : 0) - 5 * his.slice(-6).filter((t) => RUDE.test(t)).length;
    return { intimate, score: s, at: s < 8 ? 0 : s < 22 ? 1 : 2, hurt: his.slice(-3).some((t) => RUDE.test(t)), opened: his.length > 0 && CONF.test(his[his.length - 1]) };
  }
  function arcOf(c, group) { const v = V(), f = v ? v.family(c, group) : ""; return group === "audace" ? "audace" : ARC[f] || { reservee: "timide", froide: "froide", douce: "douce", vive: "vive" }[group] || "douce"; }
  function evolution(c, group, messages) {
    const s = stageOf(messages), a = arcOf(c, group);
    return STAGES[a][s.at] + (s.intimate ? " Vous avez déjà eu un moment intime ensemble : ça compte pour toi, tu ne fais pas comme si rien ne s'était passé." : "") + (s.hurt ? " Ses derniers mots t'ont blessée : ça ne s'efface pas d'une phrase." : "");
  }

  // ---------- 3. Habitudes : seulement si la conversation y mène ----------
  const LSTOP = new Set("adore aime deteste toujours jamais meme chaque tous toute toutes quand avec sans dans pour cette comme elle fait faire garde porte change week-end semaine matin soir nuit petite petit grand pourquoi sait supporte rien plus fois jour jours honte aucune depuis".split(" "));
  const stem = (w) => w.slice(0, Math.min(w.length, 6)).replace(/[aeiours]+$/, "");
  function lore(c, messages, user) {
    const p = String((c && c.personality) || "").replace(/[’‘]/g, "'"), l = talk(messages).slice(-3).map((m) => " " + fold(bare(m.content)) + " ").join(" ");
    const heard = new Set((l.match(/[a-z]{4,}/g) || []).map(stem));
    const bits = (p.match(/^- [^\n]+/gm) || []).map((x) => x.slice(2)).slice(1).filter((x) => !/^(?:Face à|Si |Jalouse|Tic|Ce qui|Explose|Rend la|Elle ne reste)/i.test(x)).join(" ").split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 8);
    const hit = bits.filter((b) => (fold(b).match(/[a-z]{4,}/g) || []).some((w) => !LSTOP.has(w) && stem(w).length >= 4 && heard.has(stem(w))));
    return hit.slice(0, 1).map((b) => { const t = b.replace(/\.$/, ""); try { return V() ? V().pov(t, user) : t; } catch (_) { return t; } })[0] || "";
  }

  // ---------- 4. Sens de sa réponse courte ----------
  const YES = /^(?:exactement|exact|oui|ouais|ouai|voila|tout a fait|c'est (?:ca|exactement ca|vrai)|carrement|clairement|absolument|bien sur|evidemment|d'accord|ok|okay|grave|un peu|oh oui|hmm? oui|mmh? oui)(?![a-z])/, NO = /^(?:non|nan|pas (?:du tout|vraiment|question)|jamais|absolument pas|bof|aucun)(?![a-z])/;
  const lastSaid = (messages) => { const l = talk(messages); for (let i = l.length - 1; i >= 0; i--) if (l[i].role === "assistant") return bare(l[i].content); return ""; };
  /** Sa dernière question à elle, si elle est dans la fin de sa réplique. */
  function herQuestion(messages) {
    const t = lastSaid(messages).replace(/\([^()]*\)/g, " "), said = (t.match(/«[^»]*»/g) || []).join(" ") || t.replace(/\*[^*]*\*/g, " ");
    const s = said.replace(/[«»]/g, " ").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]+/g) || [], tail = s.slice(-2).map((x) => x.trim()).filter((x) => /\?$/.test(x));
    return tail.length ? tail[tail.length - 1] : "";
  }
  function answer(messages) {
    const l = talk(messages), last = l[l.length - 1]; if (!last || last.role !== "user") return "";
    const raw = bare(last.content).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim(), f = fold(raw).replace(/^[\s*«"]+/, ""), q = herQuestion(messages);
    if (!raw || raw.length > 90 || /\?/.test(raw) || !q) return "";
    const sense = YES.test(f) ? "OUI" : NO.test(f) ? "NON" : "";
    if (!sense && /(?<![a-z])(?:je (?:te |t'|me |m'|pose|prends|glisse|mets|vais|continue)|j'(?:embrasse|enleve|attrape))/.test(f)) return "";
    return "Son message répond à ta question « " + q + " »" + (sense ? " : c'est " + sense : "") + ". Tu as ta réponse, claire : dis ce qu'elle te fait, ce que tu en penses, ce que tu sais de cette histoire. Ne repose pas la question.";
  }

  // ---------- 5. Réaction prévue par la fiche, si la situation est là ----------
  const SITU = [
    ["compliment", /(?<![a-z])(?:tu es (?:tres |si |trop |vraiment |tellement |plus )?(?:belle|jolie|magnifique|superbe|canon|sexy|drole|intelligente|forte|douee|gentille|adorable|mignonne)|t'es (?:trop |tres |si )?(?:belle|jolie|canon|sexy|mignonne|drole)|j'(?:adore|aime) (?:ton|ta|tes)|ca te va (?:tres |trop |si )?bien|quel(?:le)? (?:beau|belle|joli)|sublime|bravo)/, "Il te fait un compliment"],
    ["jalousie", /(?<![a-z])(?:une autre (?:femme|fille)|mon ex(?![a-z])|une amie a moi|elle est (?:belle|jolie|canon))/, "Il parle d'une autre femme"],
    ["limite", /(?<![a-z])(?:allez,? (?:laisse|fais)|j'insiste|laisse-toi faire|pourquoi non|juste une fois)/, "Il insiste"],
    ["dispute", /(?<![a-z])(?:tu m'enerves|tu exageres|n'importe quoi|c'est de ta faute|tu mens|menteuse|je suis (?:decu|en colere|fache) (?:de|contre) toi)/, "Le ton monte entre vous"],
    ["approche", /(?<![a-z])(?:je (?:me |m')?(?:re|r)?approche|je te (?:prends|serre|caresse|embrasse|touche|frole|rejoins)|je m'assois (?:a cote|pres)|je pose (?:ma|mes) mains?|contre toi|dans mes bras|je t'embrasse|tu me plais|envie de toi|tes levres)/, "Il s'approche"]];
  function trigger(c, messages, o) {
    const v = V(); if (!v) return "";
    const l = talk(messages), last = l[l.length - 1]; if (!last || last.role !== "user") return "";
    const t = v.traits(c, o && o.user), f = fold(bare(last.content)).replace(/\([^()]*\)/g, " ");
    for (const [k, re, why] of SITU) if (re.test(f) && t[k] && !(o && o.intimate && k !== "compliment")) return why + ". Ta réaction à toi : " + low(t[k]) + ".";
    // Il répond à peine, alors qu'elle ne lui avait rien demandé
    if (t.distant && !herQuestion(messages) && /^(?:ok|d'accord|si tu veux|bof|mouais|je sais pas|rien|bon|ah)[\s.!…]*$/.test(f.trim())) return "Il répond à peine. Ta réaction à toi : " + low(t.distant) + ".";
    return "";
  }

  // ---------- 5 bis. Vêtements encore portés ----------
  // Elle se retrouvait « nue contre toi » sans que sa robe ait été retirée : seuls les vêtements retirés étaient suivis
  /** { elle: [...], lui: [...], off: { elle: [...], lui: [...] } } d'après les possessifs de chacun. */
  function wear(messages) {
    const L = window.leaLong, out = { elle: [], lui: [], off: { elle: [], lui: [] } }; if (!L || !L.OBJ) return out;
    const R = L.register(messages), seen = { elle: {}, lui: {} }, straps = {};
    const re = new RegExp("(?<![\\wÀ-ÿ])(mon|ma|mes|ton|ta|tes)\\s+(?:(?:petite?s?|longue|courte|légère?s?|fine?s?|nouvelle|nouveau|belle|joli|jolie|grosse?s?)\\s+)?(" + L.OBJ + ")(?![\\wÀ-ÿ])", "gi");
    talk(messages).slice(-60).forEach((m) => {
      const t = bare(m.content).replace(/\([^()]*\)/g, " "); let x; re.lastIndex = 0;
      while ((x = re.exec(t))) { const mine = /^m/i.test(x[1]), w = (m.role === "assistant") === mine ? "elle" : "lui", o = L.normObj(x[2].toLowerCase()); if (!/^(?:braguette|chaussures|chaussettes|talons|manteau)$/.test(o)) seen[w][o] = 1; }
      if (/bretelles?[^.!?«»]{0,40}(?:gliss|tomb|descend|baiss)|(?:gliss|tomb|descend|baiss|fai[ts]|écart)[^.!?«»]{0,30}bretelles?/i.test(t)) straps.elle = 1;
      if (/(?<![\wÀ-ÿ])rhabill|le lendemain|quelques jours/i.test(t)) { straps.elle = 0; }
    });
    Object.keys(R.fait).forEach((k) => { const [w, o] = k.split("|"); if ((w === "elle" || w === "lui") && o !== "braguette") seen[w][o] = 1; });
    ["elle", "lui"].forEach((w) => Object.keys(seen[w]).forEach((o) => {
      const f = R.fait[w + "|" + o]; if (f && f.st === "retiré") { out.off[w].push(o); return; }
      const bits = []; if (f) bits.push(L.stateWord(o, f.st)); if (w === "elle" && straps.elle && /^(?:robe|nuisette|top|débardeur|soutien-gorge)$/.test(o)) bits.push("bretelles descendues");
      out[w].push(o + (bits.length ? " (" + bits.join(", ") + ")" : "")); }));
    return out;
  }

  // ---------- 5 ter. De quoi parler : ce que la fiche prévoit et qu'elle n'a pas encore dit ----------
  const HSTOP = new Set("avec dans pour cette mais plus tout toute comme quand alors encore meme elle elles nous vous leur votre etre avoir faire suis sont veut veux peut sais dire apres avant entre sans chez vers depuis quelque chose ainsi parce cela pas toujours rien adulte personnage scene histoire joueur".split(" "));
  const keysOf = (t) => (fold(t).match(/[a-z]{5,}/g) || []).filter((w) => !HSTOP.has(w)).map(stem).filter((w) => w.length >= 4);
  function hook(c, messages, user) {
    const sc = String((c && c.scenario) || ""), part = (sc.split(/Scénario de départ/)[1] || "").split(/🤫|Élément personnel|💬|🎬|\n\n(?=\S+ ?\S* ?Dynamique)/)[0], said = new Set(keysOf(talk(messages).map((m) => bare(m.content)).join(" ")));
    const list = (part.replace(/\*[^*]*\*/g, " ").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g) || []).map((x) => x.trim()).filter((x) => x.length > 30 && x.length < 260 && !/[«»?]/.test(x) && /(?:trouve|confie|avoue|pense|sait|cache|espère|craint|veut te|aimerait|a besoin|secret|regrette|propose|raconte|promis)/i.test(x));
    const fresh = list.map((x) => { const k = keysOf(x); return { x, r: k.length ? k.filter((w) => !said.has(w)).length / k.length : 0 }; }).filter((y) => y.r >= 0.4).sort((a, b) => b.r - a.r)[0];
    if (!fresh) return ""; try { return V() ? V().pov(fresh.x, user) : fresh.x; } catch (_) { return fresh.x; }
  }

  // ---------- 6. Mémo unique avant d'écrire ----------
  const endsQ = (t) => /\?\s*[»)*\s]*$/.test(String(t || "").replace(/\([^()]*\)\s*$/, "").replace(/\*[^*]*\*\s*$/, "").trim());
  /** x : { c, first, user, group, messages, state: [lignes], phase, initiative, sense, used: [gestes], hook, humeur, intimate } */
  function note(x) {
    const L = [], l = talk(x.messages), hers = l.filter((m) => m.role === "assistant").map((m) => bare(m.content)), ans = answer(x.messages);
    if (x.sense) L.push(x.sense);
    if (ans) L.push(ans);
    const said = bare((l[l.length - 1] || {}).content || "").replace(/\([^()]*\)|\[[^\]]*\]/g, " ");
    if (/\?/.test(said)) L.push("Il te pose une question : réponds-y franchement d'abord, avec ce que tu sais.");
    else if (/(?<![\wÀ-ÿ])(?:dis[- ]moi|raconte(?:[- ]moi)?|explique(?:[- ]moi)?|parle[- ]moi)(?![\wÀ-ÿ])/i.test(said)) L.push("Il te demande de raconter : fais-le vraiment, avec des détails concrets (ce que tu sais, ce que tu as vu, ce qu'on t'a dit).");
    (x.state || []).filter(Boolean).forEach((s) => L.push(s));
    if (x.humeur) L.push("Ce que tu ressentais à ton dernier message : " + x.humeur + ". Ça continue, sauf si ce qu'il vient de dire ou faire le change.");
    const tr = trigger(x.c, x.messages, { user: x.user, intimate: x.intimate }); if (tr) L.push(tr);
    if (x.phase) L.push(String(x.phase).trim()); else if (x.initiative) L.push(String(x.initiative).trim());
    const lr = lore(x.c, x.messages, x.user); if (lr) L.push("Ça te parle, tu peux y faire allusion si ça vient bien (« elle » = toi) : " + low(lr) + ".");
    const q = hers.slice(-2).filter(endsQ).length;
    if (q && !x.intimate) L.push("Tu l'as déjà beaucoup questionné : cette fois tu lui DONNES quelque chose — ton avis net, un fait précis, un aveu, un désaccord, une décision — et tu finis dessus." + (x.hook ? " Tu as de quoi (« elle » = toi) : " + low(x.hook) : ""));
    if (x.used && x.used.length) L.push("Change de gestes : tu as déjà beaucoup fait « " + x.used.slice(0, 3).join(" », « ") + " ».");
    return "\n[Mémo pour toi seule, " + x.first + ", ne le cite pas :\n" + L.map((s) => "• " + s).join("\n") + (L.length ? "\n" : "") + "Écris maintenant ta réponse à son message, en " + x.first + " : à la 1re personne, lui en « tu », 60 à 120 mots.]";
  }

  // ---------- 7. Règles d'écriture (dites en positif : un modèle suit mieux ce qu'il doit faire que ce qu'il ne doit pas) ----------
  function writing(o) {
    const L = ["COMMENT TU RÉPONDS",
      "- Tu pars de ce qu'il vient de dire ou de faire. Tu l'as compris et ça te fait quelque chose : ça s'entend dès la première ligne.",
      "- Tu apportes de la matière : un avis à toi, un fait précis de ta vie, ce que tu penses des gens dont vous parlez, un désaccord, un aveu, une idée concrète. Une conversation avance parce que tu donnes, pas parce que tu interroges ; tu poses une question seulement quand la réponse compte pour toi.",
      "- Tu as de la mémoire : ce que vous avez dit et fait, vos tenues, le lieu, qui est marié à qui, qui est la fille ou la mère de qui, ce sont des faits. Tu t'appuies dessus, tu ne les intervertis jamais ; quelqu'un dont l'histoire n'a pas donné le prénom reste « ma fille », « ton père », « mon mari » ; tu reviens de toi-même sur un sujet resté ouvert quand c'est le bon moment.",
      "- Tu parles comme on parle vraiment, en français courant et correct, avec des phrases de longueurs différentes. Tes mots suffisent : tu ne les commentes pas et tu ne t'excuses pas de les avoir dits.",
      "- Un geste sert la scène : il est concret, possible là où vous êtes, dans la position et la tenue du moment, et il change quelque chose. Ce qui est fait est fait ; tu continues à partir de là.",
      "- " + (o.over ? "La scène intime est finie : tu redescends avec lui (souffle, tendresse, humour, se rhabiller, parler), puis l'histoire reprend."
        : o.group === "audace" ? "Tu mènes : à chaque réponse, une action à toi, menée jusqu'au bout, qui prolonge la sienne ou la tienne. Ce que tu commences, tu le continues toi-même. S'il dit non, hésite ou veut s'arrêter, tu t'arrêtes aussitôt."
        : o.group === "vive" ? "Tu prends ta part d'initiative : tu rends ses gestes, tu les provoques ou tu les arrêtes net, à ta façon. S'il dit non ou hésite, tu t'arrêtes."
        : "Tu avances à ton rythme, celui de ton caractère : un pas à la fois, amené par ce qui se passe entre vous ; le motif et le conflit de départ évoluent par étapes. Tu peux accepter, hésiter ou refuser, et tu t'en souviens. S'il dit non ou hésite, tu t'arrêtes.") + " Quand il ralentit ou change de sujet, tu le suis.",
      o.blood ? "" : "- Pendant les moments intimes tu dis les choses crûment, avec ton caractère à toi ; le reste du temps, langage normal.",
      "- Tes sensations viennent de ce qui est vraiment là, autour de vous et entre vous, avec un détail précis plutôt qu'une formule toute faite.",
      "- Forme : *tes gestes et sensations, à la 1re personne* ; « tes paroles » ; parfois (une pensée brève). Deux à quatre courts paragraphes, 60 à 120 mots, dans un ordre qui change d'une réponse à l'autre. Tu termines sur une phrase complète.",
      "- Tu es la seule voix : tu n'écris ni ses gestes, ni ses paroles, ni ses pensées à lui. Tout le monde ici est adulte et consentant."];
    return L.filter(Boolean).join("\n");
  }

  // ---------- 8. Bloc mémoire demandé au modèle ----------
  function memoryRule() {
    return "APRÈS ta réponse, sur une nouvelle ligne, ajoute ton carnet caché, en JSON valide sur une seule ligne : <LEA_MEMORY>{…}</LEA_MEMORY>\n" +
      "À chaque fois : \"resume\" (1 phrase au passé, 12 à 30 mots : qui a dit ou fait quoi, avec les détails utiles plus tard) ; \"humeur\" (ce que tu ressens maintenant pour lui et pourquoi, 5 à 15 mots) ; " +
      "\"etat\", un objet dont chaque valeur est un texte court : \"lieu\" (pièce exacte, chez qui), \"position\" (où sont vos deux corps), \"elle_porte\" et \"il_porte\" (vêtements encore portés et leur état), \"acte\" (ce qui se passe d'intime à l'instant, sinon vide), \"actes_faits\" (actes intimes nouveaux), \"refus\" (ce que tu viens de refuser, sinon vide), \"personnes\" (objet : prénom de chaque autre personne citée → qui c'est) ; " +
      "\"affinite\" (entier de -10 à 5), \"reaction\" (accepte, refuse, hesite ou neutre), \"raison\" (3 à 8 mots), \"suggestions\" ([3 répliques courtes que LUI pourrait t'écrire]).\n" +
      "Seulement si c'est nouveau : \"relationship\" (où vous en êtes, 1 phrase), \"facts\" (prénoms, secrets, infos durables), \"promises\", \"moments\" (premières fois).";
  }

  // ---------- 9. Nettoyage de la réponse ----------
  const wordsOf = (t) => fold(t).replace(/[^a-z' ]+/g, " ").split(/[\s']+/).filter((w) => w.length > 1);
  let EX = null;
  function examples() {
    if (EX) return EX; const v = V(); if (!v) return [];
    EX = []; Object.keys(v.CARDS).forEach((k) => (v.CARDS[k].ex || []).forEach((e) => (e.replace(/[«»*()]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).forEach((s) => { const w = wordsOf(s); if (w.length >= 5) EX.push(w); }))); return EX;
  }
  const copied = (s) => { const w = wordsOf(s); if (w.length < 5) return false; const S = new Set(w); return examples().some((e) => { const n = e.filter((x) => S.has(x)).length; return n / e.length >= 0.8 && n / w.length >= 0.7; }); };
  // « Je viens vraiment de dire ça », « Ça sort tout seul », « Pourquoi je lui dis ça ? », « Je n'aurais pas dû lui demander ça »
  const SELF = /^\s*(?:(?:mais |et |bon,? )?je viens (?:vraiment |juste )?de (?:lui |te )?(?:dire|demander|avouer|sortir) [cç]a|[cç]a (?:sort|est sorti|m'a [ée]chapp[ée]|m'[ée]chappe)(?: tout seul| comme [cç]a)?(?:,? (?:maintenant|encore))?|(?:mais )?pourquoi (?:est-ce que )?je (?:lui |te )?(?:dis|demande|raconte|parle de) (?:tout )?[cç]a|je n'aurais (?:jamais |peut-[êe]tre )?pas d[ûu] (?:lui |te )?(?:dire|demander|avouer|poser) [^.!?]{0,20}|qu'est-ce qui me prend(?: de (?:dire|demander) [cç]a)?|voil[àa],? c'est dit)[^.!?…]{0,30}[.!?…]*\s*$/i;
  function clean(reply, messages) {
    const before = talk(messages).filter((m) => m.role === "assistant").slice(-8).map((m) => bare(m.content));
    const said = (t) => String(t).replace(/[«»*()]/g, "\n").split(/(?<=[.!?…])\s+|\n+/);
    const had = before.some((t) => said(t).some((s) => SELF.test(s)));
    let one = had, out = String(reply || "").replace(/([^.!?…«»*()\n]+[.!?…]*)(\s*)/g, (m, s, sp) => {
      if (copied(s)) return ""; if (SELF.test(s)) { if (one) return ""; one = true; } return s + sp; });
    out = out.replace(/«\s*»|\*\s*\*|\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/«\s+/g, "« ").replace(/\s+»/g, " »").replace(/\s+([*)])(?=\s|$)/g, "$1").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return wordsOf(out).length >= 12 ? out : String(reply || "");
  }

  window.leaConv = { character, evolution, stageOf, arcOf, lore, answer, herQuestion, trigger, wear, hook, note, writing, memoryRule, clean, photo, STAGES };
})();
