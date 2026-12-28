/*
 * Duos : deux femmes et le joueur dans la même scène, et parfois une ou deux autres au second plan (c.autres).
 *
 * Avant : les duos gardaient l'ancienne consigne (10 000 caractères : « Tu incarnes Sofia & Élodie (femme) », « tu parles
 * à la 1re personne pour elle ») et aucun des suivis des personnages seuls. Les deux femmes avaient la même voix, l'une
 * disparaissait, et personne ne savait laquelle il tenait par la taille.
 * Ce que disent les guides (scènes à plusieurs, jeux de rôle à plusieurs personnages) : une étiquette par personne qui
 * parle, le prénom plutôt que « elle » dès qu'il y a deux femmes, une voix franchement différente pour chacune, la place
 * de chaque corps posée tôt et tenue, un rôle précis pour celle qui n'est pas au premier plan.
 *   parse(texte, prénoms)       → qui dit quoi
 *   view(messages, i, prénoms)  → la conversation vue par UNE des deux : tous les suivis existants (contact, accord,
 *                                 tenue, gestes commencés, redites) marchent alors pour chacune séparément
 *   system / note / memoryRule  → la consigne, le mémo unique et le carnet
 *   clean(réponse, messages, c) → chacune sa bulle, au « je », sans redites
 */
