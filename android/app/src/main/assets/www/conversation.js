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
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe").replace(/(^|[^a-z'])([jcdlmnst]) (?=[aeiouyh])/g, "$1$2'");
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
    out.push("- Ta façon de parler : " + (t.parler ? low(t.parler) + " (« elle » = toi) ; " + k.v : k.v) + ".");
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
      "Tu commences à te sentir bien avec lui : toujours pudique et réservée, mais tu finis tes phrases et tu laisses voir ce qui te touche.",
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
  /** Le même constat, sans texte : { arc, at (0 à 2), intimate, hurt }. */
  function closeness(c, group, messages) { const s = stageOf(messages), a = arcOf(c, group); return { arc: a, at: s.at === 2 && !s.intimate && /^(?:timide|froide|trouble)$/.test(a) ? 1 : s.at, intimate: s.intimate, hurt: s.hurt }; }
  function evolution(c, group, messages) {
    const s = stageOf(messages), a = arcOf(c, group);
    // Quinze messages de conversation ne suffisent pas : une réservée ne « prend les devants » qu'après une vraie intimité
    if (s.at === 2 && !s.intimate && /^(?:timide|froide|trouble)$/.test(a)) s.at = 1;
    return STAGES[a][s.at] + (s.intimate ? " Vous avez déjà eu un moment intime ensemble : ça compte pour toi, tu ne fais pas comme si rien ne s'était passé." : "") + (s.hurt ? " Ses derniers mots t'ont blessée : ça ne s'efface pas d'une phrase." : "");
  }

  // ---------- 3. Habitudes : seulement si la conversation y mène ----------
  const LSTOP = new Set("adore aime deteste toujours jamais meme chaque tous toute toutes quand avec sans dans pour cette comme elle fait faire garde porte change week-end semaine matin soir nuit petite petit grand pourquoi sait supporte rien plus fois jour jours honte aucune depuis regarde regarder regard prend prendre prends prendra fait faites met mettre mets voit voir voix parle parler dit dire mange manger boit boire rit rire sourit sourire dort dormir lit lire joue jouer danse ecrit ecrire ecoute ecouter cherche trouver trouve laisse laisser revient vient venir part partir sort sortir entre entrer tient tenir reste rester passe passer tombe tomber leve lever court courir reve rever vivre refait refaire cheveux yeux main mains bouche corps peau porte table lit place monde chose choses gens moment instant minutes heure heures temps vite bien beaucoup peu trop tres assez encore souvent parfois ouvert ouverte ouvertes ouvre premier premiere derniere cinq deux trois leur leurs elle elles autre autres sous chez vers comme sont etre avoir ceux celui celle bord".split(" ").map((w) => w));
  const stem = (w) => w.slice(0, Math.min(w.length, 6)).replace(/[aeiours]+$/, "");
  const LSTEM = new Set([...LSTOP].map(stem));
  function lore(c, messages, user) {
    const p = String((c && c.personality) || "").replace(/[’‘]/g, "'"), l = talk(messages).slice(-3).map((m) => " " + fold(bare(m.content)) + " ").join(" ");
    const heard = new Set((l.match(/[a-z]{4,}/g) || []).map(stem));
    const bits = (p.match(/^- [^\n]+/gm) || []).map((x) => x.slice(2)).slice(1).filter((x) => !/^(?:Face à|Si |Jalouse|Tic|Ce qui|Explose|Rend la|Elle ne reste)/i.test(x)).join(" ").split(/(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length > 8);
    const hit = bits.filter((b) => (fold(b).match(/[a-z]{4,}/g) || []).some((w) => !LSTOP.has(w) && !LSTEM.has(stem(w)) && stem(w).length >= 4 && heard.has(stem(w))));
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
  // Elle demandait son accord (« Je continue ? », « Tu me laisses faire ? ») : « oui » n'appelle pas un commentaire, mais la suite
  const PERM = /(?<![a-z])(?:je (?:peux|continue|recommence|commence|descends|nettoie|monte)|tu (?:me laisses|permets|confirmes|veux bien|choisis|es (?:partant|d'accord))|d'accord|partant|on (?:se reveille|continue|s'en occupe|essaie)|oui ou non|ca te (?:va|convient)|pas d'objection|consentant)(?![a-z])/;
  function answer(messages, o) {
    const l = talk(messages), last = l[l.length - 1]; if (!last || last.role !== "user") return "";
    const raw = bare(last.content).replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim(), f = fold(raw).replace(/^[\s*«"]+/, ""), q = herQuestion(messages);
    const prev = bare((l.slice(0, -1).reverse().find((m) => m.role === "assistant") || {}).content || "");
    // « Toi aussi Léa » après « tu me plais » : c'est réciproque (elle répondait « Moi aussi ? » sans comprendre)
    if (raw.length < 70 && /(?<![a-z])toi aussi(?![a-z])/.test(f) && /(?<![a-z])tu me (?:plais|fais de l'effet|manques|troubles)|j'ai envie de toi|je t'aime/.test(fold(prev))) return "« Toi aussi » : il te dit que c'est réciproque, il ressent la même chose pour toi. Tu l'as compris ; réagis à cet aveu.";
    // « Nouveau ? », « Mais… ? », « personne ? » : il te relance sur un mot à toi
    if (raw.length < 45 && /\?/.test(raw)) { const w = (f.match(/[a-z']{4,}/g) || []).find((x) => !/^(?:mais|oui|comment|pourquoi|vraiment|alors|quoi|c'est)$/.test(x) && fold(prev).includes(x)); if (w || /^(?:mais|et|ah oui|ah bon|c'est a dire|comment ca|vraiment|et alors)[\s.…?!]*$/.test(f)) return "Il te relance" + (w ? " sur ton « " + w + " »" : " sur ce que tu viens de dire") + " : va au bout de ta pensée, avec du concret que tu n'as pas encore dit, puis passe à la suite."; }
    // Réveil convenu la veille : son accueil attend toujours un « oui », même sans point d'interrogation (« Il me faut un oui. »)
    const wake = !!(o && o.wake) && l.filter((m) => m.role === "assistant").length === 1;
    if (!raw || raw.length > 90 || /\?/.test(raw) || !q && !wake) return "";
    const perm = wake || PERM.test(fold(q)), sense = YES.test(f) || perm && /^(?:continue|encore|vas[- ]y|viens|n'arrete pas|je (?:veux bien|confirme|te laisse)|avec plaisir|fais|allez)(?![a-z])/.test(f) ? "OUI" : NO.test(f) || perm && /^(?:stop|arrete|attends|pas (?:maintenant|ce matin|encore)|plus tard|une autre fois)(?![a-z])/.test(f) ? "NON" : "";
    if (!sense && /(?<![a-z])(?:je (?:te |t'|me |m'|pose|prends|glisse|mets|vais|continue)|j'(?:embrasse|enleve|attrape))/.test(f)) return "";
    if (sense && perm) { const d = o && o.duo, y = sense === "OUI"; return (q ? "À « " + q + " »" : "À ta demande d'accord") + ", il répond " + sense + " : " + (y ? (d ? "elles vont au bout de ce qu'elles proposaient, sans redemander." : (wake ? "tu vas au bout de ce que tu proposais, geste après geste, sans redemander." : "tu vas au bout de ce que tu proposais, sans redemander.")) : (d ? "elles s'arrêtent tout de suite, sans insister ni bouder, et restent près de lui." : "tu t'arrêtes tout de suite, sans insister ni bouder, et tu restes près de lui.")); }
    return "Son message répond à ta question « " + q + " »" + (sense ? " : c'est " + sense : "") + ". Tu as ta réponse, claire : dis ce qu'elle te fait, ce que tu en penses, ce que tu sais de cette histoire. Ne repose pas la question.";
  }

  // ---------- 5. Réaction prévue par la fiche, si la situation est là ----------
  const SITU = [
    ["compliment", /(?<![a-z])(?:tu es (?:tres |si |trop |vraiment |tellement |plus )?(?:belle|jolie|magnifique|superbe|canon|sexy|drole|intelligente|forte|douee|gentille|adorable|mignonne)|t'es (?:trop |tres |si )?(?:belle|jolie|canon|sexy|mignonne|drole)|j'(?:adore|aime) (?:ton|ta|tes)|(?:ca|elle|il|cette [a-z]+|ce [a-z]+) te va (?:tres |trop |si |vraiment )?(?:bien|parfaitement|a ravir|a merveille)|quel(?:le)? (?:beau|belle|joli)|sublime|bravo)/, "Il te fait un compliment"],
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
      const t = bare(m.content).replace(/\([^()]*\)/g, " ").replace(/soutien gorge/gi, "soutien-gorge"); let x; re.lastIndex = 0;
      while ((x = re.exec(t))) { const mine = /^m/i.test(x[1]), w = (m.role === "assistant") === mine ? "elle" : "lui", o = L.normObj(x[2].toLowerCase()); if (!/^(?:braguette|chaussures|chaussettes|talons|manteau)$/.test(o)) seen[w][o] = 1; }
      if (/bretelles?[^.!?«»]{0,40}(?:gliss|tomb|descend|baiss)|(?:gliss|tomb|descend|baiss|fai[ts]|écart)[^.!?«»]{0,30}bretelles?/i.test(t)) straps.elle = 1;
      if (/(?<![\wÀ-ÿ])rhabill|le lendemain|quelques jours/i.test(t)) { straps.elle = 0; }
    });
    Object.keys(R.fait).forEach((k) => { const [w, o] = k.split("|"); if ((w === "elle" || w === "lui") && o !== "braguette") seen[w][o] = 1; });
    ["elle", "lui"].forEach((w) => Object.keys(seen[w]).forEach((o) => {
      const f = R.fait[w + "|" + o]; if (f && f.st === "retiré") { out.off[w].push(o); return; }
      const bits = []; if (f) bits.push(L.stateWord(o, f.st)); if (w === "elle" && straps.elle && /^(?:robe|nuisette|top|débardeur|soutien-gorge)$/.test(o)) bits.push("bretelles descendues");
      out[w].push(o + (bits.length ? " (" + bits.join(", ") + ")" : "")); }));
    // « ton haut » et « mon chemisier » : le même vêtement
    // Un seul haut pour lui, et plus aucun une fois torse nu
    { const h = topFix("", messages), T = new RegExp("^(?:" + TOPS + "|haut|top)(?: \\(|$)"); if (h.bare) { if (out.lui.some((x) => T.test(x))) out.off.lui.push(h.own || "haut"); out.lui = out.lui.filter((x) => !T.test(x)); } else if (h.own) out.lui = out.lui.filter((x) => !T.test(x) || x.indexOf(h.own) === 0); }
    ["elle", "lui"].forEach((w) => { if (Object.keys(seen[w]).some((o) => /^(?:chemisier|chemise|pull|t-shirt|débardeur|robe|nuisette)$/.test(o))) { out[w] = out[w].filter((x) => !/^(?:haut|top)(?: \(|$)/.test(x)); out.off[w] = out.off[w].filter((x) => !/^(?:haut|top)$/.test(x)); } });
    return out;
  }

  // ---------- 5 bis (suite). Une tenue entière dès le départ ----------
  // Rien ne disait ce qu'elle portait. Le modèle écrivait « les bretelles de mon soutien-gorge » en arrivant ; le suivi notait
  // alors « Tenues : toi, soutien-gorge », comme si elle n'avait que ça, et trois réponses plus tard elle l'enlevait sans raison.
  const W_HAUT = /^(?:chemisier|chemise(?! de nuit)|pull|t-shirt|tee-shirt|débardeur|haut|top|blouse|tunique|caraco|polo|sweat|cardigan|gilet|body)(?![a-zà-ÿ])/i, W_BAS = /^(?:jupe|jean|pantalon|short|legging|jogging)(?![a-zà-ÿ])/i, W_DESSOUS = /^(?:soutien-gorge|culotte|string|tanga|shorty|collants?|bas(?![a-zà-ÿ])|porte-jarretelles|sous-vêtements?)/i, W_SUR = /^(?:veste|blazer|manteau|chaussures?|talons|escarpins|bottes|bijoux?|collier|ceinture|écharpe|foulard|sac)(?![a-zà-ÿ])/i;
  const SPECIAL = /(?<![a-z])(?:robe de mariee|la mariee|future mariee|jour d[eu] (?:\w+ )?mariage|noces|ceremonie|demoiselle d'honneur|voile|piscine|plage|douche|bain|jacuzzi|sauna|spa|serviette|peignoir|pyjama|reveil(?:le)?|au lit|nue?s?|lingerie|nuisette|maillot|bikini|uniforme|blouse|tenue|costume|deguis\w*|hopital|infirmiere|salle de sport|entrainement|yoga|danse\w*|massage|sous-vetements?|rien (?:en )?dessous|robe|chemise|jean|combinaison|tablier|gala|cocktail|reception|bal|boite de nuit|discotheque|soiree (?:chic|costumee|masquee|mousse|pyjama))(?![a-z])/;
  const GARDE = { chic: [["chemisier crème", "jupe bleu marine"], ["chemisier bleu nuit", "pantalon gris à pinces"], ["pull fin noir", "jupe plissée beige"], ["chemisier rayé", "pantalon noir taille haute"], ["chemisier ivoire", "jupe droite grise"], ["robe portefeuille vert sombre", ""], ["robe droite bleu nuit", ""]], simple: [["pull gris à col en V", "jean brut"], ["chemise blanche", "jean clair"], ["t-shirt blanc", "pantalon large beige"], ["pull écru", "jupe en jean"], ["débardeur noir", "jean taille haute"], ["robe en maille bordeaux", ""], ["robe à fleurs", ""]] };
  /** { add: [vêtements à ajouter], dessous: [sous-vêtements encore couverts] } ; on ne contredit jamais ce que l'histoire a dit. */
  function outfit(c, messages, mine, off) {
    const none = { add: [], dessous: [] }; if (!c || c.duo) return none; const known = (mine || []).concat(off || []).map((x) => String(x).trim()), l = talk(messages);
    const outer = (mine || []).filter((x) => !W_DESSOUS.test(x) && !W_SUR.test(x)), under = (mine || []).filter((x) => W_DESSOUS.test(x));
    const own = l.map((m) => { const f = fold(m.role === "assistant" ? narrT(bare(m.content)) : bare(m.content)); return m.role === "assistant" ? /(?:suis|reste|retrouve|toute) (?:completement |entierement |presque |a moitie )?(?:nue|en (?:sous-vetements|lingerie|culotte|soutien-gorge))(?![a-z])|(?:seins|poitrine) nue?s?(?![a-z])/.test(f) : /(?<![a-z])tu es (?:toute |completement |presque )?nue(?![a-z])|tes seins nus/.test(f); }).some(Boolean);
    if (own) return none; const has = (re) => known.some((x) => re.test(x)), full = known.some((x) => !W_HAUT.test(x) && !W_BAS.test(x) && !W_DESSOUS.test(x) && !W_SUR.test(x));
    if (full) return { add: [], dessous: under.length && outer.length ? under : [] };
    let add = [];
    if (!has(W_HAUT) || !has(W_BAS)) {
      const sc = String(c.scenario || ""), deb = (sc.match(/Scénario de départ\s*([\s\S]*?)(?=\n\s*\n|$)/) || [])[1] || (sc.length < 900 ? sc : sc.slice(0, 500));
      const depart = fold([c.title, deb, c.greeting, c.opening_action, Array.isArray(c.tags) ? c.tags.join(" ") : ""].join(" ")), sp = SPECIAL.test(depart); if (sp && !has(W_HAUT) && !has(W_BAS)) return none;
      const st = fold(((String(c.appearance || "").match(/Style\s*:[^\n]*/i) || [""])[0]) + " " + String(c.role_hint || "")), chic = /elegan|chic|raffin|class|sophisti|soign/.test(st) || Number(c.age) >= 38, P = GARDE[chic ? "chic" : "simple"]; let h = 0; String(c.id || c.name || "").split("").forEach((z) => { h = (h * 31 + z.charCodeAt(0)) >>> 0; });
      const p = P[h % P.length], q = P[h % 3], dit = l.filter((m) => m.role === "assistant").map((m) => (bare(m.content).match(/(?<![\wÀ-ÿ])(?:ma|mon|cette|ce) (chemisier|chemise|pull|t-shirt|débardeur)(?![\wÀ-ÿ])/i) || [])[1]).filter(Boolean).pop(); if (!has(W_HAUT) && !has(W_BAS)) add = p.filter(Boolean); else if (!has(W_HAUT)) add = [dit ? dit.toLowerCase() : q[0]]; else add = [p[1] && known.some((x) => x.split(" ")[0] === p[0].split(" ")[0]) ? p[1] : q[1]];
    }
    return { add, dessous: outer.length || add.length ? under : [] };
  }

  // ---------- 5 ter. De quoi parler : ce que la fiche prévoit et qu'elle n'a pas encore dit ----------
  const HSTOP = new Set("avec dans pour cette mais plus tout toute comme quand alors encore meme elle elles nous vous leur votre etre avoir faire suis sont veut veux peut sais dire apres avant entre sans chez vers depuis quelque chose ainsi parce cela pas toujours rien adulte personnage scene histoire joueur".split(" "));
  const keysOf = (t) => (fold(t).match(/[a-z]{5,}/g) || []).filter((w) => !HSTOP.has(w)).map(stem).filter((w) => w.length >= 4);
  function hook(c, messages, user) {
    const sc = String((c && c.scenario) || ""), part = (sc.split(/Scénario de départ/)[1] || "").split(/🤫|Élément personnel|💬|🎬|\n\n(?=\S+ ?\S* ?Dynamique)/)[0], said = new Set(keysOf(talk(messages).map((m) => bare(m.content)).join(" ")));
    const list = (part.replace(/\*[^*]*\*/g, " ").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g) || []).map((x) => x.trim()).filter((x) => x.length > 30 && x.length < 260 && !/[«»?]/.test(x) && /(?:trouve|confie|avoue|pense|sait|cache|espère|craint|veut te|aimerait|a besoin|secret|regrette|propose|raconte|promis)/i.test(x));
    const fresh = list.map((x) => { const k = keysOf(x); return { x, r: k.length ? k.filter((w) => !said.has(w)).length / k.length : 0 }; }).filter((y) => y.r >= 0.4).sort((a, b) => b.r - a.r)[0];
    if (!fresh) return ""; let x = fresh.x;
    // « Elle veut comprendre ce qui s'est passé et te confie que sa fille ne mesure pas ta valeur » : seule la partie qu'elle
    // n'a pas encore dite est proposée, et jamais « comprendre ce qui s'est passé » (elle reposait la même question)
    const part2 = x.split(/ et (?=(?:te |t'|se |s'|vous )?(?:confie|avoue|espère|propose|cache|trouve|pense|craint|regrette|raconte|veut|aimerait|sait|promet)(?![\wÀ-ÿ]))/);
    const w5 = (t) => (fold(t).match(/[a-z]{5,}/g) || []).filter((w) => !HSTOP.has(w)).map((w) => w.slice(0, 5)), told = new Set(w5(talk(messages).filter((m) => m.role === "assistant").slice(1).map((m) => bare(m.content)).join(" ")));
    const left = part2.filter((z) => { const k = w5(z.replace(/(?<![\wÀ-ÿ])(?:confie|trouve|avoue|pense|toujours|parfois|vraiment)(?![\wÀ-ÿ])/gi, " ")); return !/comprendre|savoir ce qui/i.test(z) && !(k.length && k.filter((w) => told.has(w)).length / k.length >= 0.5); });
    if (/comprendre ce qui|savoir ce qui/i.test(x) || part2.length > 1) { if (!left.length) return ""; if (left.length < part2.length) x = left.join(" et ").replace(/^([a-zà-ÿ])/, "Elle $1").replace(/\s*[.;,]*$/, "."); }
    // « la valeur de David » dans le mémo : elle le répétait tel quel, à David
    const lui = (t) => (user && user !== "le joueur" ? t.replace(new RegExp("(?<![\\wÀ-ÿ])(la|le|les) ([a-zà-ÿ-]+) de " + user.replace(/[^A-Za-zÀ-ÿ ]/g, ".") + "(?![\\wÀ-ÿ-])", "g"), (m, d, n) => (d === "les" ? "ses " : d === "le" || /^[aeiouyhéèê]/i.test(n) ? "son " : "sa ") + n + " (à lui, à qui tu parles)") : t);
    try { return lui(V() ? V().pov(x, user) : x); } catch (_) { return x; }
  }
  /** Tenue de départ de ce personnage (toujours la même), pour garder ses couleurs. */
  function startWear(c) { try { return outfit(c, [], [], []).add; } catch (_) { return []; } }

  // ---------- 5 quater. Rapprochement : contact en cours, accord déjà donné, boucles ----------
  // Relevé dans une vraie conversation : six réponses de suite « C'est nouveau pour moi. J'ai peur, mais continue », jambes
  // croisées alors que sa main est entre elles. Rien ne disait au modèle que le geste durait, qu'elle avait dit oui, ni que
  // c'était déjà dit ; il recopiait ses propres messages.
  const PART = [["entre tes cuisses, ses doigts en toi", /doigts?[^.!?]{0,30}(?:en toi|dans (?:ta|la) (?:chatte|fente)|dans ton (?:vagin|sexe))|(?:doigte|penetre[^.!?]{0,15}doigts?)/], ["sur ton clito", /clito/], ["entre tes cuisses", /(?:ta|la) (?:chatte|fente)|ton (?:sexe|intimite)|entre (?:tes|les) (?:cuisses|jambes)|dans (?:ta|la) culotte/], ["entre tes cuisses", /entre (?:tes|les) (?:cuisses|jambes)/], ["en haut de ta cuisse", /(?:haut|interieur) de (?:ta|tes|la) cuisses?/], ["sur ta cuisse", /cuisses?/], ["sur ton genou", /genoux?/], ["sur tes hanches", /hanches?/], ["sur tes fesses", /fesses|(?:ton|tes) culs?(?![a-z])/], ["sur ta poitrine", /poitrine|seins?(?![a-z])/], ["dans le bas de ton dos", /(?:bas|creux) (?:de ton|du) dos|reins/], ["dans ton dos", /(?:ton|le) dos/], ["sur ta taille", /(?:ta|la) taille/], ["sur ton ventre", /ventre/], ["sur ta nuque", /nuque/], ["dans ton cou", /(?:ton|le) cou(?![a-z])/], ["sur ta joue", /joue|visage/], ["dans tes cheveux", /cheveux/], ["dans la tienne", /(?:ta|tes) mains?(?![a-z])/]];
  const TOUCH = /(?<![a-z])(?:pose|glisse|glissant|remonte|remontant|caresse|caressant|enfonce|frotte|doigte|penetre|passe|mets?|continue|descends?|effleure|prends?|serre|laisse|frole|masse|attrape|(?:ma|mes) mains? (?:[a-z]+ ){0,2}(?:dans|sur|sous|contre) (?:ton|ta|tes))(?![a-z])/, LET = /(?<![a-z])(?:je (?:retire|enleve|ressors) (?:ma|mes|la|les) (?:mains?|doigts?)|je (?:recule|m'ecarte|m'eloigne|me leve|te lache)|on arrete|le lendemain|plus tard)(?![a-z])/;
  // « Je retire tes mains de mes fesses », un pas en arrière, la porte : sa main à lui n'y est plus. Avant, seuls ses messages
  // à lui étaient lus : « sa main est sur tes hanches » restait dans le mémo dix messages après, et elle les retirait à chaque fois
  const OFFHER = /(?<!ne )(?<![a-z])(?:je )?(?:te )?(?:retire|enleve|ecarte|repousse|decroche|detache|chasse) (?:doucement |lentement |tout de suite )?(?:ta|tes|la|les) mains?|(?:prends|attrape|saisis) (?:les|tes) (?:poignets|mains)[^.!?]{0,20}(?:retire|repousse|ecarte)|je (?:te )?(?:recule|repousse)(?! (?:contre|sur|doucement contre))|je (?:m'ecarte|m'eloigne|me degage|tourne les talons|sors|m'en vais)(?![a-z])/;
  const HISBYE = /(?<![a-z])(?:bonne (?:soiree|nuit|journee)|au revoir|de loin|de la main)(?![a-z])/;
  /** Où est sa main à lui, d'après ses propres gestes : « sur ta cuisse, sous ta jupe ». */
  function contact(messages) {
    let at = "", under = "", age = 0;
    talk(messages).slice(-14).forEach((m) => {
      if (m.role !== "user") { if (at && OFFHER.test(fold(narrT(bare(m.content))))) { at = ""; under = ""; } return; }
      const f = " " + fold(bare(m.content)) + " ";
      if (LET.test(f) || HISBYE.test(f) && !/(?<![a-z])(?:te |t')(?:serr|embrass|retien|caress)/.test(f)) { at = ""; under = ""; return; }
      if (/soulev[^.!?]{0,20} par (?:les|tes) (?:fesses|cuisses)/.test(f)) { at = "sous tes fesses, il te porte"; under = ""; age = 0; return; }
      if (at && ++age > 3) { at = ""; under = ""; } // plus rien n'en parle depuis trois messages
      if (!TOUCH.test(f) || !/(?<![a-z])(?:mains?|doigts?|paumes?|caress\w*|effleure|masse|clito|doigte)(?![a-z])/.test(f)) return;
      const own = f.replace(/(?:ma|mes) (?:mains?|doigts|paumes?)/g, " "), p = PART.find(([, re]) => re.test(own)), u = own.match(/sous (?:ta |ton |tes |la |le |l')(jupe|robe|chemis\w+|haut|top|tee-shirt|t-shirt|pull|debardeur|chemise|culotte|soutien-gorge|short|pantalon)/);
      age = 0;
      if (u && !(p && p[0] !== "dans la tienne")) { under = u[1]; if (!at) at = /jupe|robe|culotte|short|pantalon/.test(u[1]) ? "sur ta cuisse" : "sur ta peau"; }
      else if (p) { if (p[0] !== at && !/cuisse/.test(p[0] + at)) under = ""; at = p[0]; if (u) under = u[1]; }
    });
    return at ? at + (under ? ", sous " + ({ jupe: "ta jupe", robe: "ta robe", culotte: "ta culotte", chemise: "ta chemise" }[under] || "ton " + under.replace("debardeur", "débardeur")) : "") : "";
  }
  const KISS = /(?<![a-z])(?:t'embrasse|m'embrasses?|embrasse(?:-moi)? |baiser|(?:ta|ma|nos|tes|mes) (?:langues?|levres) (?:contre|sur|trouvent|se)|capture (?:tes|mes) levres|contre (?:ta|ma) bouche|(?:ma|ta) langue|levres (?:sur|contre) (?:les|la|ma|ta))/;
  const kissed = (messages) => talk(messages).slice(-40).some((m) => KISS.test(fold(bare(m.content))));
  const YESHER = /(?<![a-z])(?:(?:ne |n')?(?:t')?arretes? pas|(?:ne )?veux pas que tu (?:t')?arretes?|j'ai (?:tellement |trop |vraiment )?envie (?:de toi|que tu|qu'on)|continue(?![a-z])|embrasse-moi|touche-moi|reste comme ca|encore(?= [.!]|[.!…]))/;
  const NOHER = /(?<![a-z])(?:stop(?![a-z])|arrete(?:-toi| ca| tout|[.!,])|(?<!que )non[ ,.!]+(?:pas|arrete|je ne)|pas (?:maintenant|ce soir|comme ca|ici)|on ne devrait pas|je prefere qu'on s'arrete|recule(?![a-z]))/;
  /** Son accord à elle : la phrase où elle l'a donné, tant qu'elle n'est pas revenue dessus et que lui n'a rien arrêté. */
  function given(messages) {
    let q = ""; talk(messages).slice(-16).forEach((m) => { const t = bare(m.content), f = fold(t);
      if (m.role === "user") { if (LET.test(" " + f + " ")) q = ""; return; }
      const parts = t.replace(/[«»*]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || [];
      if (parts.some((p) => NOHER.test(fold(p)) && !YESHER.test(fold(p)))) { q = ""; return; }
      const y = parts.map((p) => p.trim()).find((p) => YESHER.test(fold(p))); if (y) q = y.replace(/^.*?(?:[,;…]|(?<![\wÀ-ÿ])mais(?![\wÀ-ÿ]))\s*(?=.*$)/i, (z) => (YESHER.test(fold(y.slice(z.length))) ? "" : z)).replace(/^(?:mais|et|oui)[ ,…]+/i, "").replace(/[.!…]+$/, "").slice(0, 70); });
    return q;
  }
  // Geste commencé et jamais fini : Yolande pose quatre fois la main sur sa ceinture sans jamais la défaire
  const FINISH = { ceinture: "tu la défais", pantalon: "tu l'ouvres", jean: "tu l'ouvres", braguette: "tu l'ouvres", chemise: "tu la déboutonnes", chemisier: "tu le déboutonnes", boxer: "tu le baisses", "caleçon": "tu le baisses", slip: "tu le baisses", "t-shirt": "tu le lui enlèves", pull: "tu le lui enlèves", sweat: "tu le lui enlèves", veste: "tu la lui enlèves" };
  const hersGest = (m) => { const t = bare(m.content); return (t.match(/\*[^*]+\*/g) || []).join("\n") || t.replace(/«[^»]*»/g, "\n"); };
  /** { o: vêtement à lui, n: fois où sa main y est revenue } — vide dès qu'il est ouvert ou retiré. */
  function pending(messages) {
    const L = window.leaLong; if (!L || !L.OBJ) return null; const R = L.register(messages), n = {}, last = {};
    const re = new RegExp("(?:mains?|doigts?|paumes?|ongles?|pouces?|je joue avec|je tire sur|j'effleure|je m'attarde sur)([^.!?«»*\\n]{0,70}?)(?:ta|ton|tes|la boucle de ta|les boutons de ta|les boutons de ton) (" + L.OBJ + ")(?![\\wÀ-ÿ])", "gi");
    talk(messages).slice(-24).forEach((m, i) => {
      if (m.role !== "assistant") return; const t = hersGest(m), got = {}; let x; re.lastIndex = 0;
      while ((x = re.exec(t))) { const o = L.normObj(x[2].toLowerCase()); if (!FINISH[o] || /à travers|agripp|serr/i.test(x[1])) continue; got[o] = 1; }
      Object.keys(got).forEach((o) => { n[o] = (n[o] || 0) + 1; last[o] = i; }); });
    // Sa chemise est retirée, son t-shirt aussi : un seul haut pour lui
    const topOff = ["chemise", "t-shirt", "pull", "sweat", "haut", "top"].some((o) => (R.fait["lui|" + o] || {}).st === "retiré");
    const bareT = topOff || talk(messages).slice(-24).some((m) => /(?<![a-z])(?:ton|mon) torse nu(?![a-z])/.test(fold(bare(m.content))));
    const open = (o) => !!R.fait["lui|" + o] || (bareT && /^(?:chemise|t-shirt|pull|sweat|veste)$/.test(o)) || (o === "ceinture" && !!R.fait["lui|pantalon"]);
    const k = Object.keys(n).filter((o) => !open(o)).sort((a, b) => n[b] - n[a] || last[b] - last[a])[0];
    return k ? { o: k, n: n[k] } : null;
  }
  // « Montre-moi », « dis-moi ce que tu veux », « je recule d'un petit pas » : elle lui rend la main au lieu d'agir
  const HANDBACK = /(?<![a-z])(?:montre-(?:moi|le-moi)|dis-(?:moi|la-moi|le-moi)|fais-moi (?:sentir|voir)|qu'est-ce que tu (?:vas|veux|comptes|attends)|que veux-tu|je t'ecoute|alors continue|a toi de|sois sincere)(?![a-z])/, HOLD = /(?<![a-z])(?:je recule d'un|pas si vite|doucement|tu ne m'auras pas|avant ca|je veux d'abord)(?![a-z])/;
  function stall(messages) { const h = talk(messages).filter((m) => m.role === "assistant").slice(-5).map((m) => fold(bare(m.content))); return { back: h.filter((t) => HANDBACK.test(t)).length, hold: h.filter((t) => HOLD.test(t)).length }; }
  /** Troisième fois sur la même ceinture : le geste est mené au bout dans le texte, quel que soit le modèle. */
  function finish(text, messages) {
    const p = pending(messages); if (!p || p.o !== "ceinture" || p.n < 2 || !given(messages)) return text;
    let done = /(?:défai[st]|défont|débouc?l|ouvre|retire|enlève)[^.!?]{0,20}ta ceinture/i.test(text); if (done) return text;
    const once = (re, to) => { if (done) return; const t = text.replace(re, (...a) => { if (done) return a[0]; done = true; return typeof to === "function" ? to(...a) : to; }); text = t; };
    once(/(?<![\wÀ-ÿ])([Mm])es (doigts|mains) qui [^.!?,«»*]{2,40}? (?:sur|avec|à|vers|jusqu'à) (?:la boucle de )?ta ceinture/, (m, a, b) => a + "es " + b + " qui défont ta ceinture");
    once(/(?<![\wÀ-ÿ])([Mm])es (doigts|mains) [a-zà-ÿ'’ ]{3,40}? (?:sur|avec|à|vers|jusqu'à) (?:la boucle de )?ta ceinture/, (m, a, b) => a + "es " + b + " défont ta ceinture");
    once(/(?<![\wÀ-ÿ])([Jj])e (?:pose|glisse|laisse glisser|descends|remonte|fais glisser|ramène) (?:ma main|mes mains|mes doigts|la main|une main|la paume)[^.!?,«»*]{0,40}? (?:sur|vers|à|jusqu'à) (?:la boucle de )?ta ceinture/, (m, a) => a + "e défais ta ceinture");
    once(/(?<![\wÀ-ÿ])(?:la paume de )?([Mm])a main (?:posée|glissée|glissant|revenue) (?:sur|à|vers|jusqu'à) (?:la boucle de )?ta ceinture/, (m, a) => (a === "M" ? "J" : "j") + "e défais ta ceinture");
    return text;
  }
  const pieces = (t) => (bare(t).replace(/[«»*()]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).map((x) => x.trim()).filter(Boolean);
  const FILL = new Set("je tu il elle on ca c'est est et ou mais oui non un une le la les de des du en que qui pas ne me te se toi moi ton ta tes mon ma mes sur dans avec pour plus si comme tout bien peu".split(" "));
  const core = (t) => fold(t).replace(/[^a-z' ]+/g, " ").split(/\s+/).map((w) => w.replace(/^(?:j|t|m|s|l|d|n|c|qu)'/, "")).filter((w) => w.length > 2 && !FILL.has(w)).map((w) => (/^profond/.test(w) ? "fond" : w.length < 6 ? w.replace(/e?s?$/, "") : stem(w)));
  const same = (a, b) => { if (!a.length || !b.length) return false; if (a.length === 1 && b.length === 1) return a[0] === b[0] && a[0].length > 3; const S = new Set(b), n = a.filter((x) => S.has(x)).length; return n >= 2 && n / Math.min(a.length, b.length) >= 0.8 && n / Math.max(a.length, b.length) >= 0.5; };
  /** Ce qu'elle a déjà dit au moins deux fois dans ses dernières réponses (paroles seulement). */
  function loops(messages) {
    const l = talk(messages).filter((m) => m.role === "assistant").slice(-6).map((m) => pieces(bare(m.content).replace(/\*[^*]*\*/g, "\n")).map((x) => ({ x, k: core(x) })).filter((y) => y.k.length && y.x.split(/\s+/).length >= 3)), out = [];
    for (let i = l.length - 1; i > 0; i--) for (const a of l[i]) if (!out.some((o) => same(o.k, a.k)) && l.slice(0, i).some((p) => p.some((b) => same(a.k, b.k)))) out.push(a);
    return out.slice(0, 3).map((a) => a.x.replace(/^(?:mais|et|oui)[ ,…]+/i, "").replace(/[.!…]+$/, "").slice(0, 60));
  }
  /** Gestes revenus dans au moins deux de ses cinq dernières réponses (« je croise les jambes », « je ris nerveusement »). */
  function gestures(messages) {
    const l = talk(messages).filter((m) => m.role === "assistant").slice(-5).map((m) => { const t = bare(m.content), g = (t.match(/\*[^*]+\*/g) || []).join("\n") || t.replace(/«[^»]*»/g, "\n"); return g.replace(/\*/g, " ").split(/[.!?…,;\n]+|(?<![\wÀ-ÿ])(?:et|puis|tout en)(?![\wÀ-ÿ])/).map((x) => x.trim()).filter((x) => /^(?:je |j'|me |m')/i.test(x)).map((x) => ({ x, k: core(x).slice(0, 2) })).filter((y) => y.k.length); });
    const out = []; for (let i = l.length - 1; i > 0; i--) for (const a of l[i]) if (!out.some((o) => o.k.join() === a.k.join()) && l.slice(0, i).some((p) => p.some((b) => b.k.join() === a.k.join()))) out.push(a);
    return out.slice(0, 4).map((a) => a.x.split(/\s+/).slice(0, 5).join(" "));
  }
  /** Phrases de geste d'une réponse, réduites à leurs mots porteurs. */
  const hersNarr = (t) => (String(t).replace(/«[^»]*»|\([^()]*\)/g, "\n").match(/[^.!?…*\n]+/g) || []).filter((x) => /^\s*(?:je |j')/i.test(x)).map(core);
  /** Historique envoyé au modèle sans ses propres redites : il imite ce qu'il relit. */
  function thin(list) {
    const seen = [], met = {}, moves = {}, said1 = new Set();
    return (Array.isArray(list) ? list : []).map((m) => {
      if (!m || m.role !== "assistant" || photo(m)) return m; const t0 = bare(m.content); if (t0.length < 30) return m;
      const t = t0.split("\n").map((x) => { const y = moveFix(handFix(typoFix(detFix(x)))); return y.replace(STAY, "") === y ? y : stayFix(y, true, Math.max(0, wordsOf(y).length - 4)); }).join("\n"); if (t !== t0) m = Object.assign({}, m, { content: t });
      // Une idée redite dans toutes ses réponses est recopiée sans fin : le modèle ne la relit plus que deux fois
      { const wm = Object.keys(moves).filter((k) => moves[k] >= 2); motifsOf(narrT(m.content)).forEach((k) => { moves[k] = (moves[k] || 0) + 1; }); const r0 = () => Math.max(0, wordsOf(m.content).length - 14); let c = motifFix(m.content, wm, r0()); c = pourFix(c, Math.max(0, wordsOf(c).length - 14)); if (c !== m.content) m = Object.assign({}, m, { content: c }); }
      // « Comme ça. » relu dix fois est redit une onzième : une seule reste dans l'historique
      { let gone = false; const c = m.content.replace(/«([^»]*)»/g, (q, a) => { const b = a.replace(SENT, (z, s) => { const k = fold(s).replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim(); if (!k || !STOCK.test(k)) return z; if (said1.has(k)) { gone = true; return ""; } said1.add(k); return z; }); return "«" + b + "»"; }); if (gone && wordsOf(c).length >= 8) m = Object.assign({}, m, { content: tidy(c) }); }
      { const had = Object.keys(met).filter((k) => met[k] >= 2); ideasOf(m.content).forEach((k) => { met[k] = (met[k] || 0) + 1; }); if (had.length) { const s = ideaFix(m.content, had, Math.max(0, wordsOf(m.content).length - 12)); if (s !== m.content) m = Object.assign({}, m, { content: s }); } }
      return thin1(m); });
    function thin1(m) { const t = bare(m.content);
      let kept = 0; const mine = [], out = t.replace(/([^.!?…«»*()\n]+)([.!?…]*)(\s*)/g, (z, a, p, sp) => { const k = core(a); if (!k.length || a.trim().split(/\s+/).length < 3) { return z; } if (seen.some((q) => same(k, q))) return ""; mine.push(k); kept++; return z; });
      mine.forEach((k) => seen.push(k)); if (seen.length > 160) seen.splice(0, seen.length - 160);
      return kept ? Object.assign({}, m, { content: tidy(out) }) : m; }
  }
  const tidy = (t) => String(t).replace(/«[\s,;:.…]*»|\*[\s,;:.…]*\*|\([\s,;:.…]*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/«\s*/g, "« ").replace(/\s*»/g, " »").replace(/\s+\*(?=\s|$)/g, "*").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/([a-zà-ÿ][.!?…])(?=[A-ZÀ-Ý][a-zà-ÿ' ])/g, "$1 ").trim();

  /** Où est sa main à elle, d'après ses deux dernières réponses. */
  function herHand(messages) {
    const h = talk(messages).filter((m) => m.role === "assistant").slice(-2).map((m) => fold(bare(m.content))).join(" ");
    return /je te (?:branle|masturbe)|(?:je (?:saisis|prends|empoigne|serre|caresse|tiens|enserre) |(?:ma|une|mon autre|l'autre) (?:main|paume)[^.!?]{0,60})(?:ta (?:queue|bite|verge)|ton (?:sexe|membre))/.test(h) ? "sur sa queue" : /ma main[^.!?]{0,40}sous ton (?:tee-shirt|t-shirt|pull|haut)|mes (?:mains|doigts|paumes)[^.!?]{0,30}(?:ton torse|ta peau)/.test(h) ? "sur son torse" : /mes (?:mains|doigts|bras)[^.!?]{0,30}(?:ta nuque|ton cou|tes cheveux)/.test(h) ? "sur sa nuque" : "";
  }
  /** Son corps à elle prêté au joueur (« je te branle tout en te caressant le clito ») : remis à la bonne personne. */
  const HERS = "clito(?:ris)?|chatte|vagin|vulve|fente|petite culotte|culotte|soutien-gorge", P31 = { caresse: "caresses", lèche: "lèches", suce: "suces", touche: "touches", frotte: "frottes", doigte: "doigtes", effleure: "effleures", masse: "masses", embrasse: "embrasses", titille: "titilles", stimule: "stimules" };
  function bodyFix(text) {
    const V1 = Object.keys(P31).join("|"), rx = (x) => new RegExp("(?<![\\wÀ-ÿ])" + x + "(?![\\wÀ-ÿ])", "gi"), up = (m, t) => (/^[A-ZÀ-Ý]/.test(m) ? t[0].toUpperCase() + t.slice(1) : t);
    return String(text || "")
      .replace(rx("(?:tout )?en te (" + V1 + ")(?:e)?ant (le|la) (" + HERS + ")"), (m, v, d, p) => "pendant que tu me " + P31[v.toLowerCase()] + " " + d + " " + p)
      .replace(rx("(?:tout )?en te (caress|lèch|suç|touch|frott|doigt|effleur|mass|embrass|titill|stimul)ant (le|la) (" + HERS + ")"), (m, v, d, p) => { const k = Object.keys(P31).find((x) => x.startsWith(v.toLowerCase().replace("ç", "c"))) || "caresse"; return "pendant que tu me " + P31[k] + " " + d + " " + p; })
      .replace(rx("je te (" + V1 + ") (le|la) (" + HERS + ")"), (m, v, d, p) => up(m, "tu me " + P31[v.toLowerCase()] + " " + d + " " + p))
      .replace(rx("(ton|ta|tes) ((?:petite? |beau )?(?:" + HERS + "))"), (m, d, p) => up(m, { ton: "mon", ta: "ma", tes: "mes" }[d.toLowerCase()] + " " + p))
      .replace(rx("je te suis (les|la) lèvres?"), (m, d) => up(m, "je te mords " + d + " lèvre" + (d === "les" ? "s" : "")));
  }

  // « Je tire ta robe de soirée par-dessus tes épaules… Tes seins se libèrent » (Yolande, 27/12) : SA robe, SES épaules.
  const W1 = "(?<![\\wÀ-ÿ])", W2 = "(?![\\wÀ-ÿ])", FEMW = "robes?|jupe|nuisette|soutien-gorge|culotte|string|tanga|shorty|chemisier|corsage|bustier|blouse|collants|bas|bretelles?|décolleté|seins?", NEUT = "pantalon|jean|short|jogging|chemise|t-shirt|tee-shirt|pull|sweat|veste|ceinture|braguette|boxer|caleçon|slip|peignoir|débardeur", ADJW = "(?:(?:petite?s?|longues?|courte|belles?|jolie?s?|légère|fine|vieille|grande|lourds?|beaux) ){0,2}";
  const MINE = { ton: "mon", ta: "ma", tes: "mes" }, HISP = { mon: "ton", ma: "ta", mes: "tes" }, keep1 = (a, b) => (/^[A-ZÀ-Ý]/.test(a) ? b.charAt(0).toUpperCase() + b.slice(1) : b);
  /** Vêtements nommés par le JOUEUR, qui ne se trompe pas : « ta robe » = à elle, « mon pantalon » = à lui. */
  function owners(messages) {
    const o = { elle: new Set(), lui: new Set() }, re = new RegExp(W1 + "(mon|ma|mes|ton|ta|tes) " + ADJW + "(" + FEMW + "|" + NEUT + ")" + W2, "gi");
    talk(messages).forEach((m) => { if (m.role !== "user") return; let x; re.lastIndex = 0; const t = bare(m.content).replace(/[’‘]/g, "'"); while ((x = re.exec(t))) o[/^m/i.test(x[1]) ? "lui" : "elle"].add(x[2].toLowerCase()); });
    return o;
  }
  const PARTS = "épaules?|bras|hanches|cuisses|chevilles|jambes|corps|dos|peau|ventre|pieds|taille|poitrine|genoux";
  function ownFix(text, messages) {
    const ow = owners(messages); let src = String(text || "").replace(/[’‘]/g, "'");
    return src.replace(/[^.!?…\n«»*]+[.!?…]*/g, (sent) => {
      let mine = false;
      let s = sent.replace(new RegExp(W1 + "(ton|ta|tes) (" + ADJW + ")(" + FEMW + "|" + NEUT + ")" + W2, "gi"), (m, d, adj, w) => {
        const k = w.toLowerCase(), fem = new RegExp("^(?:" + FEMW + ")$").test(k); if (ow.lui.has(k) || (!fem && !ow.elle.has(k)) || /de chambre/.test(sent)) return m;
        mine = true; return keep1(d, MINE[d.toLowerCase()]) + " " + adj + w; });
      // Vêtement du joueur dit « mon pantalon » par elle, alors qu'elle n'en porte pas
      s = s.replace(new RegExp(W1 + "(mon|ma|mes) (" + ADJW + ")(" + NEUT + ")" + W2, "gi"), (m, d, adj, w) => (ow.lui.has(w.toLowerCase()) && !ow.elle.has(w.toLowerCase()) ? keep1(d, HISP[d.toLowerCase()]) + " " + adj + w : m));
      // Le tissu glisse sur SON corps à elle : morceau par morceau, sauf là où c'est elle qui le touche
      if (mine && /gliss|tomb|descend|par-dessus|le long|retir|enl[èe]v|remont|soul[èe]v|tire/i.test(s)) s = s.split(/(,\s*|\s+(?:et|puis|pendant que|tandis que)\s+)/).map((c) => (/(?:mes (?:mains?|doigts|lèvres|paumes)|ma (?:main|bouche|langue))|je (?:te |t'|me |m')/i.test(c) ? c : c.replace(new RegExp(W1 + "((?:par-dessus|le long de|sur|autour de|à|de|jusqu'à|contre) )(tes|ton|ta) (" + PARTS + ")" + W2, "gi"), (m, pr, d, w) => pr + MINE[d.toLowerCase()] + " " + w))).join("");
      return s; });
  }
  // Le joueur accordé au mauvais genre (« Je bois aux filles qui savent prendre leur temps » dit à un homme)
  const GEN = { belle: "beau", douce: "doux", prête: "prêt", sûre: "sûr", patiente: "patient", impatiente: "impatient", gentille: "gentil", curieuse: "curieux", seule: "seul", tendue: "tendu", nerveuse: "nerveux", gourmande: "gourmand", coquine: "coquin", mignonne: "mignon", pressée: "pressé", jalouse: "jaloux", sérieuse: "sérieux", audacieuse: "audacieux", dangereuse: "dangereux", trempée: "trempé", fatiguée: "fatigué", surprenante: "surprenant", charmante: "charmant", excitée: "excité", venue: "venu", revenue: "revenu", restée: "resté", rentrée: "rentré", folle: "fou", attentionnée: "attentionné", charmeuse: "charmeur", séductrice: "séducteur", menteuse: "menteur", vilaine: "vilain", insolente: "insolent" };
  // Participes dont le complément est une personne (« une question que je ne t'ai jamais posée » reste au féminin)
  const PERS = /^(?:quitté|laissé|aimé|regardé|vu|revu|attendu|entendu|compris|reconnu|retrouvé|oublié|appelé|rappelé|invité|embrassé|touché|choisi|déçu|blessé|vexé|cherché|suivi|écouté|remercié|aidé|poussé|trompé|trahi|abandonné|désiré|épousé|réveillé|surpris|changé|remarqué|perdu|connu|rencontré|préféré|jugé|rejeté|humilié|accusé|défendu|soutenu|soigné|séduit|excité|observé|critiqué|négligé|convaincu|amené|ramené|accueilli|serré|caressé|déshabillé)$/;
  const BACKG = Object.keys(GEN).reduce((o, k) => { o[GEN[k]] = k; return o; }, {});
  function genderFix(text, woman) {
    const D = woman ? BACKG : GEN, K = Object.keys(D).sort((a, b) => b.length - a.length).join("|");
    let t = String(text || "").replace(/[’‘]/g, "'")
      .replace(new RegExp(W1 + "((?:tu (?:es|étais|seras|as l'air|sembles|parais)|t'es|te voilà|reste|sois) (?:(?:si|très|trop|bien|plutôt|vraiment|tellement|déjà|encore|toujours|plus|aussi|pas|un peu|tout|toute) ){0,2})(" + K + ")" + W2 + "(?! (?:que|de|des) (?:femmes?|filles?))", "gi"), (m, a, w) => a.replace(/toute $/, "tout ") + D[w.toLowerCase()])
      .replace(new RegExp(W1 + "(tu (?:es|n'es (?:pas|qu')) ?|t'es |espèce d'|quel(?:le)? )(une?) (petite? |sacrée? |vraie? )?(" + K + ")" + W2, "gi"), (m, a, u, adj, w) => a + (woman ? "une " : "un ") + (adj ? (woman ? adj.trim().replace(/e?$/, "e") : adj.trim().replace(/e$/, "").replace(/^sacré$/, "sacré")) + " " : "") + D[w.toLowerCase()]);
    if (woman) return t;
    // « Ma fille ne t'a pas quittée », « tu n'as pas à porter ça seule » dit à un homme
    t = t.replace(/(?<![\wÀ-ÿ])([Tt]'(?:as|es|a|ont|avaient|avait|avais|étais|aura|auront|aurait|auraient|ai|aurais)(?: (?:pas|plus|jamais|déjà|toujours|vraiment|bien|trop|même|encore|enfin|tellement|un peu)){0,2} )([a-zà-ÿ]{2,}(?:é|i|u|is|it))e(?![\wÀ-ÿ'-])/g, (m, a, v) => (/^t'(?:es|étais)/i.test(a) || PERS.test(v) ? a + v : m))
      .replace(/[^.!?…\n«»*]+/g, (s) => (/(?<![\wÀ-ÿ])tu(?![\wÀ-ÿ])/i.test(s) && !/(?<![\wÀ-ÿ])(?:je|j'|me|m'|elle|elles|moi|ma|une|la)(?![\wÀ-ÿ])/i.test(s) ? s.replace(/(?<![\wÀ-ÿ])toute seule(?![\wÀ-ÿ])/g, "tout seul").replace(/(?<![\wÀ-ÿ])seule(?![\wÀ-ÿ])/g, "seul") : s));
    return t.split(/(«[^»]*»)/).map((g) => (!/^«/.test(g) ? g : g
      .replace(/(?<![\wÀ-ÿ])((?:je bois|je lève mon verre|santé|à la santé|j'aime|j'adore|rares? sont|il y a peu|je me méfie|je préfère|j'apprécie)[^.!?«»]{0,18}?)(aux|les|des|de|à ces|ces) (?:jeunes )?(?:filles|femmes) qui(?![\wÀ-ÿ])/gi, (m, a, d) => a + d + (/^de$/i.test(d) ? " d'hommes qui" : " hommes qui").replace(/^ d'/, " ").replace(/^ /, " "))
      .replace(/(?<![\wÀ-ÿ])une (?:fille|femme) (comme toi|qui sait (?:servir|écouter|attendre|prendre|y faire))/gi, "un homme $1")
      .replace(/(?<![\wÀ-ÿ])ma (belle|jolie|chérie|grande|petite)(?=\s*[,.!?…»])/gi, (m, w) => ({ belle: "mon beau", jolie: "beau gosse", "chérie": "mon chéri", grande: "mon grand", petite: "mon grand" }[w.toLowerCase()])))).join("");
  }
  /** « le mien qui frôle le sien », « sans le quitter des yeux » : dans son récit, l'autre c'est lui → « tu ». */
  const OTHERS = /(?<![\wÀ-ÿ])(?:(?:mon|ton|son|ma|ta|sa|notre|un|une) (?:ex|mari|père|fils|frère|patron|chef|ami|amie|voisin|voisine|mère|fille|sœur|collègue|chien|chat|serveur|serveuse))(?![\wÀ-ÿ])/i;
  function youFix(text, woman, othersRe) {
    const LE = woman ? "la" : "le";
    return String(text || "").replace(/[’‘]/g, "'").split(/(«[^»]*»)/).map((g) => (/^«/.test(g) ? g : g.replace(/[^.!?…\n]+[.!?…]*/g, (s) => (OTHERS.test(s) || (othersRe && othersRe.test(s)) ? s : s
      // « tes mains dans les siennes » : les miennes ; « le mien qui frôle le sien » : le tien
      .replace(/(?<![\wÀ-ÿ])(le|la|les) (sien(?:ne)?s?)(?![\wÀ-ÿ])/g, (m, d, w, at) => { const l = (s.slice(0, at).match(/(?<![\wÀ-ÿ])(?:mon|ma|mes|mienn?e?s?|ton|ta|tes|tienn?e?s?)(?![\wÀ-ÿ])/gi) || []).pop() || "m"; return d + " " + w.replace("sien", /^t/i.test(l) ? "mien" : "tien"); })
      .replace(new RegExp("(?<![\\wÀ-ÿ])(sans|en) " + LE + " (quitter|lâcher|quittant|fixant|dévisageant) (des yeux|du regard)", "g"), "$1 te $2 $3")
      .replace(new RegExp("(?<![\\wÀ-ÿ])en " + LE + " (fixant|dévisageant|regardant)(?=\\s*[.,*]|$)", "g"), "en te $1")
      // « Je lui tape l'épaule » : adressé au joueur (« Je te tape l'épaule »)
      .replace(/(?<![\wÀ-ÿ])([Jj]e|[Oo]n) lui (?=(?:tape|souris|prends|touche|serre|caresse|glisse|lance|jette|chuchote|murmure|souffle|dis|demande|réponds|tends|donne|montre|fais|offre|envoie|adresse|pose|passe)(?![\wÀ-ÿ]))([a-zà-ÿ]+)/g, (m, su, v) => su + (/^[aàâeéèêiîoôuûyhœ]/i.test(v) ? " t'" : " te ") + v)
      // « pour le laisser venir », « sans le laisser deviner », « de son approche »
      .replace(new RegExp("(?<![\\wÀ-ÿ])(pour|sans|à|de) " + LE + " (laisser (?:venir|faire|parler|deviner|croire|approcher|partir)|faire (?:attendre|languir|réagir|parler|taire|rire)|embrasser|provoquer|déstabiliser|rassurer|taquiner|retenir)(?![\\wÀ-ÿ])", "g"), (m, p, v) => p + " " + (/^e/.test(v) ? "t'" : "te ") + v)
      .replace(woman ? /$^/ : /(?<![\wÀ-ÿ])(pour|avant|afin|sans|que|assez pour) qu'il (sente|sache|croie|voie|comprenne|parte|reste|vienne|remarque|devine|entende|réagisse|recule|parle|tienne|approche|regarde)(?![\wÀ-ÿ])/g, "$1 que tu $2s")
      .replace(/(?<![\wÀ-ÿ])(de|à|par) son approche(?![\wÀ-ÿ])/g, "$1 ton approche"))))).join("");
  }
  /** Fautes de frappe et élisions du modèle : « ton torre », « je te embrasse », « Je détourne le regard, lent. » */
  function typoFix(text) {
    return String(text || "").replace(/(?<![\wÀ-ÿ])torre(?![\wÀ-ÿ])/g, "torse")
      // « je halte contre ton cou » (haleter), « je les recroquevis derrière une oreille », « quand tu me serras eu »
      .replace(/(?<![\wÀ-ÿ])((?:[JjTt][eu]|[Ii]l|[Ee]lle|[Ee]n) )hal(?:e|è|et)?t(e|es|ant|ais|ait)(?![\wÀ-ÿ])/g, (m, a, e) => a + (/^an|^ai/.test(e) ? "halet" : "halèt") + e)
      .replace(/(?<![\wÀ-ÿ])([Jj]e )(les |la |le )?recroquevi(?:s|t|lle)(?= (?:derrière|sur|autour de) (?:une |mon |l')\s?oreille)/g, (m, a, b) => a + (b || "") + "glisse").replace(/(glisse derrière )une oreille/g, "$1mon oreille").replace(/(?<![\wÀ-ÿ])([JjTt][eu] (?:me |te )?)recroquevi(s|t)(?![\wÀ-ÿ])/g, "$1recroqueville")
      .replace(/(coup(?:e|ait|er)|manque|reprends?|reprendre|retiens|perds?) (la|ma|ta) ressource/g, (m, v, d) => v + " " + d + " respiration").replace(/(?<![\wÀ-ÿ])([Qq]uand tu m)(?:e )?(?:'auras?|e?s?er+as|auras?|seras) eue?(?![\wÀ-ÿ])/g, "$1'auras eue")
      .replace(/(?<![\wÀ-ÿ])([Dd]is|[Dd]onne|[Mm]ontre|[Ff]ais|[Pp]rends|[Rr]ends)-(le|la|les) (moi|lui|nous)(?![\wÀ-ÿ])/g, "$1-$2-$3")
      .replace(/(?<![\wÀ-ÿ])([Jj]e (?:(?:ne|lui|te|me|le|la|les|y|en|nous|vous) |[tml]')*[a-zà-ÿ]+)ait(?![\wÀ-ÿ])/g, "$1ais")
      .replace(/(?<![\wÀ-ÿ])gagne toi(?![\wÀ-ÿ])/g, "te gagne").replace(/(?<![\wÀ-ÿ])(me [a-zà-ÿ]+ )tout entier(?![a-zà-ÿ])/g, "$1tout entière")
      // « tu répare », « tu range » : il manque le s
      .replace(/(?<![\wÀ-ÿ-])([Tt]u (?:(?:ne|me|le|la|les|lui|y|en|nous) |[mtln]')*)(?!elle|comme|même|entre |une |quelque|chaque|autre|encore|seule)([a-zà-ÿ]{3,}[bcdfghjklmnpqrstvxzuiy]e)(?![\wÀ-ÿ'-])/g, "$1$2s")
      // « Je l'ai remarquée, moi, quand tu es venu » : c'est lui
      .replace(/(?<![\wÀ-ÿ])([Jj])e l'ai remarquée?(?=,? (?:moi,? )?(?:quand|le jour où|la fois où|dès que) tu )/g, "$1e t'ai remarqué")
      .replace(/([a-zà-ÿ]), lui(?=\s*(?:[.!…]|\)|$))/g, "$1").replace(/(?<![\wÀ-ÿ])([Tt]u) (?:ne )?nous oubl(?:i?es) personne/g, "$1 n'oublies personne").replace(/(?<![\wÀ-ÿ])([Jj]e) ricoche (?:sur )?(ton|ta) ([a-zà-ÿ]+) avec mon pouce/g, "$1 tapote $2 $3 du pouce")
      // Une femme adulte ne se compare pas à une adolescente
      .replace(/,? (?:comme|telle?) (?:une |d'une )?(?:toute )?(?:jeune )?(?:adolescente?|ado|gamine?|collégienne|lycéenne|écolière|fillette|petite fille|gosse|enfant)(?: (?:amoureuse|en faute|prise en faute|de (?:seize|dix-sept|quinze|quatorze|1[0-7]) ans|qui (?:découvre|attend)[^.,!?…*»)]{0,30}))?(?= *(?:[.,;!?…*»)]|et |alors ))/gi, "").replace(/(?<![\wÀ-ÿ])([Jj]e )(serr|mass|frott|press|caress|embrass|grimp|gliss)age(?= (?:mes|mon|ma|tes|ton|ta|les|le|la|contre|sur|plus)(?![\wÀ-ÿ]))/g, "$1$2e")
      .replace(/(je te (?:regarde|vois)) comme tel(?:le)?(?![\wÀ-ÿ])/g, "$1 comme un homme").replace(/(?<![\wÀ-ÿ])([Jj])e (?:te )?baise (?:la|ta) bouche(?![\wÀ-ÿ])/g, "$1e t'embrasse à pleine bouche").replace(/à pleine bouche (plus (?:fort|longtemps|doucement))/g, "$1, à pleine bouche").replace(/(?<![\wÀ-ÿ])([Tt])u me baises? la bouche(?![\wÀ-ÿ])/g, "$1u m'embrasses à pleine bouche")
      .replace(/(?<![\wÀ-ÿ])([Tt]u (?:(?:ne |me |te |nous |vous |le |la |les |lui |y |en )|(?:n'|m'|t'|l'))*(?:baise|embrasse|caresse|touche|regarde|serre|pousse|tire|garde|laisse|donne|trouve|aime|demande|montre|goûte|colle|glisse|effleure|dévore|relève|soulève|enlève|retire|enfonce|pénètre|continue|accélère|goute))(?![\wÀ-ÿ'-])/g, "$1s")
      .replace(/(?<![\wÀ-ÿ])([Jj])e basse(?= (?:mon|ma|mes|le|la|les) )/g, "$1e baisse").replace(/contre ta lèvre(?![\wÀ-ÿ])/g, "contre tes lèvres").replace(/(?<![\wÀ-ÿ])([Jj])e sors de mon soutien-gorge/g, "$1e dégrafe mon soutien-gorge").replace(/(?<![\wÀ-ÿ])([Jj])e suis ton regard glisser/g, "$1e sens ton regard glisser")
      .replace(/(?<![\wÀ-ÿ-])([Tt]|[Mm]|[Ss]|[Jj]|[Nn])e (?=(?:[aàâeéèêiîoôuœy][a-zà-ÿ]{2,}|y|en|ai|a|as|es|est)(?![\wÀ-ÿ]))(?!onz|ouist|oui(?![a-z]))/g, "$1'")
      .replace(/((?:^|[.!?…*]\s*)Je [^.!?…*«»]{4,60}), lent(?=\s*[.…*])/g, "$1, lentement");
  }

  // Comment chaque famille vit un rapprochement : la timide ne parle pas comme l'audacieuse (avant : « crûment » pour toutes)
  const CLOSE = {
    timide: ["Ta timidité passe par le corps, plus par des excuses : le souffle qui se coupe, la voix qui baisse, le visage caché contre lui. Peu de mots, simples et vrais.", "Tu oses davantage : tu dis à voix basse ce qui te plaît, tu guides son geste, tu ris contre lui quand ça te trouble.", "Avec lui tu n'as plus besoin de te cacher : tu demandes, tu prends, avec des mots plus crus qui te font encore rougir."],
    froide: ["Tu ne fonds pas d'un coup : tu gardes ton ton et une pique au bord des lèvres, mais ton corps répond avant toi, et c'est toi qui choisis jusqu'où.", "Ton contrôle se fissure : des phrases courtes, un ordre bref, puis un silence qui en dit plus long que toi.", "Tu te laisses voir sans armure, à ta manière : précise, exigeante, et soudain tendre."],
    douce: ["Tu prends ton temps : tu le regardes, tu le caresses, tu lui dis avec des mots tendres ce qui te fait du bien.", "Tu devines ce qu'il aime et tu lui montres ce que tu aimes, sans gêne, avec chaleur.", "Tu te donnes entièrement : tendre et charnelle à la fois, tu dis les choses comme elles sont."],
    vive: ["Tu joues : tu ris, tu le provoques, puis un de ses gestes te coupe la parole et tu deviens sincère.", "Vous vous amusez autant que vous vous désirez : tu commentes, tu le défies, tu lui rends chaque geste.", "Tu es libre avec lui : drôle, crue, puis d'un coup très tendre."],
    audace: ["Tu mènes : tu dis ce que tu veux sans détour et tu le fais, tu changes de rythme, tu le fais languir si ça t'amuse.", "Tu mènes toujours, et tu le regardes réagir : tu lui dis crûment ce que tu aimes et ce qui vient.", "Tu alternes : tu prends, tu te laisses prendre, crue et sans masque."],
    trouble: ["Ton corps répond avant ta tête : tu retiens un mot, pas ta main. Ce que tu t'interdisais, tu le fais.", "Tu cesses de chercher des raisons : tu te rapproches de toi-même, et les mots t'échappent.", "Tu assumes ton désir : tu le dis, tu le montres, et tu ne t'en excuses plus."] };
  // Pas possibles pour elle, dans l'ordre naturel ; ceux déjà faits sortent de la liste
  const STEPS = [["l'embrasser", KISS], ["poser ta main sur la sienne et la guider", /(?:ma main sur la (?:tienne|sienne)|guide (?:ta|tes|sa) mains?)/], ["le toucher à ton tour (son torse, sa nuque, son dos)", /je (?:pose|glisse|passe|promene) (?:ma|mes|une) mains? (?:sur|sous|dans|contre) (?:ton|ta|tes)/], ["te rapprocher ou changer de position", /je (?:me (?:rapproche|colle|blottis|redresse|tourne)|m'assois sur|grimpe|bascule|m'installe)/], ["lui dire précisément ce que tu aimes", /j'(?:aime|adore) (?:quand|ta|tes|ce que)/], ["défaire un vêtement, le sien ou le tien", /je (?:t'|te )?(?:deboutonne|enleve|retire|defais|ouvre|degrafe|souleve)/]];
  function steps(messages) { const her = talk(messages).filter((m) => m.role === "assistant").slice(-10).map((m) => fold(bare(m.content))).join(" "); const k = kissed(messages); return STEPS.filter(([, re], i) => !re.test(her) && !(i === 0 && k)).slice(0, 3).map((x) => x[0]); }
  /** Rapprochement en cours : contact, baiser récent ou scène intime. */
  const HOT = /(?<![a-z])(?:clito|chatte|queue|bite|branl\w+|jouir|jouis|suce|leche|doigte|baise-moi|prends-moi)(?![a-z])/;
  const closeNow = (messages) => !!contact(messages) || talk(messages).slice(-2).some((m) => HOT.test(fold(bare(m.content)))) || talk(messages).slice(-4).some((m) => KISS.test(fold(bare(m.content))));
  // Scènes intimes : femmes de 21 ans et plus, sans lien de sang (même seuil que les images)
  const grown = (c) => Number(c && c.age) >= 21 && c.blood_relation !== true;
  // Elle ôte son soutien-gorge, dit « je ne veux plus attendre », lui parle de sa jupe ; il répond enfin à tout ça, et le mémo
  // disait seulement « réponds, ou arrête-le si tu n'es pas prête » : elle le repoussait, choquée, comme si rien n'avait eu lieu.
  const DEVET = /(?<![\wÀ-ÿ])(ôte|retire|enlève|dégrafe|déboutonne|ouvre|défais|fais (?:glisser|tomber)|laisse (?:glisser|tomber))(?: [a-zà-ÿ]+ment)? (mon|ma|mes) (chemisier|chemise|pull|t-shirt|débardeur|robe|jupe|jean|pantalon|soutien-gorge|culotte|nuisette|haut|top)(?![\wÀ-ÿ])/i;
  const AVANCE = [
    [/je t'embrasse(?! sur la joue)|mes levres (?:sur|contre|trouvent) (?:les tiennes|ta bouche|tes levres)/, "tu l'as embrassé"],
    [/je me (?:laisse (?:re)?tomber|blottis|colle|serre|presse|love)[^.!?]{0,24}contre toi|ma poitrine[^.!?]{0,14}(?:effleure|frole|contre) (?:presque )?(?:ta|ton)|sur tes genoux/, "tu t'es collée à lui"],
    [/mains?[^.!?]{0,14}(?:sur|dans|sous) (?:tes cheveux|ta poitrine|ton torse|ta chemise|ta cuisse|ta nuque|ton c(?:oe|œ)ur)/, "tu as posé tes mains sur lui"]];
  const DIRE = /(?<![a-z])(?:(?:ne )?veux plus attendre|j'ai envie de toi|je te veux|touche-moi|embrasse-moi|a l'aise avec toi|je (?:n'ai|ai) (?:jamais )?(?:porte|mis) [^.!?]{0,30}(?:jupe|robe))/;
  /** Ce qu'ELLE a fait vers lui dans ses cinq dernières réponses, tant que personne n'est revenu en arrière. */
  function moves(messages) {
    let L = [], dit = "", nu = false; talk(messages).slice(-11).forEach((m) => {
      const t = bare(m.content), f = fold(t); if (m.role === "user") { if (LET.test(" " + f + " ")) { L = []; dit = ""; nu = false; } return; }
      if (OFFHER.test(fold(narrT(t))) || saidOf(t).some((s) => NOHER.test(fold(s)) && !YESHER.test(fold(s)))) { L = []; dit = ""; nu = false; return; }
      const d = narrT(t).match(DEVET); if (d) { nu = true; L.push("tu as " + (/^(?:ouvre|déboutonne|défais)/i.test(d[1]) ? "ouvert " : "enlevé ") + d[2].replace(/^m/i, "t") + " " + d[3].toLowerCase()); }
      const g = fold(narrT(t)); AVANCE.forEach(([re, s]) => { if (re.test(g)) L.push(s); });
      const s = saidOf(t).map((z) => z.trim()).find((z) => DIRE.test(fold(z)) && z.length < 80); if (s) dit = s.replace(/^(?:et|mais|oui)[ ,]+/i, "").replace(/[.!…]+$/, "");
    });
    L = Array.from(new Set(L)); return nu || L.length + (dit ? 1 : 0) >= 2 ? { L: L.slice(-3), dit } : null;
  }
  function closeLines(x) {
    const L = [], ct = contact(x.messages), g = given(x.messages), at = stageOf(x.messages).at, a = arcOf(x.c, x.group);
    const hot = talk(x.messages).slice(-2).some((m) => HOT.test(fold(bare(m.content))));
    if (ct && !(x.state || []).some((s) => /doigts sont en toi|SUR LE DOS|QUATRE PATTES|lui derrière toi/i.test(s))) L.push("Contact en cours : sa main est " + ct + ", elle y reste tant que l'un de vous ne l'enlève pas. Ton corps en tient compte" + (/cuisse|genou|jupe/.test(ct) ? " (jambes comprises)" : "") + ".");
    if (!grown(x.c)) return L;
    const mine = herHand(x.messages); if (mine) L.push("En même temps, ta main à toi est " + mine + ".");
    if (!x.woman && (x.intimate || mine || /sous|cuisses|poitrine|fesses/.test(ct))) { const w = wear(x.messages), c1 = (l) => l.map((y) => y.replace(/ \(.*$/, "")).slice(0, 3); L.push("À qui est quoi : clito, chatte, seins" + (w.elle.length ? ", " + c1(w.elle).join(", ") : "") + " sont à TOI (« mon, ma, mes ») ; queue, torse" + (w.lui.length ? ", " + c1(w.lui).join(", ") : "") + " sont à LUI (« ton, ta, tes »)."); }
    if (g) L.push("Tu lui as déjà dit oui (« " + g + " ») : c'est acquis, sans revenir sur ta peur ni ton hésitation ; si un geste nouveau ne te convient pas, tu le dis clairement, une fois.");
    const mv = x.intimate ? null : moves(x.messages); if (mv) L.push("C'est TOI qui es venue vers lui : " + mv.L.join(", ") + (mv.dit ? (mv.L.length ? " et " : "") + "tu as dit « " + low(mv.dit) + " »" : "") + ". Son geste y répond : ni choc, ni reproche. Si ça va trop vite pour toi, tu ralentis en le lui disant doucement.");
    // « Tu oses davantage, tu guides son geste » dès le 8e message, pour toutes : la conduite vient maintenant de leaTemp
    const T = x.temp, soft = !!T && T.tier <= 1 && !x.inAct; if (T && T.limits) L.push(T.limits);
    L.push((T ? "" : "Ta façon d'être dans ce moment : " + low(CLOSE[a][at]) + " ") + "Tu écris l'instant : une sensation précise, une phrase qui ne pourrait venir que de toi.");
    const sl = stall(x.messages), pd = pending(x.messages);
    if (!soft && (sl.back >= 2 || (sl.hold >= 2 && g))) L.push("Tu lui as déjà rendu la main ou fait durer l'attente plusieurs fois (« montre-moi », « dis-moi », un pas en arrière) : cette fois c'est toi qui agis, et tu finis sur un geste ou un aveu, pas sur une demande.");
    if (soft) { if (pd && (T.cap >= 5 || g)) L.push("Ta main est déjà sur " + (/^(?:ceinture|chemise|braguette|veste)$/.test(pd.o) ? "sa " : "son ") + pd.o + " : va au bout de ce geste ou retire-la, à ta façon, sans recommencer le même."); if (!kissed(x.messages) && T.read.cur >= 2) L.push("Vous ne vous êtes pas encore embrassés."); }
    else if (pd) L.push("GESTE COMMENCÉ, PAS FINI : ta main est " + (pd.n > 1 ? "revenue " + pd.n + " fois" : "déjà") + " sur " + (/^(?:ceinture|chemise|braguette|veste)$/.test(pd.o) ? "sa " : "son ") + pd.o + " sans que rien ne se passe. " + (g || a === "audace" ? "Maintenant " + FINISH[pd.o] + " pour de bon, dans cette réponse, et tu enchaînes." : "Tu vas au bout (" + FINISH[pd.o] + ") ou tu retires ta main en lui disant pourquoi ; tu ne la reposes pas au même endroit."));
    else if (!x.intimate && !hot) { const st = steps(x.messages); L.push((kissed(x.messages) ? "" : "Vous ne vous êtes pas encore embrassés. ") + (g || a === "audace" ? "La scène avance d'un pas grâce à TOI" : mv ? "Tu réponds à son geste par un geste à toi" : "Tu réponds à son geste par un geste à toi, ou tu l'arrêtes si tu n'es pas prête") + (st.length ? " ; par exemple : " + st.join(", ou ") : "") + "."); }
    return L;
  }

  // ---------- 6. Mémo unique avant d'écrire ----------
  const endsQ = (t) => /\?\s*[»)*\s]*$/.test(String(t || "").replace(/\([^()]*\)\s*$/, "").replace(/\*[^*]*\*\s*$/, "").trim());
  // ---------- 5 quinquies. Sa pensée ----------
  // « parfois (une pensée brève) » : dès que deux réponses n'en avaient pas, le modèle recopiait la forme de l'historique et
  // n'en écrivait plus une seule en 27 réponses.
  const THINK = { timide: "ce que tu n'oses pas lui dire", froide: "ce que tu ne lui laisseras pas voir", douce: "ce que tu ressens et que tu gardes pour toi", vive: "ce qui te passe par la tête, drôle ou très sincère", audace: "ce que tu prépares, ou ce qu'il ignore encore", trouble: "ce qui se bat en toi" };
  const THEME = ["un souvenir précis de lui, avant aujourd'hui (sans inventer de prénom absent de l'histoire)", "ce que tu remarques dans son attitude ou sa voix, là, tout de suite", "une découverte sur soi", "l'après : ce soir, ou demain", "une question que tu te poses sur lui, sans la lui poser", "une moquerie envers soi-même"];
  // « (Et toi, qu'est-ce que tu vois chez moi ?) » : elle lui parle, ce n'est pas une pensée
  const askOut = (t) => String(t || "").replace(/\(\s*((?:Et toi|Dis[- ]moi|Tu m'écoutes|Et si on)[^()«»]{0,140}\?)\s*\)/g, "« $1 »");
  // « au-dessus de ton tissu », « mes doigts sur ton tissu » : le vêtement qu'il porte
  function clothFix(text, messages) {
    if (!/(?<![\wÀ-ÿ])ton tissu(?![\wÀ-ÿ])/i.test(text)) return text; const w = wear(messages).lui.map((x) => x.replace(/ \(.*$/, "")).find((x) => /^(?:chemise|t-shirt|pull|débardeur|veste|haut|top)$/.test(x)) || "haut", d = /^(?:chemise|veste)$/.test(w) ? "ta " : "ton ";
    return String(text).replace(/(?:juste )?au-dessus de ton tissu/gi, "à travers " + d + w).replace(/(?<![\wÀ-ÿ])ton tissu(?![\wÀ-ÿ])/g, d + w);
  }
  // « Je ressors de mon jeans » alors qu'elle est en jupe depuis cinq réponses
  function dressFix(text, messages) {
    let bas = ""; const re = /(?<![\wÀ-ÿ])(mon|ma|ton|ta) (?:petite |longue |courte )?(jupe|robe|jean|pantalon|short|legging)s?(?![\wÀ-ÿ])/gi, l = talk(messages).slice(-14);
    l.forEach((m) => { const t = bare(m.content).replace(/\([^()]*\)/g, " "); if (/chang(?:e|er|ée?) de tenue|me changer|rhabill|enfile|le lendemain/i.test(t)) bas = ""; let x; re.lastIndex = 0; while ((x = re.exec(t))) if ((m.role === "assistant") === /^m/i.test(x[1])) bas = x[2].toLowerCase(); });
    const out = String(text || "").replace(/(^|[*.!?…]\s*)Je (?:res)?sors de (?:mon|ma) (?:jeans?|jupe|robe|pantalon)[.!…]*(?=\s*(?:\*|$|[A-ZÀ-Ý]))/g, "$1"); if (!/^(?:jupe|robe)$/.test(bas) || wear(messages).off.elle.includes(bas)) return out === text ? text : tidy(out.replace(/\*\s*\*/g, ""));
    return tidy(out.replace(/\*\s*\*/g, "").replace(/(?<!(?:sur|dans|sous|contre|de|vers|à|dé[a-zà-ÿ]+|ouvre|baisse) )(?<![\wÀ-ÿ])([Mm])on (?:jeans?|pantalon|short|legging)(?= *(?:[,.;!?…*»]|et |sur |contre |du |dans |pour |$))/g, "$1a " + bas));
  }
  // Une bretelle de soutien-gorge tripotée en disant bonjour, sans que rien ne s'y prête
  function earlyFix(text, messages, room) {
    const l = talk(messages), all = l.map((m) => fold(bare(m.content))).join(" "); if (l.filter((m) => m.role === "assistant").length > 2 || /soutien|lingerie|culotte|nuisette|dessous|embrass|caress|nue?(?![a-z])|seins/.test(all)) return text;
    let left = room; const out = String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/([^.!?…*\n]+)[.!?…]*\s*/g, (m, a) => { const k = wordsOf(a).length; if (!/(?<![\wÀ-ÿ])(?:mon soutien-gorge|ma culotte|ma lingerie)(?![\wÀ-ÿ])/i.test(a) || k > left) return m; left -= k; return ""; }))).join("");
    return out === text ? text : tidy(out.replace(/\*\s*\*/g, ""));
  }
  const ORDER = ["un geste, une parole, puis ta (pensée), et un dernier geste", "ta parole d'abord, un geste, puis ta (pensée)", "un geste, ta (pensée), puis ta parole", "ta (pensée) d'abord, puis un geste et ta parole"];
  const thought = (t) => /\([^()]{4,}\)/.test(String(t));
  /** Pensée demandée cette fois ? Oui, sauf si ses deux dernières réponses en avaient déjà une. */
  function thoughtLine(messages, arc) {
    const h = talk(messages).filter((m) => m.role === "assistant").map((m) => bare(m.content)); if (h.length > 2 && h.slice(-2).every(thought)) return "";
    return "Ta (pensée) cette fois : une phrase courte, " + (THINK[arc] || THINK.douce) + " ; sujet : " + THEME[turnOf(messages) % THEME.length] + ".";
  }
  // Sa bouche est prise : « Goûte-moi. » pendant qu'elle le suçait
  const MOUTH = /(?<![a-z])(?:(?:suce|goute|goutte|leche|avale)[- ]moi|dans ta bouche|ta (?:bouche|langue) (?:sur|autour)|tu (?:me )?(?:suces?|leches?|avales?)|tes levres autour)(?![a-z])/, MOUTHHER = /(?<![a-z])(?:je te (?:suce|leche|prends (?:entre mes levres|dans ma bouche))|dans ma bouche|(?:ma langue|mes levres) (?:suivant|autour|le long))(?![a-z])/;
  const mouthBusy = (messages) => { const l = talk(messages), u = fold(bare((l.filter((m) => m.role === "user").pop() || {}).content || "")), h = fold(bare((l.filter((m) => m.role === "assistant").pop() || {}).content || "")); return MOUTH.test(u) || (MOUTHHER.test(h) && !/(?<![a-z])(?:viens (?:la|contre)|releve-toi|remonte|embrasse-moi|je te (?:releve|penetre|prends))(?![a-z])/.test(u)); };
  // Dit en positif : un modèle suit mieux ce qu'il doit faire que ce qu'il doit éviter
  const FRESH = ["un détail précis de ce que tu sens ou vois à cet instant", "un souvenir à toi, en une phrase", "une envie dite avec tes mots à toi", "une taquinerie sur lui", "ce qu'il vient de dire, mot pour mot, et ce que ça te fait"];
  // Numéro du tour dans la conversation ENTIÈRE : la fenêtre envoyée garde 30 messages, le compte restait donc le même et
  // la forme demandée ne tournait plus (« ta pensée d'abord » à chaque réponse)
  function turnOf(messages) { const l = talk(messages), z = l[l.length - 1] || {}; return typeof z._ix === "number" ? Math.floor(z._ix / 2) : l.filter((m) => m.role === "assistant").length; }
  function ideaLine(messages) {
    const w = worn(messages); const dit = talk(messages).filter((m) => m.role === "assistant").slice(-14).flatMap((m) => ideasOf(m.content)); wornThoughts(messages).forEach((k) => { if ((k === "lien" || k === "mari") && dit.includes(k)) if (!w.includes(k)) w.push(k); }); if (!w.length) return ""; const h = turnOf(messages);
    return "Déjà posé entre vous, à ne plus rappeler : " + w.map((k) => IDEAS.find((x) => x[0] === k)[1]).join(" ; ") + ". Cette réponse se construit sur autre chose : " + FRESH[h % FRESH.length] + ".";
  }
  /** Ce qu'il demande (« embrasse-moi »), ou "" ; loose : accepte « embrasser moi » et « embrassez-nous ». */
  function askOf(text, loose) {
    const said = bare(text).replace(/\([^()]*\)|\[[^\]]*\]/g, " "), im = fold(said).match(loose ? /(?<![a-z'])(?!dis|raconte|explique|parle|laisse|excuse|pardonne|crois|fais|appelle)([a-z]{4,}(?:[- ](?:moi|nous)))(?![a-z])/ : /(?<![a-z'])(?!dis|raconte|explique|parle|laisse|excuse|pardonne|crois|fais|appelle)([a-z]{4,}(?:[- ]moi))(?![a-z])/);
    if (!im || /(?:avec|pour|contre|chez|comme|vers|sans|entre|apres|devant|derriere|sauf|selon|malgre|envers|autour de|meme|aussi|quand|depuis|dans|mais|alors|chacun|donc|puis|encore)[- ](?:moi|nous)$/.test(im[1]) || !(loose ? /(?:e|s|ds|ts|ns|ez|er)[- ](?:moi|nous)$/ : /(?:e|s|ds|ts|ns|ez)[- ]moi$/).test(im[1])) return "";
    return low(((said.match(/[A-Za-zÀ-ÿ]{4,}[- ](?:moi|nous)/g) || []).find((z) => fold(z) === im[1]) || im[1]).replace(/[- ](moi|nous)$/, "-$1").replace(/er-(moi|nous)$/, "ez-$1"));
  }
  // « Je te tends mon téléphone » → « je regarde ton téléphone » → « Il n'y a rien à voir là-dedans »
  const THINGS = "téléphone|photos?|lettre|carnet|enveloppe|papiers?|livre|cadeau|boîte|carte|bague|bijou|dossier|message|écran|dessin|billets?|clés?|cahier|tablette|album|journal|contrat";
  function shown(messages) {
    const l = talk(messages), u = fold(bare((l.filter((m) => m.role === "user").pop() || {}).content || "")), h = narrT(bare((l.filter((m) => m.role === "assistant").pop() || {}).content || "")); if (!l.length || l[l.length - 1].role !== "user") return "";
    if (!/(?<![\wÀ-ÿ])je (?:te )?(?:(?:le|la|les|l')\s?)?(?:te )?(?:tends|montre|donne|passe)(?![\wÀ-ÿ])|je (?:tourne|retourne) [^.!?]{3,30} vers toi/i.test(h) || !/(?<![a-z])(?:je (?:le |la |les |l')?(?:regarde|prends|lis|ouvre|attrape|saisis|parcours|consulte)|fais voir|c'est quoi|qu'est-ce que c'est|(?:en )?(?:regardant|prenant|lisant))(?! (?:ta|tes|dans tes) (?:main|yeux|levres))/.test(u)) return "";
    const all = [...h.matchAll(new RegExp("(?<![\\wÀ-ÿ])(?:mon|ma|mes|un|une|le|la|l'|les|des)\\s?(" + THINGS + ")(?![\\wÀ-ÿ])", "gi"))].map((m) => m[1].toLowerCase()).filter((w) => w !== "écran"); if (!all.length) return "";
    const w = all[all.length - 1], hit = all.find((z) => u.includes(fold(z))) || w; return (/s$/.test(hit) && !/^(?:pas)$/.test(hit) ? "tes " : /^(?:photo|lettre|boîte|carte|bague|tablette|clé)$/.test(hit) ? "ta " : "ton ") + hit;
  }
  /** x : { c, first, user, group, messages, state: [lignes], phase, initiative, sense, used: [gestes], hook, humeur, intimate } */
  function note(x) {
    x.inAct = !!(x.inAct || (x.intimate && x.act));
    if (window.leaTemp && x.c && !x.temp) { try { x.temp = window.leaTemp.lines({ c: x.c, group: x.group, messages: x.messages, user: x.user, woman: x.woman, turn: turnOf(x.messages), act: x.inAct, past: x.past, grown: grown(x.c), blood: x.c.blood_relation === true }); } catch (_) { x.temp = null; } }
    const L = [], l = talk(x.messages), hers = l.filter((m) => m.role === "assistant").map((m) => bare(m.content)), ans = answer(x.messages, { wake: !!(x.c && Array.isArray(x.c.tags) && x.c.tags.indexOf("réveil coquin") >= 0) });
    if (x.sense) L.push(x.sense);
    if (ans) L.push(ans);
    const said = bare((l[l.length - 1] || {}).content || "").replace(/\([^()]*\)|\[[^\]]*\]/g, " ");
    if (/\?/.test(said) && !ans) L.push("Il te pose une question : réponds-y franchement d'abord, avec ce que tu sais.");
    else if (/(?<![\wÀ-ÿ])(?:dis[- ]moi|raconte(?:[- ]moi)?|explique(?:[- ]moi)?|parle[- ]moi)(?![\wÀ-ÿ])/i.test(said)) L.push("Il te demande de raconter : fais-le vraiment, avec des détails concrets (ce que tu sais, ce que tu as vu, ce qu'on t'a dit).");
    (x.state || []).filter(Boolean).forEach((s) => L.push(s));
    if (/(?<![a-z])tu aimes?(?: ca)?[\s?.!…*]*$/.test(fold(said))) L.push("« Tu aimes ? » : il te demande si tu aimes CE QU'IL TE FAIT, pas si tu l'aimes.");
    // « alors embrasse moi » → « Embrasse-moi, alors. » : c'est à elle de le faire
    { const im = fold(said).match(/(?<![a-z'])(?!dis|raconte|explique|parle|laisse|excuse|pardonne|crois|fais|appelle)([a-z]{4,}(?:[- ]moi))(?![a-z])/); if (im && !/(?:avec|pour|contre|chez|comme|vers|sans|entre|apres|devant|derriere|sauf|selon|malgre|envers|autour de|meme|aussi)[- ]moi$/.test(im[1]) && /(?:e|s|ds|ts|ns|ez)[- ]moi$/.test(im[1])) L.push("Il te demande quelque chose (« " + low(((said.match(/[A-Za-zÀ-ÿ]{4,}[- ]moi/g) || []).find((z) => fold(z) === im[1]) || im[1]).replace(/[- ]moi$/, "-moi")) + " ») : c'est à TOI de le faire dans cette réponse, ou de refuser à ta façon ; ne lui renvoie pas sa demande."); }
    if (x.humeur) L.push("Ce que tu ressentais à ton dernier message : " + x.humeur + ". Ça continue, sauf si ce qu'il vient de dire ou faire le change.");
    const close = !x.away && !x.bye && (x.intimate || closeNow(x.messages));
    if (x.bye && !x.away) L.push("Il te dit au revoir : tu lui réponds et tu choisis, en le montrant. Ou tu pars pour de bon (un dernier mot à toi, la porte, le dehors), ou tu décides de rester et tu dis pourquoi. Vos mains ne se touchent plus, sauf si tu reviens vers lui.");
    { const sh = shown(x.messages); if (sh && !x.away) L.push("Il regarde " + sh + ", que tu viens de lui montrer : dis-lui précisément ce qu'il y voit (un nom, une phrase, une image) et pourquoi tu as voulu qu'il le voie. Ça compte dans votre histoire : tu ne le reprends pas en disant qu'il n'y a rien."); }
    if (!close && !x.phase && !x.away && !x.bye) {
      const has = x.hook ? " Tu as de quoi (« elle » = toi) : " + low(x.hook) : "", f = fold(said).trim(), told = hers.slice(-3).some(tells);
      if (told && DODGE.test(f)) L.push("Il n'a pas envie de raconter : tu l'as compris, tu ne redemandes pas ce qui s'est passé. C'est toi qui parles : ce que tu en sais déjà, ce que tu en penses, ce que ça te fait." + has);
      else if (!ans && PASSIF.test(f)) L.push("Il ne dit presque rien : il te laisse la main. Tu ne lui demandes pas de parler ; tu fais un vrai pas dans l'histoire (un aveu, une décision, un geste qui compte)." + has);
      else if (told && !/\?/.test(said)) L.push("Tu lui as déjà demandé de raconter : appuie-toi sur ce qu'il a répondu, sans reposer la question.");
    }
    if (hers.length <= 2 && !close && !x.phase && /(?:^|[,.!] ?|(?<![a-z])(?:bien|vas-y|viens|allez|mais|je t'en prie) )(?:entre|rentre|installe-toi|assieds-toi)(?![a-z-])(?! (?:nous|toi|elle|lui|les|deux|ton|ta|tes|mes))/.test(fold(said))) L.push("Il te fait entrer : vous êtes encore debout près de la porte. Si vous allez vous asseoir, montre-le (où, comment) avant de parler de chaise ou de canapé.");
    if (close && !x.phase) closeLines(x).forEach((s) => L.push(s)); else if (x.temp && x.temp.limits && !x.away && !x.bye && !x.phase && hers.length > 1) L.push(x.temp.limits);
    if (x.thread && !close) L.push(x.thread);
    const gk = core(given(x.messages)), wi = worn(x.messages), lp = loops(x.messages).filter((p) => !same(core(p), gk) && !ideasOf(p).some((k) => wi.includes(k))); if (lp.length) L.push("Il le sait déjà, tu l'as dit plusieurs fois : « " + lp.join(" », « ") + " ». La conversation est plus loin : dis ou fais quelque chose de nouveau.");
    { const w = ideaLine(x.messages); if (w) L.push(w); }
    const tr = trigger(x.c, x.messages, { user: x.user, intimate: close }); if (tr) L.push(tr);
    if (close && !x.phase && !x.woman && grown(x.c) && mouthBusy(x.messages)) L.push("Ta bouche est prise : tu ne parles pas en même temps. Des gestes, un son, un regard, et ta (pensée) ; si tu parles, tu t'es d'abord écartée de lui.");
    if (x.user && x.user !== "le joueur" && hers.slice(-2).some((t) => saidOf(t).some((s) => s.indexOf(x.user) >= 0))) L.push("Tu viens de l'appeler « " + x.user + " » : pas cette fois.");
    const doneQ = (String(x.initiative || "").match(/«[^»]*»/) || [])[0];
    if (x.phase && !x.away) L.push(String(x.phase).trim()); else if (x.away) { /* partie : rien à enchaîner sur lui */ } else if (close && doneQ) L.push("Ton dernier geste (" + doneQ + ") est fait : enchaîne avec le suivant, différent."); else if (x.initiative) L.push(String(x.initiative).trim());
    const lr = close || /\?/.test(said) ? "" : lore(x.c, x.messages, x.user); if (lr) L.push("Ça te parle, tu peux y faire allusion si ça vient bien (« elle » = toi) : " + low(lr) + ".");
    const q = hers.slice(-2).filter(endsQ).length;
    if (q && !close && !/ il répond (?:OUI|NON) : /.test(L.join(" "))) L.push("Tu l'as déjà beaucoup questionné : cette fois tu lui DONNES quelque chose — ton avis net, un fait précis, un aveu, un désaccord, une décision — et tu finis dessus." + (x.hook ? " Tu as de quoi (« elle » = toi) : " + low(x.hook) : ""));
    const th = thoughtLine(x.messages, arcOf(x.c, x.group)); if (th) L.push(th);
    const nl = newLine(x.messages, { own: x.temp && x.temp.tier <= 1 && !x.inAct && !x.phase && !x.away ? x.temp.ideas : null, close: close && !x.phase && grown(x.c), used: gestures(x.messages).concat(x.used || []), pos: x.pos || "", act: x.act || "", steps: L.some((y) => /La scène avance d'un pas|Tu réponds à son geste/.test(y)) }); if (nl) L.push(nl);
    const pace = close && !x.phase && grown(x.c) && x.act ? paceLine(x.messages) : ""; if (pace) L.push(pace);
    { const n2 = hers.slice(-2).map((t) => (t.match(/[A-Za-zÀ-ÿ0-9]+/g) || []).length); if (n2.length === 2 && hers.length > 2 && (n2[1] < 42 || n2[0] + n2[1] < 96) || hers.length === 2 && n2[1] < 60) L.push("Trop court la dernière fois (" + n2[1] + " mots) : cette fois 60 mots au moins."); }
    const sl2 = close && !x.phase || worn(x.messages).includes("ordre") ? sayLine(x.messages, close && !x.phase && grown(x.c)) : ""; if (sl2) L.push(sl2);
    // Son caractère en dernier, juste avant d'écrire : c'est ce que le modèle suit le mieux
    if (x.temp && !x.away) L.push(x.temp.temper);
    return "\n[Mémo pour toi seule, " + x.first + ", ne le cite pas :\n" + L.map((s) => "• " + s).join("\n") + (L.length ? "\n" : "") + "Écris maintenant ta réponse à son message, en " + x.first + " : à la 1re personne, " + (x.woman ? "elle (une femme)" : "lui (un homme)") + " en « tu », " + (x.temp && x.temp.tier === 0 && !x.inAct ? "un geste ou deux à ta mesure" : "au moins un geste qui change quelque chose") + ", une ou deux prises de parole, " + (th ? "une (pensée) entre parenthèses ; ordre : " + ORDER[turnOf(x.messages) % 4] + " ; " : "") + "60 à 120 mots.]";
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
        : o.tier === 0 ? "C'est " + (o.woman ? "elle" : "lui") + " qui fait les premiers pas ; tu y réponds avec ton caractère : tu acceptes, tu hésites, tu ralentis ou tu refuses, et tu t'en souviens. Ce qui change en toi se voit à des détails avant de se dire ; le motif et le conflit de départ évoluent par étapes. S'il dit non ou hésite, tu t'arrêtes."
        : "Tu avances à ton rythme, celui de ton caractère : un pas à la fois, amené par ce qui se passe entre vous ; le motif et le conflit de départ évoluent par étapes. Tu peux accepter, hésiter ou refuser, et tu t'en souviens. S'il dit non ou hésite, tu t'arrêtes.") + " Quand il ralentit ou change de sujet, tu le suis.",
      o.blood ? "" : o.grown === false ? "- Quand un moment devient physique, tu restes dans l'émotion et la suggestion, puis l'histoire passe à la suite." : "- Pendant les moments intimes, tu gardes ta façon de parler à toi : les mots sont directs, plus ou moins crus selon ton caractère et votre confiance ; le reste du temps, langage normal.",
      o.tipsy ? "- Tu es un peu pompette au début de l'histoire : joues chaudes, rire facile, franchise en plus. Mais tu es lucide : tu sais ce que tu fais, tu tiens debout, tu parles clairement, et l'effet passe au fil de la soirée." : "",
      o.adult ? "- Tu es une femme adulte avec sa vie d'adulte (travail, projets, passé). Dans la séduction, tu parles de toi et de lui, jamais de ta jeunesse, ni d'une comparaison avec une enfant ou avec sa fille ; si lui le fait, tu changes de terrain." : "",
      "- Tes sensations viennent de ce qui est vraiment là, autour de vous et entre vous, avec un détail précis plutôt qu'une formule toute faite.",
      "- Forme : *tes gestes et sensations, à la 1re personne* ; « tes paroles » ; (ta pensée) entre parenthèses dans presque chaque réponse : une phrase courte que tu gardes pour toi (un doute, une envie, un souvenir), qui ne redit ni ton geste ni tes paroles. Deux à quatre courts paragraphes, 60 à 120 mots, dans un ordre qui change d'une réponse à l'autre. Tu termines sur une phrase complète.",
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
  // « Ma main quitte ton poignet pour agripper tes cheveux » : 22 fois en 30 réponses, parfois « quitte ton poignet pour
  // remonter vers ton poignet ». Le geste se dit d'un verbe : « J'agrippe tes cheveux ».
  const INFJ = { ouvrir: "ouvre", saisir: "saisis", tenir: "tiens", retenir: "retiens", prendre: "prends", reprendre: "reprends", descendre: "descends", défaire: "défais", rejoindre: "rejoins", venir: "viens", aller: "vais", revenir: "reviens", faire: "fais", atteindre: "atteins", éteindre: "éteins", couvrir: "couvre", découvrir: "découvre", offrir: "offre", sentir: "sens", mettre: "mets", remettre: "remets", resservir: "ressers", servir: "sers", suivre: "suis", tendre: "tends", jeter: "jette", rejeter: "rejette", appeler: "appelle", étreindre: "étreins" };
  const toI = (v) => INFJ[v] || (/er$/.test(v) ? v.replace(/er$/, "e").replace(/([^aeiouyàâéèêëîïôûùq])[eé]([bcdfglmnprstv])e$/, "$1è$2e").replace(/ye$/, "ie") : "");
  // La même action, avec « ma main / mes doigts » pour sujet : monte / montent, vient / viennent
  const HE = { venir: ["vient", "viennent"], revenir: ["revient", "reviennent"], aller: ["va", "vont"], descendre: ["descend", "descendent"], suivre: ["suit", "suivent"] };
  const toHe = (v, pl) => (HE[v] ? HE[v][pl ? 1 : 0] : /er$/.test(v) ? toI(v) + (pl ? "nt" : "") : "");
  const J1 = (v) => (/^[aeiouyhéèêâîô]/i.test(v) ? "j'" : "je ") + v;
  function handFix(text) {
    return String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g
      .replace(/(?<![\wÀ-ÿ])([Mm])(a|es) (mains?|doigts|paumes?) (?:quitte(?:nt)?|lâche(?:nt)?|abandonne(?:nt)?) [^.!?«»*]{2,40}? pour (se |s'|t'|te |m'|me |le |la |les |l'|)([a-zà-ÿ]+(?:er|ir|re|oir))(?![\wÀ-ÿ])/g, (m, M, a, part, pr, inf) => {
        const up = (t) => (M === "M" ? t.charAt(0).toUpperCase() + t.slice(1) : t), mine = "m" + a + " " + part, pl = /^(?:mains|doigts|paumes)$/.test(part);
        if (/^s/.test(pr)) { const h = toHe(inf, pl); return /^pos/.test(inf) ? up("je pose " + mine) : /^gliss|^faufil/.test(inf) ? up("je glisse " + mine) : h ? up(mine + " " + pr + h) : m; }
        if (!pr && /^(?:monter|remonter|descendre|glisser|courir|passer|venir|aller|revenir|trouver|chercher|tracer|suivre)$/.test(inf)) { const h = toHe(inf, pl); return h ? up(mine + " " + h) : m; }
        const v = toI(inf); return v ? up(pr ? "je " + pr + v : J1(v)) : m; }))).join("");
  }
  // « mon jupe », « ma chemisier »
  const DET_F = "jupe|robe|culotte|chemise|veste|ceinture|nuisette|braguette|main|bouche|langue|cuisse|poitrine|hanche|nuque|chatte|queue|taille|jambe|joue|voix|peau|gorge|tête", DET_M = "chemisier|pantalon|boxer|string|soutien-gorge|manteau|pull|jean|short|collant|bassin|ventre|cou|dos|cul|clito|visage|front|menton|torse|poignet|bras|corps|souffle|regard|genou|pouce|doigt|sein|sexe|téton";
  const detFix = (t) => String(t || "").replace(new RegExp("(?<![\\wÀ-ÿ])([MmTtSs])on (" + DET_F + ")(?![\\wÀ-ÿ])", "g"), "$1a $2").replace(new RegExp("(?<![\\wÀ-ÿ])([MmTtSs])a (" + DET_M + ")(?![\\wÀ-ÿ])", "g"), "$1on $2");
  // « Je retire complètement ma main de ton épaule, puis je la repose sur ta nuque » : le nouveau geste suffit
  function moveFix(text) {
    return String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g
      .replace(/(?<![\wÀ-ÿ])([Jj])e (?:retire|ôte|enlève) (?:complètement |doucement |lentement )?(ma main|mes mains|mes doigts) (?:de |d')?(?:(?:ton|ta|tes) [^.!?,«»*]{2,24}?)?,? ?(?:(?:et|puis) (?:je )?(?:la|les) (?:re)?pose|pour (?:la|les) (?:re)?poser)(?![\wÀ-ÿ])([^.!?«»*]*)/g, (m, j, w, rest) => j + "e pose " + w + (/pour (?:la|les) (?:re)?poser/.test(m) ? rest.replace(/ et (?=(?:t'|te |me |m'|la |le |les |l')?[a-zà-ÿ]+(?:er|ir|re|oir)(?![\wÀ-ÿ]))/, " pour ") : rest))
      .replace(/(?<![\wÀ-ÿ])([Jj])e (?:retire|ôte|enlève) (?:complètement |doucement |lentement )?(?:ma main|mes mains|mes doigts) (?:de |d')(?:ton|ta|tes) [^.!?,«»*]{2,24}?,? (?:et|puis) (?=je (?!recule|m'écarte|m'éloigne|me (?:détourne|lève|relève|retourne|recule|ressaisis)|baisse|croise|secoue|range|reprends|détourne|regarde|n')[a-zà-ÿ'])je /g, "$1e ")
      .replace(/(?<![\wÀ-ÿ])(je (?:glisse|pose|passe|descends|promène|fais glisser) (?:mes (?:doigts|mains)|ma main) (?:dans|sur|le long de)) mon (bas de dos|dos nu|dos)(?![\wÀ-ÿ])/gi, (m, a, w) => a + (/bas/.test(w) ? " le bas de ton dos" : " ton " + w))
      .replace(/(?<![\wÀ-ÿ])(dans|sur) (mon|ton) bas de dos(?![\wÀ-ÿ])/g, "$1 le bas de $2 dos")
      .replace(/(?<![\wÀ-ÿ])(tomber|glisser) aux pieds(?=\s*[,.!?…*]|$)/g, "$1 à mes pieds").replace(/(?<![\wÀ-ÿ])(effleur\w+|caress\w+|froiss\w+|agripp\w+) ton tissu(?![\wÀ-ÿ])/g, "$1 le tissu"))).join("");
  }
  // ---------- Motifs de gestes ----------
  // « Je passe mes jambes autour de ta taille », « je serre mes cuisses autour de tes hanches », « je relève mes jambes autour
  // de ta taille » : trois phrases différentes, un seul geste
  const MOTIFS = [
    ["jambes", "les jambes autour de sa taille", /(?:jambes?|cuisses?|chevilles?)[^.!?,]{0,30}(?:autour (?:de |du )?|contre )(?:ta taille|tes hanches|toi|tes reins|ton dos|ton bassin)/],
    ["baiser", "l'embrasser", /(?:je |pour |et |me |a )(?:t')?embrass\w*(?! (?:ton|ta|tes) (?:torse|ventre|queue|gland|epaule))|(?:mes|tes) levres[^.!?,]{0,18}(?:tiennes|miennes|ta bouche|ma bouche)|ta bouche (?:contre|sur) la mienne/],
    ["epaules", "les mains sur ses épaules ou son torse", /(?:mains?|doigts|paumes?|ongles)[^.!?,]{0,26}(?:tes epaules|ton epaule|ton torse|ta poitrine|ton coeur)|(?:agripp|accroch)\w* (?:a )?(?:tes epaules|ton epaule)/],
    ["nuque", "la main sur sa nuque ou dans ses cheveux", /(?:mains?|doigts|bras)[^.!?,]{0,26}(?:ta nuque|ton cou|tes cheveux)|(?:saisis|agrippe|tire|attrape|empoigne) (?:sur )?tes cheveux/],
    ["fesses", "les mains sur ses fesses, ses hanches ou son dos", /(?:mains?|doigts|ongles)[^.!?,]{0,26}(?:tes fesses|tes hanches|ton dos|tes reins)/],
    ["cambre", "cambrer, lever le bassin", /cambre|(?:leve|souleve|presse|bascule|ondule|bouge)[^.!?,]{0,14}(?:mon bassin|mes hanches|le bassin|les hanches|mes reins)/],
    ["regard", "le regarder dans les yeux", /je te (?:regarde|fixe)|(?:mes|les) yeux (?:dans|plantes|fixes)|mon regard|le regard|releve les yeux|soutiens ton/],
    ["tete", "fermer les yeux, la tête en arrière", /tete (?:en arriere|tomber|basculer)|ferme les yeux|yeux (?:clos|fermes)|paupieres/],
    ["muscles", "contracter tes muscles autour de lui", /(?:contracte|resserre|serre)[^.!?,]{0,12}(?:mes muscles|mon sexe|ma chatte)|mes muscles|me (?:contracte|resserre) autour/],
    ["bouge", "« je me déplace sur toi »", /je (?:me deplace|me bouge|bouge|ondule|monte et (?:je )?descends|roule)[^.!?,]{0,14}(?:sur|contre|autour)|deplace mes hanches|me deplacant sur/],
    ["jupe", "relever ta jupe", /(?:releve|remonte|retrousse)[^.!?,]{0,10}ma (?:jupe|robe)/],
    ["oreille", "lui parler à l'oreille", /ton oreille/],
    ["approche", "te rapprocher", /je me (?:rapproche|penche|colle|serre)|je m'approche|je (?:te |me )(?:retiens|garde|serre|colle|tire|attire)[^.!?,]{0,10}contre moi/],
    ["tombe", "te laisser tomber sur lui", /me laisse (?:re)?tomber (?:[a-z]+ )?(?:sur|contre) toi/],
    ["sourire", "sourire ou rire", /je (?:souris|ris|rigole|pouffe)|un (?:petit )?(?:sourire|rire)/],
    ["meche", "tes cheveux derrière l'oreille", /(?:meche|cheveux)[^.!?,]{0,16}mon oreille/],
    ["tetehoche", "hocher ou pencher la tête", /(?:hoche|penche|secoue|incline|baisse) (?:lentement |doucement |legerement )?la tete/],
    ["bras", "la main sur son bras ou son poignet", /(?:main|doigts)[^.!?,]{0,20}(?:ton (?:bras|avant-bras|poignet)|ta main)|(?:saisis|agrippe|attrape|prends) (?:ton (?:bras|poignet)|ta main)/],
    ["levre", "te mordre la lèvre", /mords? (?:la|ma) levre/]];
  const motifsOf = (t) => { const f = fold(t); return MOTIFS.filter((x) => x[2].test(f)).map((x) => x[0]); };
  const narrT = (t) => String(t).replace(/«[^»]*»|\([^()]*\)/g, "\n");
  /** Gestes présents dans au moins deux de ses quatre dernières réponses. */
  function wornMotifs(messages) {
    const h = talk(messages).filter((m) => m.role === "assistant").slice(-4).map((m) => motifsOf(narrT(bare(m.content)))); if (h.length < 2) return [];
    return MOTIFS.map((x) => x[0]).filter((k) => h.filter((l) => l.includes(k)).length >= 2);
  }
  // Du neuf à la place, selon la position : dit en positif, deux idées par réponse, qui tournent
  const NEW = {
    face: ["prendre son visage entre tes mains et lui dire une chose vraie", "t'immobiliser une seconde, front contre front, et écouter", "poser sa main sur ton cœur", "rire avec lui d'un détail idiot (le meuble qui grince)", "mordre doucement son épaule", "changer le rythme exprès et lui dire pourquoi", "entrelacer tes doigts aux siens", "décider d'une autre position, et la prendre", "goûter sa peau et dire ce que ça te rappelle", "guider sa main ailleurs, sans un mot"],
    dessus: ["ralentir d'un coup, presque t'arrêter, et guetter sa réaction", "lui tenir les poignets et décider du rythme", "te pencher en arrière, sans plus le toucher des mains", "poser sa main là où tu veux qu'elle reste", "rire avec lui d'un détail idiot (le meuble qui grince)", "t'asseoir au plus près et ne plus bouger, juste respirer", "prendre son visage entre tes mains et lui dire une chose vraie", "lui rendre la main : il te retourne, tu te laisses faire"],
    dos: ["chercher sa main et la garder dans la tienne", "poser ta joue contre ce qui te soutient et lui parler sans le voir", "te retourner d'un coup pour le voir", "changer le rythme exprès et lui dire pourquoi", "t'arrêter net, puis recommencer toi-même", "guider sa main sur toi, sans un mot"],
    bouche: ["t'arrêter, lever la tête et le faire attendre", "prendre sa main et la poser où tu veux", "jouer avec sa respiration, que tu entends changer", "te relever et décider de la suite", "ralentir jusqu'à ce qu'il réagisse"],
    recoit: ["attraper ce que tu trouves sous tes doigts", "lui dire où, précisément", "le tirer vers toi pour changer de position", "te taire et laisser ton souffle répondre", "rire de surprise, puis plus du tout", "chercher sa main"],
    calme: ["prendre ou déplacer un objet de la pièce", "changer de place", "faire quelque chose d'ordinaire en parlant (servir, ranger)", "réagir à un bruit, une odeur, la lumière", "t'arrêter au milieu de ton geste", "un geste maladroit qui te trahit"] };
  /** Ce qui a déjà servi, et deux idées neuves. x : { close, used, pos, act } */
  function newLine(messages, x) {
    x = x || {}; const w = wornMotifs(messages), h = turnOf(messages), lab = w.map((k) => MOTIFS.find((m) => m[0] === k)[1]), rest = Array.from(new Set(x.used || [])).filter((u) => !motifsOf("je " + u).length && !motifsOf(u).length).slice(0, Math.max(0, 4 - lab.length));
    const all = lab.slice(0, 5).concat(rest.map((u) => "« " + u + " »")); if (!all.length && (!x.close || x.steps) && !(x.own && x.own.length && h % 2)) return ""; if (x.own && x.own.length) return (all.length ? "Gestes déjà faits, laisse-les : " + all.join(", ") + ". " : "") + "À ta mesure, par exemple : " + x.own.join(", ou ") + "."; if (x.steps) return "Gestes déjà faits, laisse-les : " + all.join(", ") + ".";
    const P = !x.close ? NEW.calme : x.act === "fellation" ? NEW.bouche : x.act === "cunni" ? NEW.recoit : x.pos === "dessus" ? NEW.dessus : /^(?:derriere|cuillere)$/.test(x.pos) ? NEW.dos : NEW.face, a = P[(h * 2) % P.length], b = P[(h * 2 + 1) % P.length];
    return (all.length ? "Gestes déjà faits, laisse-les : " + all.join(", ") + ". " : "") + "Du neuf, par exemple : " + a + (b && b !== a ? ", ou " + b : "") + ".";
  }
  /** Mêmes repères pour un duo : gestes usés d'une femme (« elle ») et idées neuves à deux, sans rien d'intime entre elles. */
  const wornLabels = (messages) => wornMotifs(messages).map((k) => MOTIFS.find((m) => m[0] === k)[1].replace(/^te /, "se ").replace("relever ta ", "relever sa ").replace("tes cheveux", "ses cheveux"));
  const NEW_DUO = ["échanger leurs places autour de lui", "rire toutes les deux d'un détail idiot de la pièce", "l'une se tait et agit, l'autre raconte", "s'arrêter net et le faire attendre", "une confidence de l'une sur l'autre", "prendre chacune une de ses mains", "réagir à un bruit, à la lumière, à la pièce", "changer d'endroit"];
  const newDuo = (messages) => { const h = turnOf(messages); return "Du neuf cette fois, par exemple : " + NEW_DUO[(h * 2) % NEW_DUO.length] + ", ou " + NEW_DUO[(h * 2 + 3) % NEW_DUO.length] + "."; };
  const STOCK = /^(?:oui[ ,]*|oh[ ,]*|mmh*[ ,]*)*(?:comme ca|encore|continue|plus (?:fort|vite|loin|profond\w*)|juste la|la|ne t'arrete pas|n'arrete pas|c'est (?:bon|ca|parfait)|viens|doucement|vas-y|prends-moi|je te sens)?(?:[ ,]+(?:la|encore|oui|comme ca))*$/;
  const SAY = ["ce que tu découvres de lui à l'instant", "le moment où tu as commencé à penser à lui", "une taquinerie tendre", "ce qui te surprend chez toi", "ce que tu veux de lui, dit avec précision", "une chose que tu n'as jamais dite à personne", "ce que tu feras demain en y repensant"];
  // Dix messages dans la même position avec les mêmes mots : la scène doit aller quelque part
  const COME = /(?<![a-z])(?:fais[- ]moi jouir|(?:et |oui )?jouis(?: (?:sur|avec|pour|contre) (?:moi|ma)|[- ]moi|$)|viens (?:avec moi|pour moi)|jouissons|je vais jouir|je n'en peux plus)(?![a-z])/;
  function paceLine(messages) {
    const l = talk(messages), her = l.filter((m) => m.role === "assistant").slice(-3).map((m) => bare(m.content)), his = fold(bare((l.filter((m) => m.role === "user").pop() || {}).content || "")).replace(/[*]/g, " ").trim();
    if (COME.test(his)) return "Il veut que ça arrive : ne le repousse pas à plus tard, ton plaisir monte et éclate dans cette réponse, à ta façon.";
    if (her.length === 3 && her.every((t) => motifsOf(narrT(t)).some((k) => wornMotifs(messages).includes(k)))) return "La scène tourne en rond depuis plusieurs messages : dans cette réponse, quelque chose bascule (la position, le rythme, un aveu, ton plaisir qui arrive).";
    return "";
  }
  /** Ses deux dernières paroles tenaient en trois mots (« Comme ça. ») : une vraie phrase, sur un sujet donné. */
  function sayLine(messages, close) {
    const h = talk(messages).filter((m) => m.role === "assistant").slice(-2).map((m) => saidOf(bare(m.content)).filter((s) => wordsOf(s).length)); if (!h.length || !h.some((l) => l.length && l.every((s) => STOCK.test(fold(s).replace(/[^a-z' -]+/g, " ").trim()) || wordsOf(s).length <= 3))) return "";
    return "Ta parole : une vraie phrase, huit mots au moins, sur " + (close ? SAY[turnOf(messages) % SAY.length] : "ce que tu penses vraiment") + ".";
  }
  // « Je pose mes mains sur tes épaules pour sentir ton mouvement, je relève ma jupe pour voir… » : un geste n'a pas besoin de
  // son mode d'emploi à chaque fois. Le premier « pour… » reste, les suivants sortent.
  const POUR = /(?<=(?<![\wÀ-ÿ])(?:pose|passe|glisse|porte|serre|resserre|relève|remonte|cambre|contracte|presse|garde|écarte|agrippe|caresse|enroule|noue|appuie|saisis|attrape|prends|enfonce|creuse|incline|plaque|colle|soulève)(?![\wÀ-ÿ])[^.!?«»*;]{0,100}?)(?<!(?<![\wÀ-ÿ])(?:pas|trop|assez|rien|juste|seulement|plus)),? pour (?!(?:l[ea]s? |l')(?:re)?(?:poser|guider|mettre|placer|glisser|porter|serrer))(?:(?:mieux|te|me|le|la|les|lui) |[tmls]')*[a-zà-ÿ]+(?:er|ir|re|oir)(?![\wÀ-ÿ])[^.!?«»*,;()]*?(?=\s*(?:[,.;!?…*]|$)| et (?:je |j')| (?:tandis|alors|pendant) que)/g;
  function pourFix(text, room, first) {
    let left = room, n = first ? 1 : 0; return String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(POUR, (m) => { const k = wordsOf(m).length; if (n++ < 1 || k > left) return m; left -= k; return ""; }))).join("");
  }
  /** Retire les propositions dont le geste a déjà servi (W), ou revient dans la même réponse. */
  function motifFix(text, W, room, skip) {
    let left = room; const seen = new Set();
    const out = String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => {
      if (/^[«(]/.test(g)) return g;
      return g.replace(/([^.!?…*\n]+)([.!?…]*)(\s*)/g, (m, a) => {
        if (!wordsOf(a).length) return m; const bits = a.split(JOIN), kept = []; let gone = false;
        for (let i = 0; i < bits.length; i += 2) {
          const x = bits[i], ms = motifsOf(x).filter((k) => !(skip || []).includes(k)), n = wordsOf(x).length, next = String(bits[i + 2] || "").trim();
          const old = ms.length && ms.every((k) => W.includes(k) || seen.has(k)) && core(MOTIFS.reduce((f, y) => (ms.includes(y[0]) ? f.replace(y[2], " ") : f), fold(x))).length <= 3; // ce qui reste doit être presque rien
          if (old && isJe(x) && n <= left && n <= 18 && !/^je (?:la|le|les|l'|y|en) |^je l'/i.test(next)) { left -= n; gone = true; continue; }
          ms.forEach((k) => seen.add(k)); kept.push([bits[i - 1] || "", x]);
        }
        if (!gone) return m; if (!kept.length) return "";
        return (a.match(/^\s*/) || [""])[0] + kept.map(([j, x], i) => (i ? j : "") + x).join("").trim().replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase()) + m.slice(a.length); });
    }).join("");
    return out === text ? text : tidy(out.replace(/\*([ \t]*)\*/g, " ")).replace(/([a-zà-ÿ][.!?…])(?=[A-ZÀ-Ý][a-zà-ÿ' ])/g, "$1 ");
  }
  /** « Encore plus profondément » une réponse sur deux : l'adverbe sort de la narration. */
  const DEEP = /,? (?:encore |toujours |un peu |bien )*plus (?:profondément|profond|fort|loin)(?= *(?:[,.;!?…*]|$| (?:et|en|dans|à|contre) ))/g;
  const deepFix = (text) => String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(DEEP, ""))).join("");
  // ---------- Idées usées : la même chose redite avec d'autres mots ----------
  // « Je suis sa mère, et pourtant… » cinq réponses de suite, « chez toi » dans chaque pensée, « je ne devrais pas » : aucune
  // phrase n'est identique, la comparaison de phrases ne voyait rien.
  const IDEAS = [
    ["lien", "votre lien de famille (« je suis sa mère », « le compagnon de ma fille »)", /(?:je (?:ne )?suis (?:pas (?:seulement |juste |que )?)?|en tant que |pas (?:juste|seulement|que) )(?:sa|ta|la|le|son) (?:belle-)?(?:mere|soeur|fille|tante|compagnon|copain|mari|fiance)|(?:compagnon|copain|mari|fiance|pere|fils|gendre|ex) de ma (?:fille|mere|soeur)|(?:mon|son) (?:propre |futur )?(?:gendre|beau-(?:fils|frere|pere))|ma (?:fille|soeur|mere) est (?:ta|la) (?:compagne|copine|femme)|mere de ta (?:compagne|copine|femme)/],
    ["mari", "ton mari qui ne sait rien", /mon (?:mari|fiance)(?![a-z])|j'ai epouse|ne (?:sait|soupconne|saura|devine|se doute de?)[^.!?]{0,14} ?(?:rien|jamais)/],
    ["lieu", "le rappel de l'endroit (« chez toi »)", /chez (?:toi|lui|moi|nous)(?![a-z])|dans (?:ton|son) (?:salon|entree|cuisine|appartement)(?![a-z])|sur (?:ton|son) (?:canape|lit)(?![a-z])/],
    ["interdit", "l'interdit (« je ne devrais pas »)", /ne devr(?:ais|ait|ions) (?:pas|jamais)|n'aurais (?:pas|jamais) du|j'aurais du m'arreter|c'est (?:mal|interdit|defendu)(?![a-z])|franchir? une ligne/],
    ["nouveau", "la première fois (« je n'ai jamais fait ça »)", /jamais (?:fait|ressenti|connu|ose|vecu|vu) (?:ca|cela|un homme|personne|rien)|jamais ose(?![a-z])|c'est (?:tout )?nouveau/],
    ["souffle", "le souffle et le cœur", /souffle (?:court|coupe|s'arrete|se (?:coupe|bloque))|(?:retiens|retenir) (?:mon|ma) (?:souffle|respiration)|coeur (?:bat|cogne|s'emballe|tambourine)|pouls/],
    ["vue", "« moi, je te vois », « elle ne te remarque pas »", /je te vois(?= *[.!…,»]|$)|(?:moi, )?je (?:te )?remarque(?![a-z])|elle ne (?:te )?(?:voit|remarque|regarde|leve)(?![a-z])|ne (?:le )?voit (?:meme )?(?:pas|plus)|mesure (?:pas|jamais) (?:toujours )?(?:ta|sa) valeur|ce qu'elle (?:perd|a|ignore)(?= *[.!…,»]|$)|merites? (?:mieux|quelqu'un)/],
    ["ordre", "les ordres courts (« continue », « ne t'arrête pas »)", /ne t'arrete pas|(?<![a-z])continue(?:z)?(?= *[.!…,»])/]];
  const ideasOf = (t) => { const f = fold(bare(t)); return IDEAS.filter((x) => x[2].test(f)).map((x) => x[0]); };
  /** Idées présentes dans au moins trois de ses cinq dernières réponses, dont l'une des deux dernières. */
  function worn(messages) {
    const h = talk(messages).filter((m) => m.role === "assistant").slice(-5).map((m) => ideasOf(m.content)); if (h.length < 3) return [];
    return IDEAS.map((x) => x[0]).filter((k) => h.filter((l) => l.includes(k)).length >= 3 && h.slice(-2).some((l) => l.includes(k)));
  }
  // Trois (pensées) de suite sur le même remords (son mari, sa fille, « chez lui ») : pour les pensées, tout ce thème est usé
  const REMORDS = ["lien", "mari", "interdit", "lieu"];
  function wornThoughts(messages) {
    // Le même remords une pensée sur trois, sur toute la conversation (« Je suis sa mère, et pourtant… » huit fois)
    if (talk(messages).filter((m) => m.role === "assistant").slice(-14).filter((m) => (bare(m.content).match(/\([^()]{8,}\)/g) || []).some((x) => ideasOf(x).some((k) => k === "lien" || k === "mari"))).length >= 4) return REMORDS;
    const p = talk(messages).filter((m) => m.role === "assistant").slice(-6).flatMap((m) => bare(m.content).match(/\([^()]{8,}\)/g) || []).slice(-3); return p.filter((x) => ideasOf(x).some((k) => REMORDS.includes(k))).length >= 2 ? REMORDS : []; }
  const upc = (c) => c.toUpperCase();
  const P_LIEN = /(^|[«(*]\s*|[.!?…]\s+)(?:(?:Je suis|Moi,?) (?:sa|ta|la) (?:belle-)?(?:mère|sœur|soeur|tante|fille)|Tu es (?:le|la) (?:compagnon|compagne|mari|copain|fiancé|petit ami) de ma (?:fille|sœur|mère))[^,.!?«»()]{0,30}, (?:et pourtant|mais|et|pourtant) (?=(?:je|j'|tu|c'est|ta|ton|ma|mon|mes|il|rien)(?![\wÀ-ÿ])|j')([a-zà-ÿ])/g;
  const P_INTER = /(^|[«(*]\s*|[.!?…]\s+)Je ne devrais (?:pas|jamais) [^,.!?«»()]{2,40}, (?:et pourtant|mais|pourtant) (?=(?:je|tu|c'est|ma|mon|mes|il)(?![\wÀ-ÿ])|j')([a-zà-ÿ])/g;
  const S_LIEU = /(?<!(?:vien\w*|venu\w*|all\w*|va\w*|rentr\w*|pass\w*|dor\w*|rest\w*|emmen\w*|emmèn\w*|invit\w*|allong\w*|assi\w*|asso\w*|install\w*|couch\w*|pos\w*|mett\w*|suis|es|est|être|entr\w*|arriv\w*|habit\w*|loin|même|comme|ailleurs|pas|bien) ?),? (?:chez (?:toi|lui)|dans (?:ton|son) (?:salon|appartement|entrée|cuisine)|sur (?:ton|son) (?:canapé|lit))(?:, à (?:deux|quelques) pas de [^.,!?…»)*]{2,20})?(?=\s*[.!?…)»])/g;
  const SENT = /([^.!?…«»*()\n]+)([.!?…]*)(\s*)/g;
  /** Retire d'un texte les rappels usés : le début « Je suis sa mère, et pourtant », la fin « , chez toi », la pensée qui ne dit que ça. */
  function ideaFix(text, W, room, talks, TH) {
    TH = TH || []; if (!W.length && !TH.length) return text; let left = room, t = String(text || ""), n = wordsOf(t).length; const has = (k) => W.includes(k), cost = (a, b) => { left -= wordsOf(a).length - wordsOf(b).length; return b; };
    const t0 = t; if (has("lien") || TH.includes("lien")) t = t.replace(P_LIEN, (m, a, c) => cost(m, a + upc(c)));
    if (has("interdit")) t = t.replace(P_INTER, (m, a, c) => cost(m, a + upc(c)));
    if (has("lieu") || t !== t0) t = t.replace(/«[^»]*»|\([^()]*\)/g, (g) => g.replace(S_LIEU, (m) => cost(m, "")));
    const only = (s, more) => { const f = fold(s); return IDEAS.some((x) => (W.includes(x[0]) || (more && TH.includes(x[0]))) && x[0] !== "souffle" && x[0] !== "ordre" && x[2].test(f)); };
    // La pensée qui apportait autre chose garde ce reste ; celle qui ne disait que ça disparaît
    t = t.replace(/\(([^()]*)\)/g, (m, a) => { const k = wordsOf(a).length; if (!t0.includes(m) || !only(a, 1) || k > 24 || k > left) return m; left -= k; return ""; });
    let say = talks != null ? talks : (t.match(/«[^»]*»/g) || []).join(" ").split(/[.!?…]+/).filter((x) => wordsOf(x).length).length;
    t = t.replace(/«([^»]*)»/g, (q, a) => "«" + a.replace(SENT, (m, s, p) => { const k = wordsOf(s).length; if (!k || k > 11 || /\?/.test(p) || say < 2 || k > left || !only(s) || core(IDEAS.reduce((f, x) => (W.includes(x[0]) ? f.replace(x[2], " ") : f), fold(s))).length > 2) return m; left -= k; say--; return ""; }) + "»");
    return wordsOf(t).length === n ? text : tidy(t.replace(/\*([ \t]*)\*/g, " ")).replace(/([a-zà-ÿ][.!?…])(?=[A-ZÀ-Ý][a-zà-ÿ' ])/g, "$1 ").replace(/(«\s|\*|\(|^)([a-zà-ÿ])/g, (m, a, b) => a + upc(b));
  }
  // ---------- Guillemets dans une réplique ----------
  // « Tu m'appelles encore « Belle-maman » ? Pour garder tes distances ? » : tout le reste du programme lit une réplique de «
  // au premier » ; le « ? » disparaissait et la réplique était refermée au mauvais endroit. Le mot cité passe en “ ”.
  function quoteFix(text) {
    // Pensée entre crochets (« ([« Ce pull est trop fin. »]) », ou une ligne entière) ; « murmuré-je » devenait « Murmuré-j'en »
    text = String(text || "").replace(/\(\s*\[\s*«?\s*([^\[\]«»]{4,400}?)\s*»?\s*\]\s*\)/g, "($1)").replace(/(^|\n)[ \t]*\[\s*«?\s*([^\[\]«»\n]{6,300}?)\s*»?\s*\][ \t]*(?=\n|$)/g, "$1($2)")
      .replace(/(»)\s*,?\s*([a-zà-ÿ]{3,})é-je(?![\wÀ-ÿ])/g, "$1 je $2e");
    return String(text || "").split("\n").map((l) => {
      let s = l.replace(/«([^«»\n]*)«\s*([^«»\n]{1,80}?)\s*»(?=[^«»\n]*»)/g, "«$1“$2”");
      // la réplique n'a jamais été refermée : « Tu m'appelles encore « Belle-maman » ? Pour garder tes distances ?
      s = s.replace(/«([^«»*()\n]*)«\s*([^«»\n]{1,40}?)\s*»([^«»*()\n]{2,})(?=$|[*(])/g, (m, a, q, z) => "«" + a + "“" + q + "”" + z.trimEnd() + " » ");
      s = s.replace(/«([^«»]*)»/g, (m, a) => "«" + a.replace(/(^|[\s('’])"([^"\n]{1,80})"(?=$|[\s.,!?;:…)])/g, "$1“$2”") + "»");
      return s.replace(/”(\s+)(?=(?:Pour|Tu|Je|C'est|Ça|Et|Mais|On|Comme|Pourquoi|Alors|Il|Elle)(?![\wÀ-ÿ]))/g, "”.$1").trimEnd();
    }).join("\n");
  }
  // « Tu l'appelles encore “belle-maman” » : c'est elle qu'il appelle ainsi, il vient de l'écrire
  function callFix(text, messages) {
    const his = " " + talk(messages).filter((m) => m.role === "user").slice(-8).map((m) => fold(bare(m.content))).join(" ").replace(/[^a-z]+/g, " ") + " ";
    return String(text || "").replace(/(?<![\wÀ-ÿ])([Tt]u )l'(appel(?:les|ais|leras)) ((?:encore|toujours|enfin|déjà|vraiment) )?(“[^”]{2,30}”|(?:belle-maman|madame|maman|maîtresse|patronne|ma belle|chérie)(?![\wÀ-ÿ]))/gi, (m, t, v, a, q) => (his.includes(" " + fold(q).replace(/[^a-z]+/g, " ").trim() + " ") ? t + "m'" + v + " " + (a || "") + q : m));
  }

  // ---------- Le joueur dans ses pensées : « tu », comme partout ailleurs ----------
  // « (Je repense à cet après-midi où il avait réparé la fuite.) » puis « (…si ton pull sentait la lessive.) » : lui ou un autre ?
  // Tout ou rien : dès qu'un mot n'est pas sûr (un autre homme, une chose, un verbe inconnu), la pensée reste telle quelle.
  const VERB2 = { a: "as", est: "es", va: "vas", ait: "aies", soit: "sois", peut: "peux", veut: "veux", vaut: "vaux", fait: "fais", dit: "dis", met: "mets", bat: "bats", plaît: "plais", paraît: "parais", connaît: "connais", reconnaît: "reconnais", court: "cours", meurt: "meurs", sait: "sais", voit: "vois", doit: "dois", croit: "crois", boit: "bois" };
  const verb2 = (v) => VERB2[v] || (/(?:promet|permet|remet|admet)$/.test(v) ? v + "s" : /(?:[a-zà-ÿ]ient|[a-zà-ÿ]ent)$/.test(v) && (v === "ment" || !/ment$|^(?:souvent|content)$/.test(v)) ? v.replace(/t$/, "s") : /(?:ort|art|ert)$/.test(v) ? v.replace(/t$/, "s") : /[a-zà-ÿ](?:ait|oit|it|int|eint)$/.test(v) ? v.replace(/t$/, "s") : /[a-zà-ÿ]{2}(?:nd|rd)$/.test(v) ? v + "s" : /ra$/.test(v) && v.length > 3 ? v + "s" : /[a-zà-ÿ]{2}e$/.test(v) ? v + "s" : "");
  const IMP = /(?<![\wÀ-ÿ])([Ii])l (?=(?:n'|ne )?(?:y (?:a|avait|aura|aurait)|(?:me |nous |te )?(?:faut|faudra|faudrait|fallait|reste|restait|suffit|suffisait|suffirait|manque|semble|paraît|pleut|pleuvait|neige)|vaut mieux|vaudrait mieux|s'agit|(?:est|était|sera|serait) (?:déjà |bien |trop |encore |presque |à peine )?(?:tard|tôt|temps|midi|minuit|l'heure|une heure|\d|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|possible|impossible)|(?:fait|faisait|fera) (?:déjà |si |trop |très |encore |bien |un peu )?(?:chaud|froid|nuit|jour|noir|sombre|bon|doux|beau|lourd|frais))(?![\wÀ-ÿ]))/g;
  const HOMME = /(?<![\wÀ-ÿ])(?:mon |ton |son |le |un |notre |cet? )(?:ex|mari|père|fils|frère|patron|chef|ami|voisin|collègue|chien|chat|serveur|gendre|médecin|type|homme|garçon|copain|compagnon|fiancé|livreur|client)(?![\wÀ-ÿ])/i;
  const FEMME = /(?<![\wÀ-ÿ])(?:elles?|(?:ma|sa|ta|la|une|cette) (?:fille|sœur|mère|femme|amie|compagne|copine|voisine|collègue|tante|belle-mère))(?![\wÀ-ÿ])/i, CLI = "(?:ne |n'|me |m'|se |s'|te |t'|le |la |les |l'|lui |y |en |nous |vous )*";
  const INF = /^\s?[a-zà-ÿ]+(?:er|ir|oir|re)(?![\wÀ-ÿ])/;
  function thinkTu(text, o) {
    if (!o || o.man !== true) return text; const user = String(o.user || ""), mate = String(o.mate || ""), t2 = (s) => (/^[aàâeéèêiîoôuûyhœ]/i.test(s) ? "t'" : "te ");
    // « (Sa chemise est très bien repassée, ça m'énerve.) » : la sienne, à lui
    return String(text || "").replace(/\(\s*(Sa (?=(?:chemise|cravate|barbe|ceinture|voix)(?![\wÀ-ÿ]))|Son (?=(?:torse|costume|parfum|pantalon|sourire)(?![\wÀ-ÿ])))([^()]*)\)/g, (m, d, r) => (FEMME.test(r) || HOMME.test(r) || /(?<![\wÀ-ÿ])(?:il|lui|son|sa|ses)(?![\wÀ-ÿ])/i.test(r) ? m : "(" + (d === "Sa " ? "Ta " : "Ton ") + r + ")")).replace(/\(([^()]{6,})\)/g, (m, a0) => {
      const a = a0.replace(/[’‘]/g, "'").replace(IMP, "$1\u0001l "); if (!/(?<![\wÀ-ÿ])(?:il|lui)(?![\wÀ-ÿ-])/i.test(a)) return m;
      if (HOMME.test(a) || mate && a.includes(mate) || /-(?:il|lui)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])ils(?![\wÀ-ÿ])/i.test(a)) return m;
      if ((a.match(/(?<=[a-zà-ÿ,;'] ?)[A-ZÀ-Ý][a-zà-ÿ]{2,}/g) || []).some((n) => !/^(?:Noël|Pâques|Toussaint|Nouvel|Paris|Lyon|Dijon|Dieu)$/.test(n) && n !== user && !(o.names || []).includes(n))) return m;
      if (/(?:^|[.!?…]\s*)(?:mon|ton|son|le|ce|cet|un|l')\s?[a-zà-ÿ-]+(?:[,…]+\s*il(?![\wÀ-ÿ])|(?! (?:où|que|quand)) [^.!?…]*[.!?…]+\s*il(?![\wÀ-ÿ]))/i.test(a)) return m;
      if (/(?<![\wÀ-ÿ])il [^.!?…,]*(?<![\wÀ-ÿ])(?:et|puis|mais) (?!il|je|j'|moi|que|qu'|quand|pas|si|tu|c'|ça|cela|le |la |les |l'|un|une|mon|ma|mes|son|sa|ses|ce|cette|à|de|d'|en|pour|sans|avec|tout|rien|plus|maintenant|alors|après|peut-être|surtout)[a-zà-ÿ]/i.test(a)) return m;
      // « Je suis sa mère » : la mère de l'autre femme, jamais la sienne à lui
      if (/(?<![\wÀ-ÿ])(?:sa|son|ses) (?:belle-|beau-|petite |petit |grande |grand )?(?:mère|père|frères?|sœurs?|soeurs?|filles?|fils|femme|compagne|copine|amie?|mari|parents?|tante|cousine|gendre|fiancée?|ex)(?![\wÀ-ÿ])/i.test(a)) return m;
      const other = FEMME.test(a); let ok = true;
      let b = a.replace(new RegExp("(?<![\\wÀ-ÿ])(qu'|s'|lorsqu'|puisqu')?il (" + CLI + ")([a-zà-ÿ]+)", "gi"), (z, p, cl, v) => {
        const w = verb2(v); if (!w) { ok = false; return z; }
        const pre = !p ? (/^I/.test(z) ? "Tu " : "tu ") : p.replace(/qu'$/i, (q) => (q[0] === "Q" ? "Que " : "que ")).replace(/^s'$/i, (q) => (q[0] === "S" ? "Si " : "si ")) + "tu ";
        return pre + cl.replace(/se /g, "te ").replace(/s'/g, "t'") + w; });
      b = b.replace(/((?<![\wÀ-ÿ])tu (?:ne |n')?(?:vas|veux|peux|dois|sais|oses|voudrais|pourrais|viens de|commences à|essaies de|finis par)(?: pas| plus| jamais| bientôt| enfin)? )(s'|se )/gi, (z, h, r) => h + (r === "se " ? "te " : "t'"));
      b = b.replace(new RegExp("(?<![\\wÀ-ÿ])lui qui (" + CLI + ")([a-zà-ÿ]+)", "g"), (z, cl, v) => { const w = verb2(v); if (!w) { ok = false; return z; } return "toi qui " + cl.replace(/se /g, "te ").replace(/s'/g, "t'") + w; });
      b = b.replace(/(?<![\wÀ-ÿ])(?:([Jj]e|ne|on|tu|[Çç]a) )?([Ll])ui(-même)?(?![\wÀ-ÿ])(\s?)/g, (z, sub, L, me, sp, at, all) => {
        if (me) return (sub ? sub + " " : "") + "toi-même" + sp; const rest = all.slice(at + z.length), clit = !!sub || INF.test(rest); if (clit && other) { ok = false; return z; }
        return clit ? (sub ? sub + " " : "") + t2(rest) : (L === "L" ? "Toi" : "toi") + sp; });
      if (/(?<![\wÀ-ÿ])(?:son|sa|ses|siens?|siennes?)(?![\wÀ-ÿ])/i.test(b)) { if (other) ok = false; else b = b.replace(/(?<![\wÀ-ÿ])([Ss])(on|a|es)(?= )/g, (z, S, r) => (S === "S" ? "T" : "t") + r).replace(/(?<![\wÀ-ÿ])sien(ne)?(s)?(?![\wÀ-ÿ])/g, "tien$1$2"); }
      b = b.replace(/(?<![\wÀ-ÿ])(?:le |l')(?=(?:regarder|voir|revoir|sentir|toucher|embrasser|retenir|quitter|perdre|serrer|garder|suivre|écouter|entendre|croire|aimer|désirer|laisser)(?![\wÀ-ÿ]))/g, (z, at, all) => t2(all.slice(at + z.length)))
        .replace(/((?:qui|ça|cela|rien ne) )l'(?=(?:attend|attendait|arrête|amuse|inquiète|excite|empêche|intéresse|agace)(?![\wÀ-ÿ]))/g, "$1t'")
        .replace(/(?<![\wÀ-ÿ])([Jj]e (?:ne )?)(?:le |l')(?=(?:regarde|vois|veux|désire|aime|touche|connais|trouve|déteste|embrasse|garde|suis|écoute|attends|suce|lèche|prends|serre|caresse|retiens|chevauche|guide|laisse|quitte|cherche|rejoins|adore)(?![\wÀ-ÿ]))/g, (z, j, at, all) => j + t2(all.slice(at + z.length)));
      // « je l'ai… », « je le <verbe inconnu> » : lui ou une chose ? Dans le doute, la pensée reste entière
      if (/(?<![\wÀ-ÿ])[Jj]e (?:ne )?(?:le |l')(?!(?:sais|savais|dis|dirai|pense|pensais|regrette|jure|fais|ferai|ferais|refais|admets|avoue|cache|nie)(?![\wÀ-ÿ])|ai pas (?:oublié|cru|dit|inventé|rêvé|vu venir)(?![\wÀ-ÿ]))[a-zà-ÿ]/.test(b)) ok = false;
      return ok ? "(" + b.replace(/\u0001/g, "").replace(/(^|[.!?…]\s*)il /g, "$1Il ") + ")" : m;
    });
  }
  // ---------- « Raconte-moi ce qui s'est passé » : une fois suffit ----------
  const TELL = /(?<![a-z])(?:(?:raconte|explique)[- ]moi|dis[- ]moi (?:vraiment |tout |juste |plutot |enfin )?(?:ce qui (?:s'est|ne va|t'a|se)|ce qu'il (?:y a|s'est)|tout(?! ce que tu veux)|comment c'est arrive)|qu'est-ce qui s'est (?:vraiment )?passe|(?:besoin de|veux|voudrais|aimerais|essaie de) (?:juste )?(?:comprendre|savoir ce qui))(?![a-z])/, HEAR = /^ ?je t'ecoute ?$/;
  const tells = (t) => (String(t || "").match(/«[^»]*»/g) || []).some((q) => TELL.test(fold(q)));
  const DODGE = /(?<![a-z])(?:pas grand[- ]chose|rien (?:a (?:dire|raconter)|de (?:special|grave|nouveau|particulier))|c'est rien|laisse tomber|(?:pas envie|veux pas|prefere pas) (?:d')?en parler|bof|comme d'habitude|peu importe|oublie(?! pas))(?![a-z])/;
  function askedFix(text, messages, keep) {
    const h = talk(messages).filter((m) => m.role === "assistant").slice(-5); if (!h.some((m) => tells(bare(m.content))) || !tells(text)) return text;
    let said = saidOf(text).filter((s) => wordsOf(s).length).length, left = wordsOf(text).length - keep, cut = false;
    const out = String(text).replace(/«([^»]*)»/g, (q, a) => "«" + a.replace(SENT, (m, s) => { const f = fold(s), k = wordsOf(s).length; if (!k || said < 2 || k > left || !(TELL.test(f) || cut && HEAR.test(f.trim()))) return m; said--; left -= k; cut = true; return ""; }) + "»");
    return cut ? tidy(out) : text;
  }
  // « je te regarde », « ok », « … » : il ne donne rien à quoi répondre, c'est à elle d'avancer
  const PASSIF = /^(?:je (?:te |t'|la |le )?(?:regarde|souris|fixe|ecoute|observe)|je (?:souris|hoche la tete|hausse les epaules|soupire|me tais|reste silencieux|ne dis rien|attends)|ok|oui|hm+|mh+|mmh+|d'accord|ah|bon|bah|si tu veux)?[\s.!…*]*$/;
  // Dans une même (pensée), « lui » et « ton salon » : c'est le même homme, on garde « il »
  const thinkFix = (text) => String(text || "").replace(/\(([^()]*)\)/g, (m, a) => (!/(?<![\wÀ-ÿ])(?:lui|il|mon gendre|mon beau-\w+)(?![\wÀ-ÿ])/i.test(a) || /(?<![\wÀ-ÿ])(?:tu|te|t'|Marc|mari)(?![\wÀ-ÿ])|t'(?=[a-zà-ÿ])/i.test(a) || !/(?<![\wÀ-ÿ])(?:toi|ton|ta|tes)(?![\wÀ-ÿ])/i.test(a) ? m
    : "(" + a.replace(/(?<![\wÀ-ÿ])([Tt])(on|a|es)(?= )/g, (z, T, r) => (T === "T" ? "S" : "s") + r).replace(/(?<![\wÀ-ÿ])toi(?![\wÀ-ÿ])/g, "lui") + ")"));
  // La mère de sa compagne dit « ma fille », pas « sa copine » ; à lui, « la mère de ta compagne »
  const kinFix = (text) => String(text || "").replace(/«[^»]*»/g, (q) => q.replace(/(mère de )sa (compagne|copine|petite amie|femme)(?![\wÀ-ÿ])/g, "$1ta $2")).replace(/(?<!mère de )(?<![\wÀ-ÿ])sa (?:compagne|copine|petite amie)(?![\wÀ-ÿ])/g, "ma fille");
  /** La même phrase deux fois dans la même réponse (une pensée au début, la même à la fin). */
  function twiceFix(text) {
    const seen = []; return String(text || "").replace(SENT, (m, a, p, sp) => { if (wordsOf(a).length < 5) return m; const k = core(a); if (k.length < 3) return m; if (seen.some((q) => q.join() === k.join())) return ""; seen.push(k); return m; });
  }
  // « Ma main reste enroulée autour de…, et je… » : l'état des mains n'est pas un geste
  const STAY = /(?<![\wÀ-ÿ])[Mm](?:a main|es mains|es doigts|a paume)(?: à moi)? (?:reste(?:nt)?|demeure(?:nt)?|est toujours|sont toujours)(?![\wÀ-ÿ])[^.!?«»*]*?(?:,?\s+(?:et|puis)\s+(?=(?:je |j'|ma |mes ))|(?=[.!?…*]|$)[.!?…]*\s*)/g;
  /** Retire « ma main reste… » quand la phrase continue, ou quand c'est déjà dit récemment. */
  function stayFix(text, recent, room) {
    let left = room; return String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(STAY, (m, at) => { const goes = /(?:et|puis)\s+$/.test(m), n = wordsOf(m).length; if (!goes && !recent || !goes && n > left) return m; left -= n; return "\u0002"; }).replace(/(^|\*\s*|[.!?…]\s*)\u0002\s*([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()).replace(/\*\s*(?:\u0002\s*)+\*/g, "").replace(/\s*\u0002/g, ""))).join("").replace(/ {2,}/g, " ").trim();
  }
  // Redites que « même phrase » ne voyait pas : le geste au milieu d'une phrase (« … puis je relève le regard vers toi »), le
  // bout de phrase (« les lèvres entrouvertes »), le mot court (« Juste là. », « C'est si bon, avec toi. »), son prénom à
  // chaque réplique, sa demande à lui renvoyée telle quelle (« embrasse-moi » → « Embrasse-moi, alors. »), et l'attente.
  const JOIN = /(\s*,?\s+(?:et|puis)\s+(?=(?:je |j'))|\s*,\s*(?:(?:et|puis)\s+)?(?=(?:je |j')))/i;
  const CLICHE = [[/(?:re)?lev\w* (?:le|mon|les|mes) (?:regard|yeux)/, "leveregard"], [/te regarde|te fixe|plante mes yeux|soutiens ton regard/, "teregarde"], [/ferme les yeux/, "fermeyeux"], [/(?:je|j') (?:ris|rigole)|laisse echapper un (?:petit )?rire/, "ris"], [/me cambre/, "cambre"], [/murmure ton prenom/, "murmureprenom"], [/retiens (?:mon|ma) (?:souffle|respiration)/, "souffle"], [/laisse (?:tomber|aller) ma tete|bascule la tete/, "tete"]];
  const gkey = (seg, n) => { const f = fold(seg), c = CLICHE.find(([re]) => re.test(f)); if (c) return c[1]; const k = core(seg); return k.length < 2 ? "" : k.slice(0, n || (/^(?:main|doigt|paum|bouch|levr)/.test(k[1]) ? 3 : 2)).join(" "); };
  const narrOf = (t) => String(t).replace(/«[^»]*»|\([^()]*\)/g, "\n").match(/[^.!?…*\n]+/g) || [], saidOf = (t) => (String(t).match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || [];
  const isJe = (x) => /^\s*(?:je |j')/i.test(x), fragOf = (s) => s.split(/\s*,\s*/).slice(1).map((x) => fold(x).replace(/[^a-z' ]+/g, " ").trim()).filter((x) => x && x.split(/\s+/).length <= 7 && !/^(?:et|puis|je|j'|tu|mais)(?![a-z])/.test(x));
  const WAITS = /^\s*(?:(?:Puis|Et) )?[Jj]e (?:t'écoute|t'attends|t'observe|te laisse (?:le temps|digérer|réfléchir|répondre)|attends (?:ta|que tu)|guette ta|soutiens ton regard|reste (?:là|immobile|silencieuse)|ne (?:bouge|dis) (?:pas|plus|rien))(?![\wÀ-ÿ])/, WAITW = /attend|sans bouger|le temps|digérer|réaction|réponse|continues?(?![\wÀ-ÿ])|que tu parles|silence/;
  const stemImp = (v) => fold(v).replace(/(.)\1/g, "$1").replace(/(?:ez|er|es|e|s)$/, "");
  // « Tu nous regardes. » après « je vous regarde », « Tu me fais gémir. » après « vous faisant gémir » : elle décrit au lieu de répondre
  const PARROT = /^(?:oui[ ,]+)?(?:tu (?:me|nous|m'|la|le|les|te|ne|n')|je (?:te |le |la |les |l')?(?:regarde|prends?|continue|remplace)(?![a-z]))/;
  const TELLS = /^(?:(?:oui|moi|moi aussi|et|ah|oh)[ ,!]+)*(?:tu (?:me |la |le |nous |l'|m')?(?:penetres?|prends|touches?|baises?|caresses?|doigtes?|embrasses?|alternes?|fais (?:jouir|venir)|la fais (?:jouir|venir))(?![a-z])|j'ai (?:tes doigts|ta (?:queue|bite|main))(?![a-z])|(?:tu|il) (?:changes? de|passes? de (?:moi|l'une|[a-z]+ a)|es[t]? (?:entre nous|en [a-z]+(?= *[.!…,]|$)|(?:tout |bien |si )?(?:profond\w* )?en moi)|serres? (?:ma|mon|mes)|me (?:serres?|possedes?|tiens?|remplis)|nous (?:tiens?|touches?|serres?))|tes doigts sont partout|elle (?:regarde|sent nos)|je regarde [a-z]+ (?:se faire|jouir)|je (?:sens )?tes doigts)/;
  function polish(text, messages, o) {
    const l = talk(messages), hers = l.filter((m) => m.role === "assistant").slice(-14).map((m) => bare(m.content)), his = fold(bare((l.filter((m) => m.role === "user").pop() || {}).content || "").replace(/\([^()]*\)|\[[^\]]*\]/g, " ")).replace(/[\u2019]/g, "'");
    const keep = (o && o.keep) || 18, user = String((o && o.user) || "").trim(), nm = user && !/^le joueur$/i.test(user) ? user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
    let left = wordsOf(text).length - keep; const take = (n, min) => { if (left - n < (min || 0)) return false; left -= n; return true; }, n0 = (s) => wordsOf(s).length;
    const g8 = hers.slice(-8).map((t) => new Set(narrOf(t).flatMap((s) => s.split(JOIN)).filter(isJe).map((x) => gkey(x)).filter(Boolean)));
    const last3 = new Set(narrOf(hers[hers.length - 1] || "").flatMap((s) => s.split(JOIN)).filter(isJe).map((x) => gkey(x, 3)).filter((k) => k.split(" ").length === 3)), oldFr = new Set(hers.flatMap((t) => narrOf(t).flatMap(fragOf)));
    const skey = (s) => { let f = " " + fold(s).replace(/[^a-z' ]+/g, " ") + " "; if (user) f = f.split(" " + fold(user) + " ").join(" "); return f.replace(/ (?:oui|oh|hmm+|ah|mais|alors|et|si|trop|tellement|avec toi|comme ca|encore) (?=.)/g, " ").replace(/ (?:avec toi|comme ca|encore) $/, " ").replace(/\s+/g, " ").trim(); };
    const s6 = (o && o.together || hers.slice(-6)).map((t) => new Set(saidOf(t).map(skey))), imps = new Set((his.match(/(?<![a-z])[a-z]{3,}[- ]moi(?![a-z])/g) || []).map((x) => stemImp(x.replace(/[- ]moi$/, ""))).concat((his.match(/(?:^|[,.!?…] *|alors |allez |oh |ho |oui )(?:remonte|monte|chevauche|reviens|viens|retourne-toi|approche)(?![a-z])/g) || []).map((x) => stemImp(x.replace(/^.*[ ,.!?…]/, ""))))), hisW = new Set(core(his)), yours = his.split(/[.,;!?…\n*]+/).map((x) => x.trim()).filter((x) => x.split(/\s+/).length >= 4 && /(?<![a-z])tu(?![a-z])/.test(x) && !/(?<![a-z])(?:je|j')/.test(x)).map((x) => x.replace(/[^a-z]+/g, ""));
    const plain = (s) => fold(s).replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim(), stock4 = new Set((o && o.together || hers).slice(-4).flatMap((t) => saidOf(t).map(plain)));
    // Phrase entière déjà dite plus tôt (« Le bar est éclairé, on entend les rires… » à huit messages d'écart)
    const seen = (o && o.seen || talk(messages).filter((m) => m.role === "assistant").map((m) => bare(m.content))).slice(-24), whole = new Set(seen.flatMap((t) => saidOf(t).concat(narrOf(t))).map(plain).filter((k) => k.split(" ").length >= 6));
    let talks = saidOf(text).filter((s) => n0(s)).length; const thoughts = hers.concat(o && o.together || []).flatMap((t) => (t.match(/\([^()]{8,}\)/g) || []).map(core)).filter((k) => k.length), sameTh = new Set(seen.flatMap((t) => (t.match(/\([^()]{8,}\)/g) || []).map(plain)).filter((k) => k.split(" ").length >= 4));
    const out = String(text).split(/(«[^»]*»|\([^()]*\))/).map((g) => {
      // La même pensée, mot pour mot ou presque, quelques réponses plus loin (« Je n'ai jamais fait ça avec un homme. »)
      if (/^\(/.test(g)) { const k = core(g); return (k.length && thoughts.some((q) => same(k, q)) || sameTh.has(plain(g))) && take(n0(g), -4) ? "" : g; }
      if (/^«/.test(g)) {
        const b = g.slice(1, -1).replace(/([^.!?…\n]+)([.!?…]*)(\s*)/g, (m, a, p) => {
          const n = n0(a); if (!n) return m; const f = fold(a).trim(), im = f.match(/^(?:(?:oui|alors|hmm+|oh|et|allez|vas-y)[ ,]+)*([a-z]{3,})[- ](?:moi|nous)((?:[ ,]+[a-z']+){0,2}?)(?: toutes les (?:deux|trois))?$/);
          // Il vient de lui demander exactement ça : elle le fait, elle ne le redemande pas
          if (im && !/\?/.test(p) && imps.has(stemImp(im[1])) && talks + (/\*/.test(text) ? 1 : 0) > 1) { talks--; left -= n; return ""; }
          const k = f.replace(nm ? new RegExp("(?<![a-z])" + fold(nm) + "(?![a-z])", "g") : /$^/, "").replace(/[^a-z]+/g, ""); if (yours.some((y) => k === y || k === "oui" + y) && talks > 1 && take(n, -8)) { talks--; return ""; }
          if (n <= 7 && !/\?/.test(p) && talks > 1 && PARROT.test(f)) { const pc = core(a); if (pc.length && pc.every((z) => hisW.has(z) || hisW.has(z.replace(/s$/, "")) || [...hisW].some((h) => h.length > 3 && z.length > 3 && h.slice(0, 5) === z.slice(0, 5))) && take(n, -8)) { talks--; return ""; } }
          if (n >= 6 && whole.has(plain(a)) && talks > 1 && take(n, -8)) { talks--; return ""; }
          // À deux : l'une raconte tout haut ce qu'il est en train de faire (« Tu la pénètres pendant que tu m'embrasses. »)
          if (o && o.together && !o.kinDuo && n <= 14 && !/\?/.test(p) && talks > 1 && TELLS.test(f) && !/(?<![a-z])(?:comme|si|trop|tellement|mieux|enfin|jamais|presque)(?![a-z])/.test(f) && take(n, -8)) { talks--; return ""; }
          // « Comme ça. », seule parole de la réponse, trois fois en quatre messages : elle sort, le geste suffit
          if (n <= 4 && !/\?/.test(p) && f && STOCK.test(f.replace(/[^a-z' -]+/g, " ").trim()) && stock4.has(plain(a)) && (talks > 1 || (n0(narrOf(text).join(" ")) >= 22 && saidOf(hers[hers.length - 1] || "").length)) && take(n, -8)) { talks--; return ""; }
          const s = skey(a), w = s.split(" ").length; if (s && w <= 5 && s.length > 4 && !/\?/.test(p) && talks > 1 && s6.filter((S) => S.has(s)).length >= 2 && take(n)) { talks--; return ""; }
          return m; });
        return "«" + b + "»";
      }
      return g.replace(/([^.!?…*\n]+)([.!?…]*)(\s*)/g, (m, a, p, sp) => {
        if (!n0(a)) return m;
        if (WAITS.test(a) && WAITW.test(a) && take(n0(a))) return "";
        let bits = a.split(JOIN), kept = [], gone = false;
        for (let i = 0; i < bits.length; i += 2) {
          const x = bits[i], k = isJe(x) ? gkey(x) : ""; const n = n0(x);
          if (k && n <= 16 && (g8.filter((S) => S.has(k)).length >= 2 || last3.has(gkey(x, 3))) && !/^je (?:la|le|les|l'|y|en) |^je l'/i.test(String(bits[i + 2] || "").trim()) && take(n)) { gone = true; continue; }
          kept.push([bits[i - 1] || "", x]);
        }
        if (!kept.length) return "";
        let s = kept.map(([j, x], i) => (i ? j : "") + x).join(""); if (gone) s = (a.match(/^\s*/) || [""])[0] + s.replace(/^\s+/, "").replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase());
        // « … , les lèvres entrouvertes », « … , attendant ta réaction »
        s = s.split(/(\s*,\s*)/).reduce((acc, x, i, all) => { if (i % 2) return acc; const f = fragOf(", " + x)[0]; const dead = i && f && ((/^(?:en )?attendant (?:que tu|ta |ton |la suite)/.test(f)) || oldFr.has(f) && (!/^(?:mon|ma|mes|ton|ta|tes)(?![a-z])/.test(f) || f.split(" ").length > 2)); if (dead && take(n0(x), -6)) return acc; return acc + (i ? all[i - 1] : "") + x; }, "");
        return s + p + sp; });
    }).join("");
    // Son prénom dans presque chaque réplique : une fois de temps en temps suffit
    let res = out; if (nm) { const V0 = new RegExp("(?<![\\wÀ-ÿ])" + nm + "(?![\\wÀ-ÿ])"), often = hers.slice(-2).some((t) => V0.test(saidOf(t).join(" "))); let seen = 0;
      res = res.replace(/«[^»]*»/g, (q) => q.replace(new RegExp("\\s*,\\s*" + nm + "(?=\\s*[,.!?…»])", "g"), (m) => (often || seen++ ? "" : m)).replace(new RegExp("(«\\s*|[.!?…]\\s+)" + nm + "\\s*,\\s*([a-zà-ÿ])", "g"), (m, a, c) => (often || seen++ ? a + c.toUpperCase() : m))); }
    // « Tu aimes ? » : elle répondait « Oui, je t'aime… »
    if (/(?<![a-z])tu aimes?(?: ca)?[\s?.!…*]*$/.test(his)) res = res.replace(/(?<![\wÀ-ÿ])([Oo]ui,? )je t'aime(?![\wÀ-ÿ])/g, "$1j'aime ça");
    return res;
  }
  // ---------- Faits de la fiche et de la scène : âge, mari, lien connu, présence, mains ----------
  const UNIT = ["", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze", "treize", "quatorze", "quinze", "seize", "dix-sept", "dix-huit", "dix-neuf"], TENS = { 2: "vingt", 3: "trente", 4: "quarante", 5: "cinquante", 6: "soixante", 7: "soixante", 8: "quatre-vingt", 9: "quatre-vingt" };
  function inWords(n) { if (n < 20) return UNIT[n]; const d = Math.floor(n / 10), base = TENS[d], r = n - ({ 7: 60, 9: 80 }[d] || d * 10); if (!r) return base + (d === 8 ? "s" : ""); return base + ((r === 1 || r === 11) && d < 8 ? " et " : "-") + UNIT[r]; }
  const AGES = {}; for (let i = 18; i < 90; i++) AGES[inWords(i)] = i;
  /** Prénom de son mari, d'après la fiche. */
  const mateOf = (c) => (String((c && c.scenario) || "").match(/Conjoint\s*:\s*([A-ZÀ-Ý][a-zà-ÿ-]+)/) || String((c && c.personality) || "").match(/Mariée à ([A-ZÀ-Ý][a-zà-ÿ-]+)/) || [])[1] || "";
  /** « J'ai quarante-neuf ans » (elle en a 50), « mon fils Marc » (c'est son mari), « j'ignore que ma fille est ta compagne ». */
  function factFix(text, o) {
    let t = String(text || ""); const age = Number(o && o.age) || 0, mate = String((o && o.mate) || "").replace(/[^A-Za-zÀ-ÿ-]/g, "");
    if (age >= 18) t = t.replace(/(?<![\wÀ-ÿ])([Jj]'ai (?:déjà |bientôt |presque |plus de |pourtant )?|à )((?:\d{2})|(?:vingt|trente|quarante|cinquante|soixante|quatre-vingts?|dix)(?:[- ](?:et[- ])?[a-zà-ÿ]+){0,3}?) ans(?![\wÀ-ÿ])/g, (m, a, n, at, all) => {
      const v = /^\d/.test(n) ? Number(n) : AGES[n.toLowerCase()]; if (!v || v < 18 || v === age || /bientôt|presque|plus de/.test(a) || /^à $/.test(a) && !/(?:^|[.!?…«(*,]\s*|et |mais )$/i.test(all.slice(0, at)) || /^\s*(?:de|d'|que|derrière|depuis)/.test(all.slice(at + m.length))) return m;
      if (/^à $/.test(a)) return Math.abs(v - age) <= 4 ? a + (/^\d/.test(n) ? age : inWords(age)) + " ans" : m; return a + (/^\d/.test(n) ? age : inWords(age)) + " ans"; });
    if (mate) t = t.replace(new RegExp("(?<![\\wÀ-ÿ])([Mm])on (?:fils|frère|père|ami|ex|patron|collègue|voisin|gendre|beau-fils)(?: aîné)?,? (?=" + mate + "(?![\\wÀ-ÿ]))", "g"), "$1on mari ").replace(new RegExp("(?<![\\wÀ-ÿ])" + mate + ", mon (?:fils|frère|père|ami|ex|patron|collègue|gendre)(?![\\wÀ-ÿ])", "g"), mate + ", mon mari");
    if (o && o.kin === "mere") { const say = wordsOf(t).length; const c = t.replace(SENT, (m, a) => (/(?:j'ignore|je ne sa(?:is|vais) (?:pas|même pas)|tu (?:ignores|ne sais (?:pas|même pas))|sans (?:même )?savoir|sans que tu saches|ne te doutes pas)[^.!?]{0,30} qu(?:e|')\s?(?:ma fille est|je suis (?:sa|la) (?:mère|belle-mère)|tu es (?:le|son) (?:compagnon|copain|mari)|elle est (?:ma fille|ta (?:compagne|copine)))/i.test(a) ? "" : m)); if (c !== t && wordsOf(c).length >= Math.min(8, say)) t = tidy(c); }
    return t;
  }
  // « Je repose ma main sur son avant-bras, sans te quitter des yeux » : c'est le sien à lui, donc « ton »
  const HISB = "avant-bras|bras|épaules?|torse|poignets?|mains?|joues?|genoux?|cuisses?|visage|nuque|dos|front|lèvres?|doigts|cheveux|regard|yeux|cou|ventre|poitrine|menton";
  const TOUCHB = new RegExp("(?<![\\wÀ-ÿ])((?:ma|mes|une|la|mon) (?:main|mains|doigts|paume|paumes|tête|front|joue|lèvres|bouche|pouce|bras|épaule)[^.!?,«»*]{0,30}? (?:sur|contre|dans|à|autour de|le long de) )(son|sa|ses) (" + HISB + ")(?![\\wÀ-ÿ])", "g");
  const bodyYou = (text, woman) => String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) || woman ? g : g.replace(/[^.!?…\n]+[.!?…]*/g, (s) => (OTHERS.test(s) || /(?<![\wÀ-ÿ])(?:elle|sa mère|ma fille)(?![\wÀ-ÿ])/i.test(s) ? s : s.replace(TOUCHB, (m, a, d, w) => a + ({ son: "ton", sa: "ta", ses: "tes" }[d]) + " " + w))))).join("");
  /** Mains déjà retirées, personne absente, torse déjà nu : ce qui n'est plus possible sort de la réponse. */
  const UNHAND = /(?<![\wÀ-ÿ])[Jj]e (?:te )?(?:ne )?(?:retire|enlève|écarte|repousse|prends)(?: pas)?[^.!?,«»*]{0,16}(?:tes mains|ta main|les poignets)[^.!?,«»*]{0,24}(?:de mes|de ma|de mon|sur mes|sur ma)[^.!?,«»*]*/;
  const NEARS = /(?:(?:ma|mes|ta|tes) (?:mains?|doigts|paumes?|lèvres|bouche|bras)[^.!?«»]{0,40}(?:ton|ta|tes|mon|ma|mes) (?:torse|hanches?|joues?|nuque|épaules?|visage|cou|poitrine|taille|bras|mains?|t-shirt|chemise|lèvres|fesses|dos)|contre toi|t'embrasse|dans tes bras|sur tes (?:genoux|lèvres))/i;
  const DOOR = ["Déjà sur le palier, je me retourne une dernière fois.", "Une main sur la rampe, je me retourne vers ta porte.", "Je m'arrête dehors, le temps de te regarder encore."];
  function sceneFacts(text, messages, room) {
    let t = String(text || ""), left = room; const S = window.leaScene, P = S && S.presence ? S.presence(messages) : { gone: false }, his = fold(bare((talk(messages).filter((m) => m.role === "user").pop() || {}).content || ""));
    const narrOnly = (f) => t.split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : f(g))).join("");
    if (P.gone && !(S.isBack && S.isBack(narrT(t)))) {
      let cut = 0; const x = narrOnly((g) => g.replace(SENT, (m, a) => { if (!wordsOf(a).length || !NEARS.test(a)) return m; cut++; return ""; }));
      if (cut) { t = tidy(x.replace(/\*([ \t]*)\*/g, " ")); if (!wordsOf(narrT(t).replace(/\*/g, " ")).length || wordsOf(t).length < 30) t = "*" + DOOR[turnOf(messages) % DOOR.length] + "*\n\n" + t; return t; }
    }
    if (!contact(messages) && !/(?<![a-z])mes? mains?|(?<![a-z])ma main/.test(his)) t = narrOnly((g) => g.replace(/([^.!?…*\n]+)([.!?…]*)(\s*)/g, (m, a, p, sp) => {
      if (!UNHAND.test(a)) return m; const bits = a.split(JOIN), kept = [];
      for (let i = 0; i < bits.length; i += 2) { const n = wordsOf(bits[i]).length; if (UNHAND.test(bits[i]) && n <= left) { left -= n; continue; } kept.push([bits[i - 1] || "", bits[i]]); }
      return kept.length ? (a.match(/^\s*/) || [""])[0] + kept.map(([j, y], i) => (i ? j : "") + y).join("").trim().replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase()).replace(/,\s*une par une$/, "") + p + sp : ""; }));
    return t === text ? text : tidy(t.replace(/\*([ \t]*)\*/g, " "));
  }
  /** Pendant l'acte : « Qu'est-ce que tu vas faire maintenant ? », « Dis-moi exactement… » lui rend la main ; et sa pensée ne
   *  redit pas ce qu'elle vient de dire à voix haute (« Tu es le compagnon de ma fille »). */
  const ASKS = /^\s*(?:(?:alors|vas-y|et|maintenant)[ ,.]+)*(?:qu'est-ce que tu (?:vas|veux|comptes|attends)[^?]*\?|que veux-tu[^?]*\?|dis-(?:le[- ])?moi(?: exactement| précisément)?(?: ce que tu (?:vas|veux|comptes)[^.!?]*)?[.!?…]*|vas-y[.!?…]*)\s*$/i;
  function leadFix(text, messages, room) {
    let t = String(text || ""), left = room; const S = window.leaScene, st = S ? S.state(messages) : null;
    if (st && st.phase === "acte" && (st.act || st.pos)) {
      // Rien d'autre dans sa bouche, et peu de gestes : la première question reste, ses rallonges (« Vas-y. Dis-le-moi. ») non
      const all = saidOf(t).filter((s) => wordsOf(s).length), only = all.length && all.every((s) => ASKS.test(s)) && wordsOf(narrT(t)).length < 18; let i = 0;
      t = t.replace(/«([^»]*)»/g, (q, a) => "«" + a.replace(/([^.!?…\n]+)([.!?…]*)(\s*)/g, (m, s, p) => { const k = wordsOf(s).length; if (!k || !ASKS.test(s + p) || k > left || (only && !i++)) return m; left -= k; return ""; }) + "»");
    }
    const say = new Set((t.match(/«[^»]*»/g) || []).flatMap(ideasOf)); if (say.has("lien") || say.has("mari")) t = t.replace(/\(([^()]*)\)/g, (m, a) => { const k = wordsOf(a).length; if (k > left || !ideasOf(a).some((z) => (z === "lien" || z === "mari") && say.has(z))) return m; const z1 = m.replace(P_LIEN, (q, h, c) => h + upc(c)); left -= k; if (z1 !== m && wordsOf(z1).length >= 3 && !ideasOf(z1).some((z) => say.has(z))) { left += wordsOf(z1).length; return z1; } return ""; });
    return t === text ? text : tidy(t.replace(/\*([ \t]*)\*/g, " "));
  }
  // Son haut à lui : un seul à la fois. « ton t-shirt » alors qu'il portait une chemise ; torse nu, il n'y a plus de tissu
  const TOPS = "t-shirt|tee-shirt|chemise|pull|sweat|polo|débardeur", FEMT = /^chemise$/;
  function topFix(text, messages) {
    let own = "", bareAt = -1, on = -1; const re = new RegExp("(?<![\\wÀ-ÿ])(mon|ma|ton|ta) (?:petite? |vieux |vieille |grand )?(" + TOPS + ")(?![\\wÀ-ÿ])", "gi");
    talk(messages).slice(-60).forEach((m, i) => { const t = bare(m.content).replace(/\([^()]*\)/g, " "); let x; re.lastIndex = 0; while ((x = re.exec(t))) if ((m.role === "user") === /^m/i.test(x[1])) { const w = x[2].toLowerCase().replace("tee-", "t-"); if (m.role === "user" || !own) own = w; if (/(?:remet|renfil|rhabill|reboutonn)/i.test(t)) on = i; }
      if (/(?<![\wÀ-ÿ])(?:mon|ton) torse nu(?![\wÀ-ÿ])|(?:je suis|tu es) torse nu/i.test(t)) bareAt = i; if (/rhabill|le lendemain|quelques jours/i.test(t)) on = i; });
    return { own, bare: bareAt >= 0 && bareAt > on, fix: String(text || "").replace(new RegExp("(?<![\\wÀ-ÿ])(sur|sous|contre|à|dans) (ton|ta) (" + TOPS + ")(?![\\wÀ-ÿ])|(?<![\\wÀ-ÿ])([Tt]on|[Tt]a) (" + TOPS + ")(?![\\wÀ-ÿ])", "g"), (m, pr, d, w, d2, w2) => {
      const k = String(w || w2).toLowerCase().replace("tee-", "t-"); if (bareAt >= 0 && bareAt > on && pr) return pr === "à" ? "à tes épaules" : pr === "sous" ? "sur ta peau" : pr + " ton torse";
      if (!own || k === own) return m; const f = FEMT.test(own), D = f ? "ta" : "ton"; return pr ? pr + " " + D + " " + own : (/^T/.test(d2) ? D.charAt(0).toUpperCase() + D.slice(1) : D) + " " + own; }) };
  }
  // ---------- Poses sans verbe ----------
  // « Ma main sur ton poignet, tes doigts sur ma hanche. », « Mon souffle qui s'accroche à ton épaule. » : une photo, pas un
  // geste. La même revenait à chaque réponse, chez l'une puis chez l'autre.
  const SUBJ = /(?<![\wÀ-ÿ])(?:je|tu|on|il|elle|(?<!(?:sur|de|autour de|entre|contre|à|avec|pour|chez|vers|derrière|devant) )(?:nous|vous)|ils|elles|ça|c'est)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])(?:j'|t'(?:as|es))/i;
  const POSE = /^\s*(?:ma|mon|mes|une|ta|ton|tes|sa|son|ses|le|la|les|l')\s?[a-zà-ÿ]/i;
  const poses = (t) => narrOf(t).filter((s) => !SUBJ.test(s)).flatMap((s) => s.split(/\s*,\s*/)).concat(narrOf(t).filter((s) => SUBJ.test(s)).flatMap((s) => s.split(/\s*,\s*/).slice(1).filter((x) => !SUBJ.test(x)))).filter((x) => POSE.test(x)).map(core).filter((k) => k.length >= 2);
  const PREP = "sur|contre|dans|sous|autour d[eu]|le long d[eu]|au fond d[eu]|entre|en|à|au|aux|par|hors d[eu]|collée?s? (?:à|contre)|relevée?s?|remontée?s?|par terre", DETS = "ma|mon|mes|une|ta|ton|tes|sa|son|ses|le|la|les";
  // « Ma main sur ton poignet » : un nom, une place, et rien d'autre (« Ma main sur ta cuisse serre » a son verbe)
  const POSE1 = new RegExp("^\\s*(?:" + DETS + ") [a-zà-ÿ-]+ (?:" + PREP + ")(?: (?:(?:mon|ma|mes|ton|ta|tes|le|la|les|un|une|son|sa|ses|toi|moi) ?)?(?:[a-zà-ÿ'-]+)?(?: (?:" + PREP + "|de|du|des|à travers) [^,]{2,60})?)?\\s*$", "i");
  // « Mon souffle qui s'accroche à ton épaule » : seulement si rien ne suit le complément
  const QUI = new RegExp("^(\\s*(?:" + DETS + ") [a-zà-ÿ-]+(?: [a-zà-ÿ-]+)?) qui ((?:s'|se )?[a-zà-ÿ]{3,}(?:e|ent|t|d)(?: [a-zà-ÿ]+ment)?(?: (?:" + PREP + "|vers|de|du|des)(?: (?:mon|ma|mes|ton|ta|tes|le|la|les|l'|un|une|nos|notre))? ?[a-zà-ÿ'-]+(?: [a-zà-ÿ]+(?:é|ée|és|ées|ie|u|ue))?)*\\s*)$", "i");
  /** Retire les poses déjà écrites dans les réponses récentes (de l'une ou de l'autre). */
  function poseFix(text, recent, room) {
    const old = recent.flatMap(poses); if (!old.length) return text; let left = room;
    const worn1 = (x) => { if (SUBJ.test(x) || !POSE.test(x)) return false; const k = core(x), n = wordsOf(x).length; return k.length >= 2 && n <= left && old.some((q) => same(k, q)); };
    const out = String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/([^.!?…*\n]+)([.!?…]*)(\s*)/g, (m, a, p, sp) => {
      if (!wordsOf(a).length) return m; const seg = a.split(/\s*,\s*/), free = POSE1.test(seg[0]) || QUI.test(seg[0]);
      const kept = seg.filter((x, i) => { if (!i && !(free && seg.slice(1).every((y) => POSE1.test(y) || QUI.test(y)))) return true; if (!worn1(x)) return true; left -= wordsOf(x).length; return false; }); if (kept.length === seg.length) return m;
      return kept.some((x) => wordsOf(x).length) ? kept.join(", ").replace(/^(\s*)([a-zà-ÿ])/, (z, b, c) => b + c.toUpperCase()) + p + sp : ""; }))).join("");
    return out === text ? text : tidy(out.replace(/\*([ \t]*)\*/g, " "));
  }
  /** Ce qui reste reçoit un verbe : « Je pose ma main sur ton poignet », « Mon souffle s'accroche à ton épaule ». */
  function verbFix(text, plainOnly) {
    const lo = (w) => w.charAt(0).toLowerCase() + w.slice(1);
    return String(text || "").split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/([^.!?…*\n]+)([.!?…]*)/g, (s, a, p) => {
      if (SUBJ.test(a) || !wordsOf(a).length) return s; const ws = (a.match(/^\s*/) || [""])[0], seg = a.slice(ws.length).split(/(\s*,\s*)/), x = seg[0];
      if (QUI.test(x)) { for (let i = 0; i < seg.length; i += 2) seg[i] = seg[i].replace(QUI, "$1 $2"); return ws + seg.join("") + p; }
      if (!POSE1.test(x)) return s;
      seg[0] = x.replace(/^(Ma|Mes|Une) (mains?|doigts|paumes?) (sur|contre|dans|sous|autour d[eu]|le long d[eu]) (?=(?:ton|ta|tes|mon|ma|mes)(?![\wÀ-ÿ]))/, (m, d, w, pr) => (/^(?:sur|contre)$/.test(pr) ? "Je pose " : "Je glisse ") + lo(d) + " " + w + " " + pr + " ")
        .replace(/^(Ma bouche|Mes lèvres|Ma joue|Mon front|Ma tête) (contre|sur) (?=(?:ton|ta|tes)(?![\wÀ-ÿ]))/, (m, w, pr) => "Je pose " + lo(w) + " " + pr + " ");
      if (!plainOnly) seg[0] = seg[0].replace(/^(Tes doigts|Ta main|Tes mains|Ton sexe|Ta queue|Ta bite|Ton souffle|Ta bouche|Tes lèvres|Ta langue|Ton torse) (?=(?:au fond de|en|dans|sur|contre|sous|entre|autour de) (?:moi|mon|ma|mes)(?![\wÀ-ÿ]))/, (m) => "Je sens " + lo(m))
        .replace(/^(Tes doigts|Ta main|Tes mains|Ta bouche|Tes lèvres|Ta queue) (?=(?:dans|sur|contre|entre) (?!Mon |Ma |Mes |Ton |Ta |Tes )[A-ZÀ-Ý][a-zà-ÿ-]+\s*$)/, (m) => "Je regarde " + lo(m))
        .replace(/^(Mes fesses|Mon cul|Mon bassin|Mes hanches|Mes seins|Ma poitrine|Mon ventre|Mon épaule|Mon genou|Mes cuisses) (?:contre|collée?s? (?:à|contre)) (?=(?:toi|ton|ta|tes)(?![\wÀ-ÿ]))/, (m, w) => "Je presse " + lo(w) + " contre ");
      return ws + seg.join("") + p; }))).join("");
  }
  function clean(reply, messages, o) {
    reply = quoteFix(reply); if (o && !o.together && window.leaCoh) reply = window.leaCoh.fix(reply, messages, { user: o.user, woman: o.man === false, mate: o.mate });
    if (o && o.c && window.leaTemp) { try { reply = window.leaTemp.fix(reply, messages, { c: o.c, group: o.group, act: o.act, past: o.past, grown: grown(o.c), turn: turnOf(messages), woman: o.man === false }); } catch (_) {} } if (!(o && o.together)) { reply = clothFix(dressFix(askOut(reply), messages), messages); reply = earlyFix(reply, messages, wordsOf(reply).length - 30); }
    if (!(o && o.together)) reply = askedFix(reply, messages, Math.max(20, (o && o.keep) || 0));
    { const rec = (o && o.together || talk(messages).filter((m) => m.role === "assistant").map((m) => bare(m.content))).slice(-4); reply = verbFix(poseFix(reply, rec, Math.max(0, wordsOf(reply).length - (o && o.together ? 12 : 26))), !!(o && o.kinDuo)); }
    { const kp = Math.max(14, ((o && o.keep) || 18)), r0 = factFix(o && typeof o.man === "boolean" && !o.other ? bodyYou(reply, !o.man) : reply, o), room = () => Math.max(0, wordsOf(reply).length - kp); reply = r0; reply = sceneFacts(reply, messages, room()); reply = leadFix(reply, messages, room()); if (o && o.man && !o.other) reply = topFix(reply, messages).fix; }
    reply = twiceFix(moveFix(handFix(detFix(reply)))).replace(/(je te regarde) jouir(?: en moi)?(?![\wÀ-ÿ])/gi, "$1"); reply = callFix(reply, messages); if (o && o.man) reply = thinkFix(thinkTu(reply, o)); if (o && o.kin === "mere") reply = kinFix(reply);
    { const w = worn(messages), th = wornThoughts(messages); if (w.length || th.length) { const r = ideaFix(reply, w, wordsOf(reply).length - Math.max(10, (o && o.keep) || 18), null, th); if (wordsOf(r).length >= Math.min((o && o.keep) || 18, 12)) reply = r; } }
    { const rec = talk(messages).filter((m) => m.role === "assistant").slice(-3).some((m) => { STAY.lastIndex = 0; return STAY.test(bare(m.content)); }); STAY.lastIndex = 0; reply = stayFix(reply, rec, wordsOf(reply).length - ((o && o.keep) || 18)); }
    // Jamais au point de laisser une réponse maigre : au moins une trentaine de mots restent
    { const kp = Math.max(14, ((o && o.keep) || 18) + 14), room = () => Math.max(0, wordsOf(reply).length - kp), hs = talk(messages).filter((m) => m.role === "assistant").slice(-3).map((m) => bare(m.content)), hisF = fold(bare((talk(messages).filter((m) => m.role === "user").pop() || {}).content || ""));
      if (hs.filter((t) => { DEEP.lastIndex = 0; return DEEP.test(narrT(t)); }).length >= 2) reply = deepFix(reply); DEEP.lastIndex = 0;
      reply = motifFix(reply, wornMotifs(messages), room(), /embrasse[- ]?(?:moi|nous)/.test(hisF) ? ["baiser"] : /regarde[- ]?moi/.test(hisF) ? ["regard"] : []);
      reply = pourFix(reply, room(), hs.slice(-2).length === 2 && hs.slice(-2).every((t) => (t.match(POUR) || []).length >= 1)); }
    reply = typoFix(youFix(reply, !!(o && o.man === false), o && o.otherNames ? new RegExp("(?<![\\wÀ-ÿ])(?:" + o.otherNames + ")(?![\\wÀ-ÿ])", "i") : null)); if (o && o.man) reply = ownFix(bodyFix(reply), messages);
    if (o && typeof o.man === "boolean" && !o.other) reply = genderFix(reply, !o.man);
    const before = talk(messages).filter((m) => m.role === "assistant").slice(-8).map((m) => bare(m.content));
    const said = (t) => String(t).replace(/[«»*()]/g, "\n").split(/(?<=[.!?…])\s+|\n+/);
    const had = before.some((t) => said(t).some((s) => SELF.test(s)));
    let one = had, out = String(reply || "").replace(/([^.!?…«»*()\n]+[.!?…]*)(\s*)/g, (m, s, sp) => {
      if (copied(s)) return ""; if (SELF.test(s)) { if (one) return ""; one = true; } return s + sp; });
    out = out.replace(/«\s*»|\*\s*\*|\(\s*\)/g, "").replace(/[ \t]{2,}/g, " ").replace(/«\s+/g, "« ").replace(/\s+»/g, " »").replace(/\s+([*)])(?=\s|$)/g, "$1").replace(/\n[ \t]+/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    const keep = (o && o.keep) || 18; if (wordsOf(out).length < Math.min(12, keep)) out = String(reply || "");
    // Redites de ses trois dernières réponses (« C'est nouveau pour moi. », « Je ne veux pas que tu t'arrêtes. ») et jambes croisées sur sa main
    const old = before.slice(-3).flatMap((t) => pieces(t).filter((x) => x.split(/\s+/).length >= 3).map(core)).filter((k) => k.length), ct = contact(messages);
    let room = wordsOf(out).length - keep; // ce qu'on peut retirer sans laisser une réponse vide
    let cut = out.replace(/([^.!?…«»*()\n]+)([.!?…]*)(\s*)/g, (m, a) => { const k = core(a), n = wordsOf(a).length; if (a.trim().split(/\s+/).length < 3 || !k.length || n > room || !old.some((q) => same(k, q))) return m; room -= n; return ""; });
    // Tic de geste (« Je relève le regard vers toi, … » dans une réponse sur deux) : la phrase sort, si le reste suffit
    { const by = before.slice(-8).map((t) => hersNarr(t).map((k) => k.slice(0, 2).join(" ")).filter((k) => k.includes(" "))); let left = wordsOf(cut).length - keep;
      cut = cut.split(/(«[^»]*»|\([^()]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/([^.!?…*\n]+)([.!?…]*)(\s*)/g, (m, a) => { const k = core(a).slice(0, 2).join(" "), n = wordsOf(a).length; if (!/^\s*(?:je |j')/i.test(a) || !k.includes(" ") || n > 14 || n > left || by.filter((l) => l.includes(k)).length < 2) return m; left -= n; return ""; }))).join(""); }
    if (/cuisse|jupe/.test(ct)) cut = cut.replace(/(?:,\s*)?(?:(?:et|puis)\s+)?(?<![\wÀ-ÿ])je (?:re)?croise les jambes(?: sur (?:le|la) [a-zà-ÿ]+)?(?:, mal à l'aise)?/gi, "").replace(/([*«(]\s*)[,;]?\s*(?:et |puis )?(?=[a-zà-ÿ])/g, (m, a) => a);
    try { const p = tidy(polish(cut, messages, o)); if (wordsOf(p).length >= Math.min(keep, 12)) cut = p; } catch (_) {}
    cut = tidy(cut).replace(/ ?»[ \t]*«[ \t]*/g, " ").replace(/([a-zà-ÿ][.!?…])(?=[A-ZÀ-Ý][a-zà-ÿ' ])/g, "$1 ").replace(/(\*|«\s|^|\n)([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
    // La pensée allégée plus haut (« Je suis sa mère, et… » retiré) peut maintenant être lue sans ambiguïté
    if (o && o.man) { cut = thinkTu(cut, o); out = thinkTu(out, o); }
    return wordsOf(cut).length >= keep ? cut : out;
  }

  window.leaConv = { character, closeness, evolution, stageOf, arcOf, lore, answer, herQuestion, trigger, wear, hook, contact, given, loops, gestures, herHand, bodyFix, ownFix, genderFix, youFix, typoFix, handFix, moveFix, stayFix, ideaFix, ideaLine, worn, wornLabels, newDuo, wornThoughts, wornMotifs, motifsOf, motifFix, newLine, sayLine, paceLine, pourFix, deepFix, turnOf, detFix, thinkFix, twiceFix, kinFix, askOf, mouthBusy, polish, poseFix, verbFix, quoteFix, callFix, outfit, moves, askOut, clothFix, dressFix, earlyFix, startWear, thinkTu, askedFix, factFix, sceneFacts, leadFix, topFix, bodyYou, mateOf, inWords, thoughtLine, owners, pending, stall, finish, thin, kissed, steps, closeNow, grown, CLOSE, note, writing, memoryRule, clean, photo, STAGES };
})();
