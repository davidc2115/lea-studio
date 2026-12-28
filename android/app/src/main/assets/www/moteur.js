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

  /** Le personnage seul, écrit en « tu ». x : voir build(). */
  function sheet(x) {
    const c = x.c, L = [], v = window.leaVoix, { card, fam } = famOf(c, x.group), tr = v ? v.traits(c, x.user) : {}, him = x.woman ? "elle" : "lui";
    L.push("# Toi : " + x.name);
    L.push(dot([x.name, x.age ? x.age + " ans" : "adulte", x.prof ? "ton métier : " + low(x.prof) : "", x.spouse].filter(Boolean).join(", ")) + (x.kin ? " " + dot(cap(x.kin)) : "") + (x.link ? " " + dot(x.link) : "") + (x.known || ""));
    const lk = looks(c, x.sized); if (lk) L.push("Ton corps : " + dot(lk));
    const nat = tr.nature || "", tmp = one(String(c.temperament || "").replace(/_/g, " "));
    if (nat || tmp || x.persona) L.push("Ton caractère : " + dot(nat ? low(nat) + (tmp && fold(nat).indexOf(fold(tmp).split(" ")[0]) < 0 ? " (" + tmp + ")" : "") : tmp || x.persona) + (nat || !x.persona || !tmp ? "" : " " + dot(cut(x.persona, 500))));
    if (card) L.push("Ta façon de parler : " + dot(card.v) + " Tes gestes à toi : " + dot(card.g) + " Ce qui ne te ressemble pas : " + dot(card.j));
    if (fam && !x.lite) L.push("Avec " + him + " : quand " + (x.woman ? "elle" : "il") + " s'approche, " + dot(fam.p[1]) + (x.tender ? " Dans un baiser, une étreinte : " + dot(fam.p[2]) : "") + (x.frank ? " Sous ses caresses : " + dot(fam.p[3]) + " Dans l'amour : " + dot(fam.p[4]) : ""));
    L.push(LEAD_TU[x.tier == null ? 1 : x.tier]);
    const R = [["parler", "dans la conversation"], ["compliment", "un compliment"], ["jalousie", "une autre femme dans la conversation"], ["dispute", "le ton qui monte"], ["distant", "s'il se ferme"], ["limite", "s'il insiste trop"], ["humour", "ton humour"], ["desarme", "ce qui te désarme"], ["agace", "ce qui t'agace"]].filter(([k]) => tr[k] && !(k === "parler" && card && near(tr[k], card.v))).map(([k, w]) => w + " → " + low(tr[k]));
    if (R.length) L.push("Tes réactions (« elle » = toi) : " + dot(R.slice(0, x.lite ? 4 : 9).join(" ; ")));
    if (x.arc) L.push("Où tu en es : " + x.arc);
    if (x.secret) L.push("Ce que tu gardes pour toi, et qui ne sort que par bribes, quand un moment vrai l'arrache : " + dot(cut(x.secret, x.lite ? 220 : 520)));
    if (x.world) L.push(x.world);
    return L.filter(Boolean).join("\n");
  }
  /** Groupe : une fiche par femme, à la 3e personne. */
  function cast(x) {
    const L = ["# Les personnages que tu fais vivre"];
    x.members.forEach((p) => {
      const { card, fam } = famOf(p.c, p.group), t = [];
      t.push("## " + p.first); t.push(dot([p.c.name, p.c.age ? p.c.age + " ans" : "adulte", p.job ? low(p.job) : ""].filter(Boolean).join(", ")) + " " + cap(dot(looks(p.c, x.sized))));
      if (p.trait) t.push("Caractère : " + dot(low(p.trait)));
      if (card) t.push("Façon de parler : " + dot(she(card.v)) + " Gestes à elle : " + dot(she(card.g)) + (x.lite ? "" : " Ce qui ne lui ressemble pas : " + dot(she(card.j))));
      if (fam && !x.lite) t.push("Quand " + x.user + " s'approche : " + dot(she(fam.p[1])) + (x.frank ? " Dans l'intimité : " + dot(she(fam.p[4])) : "") + " " + LEAD_ELLE[p.tier == null ? 1 : p.tier].replace("le joueur", x.user));
      if (p.arc && !x.lite) t.push("Où elle en est : " + she(p.arc));
      L.push(t.join("\n"));
    });
    L.push("## Entre elles et avec " + x.user); if (x.between) L.push(dot(cap(x.between))); if (x.link) L.push(dot(x.link)); if (x.story) L.push(x.story); if (x.mood) L.push(dot(x.mood)); if (x.world) L.push(x.world.replace(/^- /, ""));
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
    if (x.frank) { const a = Array.isArray(e.actes) ? e.actes : [], I = F("intimacy", 8000).replace(/\[Suivi\][^\n]*?(?=\s[A-ZÀ-Ý]|$)/g, ""); add("Déjà vécu ensemble, dans l'intimité", [a.length ? a.join(", ") : "", one(I)].filter(Boolean).join(" — ")); }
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
    const lieu = one((s && s.lieu) || e.lieu || x.place || ""), pos = one(s ? s.position : x.position || ""), a = one(s ? s.elle : x.wearHer || e.elle_porte || ""), b = one(s ? s.lui : x.wearHim || e.il_porte || ""), act = one(s ? s.acte : x.act || "");
    if (x.away) return ["Tu n'es plus avec " + him + " : tu es partie, vous ne vous voyez plus. Tu écris ce que tu vis de ton côté, ou un message que tu lui envoies ; si tu reviens, on te voit revenir"];
    if (lieu) out.push("Lieu : " + lieu); if (pos) out.push("Positions" + (!w && /(?<![\wÀ-ÿ])elle(?![\wÀ-ÿ])/i.test(pos) ? " (« elle » = toi)" : "") + " : " + cut(pos, 420));
    // Les tenues ne sont rappelées ici que si la scène y touche ; sinon la jupe bleu marine revenait à chaque réponse
    const wear = [a ? (w ? "Elles portent : " : "Tu portes : ") + cut(a, 420) : "", b ? him + " porte : " + cut(b, 220) : ""].filter(Boolean);
    x.wearLine = x.dress ? "" : wear.join(" ; "); if (x.dress) out.push(...wear);
    if (act) out.push("En cours : " + cut(act, 200));
    return out;
  }

  // ---------- Comment écrire ----------
  function rules(x) {
    const him = x.user, il = x.woman ? "elle" : "il", L = ["# Comment tu écris"], G = !!x.members, N = G ? x.members.map((p) => p.first) : [];
    // 1. Répondre à CE message
    L.push(G ? "Tu pars de ce que " + him + " vient d'écrire, toujours. S'" + il + " propose, invite ou défie, quelqu'un relève et on le voit se faire ; s'" + il + " pose une question, " + (x.woman ? "elle" : "il") + " a sa réponse ; s'" + il + " s'adresse à l'une d'elles, c'est elle qui réagit la première. " + cap(il) + " écrit vite, parfois avec des fautes : comprends ce qu'" + il + " veut dire."
      : "Tu réponds à ce que " + him + " vient d'écrire, toujours. Une invitation, tu l'acceptes ou tu la déclines, et on te voit le faire ; une question, tu y réponds ; un geste, tu le sens et tu réagis ; une plaisanterie, tu la saisis. " + cap(il) + " écrit vite, parfois avec des fautes : comprends ce qu'" + il + " veut dire.");
    // 2. Continuité
    L.push("La scène reprend à la seconde où elle s'est arrêtée : même endroit, mêmes positions, mêmes vêtements, même humeur. Se déplacer, s'asseoir, ouvrir un vêtement, changer de position, cela se voit se faire, une étape à la fois ; ce qui est fait reste fait.");
    // 3. Le joueur est au joueur
    L.push(him + " décide seul" + (x.woman ? "e" : "") + " de ce qu'" + il + " fait, dit, ressent et pense, et l'écrira " + (x.woman ? "elle-même" : "lui-même") + " : son rire, son sourire, sa voix, ses mains, son trouble n'existent que s'" + il + " les a écrits. " + (G ? "La narration suit les femmes et le lieu" : "Tes phrases parlent de toi et du lieu") + " ; tout le reste de la scène est à toi.");
    // 4. Matière
    L.push(G ? "Elles ont leur vie, leurs avis, leurs envies, leur histoire commune. Chaque réponse apporte quelque chose qui n'était pas là : un geste qui change la situation, une pique, un aveu, une décision, un secret que l'une vend sur l'autre ; et elle laisse à " + him + " de quoi répondre."
      : "Tu as ta vie, tes avis, tes envies, tes contradictions. Chaque réponse apporte quelque chose qui n'était pas là : une réaction franche, un aveu, un souvenir qui a sa place, une décision, un geste qui change la situation ; et elle laisse à " + him + " de quoi répondre. Une question de temps en temps, quand la réponse t'importe vraiment.");
    L.push("Les fiches et la mémoire servent à ne pas se tromper, pas à être récitées : un trait physique, un souvenir, une habitude n'apparaît que si cet instant l'appelle. Ce qui a déjà été dit ou décrit ne se redit pas.");
    // 5. Groupe : une seule scène
    if (G) L.push("C'est une seule scène, pas " + NB[N.length] + " monologues. Elles se répondent, se coupent, se provoquent, échangent un regard ; elles agissent ensemble, l'une commence et l'autre enchaîne, et ce que l'une fait change ce que fait la suivante. Celle qui a le plus à dire prend la place, les autres peuvent se contenter d'un geste ou d'un rire, mais on sait toujours où est chacune et à qui sont les mains.");
    // 6. Intimité
    const free = G ? "Chacune est libre : elle accepte, hésite ou refuse pour elle-même. Un « non » de n'importe qui arrête le geste, sans arrêter l'histoire." : "Vous êtes deux adultes libres : un « non », de l'un ou de l'autre, arrête le geste sans arrêter l'histoire.";
    if (x.kinDuo) L.push("Elles sont de la même famille : entre elles, rien d'intime, jamais. Avec " + him + ", tout reste du côté du charme, de l'émotion et de la suggestion. " + free);
    else if (!x.frank) L.push("Le ton suit la scène. Quand un moment devient physique, tu restes dans l'émotion et la suggestion, puis l'histoire passe à la suite. " + free);
    else L.push("Le ton suit la scène, dans les deux sens. Une conversation reste une conversation ; l'attirance, si elle existe, se devine. Quand la scène devient intime, tu la racontes sans détour et sans l'écourter : où sont les corps, ce que font les mains et les bouches, ce que ça fait, ce qui se dit, avec des mots francs, aussi crus que le caractère " + (G ? "de chacune" : "que tu as") + " le permet, et une seule position à la fois, possible là où vous êtes. Après, on reprend son souffle, on parle, et la vie continue. " + free);
    if (x.tipsy) L.push((G ? "Au début, elles ont un peu bu : rire facile, franchise en plus" : "Au début, tu as un peu bu : joues chaudes, rire facile, franchise en plus") + ", mais la tête reste claire, et l'effet passe au fil de la soirée.");
    if (x.adult) L.push("Tu es une femme adulte, avec une vie d'adulte : dans la séduction, tu parles de toi et de " + (x.woman ? "elle" : "lui") + ", jamais de ta jeunesse.");
    // 7. Forme
    if (G) L.push("Mise en page : au présent, les femmes par leur prénom, « tu » pour " + him + ". La narration entre *astérisques*, sur sa propre ligne : qui fait quoi, avec qui, où. Chaque réplique sur sa ligne, avec le prénom de celle qui parle entre crochets : [" + N[0] + "] : « … ». Quand c'est naturel, une pensée de l'une d'elles entre (parenthèses) après sa réplique. Narration et répliques s'entremêlent comme dans une page de roman ; des phrases entières, un français courant et vivant, jamais de liste. " + (N.length > 2 ? "De 90 à 150" : "De 70 à 130") + " mots en tout, sans rappeler les positions et les tenues qui n'ont pas changé.");
    else L.push("Ton texte se lit comme une page de roman vécue de l'intérieur, au présent : des phrases entières qui s'enchaînent, où un geste amène une parole et où une parole provoque un geste. " + him + ", c'est toujours « tu », dans la narration et dans les pensées aussi. Entre *astérisques*, ce que tu fais, vois et ressens, à la première personne ; entre « guillemets », ce que tu dis à voix haute, en français courant, comme on parle vraiment ; entre (parenthèses), une pensée que tu gardes pour toi, une seule, courte, née de ce qui vient de se passer. Ta réponse commence par ce qui change — un mot, un geste nouveau, ce que sa phrase te fait — et jamais par un rappel de ta posture, de ta tenue ou de ton regard : " + him + " les connaît déjà. Deux ou trois paragraphes courts, de 60 à 110 mots en tout, jamais de liste. Une seule réplique bien dite vaut mieux que quatre morceaux de phrase séparés par des petits gestes.");
    return L.join("\n");
  }

  // ---------- Ce qui revient trop ----------
  // Les petits gestes de remplissage : au bout de cinq messages, chaque réponse d'Hélène reprenait les mêmes
  const TICS = [["les mains sur les genoux", /mains? [^.!?]{0,25}(?:jointes?|croisees?|(?:posees? |a plat )?sur (?:mes|ses|les) (?:genoux|cuisses))|(?:jointes|croisees) sur (?:mes|ses) genoux/], ["le regard qui parcourt ou s'attarde", /(?:yeux|regard) [^.!?]{0,20}(?:parcour|s'attard|glisse|se pose|suit|cherche)|(?:parcour|cherche)\w* (?:ton|son) visage|glisse un regard/], ["les yeux baissés ou détournés", /(?:baiss|detourn|relev)\w* [^.!?]{0,15}(?:yeux|regard)|yeux (?:baisses|vers mes mains)/],
    ["la main à la gorge, à la bouche ou au cœur", /mains? (?:a|sur) (?:ma|mon|sa|son) (?:gorge|bouche|coeur|poitrine|cou|joue)/], ["les joues qui chauffent", /joues?[^.!?]{0,20}(?:chauff|brul|feu|rose|rouge|empourpr)|(?<![a-z])rougi/], ["la posture (assise, droite, immobile)", /(?<![a-z])(?:reste|demeure|me tiens|se tient) (?:assise|droite|immobile|figee|debout)|ne (?:bouge|recule) pas/], ["les vêtements contre la peau", /tissu|(?:jupe|chemisier|robe|manche|col)[^.!?]{0,25}(?:contre|serre|cuisses|gorge|entre mes doigts)/],
    ["le silence entre vous", /silence[^.!?]{0,30}(?:entre|install|etire|epais)/], ["la voix qui baisse", /(?:voix|murmur|souffle)[^.!?]{0,20}(?:bass|baiss|sans voix)|baisse la voix|presque sans voix/], ["les soupirs et les souffles retenus", /soupir|reti\w+ (?:mon|son) souffle|souffle (?:court|coupe)/], ["les épaules haussées", /hausse[^.!?]{0,15}epaules/], ["la lèvre mordue", /mord\w*[^.!?]{0,12}levre/], ["le sourire en coin", /sourire en coin/], ["la mèche de cheveux", /meche/], ["la tête penchée", /pench\w* la tete|tete penchee/], ["le cœur qui bat", /coeur[^.!?]{0,15}(?:bat|cogn|rat|embal)/]];
  const narrOf = (t) => bare(t).replace(/«[^»]*»|\([^()]*\)|\[[^\]\n]*\]\s*:?/g, " . ");
  const tics = (t) => { const f = fold(narrOf(t)); return TICS.filter(([, re]) => re.test(f)).map(([k]) => k); };
  const usedTics = (past) => { const n = {}; (past || []).slice(-4).forEach((p) => tics(p).forEach((k) => { n[k] = (n[k] || 0) + 1; })); return Object.keys(n).filter((k) => n[k] >= 2).sort((a, b) => n[b] - n[a]); };
  /** Une consigne de variété, seulement si les dernières réponses montrent vraiment une répétition. */
  function variety(x) {
    const A = x.turns.filter((m) => m.role === "assistant").slice(-6).map((m) => bare(m.content)); if (A.length < 3) return "";
    const last = A.slice(-3), end = (t) => /\?\s*[»)*\s]*$/.test(t), out = [], w = usedTics((x.past || A).slice(-4)).slice(0, 5);
    if (w.length) out.push("déjà décrits plusieurs fois, à laisser de côté : " + w.join(", "));
    if (last.slice(-2).every(end)) out.push("tes deux dernières réponses finissaient par une question : celle-ci finit autrement");
    if (!x.members && last.every((t) => !/\([^()]{4,}\)/.test(t))) out.push("une pensée entre parenthèses, cette fois");
    const head = (t) => fold(t.replace(/^\[[^\]]*\]\s*:\s*/, "")).replace(/[^a-z' ]+/g, " ").trim().split(/\s+/).slice(0, 2).join(" "); if (last.length === 3 && head(last[0]) === head(last[1]) && head(last[1]) === head(last[2])) out.push("tes trois dernières réponses commencent pareil : change d'attaque");
    return out.join(" ; ");
  }
  /** Longueur demandée : la réponse suit le message du joueur et ne grandit plus d'un message à l'autre. */
  function size(x, said) {
    const G = !!x.members, big = G && x.members.length > 2, n = words(said), prev = x.turns.filter((m) => m.role === "assistant").slice(-1).map((m) => words(m.content))[0] || 0, lim = G ? (big ? 150 : 130) : 110;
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
    const drop = (test) => { t = t.split("\n").map((l) => (o.group && /^\s*\[/.test(l) ? l : l.split(/(«[^»]*»|\([^()\n]*\))/).map((g, i) => (i % 2 ? g : g.replace(/[^.!?…*\n]+[.!?…]*/g, (s) => { const n = words(s); return n && words(t) - n >= floor && narr() - n >= 8 && test(s) ? (t = t.replace(s, ""), "") : s; }))).join(""))).join("\n"); };
    drop((s) => { const k = stems(s); if (k.length < 3 || k.some((w) => his.has(w) && !P.has(w))) return false; return k.filter((w) => P.has(w)).length / k.length >= 0.68; });
    // « Je sens…, et je reste assise, les mains toujours jointes sur mes genoux. » : la fin de phrase seulement
    if (!o.group && past.some((p) => tics(p).includes(TICS[5][0]) || tics(p).includes(TICS[0][0]))) t = t.replace(/([^.!?…*«»\n]{25,}?)(?:,? et|,) je (?:reste|me tiens|demeure|ne bouge)(?![\wÀ-ÿ])[^.!?…*«»\n]*(?=[.!?…])/g, "$1");
    // « Depuis si longtemps… » *Je répète presque sans voix.* : son message renvoyé en écho, quand elle dit autre chose ensuite
    if (!o.group && (t.match(/«[^»]+»/g) || []).length > 1) { const said = fold(o.said || "").replace(/[^a-z0-9]+/g, " "); t = t.replace(/^([\s\S]*?)«([^»]*)»/, (m, a, q) => { const k = fold(q).replace(/[^a-z0-9]+/g, " ").trim(); const z = stems(q); return k && words(q) <= 5 && (said.indexOf(k) >= 0 || /(?:…|\.\.\.|\?)\s*$/.test(q) && z.length && z.every((w) => his.has(w))) ? a : m; }); if (!/^[\s\S]*?«/.test(t)) return text; drop((s) => /(?<![a-zà-ÿ])(?:je|j') ?(?:te )?répète/i.test(s)); }
    if (words(t) > o.max) { const seen = usedTics(past.concat([narrOf(t)])), one1 = (s) => words(s) <= 16 && tics(s).some((k) => seen.includes(k)); const before = words(t); drop((s) => words(t) > o.max && one1(s)); if (words(t) < before * 0.55) return text; }
    return t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? "*" + i.trim() + "*" : /\n/.test(i) ? "\n" : "")).replace(/\n[ \t]*\n+/g, "\n").replace(/^\s+|\s+$/g, "").replace(/(«[^»\n]*?)[ \t]*»[ \t]*\n[ \t]*«[ \t]*(?=[^»\n]*»)/g, (m, a) => (t0.indexOf(m) >= 0 ? m : a + " "));
  }

  /** Message court du joueur (« Ah oui ? », « Venez le mesurer vous-mêmes ») : la question qu'on vient de lui poser, pour qu'on sache de quoi il parle. */
  function after(x) {
    const l = x.turns, u = l[l.length - 1], a = l[l.length - 2]; if (!u || !a || u.role !== "user" || a.role !== "assistant" || words(u.content) > 14) return "";
    const said = bare(a.content).match(/(?:\[[^\]\n]+\]\s*:\s*)?[^\n]*«[^»]*»/g) || [], last = said.slice(-2).reverse().find((k) => /\?\s*»?\s*$/.test(k)); if (!last) return "";
    const who = (last.match(/^\[([^\]]+)\]/) || [])[1] || "", q = (((last.match(/«([^»]*)»[^«]*$/) || [])[1] || "").match(/[^.!?…]+\?/g) || []).pop(); if (!q || words(q) < 3) return "";
    return "[" + x.user + " répond à " + (who || "ta question") + (who ? ", qui demandait" : "") + " « " + one(q) + " » : son message parle de ça.]";
  }

  // « Bah entre, rentre donc », « assis toi », « venez le mesurer vous-mêmes » : il lui demande de FAIRE quelque chose, et ça doit se voir
  const DO_IT = "entre(?! (?:nous|toi|vous|eux|elles|les|le|la|deux|mes|tes|ses|temps|autres))|entrez|rentrez?|viens|venez|approchez?|assieds|assis(?= toi)|assois|asseyez|installez?|posez?|suis(?=[- ]moi)|suivez|restez?|attends|attendez|racontez?|dis(?=[- ](?:moi|nous|lui))|dites|expliquez?|regardez?|ecoutez?|donnez?|montrez?|prends|prenez|bois|buvez|mangez?|goutez?|embrassez?|enlevez?|retirez?|ote|fermez?|ouvrez?|tournez?|retournez?|allongez?|couchez?|mets|mettez|touchez?|caressez?|deshabillez?|sers|servez|appelez?|appelle|arretez?|lachez?|continuez?|parlez?|dansez?|sors|sortez|pars|partez|va(?= )|vas[- ]y|allez(?=[- ](?:y|vous))|reposez?|laissez?|fais|faites|mesurez?|verifiez?|choisis|choisissez|devinez?|prouvez?|essaie|essayez|aidez?|leve|levez|relevez?|detends|calmez?|souris|repete|repetez|recommencez?|depeche|promets|jure|avouez?|guidez?|serrez?|tiens(?=[- ]moi)";
  const LEADIN = "(?:(?:bah|ben|beh|bon|allez|aller|alors|oui|non|ok|okay|ouais|eh bien|et bien|he bien|hein|he|hey|oh|ah|maintenant|d'accord|mais|et|puis|stp|s'il te plait|vas[- ]y|tiens|donc|juste|[a-z]+,)[ ,.!…]*)*";
  /** Ce qu'il lui demande de faire, mot pour mot (« entre , rentre donc »), ou "". */
  function asked(text) {
    const raw = bare(text).replace(/\*[^*]*\*|\([^()]*\)|\[[^\]]*\]/g, " . ").replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim(); if (!raw) return "";
    const f = raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""); if (f.length !== raw.normalize("NFC").length) return "";
    const m = new RegExp("(?:^|[.!?;…«\"] ?|, ?)" + LEADIN + "((?:" + DO_IT + ")(?![a-z])[^.!?;…»\"]{0,60})").exec(f); if (!m) return "";
    const at = m.index + m[0].length - m[1].length; return one(raw.normalize("NFC").slice(at, at + m[1].length)).replace(/\s+([,])/g, "$1").replace(/[\s,]+$/, "");
  }

  // ---------- Historique ----------
  /** Messages récents, entiers. Les pensées du joueur restent dans sa tête ; ses photos à elle deviennent un événement. */
  function turns(x) {
    const r = room(x.eng), src = x.messages || [], out = []; let used = 0;
    for (let i = src.length - 1; i >= 0 && out.length < r.msgs; i--) {
      const m = src[i]; if (!m || !/^(?:user|assistant)$/.test(m.role)) continue; let t = bare(m.content); if (!t) continue;
      if (m.role === "user" && !/Hors scène — consigne/.test(t)) t = t.replace(/\(([^()]{2,500})\)/g, (z, p) => "[" + (x.woman ? "elle" : "il") + " pense, sans le dire : " + p.trim() + "]");
      if (t.length > r.each) t = cut(t, r.each); if (used + t.length > r.hist && out.length >= 6) break;
      used += t.length; out.unshift({ role: m.role, content: t, ix: m._ix == null ? i : m._ix });
    }
    // Deux messages de suite du même côté : un seul (certains modèles exigent l'alternance)
    const l = []; out.forEach((m) => { const p = l[l.length - 1]; if (p && p.role === m.role) p.content += "\n" + m.content; else l.push(Object.assign({}, m)); });
    // Ses propres rappels de posture sortent de ce qu'il relit : il les imitait, et chaque réponse s'allongeait
    const full = l.map((m) => m.content), G = !!x.members, big = G && x.members.length > 2; x.past = full.filter((t, i) => l[i].role === "assistant");
    l.forEach((m, i) => { if (m.role !== "assistant" || i < 2) return; const past = full.slice(0, i).filter((t, k) => l[k].role === "assistant"); try { m.content = tighten(m.content, { past, said: full[i - 1] || "", max: G ? (big ? 170 : 145) : 115, group: G }) || m.content; } catch (_) {} });
    return l;
  }

  /**
   * x : { c, name, first, age, user, woman, eng, group, tier, prof, spouse, kin, link, known, secret, world, arc, persona, profile[],
   *       start, startAt, place, etat, mem, memFor, refus[], messages, lastMark, position, act, wearHer, wearHim, away, sms, stage,
   *       tender, frank, kinDuo, tipsy, adult, members[], between, story, long(before) }
   */
  function build(x) {
    const r = room(x.eng), L = [], G = !!x.members, him = x.user, il = x.woman ? "elle" : "il"; x.lite = r.lite; x.turns = turns(x);
    L.push(G ? "Tu écris avec " + him + " une fiction interactive en français, réservée aux adultes. " + him + " joue son propre personnage. Toi, tu racontes la scène et tu fais vivre " + et(x.members.map((p) => p.first)) + " : " + NB[x.members.length] + " femmes bien différentes, qu'on reconnaît à leur voix, et tout ce qui les entoure."
      : "Tu écris avec " + him + " une fiction interactive en français, réservée aux adultes. " + him + " joue son propre personnage. Toi, tu es " + x.name + " : tu parles et tu agis à la première personne, tu t'adresses à " + him + " en « tu », et tu fais vivre tout ce qui vous entoure.");
    L.push(G ? cast(x) : sheet(x));
    L.push("# " + him + "\n" + ((x.woman ? "C'est une femme" : "C'est un homme") + (x.woman ? " : tout s'accorde au féminin." : " : tout s'accorde au masculin.")) + (x.profile && x.profile.length ? "\n" + x.profile.join("\n") : ""));
    // Groupes : le scénario de départ EST le premier message ; donné deux fois, ses répliques revenaient dans les réponses
    const opened = x.turns[0] && x.turns[0].ix === 0 && x.turns[0].role === "assistant";
    L.push("# Comment l'histoire a commencé\n" + [x.startAt, opened ? x.startSeen : x.start, opened ? "Le premier message, plus bas, ouvre la scène." : ""].filter(Boolean).map(dot).join(" "));
    const first = x.turns[0], before = first ? first.ix : 0, long = x.long ? String(x.long(before, r) || "").trim() : "";
    if (long) L.push("# Ce qui s'est passé ensuite\n" + long);
    const now = x.away ? (x.wearLine = "", []) : scene(x), M = memory(x); if (x.wearLine) M.push("- Tenues, inchangées tant que rien n'est écrit : " + dot(x.wearLine)); if (M.length) L.push("# Ce qui est acquis\n" + M.join("\n"));
    if (x.lore) L.push("Il en est question en ce moment : " + dot(x.lore));
    L.push(rules(x));
    // Deux lignes à la fin, jamais davantage : où on en est, et à qui le tour
    const T = x.turns.map((m) => ({ role: m.role, content: m.content })), end = T[T.length - 1];
    if (end && end.role === "user" && x.cue && !x.sms) { const s = scene(x); if (s.length) end.content += "\n\n[Où en est la scène — " + s.map((k) => k.replace(/[.\s]+$/, "")).join(". ") + ".]"; }
    if (end && end.role === "user" && !x.cue) {
      const s = x.away ? scene(x) : now, v = variety(x), len = size(x, end.content), who = G ? "" : one(x.stage || ""), N = [], q = after(x);
      if (s.length) N.push("[Repères, connus de " + him + ", à ne pas redécrire — " + s.map((k) => k.replace(/[.\s]+$/, "")).join(". ") + ".]");
      const wish = asked(end.content); if (wish) N.push("[" + him + (G ? " leur demande" : " te demande") + " : « " + wish + " ». " + (G ? "On voit ce qu'elles en font" : "On voit ce que tu en fais") + " dès le début de la réponse.]");
      if (q && !(wish && G === false)) N.push(q);
      if (!end.content.replace(/\[(?:il|elle) pense, sans le dire : [^\]]*\]/g, "").replace(/[\s.!?…*]+/g, "")) N.push("[" + him + " n'a rien dit à voix haute : seul" + (x.woman ? "e" : "") + " " + (x.woman ? "elle" : "lui") + " connaît cette pensée.]");
      N.push("[" + (G ? "La suite de la scène, avec " + et(x.members.map((p) => p.first)) + ", à partir de ce que " + him + " vient d'écrire" : "À toi, " + x.first + (who ? " (" + who + ")" : "") + " : ta réponse à ce que " + him + " vient d'écrire, en lui disant « tu »") + " ; " + len + (v ? " ; " + v : "") + ".]");
      end.content += "\n\n" + N.join("\n");
    }
    return { system: L.filter(Boolean).join("\n\n"), messages: T };
  }

  // ---------- Carnet, tenu à part ----------
  /** x : { user, first | names[], woman, etat, mem, last: [messages], frank } → { system, messages } */
  function archive(x) {
    const G = Array.isArray(x.names) && x.names.length > 1, her = G ? et(x.names) : x.first, him = x.user, e = x.etat || {}, m = x.mem || {}, s = e.sc || {};
    const tag = (k) => (G ? k + " (une indication par femme : « " + x.names.map((n) => n + " : …").join(" ; ") + " »)" : k);
    const now = [["lieu", s.lieu || e.lieu], ["positions", s.position || e.position], [G ? "elles portent" : "elle porte", s.elle || e.elle_porte || x.wear], [him + " porte", s.lui || e.il_porte]].filter((k) => one(k[1])).map((k) => k[0] + " : " + one(k[1])).join("\n");
    const known = [["faits", m.facts], ["promesses", m.promises], ["moments", m.moments], ["relation", m.relationship]].filter((k) => one(k[1])).map((k) => k[0] + " : " + one(k[1]).slice(-900)).join("\n");
    const system = "Tu tiens le carnet de continuité d'une fiction interactive entre adultes consentants, en français. Tu n'écris pas la suite de l'histoire : tu notes ce que les derniers messages établissent, exactement, sans rien ajouter ni adoucir, pour que rien ne se perde des semaines plus tard. " +
      (G ? "Les femmes : " + her + ". Écris toujours laquelle fait ou dit quoi." : "« elle » = " + her + ".") + " « lui » = " + him + (x.woman ? " (une femme)" : "") + ". Tous sont adultes. " + (x.who ? "Qui est qui : " + dot(x.who) + " " : "") + "Tu réponds par un seul objet JSON valide, sans aucun texte autour.";
    const u = (now ? "SCÈNE NOTÉE AVANT CES MESSAGES\n" + now + "\n\n" : "") + (known ? "DÉJÀ DANS LE CARNET (ne pas le recopier)\n" + known + "\n\n" : "") + "DERNIERS MESSAGES\n" + x.last.map((k) => (k.role === "user" ? him.toUpperCase() : G ? "RÉCIT" : her.toUpperCase()) + " : " + cut(bare(k.content), 1600)).join("\n\n") +
      "\n\nÉCRIS LE CARNET, tel que tout est APRÈS le dernier message. Clés, dans cet ordre :\n" + [
        "\"resume\" : une phrase au passé, 15 à 40 mots : ce qui s'est dit et fait dans le dernier échange, avec les prénoms et les détails qui compteront plus tard",
        "\"etat\" : { \"lieu\" : la pièce exacte et chez qui ; \"position\" : " + tag("où est chacun, dans quelle posture, qui touche quoi") + ", sans oublier " + him + " ; \"elle_porte\" : " + tag("les vêtements encore portés et leur état") + " ; \"il_porte\" : pareil pour " + him + " ; \"acte\" : ce qui se passe d'intime à cet instant, sinon \"\" ; \"actes_faits\" : [actes intimes nouveaux] ; \"refus\" : ce qui vient d'être refusé, sinon \"\" ; \"personnes\" : { prénom d'une autre personne citée : qui c'est } }",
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
  function hisOwn(t, user) {
    const u = fold(user), total = words(t); let left = total;
    return t.split(/(«[^»]*»|\([^()\n]*\))/).map((g) => { if (/^[«(]/.test(g)) return g;
      return g.replace(/[^.!?…*\n]+[.!?…]*/g, (s, at) => { if (!HIM.test(s)) return s; const k = (fold(s).match(/[a-z]{4,}/g) || []).filter((w) => !/^(?:avec|dans|contre|puis|alors|mains?|doigts|levres|bouche|bras|sans|pour|plus|vers)$/.test(w));
        if (k.some((w) => u.indexOf(w.slice(0, 5)) >= 0) || left - words(s) < Math.max(38, total * 0.6)) return s; left -= words(s); return ""; }); }).join("");
  }
  // « (Je pose mon sac sur la table.) », « (Un silence.) » : des gestes, pas des pensées
  const ACTP = /^\s*(?:(?:Je|J'|Elle) ?(?:me |m'|te |t'|la |le |les |l'|lui |se |s')?(?:pose|repose|marque|baisse|relève|lève|croise|décroise|penche|assois|assieds|assoit|redresse|tourne|détourne|souris|ris|hoche|hausse|prends|attrape|serre|recule|avance|approche|tends|glisse|passe|regarde|ferme|ouvre|inspire|soupire|respire|mords|rougis|tire|rit|sourit)(?![\wÀ-ÿ])|Un (?:silence|temps|soupir|sourire)|(?:Ma voix|Mes doigts|Mes mains|Ma main|Mon regard|Mes yeux|Mes joues) )/i;
  const acts = (t) => t.replace(/\(([^()\n]{3,300})\)/g, (m, i) => (ACTP.test(i) ? "*" + i.trim() + "*" : m));
  /** « … » Elle ouvre les bras. « … » : ce qui est hors des guillemets est de la narration, même sans étoiles. */
  function stars(t) {
    if (!/«[^»]+»/.test(t)) return t;
    return t.split("\n").map((l) => {
      const m = l.match(/^(\s*\[[^\]\n]+\] : )?([\s\S]*)$/), head = m[1] || "", body = m[2]; if (!body.trim() || (body.match(/\*/g) || []).length % 2) return l;
      const said = /«[^»]*»/.test(body), alone = /^\s*(?:Je |J'|Elles? |Tu |Un |Une |Le |La |Les |Mes |Ma |Mon |[A-ZÀ-Ý][a-zà-ÿ]+ (?:et |se |te |s'|t')?[a-zà-ÿ]+e(?:nt)? )/.test(body); if (!said && !(alone && !/[*«(]/.test(body))) return l;
      return head + body.split(/(«[^»]*»|\*[^*]*\*|\([^()]*\))/).map((p, i) => { if (i % 2 || words(p) < 2) return p; const k = p.match(/^([\s,;:.!?…—–-]*)([\s\S]*?)(\s*)$/); return k[1] + "*" + k[2] + "*" + k[3]; }).join("");
    }).join("\n");
  }
  /** o : { first, name, user, names[], past[], said, woman, fmt } */
  function clean(text, o) {
    let t = bare(text).replace(/\r/g, "").replace(/^[\s\S]*<\/think>/i, "").replace(/```[a-z]*\n?|```/g, "");
    // La note de scène recopiée, les titres, les listes, le gras
    t = t.replace(/^\s*\[(?:Où en est la scène|À toi|La suite de la scène)[^\]]*\]\s*$/gm, "").replace(/^\s*#{1,6}\s+.*$/gm, "").replace(/^\s*(?:[-•–]|\d+[.)])\s+(?=[*«(\[A-ZÀ-Ý])/gm, "").replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/gm, "");
    t = t.replace(/。/g, ".").replace(/，/g, ", ").replace(/！/g, " !").replace(/？/g, " ?").replace(/：/g, " :");
    const G = Array.isArray(o.names) && o.names.length > 1, U = String(o.user || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Il écrit à la place du joueur : tout ce qui suit est retiré
    if (U && U !== "le joueur") { const k = t.search(new RegExp("(?:^|\\n)\\s*\\*{0,2}\\[?" + U + "\\]?\\*{0,2}\\s*:", "i")); if (k > 30) t = t.slice(0, k); else if (k >= 0) t = t.replace(new RegExp("(?:^|\\n)\\s*\\*{0,2}\\[?" + U + "\\]?\\*{0,2}\\s*:[^\\n]*", "gi"), ""); }
    if (G) t = labels(t, o.names); else t = t.replace(new RegExp("(^|\\n)\\s*\\*{0,2}\\[?(?:" + [o.name, o.first].filter(Boolean).map((n) => String(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")\\]?\\*{0,2}\\s*:\\s*(?=\\S)", "g"), "$1");
    t = t.replace(/\*{1,2}[ \t]*\(([^()\n]*)\)[ \t]*\*{1,2}/g, "($1)"); // « *(un temps)* »
    if (G) t = t.replace(/\(([Ee]lles? [^()\n]{3,300})\)/g, "*$1*"); // « (elle mime un casque) »
    // Étoile seule en fin ou en début de ligne (« … à travers mes cils.* »)
    t = t.split("\n").map((l) => { const n = (l.match(/\*/g) || []).length; return n % 2 === 0 ? l : !/[«(\[]/.test(l) ? "*" + l.replace(/\*/g, "").trim() + "*" : n === 1 ? l.replace(/\*/, "") : l; }).join("\n");
    t = stars(acts(t));
    if (o.fmt) { try { t = G ? t.split("\n").map((l) => { const m = l.match(/^(\[[^\]]+\] : )([\s\S]*)$/); return m ? m[1] + o.fmt(m[2]).replace(/\n+/g, " ") : l.trim() ? o.fmt(l) : l; }).join("\n") : o.fmt(t); } catch (_) {} }
    if (G) t = spoken(t, o.names);
    if (o.said != null) t = hisOwn(t, o.said);
    // Phrases déjà servies
    const dup = repeats(o.past), total = words(t); let left = total;
    t = t.replace(/[^.!?…\n*«»()\[\]]+[.!?…]+/g, (s) => { if (!dup(s) || left - words(s) < Math.max(25, total * 0.5)) return s; left -= words(s); return ""; });
    if (o.last != null) { try { const G2 = G && o.names.length > 2; t = tighten(t, { past: o.past, said: o.last, max: G ? (G2 ? 185 : 160) : 125, group: G }) || t; } catch (_) {} }
    // Réplique annoncée puis coupée (« Estelle ricane, pour marquer le rythme : »)
    t = t.replace(/\s*:(\s*\*?)\s*$/, ".$1");
    t = t.replace(/\*([^*]*)\*/g, (m, i) => (/[A-Za-zÀ-ÿ0-9]/.test(i) ? m : /\n/.test(i) ? "\n" : "")).replace(/«[\s,.!?…]*»|\([\s,.!?…]*\)/g, "").replace(/^\s*\[[^\]\n]+\] :\s*$/gm, "").replace(/[ \t]+([.,…)])/g, "$1").replace(/([«(])[ \t]{2,}/g, "$1 ").replace(/[ \t]{2,}/g, " ").replace(/^[ \t]*[—–-][ \t]*$/gm, "").replace(/([*»)])[ \t]+[—–][ \t]*$/gm, "$1").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return t;
  }
  /** Réplique dite dans la narration (« Estelle lève un sourcil : « Oh, chéri. » ») : rendue à celle qui vient d'être nommée. */
  function spoken(t, names) {
    const N = new RegExp("(?<![A-Za-zÀ-ÿ])(?:" + names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")(?![A-Za-zÀ-ÿ])", "g");
    return t.split("\n").map((l) => {
      if (/^\s*\[/.test(l) || !/«[^»]+»/.test(l)) return l; const at = l.indexOf("«"), before = l.slice(0, at).replace(/[\s*]+$/, ""), said = (before.match(/[^.!?…]+[.!?…:,\s]*$/) || [""])[0], who = (said.match(N) || before.match(N) || [])[0]; if (!who || words(before) < 3) return l;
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
  window.leaMoteur = { tighten, size, tics, asked, grounded, realWear, build, archive, clean, mark, she, room, ROOM, kinDuo, rules, memory, scene, variety, turns, labels };
})();