(function () {
  "use strict";
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe");
  const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bare = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo|Note de jeu|Sens de son message|Écris)[\s\S]*$/, "");
  const C = () => window.leaConv, V = () => window.leaVoix || null;
  // Deux femmes au premier plan ; c.autres = une ou deux autres dans la scène (soirée à plusieurs, amies de la belle-mère)
  const others = (c) => (Array.isArray(c.autres) ? c.autres : []).filter((p) => p && p.name).slice(0, 2), members = (c) => c.duo.concat(others(c));
  const names = (c) => { const f = (p) => String(p.name || "").split(" ")[0], n = c.duo.map(f), g = others(c).map(f); if (g.length) Object.defineProperty(n, "g", { value: g, enumerable: false }); return n; };
  const cast = (n) => (n.g && n.g.length ? n.concat(n.g) : n);
  const talk = (l) => (Array.isArray(l) ? l : []).filter((m) => m && (m.role === "user" || m.role === "assistant") && bare(m.content).trim() && !(C() && C().photo(m)));
  const low = (t) => String(t || "").trim().replace(/^([A-ZÀ-Ý])(?=[a-zà-ÿ])/, (m) => m.toLowerCase());
  const NBR = ["", "une", "deux", "trois", "quatre", "cinq"], NBF = ["", "UNE", "DEUX", "TROIS", "QUATRE"], up = (t) => t.charAt(0).toUpperCase() + t.slice(1), et = (l) => (l.length > 1 ? l.slice(0, -1).join(", ") + " et " + l[l.length - 1] : l[0] || "");
  const de = (n) => (/^[AEIOUYHÉÈÊÂÎÔ]/i.test(n) ? "d'" : "de ") + n;

  // ---------- 1. Qui dit quoi ----------
  /** [{ who, text }] dans l'ordre ; who = "" pour une narration sans propriétaire. Autres prénoms étiquetés : ignorés. */
  function parse(text, n) {
    n = cast(n);
    const t = bare(text).replace(/\r/g, ""), N = n.map(esc).join("|"), out = [];
    // [Sofia] : / *[Sofia] :* / **Sofia** : / Sofia : en début de ligne
    const re = new RegExp("(?:(?<=^|\\n)[ \\t]*\\*{1,2}[ \\t]*)?\\[[ \\t]*([^\\]\\n]{1,40}?)[ \\t]*\\]\\*{0,2}[ \\t]*:?(?:\\*{1,2}(?=\\s|$))?|(?<=^|\\n)[ \\t]*\\*{0,2}(" + N + ")\\*{0,2}[ \\t]*:(?:\\*{1,2}(?=\\s|$))?", "g");
    const who = (x) => { const f = fold(x).replace(/[^a-z\s&-]+/g, " ").trim().split(/[\s&]+/)[0]; return n.find((k) => fold(k) === f) || null; };
    let last = 0, cur = "", m;
    const push = (w, s) => { if (w !== null && s.trim()) out.push({ who: w, text: fixStars(s) }); };
    while ((m = re.exec(t))) { push(cur, t.slice(last, m.index)); cur = who(m[1] || m[2]); last = re.lastIndex; if (!m[0]) re.lastIndex++; }
    push(cur, t.slice(last));
    // « *Élodie prend ta main.* » sans étiquette, ou dans la bulle de l'autre : c'est le geste d'Élodie
    const res = [];
    out.forEach((s) => s.text.split(/\n+/).forEach((line) => {
      if (!line.trim()) return; const k = line.match(new RegExp("^[ \\t]*\\*?[ \\t]*(" + N + ")(?![\\wÀ-ÿ])(?![ \\t]*(?:et|&|,)[ \\t]+(?:" + N + ")(?![\\wÀ-ÿ]))", "i")), own = k && who(k[1]);
      const w = own && own !== s.who && !/(?<![\wÀ-ÿ])(?:je|j'|j’|me|m'|mon|ma|mes)(?![\wÀ-ÿ])/i.test(line.replace(/«[^»]*»/g, "")) ? own : s.who, p = res[res.length - 1];
      if (p && p.who === w) p.text += "\n" + line.trim(); else res.push({ who: w, text: line.trim() });
    }));
    return res;
  }
  // Étoile laissée seule par l'étiquette (« *[Sofia] :* « Enfin. » »)
  function fixStars(s) { const t = s.trim(); return (t.match(/\*/g) || []).length % 2 ? (/^\*(?!\S)|^\*\s*«/.test(t) ? t.replace(/^\*\s*/, "") : /\*$/.test(t) && !/\*[^*]+\*$/.test(t) ? t.replace(/\s*\*$/, "") : t) : t; }
  const joinTags = (segs) => segs.map((s) => (s.who ? "[" + s.who + "] : " : "") + s.text).join("\n");

  // ---------- 2. La conversation vue par une seule des deux ----------
  const BOTH = /(?<![a-z])(?:vous|vos|votre|toutes les (?:deux|trois|quatre)|les deux|elles (?:trois|quatre)|l'une et l'autre|ensemble|mes deux|tout le monde)(?![a-z])/;
  /** Morceau du message du joueur qui concerne n[i] : « je prends Sofia par la taille et je tends la main vers Élodie ». */
  // « vos culottes au sol » : pour les suivis de chacune, c'est « ta culotte » (sinon elles restaient habillées dans le mémo)
  const ONE_F = /^(?:culotte|jupe|robe|nuisette|chemise|blouse|veste|ceinture|bouche|chatte|nuque|taille|poitrine|peau|langue|combinaison)s?$/, ONE_M = /^(?:haut|string|tanga|shorty|pantalon|jean|short|top|pull|chemisier|débardeur|peignoir|body|soutien-gorge|clito|cul|cou|dos|ventre|corps|sexe|entrejambe)s?$/;
  const yours = (p) => p.replace(/(?<![\wÀ-ÿ])([Vv])(?:os|otre)\s+(soutiens?-gorges?|[a-zà-ÿ-]+)/g, (m, v, w0) => { const w = w0.replace(/^soutiens?-gorges?$/, "soutien-gorge"), one = /^corps$/.test(w) ? w : w.replace(/s$/, ""), T = v === "V" ? "T" : "t"; return ONE_F.test(w) ? T + "a " + one : ONE_M.test(w) ? T + "on " + one : T + (/^v?otre/i.test(m) ? "on " : "es ") + w0; });
  function hisPart(text, i, n) {
    const parts = String(text || "").replace(/[’‘]/g, "'").split(/(?<=[.!?…,;\n])\s+|\s+(?=(?:et|puis|tandis que|pendant que)\s+(?:je|j'|ma|mes|tu|vous|avec|de)(?![\wÀ-ÿ]))/), who = cast(n).map((k) => new RegExp("(?<![a-z])" + esc(fold(k)) + "(?![a-z])")), all = who.map((_, k) => k), out = []; let to = all;
    parts.forEach((p) => { const f = " " + fold(p) + " ", hit = all.filter((k) => who[k].test(f));
      if (BOTH.test(f)) to = all; else if (hit.length) to = hit;
      // Il parle d'elle à la 3e personne (« je l'embrasse, ma main dans son dos ») : « te / ton » pour les suivis
      if (to.length === 1 && to[0] === i) p = p.replace(/(?<![\wÀ-ÿ])([Jj]e )l'(?=[a-zà-ÿ])/g, "$1t'").replace(/(?<![\wÀ-ÿ])([Jj]e )(?:la|lui) (?=[a-zà-ÿ])/g, "$1te ").replace(/(?<![\wÀ-ÿ])(son|sa|ses) (?=[a-zà-ÿ])/g, (z, d) => ({ son: "ton ", sa: "ta ", ses: "tes " }[d])).replace(/(?<![\wÀ-ÿ])elle(?![\wÀ-ÿ])/g, "toi");
      if (to.includes(i)) out.push(yours(p)); });
    return out.join(" ").trim();
  }
  // Récit au passé simple (« Elle éclata de rire et désigna… ») : au présent, dans les gestes seulement
  const PS = { fit: "fait", prit: "prend", mit: "met", vint: "vient", tint: "tient", eut: "a", fut: "est", put: "peut", vit: "voit", sortit: "sort", sentit: "sent", répondit: "répond", descendit: "descend", tendit: "tend", attendit: "attend", rendit: "rend", perdit: "perd", entendit: "entend", rejoignit: "rejoint", ouvrit: "ouvre", offrit: "offre", suivit: "suit", reprit: "reprend", surprit: "surprend", retint: "retient", revint: "revient", assit: "assoit" };
  const NOTPS = /^(?:pyjama|cinéma|sofa|villa|agenda|extra|caméra|véranda|opéra|mascara|cela|tequila|vodka|panorama|drama|chia|voila|delta|[a-zà-ÿ]*(?:er|ir|dr|vr|ettr|attr|[ouve]*(?:ver|cour|pour|mour)r)a)$/;
  const now = (g) => g.replace(/(?<![\wÀ-ÿ])([a-zà-ÿ]{3,}a|fit|prit|mit|vint|tint|eut|fut|put|vit|[a-zà-ÿ]+(?:rtit|ntit|ndit|rdit|gnit|vrit|frit|uivit|prit|tint|vint)|assit)(?![\wÀ-ÿ'’-])/g, (w) => (PS[w] || (/a$/.test(w) && !NOTPS.test(w) ? w.slice(0, -1).replace(/ç$/, "c").replace(/ge$/, "g") + "e" : w)));
  /** Passage de `first` remis au « je » et au présent. « Elle » n'est elle-même que si le passage n'a aucun « je » :
   *  dans « *Elle te sourit pendant que je t'embrasse* », c'est l'autre. */
  function mine(text, first) {
    const v = V(), fil = window.leaFil; if (!v) return text;
    const out = String(text || "").replace(/«[^»]*»|\([^()]*\)/g, " "), self = /(?<![\wÀ-ÿ])(?:je|j'|j’|me|m'|m’|mon|ma|mes|moi)(?![\wÀ-ÿ])/i.test(out);
    let t = String(text || ""); try { if (fil && fil.presentTense) t = t.replace(/\*[^*]+\*/g, (g) => now(fil.presentTense(g))); } catch (_) {}
    if (!self) return v.self1(t, first);
    // « *Elle rougit et ajoute, la voix plus douce :* « Même si… » » : la phrase qui suit est la sienne, « elle » aussi
    t = t.replace(/\*\s*Elle(?![\wÀ-ÿ])[^*]*(?:ajout|murmur|voix|chuchot|souffl|lâch)[^*]*\*(?=\s*«)/g, (g) => v.self1(g, first));
    return v.self1(t.replace(/(?<![\wÀ-ÿ])([Ee])lle(?![\wÀ-ÿ])/g, "$1\u0001lle"), first).replace(/\u0001/g, "");
  }
  function view(messages, i, n) {
    const me = cast(n)[i];
    return talk(messages).map((m) => {
      if (m.role === "user") { const t = hisPart(bare(m.content), i, n); return t ? { role: "user", content: t, ts: m.ts } : { role: "user", content: "…", ts: m.ts }; }
      let t = parse(m.content, n).filter((s) => s.who === me).map((s) => s.text).join("\n");
      if (t) { try { t = mine(t, me); } catch (_) {} }
      return t ? { role: "assistant", content: t, ts: m.ts } : null;
    }).filter(Boolean);
  }
  /** À qui il parle dans ce message : prénom, ou "" (aux deux, ou sans le dire). */
  function addressee(text, n) {
    const f = " " + fold(String(text || "").replace(/\([^()]*\)|\[[^\]]*\]/g, " ")) + " "; if (BOTH.test(f)) return "";
    const h = cast(n).filter((k) => new RegExp("(?<![a-z])" + esc(fold(k)) + "(?![a-z])").test(f)); return h.length === 1 ? h[0] : "";
  }

  // ---------- 3. Chacune comme un personnage à part entière ----------
  function solo(c, i) {
    const p = members(c)[i], first = cast(names(c))[i], line = (String(c.personality || "").match(new RegExp("^- " + esc(first) + "[^:\\n]*:\\s*([^\\n]+)", "m")) || [])[1] || "";
    return { id: String(c.id || "") + "#" + i, name: p.name, age: p.age, temperament: p.temperament || c.temperament || "", physique: p.physique || {}, appearance: p.appearance || "", personality: line ? "Tempérament : " + String(p.temperament || "").replace(/_/g, " ") + ". " + line : "", tags: [], role: p.role || "", trait: line, blood_relation: c.blood_relation === true || c.duo_blood === true };
  }
  const group = (p) => { try { return window.leaTempGroup ? window.leaTempGroup(p) : "neutre"; } catch (_) { return "neutre"; } };
  // Lien de famille entre elles, écrit dans la conversation (anciennes histoires de jumelles ou de mère et fille)
  function kinTalk(messages, n) {
    const N = cast(n).map((x) => esc(fold(x))).join("|"), K = new RegExp("(?<![a-z])(?:(?:vraies? |soeurs? )?jumelles?(?![a-z])|(?:vous etes|on est|nous sommes|deux) (?:vraiment )?soeurs?(?![a-z])|mere et (?:sa |la )?fille|(?:ma|ta|sa) (?:grande |petite )?(?:soeur|fille|mere|jumelle),? (?:" + N + ")(?![a-z])|(?:" + N + "),? (?:c'est |est )?(?:ma|ta|sa) (?:grande |petite )?(?:soeur|fille|mere|jumelle)(?![a-z])|maman(?![a-z]))");
    // Affirmé, pas seulement demandé ou nié (« vous êtes mère et fille ? » « Non, associées. »)
    return talk(messages).slice(-30).some((m) => (fold(bare(m.content)).match(/[^.!?…\n«»*]+[.!?…]*/g) || []).some((s) => K.test(s) && !/\?/.test(s) && !/(?<![a-z])(?:pas|ni|non|aucune?|jamais|comme des|presque)(?![a-z])/.test(s)));
  }
  /** Scènes intimes à trois : deux femmes de 21 ans et plus. */
  function grown(c) { return members(c).every((p) => Number(p.age) >= 21); }

  // ---------- 4. Où en est la scène ----------
  const HIS_END = /(?<![a-z])(?:je (?:jouis|viens(?= (?:en vous|en toi|dans (?:ta|ton) (?:chatte|bouche|cul)|sur (?:vos|tes) (?:seins|visages?|ventres?)))|me vide|finis en)|j'ai joui|mon orgasme|on (?:souffle|se rhabille|(?:s')?arrete(?! pas))|je me rhabille|le lendemain|(?:minutes|heures?|jours?) plus tard|plus tard dans la)(?![a-z])/;
  // « je me relève sur toi et je continue » n'est pas une fin : seulement s'il ne se passe rien d'autre dans son message
  const HIS_REST = /(?<![a-z])(?:je n'en peux plus|on se releve|je me (?:releve|laisse retomber)|je reprends mon souffle)(?![a-z])/;
  const GO = /(?<![a-z])(?:queue|bite|sexe|chatte|clito|seins?|cuisses?|culotte|suc\w+|lech\w+|caress\w+|embrass\w+|penetr\w+|encore|continue|recommence)(?![a-z])/;
  /** "" | "acte" | "apres" | "fini" — l'orgasme de l'une n'arrête pas la scène : seule sa fin à lui, ou son arrêt, compte. */
  function phase(messages, n) {
    const l = talk(messages); let end = -1, go = -1; const s = window.leaScene ? window.leaScene.state(l.slice(-40)) : { phase: "" };
    l.forEach((m, i) => { if (m.role !== "user") return; const f = fold(bare(m.content)); if (HIS_END.test(f)) end = i; else if (GO.test(f)) go = i; else if (HIS_REST.test(f)) end = i; });
    // « ma queue dans la chatte de Mathilde » : lu par le suivi de chacune (n), le suivi à une seule ne connaît que « ta »
    if (end < 0 || go > end) return s.phase ? "acte" : n && ((b) => b.q >= 0 || b.rub >= 0 || b.alt || b.hand.some((h) => /clito|en elle|cul|cuisses/.test(h)))(bodies(l, n)) ? "acte" : ""; if (!s.phase && !l.slice(Math.max(0, end - 10), end).some((m) => GO.test(fold(bare(m.content))))) return "";
    return l.length - 1 - end <= 3 ? "apres" : "fini";
  }
  const POST = [["à genoux", /je (?:me mets|suis|tombe|me laisse tomber) a genoux|je m'agenouille/], ["à califourchon sur lui", /califourchon|je te chevauche|je (?:monte|grimpe|m'assois|m'installe) sur (?:toi|tes (?:genoux|cuisses))/], ["allongée", /je m'(?:allonge|etends)|je me couche|je suis allongee|(?:t'allonge|te couche)(?![a-z])/], ["assise", /je m'(?:assois|assieds|installe)|je suis assise|je me rassois/], ["debout", /je me (?:leve|releve|redresse)|je suis debout|je reste debout/]];
  const NEAR = [["derrière lui", /derriere toi|dans ton dos|contre ton dos/], ["tout contre lui", /contre toi|contre ton (?:torse|flanc|epaule)|dans tes bras|me (?:blottis|colle)/], ["face à lui", /face a toi|devant toi/], ["à côté de lui", /a cote de toi|pres de toi|a ta (?:droite|gauche)/]];
  /** Posture d'une des deux, d'après ses propres gestes : « à genoux, derrière lui ». */
  function posture(v) {
    let p = "", w = ""; v.slice(-14).forEach((m) => { const f = fold(m.role === "assistant" ? m.content.replace(/«[^»]*»/g, " ") : m.content); if (m.role === "assistant") { POST.forEach(([k, re]) => { if (re.test(f)) { p = k; w = ""; } }); NEAR.forEach(([k, re]) => { if (re.test(f)) w = k; }); } else if (/(?<![a-z])(?:je t'allonge|je te couche)/.test(f)) p = "allongée"; else if (/(?<![a-z])je (?:te )?plaque[^.!?]{0,30}(?:mur|porte|placard|armoire)/.test(f)) { p = "debout, dos au mur"; w = ""; } else if (/(?<![a-z])je (?:te )?(?:releve|remets debout)(?! (?:ta|ton|tes|sa|son|ses|la|le|mes|ma|mon) )/.test(f)) { p = "debout"; w = ""; } });
    return [p, /sur lui/.test(p) ? "" : w].filter(Boolean).join(", ");
  }
  const third = (t) => String(t || "").replace(/(?<![\wÀ-ÿ])ta(?![\wÀ-ÿ])/g, "sa").replace(/(?<![\wÀ-ÿ])ton(?![\wÀ-ÿ])/g, "son").replace(/(?<![\wÀ-ÿ])tes(?![\wÀ-ÿ])/g, "ses").replace(/en toi/g, "en elle").replace(/la tienne/g, "la sienne");
  /** Celle qui ouvre cette fois : celle à qui il parle, sinon celle qui n'a pas ouvert la dernière réponse. */
  /** Celle à qui il propose quelque chose, même s'il cite l'autre (« Audrey, que dirais-tu de remplacer Mathilde ») : le prénom juste avant. */
  function asked2(text, n) {
    const p = proposal(text); if (!p || /(?:diri|vous)/i.test(p.slice(0, 16))) return ""; const f = fold(String(text)), at = f.indexOf(fold(p).slice(0, 10)); if (at < 1) return "";
    return cast(n).find((k) => new RegExp("(?<![a-z])" + esc(fold(k)) + "[\\s,.!…]*(?:et |mais |alors |dis[ ,-]*(?:moi)?[ ,]*)?$").test(f.slice(0, at))) || "";
  }
  function lead(messages, n) {
    const l = talk(messages), last = l[l.length - 1], to = last && last.role === "user" ? asked2(bare(last.content), n) || addressee(bare(last.content), n) : ""; if (n.includes(to)) return to;
    const op = l.filter((m) => m.role === "assistant").slice(-1).map((m) => (parse(m.content, n).find((s) => s.who) || {}).who)[0]; return op === n[0] ? n[1] : n[0];
  }

  // ---------- Petits repères du mémo ----------
  const famille = (c) => !!c && (c.duo_blood === true || /^(?:jumelles|mere-fille|soeurs)$/.test(String(c.duo_type || "")));
  // Il vient de changer la position ou de reprendre ses mains : « sa main à elle est sur… » ne vaut plus
  const MOVED = /(?<![a-z])(?:je (?:la |le |l'|te |t'|vous |me )?(?:plaque|retourne|releve|allonge|couche|souleve|porte|penetre|prends|recule|ecarte|rhabille)|(?:glisse|enfonce|entre|rentre) (?:ma (?:queue|bite|verge)|mon sexe)|releve[- ](?:toi|vous)|allonge[- ](?:toi|vous))(?![a-z])/;
  /** « Audrey, que dirais-tu de remplacer Mathilde », « et si on allait ailleurs ? » : sa proposition, ou "". */
  function proposal(text) {
    const t = String(text || "").replace(/\([^()]*\)|\[[^\]]*\]/g, " ").replace(/[’‘]/g, "'"), m = t.match(/(?<![\wÀ-ÿ])(?:que (?:dirai[st]|dirie[zs])[- ]?(?:tu|vous)|(?:ça|ca) (?:te|vous) (?:dit|dirait|tente)|et si (?:tu|vous|on|nous)|(?:tu|vous) (?:veux|voulez) (?:bien )?(?=[a-zà-ÿ]+(?:er|ir|re)(?![\wÀ-ÿ]))|on (?:va|irait|monte|part|sort)(?=[^.!?]*\?))[^.!?…]*/i);
    return m ? m[0].replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/[\s,]+$/, "").slice(0, 90) : "";
  }
  // ---------- 4 bis. Ce qu'il fait à CHACUNE ----------
  // Extrait du 27/12 : le mémo disait pour les deux « tout contre lui, sa main sur elle », jamais dans laquelle il était.
  // Chacune se croyait à la place de l'autre (« tes doigts en moi » chez celle qu'il ne touche plus).
  const AGENT = /(?=(?<![\wÀ-ÿ])(?:mes|ma|mon|la|les|une|deux) (?:doigts?|mains?|queue|bitte?|bite|verge|sexe|érection|langue|bouche|lèvres)(?![\wÀ-ÿ]))/i;
  const HISQ = /(?<![a-z])(?:queue|bitt?e|verge|mon sexe|erection)(?![a-z])/, HISH = /(?<![a-z])(?:doigts?|mains?|caress\w*|doigt\w*)(?![a-z])/, HISM = /(?<![a-z])(?:ses levres|tes levres|vos levres|l'embrass\w*|t'embrass\w*|embrass\w*|langue|bouche)(?![a-z])/;
  const INS = /(?:dans|au fond d(?:e|u)|en) (?:(?:la|le|ta|ton|sa|son|leur|vos) )?(?:chatte|cul|anus|fesses|bouche|fente|toi|elle|vagin)|penetr|s'enfonc|enfonc/;
  const ZONE = [["clito", "sur son clito"], ["anus|(?:dans|au fond d(?:e|u)) (?:le |son |ton )?cul", "dans son cul"], ["chatte|fente|vagin|(?:doigts?) (?:[a-z]+ ){0,3}(?:dans|en) (?!s[ao] (?:culotte|jupe)|ta (?:culotte|jupe))", "en elle"], ["culotte|entre (?:tes|ses|les) (?:cuisses|jambes)", "entre ses cuisses"], ["seins?|poitrine|tetons?", "sur ses seins"], ["fesses|culs?", "sur ses fesses"], ["hanches?|taille", "sur ses hanches"], ["cuisses?|jupe", "sur sa cuisse"], ["dos|reins", "dans son dos"], ["nuque|cheveux|joue|visage", "sur son visage"]];
  // Extrait du 28/12 : « l'une après l'autre en alternant », « derrière vous deux, penchées sur le comptoir ». Le mémo disait
  // encore « EN AUDREY, ses doigts sur Mathilde », et Mathilde, dos à lui, posait les mains sur ses épaules.
  const ALT = /(?<![a-z])(?:altern\w*|l'une (?:apres|puis|et) l'autre|de l'une a l'autre|tour a tour|a tour de role|chacune (?:a )?(?:votre|son|leur) tour)(?![a-z])/;
  const DOS = /(?<![a-z])(?:derriere (?:vous|toi|elles?)|par derriere|en levrette|pench\w* (?:sur|en avant|contre)|a quatre pattes|dos a moi|(?:vos|tes|ses|son|ton|leurs?) (?:fesses|culs?|dos)[^.,;]{0,14}(?:face a|contre|vers|devant) moi|contre (?:son|ton|vos|leurs?) culs?)(?![a-z])/, FACE = /(?<![a-z])(?:je (?:vous|te|la|les) retourne|face a face|(?:sur (?:le|ton|son|votre) dos)|allong\w*|califourchon|sur mes genoux|a genoux devant|je m'(?:assois|allonge|etends))(?![a-z])/;
  const APPUI = [["comptoir", "au comptoir"], ["bar", "au bar"], ["table", "à la table"], ["bureau", "au bureau"], ["lit", "au lit"], ["canape", "au canapé"], ["fauteuil", "au fauteuil"], ["mur", "au mur"], ["porte", "à la porte"], ["plan de travail", "au plan de travail"], ["rambarde", "à la rambarde"], ["lavabo", "au lavabo"]];
  const HREST = /(?<![a-z])(?:je (?:vous |te |la |les )?(?:plaque|retourne|penche|souleve)|(?:releve|remonte|retrousse) (?:vos|tes|leurs?|la|sa|ta|les) (?:jupes?|robes?)|(?:sors?|sort) (?:la|ma) (?:bitt?e|queue|verge)|derriere vous)(?![a-z])/, LIFT = /(?<![a-z])(?:releve|remonte|souleve|retrousse) (?:vos|tes|leurs?|la|sa|ta|les) (?:jupes?|robes?)/;
  /** { q: indice de celle en qui il est (-1), where, hand: [zone par femme], kiss, place: [devant/à côté…], rest: [bool] } */
  function bodies(messages, n) {
    const N = cast(n), who = N.map((k) => new RegExp("(?<![a-z])" + esc(fold(k)) + "(?![a-z])", "g")), s = { q: -1, where: "", rub: -1, hand: N.map(() => ""), kiss: -1, place: N.map(() => ""), rest: N.map(() => false), alt: false, back: N.map(() => false), sup: "", lift: N.map(() => false), age: N.map(() => 0), n: 0 };
    let to = [];
    talk(messages).slice(-40).forEach((m) => {
      if (m.role !== "user") return; const raw = bare(m.content).replace(/[’‘]/g, "'").replace(/\([^()]*\)|\[[^\]]*\]/g, " "), F = " " + fold(raw) + " ";
      if (HIS_END.test(F) && !HISQ.test(F) || /(?<![a-z])(?:on se rhabille|le lendemain|on arrete|je me retire)(?![a-z])/.test(F)) { s.q = -1; s.rub = -1; s.kiss = -1; s.hand = N.map(() => ""); s.rest = N.map(() => false); s.alt = false; s.back = N.map(() => false); if (!HISQ.test(F)) return; }
      s.kiss = -1;
      // Il les change de position : ses mains ne sont plus là où elles étaient ; une main dont plus rien ne parle non plus
      if (HREST.test(F)) s.hand = N.map(() => ""); s.hand.forEach((h, j) => { if (h && ++s.age[j] > 3) s.hand[j] = ""; });
      { const two = /(?<![a-z])(?:vous|vos|toutes les deux|les deux|l'une)(?![a-z])/.test(F), own = N.map((_, k) => k).filter((k) => { who[k].lastIndex = 0; return who[k].test(F); }), T = two ? [0, 1] : own.length ? own : to.length ? to.slice() : [];
        if (FACE.test(F) && !DOS.test(F)) T.forEach((k) => { s.back[k] = false; }); if (DOS.test(F)) T.forEach((k) => { s.back[k] = true; }); if (LIFT.test(F)) T.forEach((k) => { s.lift[k] = true; });
        if (DOS.test(F) || /plaqu|appuy/.test(F)) { const u = APPUI.find(([w]) => new RegExp("(?:sur|contre|au) (?:le |la |l'|un |une )?" + w + "(?![a-z])").test(F)); if (u) s.sup = u[1]; } else if (FACE.test(F)) s.sup = "";
        if (ALT.test(F) && (HISQ.test(F) || /penetr|baise|vas? et vien|coups? de rein/.test(F) || s.q >= 0)) { s.alt = true; s.rub = -1; } }
      const bits = raw.split(/[.!?…;,\n]+|\s+(?=(?:puis|et|alors que|pendant que|tandis que|tout en)\s)/).flatMap((x) => x.split(AGENT)).map((x) => x.trim()).filter(Boolean);
      bits.forEach((b) => {
        const f = " " + fold(b) + " ", at = []; who.forEach((re, k) => { re.lastIndex = 0; let x; while ((x = re.exec(f))) at.push([x.index, k]); }); at.sort((a, z) => a[0] - z[0]);
        const both = /(?<![a-z])(?:vous|vos|votre|toutes les (?:deux|trois)|les deux)(?![a-z])/.test(f); if (both) to = N.map((_, k) => k).slice(0, 2); else if (at.length) to = [at[at.length - 1][1]];
        if (!to.length) return; const k = to[0], one = to.length === 1;
        if (one && /(?<![a-z])(?:devant moi)(?![a-z])/.test(f)) { s.place.forEach((p, j) => { if (p === "devant lui") s.place[j] = "à côté de lui"; }); s.place[k] = "devant lui"; s.rest[k] = false; }
        else if (one && /derriere moi/.test(f)) s.place[k] = "derrière lui"; else if (one && /(?<![a-z])a cote(?![a-z])/.test(f)) s.place[k] = "à côté de lui";
        if (one && /(?<![a-z])(?:videe?|essoufflee?|epuisee?|se repose|reprend son souffle)(?![a-z])/.test(f)) { s.rest[k] = true; s.hand[k] = ""; if (s.q === k) { s.q = -1; } return; }
        if (one && /(?<![a-z])je (?:tire|prends|attire|retourne|penche|place|installe) /.test(f) && !HISQ.test(f)) s.rest[k] = false;
        const q = HISQ.test(f) || /(?<![a-z])je (?:te |la |l')?(?:penetre|baise|prends (?:fort|plus|par derriere|en levrette)|percute|percutant)|percut\w*/.test(f);
        if (q && one && /(?<![a-z])(?:joui[rst]?|jouis) sur (?:ma|la) (?:queue|bite)/.test(f) && !INS.test(f)) return; // un souvenir ou un ordre, pas un déplacement
        if (q && one && (INS.test(f) || /percut|penetr|baise/.test(f))) { if (s.q !== k) { s.place.forEach((p, j) => { if (j !== k && p === "devant lui") s.place[j] = "à côté de lui"; }); if (s.place[k] !== "derrière lui") s.place[k] = "devant lui"; } s.q = k; s.rub = -1; if (!ALT.test(F)) s.alt = false; s.where = /(?:cul|anus|fesses|anal\w*)(?![a-z])/.test(f) ? "le cul" : /bouche/.test(f) ? "la bouche" : /chatte|fente|vagin/.test(f) ? "la chatte" : s.where || ""; s.rest[k] = false; if (s.hand[k] === "en elle" || s.hand[k] === "dans son cul" && s.where === "le cul") s.hand[k] = ""; return; }
        if (q && one && /(?:contre|sur|frott)/.test(f)) { s.rub = k; if (s.q !== k) s.q = -1; if (!ALT.test(F)) s.alt = false; return; }
        if (HISH.test(f)) { const z = ZONE.find(([re]) => new RegExp("(?<![a-z])(?:" + re + ")" + (/ $|\)$/.test(re) ? "" : "(?![a-z])")).test(f)); if (z) { to.forEach((j) => { s.hand[j] = z[1]; s.age[j] = 0; s.rest[j] = false; }); if (one && !both) { const held = s.hand.map((h, j) => (h && j !== k ? j : -1)).filter((j) => j >= 0); if (held.length > 1) s.hand[held[0]] = ""; } } }
        else if (one && HISM.test(f) && !/(?:clito|chatte|cul)/.test(f)) s.kiss = k;
      }); s.n++;
    });
    return s;
  }
  const zoneOf = (z, k) => (z === "en elle" ? "en " + k : z.replace(/^(dans|sur|entre) (son|sa|ses) /, (m, p, d) => p + " " + ({ son: "le ", sa: "la ", ses: "les " }[d])) + " " + de(k));
  /** Les corps, en faits : qui le sent, où, et ce que l'autre a de libre. "" si rien d'intime n'est établi. */
  function bodyLine(s, n, him, first) {
    const b = [0, 1].filter((k) => s.back[k]), N0 = cast(n).slice(0, 2), sup = s.sup ? s.sup.replace(/^au /, "sur le ").replace(/^à la /, "sur la ") : "", dos = b.length === 2 ? " PLACES : il est DERRIÈRE elles deux, qui lui tournent le dos, côte à côte" + (sup ? ", penchées " + sup : "") + ". Leurs mains vont " + (s.sup ? s.sup + ", " : "") + "sur l'autre femme, ou en arrière sur sa hanche à lui ; jamais sur ses épaules ni son torse." : b.length === 1 ? " PLACES : il est derrière " + N0[b[0]] + ", qui lui tourne le dos" + (sup ? ", penchée " + sup : "") + " ; " + N0[1 - b[0]] + " est devant elle ou à côté, jamais entre eux deux." : "";
    if (s.alt) { const a = N0.includes(first) ? first : N0[0], z = N0.find((k) => k !== a); return "QUI LE SENT OÙ : " + him + " va de l'une à l'autre. Pendant le passage " + de(a) + ", il est en elle ; puis il la quitte pour " + z + ", et c'est son passage à elle. Chacune dit ce que ça fait dans SON corps quand il arrive, quand il s'en va, quand elle attend ; personne n'annonce le changement (« Tu passes de moi à " + z + " »)." + dos; }
    const N = N0, O = (k) => N[1 - k], P = (k) => (s.place[k] ? " (" + s.place[k] + ")" : ""), L = [];
    if (s.q > 1 || s.q < 0 && !s.hand.slice(0, 2).some(Boolean) && s.rub < 0) return "";
    if (s.q >= 0) { const k = s.q, w = { "le cul": "dans son cul", "la bouche": "dans sa bouche", "la chatte": "dans sa chatte" }[s.where] || "en elle"; L.push(him + " est EN " + N[k].toUpperCase() + P(k) + ", " + w + " : elle seule sent sa queue. " + (s.hand[1 - k] ? "Ses doigts sont " + zoneOf(s.hand[1 - k], O(k)) + P(1 - k) + " : elle seule sent ses doigts." : O(k) + P(1 - k) + " n'est pas prise : " + (s.rest[1 - k] ? "elle reprend son souffle et regarde." : "elle a ses deux mains et sa bouche libres."))); }
    else { if (s.rub >= 0 && s.rub < 2) L.push("Sa queue est contre " + N[s.rub] + P(s.rub) + ", pas encore en elle."); [0, 1].forEach((k) => { if (s.hand[k]) L.push("Sa main est " + zoneOf(s.hand[k], N[k]) + P(k) + "."); }); }
    if (s.kiss >= 0 && s.kiss < 2) L.push("Il embrasse " + N[s.kiss] + ".");
    return "QUI LE SENT OÙ (fait établi par lui, à ne pas échanger) : " + L.join(" ") + " Chacune ne parle que de ce que SON corps à elle reçoit." + dos;
  }
  // Ce qu'elles font à deux, avec un vrai verbe : a = celle qu'il prend, b = celle qui est libre
  const TEAM = [(a, b) => b + " embrasse " + a + " pendant qu'il continue", (a, b) => b + " tient le visage " + de(a) + " et lui parle tout bas", (a, b) => a + " attrape la main " + de(b) + " et la serre à chaque mouvement", (a, b) => b + " passe derrière lui et lui dit à l'oreille ce qu'elle voit", (a, b) => a + " attire " + b + " contre elle et la garde là", (a, b) => b + " remonte ses mains sur " + a + ", et " + a + " les guide", (a, b) => b + " donne le rythme, une main dans le dos " + de(a), (a, b) => a + " réclame " + b + " par son prénom, et " + b + " la rejoint"];
  const TEAMB = [(a, b, s) => a + " serre la main " + de(b) + (s ? ", " + s.replace(/^au /, "sur le ").replace(/^à la /, "sur la ") : ""), (a, b) => b + " tourne la tête et embrasse " + a + " en attendant son tour", (a, b) => a + " passe un bras autour de " + b + " et la garde tout près", (a, b) => b + " glisse un mot à l'oreille " + de(a) + ", qui en rit malgré elle", (a, b) => a + " et " + b + " se regardent, front contre front", (a, b) => b + " caresse les cheveux " + de(a) + " quand il la rejoint"];
  /** Une place impossible : dos à lui, elle ne lui pose pas les mains sur les épaules ; l'autre n'est pas « contre le dos » de celle qu'il tient. */
  function placeFix(text, s, k, n) {
    if (k > 1 || !s.back[k] && !s.back[1 - k]) return text; const N = cast(n);
    return String(text).split(/(«[^»]*»|\([^()]*\))/).map((g) => { if (/^[«(]/.test(g)) return g; let t = g;
      if (s.back[k]) t = t.replace(/(?<![\wÀ-ÿ])([Jj])e (?:pose|passe|glisse|mets|garde|remonte) (?:ma|mes)(?: deux)? mains? (?:sur|autour de|dans|derrière) (?:tes (?:épaules|joues|cheveux)|ta (?:nuque|poitrine)|ton (?:torse|cou|visage|dos|ventre))/g, (m, j) => (s.sup ? j + "e m'agrippe " + s.sup : j + "e m'accroche à " + N[1 - k])).replace(new RegExp("(m'accroche à " + esc(N[1 - k]) + " et je )regarde " + esc(N[1 - k]), "g"), "$1la regarde");
      if (s.back[1 - k] && !s.back[k]) t = t.replace(new RegExp("contre le dos (?:de |d')" + esc(N[1 - k]), "g"), "contre " + N[1 - k]);
      return t; }).join("");
  }
  /** « Il ne choisit pas. », sans s'adresser à l'autre par son prénom : c'est à lui qu'elle parle. « Le premier qui… » : deux femmes. */
  function sayTu(text, k, n, o) {
    const K = C(), N = cast(n), oth = N.filter((x) => x !== N[k]).map(esc).join("|"), voc = new RegExp("(?:^|[,.!?…«]\\s*)(?:(?:et|mais|dis|regarde|non|oui)[ ,]+)?(?:" + oth + ")\\s*[,.!?…]|,\\s*(?:" + oth + ")(?![\\wÀ-ÿ])");
    return String(text).replace(/«\s*([^»]*?)\s*»/g, (q, a) => { let t = a.replace(/(?<![\wÀ-ÿ])([Ll])e premier (?=qui |à )/g, (m, l) => l + "a première "); if (!voc.test(t) && K.thinkTu) t = t.replace(/[^.!?…]+[.!?…]*/g, (z) => (words(z) < 2 || /[()]|(?<![\wÀ-ÿ])(?:tu|te|toi|ton|ta|tes)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])t'/i.test(z) ? z : (z.match(/^\s*/) || [""])[0] + K.thinkTu("(" + z.trim() + ")", { man: true, user: o.user || "", names: N }).slice(1, -1))); return "« " + t + " »"; });
  }
  // Il a dit « toutes les deux, pourquoi choisir » : le pari est réglé. Elles redemandaient encore « qui en premier ? » huit messages plus tard
  const DEUX = /(?<![a-z])(?:pourquoi choisir|(?:sans|pas) (?:avoir a )?choisir|je ne choisis pas|je (?:vous )?(?:veux|prends|choisis) (?:toutes )?les deux|vous (?:veux|prends|aurai|choisis) toutes les deux|oui toutes les deux)(?![a-z])/;
  const settled = (messages) => talk(messages).slice(-30).some((m) => m.role === "user" && DEUX.test(fold(bare(m.content))));
  const CHOIX = /(?<![a-z])(?:(?:qu'il|que tu|tu|il) (?:doi[st]|devras?|vas? devoir)? ?chois\w+|(?:qui|laquelle)[^.!?]{0,24}(?:en premier|d'abord|preferes?|chois\w+|veux)|ne (?:peux|peut) pas nous (?:choisir|avoir|prendre|donner)|nous (?:departager|separer))/;
  const RENDS = /^\s*(?:(?:alors|et|maintenant)[ ,]+)*(?:dis-(?:moi|nous)(?: (?:ce que tu|qui|si tu|laquelle)[^.!?]*)?|qu'est-ce que tu (?:veux|vas)[^.!?]*|montre-(?:moi|nous)[^.!?]*|fais-nous l'effet[^.!?]*)[.!?…]*\s*$/;
  /** Question qui lui rend la main en pleine action, ou choix déjà réglé : retirés s'il lui reste une parole. */
  function askFix(text, act, set) {
    let left = words(text) - 12, talks = (String(text).match(/«[^»]*»/g) || []).join(" ").match(/[^.!?…«»]+[.!?…]*/g) || []; let k = talks.filter((x) => words(x)).length;
    return String(text).replace(/«([^»]*)»/g, (q, a) => { const t = a.replace(/([^.!?…\n]+)([.!?…]*)(\s*)/g, (m, s, p) => { const f = fold(s + p), w = words(s); if (!w || k < 2 || w > left || !(act && RENDS.test(f) || set && CHOIX.test(f))) return m; k--; left -= w; return ""; }); return t.trim() ? "« " + t.trim() + " »" : ""; }).replace(/[ \t]{2,}/g, " ").trim();
  }
  // Ce qu'elle dit sentir alors que c'est l'autre qui le reçoit
  const FEELQ = /(?:(?:ta (?:queue|bite|verge)|ton (?:sexe|érection)) (?:[a-zà-ÿ]+ ){0,2}?(?:au fond de moi|en moi|dans (?:mon|ma)|contre (?:moi|mon|ma|mes))|(?:contre|sur) (?:ton érection|ta queue|ta bite|ton sexe)|tu me (?:pénètres|prends|baises))/i, FEELH = /(?:tes doigts|ta main) (?:[a-zà-ÿ]+ ){0,2}?(?:au fond de moi|en moi|(?:dans|sur) (?:mon|ma|mes) (?:clito|chatte|cul|culotte|fesses|hanches?))/i;
  function bodyFix(text, s, k) {
    if (s.alt || s.q < 0 || s.q > 1 || k > 1) return text; const notQ = s.q !== k, notH = !s.hand[k]; if (!notQ && !notH) return text; let left = words(text) - 8;
    const bad = (x) => notQ && FEELQ.test(x) || notH && FEELH.test(x), drop = (x) => { const w = words(x); if (w > left) return false; left -= w; return true; };
    const t = String(text).split(/(«[^»]*»|\([^()]*\))/).map((g) => g.replace(/([^.!?…«»()*\n]+)([.!?…]*)/g, (m, a, p) => {
      if (!bad(a) || /(?<![\wÀ-ÿ])(?:veux|voudrais|envie|attends|bientôt|après|quand|encore pas|tout à l'heure)(?![\wÀ-ÿ])/i.test(a)) return m;
      const c = a.split(/(,\s*)/), kept = c.filter((x, i) => i % 2 === 0).filter((x) => !(bad(x) && drop(x))); if (!kept.length) return ""; const r = kept.join(",").replace(/^\s+/, "").replace(/\s*,\s*/g, ", ");
      return (a.match(/^\s*/) || [""])[0] + r.charAt(0).toUpperCase() + r.slice(1) + p; })).join("");
    return t.replace(/«[\s,.!?…]*»|\*[\s,.!?…]*\*|\([\s,.!?…]*\)/g, "").replace(/[ \t]{2,}/g, " ").trim() || text;
  }
  const shortKey = (s) => fold(s).replace(/[^a-z' ]+/g, " ").replace(/\s+/g, " ").trim();
  const shortTalk = (t) => ((String(t).match(/«[^»]*»/g) || []).join("\n").replace(/[«»]/g, "\n").match(/[^.!?…\n]+/g) || []).map((x) => x.trim()).filter((x) => x && words(x) <= 5);
  function wornTalk(replies, n) {
    const seen = {}; replies.slice(-7).forEach((m) => { const once = {}; parse(m.content, n).forEach((s) => shortTalk(s.text).forEach((x) => { const k = shortKey(x); if (k.length > 3 && !once[k]) { once[k] = 1; (seen[k] = seen[k] || { x, n: 0 }).n++; } })); });
    return Object.keys(seen).filter((k) => seen[k].n >= 2 && !/^(?:oui|non|quoi|pourquoi|david|attends|viens)$/.test(k)).sort((a, b) => seen[b].n - seen[a].n).slice(0, 6).map((k) => seen[k].x);
  }

  // ---------- 5. Mémo unique, collé à son dernier message ----------
  /** x : { c, user, woman, messages, etat, sense, photo, refus } */
  function note(x) {
    const c = x.c, n = names(c), M = x.messages, l = talk(M), L = [], K = C(), last = bare((l[l.length - 1] || {}).content || ""), ph = phase(M, famille(c) ? null : n), ok = grown(c, M), e = x.etat || {};
    const to = asked2(last, n) || addressee(last, n), first = lead(M, n), other = n.find((k) => k !== first), him = x.user || "le joueur";
    // Celles du second plan : une seule parle par réponse, celle à qui il s'adresse ou celle qu'on n'a pas vue depuis longtemps
    const G = n.g || [], tous = NBR[n.length + G.length + 1], replies = l.filter((m) => m.role === "assistant"), seenAt = (k) => { for (let i = replies.length - 1; i >= 0; i--) if (parse(replies[i].content, n).some((s) => s.who === k)) return i; return -1; };
    const guest = G.includes(to) ? to : G.slice().sort((a, b) => seenAt(a) - seenAt(b))[0] || "";
    if (x.sense) L.push(x.sense);
    // Une question de l'une, et il répond en s'adressant à une autre : ce n'est pas la réponse à cette question
    const asked = (parse((replies[replies.length - 1] || {}).content || "", n).filter((s) => /\?/.test(s.text)).pop() || {}).who || "";
    const ans = to && asked && asked !== to ? "" : K.answer(l, { duo: true }); if (ans) L.push(ans.replace(/Ta réponse/g, "Sa réponse").replace(/Tu as ta réponse, claire : dis ce qu'elle te fait, ce que tu en penses, ce que tu sais de cette histoire\./, "La réponse est claire : dites ce qu'elle vous fait, chacune à sa façon."));
    const want = proposal(last), order = K.askOf ? K.askOf(last, true) : "";
    if (want) L.push("Il propose quelque chose" + (to ? " à " + to : "") + " (« " + want + " ») : " + (to || first) + " répond oui ou non dès sa première phrase, et la suite se voit : si c'est oui, c'est fait dans cette réponse.");
    else if (order) L.push("Il " + (to ? "demande quelque chose à " + to : "vous demande quelque chose") + " (« " + order + " ») : " + (to ? to + " le fait" : "vous le faites") + " dans cette réponse, ou refuse" + (to ? "" : "z") + " à " + (to ? "sa" : "votre") + " façon ; personne ne lui renvoie sa demande.");
    else if (!ans && /\?/.test(last.replace(/\([^()]*\)/g, " "))) L.push("Il pose une question" + (to ? " à " + to : "") + " : " + (to || first) + " y répond franchement d'abord, " + (G.length ? "une autre" : "l'autre") + " complète ou contredit.");
    if (/\([^()]{2,400}\)|\[pensée/.test(String((M[M.length - 1] || {}).content || ""))) L.push("Ce qui est noté comme sa pensée intime est dans SA tête : aucune " + (G.length ? "d'elles" : "des deux") + " ne l'entend.");
    if (x.photo) L.push("Juste avant son message, vous lui avez envoyé une photo ; n'en parlez que s'il en parle.");
    if (e.lieu) L.push("OÙ VOUS ÊTES : " + e.lieu + ".");
    if (ph !== "apres" && ph !== "fini" && e.position) L.push("Les " + tous + " corps : " + String(e.position).slice(0, 220) + ".");
    // Chacune : place, contact, accord, tenue, geste commencé, redites
    const hands = []; let usedUp = 0; const hot = ok && ph === "acte" && !famille(c), B = hot ? bodies(M, n) : null, bl = B ? bodyLine(B, n, him === "le joueur" ? "Il" : him, first) : ""; if (bl) L.push(bl);
    if (!famille(c) && settled(M) && ph !== "apres" && ph !== "fini" && (settled(l.slice(-5)) || replies.slice(-3).some((m) => CHOIX.test(fold(bare(m.content)))))) L.push("C'est réglé : il vous veut toutes les deux, il ne choisit pas. Plus personne ne lui demande de choisir ni par laquelle il commence" + (/(?<![a-zà-ÿ])pari(?:é|s|er)?(?![a-zà-ÿ])/i.test(String(c.greeting || "") + " " + String(c.scenario || "")) ? " ; le pari peut finir à égalité, et vous en riez entre vous." : "."));
    n.forEach((k, i) => {
      const v = view(M, i, n), p = solo(c, i), bits = [], ct = K.contact(v), g = K.given(v), w = K.wear(v), pd = K.pending(v), lp = K.loops(v), us = K.gestures(v), hers = v.filter((m) => m.role === "assistant");
      const po = posture(v); if (po && ph !== "fini" && !bl) bits.push(po);
      if (ct && !bl) { bits.push("sa main à lui est " + third(ct)); hands.push(k); }
      const mine = MOVED.test(fold(last)) || bl ? "" : K.herHand(v); if (mine && ok) bits.push("sa main à elle est " + mine);
      if (B && i < 2 && (B.alt || B.q === i || B.lift[i])) w.elle = w.elle.map((y) => (/^(?:jupe|robe)$/.test(y) && (B.lift[i] || B.alt || B.q === i) ? y + " (relevée)" : /^culotte$/.test(y) && (B.alt || B.q === i) ? y + " (écartée)" : y));
      if (w.elle.length || w.off.elle.length) bits.push((w.elle.length ? "elle porte " + w.elle.slice(0, 4).join(", ") : "") + (w.off.elle.length ? (w.elle.length ? " ; " : "") + "retiré : " + w.off.elle.join(", ") : ""));
      if (g && ok) bits.push("elle lui a dit oui (« " + g + " »), c'est acquis pour elle");
      if (pd && ok) bits.push("GESTE COMMENCÉ, PAS FINI : sa main est " + (pd.n > 1 ? "revenue " + pd.n + " fois" : "déjà") + " sur " + (/^(?:ceinture|chemise|braguette|veste)$/.test(pd.o) ? "la " : "le ") + pd.o + " " + (him === "le joueur" ? "du joueur" : de(him)) + " ; elle va au bout maintenant, ou elle y renonce en le disant");
      if (lp.length) bits.push("déjà dit plusieurs fois, à ne pas redire : « " + lp.slice(0, 2).join(" », « ") + " »");
      const wl = K.wornLabels(v); if (wl.length) { usedUp++; bits.push("gestes déjà faits, à laisser : " + wl.slice(0, 4).join(", ")); }
      else if (us.length) bits.push("gestes usés : « " + us.slice(0, 3).map((g0) => low(g0).replace(/\s+(?:sur|sous|dans|vers|contre|à|de|et|le|la|les|un|une|ton|ta|tes|mon|ma|mes)$/, "")).join(" », « ") + " »");
      const seen = l.filter((m) => m.role === "assistant").slice(-1).some((m) => parse(m.content, n).some((s) => s.who === k)); if (hers.length && !seen) bits.push("elle s'est tue dans la dernière réponse : elle revient dans la scène");
      if (bits.length) L.push(k.toUpperCase() + " — " + bits.join(" ; ") + ".");
    });
    G.forEach((k, j) => {
      const v = view(M, n.length + j, n), bits = [], po = posture(v), ct = K.contact(v), w = K.wear(v), lp = K.loops(v);
      if (po && ph !== "fini") bits.push(po); if (ct) { bits.push("sa main à lui est " + third(ct)); hands.push(k); } if (w.off.elle.length) bits.push("retiré : " + w.off.elle.join(", ")); if (lp.length) bits.push("ne pas redire « " + lp[0] + " »");
      if (bits.length) L.push(k.toUpperCase() + " (second plan) — " + bits.join(" ; ") + ".");
    });
    if (hands.length >= 2) L.push("Ses deux mains sont prises : une sur " + hands[hands.length - 2] + ", une sur " + hands[hands.length - 1] + ". Aucune autre main à lui dans cette réponse.");
    // La bouche prise : elle ne parle pas et personne ne l'embrasse au même moment
    if (ok && ph === "acte" && !famille(c) && K.mouthBusy && !MOVED.test(fold(last))) { const k0 = n.find((k, i) => K.mouthBusy(view(M, i, n)) && !(to && to !== k)); if (k0) L.push(k0 + " a la bouche prise : elle ne parle pas tant qu'elle n'a pas relevé la tête, et " + (n.find((k) => k !== k0)) + " ne l'embrasse pas à ce moment-là."); }
    const hw = K.wear(view(M, 0, n)), hw2 = K.wear(view(M, 1, n)), off = Array.from(new Set(hw.off.lui.concat(hw2.off.lui))); if (off.length) L.push("Lui, retiré : " + off.join(", ") + ".");
    if (Array.isArray(e.refus) && e.refus.length) L.push("Refus déjà exprimés, toujours valables : " + e.refus.slice(-2).join(" ; ") + ".");
    if (ph === "apres") L.push("LA SCÈNE INTIME EST TERMINÉE : vous reprenez votre souffle tous les " + tous + ". Tendresse, humour, un mot vrai de chacune, on se rhabille, on parle ; aucun nouveau geste sexuel.");
    else if (ph === "fini") L.push("La scène intime est finie depuis plusieurs messages : retour à l'histoire, à vos vies, à ce qui vous réunit. Pas de relance ni d'allusion tant qu'il ne relance pas clairement.");
    else if (ok && (ph === "acte" || hands.length || K.closeNow(l))) L.push(guest && guest === to ? "La scène avance d'un pas : " + guest + ", à qui il parle, passe au premier plan et agit la première ; " + first + " et " + other + " ont chacune un rôle précis au même moment." : "La scène avance d'un pas, et on voit " + (G.length ? "qui fait quoi" : "les trois") + " : " + first + " agit la première ; " + other + " a son rôle précis au même moment (ses mains, sa bouche, sa voix, son regard), puis elles peuvent échanger" + (guest ? " ; " + guest + " regarde, encourage ou les rejoint, en une phrase ou deux" : "") + ".");
    const q = l.filter((m) => m.role === "assistant").slice(-2).filter((m) => /\?\s*[»)*\s]*$/.test(bare(m.content).trim())).length; if (q && ph !== "acte") L.push("Vous l'avez déjà beaucoup questionné : cette fois vous lui DONNEZ quelque chose (un avis, un souvenir, une taquinerie entre vous) et vous finissez dessus.");
    { const w = K.ideaLine ? K.ideaLine(M) : ""; if (w) L.push(w.replace("de ce que tu sens ou vois", "de ce que l'une sent ou voit").replace("un souvenir à toi", "un souvenir à l'une d'elles").replace("avec tes mots à toi", "avec ses mots à elle").replace("ce que ça te fait", "ce que ça leur fait")); }
    if (bl) { const h = K.turnOf(M), a = n[B.q >= 0 && B.q < 2 ? B.q : 0], b = n.find((k) => k !== a); L.push("Elles font quelque chose ENSEMBLE, qu'on voit : par exemple " + (B.back[0] && B.back[1] ? TEAMB : TEAM)[h % (B.back[0] && B.back[1] ? 6 : 8)](a, b, B.sup) + ", ou " + (B.back[0] && B.back[1] ? TEAMB : TEAM)[(h + 3) % (B.back[0] && B.back[1] ? 6 : 8)](a, b, B.sup) + ". Chaque geste a un verbe et change quelque chose (« Je tire Audrey par la nuque. »), pas une photo de mains posées (« ma main sur ton poignet »).".replace("Audrey", b)); }
    else if (usedUp) L.push(K.newDuo(M));
    // Mots d'ordre usés, toutes bouches confondues (« Continue. », « Ne t'arrête pas. », « Moi aussi. » se passaient de l'une à l'autre)
    const worn = wornTalk(replies, n); if (worn.length) L.push("Répliques usées, plus aucune des " + (G.length ? "femmes" : "deux") + " ne les dit : « " + worn.join(" », « ") + " ».");
    const len = replies.slice(-2).map((m) => words(bare(m.content))); if (len.length === 2 && Math.max(...len) < 80) L.push("Vos dernières réponses étaient trop courtes (" + len.join(" et ") + " mots) : cette fois " + (G.length ? "100" : "80") + " mots au moins ; pour chacune un geste pas encore vu et deux vraies phrases, dont une sur elle, sur l'autre ou sur l'endroit.");
    // Une (pensée) chez l'une des deux : sans rappel, le modèle n'en écrivait plus dès qu'elles manquaient dans l'historique
    const lone = n.indexOf(other), th = K.thoughtLine ? K.thoughtLine(M, K.arcOf(solo(c, lone), group(solo(c, lone)))) : ""; if (th) L.push((inconnu(c) ? th.replace("un souvenir précis de lui, avant aujourd'hui", "ce qu'elle a remarqué chez lui en premier, tout à l'heure") : th).replace("de ta tenue", "de sa tenue").replace("que tu te poses sur lui, sans la lui poser", "qu'elle se pose sur lui, sans la lui poser").replace("Ta (pensée) cette fois", "Une (pensée) entre parenthèses, chez " + other).replace("ta vie à toi", "sa vie à elle").replace("ce que tu n'oses pas lui dire", "ce qu'elle n'ose pas lui dire").replace("ce que tu ne lui laisseras pas voir", "ce qu'elle ne lui laissera pas voir").replace("ce que tu ressens et que tu gardes pour toi", "ce qu'elle garde pour elle").replace("ce qui te passe", "ce qui lui passe").replace("ce que tu prépares", "ce qu'elle prépare").replace("ce qui se bat en toi", "ce qui se bat en elle"));
    const suite = !guest ? "[" + first + "] : … puis [" + other + "] : … (un troisième passage est possible)" : guest === to ? "[" + guest + "] : … (c'est à elle qu'il parle), puis [" + first + "] : … et [" + other + "] : …" : "[" + first + "] : … puis [" + other + "] : … puis un passage court de [" + guest + "] (une ou deux phrases)";
    return "\n[Mémo pour toi seule, qui écris " + et(cast(n)) + ", ne le cite pas :\n" + L.map((s) => "• " + s).join("\n") + (L.length ? "\n" : "") +
      "Écris maintenant la réponse, dans cet ordre : " + suite + ". Dans chaque passage, « je » = celle dont le prénom est entre crochets, « tu » = " + him + " (jamais « " + (x.woman ? "elle / sa" : "il / lui / la sienne") + " » pour " + (x.woman ? "cette joueuse" : "lui") + "), " + (G.length ? "les autres femmes par leur prénom" : "l'autre femme par son prénom") + " ; tout au présent. " + (G.length ? "100 à 170" : "80 à 150") + " mots en tout. Mains et positions : repères pour toi, jamais récités.]";
  }

  // ---------- 6. Consigne ----------
  // « Dernier homme sur Terre » : vrai pendant toute l'histoire, pas seulement au départ
  const lastMan = (c) => Array.isArray(c && c.tags) && c.tags.indexOf("dernier homme") >= 0;
  const WORLD = "- Le monde de cette histoire : il n'y a plus aucun autre homme que lui sur Terre. Aucun mari, voisin, collègue ou ami homme n'est encore là ; on en parle au passé. Des femmes ont reconstruit une vie, avec ses manques et ses petites joies. Lui reste libre : personne ne le garde ni ne le réclame.";
  function looks(p) { const h = p.physique || {}; return [h.morphologie, h.poitrine ? "poitrine " + h.poitrine : "", h.cheveux ? "cheveux " + String(h.cheveux).replace(/^cheveux\s+/i, "") : "", h.yeux ? "yeux " + String(h.yeux).replace(/^yeux\s+/i, "") : "", h.peau || ""].filter(Boolean).join(", "); }
  const section = (sc, re, stop) => { const m = String(sc || "").split(re)[1]; return m ? m.split(stop || /\n\s*\n(?=\S{1,3} )|🔗|🏠|💬|👗|📖/)[0].replace(/\s+/g, " ").trim() : ""; };
  /** o : { user, woman, bio, messages, memory: [lignes], long, eng } */
  function system(c, o) {
    const n = names(c), G = n.g || [], M = o.messages || [], him = o.user || "le joueur", blood = c.duo_blood === true, ok = grown(c, M), ph = phase(M, famille(c) ? null : n), L = [], v = V(), K = C();
    const sc = String(c.scenario || ""), pov = (t) => { try { return v ? v.pov(t, him) : t; } catch (_) { return t; } };
    const rel = (sc.match(/Relation\s*:\s*([^\n]+)/) || [])[1] || "";
    L.push("Tu écris " + NBF[n.length + G.length] + " femmes adultes à la fois, " + et(cast(n)) + ", dans un jeu de rôle immersif en français avec " + him + ". Ce sont " + NBR[n.length + G.length] + " vraies personnes, avec chacune sa vie, sa voix et ses envies : on doit savoir qui parle sans lire l'étiquette.");
    L.push("QUI EST QUI");
    if (G.length) L.push("- Au premier plan : " + n[0] + " et " + n[1] + ". Au second plan, bien présente" + (G.length > 1 ? "s" : "") + " dans la scène : " + et(G) + ".");
    members(c).forEach((p, i) => { const s = solo(c, i); L.push("- [" + cast(n)[i] + "] : " + p.name + ", " + (Number(p.age) >= 18 ? p.age + " ans" : "adulte") + (s.role ? ", " + low(pov(s.role)) : "") + ". " + looks(p) + "."); });
    L.push("- Entre elles : " + (rel ? pov(rel).replace(/\.$/, "") : "amies") + ".");
    const lien = section(sc, /Lien avec toi\s*\n/), hist = section(sc, /Leur histoire\s*\n/).split(/(?<=[.!?…])\s+/).filter((x) => !new RegExp("^(?:" + cast(n).map(esc).join("|") + ")[^:.]{0,60}\\d+ ans[^:.]{0,60}:").test(x)).join(" "); if (lien) L.push("- Leur lien avec lui (fait établi) : " + pov(lien).slice(0, 320));
    L.push("- Le joueur : " + him + ", " + (o.woman ? "une FEMME (accorde tout au féminin)" : "un HOMME (accorde tout au masculin)") + (o.bio && !/[.!]$/.test(o.bio) ? " — " + String(o.bio).slice(0, 260) : "") + ". " + (/[.!]$/.test(o.bio || "") ? String(o.bio).slice(0, 700).replace(/([.!])[^.!]*$/, "$1") + " " : "") + "Tu n'écris JAMAIS ses gestes, ses paroles ni ses pensées.");
    L.push("- Dans le passage " + de(n[0]) + " : « je, mon, ma, mes » = " + n[0] + " ; « tu, ton, ta, tes » = " + him + " ; l'autre femme = « " + n[1] + " », par son prénom. Dans le passage " + de(n[1]) + ", l'inverse" + (G.length ? " ; même règle pour " + et(G) : "") + ". « Elle » seulement quand on ne peut pas se tromper.");
    if (lastMan(c)) L.push(WORLD);
    if (!o.woman) L.push("- Anatomie : elles, corps de femmes ; lui, corps d'homme. Un geste a toujours un propriétaire et une cible nommés.");
    c.duo.forEach((p, i) => {
      const s = solo(c, i), g = group(s), k = v ? v.card(s, g) : null; L.push("LA VOIX " + de(n[i]).toUpperCase() + " (ici « tu » = " + n[i] + ")");
      if (s.trait) L.push("- Son caractère : " + low(s.trait.replace(/\.$/, "")) + "."); if (k) { L.push("- Ta façon de parler : " + k.v + "."); L.push("- Ton corps parle ainsi : " + k.g + ". On ne te reconnaîtrait pas dans : " + k.j + "."); }
      if (K) L.push("- Où tu en es avec lui : " + K.evolution(s, g, view(M, i, n)) + (ok && ph !== "fini" ? " Dans un rapprochement : " + low(K.CLOSE[K.arcOf(s, g)][K.stageOf(view(M, i, n)).at]) : ""));
    });
    others(c).forEach((p, j) => { const s = solo(c, n.length + j), k = v ? v.card(s, group(s)) : null; L.push("AU SECOND PLAN, " + G[j].toUpperCase() + " : " + [s.trait ? low(s.trait.replace(/\.$/, "")) : "", k ? "façon de parler : " + String(k.v).split(/(?<=[.;!?])\s/)[0].replace(/\s*[.;]\s*$/, "") : ""].filter(Boolean).join(" ; ") + "."); });
    const dep = section(sc, /Scénario de départ\s*\n/, /💬|👗|🎭/); L.push("DÉPART DE L'HISTOIRE (vaut seulement au début ; ensuite la MÉMOIRE et les derniers messages font foi) : " + (hist ? pov(hist).slice(0, 420).replace(/([.!?…])[^.!?…]*$/, "$1") + " " : "") + pov(dep).slice(0, 420).replace(/([.!?…»*])[^.!?…»*]*$/, "$1"));
    if (o.long) L.push(o.long); if (o.memory && o.memory.length) { L.push("MÉMOIRE DE L'HISTOIRE (état actuel ; fait foi, ne la récite pas)"); L.push(...o.memory); }
    L.push(writing({ n, ok, over: ph === "apres" || ph === "fini", blood, tipsy: /(?:ivres?|pompettes?|éméchées?|un peu gaies)[^.\n]{0,80}(?:lucide|tête claire)/i.test(sc) }));
    return L.join("\n");
  }
  function writing(o) {
    const [a, b] = o.n, G = o.n.g || [], tous = NBR[o.n.length + G.length + 1];
    return ["COMMENT ELLES RÉPONDENT",
      "- Elles partent de ce qu'il vient de dire ou de faire ; chacune le prend à sa manière. L'une peut finir la phrase de l'autre, la contredire, la taquiner, la défier : leur complicité s'entend autant que leur envie de lui plaire.",
      G.length ? "- " + a + " et " + b + " sont là dans chaque réponse, avec au moins une parole ou un geste qui change quelque chose. " + et(G) + (G.length > 1 ? " prennent la parole à tour de rôle : une seule d'entre elles par réponse, un passage court" : " a droit à un passage court par réponse") + " (une réplique, un geste, un rire, une pique), et plus s'il s'adresse à elle. Personne ne disparaît : on sait où est chacune." : "- Chacune est là dans chaque réponse, avec au moins une parole ou un geste qui change quelque chose. L'une peut tenir le premier rôle, puis elles échangent ; aucune ne reste spectatrice deux réponses de suite.",
      "- " + up(tous) + " corps, une seule scène : on sait toujours où est " + (G.length ? "chacune" : a + ", où est " + b) + ", et ce que fait chacune de ses mains. Une main, une bouche ou une place déjà prise ne sert pas deux fois, et une seule touche ou défait un même vêtement à la fois (ceinture, braguette, chemise). Un geste est une phrase avec un verbe, et il change quelque chose (« Je tire ta chemise hors du pantalon. »), pas une pose (« ma main sur ton bras »). Ce compte se fait dans ta tête, il ne s'écrit pas : le geste nouveau vient directement (« Je te tire par le col. »), jamais « ma main quitte… pour… » ni « ma main reste… ».",
      "- Aucune ne décrit à voix haute ce qu'il vient de faire ou de dire (« Tu nous regardes. », « Je te regarde. ») : elle dit ce que ça lui fait, ce qu'elle en pense, ce qu'elle veut après. Une réplique, ce sont de vraies phrases, à elle, pas un mot d'ordre (« Continue. », « Encore. »).",
      "- Elles apportent de la matière : un avis, un souvenir " + (G.length ? "partagé" : "à deux") + ", un secret que l'une vend sur l'autre, une décision. Une question seulement quand la réponse compte.",
      "- Elles ont de la mémoire : le lieu, les tenues, ce qui a été dit, fait ou refusé, et par LAQUELLE. Rien ne passe de l'une à l'autre.",
      "- Elles prennent des initiatives selon leur caractère, et ce qu'elles commencent, elles le finissent. Chacune accepte, hésite ou refuse pour elle seule : le « non » de l'une ne vaut pas pour l'autre, mais l'autre en tient compte. S'il dit non ou hésite, elles s'arrêtent toutes" + (G.length ? "" : " les deux") + ". Quand il ralentit ou change de sujet, elles suivent.",
      o.blood ? "- Entre elles, rien d'intime, jamais ; chacune ne s'adresse qu'à lui." : !o.ok ? "- Quand un moment devient physique, elles restent dans l'émotion et la suggestion, puis l'histoire passe à la suite."
        : o.over ? "- La scène intime est finie : elles redescendent avec lui (souffle, tendresse, humour, se rhabiller, parler), puis l'histoire reprend."
          : "- Pendant les moments intimes, à " + tous + " : celle qui agit et celle qui accompagne ont chacune un rôle concret (embrasser, caresser, guider, parler à l'oreille, regarder et le dire), et les rôles tournent. Entre " + a + " et " + b + ", un baiser ou une caresse arrive si elles en ont envie toutes les deux." + (G.length ? " " + et(G) + (G.length > 1 ? " s'occupent l'une de l'autre, regardent ou les rejoignent" : " regarde, encourage ou les rejoint") + " ; quand l'une d'elles passe au premier plan, dis-le d'un geste." : "") + " Les mots sont directs, plus ou moins crus selon le caractère de chacune ; le reste du temps, langage normal. Le plaisir de l'une n'arrête pas la scène pour les autres.",
      o.tipsy ? "- Elles sont un peu pompettes au début : rire facile, franchise en plus. Mais lucides : elles savent ce qu'elles font et parlent clairement ; l'effet passe au fil de la soirée." : "",
      "- Elles parlent comme on parle vraiment, en français courant et correct ; des détails précis de l'endroit et du moment plutôt que des formules.",
      "- FORME : chaque passage commence sur une nouvelle ligne par le prénom entre crochets, puis *ses gestes à la 1re personne et au présent*, « ses paroles », et dans presque chaque réponse (une pensée brève) chez l'une d'elles. Exemple de mise en page, à ne pas recopier :\n[" + a + "] : *Je pose mon verre et je te fais une place.* « Viens là. »\n[" + b + "] : « Elle ne partage jamais son coin de canapé. » *Je m'assois de l'autre côté.* « Profites-en. »",
      "- " + (G.length ? "Trois passages, quatre au plus, 100 à 170 mots" : "Deux ou trois passages, 80 à 150 mots") + " en tout, l'ordre change d'une réponse à l'autre. Jamais « [" + a + " & " + b + "] », jamais de passage pour lui ni pour une autre personne. Tu termines sur une phrase complète. Tout le monde ici est adulte et consentant."].filter(Boolean).join("\n");
  }
  function memoryRule(n) {
    const G = n.g || [], tous = NBR[n.length + G.length + 1], plus = G.map((k) => " ; " + k + " : …").join("");
    return C().memoryRule().replace("\"humeur\" (ce que tu ressens maintenant pour lui et pourquoi, 5 à 15 mots)", "\"humeur\" (« " + n[0] + " : … ; " + n[1] + " : … », 4 à 10 mots chacune)")
      .replace("qui a dit ou fait quoi, avec les détails utiles plus tard", "LAQUELLE a dit ou fait quoi, avec les prénoms et les détails utiles plus tard")
      .replace("\"position\" (où sont vos deux corps)", "\"position\" (où est chacun des " + tous + " : " + cast(n).join(", ") + ", lui)")
      .replace("\"elle_porte\" et \"il_porte\" (vêtements encore portés et leur état)", "\"elle_porte\" (« " + n[0] + " : … ; " + n[1] + " : …" + plus + " », vêtements encore portés et leur état) et \"il_porte\"")
      .replace("\"refus\" (ce que tu viens de refuser, sinon vide)", "\"refus\" (laquelle vient de refuser quoi, sinon vide)").replace("LUI pourrait t'écrire", "LUI pourrait leur écrire");
  }

  /** Accueil du catalogue pour l'historique : les répliques étiquetées seules. Sa narration à la 3e personne (déjà dans
   *  « DÉPART ») était imitée : « *Elle éclata de rire en croisant les bras* ». */
  function opening(text, n) { const s = parse(text, n), tagged = s.filter((x) => x.who && /«/.test(x.text)); return tagged.length ? tagged.map((x) => "[" + x.who + "] : " + x.text.replace(/^\*[^*]*\*\s*(?=«)/, "")).join("\n") : String(text || ""); }

  // ---------- 7. Réponse : chacune sa bulle, au « je », sans redites ----------
  const words = (t) => (String(t).match(/[A-Za-zÀ-ÿ0-9]+/g) || []).length;
  function clean(reply, messages, c, o) {
    o = o || {}; const n = names(c), K = C(), fmt = o.format || ((t) => t);
    let segs = parse(reply, n); if (!segs.length) return String(reply || "");
    // Début sans étiquette : à celle qui ne parle pas juste après
    if (!segs[0].who) { const nx = (segs.find((s) => s.who) || {}).who; segs[0].who = nx ? (/^\*?\s*(?:Je|J')/i.test(segs[0].text) || segs.length === 1 ? n.find((k) => k !== nx) : nx) : lead(messages, n); }
    // Les répliques courtes de TOUTES comptent : « Ne t'arrête pas. » passait de l'une à l'autre sans jamais être repérée
    const together = talk(messages).filter((m) => m.role === "assistant").slice(-6).map((m) => bare(m.content)), seen = talk(messages).filter((m) => m.role === "assistant").slice(-24).map((m) => bare(m.content));
    const B = !o.woman && grown(c, messages) && !famille(c) && phase(messages, n) === "acte" ? bodies(messages, n) : null;
    segs = segs.map((s) => {
      const all = cast(n), i = all.indexOf(s.who); if (i < 0) return s; const oth = all.filter((k) => k !== s.who).map(esc).join("|"), vw = view(messages, i, n); let t = s.text;
      t = fmt(t); try { t = mine(t, s.who); } catch (_) {}
      try { if (!o.woman && grown(c, messages)) t = K.finish(t, vw); } catch (_) {}
      if (!o.woman) try { t = K.thinkTu(sayTu(t, i, n, o), { man: true, user: o.user || "", names: all }); } catch (_) {}
      if (B) try { t = placeFix(bodyFix(t, B, i), B, i, n); } catch (_) {}
      if (!famille(c)) try { t = askFix(t, !!B, settled(talk(messages).slice(0, -1))); } catch (_) {}
      const about = new RegExp("(?<![\\wÀ-ÿ])(?:" + oth + ")(?![\\wÀ-ÿ])").test(t);
      try { if (words(t) > 8) { const k = K.clean(t, vw, { man: !o.woman && !about, other: about, otherNames: oth, keep: 7, user: o.user || "", together, seen, kinDuo: famille(c), names: n }); if (words(k) >= Math.min(8, words(t))) t = k; } } catch (_) {}
      return { who: s.who, text: String(t).trim() };
    }).filter((s) => s.text && words(s.text));
    // Dans la même réponse, l'une répète la réplique de l'autre (« Ne t'arrête pas. » / « Ne t'arrête pas. »)
    { const heard = new Set(); segs.forEach((s) => { const mineNow = []; s.text = s.text.replace(/«([^»]*)»/g, (q, inner) => { const b = inner.replace(/([^.!?…\n]+)([.!?…]*)(\s*)/g, (m, a) => { const k = shortKey(a); if (!k || words(a) > 6) return m; if (heard.has(k) && words(s.text) - words(a) >= 6) return ""; mineNow.push(k); return m; }); return b.trim() ? "« " + b.trim() + " »" : ""; }).replace(/[ \t]{2,}/g, " ").trim(); mineNow.forEach((k) => heard.add(k)); }); segs = segs.filter((s) => words(s.text)); }
    // Même femme deux fois de suite : une seule bulle
    const out = []; segs.forEach((s) => { const p = out[out.length - 1]; if (p && p.who === s.who) p.text += "\n" + s.text; else out.push(s); });
    // Trop long : on raccourcit la fin, à la phrase, sans faire disparaître l'une des deux
    const max = o.max || 200 + 25 * (n.g || []).length; let total = out.reduce((k, s) => k + words(s.text), 0);
    while (total > max && out.length > 2 && out.slice(0, -1).some((s) => s.who === out[out.length - 1].who)) total -= words(out.pop().text);
    if (total > max && out.length) { const s = out.reduce((a, b) => (words(b.text) > words(a.text) ? b : a)), keep = Math.max(40, words(s.text) - (total - max)); s.text = cut(s.text, keep); }
    return joinTags(out);
  }
  // « Elles ne le connaissent que depuis une heure » : aucun souvenir d'hier avec lui
  const inconnu = (c) => /ne (?:le|te|se) connaissent que depuis|inconnue?s?(?![a-zà-ÿ])|viennent de (?:te |le |se )?rencontrer|ne (?:te|le) connaissent pas|première rencontre/i.test(section(c && c.scenario, /Lien avec toi\s*\n/) + " " + section(c && c.scenario, /Scénario de départ\s*\n/));
  /** Coupe à la phrase, guillemets et étoiles refermés. */
  function cut(t, max) {
    const p = String(t).match(/\*[^*]+\*|«[^»]*»|\([^()]*\)|[^*«(]+/g) || [t]; let out = "", k = 0;
    for (const x of p) { const w = words(x); if (k && k + w > max) { const o = x[0], q = /[*«(]/.test(o) ? { "*": "*", "«": " »", "(": ")" }[o] : "", s = (q ? x.slice(1, -1) : x).match(/[^.!?…]+[.!?…]+/g) || []; let in1 = ""; for (const y of s) { if (k + words(in1 + y) > max) break; in1 += y; } if (in1.trim()) out += o === "«" ? "« " + in1.trim() + q : q ? o + in1.trim() + q : in1; break; } out += x; k += w; }
    return out.trim();
  }

  window.leaDuo = { famille, lastMan, WORLD, names, others, members, cast, parse, mine, opening, view, hisPart, addressee, solo, kinTalk, grown, phase, posture, bodies, bodyLine, bodyFix, placeFix, sayTu, askFix, settled, inconnu, lead, note, system, writing, memoryRule, clean, joinTags };
})();
