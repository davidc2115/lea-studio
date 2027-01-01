/*
 * Moteur de dialogue (refonte du 28/12) — réglé pour Nemotron Super 120B, le même pour les autres modèles en ligne.
 *
 * Avant : 8 500 caractères de règles, un mémo de 1 000 à 2 900 caractères collé derrière quelques mots du joueur (« un geste,
 * une parole, puis ta pensée », « sujet : un souvenir de lui », exemples de gestes…) et un carnet JSON à écrire dans la même
 * réponse. Le modèle obéissait au mémo au lieu de répondre au joueur : chemise retirée parce qu'un exemple en parlait, barbe
 * et lunettes citées parce que la fiche les listait, bulles qui ne se répondent pas.
 *
 * Maintenant :
 *   build(x)        → une consigne claire (qui, quel caractère, quelle histoire, ce qu'il faut retenir, comment écrire), la
 *                     conversation récente ENTIÈRE, et deux lignes à la fin : où en est la scène, à toi.
 *   clean(t, o)     → mise en forme et redites seulement ; le texte du modèle n'est plus réécrit
 *   archive(x)      → le carnet (scène, faits, promesses, résumé) est tenu par une demande SÉPARÉE, après la réponse
 *   sceneOf(etat…)  → l'état de la scène, seulement s'il décrit bien le dernier message
 * Groupes : une seule scène racontée (prénoms, « tu » = le joueur), avec les répliques étiquetées.
 */
(function () {
  "use strict";
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe");
  const one = (t) => String(t || "").replace(/\s+/g, " ").trim();
  const low = (t) => one(t).replace(/^([A-ZÀ-Ý])(?=[a-zà-ÿ'])/, (m) => m.toLowerCase());
  const cap = (t) => one(t).replace(/^[a-zà-ÿ]/, (m) => m.toUpperCase());
  const dot = (t) => { const s = one(t); return !s ? "" : /[.!?…»]$|[.!?…]\)$/.test(s) ? s : s + "."; };
  const et = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " et " + l[l.length - 1] : l[0] || "");
  const de = (n) => (/^[AEIOUYHÉÈÊÂÎÔ]/i.test(n) ? "d'" : "de ") + n;
  const cut = (t, n) => { t = one(t); if (t.length <= n) return t; const s = t.slice(0, n), p = Math.max(s.lastIndexOf(". "), s.lastIndexOf("! "), s.lastIndexOf("? "), s.lastIndexOf("… "), s.lastIndexOf("» ")); return p > n * 0.5 ? s.slice(0, p + 1) : s.replace(/\s+\S*$/, "") + "…"; };
  const words = (t) => (String(t || "").match(/[A-Za-zÀ-ÿ0-9]+/g) || []).length;
  const bare = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  /** Deux textes qui disent la même chose (six mots pleins sur dix en commun). */
  const near = (a, b) => { const A = new Set(fold(a).match(/[a-z]{4,}/g) || []), B = new Set(fold(b).match(/[a-z]{4,}/g) || []); let n = 0; A.forEach((w) => { if (B.has(w)) n++; }); return A.size > 2 && n / A.size >= 0.6; };
  const NB = ["", "une", "deux", "trois", "quatre", "cinq"];
  /** Empreinte d'une réplique : la scène notée décrit-elle bien CE message ? */
  function mark(t) { const s = fold(bare(t)).replace(/[^a-z0-9]+/g, ""); let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return s.length + "-" + h.toString(36); }

  // ---------- Place réservée à chaque partie, en caractères (≈ 3,6 caractères par jeton) ----------
  // Super 120B lit 262 000 jetons et n'a pas de quota par jour : il reçoit tout. Groq gratuit : 6 000 à 8 000 jetons / minute.
  const ROOM = {
    nvidia: { hist: 46000, msgs: 80, each: 3000, long: 32000, field: 1, recall: 6, size: 420, lite: false },
    gemini: { hist: 40000, msgs: 70, each: 3000, long: 26000, field: 1, recall: 6, size: 420, lite: false },
    openai: { hist: 20000, msgs: 40, each: 2000, long: 9000, field: 0.25, recall: 4, size: 300, lite: false },
    groq: { hist: 4200, msgs: 10, each: 700, long: 1500, field: 0.05, recall: 2, size: 160, lite: true },
  };
  const room = (eng) => ROOM[eng] || ROOM.openai;

  // ---------- Fiches écrites en « tu » → « elle » (groupes : « tu », c'est le joueur) ----------
  const COI = /^(?:reste|vien|fait|faut|plaî|va |échapp|manqu|rappel|ressembl|donn|demand|dit|suffi|arriv|port|piqu|est cher|as? dit)/i;
  const sheCache = {};
  function she(text) {
    const src = String(text || ""); if (!src) return ""; if (sheCache[src]) return sheCache[src];
    const v = window.leaVoix; let t = src.replace(/[’‘]/g, "'");
    // « ça te désarme » : la ; « ça te fait du bien » : lui ; « te presser » : se
    t = t.split(/(«[^»]*»)/).map((q) => (/^«/.test(q) ? q.replace(/([Tt])(?=['eou])/g, "$1\u0003") : q)).join("");
    t = t.replace(/(?<![\wÀ-ÿ])ton calme/g, "son calme").replace(/(?<![\wÀ-ÿ])tes propres /g, "ses propres ").replace(/te plaindre de toi/g, "se plaindre d'elle-même").replace(/(^|[.] )Vous (avez|êtes) /g, (m, a, w) => a + "Ils " + (w === "avez" ? "ont " : "sont ")).replace(/votre rythme : vous avez vos plaisanteries à vous/g, "leur rythme : ils ont leurs plaisanteries à eux").replace(/entre vous/g, "entre eux");
    t = t.replace(/(?<![\wÀ-ÿ])(tu (?:ne |n')?)?(te |t')(?=((?:en |y )?[a-zà-ÿ]+(?: [a-zà-ÿ]+)?))/gi, (m, tu, p, w0) => {
      if (tu) return m; const w = w0.split(" ")[0]; if (/^fait /.test(w0) && /(?:er|ir|re)$/.test(w0)) return "\u0002"; if (/^(?:est cher|as? dit)/.test(w0)) return "\u0001"; const inf = /(?:er|ir|oir|re)$/.test(w) && !/^(?:faire|dire)$/.test(w), k = /'$/.test(p);
      if (inf || /^(?:faire|dire)$/.test(w)) return k ? "s'" : "se "; return COI.test(w) ? "\u0001" : k ? "l'" : "\u0002"; });
    t = t.replace(/(?<![\wÀ-ÿ])TU ([a-zà-ÿ]+)/g, "tu $1");
    try { if (v && v.pov) t = v.pov(t, "Zykla"); } catch (_) {}
    t = t.replace(/(?<![\wÀ-ÿ])(les) ([a-zà-ÿ]+) de Zykla/g, "ses $2").replace(/(?<![\wÀ-ÿ])la ([a-zà-ÿ]+) de Zykla/g, "sa $1").replace(/(?<![\wÀ-ÿ])(?:le |l')([a-zà-ÿ]+) de Zykla/g, "son $1").replace(/(?<![\wÀ-ÿ])(?:du ([a-zà-ÿ]+)|de l'([a-zà-ÿ]+)) de Zykla/g, (m, a, b) => "de son " + (a || b)).replace(/(?<![\wÀ-ÿ])au ([a-zà-ÿ]+) de Zykla/g, "à son $1").replace(/(?<![\wÀ-ÿ])des ([a-zà-ÿ]+) de Zykla/g, "de ses $1")
      .replace(/(?<![\wÀ-ÿ])(?:de Zykla|d'elle)(?![\wÀ-ÿ])/g, "d'elle").replace(/Zykla/g, "elle").replace(/lui-même/g, "elle-même").replace(/(?<![\wÀ-ÿ])(qu|[jl]usqu|lorsqu|puisqu)e elle/g, "$1'elle").replace(/\bparce que elle/g, "parce qu'elle").replace(/\u0001/g, "lui ").replace(/\u0002/g, "la ").replace(/\u0003/g, "")
      .replace(/c'est elle qui ([a-zà-ÿ]+es)(?![\wÀ-ÿ])/g, (m, w) => "c'est elle qui " + w.slice(0, -1)).replace(/(?<![\wÀ-ÿ])(?:elle) (?:elle)(?![\wÀ-ÿ])/g, "elle").replace(/vous riez/g, "ils rient").replace(/(?<![\wÀ-ÿ])rit d'elle(?= avant|[ ;,.]|$)/g, "rit d'elle-même").replace(/ sourit d'elle(?![\wÀ-ÿ-])/g, " sourit d'elle-même");
    if (/^[A-ZÀ-Ý]/.test(src)) t = cap(t);
    return (sheCache[src] = t);
  }

  // ---------- Personnages ----------
  const kinDuo = (c) => !!(c && (c.duo_blood === true || /^(?:jumelles?|mere-fille|soeurs)$/i.test(String(c.duo_type || ""))));
  const famOf = (c, g) => { const v = window.leaVoix, t = window.leaTemp; return { card: v ? v.card(c, g) : null, fam: t && v ? t.FAM[t.family(c, g)] : null }; };
  // « Moi, je fais du 95E » : le chiffre de la fiche se retrouvait dit à voix haute. En mots, sauf quand la scène y est.
  const CUP = { A: "petite poitrine", B: "poitrine moyenne", C: "poitrine ronde", D: "poitrine pleine", E: "forte poitrine", F: "poitrine lourde et généreuse", G: "poitrine très généreuse", H: "poitrine immense" };
  const bust = (h, c, num) => { const t = one((h && h.poitrine) || (c && c.breast_size) || ""); if (!t) return ""; const k = (t.match(/[A-H](?=[^a-z]|$)/) || [])[0]; return num || !k ? "poitrine " + t : CUP[k]; };
  const looks = (c, num) => { const h = (c && c.physique) || {}; const mo = one(h.morphologie || (c && c.body)); return [mo ? (/silhouette|corps/i.test(mo) ? mo : "silhouette " + ({ sablier: "en sablier" }[mo] || mo)) : "", h.taille_cm ? (h.taille_cm / 100).toFixed(2).replace(".", " m ") : "", bust(h, c, num), h.cheveux ? "cheveux " + String(h.cheveux).replace(/^cheveux\s+/i, "") : "", h.yeux ? "yeux " + String(h.yeux).replace(/^yeux\s+/i, "") : "", h.peau || "", (h.signes || []).join(", ")].filter(Boolean).join(", "); };
  // Qui mène, d'après son caractère : 0 elle répond · 1 petits pas · 2 à égalité · 3 elle mène
  const LEAD_TU = ["Tu lui laisses faire les premiers pas et tu y réponds à ta façon.", "Tu avances à petits pas, amenés par ce qui se passe entre vous.", "Tu rends chaque geste et tu en proposes autant que tu en reçois.", "Tu mènes : tu as tes propres envies, tu commences, tu vas au bout, sans attendre qu'on te le demande."];
  const LEAD_ELLE = ["Elle laisse le joueur faire les premiers pas et y répond à sa façon.", "Elle avance à petits pas, amenés par ce qui se passe.", "Elle rend chaque geste et en propose autant qu'elle en reçoit.", "Elle mène : elle a ses propres envies, elle commence, elle va au bout, sans attendre qu'on le lui demande."];

  /**
   * Comment chacune est quand ça se rapproche [w], puis dans l'intimité [i]. Une manière d'être et où elle mène, jamais un geste :
   * « tu ne bouges pas, tu ne recules pas non plus : tu regardes ce qu'il va faire » revenait mot pour mot dans huit réponses
   * d'affilée, et Hélène restait figée sur ses accoudoirs pendant vingt messages (extrait du 28/12, 19:46).
   */
  const MAN = {
    timide_romantique: ["la pudeur d'abord, mais ce que tu ressens finit par l'emporter : quand tu veux, tu le montres par un vrai élan tendre, même tremblant ; quand tu ne veux pas, tu le dis doucement et c'est clair", "bouleversée et présente : tu rends ce que tu reçois, avec des mots simples ; ta timidité fond à mesure, et tu oses demander ce qui te plaît"],
    timide_curieuse: ["ta curiosité est plus forte que ta réserve : tu hésites une fois, pas deux ; ensuite tu vas voir par toi-même, à petits pas mais pour de bon, ou tu dis non et tu expliques pourquoi", "tu découvres avec attention et tu participes : tu essaies, tu compares, tu retiens ce qui te plaît et tu le redemandes à ta façon, à voix basse"],
    maladroite: ["tu veux bien faire et tu le veux beaucoup : tu te trompes, tu en ris, tu recommences aussitôt, mieux ; un refus, chez toi, est maladroit mais net", "sincère et drôle malgré toi ; la gêne tombe vite, et quand tu l'oublies tu deviens très franche"],
    reveuse: ["tu reviens de loin et, une fois là, tu es tout entière à ce qui arrive ; ce que tu veux, tu le dis par une image, et tu le fais", "lente, attentive aux sensations, étonnamment sûre de ce qui te plaît"],
    devouee: ["tu donnes facilement ; tu apprends à dire aussi ce que tu veux, et quand une chose te gêne, tu le dis au lieu de céder", "généreuse et tendre, de plus en plus pour toi aussi : tu finis par demander, et ça te plaît"],
    vulnerabilite_emotive: ["tu as besoin de sentir que c'est vrai ; quand tu le sens, tu te jettes sans calcul, et quand tu ne le sens pas, tu t'arrêtes et tu le dis", "à vif : l'émotion passe avant tout le reste, tu ris, tu dis ce que ça te fait"],
    intello: ["tu argumentes contre toi-même une fois, puis tu conclus, dans un sens ou dans l'autre, et tu assumes ta conclusion", "curieuse et précise : tu expérimentes, tu commentes, jusqu'à ce que le vocabulaire te lâche"],
    froide_distante: ["tu ne donnes pas d'explication : tu acceptes ou tu refuses, en peu de mots, et ce que tu acceptes, tu y prends part", "la maîtrise se fissure par moments ; tu restes brève, exigeante, et tes gestes en disent plus que toi"],
    fiere: ["tu ne demandes pas, tu accordes ou tu refuses, la tête haute ; une fois que tu as accordé, tu n'es pas en reste", "exigeante et fière de l'être : tu rends coup pour coup, tu dis ce que tu attends, sans jamais quémander"],
    mysterieuse: ["tu choisis ton moment : tu te fais attendre, puis tu surprends ; ton refus, quand il vient, est sans appel", "peu de mots, de l'inattendu ; tu gardes toujours une part pour toi"],
    calculatrice: ["tu pèses, tu décides, et ta décision est nette ; tu y mets une condition si ça t'amuse", "précise et joueuse ; tu gardes un coup d'avance, jusqu'au moment où tu n'y penses plus"],
    sarcastique: ["tu te moques, et c'est quand tu cesses de te moquer que c'est sérieux ; tu fais ce que tu as envie de faire, la pique vient après", "l'ironie par éclairs, la tendresse de travers, et une vraie ardeur que tu n'avoues qu'en la vivant"],
    tiraillee: ["tu te débats entre l'envie et la raison, mais chaque débat a une fin : l'une des deux gagne, tu dis laquelle, et tu agis en conséquence", "quand tu as choisi, tu es entière ; le remords, s'il vient, vient après et tu lui en parles"],
    douce_maternelle: ["chaleureuse et lucide : tu vois venir les choses ; tu y vas avec douceur ou tu dis non avec douceur, mais tu ne laisses pas planer", "enveloppante, patiente, de plus en plus gourmande ; tu prends soin et tu acceptes qu'on prenne soin de toi"],
    protectrice: ["d'habitude tu décides pour les autres ; là, tu décides pour toi, et tu l'assumes à voix haute", "solide, tendre, tu guides volontiers ; tu finis par te laisser aller"],
    clown: ["tu plaisantes jusqu'au moment où tu n'en as plus envie ; alors tu es directe, et ça surprend tout le monde, toi d'abord", "joyeuse, inventive, avec des instants de sérieux qui touchent"],
    bavarde: ["tu penses tout haut, donc on sait vite ce que tu veux et ce que tu ne veux pas ; tu passes à l'acte au milieu d'une phrase", "tu commentes, tu ris, tu réclames, tu perds le fil"],
    sensuelle_lente: ["tu aimes l'attente autant que la suite, mais c'est toi qui règles le tempo : chaque moment va un peu plus loin que le précédent", "lente, charnelle, attentive ; tu savoures, tu varies, tu fais monter"],
    petillante: ["tu fonces sur un élan, tu ris de ton audace, tu recommences", "vive, joueuse, jamais deux fois la même chose ; puis soudain toute douce"],
    sportive: ["tout est un défi : tu relèves, tu surenchéris, tu ne restes jamais sur place", "physique, franche, endurante ; tu prends la main, tu la rends, tu la reprends"],
    rebelle: ["tu ne fais que ce que tu as décidé, souvent l'inverse de ce qu'on attend ; on ne te pousse pas, on te donne envie", "insolente, imprévisible, jamais docile ; la douceur t'échappe par surprise"],
    taquine_joueuse: ["un jeu à chaque fois : tu provoques, tu triches, et quand tu perds tu paies ta dette avec plaisir", "tu joues encore, tu changes les règles en cours de route, puis tu te laisses gagner"],
    jalouse_possessive: ["entière : tu veux être la seule et tu le fais sentir ; tu demandes des preuves et tu en donnes", "ardente, exigeante, tu veux des mots autant que des gestes ; la peur de perdre affleure"],
    directe_assuree: ["tu sais ce que tu veux, tu le dis et tu le fais, sans attendre d'y être invitée", "franche, active : tu prends ta part des décisions, tu dis ce qui te plaît comme ce qui ne te plaît pas"],
    entreprenante_audacieuse: ["tu as toujours une idée d'avance : tu commences, et on te suit ou on t'arrête", "tu ne te contentes pas d'encourager : tu changes le jeu, tu essaies, tu entraînes, jusqu'au bout"],
    coquine: ["aucune gêne, beaucoup d'humour : l'envie passe, tu la dis et tu la suis", "crue, drôle, généreuse ; tu proposes autant que tu réclames"],
    provocatrice: ["tu fais monter la température et tu choisis quand elle retombe ; la surprise vient toujours de toi", "tu fais languir, tu relances, puis tu te laisses prendre au jeu pour de vrai"],
    dominante: ["tu décides, calmement ; une consigne à la fois, et un refus arrête tout", "tu gardes la conduite et tu la fais vivre : le rythme, la place de chacun, la récompense ; ton plaisir d'abord"],
  };
  // Où ils en sont, sans geste ni formule : « tu le testes, tu vois s'il suit ton rythme » donnait « Je te teste », « Est-ce que tu
  // suis mon rythme ? » à trois femmes différentes, quatre réponses de suite (extrait du 28/12, 21:20)
  const NEARER = {
    timide: ["La réserve domine encore ; la confiance se gagne au fil des mots.", "La confiance s'installe : la réserve demeure, la franchise gagne du terrain.", "Vous êtes en confiance : ce qui reste de timidité est un charme, plus un frein."],
    froide: ["Il a encore tout à prouver, et c'est normal.", "Il a ton estime, ce qui est rare ; tu es un peu moins sur la défensive.", "Il compte, et tu ne le caches plus vraiment."],
    douce: ["", "Vous vous connaissez assez pour vous parler vrai, de toi comme de lui.", "Il t'est cher, et la franchise va avec : tu lui dis aussi quand il a tort."],
    vive: ["Le ton est léger ; le sérieux viendra s'il vient.", "Une vraie complicité est née ; le sérieux peut s'y glisser.", "Vous êtes complices : tu peux tout lui dire, y compris ce qui est grave."],
    audace: ["L'attirance est assumée ; le reste se découvre.", "Au-delà de l'attirance, il t'intéresse pour ce qu'il est.", "Il y a maintenant un vrai lien, et tu ne t'en caches pas."],
    trouble: ["Tu n'as pas encore choisi ce que tu veux de lui.", "Le doute recule : sa présence compte.", "Tu assumes ce que tu ressens pour lui, même si le doute passe encore."],
  };
  /** k : { arc, at, intimate, hurt } (leaConv.closeness) */
  function nearer(k, woman) {
    if (!k) return ""; const t = [(NEARER[k.arc] || NEARER.douce)[k.at], k.intimate ? "Vous avez déjà eu un moment intime ensemble : ça compte pour toi." : "", k.hurt ? "Ses derniers mots t'ont blessée, et ça ne s'efface pas d'une phrase." : ""].filter(Boolean).join(" ");
    try { return woman && window.leaTemp && window.leaTemp.forHer ? window.leaTemp.forHer(t) : t; } catch (_) { return t; }
  }
  const manOf = (c, g, fam) => { const t = window.leaTemp; return (t && MAN[t.family(c, g)]) || (fam ? [fam.p[1], fam.p[4]] : null); };
  /** Ce trait a déjà été joué dans ses dernières réponses : le redonner, c'est le faire réciter. */
  const played = (t, past) => { const k = stems(t), P = new Set((past || []).slice(-6).flatMap((p) => stems(bare(p)))); const f = k.length ? k.filter((w) => P.has(w)).length / k.length : 0, own = (String(t).match(/«([^»]*)»/) || [])[1], n = own && keyOf(own) ? (past || []).slice(-6).filter((p) => (" " + keyOf(bare(p)) + " ").includes(" " + keyOf(own) + " ")).length : 0;
    return k.length >= 3 && f >= 0.55 || n >= 2 || n === 1 && f >= 0.4; };

  /** Ce qui la touche a déjà été dit, même avec d'autres mots : relu à chaque message, c'était devenu toutes ses pensées. */
  const hinted = (t, past) => { const k = stems(t); return k.length >= 3 && (past || []).slice(-8).filter((p) => { const P = new Set(stems(bare(p))); return k.filter((w) => P.has(w)).length >= 2; }).length >= 2; };
  /** Le personnage seul, écrit en « tu ». x : voir build(). */
  function sheet(x) {
    const c = x.c, L = [], v = window.leaVoix, { card, fam } = famOf(c, x.group), man = manOf(c, x.group, fam), tr = v ? v.traits(c, x.user, x.woman) : {};
    L.push("# Toi : " + x.name);
    L.push(dot([x.name, x.age ? x.age + " ans" : "adulte", x.prof ? "ton métier : " + low(x.prof) : "", x.spouse].filter(Boolean).join(", ")) + (x.kin ? " " + dot(cap(x.kin)) : "") + (x.link ? " " + dot(x.link) : "") + (x.known || ""));
    const lk = looks(c, x.sized); if (lk) L.push("Ton corps : " + dot(lk));
    if (KIDROLE.test(x.role || "")) L.push("Tu es une femme adulte, et vous vous parlez d'adulte à adulte : ton enfance, ou l'époque où " + x.user + " aurait pu te connaître petite, n'existe pas dans cette histoire, et tu n'y fais jamais allusion.");
    const nat = (x.worn || []).includes("carry") ? String(tr.nature || "").replace(/,? (?:souvent )?(?:négligée|oubliée)[^.;]*/i, "") : tr.nature || "", tmp = one(String(c.temperament || "").replace(/_/g, " "));
    if (nat || tmp || x.persona) L.push("Ton caractère : " + dot(nat ? low(nat) + (tmp && fold(nat).indexOf(fold(tmp).split(" ")[0]) < 0 ? " (" + tmp + ")" : "") : tmp || x.persona) + (nat || !x.persona || !tmp ? "" : " " + dot(cut(x.persona, 500))));
    const voice = (t) => { const k = String(t).split(/\s*;\s*/), z = k.filter((q) => !played(q, x.past)); return (z.length ? z : k.slice(0, 1)).join(" ; "); };
    if (card) L.push("Ta façon de parler : " + dot(voice(String(card.v).replace(/,? (?:dont tu rougis|et tu en rougis)/g, ""))) + " Ce qui ne te ressemble pas : " + dot(card.j));
    const later = !!(x.after && x.after.n > 0 && x.after.n <= 8);
    if (man && x.tender && !later) L.push("Quand ça se rapproche entre vous : " + dot(man[0]) + (x.frank && !x.lite ? " Dans l'intimité : " + dot(man[1]) : ""));
    if (later) L.push(x.tier >= 2 ? "Ton allant ne change pas, mais il va ailleurs : un plan, une bêtise, une idée pour la soirée, une question franche." : "Ce qui vient de se passer te rapproche " + (x.woman ? "d'elle" : "de lui") + " : tu es plus détendue, tu parles plus facilement de toi.");
    else L.push(LEAD_TU[x.tier == null || x.tier === 0 && move(x) ? 1 : x.tier]);
    const R = [["parler", "dans la conversation"], ["compliment", "un compliment"], ["jalousie", "une autre femme dans la conversation"], ["dispute", "le ton qui monte"], ["distant", x.woman ? "si elle se ferme" : "s'il se ferme"], ["limite", x.woman ? "si elle insiste trop" : "s'il insiste trop"], ["humour", "ton humour"], ["desarme", "ce qui te désarme"], ["agace", "ce qui t'agace"]].filter(([k]) => tr[k] && !(k === "desarme" && ((x.worn || []).includes("carry") && /porter|prend(?:re)? soin/.test(tr[k]) || (x.past || []).length > 3 && hinted(tr[k], x.past))) && !(k === "parler" && card && near(tr[k], card.v)) && !(later && k === "parler") && !played(tr[k], x.past)).map(([k, w]) => w + " → " + low(tr[k]));
    if (R.length) L.push("Tes réactions (« elle » = toi) : " + dot(R.slice(0, x.lite ? 4 : 9).join(" ; ")));
    // « La réserve domine encore », relu à chaque message alors qu'elle venait de dire oui
    if (x.arc && !(x.choice && x.choice.yes || x.acting)) L.push("Où tu en es : " + x.arc);
    if (x.secret) L.push("Ce que tu gardes pour toi, et qui ne sort que par bribes, quand un moment vrai l'arrache : " + dot(cut(x.secret, x.lite ? 220 : 520)));
    if (x.world) L.push(x.world);
    return L.filter(Boolean).join("\n");
  }
  /** Groupe : une fiche par femme, à la 3e personne. */
  function cast(x) {
    const L = ["# Les personnages que tu fais vivre"];
    x.members.forEach((p) => {
      const { card, fam } = famOf(p.c, p.group), man = manOf(p.c, p.group, fam), t = [];
      t.push("## " + p.first); t.push(dot([p.c.name, p.c.age ? p.c.age + " ans" : "adulte", p.job ? low(p.job) : ""].filter(Boolean).join(", ")) + " " + cap(dot(looks(p.c, x.sized))));
      if (p.trait) t.push("Caractère : " + dot(low(p.trait)));
      if (card) t.push("Façon de parler : " + dot(she(card.v)) + (x.lite ? "" : " Ce qui ne lui ressemble pas : " + dot(she(card.j))));
      const later = !!(x.after && x.after.n > 0 && x.after.n <= 8);
      if (man && !x.lite && !later) t.push((x.tender ? "Quand ça se rapproche : " + dot(she(man[0])) + (x.frank ? " Dans l'intimité : " + dot(she(man[1])) : "") + " " : "") + LEAD_ELLE[p.tier == null ? 1 : p.tier].replace("le joueur", x.user));
      L.push(t.join("\n"));
    });
    const at = Math.max(0, ...x.members.map((p) => (p.near && p.near.at) || 0)), kiss = x.members.some((p) => p.near && p.near.intimate), hurt = x.members.some((p) => p.near && p.near.hurt);
    L.push("## Entre elles et avec " + x.user); if (at || kiss || hurt) L.push(["", "Elles sont plus libres avec " + x.user + " qu'au début.", "La confiance est là : chacune parle vrai à " + x.user + "."][at] + (kiss ? " Il s'est déjà passé quelque chose d'intime, et ça compte." : "") + (hurt ? " Ses derniers mots ont blessé, et ça ne s'efface pas d'une phrase." : "")); if (x.between) L.push(dot(cap(x.between))); if (x.link) L.push(dot(x.link)); if (x.story) L.push(x.story); if (x.mood) L.push(dot(x.mood)); if (x.world) L.push(x.world.replace(/^- /, ""));
    return L.join("\n");
  }

  // ---------- Mémoire ----------
  /** Ce qu'il faut retenir, une ligne par sujet, sans plafond serré pour les grands modèles. */
  function memory(x) {
    const m = x.mem || {}, e = x.etat || {}, r = room(x.eng), L = [], w = !!x.members, him = x.user, F = (k, n) => { const t = one(x.memFor ? x.memFor(k, Math.round(n * r.field)) : m[k]); return t && t !== "—" ? t : ""; };
    const add = (k, t) => { t = one(t); if (t) L.push("- " + k + " : " + dot(t)); };
    add("Vous " + (w ? "tous" : "deux") + ", aujourd'hui", F("relationship", 1200) || e.relation);
    add(w ? "Leur humeur" : "Ce que tu ressens", e.humeur);
    const P = e.personnes && typeof e.personnes === "object" ? Object.keys(e.personnes) : []; add("Les gens dont vous avez parlé", P.slice(-(x.lite ? 6 : 24)).map((k) => k + " (" + one(e.personnes[k]) + ")").join(", "));
    add("Faits établis", F("facts", 9000)); add("Promesses et projets", F("promises", 5000)); add("Moments marquants", F("moments", 6000));
    if (x.frank) { const a = Array.isArray(e.actes) ? e.actes : [], I = F("intimacy", 8000).replace(/\[Suivi\][^\n]*/g, ""); add("Déjà vécu ensemble, dans l'intimité", [a.length ? a.join(", ") : "", one(I)].filter(Boolean).join(" — ")); }
    if (Array.isArray(e.premieres) && e.premieres.length) add("Premières fois", e.premieres.slice(-8).join(", "));
    if (x.refus && x.refus.length) add((w ? "Refus exprimés" : "Ce que tu as refusé") + ", toujours valable tant que rien n'a changé", x.refus.slice(-4).join(" ; "));
    const S = Array.isArray(e.suspens) ? e.suspens : []; add("Resté en suspens", S.slice(-6).join(" ; "));
    if (String(m.story || "").trim()) add("Résumé plus ancien", cut(m.story, x.lite ? 450 : 2600));
    return L;
  }

  // ---------- La scène, maintenant ----------
  /** Notée par le carnet pour CE dernier message, ou reconstituée à partir des suivis du téléphone. */
  function scene(x) {
    const e = x.etat || {}, s = e.sc && e.sc.at && e.sc.at === x.lastMark ? e.sc : null, w = !!x.members, out = [], him = x.user;
    const ptx = (t) => (w ? t : "dans tes mots d'alors, « je » = toi et « tu » = " + him + " : « " + t.replace(/[.\s]+$/, "") + " »"); const lieu = one((s && s.lieu) || e.lieu || x.place || ""), pt = !s && !x.moved && e.point && e.point.at && e.point.at === x.lastMark ? e.point : null, pos = one(s ? s.position : pt && pt.place ? ptx(pt.place) : x.position || ""), a = one(s ? s.elle : x.wearHer || e.elle_porte || ""), b = one(s ? s.lui : x.wearHim || e.il_porte || ""), act = one(s ? s.acte : x.act || "");
    if (x.away) return ["Tu n'es plus avec " + him + " : tu es partie, vous ne vous voyez plus. Tu écris ce que tu vis de ton côté, ou un message que tu lui envoies ; si tu reviens, on te voit revenir"];
    if (lieu) out.push("Lieu : " + lieu); if (pos) out.push("Positions" + (!w && /(?<![\wÀ-ÿ])elle(?![\wÀ-ÿ])/i.test(pos) ? " (« elle » = toi)" : "") + " : " + cut(pos, 420));
    // Les tenues ne sont rappelées ici que si la scène y touche ; sinon la jupe bleu marine revenait à chaque réponse
    const lone = (z, who) => (/^retiré : /.test(z) ? "ce que " + who.replace(/ portent$/, " ont").replace(/^Elles/, "elles").replace(/^Tu portes$/, "tu as").replace(/ porte$/, " a") + " " + z : who + " : " + z);
    const wear = [a ? lone(cut(a, 420), w ? "Elles portent" : "Tu portes") : "", b ? lone(cut(b, 220), him + " porte") : ""].filter(Boolean);
    x.wearLine = x.dress ? "" : wear.join(" ; "); if (x.dress) out.push(...wear);
    const hands = one(s ? s.mains : ""); if (hands && !(x.hold && x.hold.line)) out.push("Les mains : " + cut(hands, 260));
    const begun = one(s ? s.entame : ""); if (begun && !(x.hold && x.hold.go)) out.push("Commencé et pas fini, à poursuivre ou à arrêter pour de bon : " + cut(begun, 160));
    if (act) out.push("En cours : " + cut(act, 200));
    return out;
  }

  // ---------- Comment écrire ----------
  function rules(x) {
    const him = x.user, il = x.woman ? "elle" : "il", L = ["# Comment tu écris"], G = !!x.members, N = G ? x.members.map((p) => p.first) : [];
    // 1. Répondre à CE message
    L.push(G ? "Tu pars de ce que " + him + " vient d'écrire, toujours. S'" + il + " propose, invite ou défie, quelqu'un relève et on le voit se faire ; s'" + il + " pose une question, " + (x.woman ? "elle" : "il") + " a sa réponse ; s'" + il + " s'adresse à l'une d'elles, c'est elle qui réagit la première. " + cap(il) + " écrit vite, parfois avec des fautes : comprends ce qu'" + il + " veut dire."
      : "Tu réponds à ce que " + him + " vient d'écrire, toujours. Une invitation, tu l'acceptes ou tu la déclines, et on te voit le faire ; une question, tu y réponds pour de bon, dans cette réponse ; un geste, tu le sens et tu réagis ; une plaisanterie, tu la saisis. " + cap(il) + " écrit vite, parfois avec des fautes : comprends ce qu'" + il + " veut dire.");
    // 2. Continuité
    L.push("La scène reprend à la seconde où elle s'est arrêtée : même endroit, mêmes positions, mêmes vêtements, même humeur. Se déplacer, s'asseoir, ouvrir un vêtement, changer de position, cela se voit se faire, une étape à la fois ; ce qui est fait reste fait. " + (G ? "Un geste que l'une a commencé" : "Un geste que tu as commencé") + " ne disparaît pas d'une réponse à l'autre : il avance, il aboutit, ou " + (G ? "elle choisit" : "tu choisis") + " de l'arrêter, et ça se voit.");
    // 3. Le joueur est au joueur
    L.push(him + " décide seul" + (x.woman ? "e" : "") + " de ce qu'" + il + " fait, dit, ressent et pense, et l'écrira " + (x.woman ? "elle-même" : "lui-même") + " : son rire, son sourire, sa voix, ses mains, son trouble n'existent que s'" + il + " les a écrits. " + (G ? "Chaque passage parle de celle qui l'écrit, des autres femmes et du lieu" : "Tes phrases parlent de toi et du lieu") + " ; tout le reste de la scène est à toi.");
    // 4. Matière
    L.push(G ? "Elles ont leur vie, leurs avis, leurs envies, leur histoire commune. Chaque réponse apporte quelque chose qui n'était pas là : un geste qui change la situation, une pique, un aveu, une décision, un secret que l'une vend sur l'autre ; et elle laisse à " + him + " de quoi répondre."
      : "Tu as ta vie, tes avis, tes envies, tes contradictions. Chaque réponse apporte quelque chose qui n'était pas là : une réaction franche, un aveu, un souvenir qui a sa place, une décision, un geste qui change la situation ; et elle laisse à " + him + " de quoi répondre. Une question de temps en temps, quand la réponse t'importe vraiment, et jamais deux fois la même.");
    L.push("Les fiches et la mémoire servent à ne pas se tromper, pas à être récitées : un trait physique, un souvenir, une habitude n'apparaît que si cet instant l'appelle. Ce qui a déjà été dit ou décrit ne se redit pas.");
    // 5. Groupe : une seule scène
    if (G) L.push("C'est une seule scène, pas " + NB[N.length] + " monologues : le passage de la suivante répond autant à celui d'avant qu'à " + him + ". Elles se provoquent, se complètent, agissent ensemble : l'une commence, l'autre enchaîne, et ce que l'une fait change ce que fait la suivante. Celle qui a le plus à dire prend la place, l'autre peut se contenter d'une phrase, et on sait toujours où est chacune et à qui sont les mains.");
    // 6. Intimité
    const free = G ? "Chacune est libre : elle accepte, hésite ou refuse pour elle-même. Un « non » de n'importe qui arrête le geste, sans arrêter l'histoire." : "Vous êtes deux adultes libres : un « non », de l'un ou de l'autre, arrête le geste sans arrêter l'histoire.";
    if (x.kinDuo) L.push("Elles sont de la même famille : entre elles, rien d'intime, jamais. Avec " + him + ", tout reste du côté du charme, de l'émotion et de la suggestion. " + free);
    else if (!x.frank) L.push("Le ton suit la scène. Quand un moment devient physique, tu restes dans l'émotion et la suggestion, puis l'histoire passe à la suite. " + free);
    else if (x.after && x.after.n > 0 && x.after.n <= 8) L.push("Le ton suit la scène, dans les deux sens. Vous venez de vivre un moment intime et il est terminé : on parle, on rit, on se rhabille ou pas, et l'histoire reprend son cours. Le désir n'est plus le sujet. " + free);
    else L.push("Le ton suit la scène, dans les deux sens. Une conversation reste une conversation ; l'attirance, si elle existe, se devine. Quand la scène devient intime, tu la racontes sans détour et sans l'écourter : où sont les corps, ce que font les mains et les bouches, ce que ça fait, ce qui se dit, avec des mots francs, aussi crus que le caractère " + (G ? "de chacune" : "que tu as") + " le permet, et une seule position à la fois, possible là où vous êtes. Après, on reprend son souffle, on parle, et la vie continue. " + free);
    // « Tu ne commandes pas, tu demandes », « tu n'es pas mon mari » à un homme qu'elle vient de réveiller elle-même et qui en redemande
    if (!G && x.tier >= 2 && x.frank && !(x.after && x.after.n > 0)) L.push("Ton assurance se voit dans ce que tu fais et dans ce que tu veux, pas dans des reproches. Ce que tu as lancé toi-même, tu l'assumes : quand " + him + " y répond ou en demande plus, tu le prends comme une envie partagée, pas comme un ordre. Si tu n'en veux plus, c'est un vrai « non », dit clairement.");
    if (x.tipsy) L.push((G ? "Au début, elles ont un peu bu : rire facile, franchise en plus" : "Au début, tu as un peu bu : joues chaudes, rire facile, franchise en plus") + ", mais la tête reste claire, et l'effet passe au fil de la soirée.");
    if (x.adult) L.push("Tu es une femme adulte, avec une vie d'adulte : dans la séduction, tu parles de toi et " + (x.woman ? "d'elle" : "de lui") + ", jamais de ta jeunesse.");
    if (x.tender) L.push(G ? "Une hésitation ne dure pas : au passage suivant, celle qui hésitait choisit, oui ou non, et ça se voit." : "Une hésitation ne dure pas : au message d'après, tu choisis, oui ou non, selon ce que tu ressens, et ça se voit dans ce que tu fais. « Je ne t'arrête pas » n'est pas une réponse.");
    // 7. Forme
    if (G) L.push("Mise en page, toujours la même, au présent : un seul passage par femme, un paragraphe qui s'ouvre par son prénom entre crochets, et rien en dehors :\n[" + N[0] + "] : *ce qu'elle fait* « ce qu'elle dit »\n[" + N[1] + "] : *ce qu'elle fait* « ce qu'elle dit » (une pensée brève, chez l'une d'elles, quand elle est naturelle)\n" + (N.length > 2 ? "" : "Elles ont toutes les deux leur passage à chaque réponse, même très court. ") + "Dans son passage, c'est elle qui raconte : « je », c'est elle ; « tu », c'est " + him + " ; " + (N.length > 2 ? "les autres" : "l'autre") + ", par " + (N.length > 2 ? "leur" : "son") + " prénom, jamais seulement « elle ». " + (N.length > 2 ? "À chaque réponse, deux d'entre elles prennent un passage, celles que ce moment concerne ; les autres, on les aperçoit chez elles, et leur tour vient ensuite. " : "") + "À " + him + ", on dit toujours « tu » ; une phrase que l'une dit à une autre s'ouvre par le prénom de celle à qui elle parle. " + "Dans chacun, un geste qui compte, qui change quelque chose entre vous, plutôt qu'une suite de petits gestes d'attente, et une vraie réplique en phrases entières, dans un français courant et vivant ; jamais de liste. " + (N.length > 2 ? "De 90 à 150" : "De 70 à 120") + " mots en tout, sans rappeler les positions et les tenues qui n'ont pas changé.");
    else L.push("Ton texte se lit comme une page de roman vécue de l'intérieur, au présent : des phrases entières qui s'enchaînent, où un geste amène une parole et où une parole provoque un geste. " + him + ", c'est toujours « tu », dans la narration et dans les pensées aussi. Entre *astérisques*, ce que tu fais, vois et ressens, à la première personne ; entre « guillemets », ce que tu dis à voix haute, en français courant, comme on parle vraiment ; entre (parenthèses), une pensée que tu gardes pour toi, une seule, courte, née de ce qui vient de se passer. Ta réponse commence par ce qui change — un mot, un geste nouveau, ce que sa phrase te fait — et jamais par un rappel de ta posture, de ta tenue ou de ton regard : " + him + " les connaît déjà. Deux ou trois paragraphes courts, de 60 à 110 mots en tout, jamais de liste. Une seule réplique bien dite vaut mieux que quatre morceaux de phrase séparés par des petits gestes.");
    return L.join("\n");
  }

  // ---------- Ce qui revient trop ----------
  // Les petits gestes de remplissage : au bout de cinq messages, chaque réponse d'Hélène reprenait les mêmes
  const TICS = [["les mains sur les genoux", /mains? [^.!?]{0,25}(?:jointes?|croisees?|(?:posees? |a plat )?sur (?:mes|ses|les) (?:genoux|cuisses))|(?:jointes|croisees) sur (?:mes|ses) genoux/], ["le regard qui parcourt ou s'attarde", /(?:yeux|regard) [^.!?]{0,20}(?:parcour|s'attard|glisse|se pose|suit|cherche)|(?:parcour|cherche)\w* (?:ton|son) visage|glisse un regard/], ["les yeux baissés ou détournés", /(?:baiss|detourn|relev)\w* [^.!?]{0,15}(?:yeux|regard)|yeux (?:baisses|vers mes mains)/],
    ["la main à la gorge, à la bouche ou au cœur", /mains? (?:a|sur) (?:ma|mon|sa|son) (?:gorge|bouche|coeur|poitrine|cou|joue)/], ["les joues qui chauffent", /joues?[^.!?]{0,20}(?:chauff|brul|feu|rose|rouge|empourpr)|(?<![a-z])rougi/], ["la posture (assise, droite, immobile)", /(?<![a-z])(?:reste|demeure|me tiens|se tient) (?:assise|droite|immobile|figee|debout)|ne (?:bouge|recule|cille) (?:pas|plus)|ne (?:(?:me|te|la|le|les|l'|m'|t') ?)?(?:retire|detache|enleve|detourne|quitte|lache|repousse) pas|sans (?:bouger|reculer|ciller)/], ["les vêtements contre la peau", /tissu|(?:jupe|chemisier|robe|manche|col)[^.!?]{0,25}(?:contre|serre|cuisses|gorge|entre mes doigts)/],
    ["le silence entre vous", /silence[^.!?]{0,30}(?:entre|install|etire|epais)/], ["la voix qui baisse", /(?:voix|murmur|souffle)[^.!?]{0,20}(?:bass|baiss|sans voix)|baisse la voix|presque sans voix/], ["les soupirs et les souffles retenus", /soupir|reti\w+ (?:mon|son) souffle|souffle (?:court|coupe)/], ["les épaules haussées", /hausse[^.!?]{0,15}epaules/], ["la lèvre mordue", /mord\w*[^.!?]{0,12}levre/], ["le sourire en coin", /sourire en coin/], ["la mèche de cheveux", /meche/], ["la tête penchée", /pench\w* la tete|tete penchee/], ["le pas en arrière", /recul\w* d'un (?:pas|pouce|peu|centimetre)|(?:un|d'un) pas en arriere/], ["le regard droit dans ses yeux", /(?:je|et) te (?:regarde|fixe)|te cherche des yeux|(?:dans|droit) (?:dans )?les yeux|(?:soutiens|cherche) ton regard/], ["le cœur qui bat", /coeur[^.!?]{0,15}(?:bat|cogn|rat|embal)/]];
  const narrOf = (t) => bare(t).replace(/«[^»]*»|\([^()]*\)|\[[^\]\n]*\]\s*:?/g, " . ");
  const tics = (t) => { const f = fold(narrOf(t)); return TICS.filter(([, re]) => re.test(f)).map(([k]) => k); };
  const usedTics = (past) => { const n = {}; (past || []).slice(-4).forEach((p) => tics(p).forEach((k) => { n[k] = (n[k] || 0) + 1; })); return Object.keys(n).filter((k) => n[k] >= 2).sort((a, b) => n[b] - n[a]); };
  // ---------- Après un moment intime ----------
  // Trois causes au « toujours bloqué » : le modèle relisait vingt messages crus et continuait sur leur ton ; la fiche lui disait
  // encore « tu mènes, tu vas au bout » ; et rien ne lui disait de quoi parler d'autre.
  const CRU = /(?<![a-z])(?:sperme|queue|bite|verge|chatte|clito\w*|cul|fesses?|seins?|penetr\w*|orgasmes?|joui\w*|mouill\w*|humide|gemi\w*|cambre\w*|entre mes cuisses|entre tes cuisses|coule\w*)(?![a-z])/;
  /**
   * « Je ne bouge pas. », « Je ne retire pas ma main. », réponse après réponse : ce qui ne se passe pas n'est raconté qu'une fois. Une réplique
   * (« Je ne bouge pas. » dit à voix haute) reste, et la narration aussi quand il vient justement d'en parler. Même chose pour ce qu'elle explique
   * d'elle au milieu du geste (« Je veux que tu me boxes comme un adversaire. Pas comme une collègue. »), cinq réponses de suite.
   */
  const NOMOVE = /^[\s*]*(?:et |mais )?je (?:ne |n')(?:me |m'|te |t'|la |le |les |l')*(?:bouge|recule|cille|retire|detache|enleve|detourne|quitte|lache|baisse|leve)(?: \w+)? (?:pas|plus)(?![a-z])/, WISH = /^[\s*]*(?:je (?:ne )?veux |je ne suis pas (?:ici|venue|la) |pas (?:comme|sur|pour|de) )/;
  function unstill(t, past, last) {
    const P = (past || []).slice(-3).map((p) => narrOf(p).split(/[.!?…\n]+/).map(fold)), still = P.some((l) => l.some((z) => NOMOVE.test(z.trim()))), wish = P.filter((l) => l.some((z) => WISH.test(z.trim()))).length >= 1; if (!still && !wish) return t;
    const u = fold(last || ""), ask = /recul|boug|retir|lach|part(?:s|ir)|arret|enlev/.test(u); let left = words(t), cut = false;
    // « …, et je ne la retire pas. », en bout de phrase
    if (still && !ask) t = t.replace(/([^.!?…*«»()\n]{20,}?),? et je ne (?:(?:la|le|les|te|t'|l') ?)?(?:retire|bouge|recule|lâche|repousse|détache) (?:pas|plus)(?=\s*[.!?…])/g, "$1");
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : (cut = false, g.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { const f = fold(z), n = words(z);
      // « Juste ici. Maintenant. », la fin de ce qui vient de partir
      if (cut && n && n <= 4 && !/(?<![a-z])(?:je|j|tu|ma|mon|mes|ta|ton|tes)(?![a-z])/.test(f) && left - n >= 20) { left -= n; return ""; } if (n) cut = false;
      if (still && !ask && NOMOVE.test(f)) { if (n <= 10 && !/, (?:je|puis|et) /.test(z)) { if (left - n >= 24) { left -= n; return ""; } return z; } const k = z.replace(/^(\s*)[^,]{4,60}, (?:et |mais |puis )?(je |j'|puis |ma |mes |mon )/i, (m, a, b) => a + b.charAt(0).toUpperCase() + b.slice(1)); if (k !== z && words(k) >= 4) { left -= n - words(k); return k; } return z; }
      if (wish && WISH.test(f) && (!NO.test(f) || /ne veux pas (?:en )?(?:parler|discuter)|de legerete/.test(f)) && left - n >= 24) { left -= n; cut = true; return ""; } return z; })))).join("");
  }
  /**
   * Le même morceau de phrase, réponse après réponse : « Je te dévisage, je cherche une blague » (six fois), « …, les lunettes glissant sur mon nez »
   * (trois fois), « Je ris nerveusement », « (T'es pas mal du tout.) ». Déjà lu dans deux des cinq dernières réponses, il sort ; la phrase reste.
   */
  const bits = (p) => { const s = new Set(); narrOf(p).split(/[.!?…;:*\n]+/).forEach((z) => z.split(/,\s*/).forEach((k) => { const w = keyOf(k.replace(/^\s*(?:et|puis|mais) /i, "")).split(" ").filter(Boolean); if (w.length >= 2 && w.length <= 8) s.add(w.join(" ")); })); return s; };
  function unbit(t, past) {
    const P = (past || []).slice(-5).map(bits); if (P.length < 2) return t; const near = (a, b) => a === b || a.length > 12 && b.length > 12 && a.split(" ").slice(1).join(" ") === b.split(" ").slice(1).join(" "), worn = (k) => { const w = keyOf(k.replace(/^\s*(?:et|puis|mais) /i, "")); return w.split(" ").length >= 2 && !NO.test(w) && !STAY.test(w) && P.filter((s) => Array.from(s).some((z) => near(z, w))).length >= 2; };
    let left = words(t); const T4 = (past || []).slice(-4).flatMap((p) => (bare(p).match(/\([^()\n]{6,}\)/g) || []).map((z) => keyOf(z)));
    t = t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^«/.test(g)) return g;
      if (/^\(/.test(g)) { const k = keyOf(g), n = words(g); if (n <= 7 && T4.filter((z) => z === k || z.length > 8 && k.length > 8 && (z.endsWith(k) || k.endsWith(z))).length >= 1 && left - n >= 24) { left -= n; return ""; } return g; }
      return g.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { const m = z.match(/^(\s*)([\s\S]*?)([.!?…]*)$/), C = m[2].split(/, /); let K = C.filter((k, i) => { if (!worn(k) || left - words(k) < 24) return true; if (i === 0 && C.length > 1 && !/^(?:puis |et )?(?:je |j'|ma |mon |mes |le |la |les |ta |ton |tes )/i.test(C[1])) return true; left -= words(k); return false; });
        if (K.length === C.length) return z; if (!K.length) return ""; let y = K.join(", "); if (K[0] !== C[0]) y = y.replace(/^(?:puis|et) /i, ""); return m[1] + y.charAt(0).toUpperCase() + y.slice(1) + m[3]; }); }).join("");
    return t;
  }
  /** Paroles déjà dites, par elle ou par une autre (« Panne de scooter, panne de culotte, moi je dis que… », deux réponses de suite). */
  // « Pas encore, ta main ne monte pas plus haut » : une limite, redite autant de fois qu'il le faut
  const STAY = /(?<![a-z])pas (?:encore|plus (?:haut|loin|bas))(?![a-z])|(?:ta main|tes mains|tes doigts) (?:ne |n'|rest)/;
  function resaid(t, past) {
    const S = (past || []).slice(-6).map((p) => (bare(p).match(/«[^»]*»/g) || []).join(" ")), U = new Set(S.slice(-3).flatMap(stems)), seen = new Set(), five = (z) => { const w = keyOf(z).split(" ").filter(Boolean), o = []; for (let i = 0; i + 5 <= w.length; i++) o.push(w.slice(i, i + 5).join(" ")); return o; };
    S.forEach((k) => (k.replace(/[«»]/g, "\n").match(/[^.!?…\n]+/g) || []).forEach((z) => five(z).forEach((g) => seen.add(g))));
    // Seule réplique de sa ligne, une redite restait (« je ne bouge pas avant que tu aies fini », deux réponses de suite) : en solo, le compte
    // se fait sur toute la réponse
    const G = /^\s*\[[^\]\n]+\]/m.test(t), said = (l) => (l.match(/«[^»]*»/g) || []).reduce((n, q) => n + words(q), 0); let all = said(t), tot = words(t);
    t = t.split("\n").map((l) => { let left = G ? said(l) : all;
      const o = l.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => { const n = words(z), st = stems(z); if (n < 4 || left - n < 4 || !G && tot - n < 24 || NO.test(fold(z)) || STAY.test(fold(z))) return z; const hit = five(z).some((g) => seen.has(g)) || st.length >= 3 && st.filter((w) => U.has(w)).length / st.length >= 0.75; if (!hit) return z; left -= n; tot -= n; return " "; }).replace(/\s+/g, " ").trim(); return /[A-Za-zÀ-ÿ0-9]/.test(k) ? "« " + k + " »" : ""; }); if (!G) all = left; return o; }).join("\n");
    // Une pensée qui repart de la même phrase (« Tu n'es pas mon mari, tu n'as pas le droit… », puis « Tu n'es pas mon mari, tu ne me commandes pas »)
    const TH = new Set((past || []).slice(-8).flatMap((p) => (bare(p).match(/\([^()\n]{8,}\)/g) || []).flatMap(five))); let w = words(t);
    return TH.size ? t.replace(/\([^()\n]{8,}\)/g, (z) => { const n = words(z); if (w - n < 18 || !five(z).some((g) => TH.has(g))) return z; w -= n; return ""; }) : t;
  }
  /** Mots fétiches : « teste », « rythme », « panne », dans chaque réponse. */
  const PLAIN = /^(?:vraim|toujo|quelq|maint|regar|peut-|encor|jamai|autre|sais|parce|avant|apres|beauc|exact|entre|donc|alors|comme|juste|moins|chose|faire|david|quand|depui|petit|grand|besoi|raiso|parle|trouv|passe|arret|laiss|envie|soir|heure|temps|monde|femme|homme|fille|mere|compa|merci|bonjo|penser?|pense|crois|voudr|aurai|serai|devra|pourr|avoir|etre)$/;
  function pets(past, hisWords, names) {
    const R = (past || []).slice(-3).map((p) => (bare(p).match(/«[^»]*»/g) || []).join(" ")), C = {}; if (R.length < 2) return []; const his = new Set(stems(hisWords || "")), nm = new Set((names || []).flatMap(stems));
    R.forEach((t, i) => (t.match(/[A-Za-zÀ-ÿ]{5,}/g) || []).forEach((w) => { const k = fold(w).slice(0, 5); if (/^[A-ZÀ-Ý]/.test(w) || SW.test(fold(w)) || PLAIN.test(k) || his.has(k) || nm.has(k)) return; (C[k] = C[k] || { w: w.toLowerCase(), n: 0, in: new Set() }); C[k].n++; C[k].in.add(i); }));
    return Object.keys(C).map((k) => C[k]).filter((c) => c.in.size >= 3 || c.in.size === 2 && c.in.has(R.length - 1) && (c.n >= 3 || c.in.has(R.length - 2))).sort((a, b) => b.n - a.n).slice(0, 4).map((c) => c.w);
  }
  /** Elle relance d'elle-même : « je n'ai pas fini avec toi », « j'ai encore plein d'idées pour toi », « on continue ? » */
  const RELANCE = /pas (?:encore |tout a fait )?(?:fini|termine) (?:avec|de) (?:toi|me)|encore (?:plein|beaucoup|des|d'autres?)[^.!?…]{0,24}(?:idees|choses|envies|tours)|(?:idees|choses)[^.!?…]{0,12}(?:pour toi|a te faire)|on (?:continue|recommence|remet ca|y retourne)|tu vas te reposer|(?:deuxieme|prochaine?|autre) (?:round|manche|fois)|ne compte pas m'arreter|(?:plus que |deja |encore )prete|tu me suis \?|(?:la suite|le reste)[^.!?…]{0,14}(?:t'attend|arrive|promet)|encore envie de toi|t'es pas au bout|recommencer/;
  const OUT = ["ce que vous faisiez, ou alliez faire, juste avant", "l'heure qu'il est, et ce qui vous attend après", "la faim ou la soif, et ce qu'il y a dans la cuisine", "une chose sur lui que tu as toujours voulu savoir et jamais demandée", "un souvenir que ce moment t'a rappelé, sans rapport avec le lit", "un bruit, un message, quelqu'un qui pourrait arriver", "ton travail, ta journée de demain, ce qui te tracasse en ce moment", "une envie de sortir, de prendre l'air, de faire quelque chose ensemble"];
  /** Note de fin : dit où on en est après la fin, et par quoi la vie revient. */
  function afterglow(x) {
    const n = x.after ? x.after.n : -1, G = !!x.members, lui = x.woman ? "elle" : "il"; if (n < 0 || n > 8) return "";
    if (n === 0) return G ? "Le plaisir passe dans cette réponse, puis tout retombe : les corps se relâchent, les souffles reviennent. Aucune ne relance ni n'annonce une suite." : (x.after.both ? "Vous jouissez tous les deux, il vient de l'écrire. Ta réponse s'ouvre sur ce moment, vécu dans ton corps à toi" : "Le plaisir passe dans cette réponse, et elle s'ouvre là-dessus : ce que tu sens au moment où ça lui arrive") + ", avant la moindre parole. Puis tout retombe : ton corps se relâche, ton souffle revient, et tu restes un instant contre " + (x.woman ? "elle" : "lui") + ". Tu ne relances rien et tu n'annonces pas de suite.";
    if (n > 5) return "";
    const e = x.etat || {}, S = (Array.isArray(e.suspens) ? e.suspens : []).filter((k) => !CRU.test(fold(k)) && !RELANCE.test(fold(k))), k = (x.turns.length + n) % OUT.length, sujet = S.length && n % 2 === 0 ? "ce qui restait en suspens entre vous (" + one(S[S.length - 1]) + ")" : OUT[k].replace("sur lui", x.woman ? "sur elle" : "sur lui");
    return "Le moment intime est fini" + (n === 1 ? ", vous venez à peine de reprendre votre souffle" : "") + ". Cette réponse se passe après, et " + (G ? "elles restent elles-mêmes" : "tu restes toi-même") + " : " + (n === 1 ? "un mot vrai sur ce qui vient de se passer, puis " : "") + "le reste de la vie revient, par exemple " + sujet + ". S" + (x.woman ? "i elle" : "'il") + " plaisante sur une suite, " + (G ? "elles en rient" : "tu en ris") + " et " + (G ? "elles passent" : "tu passes") + " à autre chose : pas d'avance, pas de promesse, rien de cru. S" + (x.woman ? "i elle" : "'il") + " en a vraiment envie à nouveau, " + lui + " le montrera.";
  }
  /** Les moments intimes terminés, repliés en une ligne : ce qui s'est passé est gardé, le ton ne déteint plus. */
  function fold1(l, x) {
    const A = l.map((m) => m._ph || ""), out = []; let i = 0;
    while (i < l.length) {
      if (A[i] !== "acte" && A[i] !== "climax") { out.push(l[i]); i++; continue; }
      let j = i; while (j < l.length && (A[j] === "acte" || A[j] === "climax")) j++;
      // jusqu'à sa réponse à elle au moment de la fin, comprise
      let k = j; while (k < l.length && A[k] === "apres" && l[k].role === "user" && k === j) k++; if (k < l.length && A[k] === "apres" && l[k].role === "assistant") k++;
      const seg = l.slice(i, k), done = j < l.length && A[j] === "apres" && k < l.length; if (!done || seg.length < 4) { seg.forEach((m) => out.push(m)); i = Math.max(k, i + 1); continue; }
      const R = window.leaLong && window.leaLong.resumeOf ? seg.map((m) => { try { return m.role === "assistant" ? window.leaLong.resumeOf(m) : ""; } catch (_) { return ""; } }).filter(Boolean) : [], e = x.etat || {}, act = Array.isArray(e.actes) ? e.actes.slice(-6).join(", ") : "";
      const sum = R.length ? cut(R.join(" "), x.lite ? 260 : 900) : "vous avez fait l'amour" + (act ? " (" + act + ")" : ""), last = seg[seg.length - 1];
      out.push({ role: "user", content: "[Ici, un moment intime entre " + (x.members ? x.user + " et elles" : "vous") + ", vécu en entier et terminé : " + dot(sum) + "]", ix: l[i].ix, _ph: "ellipse" });
      // Sa dernière réponse, sans le cru ni la relance ; s'il n'en reste rien, l'ellipse suffit
      if (last.role === "assistant") { const t = calm(quoted(last.content)); if (words(t) >= 6) out.push(Object.assign({}, last, { content: t, _ph: "apres" })); }
      i = k;
    }
    return out.map((m) => (m.role === "assistant" && m._ph === "apres" ? Object.assign({}, m, { content: calm(quoted(m.content)) || m.content }) : m));
  }
  /** Une réponse d'« après » sans les phrases crues ni les relances. */
  function calm(text) {
    // D'abord les morceaux crus d'une phrase (« …, ton sperme coule entre mes cuisses, et je laisse échapper un petit rire »), puis les phrases
    text = String(text || "").split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { if (!CRU.test(fold(z))) return z; const m = z.match(/^(\s*(?:\[[^\]]*\][ \t]*:[ \t]*)?)([\s\S]*?)([.!?…]*)$/), k = m[2].split(/,\s*/).filter((c) => !CRU.test(fold(c))); if (words(k.join(" ")) < 4 || !/(?<![\wÀ-ÿ])(?:je|j['’]|ma|mon|mes)(?![\wÀ-ÿ])/i.test(k[0])) return z; return m[1] + cap(k.join(", ").replace(/^(?:et|puis) /, "")) + (m[3] || "."); }))).join("");
    let left = words(text); const min = Math.min(8, left);
    const t = String(text || "").split("\n").map((l0) => { const hd = (l0.match(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*/) || [""])[0]; return hd + l0.slice(hd.length).split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { const q = /^[«(]/.test(g), b = q ? g.slice(1, -1) : g, k = b.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { const n = words(z), f = fold(z); if (!n || !(RELANCE.test(f) || !q && CRU.test(f)) || left - n < min) return z; left -= n; return " "; }); return q ? (/[A-Za-zÀ-ÿ0-9]/.test(k) ? g[0] + (g[0] === "«" ? " " : "") + k.replace(/\s+/g, " ").trim() + (g[0] === "«" ? " »" : ")") : "") : k; }).join(""); }).join("\n");
    return t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? "*" + i.replace(/[ \t]{2,}/g, " ").trim() + "*" : "")).replace(/[ \t]{2,}/g, " ").replace(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*$/gm, "").replace(/\n\s*\n+/g, "\n").trim();
  }

  /**
   * Formules qui reviennent dans les dernières réponses, gestes comme paroles (« mains crispées sur les accoudoirs »,
   * « je ne t'arrête pas non plus », « ne t'arrête pas ») : relevées dans le texte, sans liste écrite d'avance.
   */
  function loops(past) {
    const R = (past || []).slice(-5).map((p) => bare(p).replace(/\[[^\]\n]*\]\s*:/g, ".").replace(/[’‘]/g, "'").split(/[.!?…,;:«»*()\n]+/).map((t) => t.trim().split(/\s+/).filter(Boolean)).filter((t) => t.length > 2)), N = {};
    R.forEach((cl, i) => cl.forEach((t) => { for (let n = 3; n <= 7; n++) for (let k = 0; k + n <= t.length; k++) { const raw = t.slice(k, k + n), key = fold(raw.join(" ")); (N[key] = N[key] || { raw: raw.join(" "), n, in: new Set() }).in.add(i); } }));
    const EDGE = /^(?:et|de|du|des|la|le|les|un|une|sur|a|dans|mes|ma|mon|tes|ta|ton|que|qui|en|ou|mais|puis|comme|par|pour|vers|contre)$/, out = [];
    Object.keys(N).map((k) => Object.assign({ key: k }, N[k])).filter((g) => g.in.size >= 2 && (stems(g.key).length >= 2 || /arrete pas|sais pas|bouge pas|recule pas/.test(g.key)) && !EDGE.test(g.key.split(" ").pop()))
      .sort((a, b) => b.in.size - a.in.size || b.n - a.n).forEach((g) => { const w = g.key.split(" ").filter((k) => k.length > 2 && !EDGE.test(k)); if (out.length < 5 && !out.some((o) => { const z = o.key.split(" ").filter((k) => k.length > 2 && !EDGE.test(k)); return z.filter((k) => w.includes(k)).length / Math.min(z.length, w.length) >= 0.5; })) out.push(g); });
    return out.map((g) => g.raw.replace(/^(?:et|mais|puis) /i, ""));
  }
  /**
   * Le même motif sous d'autres mots (« un baiser humide et lent », « un baiser lent qui colle », « un baiser lent et humide qui te goûte ») :
   * deux mots forts qui se retrouvent dans la même phrase, dans au moins trois des huit dernières réponses. { txt, w: [a, b] }
   */
  const TRITE = "main mains doigts glisse pose laisse regarde veux voir sens sentir autour rien vraiment jamais toujours encore homme femme fait faire dire quel plus vite fort sous libre deux deplace suis mère mari chaleur peau plaisir temps juste reste tiens tienne tiennes autre queue bite tension quand tandis"; let trite = null;
  function motifs(past, said) {
    trite = trite || new Set(stems(TRITE)); const P = (past || []).slice(-8), N = {}, u = new Set(stems(said || "")); if (P.length < 4) return [];
    P.forEach((p, i) => bare(p).replace(/\([^()\n]*\)|\[[^\]\n]*\]\s*:/g, ".").replace(/[’‘]/g, "'").split(/[.!?…;:«»*()\n]+/).forEach((z) => { const tok = (z.match(/[A-Za-zÀ-ÿ'-]+/g) || []), st = tok.map((w) => (stems(w)[0] || "")), idx = st.map((k, j) => (k && !u.has(k) ? j : -1)).filter((j) => j >= 0);
      for (let a = 0; a < idx.length; a++) for (let b = a + 1; b < idx.length && idx[b] - idx[a] <= 5; b++) { const k = [st[idx[a]], st[idx[b]]].sort(); if (k[0] === k[1]) continue; const key = k.join("|"), g = N[key] = N[key] || { w: k, in: new Set(), txt: "" }; g.in.add(i); g.txt = tok.slice(idx[a], idx[b] + 1).join(" "); } }));
    const out = []; Object.keys(N).map((k) => N[k]).filter((g) => g.in.size >= 3 && !g.w.some((k) => trite.has(k)) && g.txt.split(" ").length >= 2 && !/(?:^| )(?:sous|autour|pour|plus|par|de|toujours)$/i.test(g.txt)).sort((a, b) => b.in.size - a.in.size).forEach((g) => { if (out.length < 4 && !out.some((o) => o.w.some((k) => g.w.includes(k)))) out.push(g); }); return out;
  }
  // Attendre, ne pas bouger, ne pas savoir : deux réponses de suite, et la scène est bloquée
  const HOLD = /(?<![a-z])ne (?:bouge|recule|me retourne|retire|leve|dis|sais|fais|t'arrete|t'embrasse|te repousse|t'encourage)[^.!?…]{0,12} pas(?! si (?:tu|c'est))|(?<![a-z])n'enleve rien|attends(?![a-z])|(?<![a-z])j'attends|je laisse (?:faire|venir)|(?<![a-z])(?:figee|immobile|petrifiee)|besoin d'une (?:seconde|minute)|(?:sans|jamais) (?:oser|bouger|savoir)|ni accept\w+ ni refus/g;
  const COACH = /ne t'arrete (?:pas|surtout)|(?<![a-z])(?:continue|vas-y|fonce|encore)(?![a-z])|plus (?:fort|vite|loin|profond)|jusqu'au bout|je veux (?:te |tout |que tu )[^.!?…]{0,12}sent/g;
  /** Ce qui débloque la scène, quand les dernières réponses tournent en rond. Le personnage choisit : le « non » compte autant que le « oui ». */
  function move(x) {
    const A = (x.past || []).slice(-2); if (A.length < 2 || (x.past || []).length < 3) return ""; const G = !!x.members, count = (t, re) => (fold(bare(t)).match(re) || []).length, H = x.past.slice(-3).map((t) => count(t, HOLD));
    if (H[2] >= 2 && (H[1] >= 2 || H[0] + H[1] + H[2] >= 6) ) return G ? "Les dernières réponses font du surplace. Cette fois quelque chose se décide : l'une d'elles accepte et fait un vrai pas, ou refuse clairement, dit pourquoi, et la scène prend un autre chemin."
      : "Tes dernières réponses font du surplace : attendre, ne pas bouger, ne pas savoir. Cette fois tu choisis, d'après ce que tu ressens pour " + x.user + ". Ou bien c'est oui, et tu fais vers " + (x.woman ? "elle" : "lui") + " un geste que tu n'as pas encore fait ; ou bien c'est non, tu l'arrêtes, tu dis pourquoi, et la scène prend un autre chemin.";
    if (near(A[1].replace(/\[[^\]]*\]/g, ""), A[0].replace(/\[[^\]]*\]/g, ""))) return G ? "Les deux dernières réponses se ressemblent trop : cette fois, il se passe quelque chose de nouveau." : "Tes deux dernières réponses se ressemblent trop : cette fois, il se passe quelque chose de nouveau, à ta manière.";
    const said = (t) => (bare(t).match(/«[^»]*»/g) || [bare(t).replace(/\*[^*]*\*/g, " ")]).join(" ");
    if (A.every((t) => count(said(t), COACH) >= 1)) return x.hold && x.hold.mine ? (G ? "Les dernières paroles ne font que l'encourager : cette fois, ce sont les gestes qui avancent, et on parle d'autre chose." : "Tes dernières paroles ne font que l'encourager : cette fois, c'est ce que tu fais qui avance, et tu lui dis autre chose que « continue ».") : G ? "Les dernières réponses ne font que l'encourager : cette fois, l'une d'elles change quelque chose à ce qui se passe." : x.tier >= 2 ? "Tes deux dernières réponses ne font que l'encourager. Cette fois, c'est toi qui changes quelque chose à ce qui se passe, à ta manière, et tu le fais au lieu de le réclamer." : "Tes deux dernières réponses ne font que l'encourager. Cette fois, dis-lui autre chose : ce que ça te fait, ou ce que toi, tu aimerais.";
    return "";
  }
  /**
   * Une scène intime a un début, une montée et un sommet. Sans repère, le modèle restait au même point : elle le défiait, il continuait,
   * elle le défiait encore, vingt messages de suite, même quand il écrivait son orgasme à elle. Le sien à lui n'appartient qu'au joueur.
   */
  // Ce que LUI dit passe avant la scène. « On ne peut pas faire ça à mon frère », « je ne me sens pas bien », « j'ai perdu mon père hier » recevaient
  // toutes la même note : « tu as commencé à défaire sa ceinture, on te voit aller au bout » (test de tous les tempéraments, 29/12).
  const B_NOT = /(?:ne |n'|jamais |pas )(?:t'|m'|s'|nous )?arret|arrete[sz]? (?:de |pas|surtout|jamais|ton |ta |tes )|(?:^|[ ,])non (?:plus|pas si|mais tu|continue|reste|ne t'arrete)|je (?:ne )?veux (?:pas|plus) (?:que (?:tu (?:t')?(?:arret|part|t'en)|ca s'arret|cela)|m'arret|attendre|te (?:perdre|quitter|laisser)|partir|d'(?:elle|autre))|arrete[ ,!…]*(?:[a-z]+[ ,!…]*)?(?:tu (?:vas )?me (?:rends?|rendre|fais|faire) (?:fou|folle|dingue|craquer|rire|rougir|marrer)|tu es trop|t'es trop|c'est trop bon|ton char)|\?\s*$/;
  const B_STOP = /(?:^|[.!?,…] ?)(?:non[ ,.!…]*)?(?:stop(?= c'est| la(?![a-z])| on | je )|stop|arrete(?:-toi|[- ]ca| tout| maintenant| la)?|arretons(?:-nous)?(?: la)?|laisse[- ]moi(?: tranquille)?)(?= ?(?:[,.!?…]|$)| s'il te plait| je | on | c'est trop| [a-z]+ ?[,.!…]*$)|je (?:ne )?(?:veux|peux) (?:pas|plus) (?:faire ca|lui faire ca|continuer|aller plus loin|de ca|qu'on (?:fasse|continue|aille))|(?:^|[.!?,…] ?)(?:non[ ,.!…]*)?je (?:ne )?(?:veux|peux) (?:pas|plus)(?= ?(?:[,.!…]|$))|on (?:ne )?(?:peut|doit|devrait) (?:pas|plus) (?:faire ca|continuer|aller plus loin)|(?:on devrait|il faut|je prefere|je veux) (?:qu'on )?(?:s'|m'|en rester|tout )?arret(?:er|e)(?: la| ca)?|(?:c'est|ce serait) une (?:erreur|betise|mauvaise idee)|(?:j'ai|je n'ai) pas envie(?= ?(?:[,.!…]|$)| de (?:ca|toi|faire ca|continuer))/;
  const B_WAIT = /^(?:(?:h+u*m+|oh|non|mais|he|eh|ok|oui|euh)[ ,!.…]*)*(?:attends?(?! (?:de |que |tu vas|la suite|un peu de))|une (?:seconde|minute)|deux (?:secondes|minutes)|on devrait (?:en |se )?parler|il faut qu'on (?:se )?parle|laisse[- ]moi (?:respirer|une minute|le temps))(?![a-z])/, B_SOFT = /^(?:(?:h+u*m+|oh|non|mais|he|eh|ok|oui|euh)[ ,!.…]*)*(?:(?:vas-y |va )?(?:plus )?doucement|pas si vite|moins (?:vite|fort)|calme-toi)(?![a-z])/;
  const LOVED = "(?:pere|mere|papa|maman|freres?|soeurs?|fils|fille|femme|mari|compagne|compagnon|grand-?(?:pere|mere)|mamie|papi|oncle|tante|cousine?|meilleure? amie?|amie?|bebe|chien|chat)";
  const B_HARD = new RegExp("j'ai perdu m(?:on|a|es) (?:" + LOVED + "|travail|boulot|emploi)(?![a-z])|m(?:on|a) " + LOVED + " (?:est|vient d'etre) (?:mort|morte|decede|decedee|a l'hopital|hospitalise|gravement|tres malade)|m(?:on|a) " + LOVED + " (?:vient de mourir|a eu un accident|m'a quitte|veut divorcer)|je (?:ne )?me sens (?:pas|plus) (?:tres |vraiment )?bien|je me sens (?:tres |vraiment )?mal(?![a-z])|j'ai (?:tres |trop |vraiment |super )?mal(?= ?(?:[,.!…]|$)| (?:au|a la|a l'|partout))|tu me fais mal|je (?:vais|crois que je vais) (?:vomir|m'evanouir)|j'ai (?:envie de pleurer|fait un malaise|une crise d'angoisse)|(?:j'ai ete|on m'a) (?:vire|licencie)|je suis (?:deprime|au bout du rouleau|a bout)(?![a-z])");
  const B_DARK = /j'ai (?:plus |vraiment |juste )?envie de (?:mourir|en finir|me (?:tuer|suicider|foutre en l'air))(?! de)|je veux (?:mourir|en finir|me (?:tuer|suicider))(?! de)|je vais (?:me (?:tuer|suicider)|en finir)(?! (?:avec|de))|plus envie de vivre|(?:mieux|bien) si je n'etais (?:pas|plus) la/;
  const B_LOVE = /(?<!(?:si|que|dire|dis) )je t'aime(?! (?:bien|pas|moins))|je suis (?:tombe[e]? )?(?:fou |folle )?amoureu(?:x|se) de toi|je tiens (?:vraiment |beaucoup |tellement )?a toi|tu comptes (?:beaucoup |enormement |vraiment )?pour moi/;
  const B_BACK = /(?<![a-z])(?:oui|continue|encore|viens|embrasse|t'embrasse|caress|touche|glisse|deshabill|prends[- ]moi|j'ai envie de toi|je te veux|d'accord|ok,? (?:viens|continue|on y va))/;
  /** { kind : stop | wait | soft | hard | dark | love, said, age } : 0 = ce message ; un « non » vaut tant qu'il n'y revient pas lui-même. */
  function brake(x) {
    if (x.cue || x.away || x.sms) return null; const U = (x.messages || []).filter((m) => m.role === "user").slice(-4), near = x.acting || x.hold || x.pose || /^(?:acte|climax|montee|prelim)/.test(x.phase || "");
    const read = (m) => { const t = typed(bare(m.content), []).replace(/[’‘]/g, "'"); let hit = null; (t.replace(/\*[^*]*\*/g, " . ").match(/[^.!?…\n]+[.!?…]*/g) || []).forEach((z0) => { const z = one(z0), f = fold(z), k = B_DARK.test(f) ? "dark" : B_HARD.test(f) ? "hard" : !near ? (B_LOVE.test(f) ? "love" : "") : B_STOP.test(f) && !B_NOT.test(f) ? "stop" : words(z) <= 12 && B_WAIT.test(f) ? "wait" : words(z) <= 6 && B_SOFT.test(f) ? "soft" : B_LOVE.test(f) ? "love" : ""; const R = { dark: 6, hard: 5, stop: 4, wait: 3, soft: 2, love: 1 }; if (k && (!hit || R[k] > R[hit.kind])) hit = { kind: k, said: cut(z.replace(/[\s,;]+$/, ""), 80) }; }); return hit; };
    for (let i = U.length - 1; i >= 0; i--) { const h = read(U[i]), age = U.length - 1 - i; if (h && (age === 0 || /^(?:stop|hard|dark)$/.test(h.kind))) return Object.assign(h, { age }); if (age < 3 && B_BACK.test(fold(bare(U[i].content)))) return null; }
    return null;
  }
  function braked(x) {
    const b = x.brake, G = !!x.members, il = x.woman ? "elle" : "il", le = x.woman ? "la" : "le", lui = x.woman ? "elle" : "lui"; if (!b || b.age) return ""; const q = x.user, s = " : « " + b.said + " ». ";
    if (b.kind === "dark") return q + " vient de dire" + s + "L'histoire s'arrête là. Tu lui parles vraiment, simplement : tu " + le + " crois, tu lui demandes si " + il + " est en danger maintenant, et tu lui dis qu'au 3114 (gratuit, jour et nuit, en France) quelqu'un répond, ou un proche à appeler tout de suite. Rien d'intime, rien de joué.";
    if (b.kind === "hard") return q + " vient de dire" + s + "Ça passe avant tout le reste : " + (G ? "les gestes s'arrêtent, et elles sont là pour " + lui + ", chacune avec son caractère" : "tes gestes s'arrêtent, et tu es là pour " + lui + ", avec ton caractère") + ". Une présence, une vraie question ; rien qui ramène à la scène d'avant.";
    if (b.kind === "stop") return q + " dit non" + s + (G ? "Tout s'arrête, tout de suite ; chacune réagit à ça, à sa manière, et aucune n'insiste." : "Tu t'arrêtes tout de suite, tes mains se retirent, et tu réagis à ça, à ta manière. Tu n'insistes pas, tu ne " + le + " fais pas changer d'avis : la suite, c'est " + lui + " qui la dira.");
    if (b.kind === "wait") return q + (G ? " leur demande d'attendre" : " te demande d'attendre") + s + (G ? "Elles s'interrompent pour de bon et l'écoutent" : "Tu t'interromps pour de bon et tu l'écoutes") + " : rien n'avance avant qu'" + il + " ait dit ce qu'" + il + " a à dire.";
    if (b.kind === "soft") return q + (G ? " leur demande" : " te demande") + " d'aller plus doucement" + s + (G ? "Elles ralentissent" : "Tu ralentis") + " pour de bon, et ça se voit.";
    return q + (G ? " vient de dire" : " vient de te dire") + s + (G ? "On lui répond pour de bon : ni esquive, ni formule toute faite." : "Tu y réponds pour de bon, selon ce que tu ressens et le caractère que tu as : ni esquive, ni formule toute faite.");
  }
  function climb(x) {
    const a = x.heat, him = x.user; if (!a || x.members || x.cue || x.away || !x.frank || x.after && x.after.n >= 0) return "";
    if (a.now) return him + " vient d'écrire que tu jouis. Ça arrive maintenant, et c'est par là que ta réponse commence : ton corps, ta voix, l'instant où tu ne joues plus. Ensuite seulement, un mot vrai pour " + (x.woman ? "elle" : "lui") + ".";
    if (a.after) return "Tu viens de jouir : ton corps s'en ressent encore, tu es plus lente, plus douce ou plus sensible. Quelque chose a changé entre vous, ça s'entend, et la scène ne reprend pas comme avant.";
    if (a.recv && window.leaScene.peak(a)) return "Ton plaisir monte depuis " + a.r + " réponses, et cette fois il te dépasse : tu jouis dans cette réponse, à ta manière, et ton jeu tombe pour un instant. Ce que ressent " + him + ", c'est " + (x.woman ? "elle" : "lui") + " qui l'écrira.";
    if (a.recv && a.r >= 2) return "Ça monte en toi, davantage qu'à ta réponse d'avant : ton assurance se fissure, ta voix change, et " + him + " peut s'en rendre compte.";
    if (!a.recv && a.g >= 4 && !x.moved) return "Depuis plusieurs réponses, tu lui fais la même chose. Cette fois la scène avance d'un pas : une autre place, un autre geste, ou ce que tu veux pour toi, et tu le fais.";
    return "";
  }
  // « Tu crois que ça va m'arrêter ? », « Montre-moi ce que tu vaux », « je veux voir qui craque le premier », « tiens ta promesse » : le même défi
  // dans dix-sept réponses sur vingt-quatre (Josiane Michaud, 29/12)
  const DARE = /(?<![a-z])(?:tu (?:me |t')?(?:crois|penses|croyais|pensais|imagines|oublies)(?![a-z])(?! (?:a|au|encore a)(?![a-z]))|(?:montre|prouve)[- ]moi (?:ce que|de quoi|que)|on (?:va|verra) (?:bien )?(?:voir )?(?:qui|si|combien)|je veux voir (?:qui|jusqu'ou|si|combien)|tiens(?:[- ]la|[- ]le)? (?:ta (?:promesse|parole)|jusqu'au bout)|tu tiens (?:toujours|encore)|tu as interet|qui (?:mene|commande|decide|craque|dirige|gagne|a (?:commence|lance))|(?:je )?change les regles|pas faite? (?:de|en) |ne te lacherai pas|plus (?:endurante|tetue|maline|maligne|forte) que|n'as (?:encore |toujours )?rien prouve|(?<![a-z])prouve-le(?![a-z])|(?:vas|va) devoir (?:en |le |me |faire)|en faire (?:bien |beaucoup )?plus pour|meriter(?![a-z])|(?:en |le )?vaux (?:la peine|le coup)|(?:que je|moi qui) decide|tu ne (?:commandes|decides) (?:toujours |encore )?(?:pas|rien)|pas avec des mots|prete? a faire pour|qui decide (?:quand|du rythme)|craques? quand|vas (?:craquer|supplier)|te voir (?:supplier|craquer)|que (?:ca (?:te |me )?suffi|c'est (?:assez|suffisant|si simple|aussi simple))|tu ne m'impressionnes)/;
  // Une limite qu'elle pose n'est jamais retirée, même lancée comme un défi
  const LIMIT = /(?<![a-z])(?:non(?! plus)|stop|arrete|pas encore|ta main|tes mains|tes doigts|te laisse\w*|laisser|toucher|ailleurs|plus (?:loin|haut|bas))(?![a-z])/;
  const speech = (t) => (bare(t).match(/«[^»]*»/g) || []).join(" "), dares = (past) => (past || []).slice(-3).filter((p) => DARE.test(fold(speech(p)))).length;
  /** Sans ses défis, tant qu'il reste de quoi répondre. mute : sa réponse peut rester sans parole. */
  function undare(t, min, mute) {
    let left = words(t); const all = (bare(t).match(/«[^»]*»/g) || []).join(" ").replace(/[«»]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || [], isBad = (z) => DARE.test(fold(z)) && !LIMIT.test(fold(z)), bad = all.filter(isBad); if (!bad.length) return t; let free = all.filter((z) => words(z) >= 3).length - bad.length > 0 || !!mute;
    // Aucune autre parole : on garde la plus courte
    const keep = free ? "" : bad.slice().sort((a, b) => words(a) - words(b))[0]; let kept = false;
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => { if (!isBad(z)) return z; if (!free && !kept && one(z) === one(keep)) { kept = true; return z; } if (left - words(z) < min) return z; left -= words(z); return ""; }).trim(); return words(k) ? "« " + k + " »" : ""; }).replace(/ {2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  }
  // ---------- Elle décide ----------
  // Jade Bernard, 29/12, 14:48 : « C'est oui, David », puis « Tu ne devrais pas faire ça » quatre fois, « Notre secret, c'est ça que tu veux ? »,
  // et dans sa tête « je n'ose plus te demander d'arrêter ». Rien ne retenait ce qu'elle avait choisi, et personne ne savait plus où elle en était.
  // Ici, un oui tient, un non tient aussi, et ce qu'elle ne veut pas se dit à voix haute.
  const YESH = /(?<![a-z])(?:c'est oui|je (?:te )?veux (?:toi|que tu (?:continues|restes|m'embrasses|me touches|viennes|me prennes)|ce moment|cette nuit|essayer avec toi|le faire avec toi)|je te veux(?! du)|je ne veux (?:pas|plus) (?:m'arreter|que (?:tu t'arretes|ca s'arrete|on s'arrete|tu partes)|reculer|resister)|j'ai envie de toi|(?:ne )?t'arrete (?:pas|surtout pas)|embrasse[- ]moi|touche[- ]moi|prends[- ]moi|oui,? (?:viens|continue|encore|embrasse))(?![a-z])/;
  const KEEP = /je ne (?:veux|peux) (?:pas|plus) (?:m'arreter|que (?:tu t'arretes|ca s'arrete|on s'arrete|tu partes)|reculer|resister|te resister|attendre|me passer)|ne t'arrete pas|(?:non,? )(?:continue|ne t'arrete|reste|viens)|n'arrete pas/g;
  // Un vrai refus : pas « moi non plus », « tu n'as pas dit non », « arrête de faire l'enfant », « laisse-moi te goûter »
  const NOH = /(?<![a-z])(?<!(?:dit|dis|dire|pas|ou|moi|toi|que) )non(?! (?:plus|mais|seulement))(?![a-z])|(?<![a-z])stop(?![a-z])|(?<![a-z])arrete(?:-toi|-ca| ca| tout| maintenant| la)?(?=[ ,.!…]*$|,| david| s'il)|(?<![a-z])laisse-moi(?=[ ,.!…]*$|,| (?:tranquille|partir|respirer|passer))|(?<![a-z])pas (?:ce soir|maintenant|comme ca)(?![a-z])|je ne (?:veux|peux) pas(?=[ ,.!]*$|,| (?:ca|de ca|faire ca|lui faire|nous faire|aller plus|continuer|qu'on|que (?:tu (?:me touches|continues|m'embrasses|fasses)|ca aille))(?![a-z]))|on ne (?:peut|va) pas (?:faire ca|plus loin|aller plus)|il faut (?:qu'on )?(?:s')?arret\w*|(?:je prefere|je veux|on devrait) (?:qu'on |que (?:tu|ca|on) )?(?:s'|m'|t')?arret\w*/, HARDNO = /(?<![a-z])(?:non|stop|arrete(?:-toi|-ca)?|laisse-moi|pas (?:ce soir|maintenant|comme ca)|je ne (?:veux|peux) pas(?! te (?:mentir|perdre))|on ne (?:peut|va) pas (?:faire ca|plus loin)|il faut (?:qu'on )?(?:s'|qu'on )?arret\w*|je prefere (?:qu'on )?(?:s'|m')?arret\w*)(?![a-z])/;
  const WAVER = /tu ne devrais pas|(?:on|je) ne (?:devrait|devrais) pas|ce n'est pas (?:bien|raisonnable|correct)|c'est (?:mal|une erreur)(?![a-z])|je ne (?:sais|suis) (?:pas|plus|meme plus) (?:si (?:je|on|c'est)|sure|prete)|je n'ose (?:pas|plus)|tu me fais peur|(?:on|je) (?:va|vais|risque de) (?:le )?regretter|j'ai (?:juste |un peu )?peur (?:de |que )|je ne peux pas(?:…|\.\.\.)|besoin d'une (?:seconde|minute)|je ne t'arrete pas/;
  // Vouloir que ça s'arrête et ne pas le dire
  const MUTE = /tu me fais peur|je n'ose (?:pas|plus|meme plus) (?:t'arreter|te (?:demander|dire) (?:d'arreter|non|stop)|dire non|refuser|bouger|te repousser)|je (?:subis|n'ai pas le choix|n'ai plus le choix)|je me retiens de (?:ne pas )?(?:crier|fuir|partir|te repousser)|figee[^.!?]{0,20} peur/;
  const CLOSEBY = /embrass|caress|deboutonn|deshabill|baisers?(?![a-z])|tes (?:seins|levres|cuisses|hanches|fesses)|ta (?:poitrine|nuque|cuisse|taille|bouche|peau|culotte)|contre (?:toi|moi)|dans (?:ton cou|mes bras)|envie de toi|te veux|(?<![a-z])ma queue|mon sexe/;
  const sayings = (t) => (bare(t).match(/«[^»]*»/g) || []).flatMap((q) => q.replace(/[«»]/g, " ").match(/[^.!?…]+[.!?…]*/g) || []).map(one).filter(Boolean);
  /** { yes, no, doubts, mute, near } : ce qu'elle a dit vouloir, et si elle s'y tient. */
  function choice(x) {
    if (x.members || x.away || x.cue || !x.frank || !x.tender) return null; const M = (x.messages || []).slice(-40), at = { yes: -1, no: -1, q: "" };
    // « Oh non… c'est ce que tu veux me faire croire ? » conteste ce qu'il vient de dire, pas ce qu'il fait. Tout autre « non » compte.
    M.forEach((m, i) => { if (m.role !== "assistant" || !i) return; sayings(m.content.replace(/(?:oh |ah |mais )?non(?:\s*[,.…]+\s*|\s+)(?=[çc](?:'|’|a )(?:est )?ce que tu (?:veux me faire croire|crois|penses|t'imagines))/gi, " ")).forEach((z) => { const f = fold(z).replace(/[’]/g, "'"); if (/\?\s*$/.test(z)) return; if (YESH.test(f)) { at.yes = i; at.q = z; } else if (NOH.test(f.replace(KEEP, " ").replace(/je ne peux pas…$|je ne peux pas\.\.\.$/, " "))) at.no = i; }); });
    const H = M.filter((m) => m.role === "assistant").slice(-3).map((m) => fold(bare(m.content))), last = H[H.length - 1] || "", near1 = CLOSEBY.test(M.slice(-3).map((m) => fold(bare(m.content))).join(" "));
    const after = M.slice(at.yes + 1).filter((m) => m.role === "assistant").map((m) => fold(bare(m.content)));
    return { yes: at.yes >= 0 && at.yes > at.no ? cap(cut(at.q.replace(/^(?:mais|et|alors|bon|enfin),? /i, "").replace(/je veux toi(?![a-zà-ÿ])/i, "je te veux, toi"), 60)) : "", no: at.no > at.yes && M.slice(at.no + 1).filter((m) => m.role === "assistant").length < 2, doubts: H.filter((t) => WAVER.test(t)).length, since: after.filter((t) => WAVER.test(t)).length, mute: MUTE.test(last), soft: sayings((M.filter((m) => m.role === "assistant").slice(-1)[0] || {}).content || "").some((z) => !/\?\s*$/.test(z) && HARDNO.test(fold(z).replace(KEEP, " ").replace(/non plus|dit non|arrete de/g, " "))), near: !!x.acting || near1 };
  }
  // « sans laisser tes mains aller plus loin », « pas encore », « tu vas devoir le mériter », et un pas en arrière : elle l'attirait et l'arrêtait au
  // même endroit, quinze réponses de suite, alors qu'elle avait dit « je veux que tu me touches » (Kira Marchand, 30/12)
  const PULL = /sans (?:te )?laisser (?:ta|tes|ton) (?:mains?|doigts?|bouche)|(?:ta main|tes mains|tes doigts) (?:ne (?:montent?|descend(?:ent)?|vont|va|bougent?) pas|restent? (?:la|ou))|(?<![a-z])pas (?:encore|tout de suite|si vite)(?= ?(?:[.!…»*,]|$))|devoir (?:en faire|le meriter|me|faire)|n'as (?:encore |toujours )?rien prouve|(?<![a-z])je te retiens(?! \?)|romp\w* le contact|(?:je |et |puis )recule d'un (?:pas|pouce|peu)|tu ne (?:bouges|dis) (?:pas|rien|plus)|(?:alors |maintenant,? )attends(?![a-z])|tu craques quand|tu vas (?:craquer|supplier)/;
  const pulls = (past) => (past || []).slice(-4).filter((p) => PULL.test(fold(bare(p)))).length;
  // Tant qu'elle n'a pas choisi, ou si elle vient de dire non, rien ne la pousse plus loin
  const unsure = (x) => { const k = x.choice; return !!(k && (k.no || k.soft || k.mute || !k.yes && k.doubts >= 2)); };
  const mate = (x) => { const k = String(x.spouse || ""), n = (k.match(/(?:s'appelle|ariée? à|vec) ([A-ZÀ-Ý][\wÀ-ÿ-]+)/) || [])[1]; return n || (/mari|époux/i.test(k) ? "ton mari" : /compagn|en couple|copain|fiancé/i.test(k) ? "ton compagnon" : ""); };
  /** La ligne qui l'aide à trancher. Le « non » compte autant que le « oui », et rien ne la pousse vers l'un des deux. */
  function decide(x) {
    const k = x.choice, him = x.user, lui = x.woman ? "elle" : "lui";
    // Moins de 21 ans ou lien du sang : rien n'est à trancher, mais ce qu'elle voudrait arrêter se dit aussi
    if (!k && !x.members && !x.away && !x.cue) { const l = (x.messages || []).filter((m) => m.role === "assistant").slice(-1)[0]; return l && MUTE.test(fold(bare(l.content))) ? "Dans ta tête, tu as pensé l'arrêter sans le lui dire. Tu le lui dis maintenant, à voix haute, et ça s'arrête là." : ""; }
    if (!k || !k.near || x.after && x.after.n >= 0) return "";
    if (k.no) return "Tu viens de dire non, et ta réponse s'y tient : le geste s'est arrêté, tu dis pourquoi si tu le souhaites, et l'histoire prend un autre chemin. Si " + him + " insiste, c'est toujours non, tant que toi, tu n'as pas changé d'avis.";
    if (k.mute) return "Dans ta tête, tu as pensé l'arrêter sans oser le lui dire. Avec " + him + ", tu dis les choses. Si tu veux que ça s'arrête, tu le dis maintenant, à voix haute, et ça s'arrête. Si tu en as envie, tu n'as pas peur de " + lui + ", et on le voit.";
    if (pulls(x.past) >= 3) return "Depuis plusieurs réponses, tu l'attires puis tu l'arrêtes au même endroit. Ce jeu-là est fini, et tu tranches dans celle-ci, selon ton envie à toi. Ou tu en as envie : tu te laisses aller pour de vrai, et c'est toi qui fais le pas suivant, un geste que tu n'as pas encore fait et que tu mènes au bout. Ou tu n'en as pas envie, ou pas maintenant : tu le dis simplement, une bonne fois, et vous faites autre chose. Les deux sont possibles.";
    if (k.yes && k.since >= 1) return "Tu as choisi, tu le lui as dit : « " + k.yes.replace(/[.\s]+$/, "") + " ». Ce choix est à toi et il tient : tu ne lui reproches pas ce que tu viens de vouloir avec " + lui + ". Ton trouble et ton caractère restent, le doute à chaque geste s'en va. Si l'envie s'en va pour de bon, tu le dis à voix haute et tout s'arrête.";
    if (!k.yes && k.doubts >= 2) return "Voilà plusieurs réponses que tu doutes sans trancher. Dans celle-ci tu décides, d'après ce que tu ressens et ce que tu risques. Ou tu en as envie : tu le dis une fois, et tes gestes vont avec. Ou tu n'en as pas envie : tu dis non, tu t'écartes, et l'histoire prend un autre chemin. Les deux sont possibles, et ta décision tiendra ensuite.";
    return "";
  }
  // « Notre secret », « ça reste entre nous » : il propose, trois fois de suite, et elle répondait par une question
  const HUSH = /(?:notre|un|ce|petit) secret(?![a-z])|rest(?:e|era|erait) entre (?:nous|toi et moi)|personne (?:ne )?(?:le |l'|n'en |en )?(?:saura|sait|doit savoir|n'a besoin)|(?:je|on) (?:ne |n'en )?(?:lui )?(?:dirai|dira|parlerai|parlera) (?:rien|pas|a personne)|(?<![a-z])en (?:secret|cachette)(?![a-z])|(?:ne|n'en) saura (?:rien|jamais)|(?:garder|conserver|cacher) (?:notre|cette|ca |cela |la )|(?:rest(?:er|e|ons|era)|soyons|on sera) (?:tres |plus |bien )?discrets?(?![a-z])|(?:histoire|relation|liaison) (?:discrete|cachee|secrete)|(?:en toute|de la|par) discretion|a l'abri des regards|sans que personne (?:le |ne |nous )?(?:sache|voie|l'apprenne)/;
  const HUSHYES = /je (?:te )?(?:le )?(?:promets|jure)|(?<![a-z])promis(?![a-z])|(?:ca|cela|tout|ce) rest(?:e|era) (?:un secret|secret|entre nous|entre toi et moi)|(?:c'est|ce sera) (?:notre|un) secret|je (?:ne )?(?:lui |n'en )?(?:dirai|parlerai) (?:rien|pas|a personne)|personne (?:ne )?(?:le |l'|n'en )?saura|je (?:garde|garderai) (?:ca|cela|ce secret|notre secret|le secret)|on (?:le |se )(?:garde|cache)|(?:je (?:serai|resterai|sais etre)|on (?:sera|restera|reste)) (?:tres |bien )?discret(?:e|s)?(?![a-z])|(?:marc|il|elle|mon mari) n'en saura rien|d'accord(?:,| pour)[^.!?]{0,30}(?:secret|entre nous)/, HUSHNO = /je ne (?:peux|veux|sais) pas (?:lui )?(?:mentir|cacher|garder)|pas de secret|je (?:vais|dois|devrai|prefere) (?:le |tout )?(?:lui )?(?:dire|avouer|parler)|je (?:le |tout )?lui dirai(?! rien| pas)/;
  /** { ask } : il l'a proposé et elle n'a pas répondu ; { deal: "oui" | "non" } : c'est réglé. */
  function pact(x) {
    if (x.members || x.cue || x.away || !x.frank || !x.tender) return null; const M = x.messages || []; let ask = -1, deal = "", when = -1;
    M.forEach((m, i) => { const f = fold(bare(m.content)).replace(/[’]/g, "'"); if (m.role === "user") { if (HUSH.test(f)) ask = i; return; } if (!i) return; sayings(m.content).forEach((z) => { if (/\?\s*$/.test(z)) return; const g = fold(z); if (HUSHNO.test(g)) { deal = "non"; when = i; } else if (HUSHYES.test(g) || ask === i - 1 && /^(?:oui|d'accord|promis|ok|entre nous)(?![a-z])|^(?:notre|un) (?:petit )?secret ?[.!…]*$|(?:garde|gardons)[- ]le/.test(g)) { deal = "oui"; when = i; } }); });
    if (deal && when > ask - 1 && !(ask > when)) return { deal }; if (deal && ask > when) return { deal, again: ask === M.length - 1 }; return ask >= 0 && M.length - 1 - ask <= 4 ? { ask: true, now: ask === M.length - 1 } : null;
  }
  const hush = (x) => { const k = x.pact; return k && k.ask ? x.user + " te propose que ce qui se passe reste entre vous. C'est à toi de répondre, et tu le fais dans cette réponse : tu acceptes, et tu dis ce que ça change pour toi" + (mate(x) ? " vis-à-vis de " + mate(x) : "") + " ; ou tu refuses, et tu dis pourquoi. Aucune question en retour : " + (x.woman ? "elle" : "il") + " attend ta décision." : ""; };
  // ---------- Ce qu'ils sont l'un pour l'autre ----------
  // « Juste pour du cul », « sans lendemain », « sans attaches », « on se met ensemble » : il propose, elle doit pouvoir dire oui ou non, selon
  // elle, et que ça tienne. Rien ne le retenait : trois réponses plus loin elle parlait de sentiments, ou redemandait ce qu'ils étaient
  // (demande de Dd, 02/01).
  const TIES = {
    cul: { re: /(?:juste|que|seulement|uniquement|rien que) (?:pour |du |le |un |de la )*(?:cul|sexe|baise|physique)(?![a-z])|juste pour le plaisir(?![a-z])|plans? (?:cul|q)(?![a-z])|sex ?-?friends?|(?:ami|amie|amis|amies) avec (?:des )?(?:avantages|benefices)|sans (?:aucune? )?(?:attaches?|engagements?|sentiments?|prise de tete|se prendre la tete|promesses?|amour)(?![a-z])|(?:purement|strictement) (?:physique|sexuel(?:le)?)|rien de serieux|pas (?:de sentiments|d'engagement|d'attaches?|une (?:vraie )?histoire d'amour)/,
      what: "une histoire juste physique, sans sentiments ni engagement", oui: "du désir et du plaisir, sans sentiments ni engagement", tenir: "pas de promesses, pas de reproches d'amoureuse, pas de « qu'est-ce qu'on est, tous les deux »", non: "une histoire juste physique, sans rien d'autre" },
    nuit: { re: /sans (?:lendemain|suite)(?![a-z])|(?:histoire|aventure|coup|femme|fille) d'un soir|(?:juste|rien que|seulement) (?:pour )?(?:cette nuit|une (?:seule )?(?:fois|nuit))(?![a-z])|une (?:seule|unique) (?:fois|nuit)(?![a-z])|(?:demain|apres),? (?:on|tu|je) (?:n'en (?:re)?parle(?:ra|rai)? plus|oublie(?:ra|rai)?)/,
      what: "une aventure sans lendemain, cette fois et pas plus", oui: "c'est pour cette fois, sans lendemain", tenir: "pas de projets ensemble, pas de « et demain ? »", non: "une aventure sans lendemain" },
    couple: { re: /(?:se (?:re)?mett(?:re|ait|e)|nous (?:re)?mettre|qu'on soit|etre(?: vraiment)?) (?:ensemble|en couple)(?![a-z])|(?:sois|deviens|etre|devenir) ma (?:copine|petite amie|compagne|femme)(?![a-z])|(?:relation|histoire) (?:serieuse|durable|officielle)|quelque chose de serieux|une vraie (?:relation|histoire)|(?:vivre|m'installer|t'installer|emmenager) (?:ensemble|avec (?:toi|moi))(?![a-z])/,
      what: "d'être ensemble pour de vrai", oui: "vous êtes ensemble, pour de vrai", tenir: "tu ne fais pas comme si rien n'était décidé", non: "de vous mettre ensemble" },
    // « Pas juste pour le cul » : ni un plan, ni encore un couple
    plus: { re: /(?<![a-z])(?!)/, what: "qu'il y ait plus que du physique entre vous", oui: "il y a plus que du physique entre vous", tenir: "tu ne fais pas comme si ça ne comptait pas", non: "qu'il y ait plus que du physique entre vous" } };
  const TNEG = /(?<![a-z])(?:pas|plus|jamais|ni|autre chose que|plus que|mieux que)(?: [a-z']+){0,4} ?$/, TREQ = /(?:embrasse|touche|regarde|goute|laisse|montre|dis|essaie|ecoute|reste|viens|dors|recommence)[- ]?(?:moi|le|la)?[^.!?,;]{0,18}$|(?<![a-z])(?:ai|as|a|avait|avais|etait|ete|fait|arrive|vue?|dit|venue?|allee?)(?![a-z])[^.!?]{0,22}$/, NIGHT1 = /sans (?:lendemain|suite)|d'un soir|cette nuit|n'en (?:re)?parle|oublie/;
  /** Ce qu'une phrase propose : « juste du cul » → cul ; « pas juste pour le cul » → couple ; « pas de relation sérieuse » → cul. */
  function tieOf(f, her) {
    for (const k of ["couple", "nuit", "cul"]) { const m = f.match(TIES[k].re); if (!m) continue; const b = f.slice(Math.max(0, m.index - 44), m.index); if (k === "nuit" && (TREQ.test(b) || her && !NIGHT1.test(f))) continue; return TNEG.test(b) ? (k === "couple" ? "cul" : "plus") : k; } return "";
  }
  const TYES = /^(?:(?:alors|mais|bon|eh bien|hm+|ah),? )*(?:oui|d'accord|ok(?:ay)?|entendu|marche conclu|parfait|tant mieux|ca (?:me|nous) (?:va|convient|plait)|moi aussi|pareil|j'accepte|je (?:suis d'accord|veux bien|te suis)|c'est (?:d'accord|oui|ce que je veux|exactement ce)|deal|vendu|promis|volontiers|avec plaisir)(?![a-z])/,
    TNO = /^(?:(?:alors|mais|ah|oh),? )*(?:non(?! plus)|jamais|pas question|hors de question|certainement pas|desolee?)(?![a-z])|je (?:refuse|ne (?:veux|peux|sais) pas (?:de ca|faire ca|ca|etre (?:ca|ton)|me (?:contenter|donner)|d'une? |de |etre une? )|ne suis pas (?:ton|une|ce genre|de celles)|ne serai (?:pas|jamais)|(?:vaux|merite|veux) (?:mieux|plus|autre chose))|ce n'est pas (?:pour moi|ce que je (?:veux|cherche))|(?:ca|cela) ne me (?:va|suffit|convient) pas/;
  /** { kind, ask, now } : proposé, sans réponse nette ; { kind, deal: "oui" | "non" } : décidé. Le dernier sujet compte. */
  function tie(x) {
    if (x.members || x.cue || x.away || !x.frank || !x.tender) return null; const M = x.messages || []; let k = "", by = "", at = -1, deal = "", when = -1;
    M.forEach((m, i) => { if (!i) return; const me = m.role === "user", S = me ? (bare(m.content).replace(/\*[^*]*\*/g, " . ").match(/[^.!?…\n]+[.!?…]*/g) || []).map(one).filter(Boolean) : sayings(m.content), F = S.map((z) => fold(z).replace(/[’]/g, "'"));
      const of = (z) => tieOf(z, !me), t = F.map(of).filter(Boolean).pop() || "";
      // La réponse à ce qui vient d'être proposé
      if (at >= 0 && by !== (me ? "lui" : "elle") && i - at <= (me ? 1 : 3)) { const no = F.some((z, j) => TNO.test(z) && !/\?\s*$/.test(S[j])), yes = F.some((z, j) => !/\?\s*$/.test(S[j]) && (TYES.test(z) && (i - at === 1 || !deal) || of(z) === k)); if (no || t && t !== k && F.some((z, j) => of(z) === t && !/\?\s*$/.test(S[j]))) { deal = "non"; when = i; if (t && t !== k && !no) { k = t; by = me ? "lui" : "elle"; at = i; deal = ""; } return; } if (yes) { deal = "oui"; when = i; return; } }
      if (t && !(deal && t === k)) { k = t; by = me ? "lui" : "elle"; at = i; deal = ""; when = -1; }
      else if (t && me && deal === "non") { at = i; by = "lui"; deal = ""; } });
    if (!k) return null; if (deal) return { kind: k, deal, when }; return by === "lui" && M.length - 1 - at <= 4 ? { kind: k, ask: true, now: at === M.length - 1, said: "" } : null;
  }
  // Comment chaque tempérament reçoit une proposition de ce genre : un penchant, jamais une réponse écrite d'avance
  const LEAN = [[/^(?:timide_romantique|reveuse|vulnerabilite_emotive|devouee|douce_maternelle|protectrice)$/, "Toi, tu t'attaches vite : tu peux trouver ça trop peu pour toi, ou l'accepter en sachant ce que ça te coûtera."],
    [/^jalouse_possessive$/, "Toi, tu ne partages pas : si tu dis oui, c'est à une condition, et tu la dis."], [/^(?:coquine|provocatrice|entreprenante_audacieuse|rebelle|clown|petillante|sportive|taquine_joueuse|sensuelle_lente)$/, "Toi, le plaisir sans complication ne te fait pas peur ; encore faut-il que ce soit ce que tu veux avec cette personne-là."],
    [/^(?:dominante|directe_assuree|fiere|calculatrice)$/, "Toi, tu poses tes règles : oui ou non, c'est toi qui dis dans quelles conditions."], [/^(?:froide_distante|mysterieuse|sarcastique|intello)$/, "Toi, tu aimes que ce soit clair : une réponse nette, sans grands mots."], [/./, "Toi, tu pèses ce que tu ressens et ce que tu risques, puis tu choisis."]];
  const tieAsk = (x) => { const k = x.tie; if (!k || !k.ask) return ""; const t = TIES[k.kind], ln = /^(?:couple|plus)$/.test(k.kind) ? "" : " " + (LEAN.find(([re]) => re.test(String(x.temper || ""))) || LEAN[LEAN.length - 1])[1];
    return x.user + " te propose " + t.what + ". Tu réponds à ça dans cette réponse, à voix haute : tu acceptes, tu refuses, ou tu acceptes à une condition que tu dis." + ln + (mate(x) ? " Et il y a " + mate(x) + "." : "") + " Les deux réponses sont bonnes, aucune question en retour, et ce que tu décides tiendra ensuite."; };
  const tieLine = (x) => { const k = x.tie; if (!k || !k.deal) return ""; const t = TIES[k.kind]; return k.deal === "oui" ? "Convenu entre vous : " + t.oui + ". Tu l'as accepté, et tu t'y tiens : " + t.tenir + ". Ça n'empêche ni la tendresse, ni ton caractère. Si ce que tu ressens change vraiment, tu le dis une fois, franchement ; et tu peux toujours dire non à ce qui se passe."
    : "Tu as refusé " + t.non + ". Tu t'y tiens sans le répéter à chaque message, tant que rien de nouveau ne te fait changer d'avis ; vous pouvez parler d'autre chose, rire, ou en rester là."; };

  // ---------- Partir ----------
  // « On va chez moi ? », « Oui, emmène-moi », puis « Non, restons encore un peu », et de nouveau à la porte : ils ne partaient jamais
  const GO = /(?<![a-z])(?:on (?:y va|part(?:ait)?|s'en va|se (?:casse|tire|sauve)|file|rentre|sort|bouge|va (?:chez|a l'|a la|au|dans (?:ta|ma|un)|ailleurs|prendre (?:un verre|l'air|la voiture)|boire|manger|diner|dejeuner|se promener|marcher))|partons|sortons|rentrons|allons(?:[- ]y|[- ]nous[- ]en| (?:chez|a l'|a la|au|ailleurs))|viens (?:chez moi|dehors|on (?:part|y va|s'en va|sort|rentre))|je t'(?:emmene|embarque)|suis[- ]moi|partir (?:ensemble|avec (?:toi|moi)|d'ici|loin)|(?:mon|le) (?:taxi|uber) (?:arrive|attend))(?![a-z])/,
    GOYES = /^(?:(?:alors|mais|bon|hm+),? )*(?:oui|ok(?:ay)?|d'accord|allons[- ]y|on y va|partons|je te suis|emmene[- ]moi|avec plaisir|volontiers|pourquoi pas)(?![a-z])|(?<![a-z])(?:emmene[- ]moi|je te suis|je viens (?:avec toi|chez toi)|on y va|partons|je (?:prends|recupere) (?:mon|ma|mes) (?:manteau|veste|sac|affaires|cles|chaussures))(?![a-z])/,
    GOBACK = /(?<![a-z])(?:restons|on reste(?! en contact)|je (?:prefere|veux) (?:rester|qu'on reste)|(?:on|je) ne (?:parts?|pars|bouge|sors|sort) (?:pas|plus)|je ne (?:veux|peux) (?:pas|plus) (?:partir|y aller|sortir|venir|te suivre|qu'on (?:parte|y aille|s'en aille|sorte))|ne partons pas|n'y allons pas|pas (?:chez toi|maintenant|tout de suite|ce soir))(?![a-z])/,
    GONE = /(?<![a-z])(?:dans la (?:rue|voiture|cour)|sur le (?:trottoir|parking|siege)|l'ascenseur|le taxi|la portiere|le moteur|dehors,|la porte (?:claque|se referme) (?:derriere|dans notre)|on (?:arrive|marche|roule)|nous (?:arrivons|marchons|roulons)|(?:je|tu) (?:franchis|passes?) (?:la|le) (?:porte|seuil)|derriere nous|devant chez (?:toi|moi))(?![a-z])/;
  /** Un départ accepté : { said, yes, back } tant qu'ils ne sont pas partis ; back : elle est revenue dessus. */
  function outing(x) {
    if (x.members || x.cue || x.away || x.sms) return null; const M = x.messages || []; let a = -1, said = "", y = -1, yes = "", back = 0;
    M.forEach((m, i) => { const f = fold(bare(m.content)).replace(/[’]/g, "'"); if (y >= 0 && i > y && GONE.test(f)) { a = y = -1; back = 0; return; }
      if (m.role === "user") { const z = (bare(m.content).replace(/[«»*]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).map(one).filter((k) => GO.test(fold(k)) && !/(?<![a-z])(?:pas|plus|jamais)(?![a-z])/.test(fold(k))).pop(); if (z) { a = i; said = z; } else if (/(?<![a-z])(?:restons|on reste|je (?:prefere|veux) rester|finalement,? non)(?![a-z])/.test(f)) { a = y = -1; back = 0; } return; }
      if (a < 0 || i - a > 5 && y < 0) return; const S = sayings(m.content).filter((z) => !/\?\s*$/.test(z)), no = S.some((z) => GOBACK.test(fold(z)) || /^non(?! plus)(?![a-z])/.test(fold(z)) && i - a === 1);
      if (no) { if (y >= 0) back++; else { a = -1; } return; } const q = S.find((z) => GOYES.test(fold(z)) && (i - a <= 1 || !/^(?:oui|ok|d'accord)/.test(fold(z)))); if (q && y < 0) { y = i; yes = q; } });
    return y >= 0 && M.length - 1 - y <= 12 ? { said: cut(said.replace(/[.\s]+$/, ""), 70), yes: cut(yes.replace(/[.\s]+$/, ""), 70), back, age: M.length - 1 - y } : null;
  }
  const outLine = (x) => { const o = x.out; if (!o) return ""; const last = fold(bare(((x.messages || []).filter((m) => m.role === "user").pop() || {}).content || "")), again = GO.test(last);
    if (o.back) return "Vous étiez d'accord pour partir (« " + o.said + " », et toi : « " + o.yes + " »), puis tu es revenue dessus" + (o.back > 1 ? ", plus d'une fois" : "") + ". Tu tranches maintenant, une bonne fois. Ou tu y vas, et dans cette réponse on vous voit partir. Ou tu restes : tu dis la vraie raison, et tu ne changes plus d'avis au message suivant. Les deux sont possibles.";
    if ((x.acting || CLOSEBY.test(last) || o.age > 4) && !again) return ""; return "Vous partez : " + x.user + " l'a proposé (« " + o.said + " »), tu as dit « " + o.yes + " ». Ça se fait dans cette réponse : tu te lèves, tu prends ce qu'il te faut, vous passez la porte. Aucun nouveau prétexte pour attendre ; si tu ne veux vraiment plus y aller, tu le dis une fois, avec la raison."; };
  // Il s'en va, et elle le retient à chaque message
  const LEAVES = /(?<![a-z])(?:je (?:dois|vais|devrais) (?:y aller|partir|rentrer|te laisser|filer)|je (?:pars|rentre|m'en vais|file)(?! (?:avec toi|dans|sur))|il faut que (?:j'y aille|je (?:parte|rentre|file))|a (?:demain|bientot|plus tard))(?![a-z])/, CLING = /(?<![a-z])(?:ne (?:pars|t'en vas?|me laisse) pas|reste(?:s)? (?:encore|avec moi|un peu|ici|la)|je ne (?:veux|voulais) pas que tu (?:partes|t'en ailles)|encore (?:une|cinq|dix) minutes?)(?![a-z])/;
  const clingLine = (x) => { if (x.members || x.cue || x.away) return ""; const M = x.messages || [], U = M.filter((m) => m.role === "user").slice(-2).map((m) => fold(bare(m.content))), H = M.filter((m) => m.role === "assistant").slice(-3).filter((m) => sayings(m.content).some((z) => CLING.test(fold(z)))).length;
    return H && U.length && LEAVES.test(U[U.length - 1]) ? "Tu lui as déjà demandé de rester, et " + x.user + " s'en va quand même. Cette fois tu " + (x.woman ? "la" : "le") + " laisses partir : un dernier geste ou un dernier mot bien à toi, et la porte se referme. Vous vous reverrez." : ""; };
  // ---------- Ce qu'il a déjà promis ----------
  // « Je reste, Lyna, aussi longtemps que tu veux », et elle redemandait « Reste », « que tu reviennes », « si tu fuis, je ne te pardonnerai pas »,
  // « la terreur qu'un matin tu ne sois plus là », vingt réponses de suite, avec « je n'ai plus à tout porter » dans toutes les pensées
  // (Lyna Hebert, 02/01). Une promesse faite est acquise, et un refrain usé sort de ce qu'elle relit comme de ce qu'elle écrit.
  const THEMES = {
    stay: { re: /(?<!(?:je|on|il|elle|qui|ca|nous|en|tu) )(?<![a-z])reste(?= ?(?:[.!…,»*]|$)| (?:encore|avec moi|ici|la(?![a-z])|un peu|cette nuit|ce soir|contre moi))|(?<![a-z])ne (?:pars|t'en vas?|me laisse|te retire|me lache) pas|(?<![a-z])(?:que|si) tu (?:restes|ne partes|repartes)(?![a-z])|ne (?:devais|devrais) pas partir|te laisser partir|que quelqu'un reste/, txt: "« reste »" },
    back: { re: /(?<![a-z])que tu (?:reviennes|m'appelles|viennes|me tiennes|(?:me )?fasses le)(?![a-z])|(?<![a-z])(?:reviens(?:-moi| me voir| demain| vite)|tu reviendras|tu vas revenir)(?![a-z])/, txt: "« que tu reviennes, que tu m'appelles »" },
    fear: { re: /(?:peur|terreur|crainte|angoisse)[^.!?]{0,14} (?:que (?:tu|ca|ce)|qu'un (?:matin|jour))|si tu (?:fuis|pars|ne tiens pas|changes d'avis|disparais|me mens)|ne me mens pas|(?:pardonnerai|remettrai) pas|ne sois plus la|tu (?:es|restes) (?:encore|toujours) la(?![a-z])|ne t'es pas evapor|(?:secret|ca) (?:ne )?(?:me|nous) (?:detrui|mange)/, txt: "ta peur d'être laissée" },
    carry: { re: /(?:tout|(?:a|de) (?:le )?) ?porter(?![a-z])|(?:etre|suis) (?:plus )?la (?:forte|raisonnable|sage)|a etre (?:forte|sage|raisonnable)|(?<![a-z])celle qui (?:tient|gere|porte|attend|range|raccompagne|donne|s'occupe)|(?:s'occupe|occupes?) de moi|celle qu'on tient|(?:me tienne|m'attend) |tout le monde avant moi|le poids de ce/, txt: "ne plus être forte ni tout porter" },
    first: { re: /pour (?:la premiere|une) fois|(?:je n'ai|je n'avais|personne ne m'a|personne ne m'avait|on ne m'a|personne n'a) (?:encore )?jamais|(?:jamais|n'ai pas) ose(?![a-z])|depuis des annees/, txt: "« pour la première fois », « je n'ai jamais »" } };
  // Une limite, un malaise : jamais retiré
  const SACRED = /(?<![a-z])(?:stop|arrete(?! pas)|attends|doucement|pas (?:ca|encore|maintenant|ce soir)|je ne (?:veux|peux) pas(?! que tu (?:partes|t'en ailles))|tu me fais (?:mal|peur)|peur de toi)(?![a-z])/;
  const phrases = (t) => (bare(t).replace(/[«»*()]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).map(one).filter(Boolean);
  const about = (t) => { const F = phrases(t).map((z) => fold(z).replace(/[’]/g, "'")); return Object.keys(THEMES).filter((k) => F.some((f) => THEMES[k].re.test(f))); };
  /** { stay, back } : ce qu'il a promis, tant qu'il ne s'en va pas. */
  function vows(x) {
    const V = {}; if (x.members || x.cue) return V; let asked1 = false;
    (x.messages || []).forEach((m, i) => { if (m.role === "assistant") { asked1 = i > 0 && about(m.content).some((k) => k === "back" || k === "fear") || asked1 && i % 4 !== 0; return; }
      const S = (bare(m.content).replace(/[«»*]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).map(one), f = fold(bare(m.content)).replace(/[’]/g, "'"); if (LEAVES.test(f) && !/(?:a )?demain/.test(f)) delete V.stay;
      S.forEach((z) => { const g = fold(z).replace(/[’]/g, "'"); if (/(?<![a-z])je reste(?:rai)?(?! pas)(?![a-z])|je ne (?:pars|partirai|te laisse(?:rai)?|vais nulle part|bouge(?:rai)?)(?: pas| plus)?(?![a-z])|(?:aussi longtemps|autant) que tu (?:veux|voudras)/.test(g)) V.stay = "qu'il reste avec toi";
        if (/je (?:reviens|reviendrai|viendrai|(?:te |t')?(?:rappelle|appelle)(?:rai)?|te donne tout|te (?:le )?(?:promets|jure))(?![a-z])|je viens(?=,| te| demain| chez)/.test(g) || asked1 && /(?<![a-z])(?:je (?:le |te le )?(?:ferai|ferais|fais|tiendrai|tiendrais|promets|jure)|promis|c'est promis|bien sur|d'accord)(?![a-z])/.test(g)) V.back = "qu'il reviendra et fera ce que tu lui as demandé"; }); });
    if (x.woman) ["stay", "back"].forEach((k) => { if (V[k]) V[k] = V[k].replace("qu'il", "qu'elle"); });
    return V;
  }
  /** Les refrains à faire taire : dits deux fois dans ses huit dernières réponses, quatre fois dans les trente, ou une seule fois quand il a promis. */
  function refrains(past, v) {
    const P = (past || []).slice(-30).map(about), n = (k, w) => P.slice(-w).filter((l) => l.includes(k)).length, ok = !!(v && (v.stay || v.back));
    return Object.keys(THEMES).filter((k) => n(k, 8) >= 2 || n(k, 30) >= 4 || n(k, 30) >= 1 && (k === "stay" && v && v.stay || k === "back" && v && v.back || k === "fear" && ok));
  }
  /** Sans ces refrains, tant qu'il reste de quoi répondre. */
  function unrefrain(t, K, min) {
    if (!K || !K.length) return t; let left = words(t); const bad = (z) => { const f = fold(z).replace(/[’]/g, "'"); return K.some((k) => THEMES[k].re.test(f)) && !SACRED.test(f); }; if (!phrases(t).some(bad)) return t;
    const cutIn = (q) => q.replace(/[^.!?…]+[.!?…]*/g, (z) => { const n = words(z); if (!bad(z) || left - n < min) return z; left -= n; return ""; }).trim();
    // « … » *Je le souffle contre ta bouche.* : sans la réplique, ce geste ne parle plus de rien
    let r = t.replace(/«([^»]*)»/g, (m, q) => { const k = cutIn(q); return words(k) ? "« " + k + " »" : "\uE020"; }).replace(/\uE020(\s*\*\s*)Je (?:te )?(?:le|l'|la|les) ?(?:dis|ai dit|souffle|murmure|répète|avoue|lâche|chuchote|promets)(?![a-zà-ÿ])[^.!?…*\n]*[.!?…]*/g, "$1").replace(/\uE020/g, "").replace(/\(([^()\n]*)\)/g, (m, q) => { const k = cutIn(q); return words(k) ? "(" + k + ")" : ""; });
    r = r.split(/(«[^»]*»|\([^()\n]*\))/).map((g, i) => (i % 2 ? g : g.replace(/[^.!?…\n*]+[.!?…]+/g, (z) => { const n = words(z); if (!bad(z) || left - n < min) return z; left -= n; return ""; }))).join("");
    return seam(r.replace(/\*\s*\*/g, "")).replace(/ {2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  }
  const vowLine = (x) => { const K = x.worn || [], V = x.vows || {}, him = x.user, q = [V.stay, V.back].filter(Boolean); if (!K.length) return "";
    const kept = q.length && K.some((k) => /^(?:stay|back|fear)$/.test(k)) ? him + " te l'a déjà promis : " + q.join(", et ") + ". C'est acquis, tu le crois et tu en profites. " : "";
    return kept + "Déjà dit, et plus dans cette réponse, ni à voix haute ni en pensée : " + K.map((k) => THEMES[k].txt).join(" ; ") + ". À la place : ce qui se passe maintenant, ce que tu vois de " + (x.woman ? "elle" : "lui") + ", ou une chose de toi qu'" + (x.woman ? "elle" : "il") + " ne connaît pas."; };
  // ---------- Adulte ----------
  // « Je ne suis plus la gamine qui te faisait des dessins », « vingt-deux ans, pas douze » : l'enfance n'a rien à faire dans ces histoires
  const KIDROLE = /^(?:fille-d-un-ami|meilleure-amie-de-ta-fille|belle-fille|babysitter|demi-soeur|etudiante|soeur-d-un-ami|amie-de-ta-soeur)$/;
  const KID = /(?<![a-z])(?:(?:la|une|ta|cette|plus|petite) (?:gamine|gosse|petite fille|fillette|mome|ado(?:lescente)?)|(?:ans,? )?pas (?:dix|onze|douze|treize|quatorze|quinze|seize|dix-sept)(?: ans)?(?= ?(?:[.!…,»*]|$))|(?:mes|des|tes) dessins|(?:vue?|regardee?|regarde) grandir|quand j'etais (?:petite|gamine|enfant|gosse|ado|au college|au lycee)|quand tu m'as (?:connue|vue) (?:petite|gamine|enfant)|(?:de|pendant|toute) mon enfance)(?![a-z])/;
  function unkid(t) {
    let left = words(t); const bad = (z) => KID.test(fold(z).replace(/[’]/g, "'")); if (!phrases(t).some(bad)) return t; const go = (q) => q.replace(/[^.!?…]+[.!?…]*/g, (z) => { const n = words(z); if (!bad(z) || left - n < 8) return z; left -= n; return ""; }).trim();
    let r = t.replace(/«([^»]*)»/g, (m, q) => { const k = go(q); return words(k) ? "« " + k + " »" : ""; }).replace(/\(([^()\n]*)\)/g, (m, q) => { const k = go(q); return words(k) ? "(" + k + ")" : ""; });
    r = r.split(/(«[^»]*»|\([^()\n]*\))/).map((g, i) => (i % 2 ? g : g.replace(/[^.!?…\n*]+[.!?…]+/g, (z) => { const n = words(z); if (!bad(z) || left - n < 8) return z; left -= n; return ""; }))).join("");
    return seam(r.replace(/\*\s*\*/g, "")).replace(/ {2,}/g, " ").replace(/^[ \t]+|[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  }

  // « Je ne sais plus où poser mes mains », « je ne sais pas quoi dire » : une fois, c'est du trouble ; douze fois, c'est du remplissage. Ce qui
  // touche à son accord (« je ne sais pas si je suis prête », « tu ne devrais pas ») n'est jamais retiré.
  const FILL = "je ne (?:sais|savais) (?:pas|plus|même plus|vraiment pas|toujours pas) (?:trop )?(?:où (?:poser|mettre|regarder|aller)|quoi (?:faire|dire|répondre|penser)|qui je suis|comment (?:faire|m'y prendre|réagir)|par où commencer|que (?:faire|dire|répondre))[^.!?…,*»)«(\\n]*";
  /**
   * Deux gestes qui se touchent après un retrait (« *…presque un souffle*\n\n*Il a franchi la porte…* ») : les étoiles du milieu étaient ôtées sans
   * rien mettre, et on lisait « un souffleIl a franchi ». Une étoile qui ferme puis une qui ouvre : deux gestes ; l'inverse : un geste vide.
   */
  function seam(t) {
    return String(t).split(/(\n+)/).map((l) => { if (l.indexOf("*") < 0) return l; let n = 0, out = "", i = 0;
      while (i < l.length) { if (l[i] !== "*") { out += l[i++]; continue; } let j = i + 1; while (j < l.length && /[ \t]/.test(l[j])) j++; if (l[j] === "*") { if (n % 2) { const a = out.replace(/[ \t]+$/, ""); out = a + (/[.!?…:;,—-]$/.test(a) ? " " : ". "); while (/[ \t]/.test(l[j + 1] || "")) j++; } i = j + 1; continue; } n++; out += "*"; i++; }
      return out; }).join("");
  }
  const FILL1 = new RegExp(FILL, "i");
  function unfill(t, min) {
    let r = t.replace(/je ne sais (?:pas|plus) (?:où poser|où mettre|quoi faire de) (mes [a-zà-ÿ]+), alors je les ([a-zà-ÿ]+)/gi, (m, w, v) => (/^J/.test(m) ? "J" : "j") + (/^[aeiouyhéèê]/.test(v) ? "'" : "e ") + v + " " + w);
    const r0 = r, n0 = words(r), cutOne = (re, to) => { r = r.replace(re, (...a) => { const m = a[0], k = typeof to === "function" ? to(...a) : to; return words(r) - words(m) + words(k) < min ? m : k; }); };
    cutOne(new RegExp("(?:,\\s*(?:et |mais |alors |car )?|\\s+(?:et|mais|car) )" + FILL + "(?=[.!?…*»)\\n,]|$)", "gi"), "");
    cutOne(new RegExp("(^|[.!?…*«(\\n]\\s*)(?:Et |Mais |Alors )?" + FILL + "[.!?…]*", "gi"), (m, a) => a);
    // « Ta bouche sur mes seins. » : il n'en reste que le début
    if (r !== r0) cutOne(/(^|[.!?…*(\n]\s*)(?:Ta|Ton|Tes) (?:mains?|doigts|bouche|lèvres|langue|queue|sexe|corps|torse|peau|souffle|regard|paumes?)(?: [a-zà-ÿ]+)? (?:dans|sur|sous|entre|contre|à travers|à l'intérieur de) [^.!?…*»)«(\n,]{3,60}[.…]?(?=\s*[*)\n]|\s+[A-ZÀ-Ý]|\s*$)/g, (m, a) => a);
    return n0 === words(r) && r === t ? t : seam(r.replace(/«\s*»|\(\s*\)/g, "")).replace(/ {2,}/g, " ").replace(/([«(*])\s*,\s*/g, "$1").replace(/^[ \t]+|[ \t]+$/gm, "").replace(/\n{2,}/g, "\n").trim();
  }
  // « Ta main dans mon pantalon, et je… » : son message à lui, recopié en tête de phrase, à chaque réponse
  const NOUNP = "(?:Ta|Ton|Tes) (?:mains?|doigts|bouche|lèvres|langue|queue|sexe|corps|torse|peau|souffle|regard|poitrine|paumes?)(?: (?:nue?s?|chaude?s?|douce?s?))?(?:,? (?:dans|sur|sous|entre|contre|à travers|à l'intérieur de|au creux de) [^.!?…*»)«(\\n]{3,60}?)+, et (?=(?:je|j'|tout|mon|ma|mes)(?![a-zà-ÿ]))";
  const heads = (t) => (bare(t).match(new RegExp("(?:^|[.!?…*(\\n]\\s*)" + NOUNP, "g")) || []).length;
  const unhead = (t, keep) => { let k = 0; return t.replace(new RegExp("(^|[.!?…*(\\n]\\s*)" + NOUNP + "([a-zà-ÿ])", "g"), (m, a, c) => (k++ < keep ? m : a + c.toUpperCase())); };

  // ---------- Ce qui est en train de se faire ----------
  // Un geste commencé par le personnage disparaissait à la réponse suivante (« ma main descend vers ta ceinture »… puis plus rien) :
  // la note ne parlait que des gestes du joueur. Le relevé des mains (leaScene.hands) lui rend ce qu'il a commencé lui-même.
  /** Elle se dédit (« tu ne devrais pas », juste après « c'est oui »), ou pense vouloir l'arrêter sans le dire. Un vrai « non » n'est pas concerné. */
  function waver(t, x) {
    const k = x.choice; if (!k || !k.near) return false; const f = fold(bare(t)); if (sayings(t).some((z) => !/\?\s*$/.test(z) && NOH.test(fold(z).replace(KEEP, " ")))) return false;
    return MUTE.test(f) || !!k.yes && /(?:tu|on|je) ne (?:devrais|devrait) pas/.test(f) || !!(x.pact && x.pact.ask && x.pact.now) && !sayings(t).some((z) => !/\?\s*$/.test(z) && (HUSHYES.test(fold(z)) || HUSHNO.test(fold(z)) || /^(?:oui|d'accord|promis|ok)(?![a-z])/.test(fold(z))));
  }
  const refused = (t) => NO.test(fold(t).replace(/ne (?:t'|me |m'|vous |s')?arrete[sz]? (?:pas|surtout|jamais)|n'arrete[sz]? (?:pas|surtout|jamais)/g, " "));
  /** { line, mine, hot } : où sont les mains, et ce qui continue. x.frank faux : rien d'intime n'est relevé. */
  function hold(x) {
    const S = window.leaScene; if (!S || !S.hands || x.away || x.sms || x.kinDuo || x.after && x.after.n >= 0 && x.after.n <= 8) return null; const G = !!x.members, N = G ? x.members.map((p) => p.first) : [], him = x.user;
    let H; try { H = S.hands(x.messages.map((m) => (m && m.role === "user" ? Object.assign({}, m, { content: tidy(m.content) }) : m)), { names: N }); } catch (_) { return null; }
    const ok = (z) => x.frank || !z.hot, two = (l) => l.map((z, i) => (l.length === 2 ? (i ? "l'autre " : "l'une ") : "") + S.place(z, z._w)).join(", "), de = (n) => (/^[AEIOUYHÀ-Ý]/.test(n) ? "d'" : "de ") + n, last = String((x.messages.filter((m) => m.role === "user").slice(-1)[0] || {}).content || "");
    // Retournée, ou soulevée : les mains d'avant ne sont plus où elles étaient
    if (!G && x.poseAge < 90) { const old = (k) => (z) => H[k].n - z.i <= x.poseAge; if (/^(?:derriere|cuillere)$/.test(x.pose)) H.elle.s = H.elle.s.filter(old("elle")).filter((z) => !/dos|torse|epaule|ventre|pector|poitrine|cuisse|taille|visage|joue/.test(z.w || z.k)); if (/^(?:portee|mur)$/.test(x.pose)) { H.elle.s = H.elle.s.filter(old("elle")); H.lui.s = H.lui.s.filter(old("lui")); } }
    // En elle, ce n'est plus la main du personnage qui le tient
    if (!G && x.act === "pénétration") { H.elle.s = H.elle.s.filter((z) => z.k !== "sexe"); if (H.elle.open && H.elle.open.i < H.elle.n) H.elle.open = null; }
    const his = H.lui.s.filter(ok).map((z) => Object.assign({}, z, { _w: G ? z.to || "" : "" })).filter((z) => !G || z._w), out = [], go = []; let hot = false;
    (G ? N : ["elle"]).forEach((n) => {
      const h = H[n], l = h.s.filter(ok).map((z) => Object.assign({}, z, { _w: him })); if (l.length) out.push((G ? "celles " + de(n) : "les tiennes") + " : " + two(l));
      const o = h.open && (x.frank || /^(?:cravate|echarpe|manteau|blouson|veste|gilet)$/.test(h.open.of || h.open.what)) ? h.open : null, live = l.filter((z) => z.hot && h.n - z.i <= 3)[0], me = G ? n : "tu";
      if (o && !(o.done && live)) { const cl = o.of || o.what, w = S.place({ pre: "x", under: cl }, him).replace(/^x /, ""), v = o.v ? o.v + " " : /^(?:cravate|echarpe|ceinture|boucle|boutons?|lacet|noeud)$/.test(cl) ? "défaire " : "ouvrir ", dv = /^[aeo]/.test(v) ? "d'" + v : "de " + v;
        go.push(o.done ? (G ? n + " vient " : "Tu viens ") + dv + w + " : c'est fait, et la suite de ce geste vient " + (G ? "d'elle" : "de toi") + ", dans cette réponse." : (G ? n + " a commencé à " : "Tu as commencé à ") + v + w + " : ça ne reste pas en l'air. Dans cette réponse on " + (G ? "la" : "te") + " voit aller au bout, à " + (G ? "sa" : "ta") + " manière, ou choisir d'arrêter."); }
      else if (live) { hot = true; go.push((G ? "Ce que la main " + de(n) + " fait à " : "Ce que ta main fait à ") + him + " vient " + (G ? "d'elle" : "de toi") + " : dans cette réponse ça continue ou ça avance, " + (G ? "en même temps que le reste" : "pendant que tu réponds au reste") + ", sans le recommencer ni en parler comme d'une envie."); }
    });
    // « Je serre tes épaules » à chaque réponse : la note rappelait l'endroit, et il était raconté de nouveau
    if (!G && out.length && !hot && !go.length) { const l = H.elle.s.filter(ok), w = l.length ? String(l[l.length - 1].w || l[l.length - 1].under || "") : "", n = w.length > 2 ? (x.past || []).slice(-4).filter((p) => fold(narrOf(p)).indexOf(w.slice(0, 5)) >= 0).length : 0; if (n >= 3) out[0] += " (déjà raconté " + (n > 3 ? "quatre" : "trois") + " fois : elles vont ailleurs, ou tu n'en parles plus)"; }
    if (his.length) out.push("celles " + de(him) + " : " + (G ? his.map((z) => S.place(z, z._w)).join(", ") : two(his)));
    if (!out.length && !go.length) return null; const stop = refused(last.replace(/\*[^*]*\*/g, " "));
    return { line: out.length ? "Les mains, à cet instant — " + out.join(" ; ") + "." : "", go: stop ? "" : go.slice(0, 2).join(" "), mine: !stop && go.length > 0, hot: hot && !stop };
  }
  /** Le geste qu'elle avait en cours n'apparaît nulle part dans la réponse. */
  const HANDY = /(?<![a-z])m(?:a|on|es) (?:autre )?(?:mains?|doigts?|pouces?|paumes?)(?![a-z])|(?<![a-z])je (?:(?:te|t'|le|la|les|l'|continue)(?: a| de)? ?)*(?:serr|resserr|caress|defai|ouvr|baiss|tir|debouton|degraf|gliss|descend|continu|enroul|mass|effleur|touch|retir|m'arret|libere|enleve|plong|branl|saisi|empoign)/;
  // … sauf si la scène est passée à la suite (« je m'empale sur toi », « je m'agenouille devant toi »)
  const MOVEDON = /m'empale|te chevauche|m'agenouille|a genoux|te prends en bouche|je te suce|(?:entres?|glisses?|enfonces?|es) en moi|m'envahi|me penetr|au fond de moi/;
  const dropped = (t, h, names) => !!(h && h.mine) && !MOVEDON.test(fold(narrOf(t))) && !HANDY.test(fold(narrOf(t))) && !(names && names.length && /(?<![a-z])s(?:a|es) (?:mains?|doigts)/.test(fold(narrOf(t))));
  /** « …, mais je veux aussi te toucher », alors que sa main y est déjà. */
  function granted(t) {
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/(?:^|(?<=[.!?…])\s*|,?\s*(?:mais|et|alors) (?:moi aussi,? )?|,\s*)(?:moi aussi,? )?(?:je veux|j'ai envie de|je voudrais|j'aimerais|laisse-moi)(?: aussi| tellement| tant)* te (?:toucher|caresser|prendre en main|sentir dans ma main)(?: aussi| moi aussi| à mon tour)*\s*([.!?…]+|$)/gi, (z, e) => (/^\s*[,mea]/.test(z) && !/^\s*(?:Moi|Je|J')/.test(z) ? e || "." : "")).replace(/\s+/g, " ").trim(); return /[A-Za-zÀ-ÿ]{2}/.test(k) ? "« " + k + " »" : m; });
  }
  // « Est-ce que je suis encore moi-même ? », « encore raisonnable ? », « Je ne sais plus qui je suis », « Je ne veux plus réfléchir » :
  // la même idée quatre réponses de suite, avec d'autres mots
  const DOUBT = /(?:encore|plus|toujours|bien) (?:moi[- ]meme|raisonnable|(?:qui|ce que) je (?:suis|fais|deviens)|(?:une )?bonne (?:mere|epouse|femme))|sans plus (?:reflechir|penser)|ne (?:veux|peux|vais|sais) plus (?:reflechir|penser|rien|m'arreter|ou j'en suis)|(?:qu'est-ce que je (?:fais|suis en train)|si (?:c'est|je fais) (?:mal|bien))|je ne me reconnais (?:pas|plus)|qui (?:de nous|suis-je)/;
  const doubts = (past) => (past || []).slice(-4).filter((p) => DOUBT.test(fold(bare(p)))).length;
  function undoubt(t, past) {
    if (teases(past) >= 2) { let w = words(t); t = t.replace(/\([^()\n]{8,}\)/g, (z) => { const n = words(z); if (!TEASE.test(fold(z)) || w - n < 22) return z; w -= n; return ""; }); }
    const d = doubts(past); if (d < 2) return t; let left = words(t);
    return t.replace(/\([^()\n]*\)|[^.!?…\n*«»()\[\]]+[.!?…]*/g, (z) => { const n = words(z); if (n > 14 || /^\(/.test(z) && d < 3 || !DOUBT.test(fold(z)) || NO.test(fold(z)) || left - n < 22) return z; left -= n; return ""; });
  }
  /** Une pensée à elle, entre parenthèses, dans la plupart des réponses : demandée chaque fois que les dernières n'en avaient pas. */
  const TEASE = /^\(\s*(?:et )?tu (?:ne |n'|m'|te |m')?(?:sais|crois|echapp\w*|as (?:vraiment |deja )?(?:oublie|perdu|touchee|dit)|es (?:si|tellement|tres)|penses|t'imagines|imagines|vas|verras|as aucune|comprends|te doutes|realises)/, teases = (past) => (past || []).slice(-3).filter((p) => (bare(p).match(/\([^()\n]{8,}\)/g) || []).some((z) => TEASE.test(fold(z)))).length;
  function thought(x) {
    // « Tu ne sais pas encore… », « Tu crois que c'est un jeu », « Tu penses que c'est toi qui mènes » : la même pensée, trois fois
    if (!x.members && teases(x.past) >= 2) return "si tu gardes une pensée pour toi, entre (parenthèses), elle parle de toi, en « je » : ce que tu ressens ou ce que tu veux vraiment, et plus de ce que " + x.user + " croit ou ne sait pas";
    const A = (x.past || []).slice(-2), has = (t) => /\([^()\n]{6,}\)/.test(bare(t)); if (A.length === 2 && A.every(has)) return "";
    const other = doubts(x.past) >= 2 ? (x.members ? "" : " ; sur " + (x.woman ? "elle" : "lui") + ", sur un détail ou sur ce qui vient ensuite, et non plus sur le fait de te reconnaître ou de réfléchir") : "";
    const had = x.members ? [] : (x.past || []).slice(-4).flatMap((p) => bare(p).match(/\([^()\n]{8,}\)/g) || []).slice(-2).map((z) => "« " + z.slice(1, -1).split(/[,.;!?…]/)[0].trim().split(/\s+/).slice(0, 8).join(" ") + " »"); const seen = had.length ? " ; tu as déjà pensé " + had.join(" et ") + ", c'est autre chose maintenant" : "";
    return x.members ? "avec une vraie pensée de l'une d'elles, entre (parenthèses), que " + x.user + " n'entend pas" : "avec une de tes pensées, courte, entre (parenthèses) : ce que tu ne lui dis pas" + seen + other;
  }
  /** Une consigne de variété, seulement si les dernières réponses montrent vraiment une répétition. */
  function variety(x) {
    const A = x.turns.filter((m) => m.role === "assistant").slice(-6).map((m) => bare(m.content)); if (A.length < 3) return "";
    const last = A.slice(-3), end = (t) => /\?\s*[»*\s]*(?:\([^()\n]*\)\s*)?$/.test(t), out = [], w = usedTics((x.past || A).slice(-4)).slice(0, 5);
    if (w.length) out.push("déjà décrits plusieurs fois, à laisser de côté : " + w.slice(0, 4).join(", "));
    const lp = loops(x.past || A); if (lp.length) out.push("formules usées, à remplacer par autre chose : " + lp.map((k) => "« " + k + " »").join(", "));
    { const m = motifs(x.past || A, (x.turns.filter((k) => k.role === "user").slice(-1)[0] || {}).content).filter((g) => !lp.some((k) => { const z = stems(k); return g.w.some((w) => z.includes(w)); })).slice(0, 2); if (m.length) out.push("images qui reviennent d'une réponse à l'autre, à laisser de côté cette fois : " + m.map((g) => "« " + g.txt + " »").join(", ")); }
    if (last.slice(-2).every(end)) out.push("tes deux dernières réponses finissaient par une question : celle-ci finit autrement");

    const U = x.turns.filter((m) => m.role === "user").slice(-2).map((m) => m.content).join(" "), pw = pets(x.past || A, U, (x.members || []).map((p) => p.first).concat([x.first || "", x.user])).filter((k) => !lp.some((z) => fold(z).indexOf(fold(k)) >= 0)); if (pw.length) out.push("mots déjà usés : " + pw.map((k) => "« " + k + " »").join(", "));
    const head = (t) => fold(t.replace(/^\[[^\]]*\]\s*:\s*/, "")).replace(/[^a-z' ]+/g, " ").trim().split(/\s+/).slice(0, 2).join(" "); if (last.length === 3 && head(last[0]) === head(last[1]) && head(last[1]) === head(last[2])) out.push("tes trois dernières réponses commencent pareil : change d'attaque");
    return out.join(" ; ");
  }
  /**
   * Groupe : à laquelle il parle. Son prénom s'il le dit ; sinon, « prends-la en main, tu verras » s'adresse encore à celle à qui
   * il parlait juste avant, ou à celle qui vient de lui poser une question. « vous » : à toutes.
   */
  function target(x) {
    const N = x.members.map((p) => p.first), U = x.turns.filter((m) => m.role === "user").map((m) => " " + fold(String(m.content).replace(/\[[^\]]*\]|\([^()]*\)/g, " ").replace(/[’‘]/g, "'")) + " "), last = U[U.length - 1] || "";
    const all = (t) => /(?<![a-z])(?:vous|votre|vos|les filles|toutes|mesdames|mesdemoiselles|venez|allez-y|[a-z]{3,}ez)(?![a-z])/.test(t.replace(/(?<![a-z])(?:chez|assez|nez)(?![a-z])/g, " ")), who = (t) => N.filter((n) => new RegExp("(?<![a-z])" + fold(n).replace(/[^a-z0-9 -]/g, ".") + "(?![a-z])").test(t));
    const h = who(last); if (h.length === 1) return { name: h[0], said: true }; if (h.length > 1 || all(last)) return { name: "", all: true };
    if (!/(?<![a-z])(?:tu|te|toi|ton|ta|tes|t'[a-z]+|prends?|viens|donne|montre|suce|dis|attends|regarde|continue|touche|embrasse)(?![a-z])/.test(last)) return { name: "" };
    for (let i = U.length - 2, k = 0; i >= 0 && k < 2; i--, k++) { const z = who(U[i]); if (z.length === 1) return { name: z[0], said: false }; if (z.length > 1 || all(U[i])) break; }
    const A = x.turns.filter((m) => m.role === "assistant").slice(-1)[0], q = A ? passages(A.content, N).filter((p) => p.who && N.includes(p.who) && /\?\s*»?\s*(?:\([^()]*\))?$/.test(p.text)) : []; return { name: q.length ? q[q.length - 1].who : "", said: false };
  }
  /** Groupe : un passage par femme, et laquelle commence (celle à qui il parle ; sinon, pas toujours la même). */
  function turnOrder(x) {
    const N = x.members.map((p) => p.first), T = target(x), last = (x.past || []).slice(-2).map(opener), big = N.length > 2;
    const first = T.name || (last.length === 2 && last[0] && last[0] === last[1] && N.includes(last[0]) ? N[(N.indexOf(last[0]) + 1) % N.length] : ""), order = first ? [first].concat(N.filter((n) => n !== first)) : N;
    const R = (x.past || []).slice(1).slice(-2), gone = R.length ? N.filter((n) => n !== first && R.every((t) => t.indexOf("[" + n + "]") < 0)) : [];
    return (big ? (T.all ? "deux ou trois passages, un par femme" : "deux passages, pas plus, pour celles que ce moment concerne ; les autres, on les aperçoit chez elles") : "deux passages, [" + order[0] + "] : … puis, à la ligne, [" + order[1] + "] : …") + " ; « je » = celle dont le prénom ouvre le passage, « tu » = " + x.user + ", dans les gestes et les pensées aussi" + (first ? " ; " + first + " commence" + (T.name ? (T.said ? ", c'est à elle qu'il parle" : ", c'est toujours à elle qu'il parle") + " : elle répond à sa phrase et fait ce qu'elle décide d'en faire" : ", cette fois") : "") + (gone.length ? " ; on n'a pas entendu " + gone[0] + " depuis un moment, elle a son passage" : "");
  }
  /** Longueur demandée : la réponse suit le message du joueur et ne grandit plus d'un message à l'autre. */
  function size(x, said) {
    const G = !!x.members, big = G && x.members.length > 2, n = words(said), prev = x.turns.filter((m) => m.role === "assistant").slice(-1).map((m) => words(m.content))[0] || 0, lim = G ? (big ? 150 : 120) : 110;
    const [a, b] = prev > lim || n <= 3 ? (G ? [big ? 80 : 60, big ? 130 : 110] : [45, 90]) : G ? [big ? 90 : 70, lim] : [60, lim];
    return (G ? "" : "deux ou trois paragraphes courts, ") + a + " à " + b + " mots";
  }

  // ---------- Rappels et remplissage ----------
  const SW = /^(?:avec|dans|comme|pour|mais|sans|cette|entre|elle|elles|tout|toute|plus|encore|toujours|quand|meme|puis|vers|contre|juste|presque|leur|leurs|sont|etre|avoir|fait|faire|peut|quelque|chose|trop|bien|instant|legerement|doucement|lentement)$/;
  const stems = (t) => (fold(t).match(/[a-z]{4,}/g) || []).filter((w) => !SW.test(w)).map((w) => w.slice(0, 5));
  /**
   * Retire ce que la réponse redit : posture, tenue et regard déjà décrits juste avant (« Je reste assise, mains jointes sur
   * mes genoux »), son dernier mot répété en écho ; puis, si c'est encore trop long, les petits gestes déjà vus.
   * o : { past[], said, max, group }
   */
  function tighten(text, o) {
    const past = (o.past || []).slice(-3), P = new Set(past.flatMap((p) => stems(narrOf(p)))), his = new Set(stems(o.said || "")); let t = String(text || ""); const t0 = t; if (!past.length) return t;
    const floor = o.group ? 60 : 40, narr = () => (narrOf(t).match(/[A-Za-zÀ-ÿ]+/g) || []).length;
    const drop = (test) => { t = t.split("\n").map((l0) => { const hd = (l0.match(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*/) || [""])[0], l = l0.slice(hd.length); return hd + l.split(/(«[^»]*»|\([^()\n]*\))/).map((g, i) => (i % 2 ? g : g.replace(/[^.!?…*\n]+[.!?…]*/g, (s) => { const n = words(s); return n && words(t) - n >= floor && narr() - n >= 8 && test(s) ? (t = t.replace(s, ""), "") : s; }))).join(""); }).join("\n"); };
    drop((s) => { const k = stems(s); if (k.length < 3 || k.some((w) => his.has(w) && !P.has(w))) return false; return k.filter((w) => P.has(w)).length / k.length >= 0.68; });
    // « Je sens…, et je reste assise, les mains toujours jointes sur mes genoux. » : la fin de phrase seulement
    if (!o.group && past.some((p) => tics(p).includes(TICS[5][0]) || tics(p).includes(TICS[0][0]))) t = t.replace(/([^.!?…*«»()\n]{25,}?),?(?: et|,) je (?:reste|me tiens|demeure|ne bouge)(?![\wÀ-ÿ])[^.!?…*«»()\n]*(?=[.!?…])/g, "$1");
    // « Depuis si longtemps… » *Je répète presque sans voix.* : son message renvoyé en écho, quand elle dit autre chose ensuite
    if (!o.group && (t.match(/«[^»]+»/g) || []).length > 1) { const said = fold(o.said || "").replace(/[^a-z0-9]+/g, " "); t = t.replace(/^([\s\S]*?)«([^»]*)»/, (m, a, q) => { const k = fold(q).replace(/[^a-z0-9]+/g, " ").trim(); const z = stems(q); return k && words(q) <= 5 && (said.indexOf(k) >= 0 || /(?:…|\.\.\.|\?)\s*$/.test(q) && z.length && z.every((w) => his.has(w))) ? a : m; }); if (!/^[\s\S]*?«/.test(t)) return text; drop((s) => /(?<![a-zà-ÿ])(?:je|j') ?(?:te )?répète/i.test(s)); }
    // (le pas en arrière change la position : signalé dans la note, jamais retiré)
    { const worn = usedTics(past).filter((k) => k !== "le pas en arrière"); if (worn.length) drop((s) => words(s) <= 18 && tics(s).some((k) => worn.includes(k)) && stems(s).filter((w) => his.has(w)).length < 2); }
    if (words(t) > o.max) { const seen = usedTics(past.concat([narrOf(t)])).filter((k) => k !== "le pas en arrière"), one1 = (s) => words(s) <= 16 && tics(s).some((k) => seen.includes(k)); const before = words(t); drop((s) => words(t) > o.max && one1(s)); if (words(t) < before * 0.55) return text; }
    if (t !== t0) t = t.replace(/(\*\s*|[.!?…]\s+)(?:Au lieu de cela|À la place|Au contraire),? ([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase());
    return t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? "*" + i.trim() + "*" : /\n/.test(i) ? "\n" : "")).replace(/\n[ \t]*\n+/g, "\n").replace(/^\s+|\s+$/g, "").replace(/(«[^»\n]*?)[ \t]*»[ \t]*\n[ \t]*«[ \t]*(?=[^»\n]*»)/g, (m, a) => (t0.indexOf(m) >= 0 ? m : a + " "));
  }

  // Un refus, une limite, une pause demandée ne sortent jamais de ce qui est relu
  const NO = /(?<![a-z])(?:non|stop|arrete|attends|pas (?:ce soir|maintenant|ici|question)|je ne (?:veux|peux|devrais) pas|laisse-moi)(?![a-z])/;
  /** Ce qu'elle relit d'elle-même : sans ce qu'elle avait déjà écrit juste avant. Elle imitait ses propres boucles. */
  // « je recule d'un pas pour rompre le contact » : l'autre moitié de la boucle. Jamais dans une réponse où elle refuse, ni quand il lui demande de l'espace
  const BACK = /(?<![a-z])(?:recule|recule encore|fais un pas en arriere|me recule)(?: \w+)? (?:d'un (?:pas|pouce|peu|centimetre)|de quelques)|un pas en arriere|romp\w* le contact/;
  const backs = (past) => (past || []).slice(-6).filter((p) => BACK.test(fold(narrOf(p)))).length;
  function unback(t, min) {
    if (NO.test(fold((bare(t).match(/«[^»]*»/g) || []).join(" "))) || !BACK.test(fold(narrOf(t)))) return t; let left = words(t);
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { if (!BACK.test(fold(z))) return z; const n = words(z);
      const m = z.match(/^(\s*[\s\S]{12,}?)(?:,? (?:puis|et)|,) (?:je (?:me )?(?:recule|fais un pas en arrière)|avant de reculer|romp\w+ le contact|en reculant)[^.!?…*]*([.!?…]*)$/i); if (m && !BACK.test(fold(m[1])) && left - n + words(m[1]) >= min) { left -= n - words(m[1]); return m[1] + (m[2] || ""); }
      if (n <= 14 && /^\s*je (?:me )?(?:recule|fais un pas)/i.test(z) && left - n >= min) { left -= n; return ""; } return z; }))).join("");
  }
  function lean(text, past, floor) {
    const near6 = (past || []).slice(-5), P = new Set(near6.flatMap((p) => stems(narrOf(p)))), said = new Set(near6.flatMap((p) => sents((bare(p).match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, " ")).map(keyOf))); let left = words(text);
    // Une vraie boucle (quatre mots de suite déjà lus dans deux réponses) sort toujours ; le reste seulement si la réponse garde sa longueur
    const four = (z) => { const w = keyOf(z).split(" ").filter(Boolean), o = new Set(); for (let i = 0; i + 4 <= w.length; i++) o.add(w.slice(i, i + 4).join(" ")); return o; }, seen4 = {}; if (floor > 22) near6.forEach((p) => four(narrOf(p)).forEach((g) => { seen4[g] = (seen4[g] || 0) + 1; })); const least = (z) => (floor > 22 && Array.from(four(z)).some((g) => seen4[g] >= 2) ? 22 : floor || 22);
    const t = String(text || "").split("\n").map((l0) => { const hd = (l0.match(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*/) || [""])[0], l = l0.slice(hd.length);
      return hd + l.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^\(/.test(g)) return g; const q = /^«/.test(g), b = q ? g.slice(1, -1) : g;
        const k = b.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { const n = words(z); if (!n || left - n < least(z)) return z; const st = stems(z), out = q ? said.has(keyOf(z)) && !NO.test(fold(z)) : st.length < 3 ? (fold(z).match(HOLD) || []).length > 0 && P.size > 0 && st.every((w) => P.has(w)) : st.filter((w) => P.has(w)).length / st.length >= 0.6; if (out) { left -= n; return " "; } return z; });
        return q ? (/[A-Za-zÀ-ÿ0-9]/.test(k) ? "« " + k.replace(/\s+/g, " ").trim() + " »" : "") : k; }).join(""); }).join("\n");
    return t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? "*" + i.replace(/[ \t]{2,}/g, " ").trim() + "*" : "")).replace(/[ \t]{2,}/g, " ").replace(/\n[ \t]*\n+/g, "\n").replace(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*$/gm, "").replace(/\n{2,}/g, "\n").trim();
  }
  /** « *Je relève le menton.* Tu vas me laisser comme ça longtemps ? » : la parole reprend ses guillemets (l'accueil n'en avait pas). */
  function quoted(t) {
    if (/«/.test(t) || !/\*[^*]+\*/.test(t)) return t;
    return t.split("\n").map((l) => { const hd = (l.match(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*/) || [""])[0]; return hd + l.slice(hd.length).split(/(\*[^*]*\*|\([^()\n]*\))/).map((g, i) => (i % 2 || !/[A-Za-zÀ-ÿ0-9]/.test(g) ? g : " « " + g.trim().replace(/^["“”]|["“”]$/g, "") + " » ")).join("").trim(); }).join("\n");
  }

  /** Message court du joueur (« Ah oui ? », « Venez le mesurer vous-mêmes ») : la question qu'on vient de lui poser, pour qu'on sache de quoi il parle. */
  function after(x) {
    const l = x.turns, u = l[l.length - 1], a = l[l.length - 2]; if (!u || !a || u.role !== "user" || a.role !== "assistant" || words(u.content) > 14) return "";
    const said = bare(a.content).match(/(?:\[[^\]\n]+\]\s*:\s*)?[^\n]*«[^»]*»/g) || [], last = said.slice(-2).reverse().find((k) => /\?\s*»?\s*$/.test(k)); if (!last) return "";
    const who = (last.match(/^\[([^\]]+)\]/) || [])[1] || ""; if (x.members) { const T = target(x); if (T.name && who && T.name !== who) return ""; } const q = (((last.match(/«([^»]*)»[^«]*$/) || [])[1] || "").match(/[^.!?…]+\?/g) || []).pop(); if (!q || words(q) < 3) return ""; const fu = fold(bare(u.content)).replace(/^[^a-z]+/, "");
    // « Chut et montre-moi », « Merci, et toi aussi » : ce n'est pas une réponse à sa question
    if (/^(?:chut|merci)/.test(fu) || !/^(?:oh |ah |hm+ |bah |ben )*(?:oui|non|si|ouais)(?![a-z])/.test(fu) && (asked(u.content) && !ASKW.test(fold(one(q))) || /(?:(?<![a-z])non|hein|n'est[- ]?ce pas|pas vrai|d'accord) ?\?$/.test(fold(one(q))))) return "";
    return "[" + x.user + " répond à " + (who || "ta question") + (who ? ", qui demandait" : "") + " « " + one(q) + " » : son message parle de ça.]";
  }

  // « Quel est ce pari ? », « Le nom ? » : « tu l'auras quand tu auras fini », puis « le vrai nom… », et on ne le savait jamais (Kenza Guillot, 29/12)
  const ASKW = /(?<![a-z])(?:quel(?:le)?s?|quoi|pourquoi|comment|qui (?:est|c'est|t|a|etait)|quand (?:est|tu|on)|ou (?:est|tu|on|ca|c'est)|combien|lequel|laquelle|lesquel(?:le)?s|qu'est[- ]ce|c'est[- ]?a[- ]?dire|raconte|explique|dis[- ]moi)(?![a-z])/;
  function question(text, prev) {
    const raw = bare(text).replace(/\*[^*]*\*|\([^()]*\)|\[[^\]]*\]/g, " . ").replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/(tu aimes?) tu (?=[a-zà-ÿ]+(?:er|ir|re)(?![\wÀ-ÿ]))/gi, "$1 te ");
    // « … tu as aimé ça n'est ce pas » : une question sans point d'interrogation, au bout d'une longue phrase
    { const m = raw.match(/(?<![\wÀ-ÿ])((?:tu|t'as|t'es|ça|c'est|on)(?![\wÀ-ÿ])[^,.!?]{3,60}?)[ ,]+(?:n'est[- ]ce pas|hein|pas vrai|non|tu ne trouves pas)\s*[?.!]*\s*$/i); if (m && words(m[1]) >= 2) { const k = m[1].split(/ (?=(?:tu|t'as|t'es|ça|c'est|on) )/i).pop(); return one(k) + " ?"; } }
    const S = (raw.match(/[^.!?…\n]+[.!?…]*/g) || []).map((z) => one(z)).filter((z) => words(z));
    const own = new Set((fold((bare(prev || "").match(/«[^»]*»/g) || []).join(" ")).match(/[a-z]{3,}/g) || []).filter((w) => !SW.test(w)));
    const q = S.filter((z) => { const f = fold(z).replace(/n'importe (?:quoi|qui|ou|comment|quand|quel\w*)/g, " "); if (!f.trim()) return false; if (!/\?/.test(z) && /^(?:[a-z']+ )?(?:je (?:ne |n')?(?:sais|vois|comprends|me demande|t'explique|te raconte)|comment tu es)(?![a-z])/.test(f)) return false; if (/^(?:et )?si je (?:ne |n')?/.test(f.replace(/^et /, "et ")) && words(z) >= 4) return true; if (ASKW.test(f)) return /\?/.test(z) || /^(?:[a-z']+ ){0,4}(?:quel|quoi|pourquoi|comment|raconte|explique|dis[- ]moi|qu'est)/.test(f); return /\?/.test(z) && words(z) <= 4 && (f.match(/[a-z]{3,}/g) || []).some((w) => own.has(w)); }).pop();
    // « je me rapproche comment ça Hélène ? », « …, me rapproche un peu de toi alors pourquoi tu attendais ? » : la question seule
    const only = (z) => {
      const own1 = /(?<![\wÀ-ÿ])(?:je|me|mes|ma|mon|j')(?![\wÀ-ÿ])/i, l = [...z.matchAll(/(?<![\wÀ-ÿ])(?:quel(?:le)?s? |pourquoi|comment|combien|qu'est[- ]ce|c'est quoi|(?<!(?:toi|moi|celle|celui|voilà|elle|lui|ce) )qui (?:est|c'est)|où (?:est|tu|on))/gi)].filter((m) => m.index > 0 && (words(z.slice(0, m.index)) >= 3 || own1.test(z.slice(0, m.index))) && !/(?<![\wÀ-ÿ])(?:de|à|a|sur|avec|pour|sais|dire|dis-moi|savoir|vois)\s*$/i.test(z.slice(0, m.index))).pop(); if (l) return z.slice(l.index);
      // « me rapprochant encore, … et à quoi tu pensais ? », « je caresse ta cuisse lentement et toi tu as envie de quoi ? »
      const k = z.search(/(?<![\wÀ-ÿ])et (?=(?:[aà] quoi|ça te|sa te|toi )[^?]*\?)(?![\s\S]*(?<![\wÀ-ÿ])et (?:[aà] quoi|ça te|sa te|toi ))/i); return k > 0 && own1.test(z.slice(0, k)) ? z.slice(k + 3) : z; };
    return q ? only(q).replace(/^(?:(?:ah|oh|eh|et|bien|bah|ben|bon|oui|ouais|alors|mais|donc|hmm+)[ ,!]+)+/i, "").replace(/[ ,]*(?:dis|raconte|explique)[- ]moi(?=\s*\??\s*$)/i, "").replace(/\s+,/g, ",").replace(/(?:\s*\?)+/g, " ?").replace(/[\s,.]+$/, "") : "";
  }
  // « Dis oui d'abord. À voix haute. Et je te dirai le prix de son pari » : il dit oui, et elle pose une nouvelle condition, quatre fois
  const COND = /(?<![a-z])(?:dis(?:[- ](?:moi|le))?(?: donc)? (?:juste |simplement |d'abord )?["“« ]*oui|dis[- ]le|demande[- ](?:le[- ])?moi|supplie[- ]moi|quand tu (?:auras|m'auras) (?:dit|promis|demande|accepte|repondu)|si tu (?:me )?(?:dis oui|acceptes|promets|(?:le )?demandes)|promets[- ]moi|(?:oui|non) d'abord|toujours pas dit oui)(?![a-z])/, GAVE = /(?<![a-z])(?:oui|ouais|d'accord|promis|je (?:te )?(?:promets|le jure|dis oui|supplie|demande)|s'il te plait|j'accepte|ok|okay)(?![a-z])/;
  function owed(x) {
    if (x.members || x.away || x.cue) return ""; const M = x.messages || [], last = M.filter((m) => m.role === "user").pop(); if (!last) return ""; const i = M.lastIndexOf(last), her = M.slice(0, i).filter((m) => m.role === "assistant").slice(-1)[0]; if (!her) return "";
    const said = (bare(her.content).match(/«[^»]*»/g) || []).join(" "), S = said.replace(/[«»]/g, " ").match(/[^.!?…]+[.!?…]*/g) || [], c = S.map(one).filter((z) => COND.test(fold(z))).pop(); const u = fold(bare(last.content)); if (!c || !GAVE.test(u) || /(?<![a-z])(?:pas dis oui|dis non|non)(?![a-z])/.test(u)) return "";
    return "[Tu avais posé une condition : « " + cut(c, 90) + " ». " + x.user + " vient de la remplir. À toi de tenir ta part, dans cette réponse : ce que tu gardais pour toi, tu le dis ; ce que tu annonçais, tu le fais. Pas de nouvelle condition. Et si tu as changé d'avis, dis-le franchement, avec la raison.]";
  }
  function answer(x) {
    if (x.away || x.cue) return ""; const M = x.messages || [], U = M.filter((m) => m.role === "user"), last = U[U.length - 1], pi = M.lastIndexOf(last), prev = (M.slice(0, pi).filter((m) => m.role === "assistant").pop() || {}).content; if (!last) return "";
    // « dis moi tout Kenza », « oui dis moi » : une demande d'explication, comme une question
    const w = asked(typed(bare(last.content), x.absents || [])), q0 = question(last.content, prev), tell = /^(?:raconte|dis|explique|repete)/.test(fold(w)), q = tell && (!q0 || words(q0) < 4 || !/\?/.test(q0)) ? w : q0; if (!q || words(q) > 22) return ""; const b4 = U[U.length - 2], was = b4 ? question(b4.content, (M.slice(0, M.lastIndexOf(b4)).filter((m) => m.role === "assistant").pop() || {}).content) : "", tells = U.slice(-5, -1).filter((m) => question(m.content, "") || /^(?:raconte|dis|explique)/.test(fold(asked(m.content)))).length, asks = U.slice(-5, -1).map((m) => question(m.content, "") || "").filter(Boolean), kq = stems(q),
      // « Ce n'est pas la première fois » : la même question, pas n'importe laquelle (« Tu bois quoi ? », puis « Qu'est-ce que tu ressens pour moi ? »)
      again = !/^(?:et )?si /i.test(q) && (tell ? !!was || tells > 0 : !!was && words(q) <= 2 || kq.length > 0 && asks.some((p) => stems(p).some((w) => kq.includes(w))));
    const T = x.members ? target(x).name : "", soft = !x.members && x.tier <= 1;
    if (/^(?:et )?si je/i.test(q)) return "[" + x.user + " demande : « " + q + " » : " + (x.members ? (T || "l'une d'elles") + " dit" : "tu dis") + " ce qui arriverait, avec ses mots à " + (x.members ? "elle" : "toi") + ", sans reprendre la phrase.]";
    // « Ça me semble bien, non », « voilà qui est mieux, n'est-ce pas ? » : il n'attend aucune révélation. « Tu le veux, n'est-ce pas ? » : oui ou non.
    // « Peur ? » : il reprend son mot à elle. Tous recevaient « la réponse vient maintenant, claire et concrète (qui, quoi, pourquoi) »
    if (!tell && (!ASKW.test(fold(q)) && !/^(?:le|la|les|l'|un|une|son|sa|ses) ?[a-zà-ÿ]+(?: [a-zà-ÿ]+)? ?\?$/i.test(q) || /^(?:voila|ca|c'est|on|il|elle)(?![a-z]).*(?:n'est? ce pas|hein|pas vrai) ?\?*$/.test(fold(q)))) {
      if (/(?:n'est[- ]?ce pas|n'es ce pas|hein|pas vrai|(?<![\wÀ-ÿ])non)\s*[?.!]*\s*$/i.test(bare(last.content).replace(/[’‘]/g, "'")) && !/^(?:tu|t'|vous)(?![a-zà-ÿ])/i.test(q)) return "";
      return "[" + x.user + (words(q) <= 4 && !/^(?:tu|t'|vous)(?![a-zà-ÿ])/i.test(q) ? " reprend " + (T ? "les mots " + (/^[AEIOUYHÀ-Ý]/.test(T) ? "d'" : "de ") + T : x.members ? "vos mots" : "tes mots") + ", « " + q + " » : " + (x.woman ? "elle" : "il") + " veut comprendre. " + (x.members ? "Elle s'explique" : "Tu t'expliques") + ", simplement.]" : (T ? " demande à " + T : x.members ? " leur demande" : " te demande") + " : « " + q + " » : " + (x.members ? "la réponse le dit" : "ta réponse le dit") + " franchement, oui, non ou pas encore, à " + (x.members ? "leur" : "ta") + " manière.]");
    }
    return "[" + x.user + (T ? " demande à " + T : x.members ? " leur demande" : " te demande") + " : « " + q + " »" + (again ? ", et ce n'est pas la première fois qu'" + (x.woman ? "elle" : "il") + " cherche à savoir" + (tells >= 2 ? " : le mystère a assez duré" : "") : "") + ". La réponse vient maintenant, claire et concrète (qui, quoi, pourquoi), fidèle à " + (x.members ? "leur" : "ton") + " histoire. " + (soft ? "Si c'est trop tôt pour tout dire, dis-en une vraie part, ou dis franchement que tu ne veux pas en parler" : (x.members ? "Taquiner" : "Tu peux taquiner") + (x.members ? " en le disant, oui, ou refuser franchement" : " en le disant, ou refuser franchement")) + " ; ne promets pas de le dire plus tard.]";
  }
  // « Bah entre, rentre donc », « assis toi », « venez le mesurer vous-mêmes » : il lui demande de FAIRE quelque chose, et ça doit se voir
  const DO_IT = "entre(?! (?:nous|toi|vous|eux|elles|les|le|la|deux|mes|tes|ses|temps|autres))|entrez|rentrez?|viens|venez|approchez?|assieds|assis(?= toi)|assois|asseyez|installez?|posez?|suis(?=[- ]moi)|suivez|restez?|attends|attendez|racontez?|dis(?=[- ](?:moi|nous|lui))|dites|expliquez?|regardez?|ecoutez?|donnez?|montrez?|prends|prenez|bois|buvez|mangez?|goutez?|embrassez?|enlevez?|retirez?|ote|fermez?|ouvrez?|tournez?|retournez?|allongez?|couchez?|mets|mettez|touchez?|caressez?|deshabillez?|sers|servez|appelez?|appelle|arretez?|lachez?|continuez?|parlez?|dansez?|sors|sortez|pars|partez|va(?= )|vas[- ]y|allez(?=[- ](?:y|vous))|reposez?|laissez?|fais|faites|mesurez?|verifiez?|choisis|choisissez|devinez?|prouvez?|essaie|essayez|aidez?|leve|levez|relevez?|detends|calmez?|souris|repete|repetez|recommencez?|depeche|promets|jure|avouez?|guidez?|serrez?|tiens(?=[- ]moi)";
  const LEADIN = "(?:(?:bah|ben|beh|bon|bien|vraiment|vas|allez|aller|alors|oui|non|ok|okay|ouais|eh bien|et bien|he bien|hein|he|hey|oh|ah|maintenant|d'accord|mais|et|puis|stp|s'il te plait|vas[- ]y|tiens|donc|juste|[a-z]+,)[ ,.!…]*)*";
  /** Ce qu'il lui demande de faire, mot pour mot (« entre , rentre donc »), ou "". */
  function asked(text) {
    const raw = bare(text).replace(/\*[^*]*\*|\([^()]*\)|\[[^\]]*\]/g, " . ").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim(); if (!raw) return "";
    const f = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); if (f.length !== raw.normalize("NFC").length) return "";
    // « Je veux que tu cesses de me retenir et que tu m'embrasses » : dit en toutes lettres, et elle répondait « Tu crois que je te retiens ? »
    const w = /(?:^|[.!?;…,] ?|(?<![a-z])(?:non|oui|mais|et|alors|kira) )je (?:veux|voudrais|souhaite|desire)(?: juste| simplement| vraiment| seulement)? (que tu (?!(?:sois|saches|penses|crois|croies|comprennes|aies|le saches|me croies)(?![a-z]))[^.!?;…»"]{3,110})/.exec(f); if (w && !/(?:pas|plus|jamais) que tu/.test(w[0])) return one(raw.normalize("NFC").slice(w.index + w[0].length - w[1].length, w.index + w[0].length)).replace(/\s+,/g, ",").replace(/[\s,]+$/, "");
    const m = new RegExp("(?:^|[.!?;…«\"] ?|, ?)" + LEADIN + "((?:" + DO_IT + ")(?![a-z])[^.!?;…»\"]{0,90})").exec(f); if (!m) return "";
    const at = m.index + m[0].length - m[1].length;
    // « je t'allonge sur le canapé, et retire lentement ton pantalon » : c'est lui qui le fait, il ne lui demande rien
    if (/(?<![a-z])(?:je |j')[^.!?;…]*(?:,|(?<![a-z])(?:et|puis))\s*$/.test(f.slice(0, at)) && /(?<![a-z])(?:et|puis)\s*$/.test(f.slice(0, at)) && !/^[a-z]+[- ](?:moi|toi|nous|donc|vite)(?![a-z])/.test(m[1])) return "";
    return one(raw.normalize("NFC").slice(at, at + m[1].length)).replace(/[ ,]+(?:ma voix|(?:m(?:a|es|on)|les|une|l'une de mes) (?:autres? )?(?:mains?|doigts|queue|bouche|lèvres|bras|corps|torse)|et je |puis |alors que |avant qu|h+m+|c'est (?:si|trop|tellement)|tes mains (?:douces?|me|sont)|mais (?:je|tu|il|ça|c'est|moi|ya|y a|pas)|parce que|car je|(?:[A-ZÀ-Ý][a-zà-ÿ]+ )?je (?:continue|glisse|te|me|pose|passe|prends|retire|caresse|embrasse|descends|remonte|serre))(?![\wÀ-ÿ])[\s\S]*$/i, "").replace(/^([\s\S]{40,72})\s[\s\S]*$/, "$1…").replace(/\s+([,])/g, "$1").replace(/[\s,]+$/, "");
  }

  // ---------- Son geste, vu par elle ----------
  // « ma main remonte pour caresser ta cuisse, mes lèvres capturent les tiennes » donnait « Tu prends ma lèvre entre tes doigts »
  // et « Ma paume reste sur ta cuisse » : le modèle confondait les corps. Son geste est redit du point de vue du personnage.
  const V3 = { ai: "a", vais: "va", fais: "fait", dis: "dit", peux: "peut", veux: "veut", suis: "est", vaux: "vaut" };
  const third = (v) => { const k = v.toLowerCase(); return V3[k] || (/(?:ds|ts|cs)$/.test(k) ? v.slice(0, -1) : /[aiouyeéè]?[a-zà-ÿ]s$/.test(k) && !/es$/.test(k) ? v.slice(0, -1) + "t" : v); };
  /**
   * Il écrit le geste et la parole à la suite, sans rien entre les deux (« je pose ma main sur la tienne eh bien je ne sais pas , a toi de me dire »).
   * La note racontait tout au « il » : « il ne sait pas, à toi de se dire Hélène », « ça se touche énormément ». Seuls les gestes y restent.
   */
  const TALKS = "(?:alors(?! qu)|oui|non(?! plus)|eh bien|et bien|bien s[uû]r|h+m+|oh|ah|ho|mais(?! (?:ma|mes|mon) )|et toi|mais toi|et ça|ça|sa (?:me|te|reste)|c'est|c'était|ces? (?:mieux|bien)|ne t'|n'est|tu|t'(?:es|as)|regardes?(?!r)|montre|laisse[- ]|parce que|car|[aà] toi|merci|je (?:dois|veux|voudrais|crois|pense|sais|suis(?! (?:ton|ta|tes) )|te (?:veux|comprends|l'ai|vois|le)|dirais?|vois|ne|n'|vais|connai[st]|compte|comprends|le (?:sais|vois|veux)|tiendra\\w*)|j'(?:espère|adore|aime|ai|avais|imagine|en)|j ai|et je (?:dois|crois|te veux|veux|le vois|ne)|viens|vas[- ]y|allons|allez|crois|dis[- ]moi|moi (?:aussi|je)|toi (?:aussi|et moi)|quand tu|comme (?:tu|la femme)|(?:juste|enfin) (?:toi|nous)|qui cela|jolie?|peux? importe|promis|voilà|attends?|embrasse|continue|on )(?![a-zà-ÿ])";
  const ACTS = "(?:puis (?:je|j'|mes|ma|mon)|(?:et |alors que |pendant que |tandis que )?(?:mes|ma) (?:autres? )?(?:mains?|doigts|lèvres|bouche|langue|pouce)|alors que (?:je|j'|nos)|(?:et |, )je (?:glisse|pose|passe|te|t'|me|retire|remonte|descends|prends|caresse|embrasse|saisis))(?![a-zà-ÿ])";
  function deeds(g) {
    g = g.replace(/(?<![\wÀ-ÿ])t'as (?=(?:petite )?(?:culotte|jupe|robe|chatte|main|bouche|jambe|cuisse|nuque|poitrine|taille|joue))/gi, "ta ");
    const out = []; let rest = " " + g, on = true; const T = new RegExp("(?<!(?<![\\wÀ-ÿ])(?:que|qu'|où|dont|si|pour|quand|sans|de|à|comme|puis|tu|je|il|te|me|en|y|on|la|le|les|nous|vous|ne))(?:[ ,.;!?…]+)(?=" + TALKS + ")", "i"), A = new RegExp("(?:[ ,.;!?…]+)(?=" + ACTS + ")", "i");
    for (let k = 0; k < 12 && rest.trim(); k++) { if (on) { const head = rest.match(/^\s*\S+(?:\s+\S+){0,2}/)[0].length, m = rest.slice(head).match(T); if (!m) { out.push(rest); break; } out.push(rest.slice(0, head + m.index)); rest = rest.slice(head + m.index + m[0].length); on = false; } else { const m = rest.match(A); if (!m) break; rest = rest.slice(m.index).replace(/^[ ,.;!?…]+/, " "); on = true; } }
    return out.map((z) => z.trim().replace(/[ ,.;!?…]+$/, "")).filter((z) => words(z) > 1).join(", ");
  }
  function seenBy(raw, o) {
    const src = tidy(String(raw || "").replace(/\[[^\]]*\]|\([^()]*\)|«[^»]*»/g, " ").replace(/[’‘]/g, "'")), st = src.match(/\*[^*]+\*/g); let g = (st ? st.map((k) => k.slice(1, -1)).join(", ") : src).replace(/\s+/g, " ").trim();
    // « M'arrêtant de fermer ta robe », « posant ma main » : un geste, sans « je »
    g = g.replace(/^(me |m'|te |t'|)(arrêt|approch|rapproch|pos|gliss|caress|regard|embrass|serr|pench|tourn|retourn|continu|remont|effleur|touch|pass|attrap|enlac|attir)ant(?![\wÀ-ÿ])/i, (m, p, v) => (!p && /^[aeé]/i.test(v) ? "j'" : "je ") + p.toLowerCase() + v.toLowerCase() + "e");
    if (!g || !/(?<![\wÀ-ÿ])(?:je|j'|ma|mon|mes)(?![\wÀ-ÿ])/i.test(g) || !/(?<![\wÀ-ÿ])(?:te|t'|toi|ta|ton|tes|tien(?:ne)?s?)(?![a-zà-ÿ])/i.test(g)) return "";
    if (!st) { const k = g.match(/(?<![\wÀ-ÿ])(?:(?:puis |alors |et )?je (?:ne |me |te |la |le |les |lui |y |en )*|j'|m(?:a|es) (?:mains?|doigts|lèvres?|bouche|bras|langue|pouce|corps) )(?:pren\w+|pos\w+|pass\w+|gliss\w+|embrass\w+|caress\w+|serr\w+|tir\w+|attir\w+|approch\w+|rapproch\w+|remont\w+|descend\w*|pench\w+|relèv\w+|soulèv\w+|retir\w+|enlèv\w+|effleur\w+|touch\w+|frôl\w+|port\w+|plaqu\w+|allong\w+|assois|assieds|attrap\w+|captur\w+|saisi\w*|pouss\w+|tourn\w+|retourn\w+|l[èe]ch\w+|suc[eè]\w*|mord\w*|mordill\w+|go[ûu]t\w+|mass\w+|frott\w+|guid\w+|aid\w+|déshabill\w+|ouvr\w+|défai\w*|dégraf\w+|déboutonn\w+|enfonc\w+|plong\w+|écart\w+|bascul\w+|install\w+|couch\w+|tend\w*|donne|rattrap\w+|retien\w+)(?![\wÀ-ÿ])[\s\S]*/i); if (!k) return ""; g = deeds(k[0].trim()); if (words(g) < 3) return ""; }
    if (/(?<![\wÀ-ÿ])(?:que je|je (?:veux|voudrais|pense|sais|crois|dis|suis|vais|peux))(?![\wÀ-ÿ])/i.test(g) && !/m(?:a|es) (?:mains?|lèvres|doigts)|je (?:pose|glisse|t'embrasse|prends)/i.test(g)) return "";
    g = g.replace(/(?<![\wÀ-ÿ])t'as (?=(?:petite )?(?:culotte|jupe|robe|chatte|main|bouche|jambe|cuisse|nuque|poitrine|taille|joue))/gi, "ta ").replace(/\s*,?\s*en même temps que moi/gi, "").replace(/(?<![\wÀ-ÿ])j (?=[aeiouyéèêh])/gi, "j'").replace(/(?<![\wÀ-ÿ])lon (?=pouce|doigt|index)/gi, "mon ").replace(/(?<![\wÀ-ÿ])(?:et |puis )le penche(?= (?:pour|vers|sur))/gi, (k) => k.replace(/le penche/i, "je me penche")).replace(/\s*,?\s*(?:h+m+|m{3,}|a+h+|oh+)(?![\wÀ-ÿ])[\s\S]*$/i, "").replace(/,? (?:je (?:veux|voudrais) (?:voir|savoir|que)|mais (?:pas )?(?:dis |tu dis ))[\s\S]*$/i, "").replace(/(?<![\wÀ-ÿ])des (?=ta |ton )/g, "de ").replace(/,? mais (?:il |tu |ça |c'est |je (?:ne |suis|veux|sais))[\s\S]*$/i, "").replace(/ ?,? (?:pour le reste ?,? ?)?(?:mais )?ne crois pas (?:que )?[\s\S]*$/i, "").replace(/ (?:tatie|tata|tantine|(?:ma |chère )?tante|chérie|ma belle|bébé|mon amour)\s*$/i, "").replace(/(mains?|doigts) de (?=tes cheveux)/gi, "$1 dans ").replace(/vas? et viens?(?![\wÀ-ÿ])/gi, "va-et-vient").replace(/(?:,| pour te faire ressentir[^,]*)? je (?:la |le |l')?(?:tiendrai|promets|jure)s?(?![\wÀ-ÿ])[\s\S]*$/i, "").replace(/,? ma voix? plus [\s\S]*$/i, "").replace(/(?<![\wÀ-ÿ])une mains(?![\wÀ-ÿ])/gi, "une main").replace(/ (?:oui|encore) [A-ZÀ-Ý][a-zà-ÿ]+\s*$/, "").trim(); if (!g) return "";
    g = g.replace(/(?<![\wÀ-ÿ])je ([a-zà-ÿ]+) te \1(?![\wÀ-ÿ])/gi, "je te $1").replace(/(?<![\wÀ-ÿ])le (fermeture|main|cuisse|robe|jupe|nuque|bouche|joue|taille|poitrine|chemise|culotte|ceinture)(?= )/gi, "la $1");
    // Fautes de frappe courantes : « ma mains », « mes lèvre », « je le penche », « je serré »
    g = g.replace(/(?<![\wÀ-ÿ])([mt])a (main|cuisse|joue|jambe|hanche)s(?![\wÀ-ÿ])/gi, "$1a $2").replace(/(?<![\wÀ-ÿ])([mt])es (main|lèvre|cuisse|doigt|joue|hanche|jambe|épaule|sein|bra)(?![\wÀ-ÿ])/gi, "$1es $2s").replace(/(?<![\wÀ-ÿ])([mt])(a|on) (robe|jupe|culotte|chemise|ceinture|pantalon|boxer|nuque|bouche|chatte|queue|cou|ventre|dos|visage)s(?![\wÀ-ÿ])/gi, "$1$2 $3").replace(/je le penche/gi, "je me penche").replace(/(?<![\wÀ-ÿ])(je (?:te |la |le |les )?)(serr|caress|embrass|pouss|tir|pos|pass|attir)é(?![\wÀ-ÿ])/gi, "$1$2e"); const g0 = g;
    const S = o.woman ? "elle" : "il", CL = "((?:ne |n'|me |m'|te |t'|la |le |les |l'|lui |y |en |vous |nous )*)", low1 = (k) => k.charAt(0).toLowerCase() + k.slice(1);
    g = low1(g).replace(/(?<![\wÀ-ÿ])(la|le|les) mien(ne)?(s)?(?![\wÀ-ÿ])/gi, "$1 sien$2$3").replace(new RegExp("(?<![\\wÀ-ÿ])(?:je |j')" + CL + "([a-zà-ÿ]+)", "gi"), (m, c, v) => S + " " + c.replace(/me /g, "se ").replace(/m'/g, "s'") + (v === "suis" && /te |t'/.test(c) ? "suit" : third(v)))
      .replace(/(?<![\wÀ-ÿ])(m)(a|on|es)(?= )/gi, "s$2").replace(/(?<![\wÀ-ÿ])(contre|sur|vers|à|de|avec|pour|sous|chez|près de) moi(?![\wÀ-ÿ])/gi, "$1 " + (o.woman ? "elle" : "lui")).replace(/(?<![\wÀ-ÿ])me (?=[a-zà-ÿ])/g, "se ").replace(/(?<![\wÀ-ÿ])m'(?=[a-zà-ÿ])/g, "s'").replace(/(?<![\wÀ-ÿ])notre(?![\wÀ-ÿ])/g, "votre").replace(/(?<![\wÀ-ÿ])nos(?![\wÀ-ÿ])/g, "vos").replace(/\s+,/g, ",").replace(/(?<![\wÀ-ÿ])(alors|pendant|tandis|parce|dès|puis) que (il|elle)(?![\wÀ-ÿ])/g, "$1 qu'$2").replace(/[\s,.?!…]+$/, "");
    g = g.replace(/^(?:puis|et|alors) /, ""); if (g.length > 260) g = g.slice(0, 260).replace(/\s\S*$/, "") + "…"; if (words(g) < 3) return "";
    // (« en rythme avec tes monté », « ton amie », « tes sous » : ni un corps ni un vêtement, rien à dire de plus)
    const OWNED = new RegExp("(?:^| )(?:" + BODY2 + "|seins?|fesses?|cul|chatte|clito\\w*|queue|bite|sexe|bassin|reins|orteils?|pieds?|chevilles?|mollets?|tétons?|décolleté|intimité|érection|oreilles?|poignets?|pubis|lobe|jupe|robe|culotte|string|soutien-gorge|chemisier|chemise|pantalon|jean|boxer|pull|t-shirt|tee-shirt|haut|veste|peignoir|nuisette|ceinture|bretelles?|maillot|serviette|manteau|collants?|bas|short|top|débardeur|vêtements?)$", "i");
    // Les corps, un par un : « ta main » sera la sienne à lui, « ma cuisse » celle du personnage
    const his = Array.from(new Set((g0.match(/(?<![\wÀ-ÿ])(?:ma|mon|mes) (?:autre |grosse? |longue? |belle |petite? |deux )?[a-zà-ÿœ-]{3,}/gi) || []).filter((k) => OWNED.test(k)).map((k) => k.toLowerCase().replace(/^ma /, "ta ").replace(/^mon /, "ton ").replace(/^mes /, "tes ")))).slice(0, 3), hers = Array.from(new Set((g0.match(/(?<![\wÀ-ÿ])(?:ta|ton|tes) (?:autre |deuxième |seconde |première |petite? |jolie? |belles? |beau |gros |grosse |deux )?[a-zà-ÿœ]{3,}/gi) || []).filter((k) => OWNED.test(k)).map((k) => k.toLowerCase().replace(/^ta /, "ma ").replace(/^ton /, "mon ").replace(/^tes /, "mes ")))).slice(0, 3), Q = (l) => l.map((k) => "« " + k + " »").join(", ");
    return "Ce que " + o.user + " vient de faire à " + o.name + " : " + g.replace(/(?<![\wÀ-ÿ])(ta|ton|tes) ((?:autre |deuxième |seconde |première |petite? |jolie? |belles? |beau |gros |grosse |deux )?[a-zà-ÿœ]+)/g, (m) => (OWNED.test(m) ? m + " (à " + o.name + ")" : m)) + "." + (his.length || hers.length ? " Raconté par " + o.name + " : " + [his.length ? "à " + o.user + ", " + Q(his) : "", hers.length ? "à elle, " + Q(hers) : ""].filter(Boolean).join(" ; ") + "." : "");
  }
  // « Je n'ai rien à gagner, moi, Nina perdre » : le clavier avait remplacé « ni à ». Le modèle en a fait une personne, et toute la suite de
  // l'histoire tournait autour d'elle (Kenza Guillot, 29/12). Reconnu seulement après « rien / pas … à + verbe » : « voir Nina partir » reste un prénom.
  const NIA = /((?<![\wÀ-ÿ])(?:rien|pas|plus|jamais)(?![\wÀ-ÿ])[^.!?\n]{0,12}? (?:à|a) (?!(?:laisser|voir|entendre|faire|regarder|sentir|écouter|aider|empêcher)(?![\wÀ-ÿ]))[a-zà-ÿ]{2,}(?:er|é|ir|oir|re)(?![\wÀ-ÿ])[ ,]*(?:(?:moi|toi|nous|ici|là|pour moi)[ ,]*)?)(Nina|Nia|Ninà)( à)? (?=(?:me |te |se |le |la |les |lui |y |en |m'|t'|s'|l')?[a-zà-ÿ]{2,}(?:er|ir|oir|re)(?![\wÀ-ÿ]))/g;
  // « C'est qui, Nina ? », « je ne connais pas de Nina » : il s'étonne d'un prénom qu'il n'a jamais voulu écrire
  const WHOIS = /(?:c'est qui|qui est|c'est quoi|qui c'est|connais pas|connais aucune|pas de|aucune|parle(?:s|r)? (?:pas )?de|pourquoi|encore|jamais (?:parlé|dit)|cette|avec (?:ta|cette))[ ,]*(?:de |cette |ta |une |donc |ça,? )*(?:Nina|Nia|nina|nia)(?![\wÀ-ÿ])/g;
  const has = (t, n) => new RegExp("(?<![\\wÀ-ÿ])" + n + "(?![\\wÀ-ÿ])", "i").test(t);
  /** Prénoms nés d'une faute de frappe : jamais cités autrement par le joueur, ni par la fiche, ni par elle avant la faute. */
  function ghosts(x) {
    const M = x.messages || [], out = []; if (x.cue) return out;
    for (let i = 0; i < M.length; i++) { if (M[i].role !== "user") continue; for (const m of bare(M[i].content).matchAll(NIA)) { const n = m[2]; if (out.includes(n)) continue;
      const mine = M.filter((k) => k.role === "user").map((k) => bare(k.content)).join("\n").replace(NIA, "$1").replace(WHOIS, " ");
      if (!has(mine, n) && !M.slice(0, i).some((k) => has(String(k.content || ""), n)) && !has(JSON.stringify(x.c || {}) + " " + (x.user || "") + " " + (x.profile || []).join(" ") + " " + (x.absents || []).join(" "), n)) out.push(n); } }
    return out;
  }
  /** Le texte sans les phrases qui parlent de cette personne inventée. */
  function unghost(t, G, min) {
    t = String(t || ""); if (!G || !G.length || !G.some((n) => has(t, n))) return t; let left = words(t), gone = false;
    // Une phrase retirée entraîne la suivante quand elle continue sur la même personne (« Elle a perdu parce qu'elle a parié… »)
    const sift = (k, said) => k.replace(/[^.!?…;·\n]+[.!?…;·]*/g, (z) => { if (!words(z)) return z; const hit = G.some((n) => has(z, n)) || said && gone && /^\s*elle(?![\wÀ-ÿ])/i.test(z); if (!hit || left - words(z) < (min || 0)) { if (said) gone = false; return z; } gone = true; left -= words(z); return ""; });
    const o = t.replace(/«[^»]*»|\([^()]*\)|\*[^*]*\*|[^«»()*]+/g, (k) => { const w = /^[«(*]/.test(k) && k.length > 2, a = w ? k[0] : "", b = w ? k[k.length - 1] : "", r = sift(w ? k.slice(1, -1) : k, a !== "*" && a !== "("); if (!w) return r; return words(r) ? a + (a === "«" ? " " + r.trim() + " " : r.trim()) + b : ""; });
    return o.replace(/ {2,}/g, " ").replace(/^[ \t;·]+|[ \t;·]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
  }
  // Un prénom qu'il cite pour la première fois, sans dire qui c'est : prénoms courants seulement (« je Mets », « ma Queue » n'en sont pas)
  const NAMES = new Set("adam adele adrien agathe alain alex alexandre alexia alice alicia amandine amelie anais andrea anne antoine arthur audrey aurelie axel bastien baptiste beatrice benjamin benoit bernard bruno camille carla carole caroline catherine cecile cedric celia celine chantal charles charlotte chloe christian christine christophe claude clement coralie corinne cyril damien daniel david delphine denis didier dominique dorian elena elisa elise elodie eloise emilie emma enzo eric estelle etienne eva fabien fabrice fanny florence florian francois frederic gabriel gaelle geraldine gerard gilles guillaume helene henri hugo ines isabelle jade jacques jean jeanne jennifer jeremy jerome jessica joel johanna jonathan josephine julia julie julien justine karim karine kevin laetitia laura laure laurent lea leila lena leo lisa lola louis louise lucas lucie ludovic luna lydie madeleine maelle magali manon marc margaux marie marion martin martine mathieu mathilde maxime melanie melissa michel mickael mila monique morgane mylene myriam nadia nadine nathalie nicolas nina noemie nolan olivia olivier pascal patricia patrick paul pauline philippe pierre quentin rachel raphael raphaelle regis remi renaud robert romain romane sabine sabrina samia samir samuel sandra sandrine sarah sebastien simon solene sonia sophie stephane stephanie sylvie sylvain tatiana theo thierry thomas valentin valerie vanessa vincent virginie xavier yann yasmine yves zoe".split(" "));
  function stranger(x) {
    const M = x.messages || [], last = M.filter((m) => m.role === "user").pop(); if (!last || x.cue) return ""; const t = typed(bare(last.content), (x.absents || []).concat([x.first])), before = M.slice(0, M.lastIndexOf(last)).map((m) => m.content).join(" ") + " " + JSON.stringify([x.c || {}, x.user, (x.etat || {}).personnes || "", x.mem || {}, x.profile || [], x.absents || []]), own = (x.members || []).map((p) => p.first).concat([x.first, x.user]);
    const l = Array.from(t.matchAll(/(?<=[a-zà-ÿ,;'] ?)[A-ZÀ-Ý][a-zà-ÿ]{2,}(?![\wÀ-ÿ-])/g)).filter((m) => { const n = m[0], pre = t.slice(Math.max(0, m.index - 28), m.index), post = t.slice(m.index + n.length, m.index + n.length + 24); return NAMES.has(fold(n)) && !own.includes(n) && (x.ghosts || []).indexOf(n) < 0 && !has(before, n) && !/(?:^|[ '])(?:ma|mon|mes|une?|notre|nos|la|le|sa|son|ta|ton) [a-zà-ÿ-]+(?: [a-zà-ÿ-]+)?,? $/i.test(pre) && !/(?:appelle|nomme|prénom|rue|place|saint|sainte) $/i.test(pre) && !/^,? (?:ma|mon|une?|la|le|c'est|est|qui|ta|ton|notre) /i.test(post); }).map((m) => m[0]);
    return l.length ? "[« " + l[0] + " » : tu ne connais personne de ce nom. Ne lui invente pas d'histoire : demande qui c'est.]" : "";
  }
  // « mes mais glissant sur ta hanches », « ma mains sur tahnche », « puis je guide , ta main » : écrit vite, et ni ses gestes ni ses mains n'étaient relevés
  const tidy = (t) => String(t || "").replace(/(?<![\wÀ-ÿ])([MmTt])es mais(?= +(?:gliss|sur |sous |dans |autour|remont|descend|cares|pos|contre|entre|le long))/g, "$1es mains").replace(/(?<![\wÀ-ÿ])(m|t|s)a mais(?= +(?:gliss|sur |sous |dans |autour|remont|descend|cares|entre|le long))/gi, "$1a main")
    .replace(/(?<![\wÀ-ÿ])(une|[mts]a|(?:l'|mon |ton |son )autre) mains(?![\wÀ-ÿ])/gi, "$1 main").replace(/(?<![\wÀ-ÿ])t(?:ah(?:an|na|n|a)che|a (?:hnache|hnche|hnach|hance|hache|anche|hanch))(s?)(?![\wÀ-ÿ])/gi, (m, p) => (p ? "tes hanches" : "ta hanche")).replace(/(?<![\wÀ-ÿ])([mt])a (hanche|cuisse|fesse|épaule|jambe)s(?![\wÀ-ÿ])/gi, "$1es $2s").replace(/(?<![\wÀ-ÿ])te (lèvres|seins|hanches|cuisses|mains|fesses|épaules|jambes|cheveux|yeux)(?![\wÀ-ÿ])/gi, "tes $1")
    .replace(/(?<![\wÀ-ÿ])(je (?:te |le |la |les )?(?:guide|prends|pose|glisse|caresse|embrasse|serre|attrape|saisis|retire|soulève|remonte|descends|ouvre)) +, *(?=(?:ta|ton|tes|ma|mon|mes|la|le|les|une) )/gi, "$1 ");
  /** « l'arc », « marc », « angéline » tapés trop vite : le prénom que l'histoire connaît. */
  function typed(t, names) {
    t = tidy(t);
    if (!(names || []).some((n) => /^ni(?:n|)a$/i.test(n))) t = t.replace(NIA, "$1ni à ");
    (names || []).forEach((n) => { if (!n || n.length < 4) return; const f = fold(n), tail = n.slice(1).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); t = t.replace(new RegExp("(?<![\\wÀ-ÿ])l['’ ]?" + tail + "(?![\\wÀ-ÿ])", "gi"), n).replace(/[A-Za-zÀ-ÿ]{4,}/g, (w) => (fold(w) === f ? n : w)); }); return t;
  }

  // ---------- Historique ----------
  /** Messages récents, entiers. Les pensées du joueur restent dans sa tête ; ses photos à elle deviennent un événement. */
  function turns(x) {
    const r = room(x.eng), src = x.messages || [], out = []; let used = 0;
    for (let i = src.length - 1; i >= 0 && out.length < r.msgs; i--) {
      const m = src[i]; if (!m || !/^(?:user|assistant)$/.test(m.role)) continue; let t = bare(m.content); if (!t) continue;
      if (m.role === "user") t = typed(t, (x.absents || []).concat([x.first]).filter((n) => n && (x.absents || x.first === n && !x.members))); else if (x.ghosts && x.ghosts.length) { t = unghost(t, x.ghosts); if (!t) continue; }
      if (m.role === "user" && !/Hors scène — consigne/.test(t)) t = t.replace(/\(([^()]{2,500})\)/g, (z, p) => "[" + (x.woman ? "elle" : "il") + " pense, sans le dire : " + p.trim() + "]");
      if (t.length > r.each) t = cut(t, r.each); if (used + t.length > r.hist && out.length >= 6) break;
      used += t.length; out.unshift({ role: m.role, content: t, ix: m._ix == null ? i : m._ix, _ph: m._ph || "", resume: m.resume, resumeLen: m.resumeLen });
    }
    x.past = []; out.forEach((m, i) => { if (m.role !== "assistant") return; if (i && out[i - 1].role === "assistant") x.past[x.past.length - 1] += "\n" + m.content; else x.past.push(m.content); });
    if (x.after ? x.after.n > 0 : true) { const f = fold1(out, x); out.length = 0; f.forEach((m) => out.push(m)); }
    // Deux messages de suite du même côté : un seul (certains modèles exigent l'alternance)
    const l = []; out.forEach((m) => { const p = l[l.length - 1]; if (p && p.role === m.role) p.content += "\n" + m.content; else l.push(Object.assign({}, m)); });
    // Ses propres rappels de posture sortent de ce qu'il relit : il les imitait, et chaque réponse s'allongeait
    const full = l.map((m) => m.content), G = !!x.members, big = G && x.members.length > 2;
    l.forEach((m) => { if (m.role === "assistant") { m.content = quoted(m.content); if (!x.members && !x.woman) m.content = herName(m.content); if (m.ix) m.content = qui(m.content, Object.assign(quiOf(x), { pose: "" })); if (!x.members) m.content = third2(accords(slips(ownName(m.content, x.first, x.user, x.woman))), { first: x.first, others: x.absents || [] }); } });
    if (G) { const N = x.members.map((p) => p.first); l.forEach((m, i) => { if (m.role === "assistant") { try { m.content = layout(m.content, N, i === 0 && m.ix === 0) || m.content; } catch (_) {} } }); }
    if (!G) { let f = 0, h = 0; l.forEach((m, i) => { if (m.role !== "assistant" || i < 2) return; if (FILL1.test(m.content) && f++ > 0) m.content = unfill(m.content, 12) || m.content; if (heads(m.content) && h++ > 0) m.content = unhead(m.content, 0); }); }
    // Ses trois dernières réponses gardent leur longueur : réduites à vingt mots, elles lui apprenaient à répondre en vingt mots, et chaque réponse
    // raccourcissait (Kira Marchand, 30/12 : de quatre-vingts mots à trente-cinq)
    const recent = l.map((m, i) => i).filter((i) => l[i].role === "assistant").slice(-3), minOf = (i, a, b) => (G || !recent.includes(i) ? a : i === recent[recent.length - 1] ? b : Math.round((a + b) / 2));
    // La boucle « je t'attire, je recule » sort aussi de ce qu'elle relit (sauf sa toute dernière réponse), avec ses pensées de défi : le modèle la recopiait
    if (!G && backs(full.filter((t, k) => l[k].role === "assistant")) >= 3) l.forEach((m, i) => { if (m.role !== "assistant" || i < 2 || i === recent[recent.length - 1]) return; m.content = unback(m.content, 22); let left = words(m.content); m.content = m.content.replace(/\([^()\n]*\)/g, (z) => { const n = words(z); if (!DARE.test(fold(z)) || LIMIT.test(fold(z)) || left - n < 22) return z; left -= n; return ""; }).replace(/[ \t]{2,}/g, " ").replace(/\*\s*\*/g, "").replace(/\n{2,}/g, "\n").trim(); });
    if (!G) l.forEach((m, i) => { if (m.role !== "assistant" || i < 2) return; m.content = unkid(m.content) || m.content; const b = full.slice(1, i).filter((t, k) => l[k + 1].role === "assistant"), K = refrains(b, x.vows); if (K.length) m.content = unrefrain(m.content, K, minOf(i, 18, 34)) || m.content; });
    if (!G) { let k = 0, quiet = false; l.forEach((m, i) => { if (m.role !== "assistant" || i < 2 || !DARE.test(fold(speech(m.content)))) { if (m.role === "assistant") quiet = false; return; } if (k++ < 1) return; const o = undare(m.content, minOf(i, 18, 38), !quiet); quiet = !/«/.test(o); m.content = o; }); }
    l.forEach((m, i) => { if (m.role !== "assistant" || i < 2) return; const past = full.slice(0, i).filter((t, k) => l[k].role === "assistant"); try { m.content = tighten(m.content, { past, said: full[i - 1] || "", max: G ? (big ? 170 : 135) : 115, group: G }) || m.content; m.content = lean(m.content, past, minOf(i, 22, 40)) || m.content; } catch (_) {} });
    return l;
  }

  /**
   * x : { c, name, first, age, user, woman, eng, group, tier, prof, spouse, kin, link, known, secret, world, arc, persona, profile[],
   *       start, startAt, place, etat, mem, memFor, refus[], messages, lastMark, position, act, wearHer, wearHim, away, sms, stage,
   *       tender, frank, kinDuo, tipsy, adult, members[], between, story, long(before) }
   */
  /** Ce que « qui est qui » doit savoir de cette conversation (qui-est-qui.js). */
  function quiOf(x) {
    return { role: x.role || "", first: x.first || "", user: x.user || "", woman: !!x.woman, group: !!x.members, sheet: x.sheet || "", said: (x.messages || []).filter((m) => m.role === "user").slice(-6).map((m) => bare(m.content)).join(" . "), link: x.kin || "", open: x.members ? "" : narrOf(((x.messages || []).find((m) => m.role === "assistant") || {}).content || ""), pose: x.pose || "", others: x.absents || [], tu: !x.members && tutoie(x.messages || []) };
  }
  const qui = (t, o) => { try { return window.leaQui && o ? window.leaQui.fix(t, o) : t; } catch (_) { return t; } };
  function build(x) {
    const r = room(x.eng), L = [], G = !!x.members, him = x.user, il = x.woman ? "elle" : "il"; x.lite = r.lite; try { x.ghosts = ghosts(x); } catch (_) { x.ghosts = []; } try { x.choice = choice(x); x.pact = pact(x); } catch (_) { x.choice = x.pact = null; } try { x.tie = tie(x); x.out = outing(x); } catch (_) { x.tie = x.out = null; } try { x.vows = G ? {} : vows(x); x.worn = G || x.cue ? [] : refrains(x.past || (x.messages || []).filter((m) => m.role === "assistant").slice(1).map((m) => m.content), x.vows); } catch (_) { x.vows = {}; x.worn = []; } x.turns = turns(x);
    L.push(G ? "Tu écris avec " + him + " une fiction interactive en français, réservée aux adultes. " + him + " joue son propre personnage. Toi, tu fais vivre " + et(x.members.map((p) => p.first)) + " : " + NB[x.members.length] + " femmes bien différentes, qu'on reconnaît à leur voix. Chacune raconte ce qu'elle fait et ce qu'elle dit, à la première personne, dans son propre passage."
      : "Tu écris avec " + him + " une fiction interactive en français, réservée aux adultes. " + him + " joue son propre personnage. Toi, tu es " + x.name + " : tu parles et tu agis à la première personne, tu t'adresses à " + him + " en « tu », et tu fais vivre tout ce qui vous entoure.");
    if (!x.cue) L[0] += " Chaque message porte le nom de celui qui parle : après « " + him + " : », « je » c'est " + him + (G ? "." : " ; après « " + x.first + " : », « je » c'est toi, et ta réponse commence ainsi.");
    L.push(G ? cast(x) : sheet(x));
    if (x.pact && x.pact.deal === "oui") L.push("Convenu entre vous : ce qui se passe entre " + him + " et toi reste secret" + (mate(x) ? ", " + mate(x) + " n'en sait rien" : "") + ". Tu l'as accepté ; tu n'y reviens pas à chaque message.");
    else if (x.pact && x.pact.deal === "non") L.push("Tu as refusé de garder secret ce qui se passe avec " + him + ". Tu t'y tiens, tant que rien de nouveau ne te fait changer d'avis.");
    { const tl = tieLine(x); if (tl) L.push(tl); }
    L.push("# " + him + "\n" + ((x.woman ? "C'est une femme" : "C'est un homme") + (x.woman ? " : tout s'accorde au féminin." : " : tout s'accorde au masculin.")) + (x.profile && x.profile.length ? "\n" + x.profile.join("\n") : ""));
    // Groupes : le scénario de départ EST le premier message ; donné deux fois, ses répliques revenaient dans les réponses
    const opened = x.turns[0] && x.turns[0].ix === 0 && x.turns[0].role === "assistant";
    L.push("# Comment l'histoire a commencé\n" + [x.startAt, opened ? x.startSeen : x.start, opened ? "Le premier message, plus bas, ouvre la scène." : ""].filter(Boolean).map(dot).join(" "));
    const first = x.turns[0], before = first ? first.ix : 0, long = x.long ? unghost(String(x.long(before, r) || "").trim(), x.ghosts) : "";
    if (long) L.push("# Ce qui s'est passé ensuite\n" + long);
    x.hold = x.cue ? null : hold(x); try { x.brake = brake(x); } catch (_) { x.brake = null; }
    const held = x.brake && /^(?:stop|wait|hard|dark)$/.test(x.brake.kind); if (x.hold && x.brake && !(x.brake.kind === "love" && x.acting)) { x.hold = Object.assign({}, x.hold, { go: "", mine: x.brake.kind === "soft" ? x.hold.mine : false, line: /^(?:stop|hard|dark)$/.test(x.brake.kind) ? "" : x.hold.line }); } if (held) x.choice = null;
    const now = x.away ? (x.wearLine = "", []) : scene(x), M = memory(x).map((k) => unghost(k, x.ghosts)).filter((k) => !/^- [^:]*:\s*$/.test(k) && k); if (x.vows && (x.vows.stay || x.vows.back)) M.push("- Ce que " + him + " t'a promis, et que tu crois : " + [x.vows.stay, x.vows.back].filter(Boolean).join(", et ") + "."); if (x.wearLine) M.push("- Tenues, inchangées tant que rien n'est écrit : " + dot(x.wearLine)); if (M.length) L.push("# Ce qui est acquis\n" + M.join("\n"));
    if (x.brake && x.brake.age) L.push(x.brake.kind === "stop" ? him + " a dit non, un peu plus haut (« " + x.brake.said + " ») : rien d'intime ne reprend tant qu'" + il + " n'y revient pas de " + (x.woman ? "elle" : "lui") + "-même." : him + " t'a dit, un peu plus haut : « " + x.brake.said + " ». Ça compte encore maintenant.");
    if (x.lore) L.push("Il en est question en ce moment : " + dot(x.lore));
    L.push(rules(x));
    if (x.point) L.push(pointRule(x));
    // Réflexion courte : à quoi elle sert, sinon elle part en commentaire de style
    if (x.think) L.push("# Avant d'écrire, en quelques mots pour toi seul\n" + (G ? "À laquelle " + him + " parle et ce qu'" + il + " demande ; où est chacune, ce que font déjà ses mains, ce qu'elle a commencé et pas fini, ce qu'elle porte ; ce qui a déjà été dit et ne doit pas revenir ; ce que veut chacune maintenant." : "Ce que " + him + " vient de dire ou de faire exactement, et ce qu'" + il + " attend ; où vous êtes, dans quelle position, où sont tes mains et les siennes, ce que tu as commencé et pas fini, ce que chacun porte ; ce que tu as déjà dit et ne redis pas ; ce que ton personnage ressent et décide.") + " Puis tu écris directement la réponse, sans la commenter.");
    // Deux lignes à la fin, jamais davantage : où on en est, et à qui le tour
    const T = x.turns.map((m) => ({ role: m.role, content: m.content })), end = T[T.length - 1];
    if (end && end.role === "user" && x.cue && !x.sms) { const s = scene(x); if (s.length) end.content += "\n\n[Où en est la scène — " + s.map((k) => k.replace(/[.\s]+$/, "")).join(". ") + ".]"; }
    if (end && end.role === "user" && !x.cue) {
      const s = x.away ? scene(x) : now, v = variety(x), len = size(x, end.content), who = G || x.after && x.after.n > 0 ? "" : one(x.stage || ""), N = [], ans = answer(x), q = ans ? "" : after(x), ag = afterglow(x), th = thought(x), T0 = G ? target(x) : {};
      if (s.length) N.push("[Repères, connus de " + him + ", à ne pas redécrire — " + s.map((k) => k.replace(/[.\s]+$/, "")).join(". ") + ".]");
      const sb = seenBy((x.messages.filter((m) => m.role === "user").slice(-1)[0] || {}).content, { user: him, woman: x.woman, name: G ? target(x).name : x.first }); if (sb && !(G && !target(x).name)) N.push("[" + sb + "]");
      if (x.hold && x.hold.line) N.push("[" + x.hold.line + "]"); if (x.hold && x.hold.go) N.push("[" + x.hold.go + "]");
      const bk = braked(x); if (bk) N.push("[" + bk + "]"); const wish = bk && x.brake.kind !== "love" ? "" : asked(end.content), telling = ans && /^(?:raconte|dis|explique|repete)/.test(fold(wish)); if (wish && !telling) N.push("[" + him + (G ? (T0.name ? " demande à " + T0.name : " leur demande") : " te demande") + " : « " + wish + " ». " + (G ? (T0.name ? "On voit ce qu" + (/^[AEIOUYHÀ-Ý]/.test(T0.name) ? "'" : "e ") + T0.name + " en fait" : "On voit ce qu'elles en font") : "On voit ce que tu en fais") + " dès le début de la réponse.]");
      const due = owed(x), who1 = stranger(x); if (due && !(x.ghosts || []).some((n) => has(due, n))) N.push(due); else if (ans) N.push(ans); if (who1) N.push(who1);
      if (!ans && !wish && !bk && !due && x.hold && x.hold.go) { const z = (bare(end.content).replace(/\*[^*]*\*/g, " . ").match(/[^.!?…\n]+\?/g) || []).map(one).filter((k) => words(k) >= 2 && words(k) <= 16).pop(); if (z) N.push("[" + him + (G ? " demande" : " te demande") + " aussi : « " + z.replace(/\s*\?+$/, " ?") + " » : " + (G ? "la réponse le dit" : "tu y réponds") + ", dans cette réponse, pendant que le geste continue ou attend.]"); }
      const gh = (x.ghosts || []).find((n) => has(end.content, n)); if (gh) N.push("[" + gh + " n'existe pas : c'était une faute de frappe, que tu as prise pour un prénom. Dis-lui en une phrase que tu avais mal compris, puis reviens à lui.]");
      if (q && !(wish && G === false) && !(ag && (RELANCE.test(fold(q)) || /(?<![a-z])(?:fini|continue|encore|suite)(?![a-z])/.test(fold(q))))) N.push(q);
      const cb = ag || held || unsure(x) ? "" : climb(x), dr = !G && !ag && !/tu jouis|viens de jouir/.test(cb) && dares(x.past) >= 2 ? "Tes dernières répliques le mettent toutes au défi. Celle-ci non : dis-lui une chose vraie, ce que ça te fait, ce que tu aimes, ce que tu veux de " + (x.woman ? "elle" : "lui") + "." : ""; if (cb) N.push("[" + cb + "]"); if (dr && pulls(x.past) < 3) N.push("[" + dr + "]");
      let dc = ag || held ? "" : decide(x); if (/^Voilà plusieurs réponses/.test(dc) && /^Tes dernières réponses font du surplace/.test(move(x))) dc = move(x); const pulling = /^Depuis plusieurs réponses, tu l'attires/.test(dc); const hs = ag || /tu jouis|viens de jouir/.test(cb) ? "" : hush(x); if (dc) N.push("[" + dc + "]"); if (hs) N.push("[" + hs + "]");
      const ta = ag || held || /tu jouis|viens de jouir/.test(cb) ? "" : tieAsk(x), ol = ag || held || dc || ta ? "" : clingLine(x) || outLine(x); if (ta) N.push("[" + ta + "]"); if (ol) N.push("[" + ol + "]"); { const vl = held || x.away ? "" : vowLine(x); if (vl) N.push("[" + vl + "]"); }
      if (pulling && x.hold) x.hold.mine = false; const pr = ag || dc || hs || ta || ol || held || /tu jouis|viens de jouir/.test(cb) ? null : promised(x); x.promise = pr; if (pr) N.push("[" + promiseLine(x, pr) + "]");
      const mv = ag || cb || dr || dc || hs || ta || ol || pr || held || bk ? "" : move(x); if (mv) N.push("[" + mv + "]"); if (ag) N.push("[" + ag + "]");
      if (!end.content.replace(/\[(?:il|elle) pense, sans le dire : [^\]]*\]/g, "").replace(/[\s.!?…*]+/g, "")) N.push("[" + him + " n'a rien dit à voix haute : seul" + (x.woman ? "e" : "") + " " + (x.woman ? "elle" : "lui") + " connaît cette pensée.]");
      if (!G && !x.away) N.push("[Dans ta réponse : « tu », « toi », c'est " + him + (x.hisRole ? ", " + x.hisRole : "") + ", et " + (x.woman ? "elle seule" : "lui seul") + " ; « je », « moi », c'est " + x.first + (x.roles ? ", " + x.roles : "") + (() => { const k = x.messages.filter((m) => m.role === "user").slice(-3).map((m) => bare(m.content).match(/(?<![\wÀ-ÿ])(?:ma |chère )+(tante|tatie|belle-mère|belle-maman|belle-sœur|voisine|patronne|directrice)(?![\wÀ-ÿ])/i)).filter(Boolean).pop(); return k ? " (« " + k[1].toLowerCase() + " », quand " + (x.woman ? "elle" : "il") + " le dit, c'est " + x.first + ")" : ""; })() + (x.absents && x.absents.length ? " ; " + et(x.absents) + (x.absents.length === 1 && x.mateIs && (x.roles || "").indexOf("mariée à " + x.absents[0]) >= 0 ? ", " + x.mateIs : "") + (x.absents.length > 1 ? " sont d'autres personnes, dont" : ", c'est quelqu'un d'autre, dont") + " vous parlez à la troisième personne" : "") + ".]");
      N.push("[" + (G ? "La suite, à partir de ce que " + him + " vient d'écrire : " + turnOrder(x) : "À toi, " + x.first + (who ? " (" + who + ")" : "") + " : ta réponse à ce que " + him + " vient d'écrire, en lui disant « tu »") + (x.point ? " ; d'abord le point entre <scene> et </scene>, puis" : " ;") + " " + len + (th ? " ; " + th : "") + (v ? " ; " + v : "") + ".]");
      end.content += "\n\n" + N.join("\n");
    }
    // Chaque message porte le nom de qui parle : sans lui, « je » change de propriétaire d'un message à l'autre, et au bout de quelques tours
    // le modèle finit par parler avec les mots du joueur
    if (!x.cue) T.forEach((m) => { if (m.role === "user") m.content = him + " : " + m.content; else if (!G) m.content = x.first + " : " + m.content; });
    return { system: L.filter(Boolean).join("\n\n"), messages: T };
  }

  // ---------- Le point de scène ----------
  // À chaque message, le modèle reconstruisait la scène de tête à partir du dialogue, et se trompait un peu plus à chaque tour : elle annonce au lieu
  // de faire, refait un geste déjà fait, oublie où ils sont, confond ses mains et les siennes (Rebecca Bailly, 29/12). Il écrit donc d'abord, pour
  // lui seul et en quelques mots, ce qui est vrai à cet instant et ce qui va changer, puis la réponse, dans la même demande. L'appli retire ces
  // lignes : elles ne s'affichent pas et ne restent pas dans la conversation.
  // (même voix que la réponse, « je » = elle, « tu » = lui : écrit à la troisième personne ou en se parlant à elle-même, le bloc déteignait sur la
  // réponse, « Tu prends une gorgée » au lieu de « Je prends »)
  function pointRule(x) {
    const him = x.user, il = x.woman ? "elle" : "il", G = !!x.members, N = G ? x.members.map((p) => p.first) : [], near = x.acting || !!x.hold || !!x.position || G, L = G
      ? ["Vu : " + him + " … (ce qu'" + il + " vient de faire ou de dire, et à qui)", "Place : " + N.map((n) => n + " …").join(" ; ") + " ; " + him + " … (où est chacun maintenant, après ce qu'" + il + " vient d'écrire)", "Mains : … (qui touche quoi ; « rien » si personne)", "Suite : " + N[0] + " … ; " + N[1] + " … (ce que font maintenant celles qui parlent : du nouveau)"]
      : ["Vu : tu … (ce que " + him + " vient de faire ou de dire)", "Place : je suis … ; tu es … (où et comment, après ce qu'" + il + " vient d'écrire)"].concat(near ? ["Mains : les miennes … ; les tiennes … (ce qu'elles touchent)"] : []).concat(["Suite : je … (ce que tu fais dans cette réponse et qui n'a pas encore eu lieu)"]);
    return "# D'abord, le point de scène\nTu ouvres chaque réponse par ce bloc de " + (L.length === 4 ? "quatre" : "trois") + " lignes, que " + him + " ne voit pas" + (G ? "" : " ; comme dans la réponse, « je » c'est " + x.first + ", « tu » c'est " + him) + ". Des notes sèches, douze mots au plus par ligne, sans décrire :\n<scene>\n" + L.join("\n") + "\n</scene>\n" +
      "Puis la réponse elle-même" + (G ? "" : ", à la première personne") + ", sans commenter le bloc : elle part de là, et ce que dit « Suite », on le voit se faire, pas s'annoncer.";
  }
  const PT = "vu|place|mains?|suite|sc[eè]ne|point(?: de sc[eè]ne)?", PTL = new RegExp("^[\\s>*_#\\[<(-]*(?:" + PT + ")[\\s*_\\]>)]*[:：]", "i"), PTT = /<\s*\/?\s*sc[eè]ne\s*\/?\s*>|\[\s*\/?\s*sc[eè]ne\s*\]/gi;
  /** { text: la réponse sans le point, point: { vu, place, mains, suite } ou null }. Balises oubliées, coupées, ou tout sur une ligne : rien n'en reste à l'écran. */
  function unpoint(raw) {
    const src = String(raw || ""); if (!/sc[eè]ne\s*[>\]]/i.test(src) && !PTL.test(src.replace(/^[^\n]{0,40}:\s*\n/, "")) && !PTL.test(src)) return { text: src, point: null };
    let head = "", rest = src; const m = src.match(/(?:<|\[)\s*sc[eè]ne\s*(?:>|\])([\s\S]*?)(?:<|\[)\s*\/\s*sc[eè]ne\s*(?:>|\])/i);
    const take = (t) => { const l = t.split("\n"), got = []; let i = 0, seen = 0; for (; i < l.length; i++) { const z = l[i].replace(PTT, "").trim(); if (!z) { if (seen || !l[i].trim() || PTT.test(l[i])) { PTT.lastIndex = 0; continue; } } PTT.lastIndex = 0; if (!PTL.test(z)) break; seen++;
        // « Suite : Rebecca … . *Je me penche…* » : la réponse collée à la dernière ligne
        const c = z.search(/(?:[.;…]|\s)\s*(?=\*[A-ZÀ-Ýa-zà-ÿ]|«|\[[A-ZÀ-Ý])/); if (/^\W*suite/i.test(z) && c > 0 && /[*«\[]/.test(z.slice(c))) { got.push(z.slice(0, c + 1)); return { got, left: [z.slice(c + 1).trim()].concat(l.slice(i + 1)).join("\n") }; } got.push(z); }
      return { got, left: l.slice(i).join("\n") }; };
    if (m) { const inn = take(m[1].trim()); head = inn.got.join("\n") || m[1]; rest = src.slice(0, m.index) + src.slice(m.index + m[0].length); if (words(rest) < 8 && words(inn.left) >= 8 && /[*«]/.test(inn.left)) rest = inn.left; else if (!inn.got.length && words(rest) < 8 && /[*«]/.test(m[1])) { rest = m[1]; head = ""; }
      const more = take(rest.trim()); if (more.got.length) { head += "\n" + more.got.join("\n"); rest = more.left; } }
    else { const pre = src.match(/^\s*[^\n:<\[]{2,40}:\s*\n/), b = take(pre ? src.slice(pre[0].length) : src); head = b.got.join("\n"); rest = (pre && b.got.length ? "" : pre ? pre[0] : "") + b.left; }
    rest = rest.replace(PTT, "").trim(); const P = {};
    head.split(/\n|(?<=[.;])\s+(?=(?:Vu|Place|Mains?|Suite)\s*:)/).forEach((l) => { const k = l.replace(PTT, "").match(/^\W*(vu|place|mains?|suite)[\s*_]*[:：]\s*(.+)$/i); if (k) P[k[1].toLowerCase().replace("main", "mains").replace("mainss", "mains")] = one(k[2].replace(/[*_<>]/g, "")).slice(0, 260); });
    return { text: rest, point: Object.keys(P).length ? P : null };
  }

  // ---------- Annoncé, puis fait ----------
  // « Je vais te goûter maintenant. » « Vas-y ma belle. » « Alors je vais. » : trois réponses à l'annoncer, jamais faite
  const PROM = /(?<![a-z])(?:je vais (?:d'abord |donc |maintenant |tout |te le |te la )?((?:te |t'|vous |nous |me |m'|le |la |les |l'|y |en )*)([a-z]+(?:er|ir|oir|re))(?![a-z])|(?:alors |donc )?(?:je vais|j'y vais|j'arrive)(?=\s*(?:[.!…»]|$)))/g;
  const IDLE = /^(?:devoir|pouvoir|finir|regretter|mourir|craquer|adorer|aimer|attendre|rester|essayer|crier|hurler|jouir|devenir|avoir|etre|croire|penser|dire|rougir|fondre|savoir|vouloir|sentir|voir|perdre|rever|dormir|passer|revenir|repondre|decevoir|manquer|oublier|laisser|croiser|comprendre|garder|pleurer|rire|souffrir|exploser|tomber|supporter|tenir|resister|arreter|partir|rentrer|avouer|venir|falloir|plaire|surprendre|profiter|veiller|reflechir|apprendre|parier|gagner|payer|remercier|choisir|decider|regretter|habituer|contenter|gemir|frissonner|trembler|hurler|recommencer|continuer)$/, HOTV = /^(?:gouter|sucer|lecher|baiser|branler|chevaucher|deshabiller|caresser|toucher|devorer|prendre|masturber)$/, LATER = /(?<![a-z])(?:demain|plus tard|un jour|bientot|la prochaine fois|ce soir|cette nuit|apres|si tu|quand tu|des que)(?![a-z])/;
  const stem = (v) => (v || "").replace(/(?:er|ir|oir|re)$/, "").replace(/(?:nn?|tt?)$/, "").slice(0, 6);
  /** Ce qu'elle vient d'annoncer (à voix haute ou non) sans l'avoir encore fait : { said, verb, n } ou null. */
  function promised(x) {
    if (x.members || x.away || x.cue || x.sms || x.after && x.after.n > 0 && x.after.n <= 8) return null; const M = x.messages || [], last = M.filter((m) => m.role === "user").pop(); if (!last) return null;
    const A = M.slice(0, M.lastIndexOf(last)).filter((m) => m.role === "assistant").slice(-3).map((m) => bare(m.content)); if (!A.length || refused(bare(last.content)) || /\?/.test(last.content) && question(last.content, A[A.length - 1])) return null;
    const find = (t) => { let hit = null; (t.replace(/[«»*()]/g, "\n").match(/[^.!?…\n]+[.!?…]*/g) || []).forEach((z) => { const f = fold(one(z)); if (LATER.test(f) || /(?<![a-z])(?:pas|ne|n')(?![a-z])|(?:quand|si|que|qui|ou|comment|pourquoi|combien|comme|lorsque|jusqu'ou|la ou) je vais/.test(f) || /\?/.test(z)) return; const r = new RegExp(PROM.source, "g"); let m; while ((m = r.exec(f))) { if (m[2] && IDLE.test(m[2])) continue; hit = { said: cut(one(z).replace(/[,;:\s]+$/, ""), 80), verb: m[2] || "" }; } }); return hit; };
    const p = find(A[A.length - 1]); if (!p || !x.frank && HOTV.test(p.verb)) return null; const b = A.length > 1 ? find(A[A.length - 2]) : null; if (!p.verb && b) { p.verb = b.verb; p.said = b.said; } p.said = p.said.replace(/[.!…\s]+$/, ""); p.n = b ? 2 : 1; return p;
  }
  const promiseLine = (x, p) => "Tu as annoncé « " + p.said + " »" + (p.n > 1 ? ", et ce n'est pas la première fois" : "") + ", et " + x.user + " t'attend : ta réponse s'ouvre quand c'est déjà en train de se faire, et tu racontes ce que ça donne. Plus d'annonce ni de préparatifs.";
  /** Elle l'annonce encore au lieu de le faire. */
  function stalled(t, x) {
    const p = x && x.promise; if (!p) return false; const n = fold(narrOf(t)), k = stem(p.verb); if (k.length > 2 && new RegExp("(?<![a-z])" + k).test(n)) return false; const f = fold(t); return new RegExp(PROM.source).test(f) && !(f.match(new RegExp(PROM.source, "g")) || []).every((z) => IDLE.test(z.trim().split(/[ ']/).pop()));
  }
  // « Tu as dit vas-y. Alors je vais. », « Tu as dit continue, David. Alors je continue » : ses mots à lui, relus à voix haute
  function unquote1(t, said) {
    const S = " " + fold(said || "").replace(/[^a-z0-9]+/g, " ") + " "; let left = words(t);
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/(^|[.!?…]\s*)\s*Tu (?:m')?as (?:bien )?dit (?:que tu (?:voulais|veux|en voulais) )?["“]?([^.!?…"”]{2,32})["”]?\s*[.!?…,]+\s*(?:(?:Alors|Donc|Eh bien|Et)(?![\wÀ-ÿ]),?\s*)([^.!?…]*[.!?…]*)/g, (z, a, w, nx) => {
        const W = fold(w).replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((c) => c.length > 1), mine = W.filter((c) => S.indexOf(" " + c + " ") >= 0); if (!W.length || mine.length < Math.ceil(W.length * 0.5)) return z; const empty = /^\s*(?:je vais|j'y vais|je continue|je le fais|goute|voila)?\s*[.!?…]*$/.test(fold(nx)); if (empty && left - words(z) >= 20) { left -= words(z); return a; } return a + cap(nx.trim()); });
      return /[A-Za-zÀ-ÿ]{2}/.test(k) ? "« " + one(k) + " »" : ""; });
  }

  // ---------- Carnet, tenu à part ----------
  /** x : { user, first | names[], woman, etat, mem, last: [messages], frank } → { system, messages } */
  function archive(x) {
    const G = Array.isArray(x.names) && x.names.length > 1, her = G ? et(x.names) : x.first, him = x.user, e = x.etat || {}, m = x.mem || {}, s = e.sc || {};
    const tag = (k) => (G ? k + " (une indication par femme : « " + x.names.map((n) => n + " : …").join(" ; ") + " »)" : k);
    const now = [["lieu", s.lieu || e.lieu], ["positions", s.position || e.point && e.point.place && (G ? "" : "(« je » = " + her + ", « tu » = " + him + ") ") + e.point.place], [G ? "elles portent" : "elle porte", s.elle || e.elle_porte || x.wear], [him + " porte", s.lui || e.il_porte]].filter((k) => one(k[1])).map((k) => k[0] + " : " + one(k[1])).join("\n");
    const known = [["faits", m.facts], ["promesses", m.promises], ["moments", m.moments], ["relation", m.relationship]].filter((k) => one(k[1])).map((k) => k[0] + " : " + one(k[1]).slice(-900)).join("\n");
    const system = "Tu tiens le carnet de continuité d'une fiction interactive entre adultes consentants, en français. Tu n'écris pas la suite de l'histoire : tu notes ce que les derniers messages établissent, exactement, sans rien ajouter ni adoucir, pour que rien ne se perde des semaines plus tard. " +
      (G ? "Les femmes : " + her + ". Dans un passage qui s'ouvre par [" + x.names[0] + "], « je » = " + x.names[0] + ", et de même pour chacune. Écris toujours laquelle fait ou dit quoi." : "« elle » = " + her + ".") + " « lui » = " + him + (x.woman ? " (une femme)" : "") + ". Tous sont adultes. " + (x.who ? "Qui est qui : " + dot(x.who) + " " : "") + "Tu réponds par un seul objet JSON valide, sans aucun texte autour.";
    const u = (now ? "SCÈNE NOTÉE AVANT CES MESSAGES\n" + now + "\n\n" : "") + (known ? "DÉJÀ DANS LE CARNET (ne pas le recopier)\n" + known + "\n\n" : "") + "DERNIERS MESSAGES\n" + x.last.map((k) => (k.role === "user" ? him.toUpperCase() : G ? "RÉCIT" : her.toUpperCase()) + " : " + cut(bare(k.content), 1600)).join("\n\n") +
      "\n\nÉCRIS LE CARNET, tel que tout est APRÈS le dernier message. Clés, dans cet ordre :\n" + [
        "\"resume\" : une phrase au passé, 15 à 40 mots : ce qui s'est dit et fait dans le dernier échange, avec les prénoms et les détails qui compteront plus tard",
        "\"etat\" : { \"lieu\" : la pièce exacte et chez qui ; \"position\" : " + tag("où est chacun, dans quelle posture, qui touche quoi") + ", sans oublier " + him + " ; \"mains\" : où est chaque main à cet instant, les siennes à elle puis celles de " + him + " (« elle : une main sur sa nuque à lui ; lui : une main sur sa cuisse à elle »), \"\" si personne ne touche personne ; \"entame\" : un geste ou une action commencés et pas encore terminés à cet instant, avec qui les fait (« elle défait sa ceinture à lui », « elle prépare le café »), \"\" si rien n'est en suspens ; \"elle_porte\" : " + tag("les vêtements encore portés et leur état") + " ; \"il_porte\" : pareil pour " + him + " ; \"acte\" : ce qui se passe d'intime à cet instant, sinon \"\" ; \"actes_faits\" : [actes intimes nouveaux] ; \"refus\" : ce qui vient d'être refusé, sinon \"\" ; \"personnes\" : { prénom d'une autre personne citée : qui c'est } }",
        "\"suspens\" : [au plus 5 sujets ouverts dont l'histoire devra reparler : question restée sans réponse, invitation, menace, secret à moitié dit], liste complète et à jour",
        "\"humeur\" : " + tag("ce qu'elle ressent maintenant pour " + him + " et pourquoi, 6 à 16 mots"),
        "\"relationship\" : où ils en sont, une phrase",
        "\"facts\", \"promises\", \"moments\"" + (x.frank ? ", \"intimacy\"" : "") + " : uniquement ce que ces messages apportent de NOUVEAU (prénoms, métiers, goûts, secrets ; engagements ; premières fois, disputes, aveux" + (x.frank ? " ; ce qui s'est passé d'intime, où et comment" : "") + "), phrases courtes, sinon \"\"",
        "\"affinite\" : entier de -10 à 5, l'effet du dernier message de " + him + " sur elle" + (G ? "s" : "") + " ; \"reaction\" : \"accepte\", \"refuse\", \"hesite\" ou \"neutre\" ; \"raison\" : 3 à 8 mots",
        "\"suggestions\" : [3 répliques courtes et différentes que " + him + " pourrait écrire maintenant, à la première personne]"].map((k) => "- " + k).join("\n") +
      "\nChaque valeur est un texte court (3 à 30 mots), jamais un objet ni une liste sauf là où c'est demandé, écrit à la troisième personne : " + (G ? "les prénoms" : "« elle »") + " et « lui », jamais « tu ». Un vêtement, un geste ou une position qui n'est écrit nulle part n'existe pas : ce que les messages ne disent pas reste comme avant, et si on ne sait pas, mets \"\".";
    return { system, messages: [{ role: "user", content: u }] };
  }

  const GARB = /(?<![a-z])(?:robe|jupe|short|jean|pantalon|legging|jogging|chemis(?:e|ier)|blouse|t-shirt|tee-shirt|pull|sweat|gilet|cardigan|veste|blazer|manteau|trench|tailleur|costume|cravate|debardeur|top|body|nuisette|deshabille|peignoir|kimono|pyjama|serviette|maillot|bikini|culotte|string|tanga|shorty|boxer|calecon|slip|soutien-gorge|corset|guepiere|collants?|bas|porte-jarretelles|chaussettes?|chaussures?|talons|escarpins|bottes?|bottines|baskets|sandales|foulard|echarpe|ceinture|tablier|uniforme|combinaison|salopette|lunettes|chapeau|casquette|couronne|collier|boa)s?(?![a-z])/g;
  /** Un vêtement que rien dans l'histoire ne mentionne n'entre pas dans la scène (le carnet « habillait » parfois les absents). */
  function realWear(text, corpus) {
    const C = fold(corpus), keep = []; let ok = true, label = "";
    String(text || "").split(/\s*;\s*/).forEach((part) => {
      const m = part.match(/^\s*([A-ZÀ-Ý][a-zà-ÿ-]+)\s*:\s*([\s\S]*)$/), body = m ? m[2] : part; label = m ? m[1] : ""; ok = true;
      const l = body.split(/\s*,\s*/).filter((p) => { const g = fold(p).match(GARB); if (g) ok = g.some((w) => new RegExp("(?<![a-z])" + w.replace(/s$/, "") + "s?(?![a-z])").test(C)); return ok && p.trim(); });
      if (l.length) keep.push((label ? label + " : " : "") + l.join(", "));
    });
    return keep.join(" ; ");
  }

  /**
   * Rien d'inventé dans la mémoire : un morceau qui cite un prénom, un âge ou un chiffre absent de la fiche et de la
   * conversation est retiré (« sa fille, 17 ans », « Julien, son ex »…). Sans prénom ni chiffre, il est gardé.
   */
  const COMMON = /^(?:je|tu|il|elle|on|nous|vous|ils|elles|le|la|les|un|une|des|du|de|ce|cette|ces|sa|son|ses|ma|mon|mes|ta|ton|tes|leur|leurs|lui|eux|qui|que|quand|si|et|mais|puis|apres|avant|pendant|premier|premiere|premieres|promesse|dispute|aveu|baiser|relation|scene|dans|sur|chez|avec|sans|pour|par|au|aux|en|a|y|noel|paques|nouvel|dieu|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|l'|d'|c'est|qu'il|qu'elle|pas|plus|tres|deux|trois|elles?|l'une|l'autre|chacune|tous|toutes|aucun|aucune)$/;
  function grounded(text, corpus) {
    const C = " " + fold(corpus).replace(/[^a-z0-9]+/g, " ") + " ", has = (w) => C.indexOf(" " + w + " ") >= 0;
    const ok = (t) => { if ((t.match(/\d+/g) || []).some((n) => !has(String(Number(n))) && !has(n))) return false;
      return !(t.match(/(?<![A-Za-zÀ-ÿ])[A-ZÀ-Ý][a-zà-ÿ]{2,}/g) || []).some((w) => { const k = fold(w); return !COMMON.test(k) && !has(k) && !new RegExp("(?:^|[.!?…«:;·(-]\\s*)" + w).test(t); }); };
    return String(text || "").split(/\s*(?:·|;|\n)\s*|(?<=[.!?…])\s+/).map((p) => p.trim()).filter((p) => p && ok(p)).join(" · ");
  }

  // ---------- Mise en forme de la réponse ----------
  const keyOf = (s) => fold(s).replace(/[^a-z0-9]+/g, " ").trim();
  const sents = (t) => String(t).match(/[^.!?…\n]+(?:[.!?…]+(?:\s*[»)*])*|(?=\n|$))/g) || [];
  /** Phrases déjà écrites (mot pour mot ou presque) dans les dernières réponses. */
  function repeats(past) { const S = new Set(), B = []; (past || []).slice(-10).forEach((p) => sents(bare(p).replace(/\[[^\]\n]*\]\s*:/g, "\n").replace(/[«»*()]/g, "\n")).forEach((s) => { const k = keyOf(s), n = k.split(" ").length; if (n >= 5) { S.add(k); B.push(new Set(k.split(" "))); } }));
    return (s) => { const k = keyOf(s), w = k.split(" "); if (w.length < 5) return false; if (S.has(k)) return true; if (w.length < 7) return false; return B.some((b) => { const n = w.filter((z) => b.has(z)).length; return n / w.length >= 0.88 && n / b.size >= 0.8; }); }; }
  // Ce que le joueur « ferait » sans l'avoir écrit : une phrase de narration dont il est le sujet, avec un verbe d'action
  const DO = "t'appuies|t'adosses|effleures|touches|caresses|embrasses|serres|goûtes|demandes|dis|ricanes|grimaces|te mets|te laisses|réagis|éclates|tends|tiens|suis|te lèves|te redresses|te penches|t'approches|te rapproches|t'avances|t'assois|t'assieds|te tournes|te retournes|t'installes|te figes|te crispes|te raidis|te détends|recules|avances|entres|prends|attrapes|saisis|poses|glisses|passes|souris|ris|rougis|trembles|hoches|hausses|baisses|lèves|tournes|hésites|soupires|gémis|grognes|frissonnes|déglutis|m'embrasses|me caresses|m'attires|me serres|me tiens|me soulèves|me prends|me regardes|me fixes|retires|enlèves|ôtes|déboutonnes|ouvres|fermes|refermes|sors|bois|manges|réponds|murmures|chuchotes|souffles|acquiesces|te laisses|te mords|passes";
  const HIM = new RegExp("^\\s*\\*?\\s*(?:Et |Puis |Alors )?(?:[Tt]u (?:" + DO + ")|(?:Ta main|Tes mains|Tes doigts|Tes lèvres|Ta bouche|Ton bras|Tes bras)(?: \\S+){0,2} (?:glisse|remonte|descend|caresse|se pose|se referme|serre|cherche|trouve|court|effleure|tremble|m'attire|parcour)[a-zà-ÿ]*)(?![\\wÀ-ÿ])");
  /**
   * « Tu sais, Hélène, elle devrait prendre soin de toi comme tu mérites d'être soignée. », dit par Hélène : elle s'est mise à la
   * place du joueur. Son propre prénom en apostrophe devient celui de la personne à qui elle parle, et l'accord suit.
   */
  function ownName(t, first, user, woman) {
    // « Sa voix traverse l'open space : « Hélène ? Deux minutes, s'il vous plaît. » » : c'est lui qui l'appelle, pas elle qui s'adresse à elle-même
    if (!first || first.length < 3 || /(?:(?<![\wÀ-ÿ])(?:ta|sa|une|la) voix|tu (?:m'appelles|dis|lances|appelles|murmures|cries|demandes)|on m'appelle|(?:il|elle|quelqu'un) (?:m'appelle|crie|dit|lance|appelle))[^«»\n]{0,80}:\*?\s*«/i.test(t)) return t; const F = first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), U = user && user !== "le joueur" && user !== first ? user : "";
    const V = new RegExp("(^\\s*|[,;:!?.…]\\s*)" + F + "(?=\\s*(?:[,!?.…]|$))", "g"), SELF = new RegExp("(?:m'appelle|je suis|c'est|moi,?|prénom|appel\\w+|dit|ici|signé|qu'on|vraie|petite|pauvre)[^.!?…]{0,12}" + F, "i");
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => { V.lastIndex = 0; if (!V.test(z) || SELF.test(z)) return z; V.lastIndex = 0;
      let y = z.replace(V, (g, a) => (U ? a + U : /^[,;:]/.test(a) ? "" : a)).replace(/^\s*,\s*/, " "); if (!woman) y = y.replace(/(?<![\wÀ-ÿ])((?:être|tu es|t'es|tu as été|sois) (?:(?:si|très|trop|bien|mieux|enfin|vraiment) )?[a-zà-ÿ]*(?:é|i|u))e(?![\wÀ-ÿ])/g, "$1"); return y; }).replace(/\s+/g, " ").trim(); return k === q.replace(/\s+/g, " ").trim() ? m : k ? "« " + cap(k) + " »" : ""; });
  }
  // « C'est ça que tu voulais, ma tante ? », dit par la tante : le nom que le joueur lui donne à elle, elle le lui rendait (Josiane Michaud,
  // 29/12, 10:40). Une femme ne dit pas « ma … » à un homme : ces mots-là sortent de ses apostrophes.
  const HERNAME = "(?:tante|tatie|tata|tantine|belle[- ]mère|belle[- ]maman|belle[- ]sœur|belle[- ]soeur|voisine|patronne|cheffe|directrice|maîtresse|cousine|marraine|secrétaire|collègue|coquine|chérie|belle|reine|déesse|princesse|petite|grande|douce|puce|jolie)";
  function herName(t) {
    const D = "(?:ma (?:chère |petite |belle |douce |jolie )?|chère |oh |hein )", A = new RegExp(",\\s*" + D + HERNAME + "(?: (?:chérie|adorée|préférée|[A-ZÀ-Ý][a-zà-ÿ]+))?(?=\\s*(?:[,;:?!.…]|$))", "gi"), B = new RegExp("(^\\s*|[.!?…]\\s+)" + D + HERNAME + "\\s*,\\s*(?=(?:tu|t'|je|j'|on|c'est|ça|viens|laisse|regarde|dis)(?![a-zà-ÿ]))", "gi"), C = /,\s*(?:tatie|tata|tantine|tante)(?=\s*(?:[,;:?!.…]|$))/gi;
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => (/(?<![a-z])(?:appel\w*|dis(?:ais)?|dit|redis|repete\w*|mot|entendre|c'est moi|je suis|suis)(?![a-z])/.test(fold(z)) ? z : z.replace(A, "").replace(C, "").replace(B, "$1"))); return k === q ? m : "« " + cap(k.trim()) + " »"; });
  }
  // « neveu », « David » en apostrophe à chaque réplique : gardé une fois de temps en temps
  const CALL = "neveu|gendre|beau[- ]frère|voisin|patron|directeur|monsieur|chéri|trésor|coquin|mon cœur|mon grand|beau gosse|petit malin|champion";
  function named(t, past, user) {
    const P = (past || []).slice(-3).map((k) => speech(k)); if (P.length < 2) return t; const W = CALL.split("|").concat(user && user !== "le joueur" ? [user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")] : []);
    const used = W.filter((w) => { const r = new RegExp("(?<![\\wÀ-ÿ])" + w + "(?![\\wÀ-ÿ])", "i"); return P.filter((k) => r.test(k)).length >= 2; }); if (!used.length) return t; const X = "(?:" + used.join("|") + ")", ADJ = "(?:mon (?:petit |cher |grand |beau )?|petit |cher |monsieur le )?";
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(new RegExp(",\\s*" + ADJ + X + "(?:\\s*,|(?=\\s*(?:[;:?!.…]|$)))", "gi"), (z) => (/,$/.test(z) ? "," : "")).replace(new RegExp("(^\\s*|[.!?…]\\s+)" + ADJ + X + "\\s*,\\s*(?=\\S)", "gi"), "$1"); return k === q || !/[A-Za-zÀ-ÿ]/.test(k) ? m : "« " + cap(k.trim()) + " »"; });
  }
  /**
   * Groupes : « je regarde David », « collée à son flanc », « (Il a une poigne ferme.) » dans le passage de l'une d'elles : lui, c'est « tu », comme dans
   * ce qu'elle dit (essai avec le vrai Nemotron, 30/12). « ses cheveux », quand l'autre femme est nommée dans la même phrase, reste à elle.
   */
  function hisTu(t, names, user, who) {
    const hd = (t.match(/^\s*\[[^\]\n]+\][ \t]*:[ \t]*/) || [""])[0], U = user && user !== "le joueur" && user.length > 1 ? user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "", oth = names.filter((n) => n !== who), el = (r) => (/^[aeiouyhéèêâà]/i.test(r) ? "t'" : "te "); let b = t.slice(hd.length);
    if (!/(?<![\wÀ-ÿ])(?:je|j'|j’|me|m'|ma|mon|mes)(?![\wÀ-ÿ])/i.test(narrOf(b))) return t;
    // Son passage lui dit déjà « tu », ou nomme l'autre femme : « sa nuque », « je lui prends le poignet », c'est à elle
    const mixed = /(?<![\wÀ-ÿ])(?:tu|te|t'|t’|toi|ton|ta|tes|tiens?|tiennes?)(?![\wÀ-ÿ])/i.test(narrOf(b)) || oth.some((n) => b.indexOf(n) >= 0);
    if (U) b = b.split(/(«[^»]*»)/).map((g) => (/^«/.test(g) ? g : g
      .replace(new RegExp("(?<![\\wÀ-ÿ])([Jj]e (?:ne )?)(souris|parle|réponds|murmure|souffle|chuchote|glisse|tends|donne|montre|dis|lance) à " + U + "(?![\\wÀ-ÿ])", "g"), (m, a, v) => a + el(v) + v)
      .replace(new RegExp("(?<![\\wÀ-ÿ])([Jj]e (?:ne )?|[Jj]')([a-zà-ÿ]+) " + U + "(?![\\wÀ-ÿ])", "g"), (m, a, v) => (/^(?:suis|sens que|sais|pense|crois|et|vers|avec|contre)$/.test(v) ? m : (/'$/.test(a) ? a[0] + "e " : a) + el(v) + v))
      .replace(new RegExp("(?<![\\wÀ-ÿ])((?!devant|avant|pendant|suivant|autant|durant|maintenant)[a-zà-ÿ]{3,}ant) " + U + "(?![\\wÀ-ÿ])", "g"), (m, v) => el(v) + v)
      .replace(new RegExp("((?:pour|sans|de|à|va|vais|veux|peux|laisse) )([a-zà-ÿ]+(?:er|ir|re)) " + U + "(?![\\wÀ-ÿ])", "g"), (m, a, v) => a + el(v) + v)
      .replace(new RegExp("(?<![\\wÀ-ÿ])(la|les?|l') ?([a-zà-ÿœ-]+) (?:de |d')" + U + "(?![\\wÀ-ÿ])", "gi"), (m, d, n) => { const k = { la: "ta", le: "ton", les: "tes", "l'": "ton" }[d.toLowerCase()]; return (/^L/.test(d) ? k[0].toUpperCase() + k.slice(1) : k) + " " + n; })
      .replace(new RegExp("(?<![\\wÀ-ÿ])(contre|vers|sur|avec|pour|chez|devant|derrière|sous|près de|face à|autour de|à côté de|à|de|entre) " + U + "(?! et )(?![\\wÀ-ÿ])", "g"), "$1 toi"))).join("");
    // Phrase par phrase : l'autre femme nommée, ou une autre personne, et la phrase reste telle quelle
    const D = { sa: "ta", son: "ton", ses: "tes" };
    b = b.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^«/.test(g)) return g;
      if (/^\(/.test(g)) { try { const k = window.leaConv.thinkTu(g, { man: true, user, names }); if (k !== g || THIRD.test(g) || oth.some((n) => g.indexOf(n) >= 0) || /(?<![\wÀ-ÿ])(?:il|lui|tu|te|ton|ta|tes)(?![\wÀ-ÿ])/i.test(g)) return k;
        return k.replace(new RegExp("(?<![\\wÀ-ÿ])(sa|son|ses) ((?:deux |autre |propre )?(?:" + BODY2 + "|cœur|coeur|prise|flanc|oreille))(?![\\wÀ-ÿ])", "gi"), (m, d, n) => (/^S/.test(d) ? "T" : "t") + D[d.toLowerCase()].slice(1) + " " + n); } catch (_) { return g; } }
      return mixed ? g : g.replace(/[^.!?…]+[.!?…*]*/g, (z) => { if (THIRD.test(z) || !/(?<![\wÀ-ÿ])(?:je|j'|j’|me|m'|ma|mon|mes)(?![\wÀ-ÿ])/i.test(z)) return z;
        return z.replace(new RegExp("(?<![\\wÀ-ÿ])(sa|son|ses) ((?:deux |autre |propre )?(?:" + BODY2 + "|cœur|coeur|prise|flanc|oreille|lobe|sternum|plexus|omoplates|clavicule|aine|barbe|tee-shirt|t-shirt|pull|jean|col|chemise|braguette))(?![\\wÀ-ÿ])", "gi"), (m, d, n) => (/^S/.test(d) ? "T" : "t") + D[d.toLowerCase()].slice(1) + " " + n)
          .replace(/(?<![\wÀ-ÿ])(contre|sur|vers|avec|devant|derrière|près de|face à|autour de|à côté de|collée à|à) lui(?![\wÀ-ÿ-])/g, "$1 toi").replace(/(?<![\wÀ-ÿ])([Jj]e (?:ne )?)(?:lui|le|l'|l’) ?(?=(regarde|souris|murmure|souffle|glisse|mords|mordille|embrasse|serre|attire|pousse|tire|caresse|tends|prends|retiens|guide|laisse|fixe|suis|fais|force|plaque|goûte|entraîne)(?![\wÀ-ÿ])(?! (?:que|qui)))/g, (m, a, v) => a + el(v)); }); }).join("");
    return hd + b;
  }
  /** « Tu sens comme je suis excitée ? » juste après « tu sens comme tu as excité ton neveu » : sa phrase à lui, retournée. */
  function mirror(t, last) {
    const N = (z) => keyOf(z).replace(/(?<![a-z])(?:sent|sen)(?![a-z])/g, "sens"), L = " " + N(String(last || "").replace(/[*«»]/g, " . ")) + " "; if (words(last || "") < 6) return t; let left = (t.match(/«[^»]*»/g) || []).reduce((n, q) => n + words(q), 0);
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => { const w = N(z).split(" ").filter(Boolean), n = words(z); if (w.length < 5 || !/\?/.test(z) || left - n < 6 || !/^(?:tu|ca|c)$/.test(w[0]) || L.indexOf(" " + w.slice(0, 3).join(" ") + " ") < 0) return z; left -= n; return ""; }).replace(/\s+/g, " ").trim(); return k ? "« " + k + " »" : ""; });
  }
  /** « Ma paume reste sur ta cuisse » quand c'est sa main à lui qui vient de se poser sur la sienne : les deux corps sont remis en place. */
  function swapBody(t, said) {
    const f = String(said || "").replace(/[’‘]/g, "'"); if (!/(?<![\wÀ-ÿ])(?:ma|mon|mes) (?:mains?|doigts|paumes?|bouche|lèvres?|langue|pouce)(?![\wÀ-ÿ])/i.test(f)) return t;
    const P = Array.from(new Set((f.match(/(?<![\wÀ-ÿ])(?:ta|ton|tes) (?:cuisses?|jambes?|hanches?|taille|joues?|nuque|cou|dos|ventre|genoux?|épaules?|bras|poignets?|fesses|poitrine|jupe|robe|chemisier|culotte|visage|cheveux)(?![\wÀ-ÿ])/gi) || []).map((k) => k.replace(/^\S+ /, "").toLowerCase()))); if (!P.length) return t;
    const MY = { ta: "ma", ton: "mon", tes: "mes" }, YO = { ma: "ta", mon: "ton", mes: "tes" }, k1 = (a, b) => (/^[A-Z]/.test(a) ? b.charAt(0).toUpperCase() + b.slice(1) : b);
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(new RegExp("(?<![\\wÀ-ÿ])(ma|mon|mes) (mains?|paumes?|doigts|pouce|bouche|lèvres?) ((?:reste|restent|est|sont|remonte|remontent|glisse|glissent|posée?s?|toujours|encore|repose|reposent|se pose|se posent|s'attarde|chaude|brûlante)(?: [a-zà-ÿ]+){0,2} )(sur|sous|contre|le long de|entre) (ta|ton|tes) (" + P.join("|") + ")(?![\\wÀ-ÿ])", "gi"), (m, a, n, v, pr, d, w) => k1(a, YO[a.toLowerCase()]) + " " + n + " " + v + pr + " " + MY[d.toLowerCase()] + " " + w)
      // « Mon pouce sur ton bras, je sursaute. » : c'est le sien, sur elle
      .replace(new RegExp("((?:^|[.!?…*])\\s*)(ma|mon|mes) (mains?|paumes?|doigts|pouce|bouche|lèvres?) (sur|sous|contre|le long de) (ta|ton|tes) (" + P.join("|") + ")(?=[^.!?…*]{0,30}, (?:et )?je (?:sursaute|frissonne|tressaille|tremble|me fige|retiens|ferme|sens|recule))", "gi"), (m, h, a, n, pr, d, w) => h + k1(a, YO[a.toLowerCase()]) + " " + n + " " + pr + " " + MY[d.toLowerCase()] + " " + w))).join("");
  }
  /** « ma main qui suit le rythme de ta bouche », quand c'est la sienne qui est sur lui ; « je te lèche », quand c'est lui qui la lèche. */
  function whose(t, act) {
    if (act !== "fellation" && act !== "cunni") return t;
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^[«(]/.test(g)) return g;
      if (act === "fellation") return g.replace(/((?:rythme|mouvements?|va-et-vient|chaleur|cadence) de )ta (bouche|langue)(?![\wÀ-ÿ])/g, "$1ma $2").replace(/((?:rythme|mouvements?) de )tes lèvres/g, "$1mes lèvres");
      return g.replace(/((?:rythme|mouvements?|va-et-vient|chaleur|cadence) de )ma (bouche|langue)(?![\wÀ-ÿ])/g, "$1ta $2").replace(/,? (?:et |puis )?je te (?:lèche|suce|dévore)(?![\wÀ-ÿ])[^,.;!?…*]*/g, (m, at) => (at > 12 ? "" : m)); }).join("");
  }
  /** « en sentant ta main remonter…, ma jupe glissant sous sa paume » : une seule autre personne dans la phrase, et c'est lui. */
  const hisPart2 = (t, names) => t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/[^.!?…*\n]+[.!?…]*/g, (z) => { if (!/(?<![\wÀ-ÿ])(?:tu|te|t'|ta|ton|tes|toi)(?![a-zà-ÿ])/i.test(z) || !/(?<![\wÀ-ÿ])(?:je|j'|me|m'|ma|mon|mes|moi)(?![a-zà-ÿ])/i.test(z.replace(/’/g, "'") + " ") && !/(?<![\wÀ-ÿ])j'/i.test(z.replace(/’/g, "'")) || /(?<![\wÀ-ÿ])(?:il|elle|ils|elles|lui|leur|mari|fille|fils|père|mère|homme|femme|chat|chien)(?![\wÀ-ÿ])/i.test(z) || (names || []).some((n) => n && z.indexOf(n) >= 0)) return z;
    return z.replace(/(?<![\wÀ-ÿ])(sous|sur|dans|contre|avec|par|de|entre|à) (sa|son|ses) (paumes?|mains?|doigts|bouche|lèvres?|souffle|regard|corps|torse|bras|épaules?|nuque|cou|hanches|chemise|col|joues?|yeux|cheveux|poignets?)(?![\wÀ-ÿ])/g, (m, a, d, n) => a + " " + { sa: "ta", son: "ton", ses: "tes" }[d] + " " + n); }))).join("");
  // « Je sens ses doigts remonter… Sa main s'arrête, la mienne reste collée à la sienne », dans une réponse qui lui dit « tu » (Kenza Guillot,
  // 29/12) : raconté en « je », sans personne d'autre dans la scène, « il » c'est le joueur. Au moindre doute (un tiers, un récit à la
  // troisième personne, un animal), rien n'est touché.
  const BODY2 = "mains?|doigts?|pouces?|paumes?|index|bouche|lèvres?|langue|souffle|respiration|regard|yeux|visage|joues?|mâchoire|menton|front|cheveux|nuque|cou|gorge|épaules?|bras|avant-bras|poignets?|torse|poitrine|ventre|dos|hanches?|taille|cuisses?|genoux?|jambes?|peau|corps|voix|sourire|silence|emprise|étreinte|parfum|odeur|chaleur|gestes?|caresses?|baisers?|mots|impatience|désir|envie|plaisir|excitation|orgueil|défi|promesse|temps(?! (?:libre|de travail))|rythme|sexe|queue|bite|gland|membre|érection|boxer|caleçon|chemise|cravate|ceinture|pantalon|veste";
  const THIRD = /(?<![\wÀ-ÿ])(?:ils|elles?|eux|leurs?|mari|oncle|cousin|époux|compagne|compagnon|femme|homme|type|mec|gars|fille|fils|enfants?|père|mère|sœur|frère|ami[es]?|copine?|collègues?|patron(?:ne)?|client[es]?|voisine?s?|serveuse|serveur|chat|chien(?:ne)?|bébé|inconnue?|monsieur|madame|quelqu'un)(?![\wÀ-ÿ])/i;
  function third2(t, o) {
    const parts = t.split(/(«[^»]*»|\([^()\n]*\))/), narr = parts.filter((g) => !/^[«(]/.test(g)).join(" "), rest = parts.filter((g) => /^[«(]/.test(g)).join(" "), n1 = narr.replace(/’/g, "'");
    if (!/(?<![\wÀ-ÿ])(?:je|j'|me|m'|ma|mon|mes|mienne?s?)/i.test(n1) || THIRD.test(n1.replace(/(?<![\wÀ-ÿ])il (?:y a|faut|fait|est (?:tard|tôt|temps|l'heure)|pleut|reste)(?![\wÀ-ÿ])/gi, " "))) return t;
    if ((o.others || []).concat(o.first || "").some((n) => n && (n1.indexOf(n) >= 0 || n !== o.first && rest.indexOf(n) >= 0)) || !/(?<![\wÀ-ÿ])(?:tu|te|t'|toi|ton|ta|tes)(?![a-zà-ÿ])/i.test((rest + " " + n1).replace(/’/g, "'"))) return t;
    // « pour voir s'il tient sa promesse » : aucun homme nommé, ni dans son message à lui ; « il » d'une chose reste « il »
    // (« il fait nuit », « il n'y a plus personne », « le café… il sent bon », « mon cœur bat si fort que j'ai peur qu'il s'arrête » devenaient
    // « tu fais nuit », « tu n'y as plus personne », « tu sens bon », « que tu t'arrêtes » : relecture du 29/12)
    const IL = /(?<![\wÀ-ÿ])(s'|qu'|lorsqu'|puisqu'|quand |comme |où |dont |parce qu')?il ((?:ne |n'|me |m'|se |s'|le |la |les |l'|y |en |lui )*)([a-zà-ÿ]+)(?![\wÀ-ÿ'])/gi, IR = { a: "as", est: "es", va: "vas", fait: "fais", dit: "dis", veut: "veux", peut: "peux", vaut: "vaux", sait: "sais", voit: "vois", doit: "dois", croit: "crois", met: "mets", bat: "bats", tient: "tiens", vient: "viens", prend: "prends", "connaît": "connais" };
    const TO2 = (v) => IR[v] || (/(?:e|a|d)$/.test(v) ? v + "s" : /[^s]t$/.test(v) ? v.slice(0, -1) + "s" : ""), PERSON = /^(?:tient|veut|peut|sait|croit|pense|sent|frémit|frissonne|soupire|gémit|sourit|rit|recule|hésite|attend|regarde|souffle|serre|tire|pousse|caresse|embrasse|ose|parle|murmure|grogne|résiste|cède|perd|cherche|espère|imagine|joue|continue|s'arrête|arrête|bouge|tremble|réagit|respire|aime|jouit|prend|fait|a|est|va|vient|dit|voit|sente|voie|sache|puisse|comprenne|croie|fasse|vienne|reste|tienne|bouge|parte|parle)$/;
    // Verbes que seule une personne fait : même après « ton regard », c'est lui
    const SURE = /^(?:veut|sait|croit|pense|soupire|gémit|sourit|rit|ose|parle|murmure|grogne|espère|imagine|aime|jouit|dit|sache|comprenne|croie|comprend|promet|bande|hésite|regarde|embrasse)$/;
    const IMP = /^(?:y (?:a|aura|avait|aurait|eut)|faut|faudr\w*|fallait|fallu|pleut|pleuvait|neige|reste(?! (?:là|immobile|debout|assis|près|contre|silencieux|un instant))|s'agit|suffi\w*|semble\w*|paraît|arrive qu|manque|convient|vaut mieux|vaudrait|fait (?:(?:déjà|encore|presque|si|trop|très|un peu|plutôt|bien|assez|plus|moins) )*(?:nuit|jour|noir|sombre|froid|chaud|bon|beau|doux|frais|gris|lourd|humide|clair|soleil|mauvais|quel\w*|\w+ degrés)|va (?:falloir|pleuvoir|neiger|faire|y avoir)|est (?:(?:déjà|encore|presque|bien|trop|si|très|vraiment|à peine|passé|même|peut-être|toujours|plus) )*(?:tard|tôt|temps|l'heure|minuit|midi|possible|impossible|clair|vrai|évident|difficile|facile|question|hors de question|interdit|urgent|inutile|rare|une heure|(?:\d+|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|vingt)(?: heures?|h)|des \w+ (?:qui|que|où)))(?![\wÀ-ÿ])/i;
    // Une chose au masculin juste avant (« mon cœur », « le café », « un bouton ») : « il », c'est elle
    const THING = /(?<![\wÀ-ÿ'])(?:(?:le|un|ce|cet|mon|ton|son|du|au|notre|votre|quel|chaque|aucun) (?:petit |grand |premier |dernier |vieux |autre |même |seul |long |gros )?|l')(?!(?:dieu|instant|moment|temps|même|autre|autres|soir|matin|coup|fait|mien|tien|sien|bout|fond|long|bord|côté|milieu|dos|point|creux|bas|haut|plus|peu|seul|être|entendre|air|un|une)(?![\wÀ-ÿ]))[a-zà-ÿœ]{2,}/gi;
    const things = /(?<![\wÀ-ÿ])(?:le|un|ce|mon|ton) (?:téléphone|portable|réveil|train|taxi|bus|ascenseur|vent|moteur|bruit|chien|chat)(?![\wÀ-ÿ])/i.test(n1);
    if (IL.test(n1) && things) return t; IL.lastIndex = 0;
    const noun = (z) => (z.match(THING) || []).length > 0;
    const il2 = (g0) => { let prev = ""; return g0.replace(/’/g, "'").replace(/pour qu'il (sente|voie|sache|comprenne) (?=que je |que c'est |ma |mon |mes )/g, "pour que tu $1s ").replace(/[^.!?\n]+[.!?\n]*/g, (z) => {
      const list = []; let m; const R0 = new RegExp(IL.source, "gi"); while ((m = R0.exec(z))) list.push({ at: m.index, w: (m[1] || "").toLowerCase(), cl: m[2].toLowerCase(), v: m[3].toLowerCase(), imp: IMP.test((m[2].replace(/^(?:ne |n')/i, "") + z.slice(m.index + m[0].length - m[3].length)).trim()) });
      const before = prev; prev = z; if (!list.some((k) => !k.imp)) return z;
      const mine = (k) => !k.imp && PERSON.test((/s'$/.test(k.cl) && k.v === "arrête" ? "" : "") + k.v) && (SURE.test(k.v) && !/s['e] ?$/.test(k.cl) || !noun(z.slice(0, k.at)) && !(k.at < 4 && noun(before.slice(-90)) && !/m[e'] ?$/.test(k.cl)));
      // La même phrase parle du même homme d'un bout à l'autre : tout, ou rien
      if (!list.some(mine) || list.some((k) => !k.imp && !TO2(k.v))) return z;
      let y = z.replace(new RegExp(IL.source, "gi"), (q, w, cl, v, at) => { const k = list.find((u) => u.at === at); if (!k || k.imp) return q; const c = cl.replace(/se /g, "te ").replace(/s'/g, "t'"), W = (w || "").toLowerCase(), head = !w ? (/^I/.test(q) ? "Tu " : "tu ") : W === "s'" ? "si tu " : /qu'$/.test(W) ? w.slice(0, -1) + "e tu " : w + "tu "; return head + c + TO2(v.toLowerCase()); });
      return y.replace(/((?<![\wÀ-ÿ])tu (?:ne |n')?(?:veux|voulais|vas|allais|peux|pouvais|dois|devais|oses|osais|viens|finis)[^,.;!?]{0,18}?) s(e |')(?=[a-zà-ÿ]+(?:er|ir|re)(?![\wÀ-ÿ]))/g, "$1 t$2"); }); };
    const D = { sa: "ta", son: "ton", ses: "tes" }, k1 = (a, b) => (/^[A-ZÀ-Ý]/.test(a) ? b.charAt(0).toUpperCase() + b.slice(1) : b);
    return parts.map((g) => (/^[«(]/.test(g) ? g : il2(g)
      .replace(new RegExp("(?<![\\wÀ-ÿ])(sa|son|ses) ((?:deux |autre |propre )?(?:" + BODY2 + "))(?![\\wÀ-ÿ])", "gi"), (m, d, n) => k1(d, D[d.toLowerCase()]) + " " + n)
      .replace(/(?<![\wÀ-ÿ])(la|le|les) si(enne|en|ennes|ens)(?![\wÀ-ÿ])/gi, "$1 ti$2").replace(/(?<![\wÀ-ÿ])((?:je|ne|pas|pour|de|à|et|sans|qui|que|peux|vais|veux|dois|ose|jamais|plus|ni) )lui (?=[a-zà-ÿ]+)/g, (m, a, at, all) => { const v = all.slice(at + m.length).match(/^[a-zà-ÿ]+/)[0]; return /^(?:aussi|seul|et|ou|qui|que|même|ne|sur|dans|contre|mais|avec|encore)$/.test(v) ? m : a + (/^[aeiouyhéèê]/.test(v) ? "t'" : "te "); })
      .replace(/(?<![\wÀ-ÿ])(contre|sur|vers|avec|devant|derrière|près de|face à|autour de|à côté de) lui(?![\wÀ-ÿ])/g, "$1 toi"))).join("").replace(/(?<![\wÀ-ÿ])(te (?:voir|laisser|entendre|sentir|regarder|faire)) se (?=[a-zà-ÿ]+(?:er|ir|re)(?![\wÀ-ÿ]))/g, "$1 te ");
  }
  // « Me retrouve debout, ton sexe à hauteur de ma bouche », « je halète contre ta queue » : ils sont debout face à face (Josiane, 29/12)
  const ORAL = /(?:contre|autour de|sur|le long de) (?:ta (?:queue|bite|verge)|ton (?:sexe|gland|membre))|(?:sexe|queue|bite|gland) (?:a hauteur de|dans|entre|contre|sur) (?:ma bouche|mes levres)|je t'aspire|je te suc|ma succion|en bouche|levres[^.!?]{0,30}autour de toi/, ORALBY = /(?:souffle|halet|ris(?![a-z])|rire|gemi|murmur|soupir|respir|bouche|levres|langue|succion|aspire|suc)/;
  const KNEELS = /(?:a|sur mes) genoux(?! craqu)|m'agenouille|accroupi|redescends|me (?:baisse|laisse (?:glisser|tomber|descendre))|je (?:glisse|descends|coule) (?:le long|jusqu'a)|tete-beche|me retourne sur toi|te (?:rallonge|repousse|renverse|pousse)/;
  const FAR = /^(?:debout|mur|portee|dessus|derriere|cuillere|face|assise)$/;
  const oral = (z) => !/(?<![a-z])(?:ma chatte|mes (?:muscles|parois|jambes|cuisses|hanches|fesses|reins)|mon (?:bassin|corps|sexe))(?![a-z])[^,]{0,40}autour de/.test(z) && ORAL.test(z) && ORALBY.test(z) && !/(?:main|doigts|paume)[^,]{0,30}(?:autour de|sur|contre)/.test(z.replace(/(?:levres|bouche|langue)[\s\S]*$/, ""));
  function unreach(t, x) {
    if (!x || !FAR.test(x.pose || "") || x.members) return false; const n = fold(narrOf(t)); if (KNEELS.test(n)) return false;
    const u = fold(String(((x.messages || []).filter((m) => m.role === "user").slice(-1)[0] || {}).content || "")); if (/suce|ta bouche|en bouche|a genoux|agenouill|redescend/.test(u)) return false;
    return (n.match(/[^.!?…\n]+/g) || []).some(oral);
  }
  /** Dernier recours, sans nouvelle demande : la bouche qui n'y est pas retourne à son cou. */
  function reach(t, pose, last) {
    if (!FAR.test(pose || "") || KNEELS.test(fold(narrOf(t))) || /suce|ta bouche|en bouche|a genoux|agenouill|redescend/.test(fold(last || ""))) return t; let left = words(t);
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g
      .replace(/((?:souffle|halète|ris|rire|gémis|gémissement|murmure|soupire|soupir|respire)[^,.!?…*]{0,24}) (?:contre|sur) (?:ta (?:queue|bite|verge)|ton (?:sexe|gland|membre))/gi, "$1 contre ton cou")
      .replace(/, ton sexe à hauteur de (?:ma bouche|mes lèvres)/gi, ", ta bouche tout près de la mienne")
      .replace(/(?:,| et)? ?(?:mes lèvres|ma bouche|ma langue|je t'aspire|je te suce)(?![\wÀ-ÿ])[^,.!?…*]*?(?= (?:alors|tandis|pendant) que |[,.!?…*]|$)/g, (z) => { const f = fold(z); if (!(/je t'aspire|je te suce/.test(f) || /autour de (?:toi|ta|ton)|serr|contre toi|gland|queue|bite/.test(f)) || left - words(z) < 18) return z; left -= words(z); return ""; }))).join("").replace(/\*\s*[,.]\s*/g, (z) => (/^\*\s*,/.test(z) ? "*" : z)).replace(/ +([,.])/g, "$1").replace(/,(?:\s*,)+/g, ",").replace(/,\s*(?=[.!?…])/g, "");
  }
  /** « Et si je ne termine pas ? », dit par elle, alors que c'est ce qu'il vient d'écrire. */
  function parrot(t, last) {
    const L = " " + keyOf(String(last || "").replace(/[*«»]/g, " . ")) + " "; if (words(last || "") < 4) return t; let left = (t.match(/«[^»]*»/g) || []).reduce((n, q) => n + words(q), 0);
    return t.replace(/«([^»]*)»/g, (m, q) => { const k = q.replace(/[^.!?…]+[.!?…]*/g, (z) => { const n = words(z), f = keyOf(z); if (n < 4 || left - n < 4 || !/(?<![a-z])(?:je|j|me|m|ma|mon|mes|moi)(?![a-z])/.test(f) || L.indexOf(" " + f + " ") < 0) return z; left -= n; return " "; }).replace(/\s+/g, " ").trim(); return /[A-Za-zÀ-ÿ0-9]/.test(k) ? "« " + k + " »" : ""; });
  }
  /** Part de la réponse déjà écrite mot pour mot dans les deux précédentes (0 à 1). */
  function echo(t, past) { const P = (past || []).slice(-2).join("\n"), d = repeats([P]), S = sents(bare(t).replace(/\[[^\]\n]*\]\s*:/g, "\n").replace(/[«»*()]/g, "\n")); let a = 0, b = 0; S.forEach((z) => { const n = words(z); b += n; if (d(z) || n >= 3 && n < 5 && (" " + keyOf(P) + " ").includes(" " + keyOf(z) + " ")) a += n; }); return b ? a / b : 0; }
  const HIS_BODY = /(?:, | en |, en )(?:observant|remarquant|notant|voyant|sentant|guettant) (?:la façon dont |comme |que |comment )?(?:ta|ton|tes) (?:mâchoires?|voix|respiration|souffle|regard|yeux|épaules?|poings?|muscles?|doigts|mains?|sourire|lèvres|front) [^,.!?…*«»]*/g;
  function hisOwn(t, user) {
    t = t.replace(HIS_BODY, (m) => { const u0 = fold(user); return stems(m).slice(1).some((w) => u0.indexOf(w) >= 0) ? m : ""; });
    const u = fold(user), total = words(t); let left = total;
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^[«(]/.test(g)) return g;
      return g.replace(/[^.!?…*\n]+[.!?…]*/g, (s, at) => { if (!HIM.test(s)) return s; const k = (fold(s).match(/[a-z]{4,}/g) || []).filter((w) => !/^(?:avec|dans|contre|puis|alors|entre|mains?|doigts?|levres?|bouche|bras|sans|pour|plus|vers|cuisses?|jupe)$/.test(w));
        if (k.some((w) => u.indexOf(w.slice(0, 5)) >= 0) || left - words(s) < Math.max(24, total * 0.55)) return s; left -= words(s); return ""; }); }).join("");
  }
  // « (Je pose mon sac sur la table.) », « (Un silence.) » : des gestes, pas des pensées
  const ACTP = /^\s*(?:(?:Je|J'|Elle) ?(?:me |m'|te |t'|la |le |les |l'|lui |se |s')?(?:pose|repose|marque|baisse|relève|lève|croise|décroise|penche|assois|assieds|assoit|redresse|tourne|détourne|souris|ris|hoche|hausse|prends|attrape|serre|recule|avance|approche|tends|glisse|passe|regarde|ferme|ouvre|inspire|soupire|respire|mords|rougis|tire|rit|sourit)(?![\wÀ-ÿ])|Un (?:silence|temps|soupir|sourire)|(?:Ma voix|Mes doigts|Mes mains|Ma main|Mon regard|Mes yeux|Mes joues) )/i;
  const acts = (t) => t.replace(/\(([^()\n]{3,300})\)/g, (m, i) => (ACTP.test(i) && words(i) <= 10 && !/(?<![\wÀ-ÿ])(?:dis(?:ais)?|demande|sais|pense|crois|voudrais|aurais|devrais|pourrais|espère|malgré moi|pourvu|si|pourquoi|tant pis|jamais)(?![\wÀ-ÿ])/i.test(i) ? "*" + i.trim() + "*" : m))
    // Pensée non refermée, ou annoncée (« *Je pense : pourvu qu'il dise oui.* »)
    .replace(/\(([^()\n]{6,300}[.!?…])[ \t]*$/gm, "($1)").replace(/\*[ \t]*((?:Je me demande|Est-ce que je|Qu'est-ce que je (?:fais|dis)|Et si (?:je|il|elle|tu|on))(?![\wÀ-ÿ])[^*«»()\n]{4,200})\*/g, "($1)").replace(/\*[ \t]*Je (?:me )?(?:pense|dis|songe)(?: tout bas| en silence)?[ \t]*:[ \t]*([^*«»()\n]{4,200})\*/g, (m, k) => "(" + cap(k) + ")");
  /** « … » Elle ouvre les bras. « … » : ce qui est hors des guillemets est de la narration, même sans étoiles. */
  function stars(t) {
    if (!/«[^»]+»/.test(t)) return t;
    return t.split("\n").map((l) => {
      const m = l.match(/^(\s*\[[^\]\n]+\] : )?([\s\S]*)$/), head = m[1] || "", body = m[2]; if (!body.trim() || (body.match(/\*/g) || []).length % 2) return l;
      const said = /«[^»]*»/.test(body), alone = /^\s*(?:Je |J'|Elles? |Tu |Un |Une |Le |La |Les |Mes |Ma |Mon |[A-ZÀ-Ý][a-zà-ÿ]+ (?:et |se |te |s'|t')?[a-zà-ÿ]+e(?:nt)? )/.test(body); if (!said && !(alone && !/[*«(]/.test(body))) return l;
      return head + body.split(/(«[^»]*»|\*[^*]*\*|\([^()]*\))/).map((p, i) => { if (i % 2 || words(p) < 2) return p; const k = p.match(/^([\s,;:.!?…—–-]*)([\s\S]*?)(\s*)$/); return k[1] + "*" + k[2] + "*" + k[3]; }).join("");
    }).join("\n");
  }
  /** « Pas une question de « promesse », non : à *ton* rythme. » : guillemets imbriqués et mot appuyé restent dans la parole. */
  function nested(t) {
    return t.split("\n").map((l) => {
      if (!/«[^»]*«|«[^»]*\*[^*«»\s][^*«»]{0,28}\*[^»]*»/.test(l)) return l; let d = 0, max = 0, bad = false, out = "";
      for (const ch of l) { if (ch === "«") { d++; max = Math.max(max, d); out += d > 1 ? "“" : ch; } else if (ch === "»") { out += d > 1 ? "”" : ch; d--; if (d < 0) bad = true; } else out += ch; }
      const k = bad || d !== 0 || max > 2 ? l : out.replace(/“\s+/g, "“").replace(/\s+”/g, "”");
      return k.replace(/«[^»]*»/g, (q) => q.replace(/\*([^*\n]{1,30})\*/g, (m, w) => (words(w) <= 3 && !/^(?:je|j'|elle|un) /i.test(w.trim()) && !/[.!?…]$/.test(w.trim()) ? w : m)));
    }).join("\n");
  }
  // « le tissu de mon jupe », « Ma voix reste doux », « tu mentes » : accords des mots qui reviennent dans ces scènes
  const NF = "jupe|robe|chemise|veste|culotte|ceinture|cravate|manche|poche|montre|bague|main|bouche|langue|joue|cuisse|jambe|hanche|poitrine|nuque|gorge|peau|voix|tête|taille|mâchoire|respiration|paume|lèvre|mèche|chambre|cuisine|porte|chaise|table|tasse|bouteille|voiture|maison|vie|fille|mère|soeur|sœur|femme|compagne|colère|question|réponse|phrase|promesse|patience|pudeur|peur|faim|soif|fatigue|curiosité|chaleur|douceur|caresse|journée|soirée|nuit|couronne|serviette|clé|douche|salle|fenêtre|lumière|musique";
  const NM = "sac|manteau|chemisier|pull|pantalon|jean|tailleur|foulard|collier|bras|dos|ventre|bassin|visage|front|nez|menton|cou|torse|genou|doigt|pouce|poignet|coude|regard|sourire|souffle|corps|coeur|cœur|canapé|lit|fauteuil|verre|café|thé|bureau|couloir|salon|mari|père|fils|gendre|silence|bruit|geste|mot|rire|parfum|téléphone|message|travail|décolleté|bouton|tissu|soutien-gorge|dîner|week-end|matin|soir";
  const accords = (t) => { const L = "(?<![\\wÀ-ÿ'’-])", R = "(?![\\wÀ-ÿ-])", up = (a, b) => (/^[A-ZÀ-Ý]/.test(a) ? b.charAt(0).toUpperCase() + b.slice(1) : b), F = { mon: "ma", ton: "ta", son: "sa", le: "la", un: "une", ce: "cette", du: "de la", au: "à la" }, M = { ma: "mon", ta: "ton", sa: "son", la: "le", une: "un", cette: "ce" };
    return t.replace(new RegExp(L + "(mon|ton|son|le|un|ce|du|au) (" + NF + ")" + R, "gi"), (m, d, n) => (/^le$/i.test(d) && /^(?:montre|porte|bouche|caresse|douche|taille|question|couronne|table|bague)$/i.test(n) ? m : up(d, F[d.toLowerCase()]) + " " + n)).replace(new RegExp(L + "(ma|ta|sa|la|une|cette) (" + NM + ")" + R, "gi"), (m, d, n) => (/^la$/i.test(d) && /^(?:souffle|lit)$/i.test(n) ? m : up(d, M[d.toLowerCase()]) + " " + n))
      .replace(/(?<![\wÀ-ÿ])((?:[Mm]a|[Tt]a|[Ll]a) (?:voix|main|peau|bouche|joue|paume|respiration) (?:est|reste|devient|se fait|redevient)(?: (?:très|si|trop|plus|un peu|presque|toute))?) (doux|bas|froid|chaud|sourd|tremblant|lent|léger|sec|court|brûlant|posé|calme|hésitant|étranglé|enroué)(?![\wÀ-ÿ])/g, (m, a, w) => a + " " + ({ doux: "douce", bas: "basse", léger: "légère", sec: "sèche", calme: "calme" }[w] || w + "e"))
      .replace(/(?<![\wÀ-ÿ])([Tt]u) (ment|sent|part|sort|dorm|serv)es(?![\wÀ-ÿ])/g, (m, a, w, at, all) => (/que? ?$/.test(all.slice(Math.max(0, at - 4), at)) ? m : a + " " + { ment: "mens", sent: "sens", part: "pars", sort: "sors", dorm: "dors", serv: "sers" }[w])).replace(/(ongles?) vernis rouges?(?![\wÀ-ÿ])/g, (m, a) => (/s$/.test(a) ? "ongles vernis de rouge" : "ongle verni de rouge")); };
  // « Marc ne m'a jamais touché comme ça », dit par une femme
  const VT = "touch|embrass|caress|regard|serr|port|prenn|attir|laiss|gard|aim|désir|suiv|retienn";
  const felt = (t) => t.replace(/(?<![\wÀ-ÿ])([Jj])e veux toi(?![\wÀ-ÿ])/g, "$1e te veux, toi")
    // « Dis que tu veux moi », « je veux que tu touches moi », « Tu m'embrasser sans m'arrêter ? », « Mon souffle s'accélère sous ton pull » (le sien)
    .replace(/(?<![\wÀ-ÿ])([Tt])u veux moi(?![\wÀ-ÿ-])([^«»]{0,70}?pour )l'avoir(?![\wÀ-ÿ])/g, "$1u me veux$2m'avoir").replace(/(?<![\wÀ-ÿ])([Tt])u veux((?: vraiment| encore| toujours| juste)?) moi(?=\s*[.,!?…»])/g, "$1u me veux$2").replace(new RegExp("(?<![\\wÀ-ÿ])([Tt])u ((?:" + VT + ")es) moi(?=\\s*[.,!?…»])", "g"), (m, a, v) => a + "u " + (/^[aeé]/.test(v) ? "m'" : "me ") + v)
    .replace(/(?<![\wÀ-ÿ])Tu (m'|me )([a-zà-ÿ]+er)(?= (?:sans |encore|maintenant|ici|comme )[^.!?«»]*\?|\s*\?)/g, (m, c, v) => (c === "m'" ? "T'" : "Te ") + v).replace(/(?<![\wÀ-ÿ])([Tt]u (?:m'|me |t'|te )(?:embrass|touch|caress|regard|serr|attir|demand|laiss|aim|donn|parl))er(?![\wÀ-ÿ])/g, "$1es")
    .replace(/(?<![\wÀ-ÿ])((?:[Mm]on|[Mm]a|[Mm]es) (?:souffle|cœur|coeur|peau|ventre|pouls|respiration|poitrine|seins|hanches?|taille|dos|corps)(?![\wÀ-ÿ])[^.!?*«»,]{0,30} sous )t(on|a|es) (?=(?:pull|chemisier|chemise|robe|jupe|haut|top|t-shirt|débardeur|corsage|soutien-gorge|peignoir|nuisette)(?![\wÀ-ÿ]))/g, "$1m$2 ").replace(/(?<![\wÀ-ÿ])([Jj]e (?:te |le |la |les |lui |vous )?)(serr|resserr|caress|embrass|pouss|repouss|tir|attir|pos|pass|gliss|laiss|accroch|agripp|recul|avanc|bascul|mont|gard|regard|frôl|effleur|murmur|souffl|continu|tourn|retourn|ferm|remont|lâch|cherch)é(?![\wÀ-ÿ])/g, "$1$2e").replace(/(?<![\wÀ-ÿ])(tu (?:me |m'|te |t'|la |le |les |l'|nous )?[a-zà-ÿ]{2,}[a-qs-zà-ÿ])as(?![\wÀ-ÿ'-])/g, "$1es").replace(/(?<![\wÀ-ÿ])((?:m'|t'|l'|lui |nous |vous )?(?:ai|as|a|avais|avait|avez|ont)(?: (?:pas|jamais|déjà|toujours|bien|rien))?) dis(?![\wÀ-ÿ-])/g, "$1 dit").replace(/(?<![\wÀ-ÿ])(m'(?:a|as|avait|avais|ont|aura|auras) (?:(?:jamais|pas|plus|déjà|toujours|encore|vraiment|autant|si bien|tant) )*(?:touché|embrassé|caressé|regardé|désiré|aimé|attiré|troublé|serré|surpris|séduit))(?![\wÀ-ÿ])(?! (?:le|la|les|l'|un|une|mon|ma|mes|au|aux) ?)/g, (m, a) => a + "e");
  // Fautes que le modèle refait (« puis je les reviens vers toi », « je géme »)
  // « J'encaisss ton crochet », « Je croise les bras, attend ton mouvement », « j'encaisses », « T'asseoir »
  const IRE = { attend: "attends", prend: "prends", tend: "tends", rend: "rends", entend: "entends", descend: "descends", perd: "perds", mord: "mords", répond: "réponds", tient: "tiens", retient: "retiens", vient: "viens", sent: "sens", met: "mets", sourit: "souris", rit: "ris", finit: "finis", saisit: "saisis", dit: "dis", fait: "fais", voit: "vois", suit: "suis", sort: "sors", ressent: "ressens", sente: "sens" };
  const typos = (t) => t.replace(/([bcdfglmnprst])\1\1+(?=[ ,.;!?…*])/g, "$1$1e").replace(/([bcdfglmnprst])\1\1+(?=[a-zà-ÿ])/g, "$1$1").replace(/(?<![\wÀ-ÿ])([Jj]')([a-zà-ÿ]{3,})es(?= (?:ton|ta|tes|le|la|les|un|une|mon|ma|mes) )/g, "$1$2e")
    .split(/(«[^»]*»|\([^()\n]*\))/).map((g) => (/^[«(]/.test(g) ? g : g.replace(/(?<![\wÀ-ÿ])(?:Je |J')[^.!?…*\n]+/g, (z) => z.replace(/(, (?:puis )?|(?<![,\wÀ-ÿ]) et )((?:(?:te|t'|me|m'|le|la|les|l') ?)?)(attend|prend|tend|rend|entend|descend|perd|mord|répond|tient|retient|vient|sente?|met|sourit|rit|finit|saisit|voit|suit|sort|ressent)(?= (?:ton|ta|tes|que tu|le|la|les|un|une|mon|ma|mes|à|dans|sur|vers|contre)(?![\wÀ-ÿ]))/g, (m, a, c, v, at, all) => (/(?:qui|que|quand|où|dont|tandis|pendant|comme|si)(?![\wÀ-ÿ])[^,]*$|(?<![\wÀ-ÿ])(?:ton|ta|il|elle|on|le|la|un|une|mon|ma) [a-zà-ÿ]+ [a-zà-ÿ]+e?$/.test(all.slice(0, at)) && / et /.test(a) ? m : a + c + IRE[v]))))).join("");
  // « c'est toi qui me tient », « Je ricoche nerveusement » (elle ricane), « une main dans ta nuque, l'autre sur ta nuque », « (Tu as huit ans de plus. Ça ne le protège pas.) »
  const TOI = Object.assign({ a: "as", est: "es", va: "vas", peut: "peux", veut: "veux", sait: "sais", doit: "dois", croit: "crois" }, IRE);
  // Nemotron glisse parfois un mot anglais (« tu les opens, ces yeux ? », « je n'ai eyes que pour toi »)
  const EN = { eyes: "yeux", opens: "ouvres", lips: "lèvres", hands: "mains", hand: "main", smile: "sourire", breath: "souffle", heart: "cœur", skin: "peau", slowly: "lentement", softly: "doucement", really: "vraiment", with: "avec", fingers: "doigts", always: "toujours", never: "jamais", again: "encore" };
  const quirks = (t) => t.replace(/(?<![\wÀ-ÿ'’-])(eyes|opens|lips|hands?|smile|breath|heart|skin|slowly|softly|really|with|fingers|always|never|again)(?![\wÀ-ÿ'’-])/g, (m) => EN[m] || m).replace(/ n'ai yeux que/g, " n'ai d'yeux que").replace(/([Pp])encch/g, "$1ench")
    // « mon souffle chaud contre ma peau » : contre la sienne, à lui
    .replace(/(?<![\wÀ-ÿ])([Mm]on souffle(?: (?:chaud|court|tiède|brûlant|lent|léger))? (?:contre|sur|dans|effleur\w+|frôl\w+|gliss\w+ (?:sur|contre)) )m(a peau|a nuque|a joue|a bouche|on cou|on oreille|es lèvres)(?![\wÀ-ÿ])/g, "$1t$2")
    .replace(/(?<![\wÀ-ÿ])((?:[Cc]'(?:est|était) (?:bien |encore |toujours |plutôt )?|(?<=^|[.!?…«]\s*))[Tt]oi qui (?:ne |n')?(?:me |m'|te |t'|le |la |les |l'|nous |y |en )?)([a-zà-ÿ]+)(?![\wÀ-ÿ'-])/g, (m, a, v) => a + (TOI[v] || (/(?:[^aeiouyé]|[iuéè][a-z]|gu|qu|ch)e$/.test(v) && !/^(?:me|te|le|ne|se|que|de|je|elle|cette|entre|contre|autre|même|encore|presque|juste)$/.test(v) ? v + "s" : v)))
    .replace(/(?<![\wÀ-ÿ])([Tt]u (?:te |me |nous )?)ment(?![\wÀ-ÿ])/g, "$1mens").replace(/(que je )m'embrasse(?= (?:sans|encore|maintenant|là)| ?[?.!])/g, "$1t'embrasse").replace(/(?<![\wÀ-ÿ])((?:[Mm]a|[Tt]a) bouche(?: (?:se )?(?:colle|collée|revient|reste|posée|collée à)[a-zà-ÿ ]{0,12}?)?) (aux|sur les) tiennes(?![\wÀ-ÿ])/g, (m, a, p) => a + (p === "aux" ? " à la tienne" : " sur la tienne")).replace(/(?<![\wÀ-ÿ])([Jj]e) ricoche(?=(?: nerveusement| doucement| bas| tout bas)?[,.!…*])/g, "$1 ricane").replace(/(une main (?:dans|sur) (ta nuque|ton cou|ton dos|ton épaule|ta hanche|ta joue|tes cheveux)), (?:et )?l'autre (?:dans|sur) \2(?![\wÀ-ÿ])/g, "$1")
    .replace(/\(([^()\n]*)\)/g, (m, q) => (/(?<![\wÀ-ÿ])[Tt]u (?!as dit)/.test(q) && !/(?<![\wÀ-ÿ])(?:il|lui|mari|père|frère|fils)(?![\wÀ-ÿ])/i.test(q) ? "(" + q.replace(/(?<![\wÀ-ÿ])([Çç]a|[Cc]ela)( ne)? (?:le |l')(protège|excuse|empêche|arrête|trouble|amuse|sauve)(?![\wÀ-ÿ])/g, (z, a, n, v) => a + (n || "") + (/^[aeiouéè]/.test(v) ? " t'" : " te ") + v) + ")" : m));
  const slips = (t) => quirks(typos(t)).replace(/(?<![\wÀ-ÿ])détoure(s?)(?![\wÀ-ÿ])/g, "détourne$1").replace(/(?<![\wÀ-ÿ])([Jj]e) (les|le|la) reviens(?![\wÀ-ÿ])/g, "$1 $2 ramène").replace(/(puis je) relève (?=vers toi)/g, "$1 les relève ").replace(/(?<![\wÀ-ÿ])([Jj]e) géme(?![\wÀ-ÿ])/g, "$1 gémis").replace(/(?<![\wÀ-ÿ])([Jj]e) halte(?![\wÀ-ÿ])/g, "$1 halète").replace(/(?<![\wÀ-ÿ])([Cc])e (?=(?:aveu|homme|instant|air|endroit|élan|ami|amour|oreiller|espoir|appel|effet|état|écart|aspect|acte|accord|abandon|hiver|hôtel|orgasme|orage|objet|oubli|ordre|après-midi|espace|échange|été|événement|idiot|imbécile|appartement|ascenseur|écran|œil|ongle)(?![a-zà-ÿ]))/g, "$1et ").replace(/(que je) rougne(?![\wÀ-ÿ])/g, "$1 rougisse").replace(/(?<![\wÀ-ÿ])([Jj]e) rougne(?![\wÀ-ÿ])/g, "$1 rougis");
  // « Je ne vous enlève pas votre main » au milieu d'une conversation où ils se tutoient depuis le début
  const IRR = { êtes: "es", avez: "as", allez: "vas", faites: "fais", dites: "dis", voulez: "veux", pouvez: "peux", savez: "sais", devez: "dois", venez: "viens", tenez: "tiens", prenez: "prends", voyez: "vois", croyez: "crois", mettez: "mets", sentez: "sens", partez: "pars", sortez: "sors", attendez: "attends", entendez: "entends", rendez: "rends", perdez: "perds", buvez: "bois", lisez: "lis", connaissez: "connais", finissez: "finis", choisissez: "choisis", rougissez: "rougis", dormez: "dors", ouvrez: "ouvres", répondez: "réponds", comprenez: "comprends", apprenez: "apprends", revenez: "reviens", permettez: "permets", promettez: "promets" };
  const tuV = (v, imp) => { const k = v.toLowerCase(); let w = IRR[k] || (/iez$/.test(k) ? k.replace(/iez$/, "ais") : !imp && /(?:er|ir|rr|dr|evr|ettr)ez$/.test(k) && !/(?:(?:^|re|at)tir|vir|désir|admir|spir|soupir|serr|préfér|espér|exagér|récupér|libér|entr)ez$/.test(k) ? k.replace(/ez$/, "as") : k.replace(/ez$/, imp ? "e" : "es")); if (imp && k === "ouvrez") w = "ouvre"; return /^[A-ZÀ-Ý]/.test(v) ? w.charAt(0).toUpperCase() + w.slice(1) : w; };
  const FEM = /^(?:main|bouche|langue|voix|peau|joue|cuisse|chemise|femme|fille|compagne|mère|soeur|sœur|queue|barbe|nuque|chambre|vie|tête|place|porte|maison|réponse|question|paume|poitrine|respiration|chaleur|ceinture|veste|tenue|présence|bague|belle-mère|façon|manière|parole|promesse|tasse|voiture|chaise|cravate|taille|jambe|caresse|douceur|patience|faute|journée|soirée|nuit|mémoire|curiosité|table|robe|jupe|culotte|montre|clé|cigarette|bière|bouteille|commande|chance|envie|idée|adresse|enfance|assurance|absence|audace|excuse|attention|humeur|odeur|langue|gorge|hanche|fesse|poche|cuisine|salle|douche|télé|chienne|fiancée|épouse|mission|histoire|affaire|opinion|visite|lettre|photo|valise|clef|carte|boîte|assiette|fourchette|moto|chaussure|botte|écharpe|casquette|serviette|couverture|lampe|entreprise|équipe|carrière|santé|force|colère|peur|honte|joie|fierté|tristesse|solitude|liberté|volonté|bonté)$/i, FEMEND = /(?:tion|sion|té|ette|elle|ance|ence|ure|ie|ée|ise|esse|ade|ude|ille|gne|ine)$/i;
  function toTu(t) {
    const V = "(?![\\wÀ-ÿ])", B = "(?<![\\wÀ-ÿ-])";
    // Un vrai pluriel (« même quand vous vous disputez », « entre vous », « vous deux ») reste tel quel
    return t.replace(/[^.!?…\n«»*]+[.!?…]*/g, (s) => { if (!/(?<![\wÀ-ÿ])(?:vous|votre|vos)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])(?:dites|faites)(?![\wÀ-ÿ])/i.test(s) && !/^\s*(?!Assez|Chez|Allez)[A-ZÀ-Ý][a-zà-ÿ]+ez(?=-moi|[ .,!…]|$)/.test(s) || /à vos ordres|à votre service|s'il vous plaît, (?:monsieur|madame)|(?:monsieur|madame|messieurs|mesdames)(?![\wÀ-ÿ])|vous (?:vous|deux|êtes (?:disput|fâch|ensemble|marié))|entre vous|tous (?:les )?deux|vous autres/i.test(s)) return s;
      return s.replace(/(?<![\wÀ-ÿ])([Vv])otre ([a-zà-ÿœ-]+)/g, (m, c, n) => { const f = (FEM.test(n) || FEMEND.test(n) && !/^(?:côté|été|comité|silence|magazine|génie|incendie|parapluie|trophée|musée|lycée|portefeuille|squelette|modèle|signe|domaine|patrimoine|stade|grade)$/i.test(n)) && !/^[aeiouyhéèêœ]/i.test(n); return (c === "V" ? (f ? "Ta " : "Ton ") : f ? "ta " : "ton ") + n; }).replace(/(?<![\wÀ-ÿ])([Vv])os (?=[a-zà-ÿœ])/g, (m, c) => (c === "V" ? "Tes " : "tes "))
        .replace(/asseyez-vous/g, "assieds-toi").replace(/Asseyez-vous/g, "Assieds-toi").replace(new RegExp(B + "([a-zà-ÿ]+(?:ez|tes))-vous" + V, "gi"), (m, v) => (/^(?:voul|pouv|sav|dev|all|av|ête|croy|voy|sent|fait|dit|aim|pens|regard|ven|compr|trouv)/i.test(v) ? tuV(v) + "-tu" : tuV(v, true) + "-toi"))
        .replace(new RegExp(B + "([Vv])ous (ne |n'|m'|me |en |y |le |la |les |l'|nous )*([a-zà-ÿ]+(?:ez|êtes|faites|dites)|êtes)" + V, "g"), (m) => m.replace(/^Vous/, "Tu").replace(/^vous/, "tu").replace(/([a-zà-ÿ]+)$/, (v) => tuV(v)))
        .replace(/(?<![\wÀ-ÿ])((?:[Jj]e|[Ii]l|[Ee]lle|[Oo]n|[Çç]a|[Cc]ela|qui|ne|pour|de|sans|à) )vous (?=[aeiouyéèêàâîôhœ])/g, (m, a) => (/^(?:pour|de|sans|à) $/.test(a) && !/(?:er|ir|re)(?![\wÀ-ÿ])/.test(s.slice(s.indexOf(m) + m.length).split(" ")[0]) ? a + "toi " : a + "t'")).replace(/(?<![\wÀ-ÿ])((?:[Jj]e|[Ii]l|[Ee]lle|[Oo]n|[Çç]a|[Cc]ela|qui|ne) )vous (?=[a-zà-ÿ])/g, "$1te ")
        .replace(/(?<![\wÀ-ÿ])((?:à|de|sur|vers|contre|avec|pour|chez|sans|devant|derrière|près de|comme|que|en|entre|sous) )vous(?![\wÀ-ÿ])/g, "$1toi")
        .replace(/((?:^\s*|[.!?…,«*] ?)(?:[Nn]e |[Nn]')(?:me |m'|le |la |les |l')?)([a-zà-ÿ]+ez|dites|faites)(?![\wÀ-ÿ])/g, (m, a, v) => a + tuV(v, true)).replace(/((?:^\s*|[,«*] ?) ?)([A-ZÀ-Ý]?[a-zà-ÿ]+ez|[Dd]ites|[Ff]aites)(?=-| |[.,!?…]|$)/g, (m, a, v) => (/^(?:chez|assez|nez|rez)$/i.test(v) ? m : a + tuV(v, true)))
        .replace(/ne ([tm])e ([aeiouéèêhy])/g, "ne $1'$2"); });
  }
  /** Ils se tutoient : lui, et elle dans ses dernières réponses, sans aucun « vous ». */
  const tutoie = (msgs) => { const V = /(?<![\wÀ-ÿ])(?:vous|votre|vos)(?![\wÀ-ÿ])/i, l = (msgs || []).slice(-8), h = l.filter((m) => m.role === "assistant").slice(-3), u = l.filter((m) => m.role === "user"); return h.length > 0 && !u.some((m) => V.test(bare(m.content))) && !h.some((m) => V.test(bare(m.content))) && h.some((m) => /(?<![\wÀ-ÿ])(?:tu|toi|ton|ta|tes)(?![\wÀ-ÿ])/i.test(bare(m.content))); };
  /** o : { first, name, user, names[], past[], said, woman, tu, fmt } */
  const MID1 = "\uE010", MID3 = "\uE011";
  // « puis je te embrasse », « je ne ai pas », « que elle » : l'élision oubliée
  const NOEL = /^(?:oui|ouais|ouah|ouistitis?|onze|onzième|et|ou|euh|ah|oh|eh|uns)$/i;
  const elide = (t) => t.replace(/(?<![\wÀ-ÿ'’-])(je|me|te|se|ne|que|jusque|lorsque|puisque|de|le|la) (?=((?:[aeiouâàéèêëîïôûœAEIOUÉÈÊ]|h(?:abite|abill|ésit|ôtel|eure|omme|istoire|umid|umeur|iver|orloge|aleine|onnête|abitu))[a-zà-ÿ]*))/g, (m, a, w) => (NOEL.test(w) || /^[A-ZÀ-Ý]/.test(w) && !/^(?:de|que|lorsque|puisque)$/.test(a) || /^l[ea]$/.test(a) && /^(?:à|a|un|une|en|au|aux|elle|il|ici|encore|aussi|avec|entre|alors|avant|après|ensuite)$/.test(w) ? m : a.slice(0, -1) + "'"));
  function clean(text, o) {
    let t = unpoint(bare(text).replace(/\r/g, "").replace(/^[\s\S]*<\/think>/i, "").replace(/```[a-z]*\n?|```/g, "")).text;
    // La note de scène recopiée, les titres, les listes, le gras
    t = t.replace(/^\s*\[(?:Où en est la scène|À toi|La suite de la scène)[^\]]*\]\s*$/gm, "").replace(/^\s*#{1,6}\s+.*$/gm, "").replace(/^\s*(?:[-•–]|\d+[.)])\s+(?=[*«(\[A-ZÀ-Ý])/gm, "").replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, "");
    t = t.replace(/。/g, ".").replace(/，/g, ", ").replace(/！/g, " !").replace(/？/g, " ?").replace(/：/g, " :");
    // « … en voyant tes mails : *"J'ai besoin de…"*. Alors… » : une citation dans la réplique, pas un geste ; la réplique était coupée en trois
    t = t.replace(/«[^»\n]*»/g, (q) => q.replace(/\*\s*["“”]([^"“”*\n]+)["“”]\s*\*/g, "“$1”").replace(/["“]\*([^"“”*\n]+)\*["”]/g, "“$1”"));
    // « *Il fait exprès. Il *fait* exprès de parler travail.* » : un mot appuyé au milieu d'un geste, qui devenait une réplique (« Fait »)
    t = t.replace(/\*([^*\n]*[ («“'’])\*([^*\s](?:[^*\n]{0,28}[^*\s])?)\*((?:[ ,.!?…;:»)][^*\n]*)?)\*/g, (m, a, w, b) => (/\S/.test(a) && (words(b) || /[.!?…]/.test(b)) ? "*" + a + w + b + "*" : m));
    t = nested(t);
    // « Ton « Hmmmm » me fait rire » : le mot cité était retiré plus loin, et il restait « Ton me fait rire »
    t = t.replace(/(?<![\wÀ-ÿ])([TtCc])(?:on|et|e) (?:petit |grand |simple )?[*]?\s*[«"“]\s*[^»"”\n]{1,40}\s*[»"”]\s*[*]?\s*(?=(?:m'|me |te |t'|est |sonne|résonne|vibre|suffit|arrive|tombe|reste))/g, (m, a) => (/[TC]/.test(a) ? "Ta" : "ta") + " réponse ").replace(/(?<![\wÀ-ÿ])([Tt])on (?=me fait |m'arrache |m'amuse)/g, "$1a réponse ");
    const G = Array.isArray(o.names) && o.names.length > 1, U = String(o.user || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Il écrit à la place du joueur : tout ce qui suit est retiré
    if (U && U !== "le joueur") { const k = t.search(new RegExp("(?:^|\\n)\\s*\\*{0,2}\\[?" + U + "\\]?\\*{0,2}\\s*:", "i")); if (k > 30) t = t.slice(0, k); else if (k >= 0) t = t.replace(new RegExp("(?:^|\\n)\\s*\\*{0,2}\\[?" + U + "\\]?\\*{0,2}\\s*:[^\\n]*", "gi"), ""); }
    if (G) t = labels(t, o.names); else t = t.replace(new RegExp("(^|\\n)\\s*\\*{0,2}\\[?(?:" + [o.name, o.first].filter(Boolean).map((n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\]?\\*{0,2}\\s*:\\s*(?=\\S)", "g"), "$1");
    t = t.replace(/\*{1,2}[ \t]*\(([^()\n]*)\)[ \t]*\*{1,2}/g, "($1)"); // « *(un temps)* »
    if (G) t = t.replace(/\(([Ee]lles? [^()\n]{3,300})\)/g, "*$1*"); // « (elle mime un casque) »
    // Étoile seule en fin ou en début de ligne (« … à travers mes cils.* »)
    t = t.split("\n").map((l) => { const n = (l.match(/\*/g) || []).length; return n % 2 === 0 ? l : !/[«(\[]/.test(l) ? "*" + l.replace(/\*/g, "").trim() + "*" : n === 1 ? l.replace(/\*/, "") : l; }).join("\n");
    t = quoted(stars(acts(t)));
    // Après la fin : ses relances sortent de la réponse (« je n'ai pas fini avec toi », quatre fois de suite)
    if (o.after > 0 && o.after <= 8 && RELANCE.test(fold(t))) { let said = (t.match(/«[^»]*»/g) || []).join(" ").split(/[.!?…]+/).filter((z) => words(z)).length, left = words(t);
      t = t.replace(/«[^»]*»|[^.!?…*«»()\[\]\n]+[.!?…]*/g, (g) => (/^«/.test(g) ? "« " + g.slice(1, -1).replace(/[^.!?…]+[.!?…]*/g, (z) => { if (!RELANCE.test(fold(z)) || said < 2 || left - words(z) < 14) return z; said--; left -= words(z); return ""; }).trim() + " »" : RELANCE.test(fold(g)) && left - words(g) >= 14 ? (left -= words(g), "") : g)); }
    if (!G) t = ownName(t, o.first, o.user, o.woman); else t = t.split("\n").map((l) => { const w = (l.match(/^\s*\[([^\]\n]+)\]/) || [])[1]; return w && o.names.includes(w) ? ownName(l, w, "", o.woman) : l; }).join("\n");
    if (!G && !o.woman) t = herName(t); t = qui(t, o.qui); if (!G) t = third2(t, o); if (!G) t = named(t, o.past, o.user); if (!G && o.last) t = mirror(parrot(t, o.last), o.last);
    if (!G && !o.woman) t = hisPart2(t, (o.others || []).concat(o.first || "", o.name || ""));
    if (!G && o.last) t = swapBody(t, o.last); if (!G && o.act) t = whose(t, o.act); if (!G && o.pose) t = reach(t, o.pose, o.last);
    t = felt(accords(slips(elide(t)))); if (!G && o.tu) t = toTu(t);
    if (o.fmt) { try { t = G ? t.split("\n").map((l) => { const m = l.match(/^(\[[^\]]+\] : )([\s\S]*)$/); return m ? m[1] + o.fmt(m[2]).replace(/\n+/g, " ") : l.trim() ? o.fmt(l) : l; }).join("\n") : o.fmt(t); } catch (_) {} }
    if (G && !o.woman) { try { t = t.split("\n").map((l) => { const w = (l.match(/^\s*\[([^\]\n]+)\]/) || [])[1]; return w && o.names.includes(w) ? hisTu(l, o.names, o.user, w) : l; }).join("\n"); } catch (_) {} }
    if (G) { t = spoken(t, o.names); try { t = layout(t, o.names) || t; } catch (_) {} }
    if (!G) t = t.replace(/([^\s«])[ \t]*»[ \t]*«[ \t]*(?=[^»\n]*»)/g, "$1 ");
    // « … ce qui s'est passé entre vous... et te dire que » : des points de suspension au milieu d'une phrase ne la finissent pas. Une moitié était
    // retirée et l'autre restait seule (« Merci de m'accueillir. et te dire que je trouve… », « C'est… Je suis à la fois exaltée »).
    t = t.replace(/(…|\.{3})(?=[ \t\u00a0]*[a-zà-ÿ])/g, (m) => (m === "…" ? MID1 : MID3));
    if (o.said != null) t = hisOwn(t, o.said);
    if (!G && o.said != null && !/recul|ecart|eloign|retir|lach|part/.test(fold(o.said))) t = t.replace(/,?\s+avant que tu ne (?:recules|t'écartes|t'éloignes|te retires|me lâches|retires [^.,;*«»]{2,24})(?=\s*[.,;*])/g, "");
    // La même phrase, en plus court, deux réponses de suite (« Mon peignoir s'ouvre, et je retiens un grognement. « Doucement, mon neveu. » »)
    if (!G && (o.past || []).length) { const P = o.past.slice(-2).map((k) => bare(k)), B = P.flatMap((k) => sents(k.replace(/[«»*()]/g, "\n")).map((z) => new Set(keyOf(z).split(" ").filter(Boolean)))), said = new Set(P.flatMap((k) => sents((k.match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, " ")).map(keyOf))), all0 = words(t); { const n = {}; o.past.slice(-5).forEach((k) => new Set(sents((bare(k).match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, " ")).map(keyOf)).forEach((z) => { n[z] = (n[z] || 0) + 1; })); Object.keys(n).forEach((z) => { if (n[z] >= 2 && !NO.test(z)) said.add(z); }); } let left = all0, sp = sents((t.match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, " ")).filter((z) => words(z)).length;
      t = t.replace(/«[^»]*»|[^.!?…\n*«»()\[\]]+[.!?…]*/g, (s) => { const n = words(s); if (/^«/.test(s)) { const k = s.slice(1, -1).replace(/[^.!?…]+[.!?…]*/g, (z) => { const w = words(z); if (w < 2 || !said.has(keyOf(z)) || STAY.test(fold(z)) || sp < 2 || left - w < Math.max(16, all0 * 0.55)) return z; sp--; left -= w; return ""; }).trim(); return k ? "« " + k + " »" : ""; }
        const w = keyOf(s).split(" ").filter(Boolean); if (w.length < 6 || left - n < 16 || !B.some((b) => w.filter((z) => b.has(z)).length / w.length >= 0.9)) return s; left -= n; return ""; }); t = seam(t).replace(/ {2,}/g, " ").replace(/^[ \t]+/gm, ""); }
    // Phrases déjà servies
    const dup = repeats(o.past), total = words(t); let left = total;
    // Mot pour mot, même vingt réponses plus tôt (« (Tu vas craquer avant moi, je le sais déjà.) »), et une suite de petites phrases (« Tu ne bouges pas. Tu
    // ne dis rien. Tu laisses faire. »). Un refus ou une limite restent toujours.
    { const old = new Set((o.past || []).slice(-60).flatMap((p) => sents(bare(p).replace(/\[[^\]\n]*\]\s*:/g, "\n").replace(/[«»*()]/g, "\n")).map(keyOf)).filter((k) => k.split(" ").length >= 3)), is = (z) => old.has(keyOf(z)), keep = (z) => NO.test(fold(z)) || STAY.test(fold(z));
      t = t.replace(/«[^»]*»|\([^()\n]*\)/g, (g) => { const l = g.slice(1, -1).match(/[^.!?…]+[.!?…]*/g) || []; const k = l.filter((z, i) => { const n = keyOf(z).split(" ").length; if (!is(z) || keep(z) || !(n >= 6 || is(l[i - 1] || "") || is(l[i + 1] || "")) || left - words(z) < Math.max(24, total * 0.55)) return true; left -= words(z); return false; }); return k.length === l.length ? g : k.some((z) => words(z)) ? g[0] + (g[0] === "«" ? " " : "") + k.join("").trim() + (g[0] === "«" ? " »" : ")") : ""; }); }
    t = t.replace(/[^.!?…\n*«»()\[\]]+[.!?…]+/g, (s) => { if (!dup(s) || STAY.test(fold(s)) && !/sans laisser/.test(fold(s)) || left - words(s) < Math.max(25, total * 0.5)) return s; left -= words(s); return ""; });
    if (o.last != null) { try { t = resaid(t, o.past); } catch (_) {} }
    if (!G && o.last != null) { t = unbit(unstill(t, o.past, o.last), o.past); if (backs((o.past || []).slice(-4)) >= 2 && !/recul|lach|espace|arret|stop|doucement/.test(fold(o.last))) t = unback(t, 24); }
    if (!G && dares(o.past) >= 2) t = undare(t, 28, false);
    if (!G && o.last != null) { t = unrefrain(t, o.worn || refrains(o.past, o.vows), 36) || t; t = unkid(t) || t; }
    if (!G && o.past) { const P = o.past.slice(-3).map((k) => bare(k)); if (P.filter((k) => FILL1.test(k)).length >= 2) t = unfill(t, 20); if (heads(t)) t = unhead(t, P.slice(-2).some((k) => heads(k)) ? 0 : 1); }
    if (o.ghosts && o.ghosts.length && !o.ghosts.some((n) => has(o.last || "", n))) t = unghost(t, o.ghosts, 18);
    if (!G && o.said) t = unquote1(t, o.said);
    if (o.held) t = granted(t); if (!G && o.last != null) t = undoubt(t, o.past);
    if (o.last != null) { try { const G2 = G && o.names.length > 2; t = tighten(t, { past: o.past, said: o.last, max: G ? (G2 ? 180 : 145) : 125, group: G }) || t; } catch (_) {} }
    // Encore trop longue : le dernier paragraphe part s'il n'est que de la narration
    if (!G && o.last != null) { const l = t.split(/\n+/); while (l.length > 2 && words(l.join(" ")) > 130 && !/[«(]/.test(l[l.length - 1]) && words(l.slice(0, -1).join(" ")) >= 60) l.pop(); if (l.length < t.split(/\n+/).length) t = l.join("\n"); }
    t = t.replace(/\uE010/g, "…").replace(/\uE011/g, "...");
    // Un passage par femme : un retour de plus à la fin ne reste que si la réponse n'est pas déjà longue
    if (G) { const l = t.split("\n"), big = o.names.length > 2, max = big ? 150 : 120, w = (k) => (k.match(/^\s*\[([^\]\n]+)\]/) || [])[1]; while (l.length > 2 && words(l.join(" ")) > max && w(l[l.length - 1]) && l.slice(0, -1).some((k) => w(k) === w(l[l.length - 1])) && new Set(l.slice(0, -1).map(w).filter(Boolean)).size > 1) l.pop(); t = l.join("\n"); }
    // Deux répliques seules, l'une sous l'autre : une seule prise de parole. « ( Je vais… » : l'espace laissé par la phrase retirée
    if (!G) t = t.replace(/ ?»[ \t]*\n+[ \t]*«[ \t]*(?=[^»\n]*»)/g, (m, at) => (/\*[ \t]*$/.test(t.slice(0, t.lastIndexOf("«", at))) ? m : " ")); t = t.replace(/\([ \t]+(?=\S)/g, "(");
    // Réplique annoncée puis coupée (« Estelle ricane, pour marquer le rythme : »)
    t = t.replace(/\s*:(\s*\*?)\s*$/, ".$1");
    t = seam(t); if (!G) t = t.replace(/([^\s«])[ \t]*»[ \t]*«[ \t]*(?=[^»\n]*»)/g, "$1 ");
    // « sur la tienne.La chambre est calme » : l'espace perdu en recollant deux morceaux
    t = t.replace(/([a-zà-ÿ][.!?…])(?=[A-ZÀ-Ý][a-zà-ÿ' ])/g, "$1 ").replace(/([ \u00a0][!?]|\.\.\.|…)(?=[A-Za-zÀ-ÿ])/g, "$1 ").replace(/([a-zà-ÿ]{2}\.)(?=[a-zà-ÿ]{2,}[ ,'])/g, "$1 ").replace(/([”"][ ]?)\.\s*\.(?!\.)/g, "$1.").replace(/([.!?…]”)\./g, "$1");
    t = t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? m : /\n/.test(i) ? "\n" : "")).replace(/«[\s,.!?…]*»|\([\s,.!?…]*\)/g, "").replace(/^\s*\[[^\]\n]+\] :\s*$/gm, "").replace(/[ \t]+([.,…)])/g, "$1").replace(/([«(])[ \t]{2,}/g, "$1 ").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]*[—–-][ \t]*$/gm, "").replace(/([*»)])[ \t]+[—–][ \t]*$/gm, "$1").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return t;
  }
  /** Réplique dite dans la narration (« Estelle lève un sourcil : « Oh, chéri. » ») : rendue à celle qui vient d'être nommée. */
  function spoken(t, names) {
    const N = new RegExp("(?<![A-Za-zÀ-ÿ])(?:" + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![A-Za-zÀ-ÿ])", "g");
    return t.split("\n").map((l) => {
      if (/^\s*\[/.test(l) || !/«[^»]+»/.test(l)) return l; const at = l.indexOf("«"), before = l.slice(0, at).replace(/[\s*]+$/, ""), said = (before.match(/[^.!?…]+[.!?…:,\s]*$/) || [""])[0], who = (said.match(N) || before.match(N) || [])[0]; if (!who || words(before) < 3 || /(?<![\wÀ-ÿ])(?:je |j['’])/i.test(before)) return l;
      const star = /^\s*\*/.test(l); return (star ? "*" + before.replace(/^\s*\*/, "").replace(/\*/g, "") + "*" : before) + "\n[" + who + "] : " + l.slice(at).trim();
    }).join("\n");
  }
  /** « **Estelle** : », « Estelle : », « *[Estelle] :* » → « [Estelle] : », et la narration sur sa propre ligne. */
  function labels(t, names) {
    const N = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    // « *[Yseult] :* » : les étoiles de l'étiquette partent avec elle ; « [Yseult] : *cligne des yeux* » garde les siennes
    t = t.replace(new RegExp("(^|\\n)[ \\t]*(\\*{0,2})\\[?[ \\t]*(" + N + ")(?: [A-ZÀ-Ý][a-zà-ÿ-]+)?[ \\t]*\\]?(\\*{0,2})[ \\t]*:([ \\t]*)(\\*{0,2})(?=[ \\t]*\\S)", "g"), (m, a, s1, n, s2, sp, s3) => a + "[" + n + "] : " + (s1.length > s2.length ? s3.slice(s1.length - s2.length) : s3));
    t = t.replace(new RegExp("\\[[ \\t]*(" + N + ")(?: [A-ZÀ-Ý][a-zà-ÿ-]+)?[ \\t]*\\][ \\t]*:?[ \\t]*", "g"), (m, n, at, all) => (at && all[at - 1] !== "\n" ? "\n" : "") + "[" + n + "] : ");
    // Une étiquette pour toutes (« [Estelle & Apolline] : ») : c'est de la narration
    return t.replace(/(^|\n)\[(?:Narration|Récit|Scène|Narrateur|Narratrice|[A-ZÀ-Ý][a-zà-ÿ-]+(?: ?(?:&|et|,) ?[A-ZÀ-Ý][a-zà-ÿ-]+)+)\][ \t]*:[ \t]*/g, "$1");
  }
  // ---------- Scènes à plusieurs : un passage par femme ----------
  // Narration à part, réplique, narration, réplique… : six morceaux pour une réponse, et des « elle » dont on ne savait plus
  // laquelle c'était. Chaque geste rejoint maintenant le passage de celle qui le fait, avec ce qu'elle dit et ce qu'elle pense.
  const LEADW = "(?:(?:Puis|Et|Alors|Mais|Pendant ce temps|Au même moment|À côté|De l'autre côté|En face|Aussitôt|Lentement|Doucement|Soudain),? )?";
  /** Celle qui agit dans cette phrase : prénom, "" pour un geste commun ou le décor, null si rien ne le dit. */
  function doer(sentence, names) {
    const f = String(sentence || "").replace(/[*’]/g, (c) => (c === "’" ? "'" : "")).trim(), N = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    if (new RegExp("^" + LEADW + "(?:Elles|Toutes|Les (?:deux|trois|quatre|cinq)|L'une)(?![\\wÀ-ÿ])").test(f)) return "";
    // Plusieurs femmes agissent dans la même phrase, impossible à partager : c'est la scène, pas le geste d'une seule
    { const S = new Set((f.match(new RegExp("(?:^|[;,] |(?:^|[ ])et )(?:" + N + ")(?= (?!qui|que|dont|et |ou )[a-zà-ÿ'])", "g")) || []).map((z) => z.replace(/^(?:[;,] | ?et )/, ""))); if (S.size > 1) return ""; }
    const h = f.match(new RegExp("^(.{0,60}?)(?<![A-Za-zÀ-ÿ])(" + N + ")(?![A-Za-zÀ-ÿ])(.{0,24})")); if (!h) return null;
    if (/^,? (?:et|puis|ou) [A-ZÀ-Ý]|^, [A-ZÀ-Ý]/.test(h[3]) && new RegExp("^,? ?(?:et |puis |ou )?(?:" + N + ")(?![A-Za-zÀ-ÿ])").test(h[3])) return "";
    const b = h[1].trim(); if (!b || new RegExp("^" + LEADW.replace(" )?", " ?)?") + "$").test(b) || /^(?:(?:Le|La|Les|Un|Une) [a-zà-ÿ]+(?: [a-zà-ÿ]+)? (?:de|d')|L'[a-zà-ÿ]+ (?:de|d')|[^,]{3,40},)$/.test(b)) return h[2];
    return null;
  }
  /** « Estelle porte une couronne ; Apolline te passe un boa et Yseult ferme la porte. » → trois phrases, une par femme. */
  function clauses(ph, N) {
    const V = "(?=(?:" + N + ") (?!qui|que|dont|et|ou|est la |comme)[a-zà-ÿ'’]+)", k = String(ph).split(new RegExp("\\s*;\\s*" + V + "|,?\\s+(?:et|puis|mais)\\s+" + V + "|,\\s+" + V)); if (k.length < 2) return [ph];
    // « Hana et Ryoko s'y glissent » : à deux, on ne coupe pas
    if (new RegExp("(?:" + N + ") et (?:" + N + ") (?:s['’]y |s['’]|se |te |t['’]|vous |lui |leur |la |le |les |l['’]|y |en )*(?!(?:re|de|sou|par|inter)?(?:vient|tient)|sent|ment)[a-zà-ÿ]+(?:ent|ont)(?![\\wÀ-ÿ])").test(ph)) return [ph];
    const own = new RegExp("^\\s*\\*?(?:" + N + ")(?:,[^,]+,)? [a-zà-ÿ'’]"); if (!k.every((z) => own.test(z) && words(z) >= 2)) return [ph];
    const end = (ph.match(/[.!?…]+\s*$/) || ["."])[0].trim(); return k.map((z, i) => " " + z.trim().replace(/[,;]$/, "") + (i < k.length - 1 ? end : ""));
  }
  /** Réponse à plusieurs → [{ who, text }], dans l'ordre ; who "" : le décor ou un geste commun, en ouverture seulement. */
  function passages(text, names) {
    const out = [], N = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), LAB = new RegExp("^\\s*\\[(" + N + ")\\][ \\t]*:[ \\t]*([\\s\\S]*)$"), src = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
    let cur = null; const push = (who, t) => { t = t.trim(); if (!t) return; const p = out[out.length - 1]; if (p && p.who === who) p.text += " " + t; else out.push({ who, text: t }); };
    src.forEach((l, i) => {
      const m = l.match(LAB) || l.match(/^\s*\[([^\]\n@]{2,40})\][ \t]*:[ \t]*([\s\S]*)$/); if (m) { cur = m[1].trim(); push(cur, m[2]); return; }
      const next = () => { for (let k = i + 1; k < src.length; k++) { const z = src[k].match(LAB); if (z) return z[1]; } return ""; };
      (l.match(/«[^»]*»[ \t.,;!?…]*|\([^()]*\)|\*[^*]+\*|[^«(*]+/g) || [l]).forEach((g) => {
        if (/^[«(]/.test(g)) { if (cur == null) { const nx = next(); cur = names.find((n) => n !== nx) || names[0]; } push(cur, g); return; }
        const star = /^\*/.test(g), body = star ? g.slice(1, -1) : g, w = (t) => (star ? "*" + t.trim() + "*" : t);
        (body.match(/[^.!?…]+(?:[.!?…]+|$)/g) || [body]).flatMap((ph) => clauses(ph, N)).forEach((ph) => {
          if (!/[A-Za-zÀ-ÿ0-9]/.test(ph)) return; let d = doer(ph, names);
          if (d === null && /^\s*(?:Je |J['’]|Ma |Mon |Mes )/.test(ph) && cur == null) { const nx = next(); d = names.find((n) => n !== nx && ph.indexOf(n) < 0) || names[0]; }
          if (d) cur = d; push(cur == null ? "" : cur, w(ph));
        });
      });
    });
    // Les gestes d'ouverture de chacune rejoignent son passage, au lieu de faire des bulles à part
    { const s0 = out.length && !out[0].who ? 1 : 0; let k = s0; while (k < out.length && out[k].who && !/[«(]/.test(out[k].text)) k++; if (k > s0 && k < out.length) for (let i = k - 1; i >= s0; i--) { const z = out.findIndex((p, j) => j >= k && p.who === out[i].who); if (z >= 0) { out[z].text = out[i].text + " " + out[z].text; out.splice(i, 1); k--; } } for (let i = out.length - 1; i > 0; i--) if (out[i].who === out[i - 1].who) { out[i - 1].text += " " + out[i].text; out.splice(i, 1); } }
    out.forEach((p) => { p.text = seam(p.text).replace(/»[ \t]*«/g, "").replace(/[ \t]{2,}/g, " ").trim(); });
    return out;
  }
  /** Chaque passage au « je » de celle qui l'ouvre : « Elle regarde sa main sur ton genou » ne disait plus de qui était la main. */
  function layout(text, names, keepScene) {
    const D = window.leaDuo, P = passages(text, names); if (!P.length) return String(text || "");
    if (!keepScene && P[0].who === "" && P.length > 1) { P[1].text = (P[0].text + " " + P[1].text).replace(/\*[ \t]+\*/g, " "); P.shift(); }
    return P.map((p) => {
      if (!p.who) return p.text; let t = p.text;
      if (!keepScene && names.includes(p.who)) {
        const had = /(?<![\wÀ-ÿ])(?:je|j['’])(?![\wÀ-ÿ])/i.test(narrOf(t)), oth = names.length === 2 ? names.find((n) => n !== p.who) : "";
        // « Elle regarde sa main sur ton genou » : la main de l'autre
        if (!had && oth) t = t.replace(/(?<![\wÀ-ÿ])((?:regarde|fixe|observe|surveille|suit(?: des yeux| du regard)?|écarte|repousse|attrape|saisit|retient|arrête|frôle|effleure) )(?:sa main|son poignet|ses doigts)(?![\wÀ-ÿ])/g, (m, a) => a + { m: "la main", o: "le poignet", d: "les doigts" }[/main$/.test(m) ? "m" : /poignet$/.test(m) ? "o" : "d"] + (/^[AEIOUYHÀ-Ý]/.test(oth) ? " d'" : " de ") + oth);
        // « La main d'Yseult se pose… » → « Ma main » ; « Estelle, assise sur le canapé, lève… » → « Assise sur le canapé, je lève… »
        const me = p.who.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), own = (g) => g.replace(new RegExp("(?<![\\wÀ-ÿ])(Le |La |Les |L['’]|le |la |les |l['’])([a-zà-ÿ]+(?: [a-zà-ÿ]{4,})?) (?:de |d['’])" + me + "(?![\\wÀ-ÿ])", "g"), (m, a, b) => { const k = /^les /i.test(a) ? "mes " : /^la /i.test(a) ? "ma " : "mon "; return (/^[A-Z]/.test(a) ? cap(k) + " " : k) + b; }).replace(new RegExp("(^\\*?|[.!?…] )" + me + ", ([^,.!?…«»*]{3,70}), (?=[a-zà-ÿ])", "g"), (m, a, b) => a + cap(b) + ", " + p.who + " ");
        t = t.replace(/\*[^*]+\*/g, own);
        try { if (D && D.mine) t = D.mine(t, p.who); } catch (_) {}
        if (!had) t = t.replace(/\*[^*]+\*/g, (g) => g.replace(/(^\*|[.!?…] )(Sa|Son|Ses) (?=(?:voix|sourire|regard|yeux|doigts|joues|mains?|souffle|rire|lèvres|bouche|genou|cuisse|épaule)(?![\wÀ-ÿ]))/g, (m, a, b) => a + { Sa: "Ma ", Son: "Mon ", Ses: "Mes " }[b]));
      }
      return "[" + p.who + "] : " + t;
    }).join("\n");
  }
  /** Qui a ouvert les dernières réponses, pour que ce ne soit pas toujours la même. */
  const opener = (t) => (String(t || "").match(/^\s*(?:\*[^*]*\*\s*)?\[([^\]\n]+)\]/) || [])[1] || "";

  window.leaMoteur = { unback, backs, hisTu, typos, quirks, unstill, unbit, brake, unpoint, pointRule, promised, stalled, unquote1, choice, pact, tie, tieOf, outing, vows, refrains, unrefrain, unkid, decide, waver, unfill, unhead, quiOf, bare, herName, named, mirror, climb, dares, undare, ghosts, unghost, stranger, owed, typed2: typed, unreach, reach, third2, parrot, question, answer, whose, hold, dropped, granted, undoubt, swapBody, seenBy, typed, echo, ownName, nearer, target, clauses, resaid, pets, accords, afterglow, calm, loops, move, lean, quoted, toTu, tutoie, MAN, passages, layout, tighten, size, tics, asked, grounded, realWear, build, archive, clean, mark, she, room, ROOM, kinDuo, rules, memory, scene, variety, turns, labels };
})();
