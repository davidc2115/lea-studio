/*
 * Mémoire longue et suivi des gestes — tout est calculé sur le téléphone, à partir des messages eux-mêmes.
 *
 *  1. JOURNAL : une ligne par échange depuis le début. Le modèle l'écrit dans son bloc mémoire (clé « resume », aucun
 *     appel en plus) et elle est rangée AVEC le message (message.resume) : supprimer, modifier ou régénérer un message
 *     garde donc le journal juste. Anciens messages sans ligne : résumé local, sans IA.
 *  2. CHAPITRES : les lignes les plus anciennes, condensées par paquets de 30 échanges quand le journal devient très long.
 *  3. RAPPEL : recherche locale dans toute la conversation des passages liés à ce qu'il vient d'écrire.
 *  4. REGISTRE : ce qui est déjà défait / retiré / demandé. Un geste déjà fait est retiré de la réponse au lieu d'être refait.
 *
 * Aucun état séparé à tenir : tout se redéduit des messages, rien ne peut se décaler.
 */
(function () {
  "use strict";
  const B = "(?<![\\wÀ-ÿ-])", E = "(?![\\wÀ-ÿ-])";
  const clean = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo pour toi|Note de jeu|Sens de son message|Qui est qui|POSITION|Déjà|Écris)[\s\S]*$/i, "").replace(/[’‘ʼ]/g, "'").trim();
  const talk = (m) => m && (m.role === "user" || m.role === "assistant");
  const cut = (t, n) => { t = String(t || "").replace(/\s+/g, " ").trim(); if (t.length <= n) return t; const s = t.slice(0, n), p = Math.max(s.lastIndexOf(". "), s.lastIndexOf("! "), s.lastIndexOf("? "), s.lastIndexOf(" » ")); return p > n * 0.55 ? s.slice(0, p + 1) : s.replace(/\s+\S*$/, "") + "…"; };

  // ---------- 1. Journal ----------
  const STRONG = [[/\b(?:je m'appelle|mon (?:mari|ex|fils|père|frère|patron)|ma (?:fille|mère|sœur|femme|compagne)|divorc|enceinte|travaille|métier|habite|né[e]? )/i, 4], [/\b(?:promets?|promis|jure|secret|avou|confi|mens|menti|vérité|jamais dit)/i, 5], [/\b(?:je t'aime|amoureu|premi[eè]re fois|embrass|orgasme|jouis)/i, 4],
    [/\b(?:demain|ce soir|rendez-vous|samedi|dimanche|lundi|week-end|se revoi|rejoins|rejoindre)/i, 3], [/\b(?:entre dans|on va|arriv|sort|part|chambre|cuisine|bureau|salon|voiture|hôtel|restaurant|canapé|lit)\b/i, 2], [/\b(?:non|arrête|refuse|pas maintenant|désolée?|pardon|dispute|colère|jalou)/i, 3], [/\b(?:retir|enl[eè]v|tombe|déshabill|ôte|déf(?:ait|ais))/i, 2]];
  const weigh = (s) => STRONG.reduce((n, [re, w]) => n + (re.test(s) ? w : 0), 0);
  const sentences = (t) => (clean(t).replace(/\([^()]*\)/g, " ").replace(/[*]/g, " ").replace(/[«»]/g, " ").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g) || []).map((x) => x.trim()).filter((x) => x.length > 5);
  /** Phrases les plus importantes d'un message, dans l'ordre (sans IA). */
  function gist(t, n) {
    const ss = sentences(t); if (!ss.length) return "";
    const rank = ss.map((s, i) => ({ s, i, w: weigh(s) + (i === 0 ? 1 : 0) })).sort((a, b) => b.w - a.w || a.i - b.i);
    const keep = []; let used = 0;
    for (const x of rank) { if (used && used + x.s.length > n) continue; keep.push(x); used += x.s.length + 1; if (used >= n * 0.7) break; }
    return cut(keep.sort((a, b) => a.i - b.i).map((x) => x.s).join(" "), n);
  }
  const okResume = (r) => { const t = String(r || "").replace(/\s+/g, " ").trim(); return t.length >= 12 && t.length <= 400 && !/[{}<>]/.test(t) ? cut(t, 260) : ""; };
  /** Résumé d'échange rangé avec le message ; la longueur du texte vérifie qu'il parle bien de CETTE version du message. */
  function tag(m, r) { const t = okResume(r); if (m && t) { m.resume = t; m.resumeLen = clean(m.content).length; } return m; }
  const resumeOf = (m) => (m.resume && Number(m.resumeLen) === clean(m.content).length ? okResume(m.resume) : "");
  /** Lignes du journal : { i: index du message d'elle, t, ai: écrite par le modèle, w: importance }. */
  function journal(messages) {
    const out = []; let u = [];
    (Array.isArray(messages) ? messages : []).forEach((m, i) => {
      if (!talk(m)) return;
      if (m.role === "user") { if (clean(m.content)) u.push(clean(m.content)); return; }
      const c = clean(m.content), given = resumeOf(m);
      if (!given && (!c || /^Je n'arrive pas à répondre pour le moment/.test(c))) return;
      const he = gist(u.join(" "), 90), she = gist(c, 120);
      const t = given || [he ? "Lui : " + he : "", she ? "Toi : " + she : ""].filter(Boolean).join(" → ");
      if (t) out.push({ i, t, ai: !!given, w: weigh(given || u.join(" ") + " " + c) });
      u = [];
    });
    return out;
  }

  // ---------- 2. Chapitres ----------
  const CHAP = 30;
  const chapKey = (id, messages) => { const f = (messages || []).find(talk); return "lea.chapitres." + id + "." + String((f && f.ts) || "0"); };
  const mark = (messages, i) => { const m = messages[i]; return m ? (m.ts || "") + "|" + String(m.content || "").length : ""; };
  /** Chapitres encore valables : leur dernier message existe toujours (sinon l'histoire a été modifiée avant lui). */
  function chapters(id, messages) {
    let l = []; try { l = JSON.parse(localStorage.getItem(chapKey(id, messages)) || "[]"); } catch (_) { l = []; }
    const ok = []; let from = 0;
    for (const c of Array.isArray(l) ? l : []) { if (!c || c.from !== from || mark(messages, c.to) !== c.mark) break; ok.push(c); from = c.to + 1; }
    return ok;
  }
  /** Prochain paquet à condenser (null s'il n'y a rien à faire) : seulement quand le journal dépasse 90 échanges. */
  function chapterTodo(id, messages) {
    const done = chapters(id, messages), from = done.length ? done[done.length - 1].to + 1 : 0;
    const rest = journal(messages).filter((x) => x.i >= from);
    if (rest.length < 90 + CHAP) return null;
    const part = rest.slice(0, CHAP);
    return { from, to: part[part.length - 1].i, lines: part.map((x) => "- " + x.t).join("\n"), n: done.length + 1 };
  }
  function saveChapter(id, messages, todo, text) {
    const t = String(text || "").replace(/\s+/g, " ").trim(); if (t.length < 60) return false;
    const l = chapters(id, messages); const from = l.length ? l[l.length - 1].to + 1 : 0;
    if (from !== todo.from) return false;
    l.push({ from: todo.from, to: todo.to, mark: mark(messages, todo.to), t: cut(t, 1100) });
    try { localStorage.setItem(chapKey(id, messages), JSON.stringify(l)); return true; } catch (_) { return false; }
  }

  // ---------- 3. Rappel ----------
  const STOP = new Set("avec dans pour cette mais plus tout tous toute toutes très bien comme quand alors encore aussi même elle elles nous vous leur leurs notre votre être avoir fait faire suis sont était peux veux sais dire juste vraiment puis après avant moins entre sans chez vers sous depuis pendant toujours jamais rien quelque chose ainsi donc parce cela ceci oui non que qui quoi dont une des les ses tes mes son ton mon aux par sur pas veut doucement main mains corps yeux regard lèvres souffle peau visage tête voix sourire contre glisse glisser caresse caresser embrasse embrasser passe pose regarde sens sent doigts cuisses hanches seins".split(" ").map((w) => w.normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
  const stems = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 7));
  /** Passages anciens (avant l'index « before ») qui partagent des mots rares avec la question. */
  function recall(messages, before, query, max, size) {
    const q = [...new Set(stems(query))]; if (!q.length) return [];
    const docs = (messages || []).slice(0, Math.max(0, before)).map((m, i) => ({ m, i })).filter((x) => talk(x.m) && !x.m.image).map((x) => ({ i: x.i, role: x.m.role, c: clean(x.m.content), s: stems(clean(x.m.content)) })).filter((d) => d.s.length);
    if (!docs.length) return [];
    const df = {}; q.forEach((w) => { df[w] = docs.filter((d) => d.s.includes(w)).length; });
    const avg = docs.reduce((n, d) => n + d.s.length, 0) / docs.length, N = docs.length, rare = Math.max(3, N * 0.12);
    const hit = docs.map((d) => {
      let sc = 0, r = 0;
      q.forEach((w) => { const f = d.s.filter((x) => x === w).length; if (!f || df[w] > rare) return; r++; sc += Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5)) * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.s.length / avg)); });
      return { d, sc: r ? sc * (1 + 0.35 * (r - 1)) : 0 };
    }).filter((x) => x.sc > 1.6).sort((a, b) => b.sc - a.sc);
    const out = [];
    for (const { d } of hit) {
      if (out.length >= (max || 4)) break;
      if (out.some((o) => Math.abs(o.i - d.i) <= 1)) continue;
      const ss = sentences(d.c), at = ss.findIndex((s) => stems(s).some((w) => q.includes(w) && df[w] <= rare));
      out.push({ i: d.i, role: d.role, t: cut(ss.slice(Math.max(0, at), Math.max(0, at) + 3).join(" "), size || 260) });
    }
    return out.sort((a, b) => a.i - b.i);
  }

  /** Bloc envoyé au modèle : chapitres + journal des échanges sortis de la fenêtre + passages rappelés. */
  const BUDGET = { nvidia: 13000, gemini: 9000, openai: 6000, cloudflare: 4000, groq: 2600 };
  /** o : { cap, recall, size } — place accordée par le moteur de dialogue (les grands modèles reçoivent tout le journal). */
  function block(id, messages, before, query, eng, o) {
    o = o || {}; const cap = o.cap || BUDGET[eng] || 4000, parts = [];
    const ch = chapters(id, messages), from = ch.length ? ch[ch.length - 1].to + 1 : 0;
    let lines = journal(messages).filter((x) => x.i < before);
    let head = ch.map((c, k) => "Chapitre " + (k + 1) + " : " + c.t);
    // Assez de place pour le détail : le journal complet remplace les chapitres
    if (lines.reduce((n, x) => n + x.t.length + 3, 0) <= cap * 0.8) head = []; else lines = lines.filter((x) => x.i >= from);
    let room = cap * 0.8;
    while (head.join("\n").length > room * 0.5 && head.length > 1) head = head.map((h) => cut(h, Math.max(160, Math.floor(h.length * 0.8)))).slice(head.every((h) => h.length <= 180) ? 1 : 0);
    room -= head.join("\n").length;
    const size = () => lines.reduce((n, x) => n + x.t.length + 3, 0);
    if (size() > room) {
      // Trop long : début de l'histoire, moments importants et échanges récents gardés en priorité
      const keep = new Set(), take = (x) => { if (keep.has(x) || room < x.t.length + 3) return; keep.add(x); room -= x.t.length + 3; };
      lines.slice(0, 2).forEach(take);
      const half = room * 0.5; const late = lines.slice().reverse(); for (const x of late) { if (room <= half) break; take(x); }
      lines.slice().sort((a, b) => b.w - a.w || b.i - a.i).forEach(take);
      lines = lines.filter((x) => keep.has(x));
    }
    if (head.length || lines.length) parts.push("JOURNAL DE TOUTE L'HISTOIRE (du début jusqu'aux messages ci-dessous ; faits établis, dans l'ordre : ne les contredis pas, ne refais pas une scène déjà vécue, fais-y allusion naturellement)\n" + head.concat(lines.map((x) => "- " + x.t)).join("\n"));
    const rc = recall(messages, before, query, o.recall || (eng === "groq" ? 2 : 4), o.size || (eng === "groq" ? 180 : 280));
    if (rc.length) parts.push("PASSAGES ANCIENS LIÉS À CE QU'IL DIT (extraits exacts ; appuie-toi dessus pour répondre juste)\n" + rc.map((r) => "- " + (r.role === "user" ? "Lui" : "Toi") + " : « " + r.t.replace(/[«»]/g, "") + " »").join("\n"));
    return parts.join("\n");
  }

  // ---------- 4. Registre des gestes ----------
  const OBJ = "jogging|survêtement|legging|sweat|gilet|cardigan|ceinture|braguette|fermeture éclair|pantalon|jean|short|chemise|t-shirt|tee-shirt|pull|veste|blazer|manteau|cravate|boxer|caleçon|slip|chaussures|chaussettes|robe|jupe|culotte|string|tanga|shorty|soutien-gorge|chemisier|blouse|nuisette|collants|bas(?! d[eu'’]|[- ]ventre)|talons|escarpins|top|haut(?! d[eu'’])|débardeur|tailleur|peignoir|serviette";
  const HIS = /^(?:ceinture|braguette|boxer|caleçon|slip|cravate|chaussettes)$/, HERS = /^(?:robe|jupe|culotte|string|tanga|shorty|soutien-gorge|chemisier|blouse|nuisette|collants|bas|talons|escarpins|tailleur)$/;
  const OPEN = "déf(?:ai[st]|aire|aisant|asse|ont)|détach(?:e|es|er|ant|ent)|débouton(?:ne|nes|ner|nant|nent)|dégraf(?:e|es|er|ant|ent)|ouvr(?:e|es|ir|ant|ent)|dézipp(?:e|es|er|ant)|dessér?r(?:e|es|er|ant)|desserr(?:e|es|er|ant)|débouc?l(?:e|es|er|ant)|dénou(?:e|es|er|ant)";
  const OFF = "enl[eè]v(?:e|es|er|ant)|retir(?:e|es|er|ant)|ôt(?:e|es|er|ant)|arrach(?:e|es|er|ant)|(?:fai[st]|laiss(?:e|es)) (?:tomber|glisser)|(?:faire|laisser|faisant|laissant) (?:tomber|glisser)|débarrass(?:e|es|er|ant)";
  const DOWN = "baiss(?:e|es|er|ant)|descend(?:s|re|ant)?|(?:fai[st]|faire|faisant) (?:descendre|glisser)";
  const ACT = new RegExp(B + "(?:(" + OPEN + ")|(" + DOWN + ")|(" + OFF + "))(?:-(?:moi|toi))?((?:\\s+(?:enfin|lentement|doucement|vite|rapidement|d'un geste|d'une main|complètement|fébrilement|maladroitement|[a-zà-ÿ]{4,}ment|déjà|aussi|de|la boucle|le bouton|les boutons|l'attache|du|de la)){0,3})\\s+(mon|ma|mes|ton|ta|tes|son|sa|ses|le|la|les|cette|ce|ces|l')\\s*(?:(?:petite?|dernier|dernière|jolie?)\\s+)?(" + OBJ + ")" + E, "gi");
  const STATE = new RegExp(B + "(mon|ma|mes|ton|ta|tes|le|la|les)\\s+(" + OBJ + ")\\s+(?:est |sont |déjà |enfin )*(défaite?s?|ouverte?s?|détachée?s?|déboutonnée?s?|dégrafée?s?|baissée?s?|descendue?s?|retirée?s?|enlevée?s?|tombe(?:nt)?|glisse(?:nt)? (?:au sol|à (?:mes|tes) pieds|le long)|rejoint|cède(?:nt)?|s'ouvre(?:nt)?|par terre|au sol)" + E, "gi");
  const BACK = new RegExp(B + "(?:remet\\w*|renfil\\w*|rattach\\w*|reboutonn\\w*|referm\\w*(?![\\wÀ-ÿ]|\\s+sur)|rajust\\w*|remont(?:e|es|er|ant)|enfil\\w*|rebouc?l\\w*)[^.!?\\n]{0,25}?(mon|ma|mes|ton|ta|tes|le|la|les)\\s+(" + OBJ + ")" + E, "gi");
  const TOPS = ["chemisier", "chemise", "pull", "t-shirt", "débardeur", "robe", "nuisette", "blouse"];
  const RANK = { ouvert: 1, "baissé": 2, "retiré": 3 };
  const norm = (o) => ({ "fermeture éclair": "braguette", "tee-shirt": "t-shirt", jean: "pantalon", jogging: "pantalon", "survêtement": "pantalon", legging: "pantalon", sweat: "pull", gilet: "pull", cardigan: "pull", tanga: "culotte", string: "culotte", shorty: "culotte", "caleçon": "boxer", slip: "boxer", blouse: "chemisier", escarpins: "talons" }[o] || o);
  const owner = (det, obj, role) => { const d = det.toLowerCase(); if (/^(?:mon|ma|mes)$/.test(d)) return role === "user" ? "lui" : "elle"; if (/^(?:ton|ta|tes)$/.test(d)) return role === "user" ? "elle" : "lui"; return HIS.test(obj) ? "lui" : HERS.test(obj) ? "elle" : ""; };
  const NEG = /(?:(?<![\wÀ-ÿ])(?:ne|sans|si|avant que|pas encore|presque)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])n')[^.!?«»]{0,30}$/i;
  const WISH = /(?:(?<![\wÀ-ÿ])(?:vais|vas|veux|voudrais|aimerais|pourrais|peux|envie de|essaie de|commence à|m'apprête à|laisse-moi|laissez-moi|hésite à|rêve de|prête? à|imagine|puis-je|faut|devrais)(?![\wÀ-ÿ]))[^.!?«»]{0,25}$/i;
  /** Vrai geste (« fait »), demande (« ordre ») ou intention (« envie ») ? */
  function mode(sent, at, said, role) {
    const before = sent.slice(0, at), end = sent.trim();
    if (NEG.test(before)) return "";
    if (WISH.test(before)) return "envie";
    const subj = /(?:^|[^\wÀ-ÿ-])(?:je|j'|en|elle|mes doigts|mes mains|tes doigts|tes mains|ma main|ta main|(?:mon|ton|l')\s?autre mains?)(?![\wÀ-ÿ])/i.test(before) || /(?:^|\s)j'$/i.test(before), you = /(?:^|[^\wÀ-ÿ-])tu(?![\wÀ-ÿ])/i.test(before);
    if (/\?\s*$/.test(end)) return "ordre";
    if (/ant$/i.test((sent.slice(at).match(/^[^\s]+/) || [""])[0])) return "fait";
    if (subj) return "fait";
    if (you) return said ? "ordre" : "fait";
    return said || role === "user" ? "ordre" : "fait";
  }
  /** Découpe un message en phrases avec leur nature (parole ou narration). */
  function parts(t) { return clean(t).split(/(«[^»]*»?|\([^()]*\))/).filter((x) => x).flatMap((seg) => { const said = /^«/.test(seg), th = /^\(/.test(seg); return (seg.match(/[^.!?…\n]+[.!?…\n»)*\s]*/g) || [seg]).map((s) => ({ s, said, th })); }); }
  /** Gestes sur les vêtements trouvés dans une phrase. */
  function acts(sent, said, role) {
    const out = []; let m;
    const push = (kind, det, obj, md, at, len) => { const o = norm(obj.toLowerCase()), w = owner(det, obj.toLowerCase(), role); if (md) out.push({ o, w, st: kind, md, at, len }); };
    const a = new RegExp(ACT.source, "gi"); while ((m = a.exec(sent))) if (!(m[1] && /le bouton/i.test(m[4]) && /^(?:chemis|gilet|robe|cardigan|veste|blouse)/i.test(m[6]))) push(m[1] ? "ouvert" : m[2] ? "baissé" : "retiré", m[5], m[6], mode(sent, m.index, said, role), m.index, m[0].length);
    const pr = new RegExp(B + "(?:je |j')(?:saisis|prends|attrape|agrippe|empoigne|tire(?: sur)?)\\s+(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,40}?(?:je |et |puis )(?:la|le|les|l')\\s?(fai[st] (?:glisser|descendre|tomber)|retir\\w*|enl[eè]v\\w*|baiss\\w*|descend\\w*|ôt\\w*|arrach\\w*|défai\\w*|ouvr\\w*)", "gi");
    while ((m = pr.exec(sent))) push(/^(?:défai|ouvr)/i.test(m[3]) ? "ouvert" : /^(?:baiss|descend|fai)/i.test(m[3]) ? "baissé" : "retiré", m[1], m[2], mode(sent, m.index + 3, said, role), m.index, -m[0].length); // longueur négative : geste en deux propositions
    // « ma main sous ton tee-shirt et je le fais glisser par-dessus ta tête » : le vêtement repris par « le / la »
    const p2 = new RegExp(B + "(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,30}?(?:je |et |puis |pour )(?:je )?(la |le |les |l')(fai[st] (?:glisser|passer|tomber)|faire (?:glisser|passer|tomber)|pass\\w*|retir\\w*|enl[eè]v\\w*|ôt\\w*|arrach\\w*)([^.!?]*)", "gi");
    while ((m = p2.exec(sent))) { const o = norm(m[2].toLowerCase()), d = m[3].trim().toLowerCase(), off = /par-dessus|au sol|sur le sol|par terre|à (?:mes|tes) pieds|tomb/i.test(m[4] + m[5]); if (d === "les" ? !PLUR.test(o) : d !== "l'" && (d === "la") !== FEM.test(o)) continue; if (/^(?:fai|pass)/i.test(m[4]) && !off) continue; push("retiré", m[1], m[2], mode(sent, m.index + m[0].length - m[4].length - m[5].length, said, role), m.index, -m[0].length); }
    // « … les bretelles de ton haut et le faisant descendre sur tes hanches »
    const p4 = new RegExp(B + "(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,30}?(?:et |en |, ?| )(?:le|la|les|l') ?(faisant (?:descendre|glisser|tomber)|baissant|descendant|retirant|enlevant)([^.!?]*)", "gi");
    while ((m = p4.exec(sent))) push(/retir|enlev|tomb/i.test(m[3]) || /au sol|par terre|à (?:mes|tes|vos) pieds/i.test(m[4]) ? "retiré" : "baissé", m[1], m[2], "fait", m.index, m[0].length);
    // « Je glisse ma main dans ton boxer et le fais glisser le long de tes cuisses jusqu'à tes chevilles »
    const p5 = new RegExp(B + "(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,30}?(?:je |et |puis )(?:je )?(?:le|la|les) (?:fais|laisse) (?:glisser|descendre|tomber)[^.!?]{0,60}?(chevilles|genoux|cuisses|jambes|hanches|bras|mollets)" + E + "([^.!?]*)", "gi");
    while ((m = p5.exec(sent))) push(/cheville|mollet/i.test(m[3] + m[4]) ? "retiré" : "baissé", m[1], m[2], mode(sent, m.index + m[0].length - 1, said, role), m.index, m[0].length);
    // « Je pousse ton pantalon jusqu'à tes chevilles », « le descendant sur mes cuisses avec mon boxer »
    const p7 = new RegExp(B + "(?:pouss|repouss|tir|roul|fai[st] rouler)\\w*\\s+(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,30}?(?:jusqu'(?:à|aux)|sur|à|aux) (?:mes |tes |le |la )?(?:mi-)?(?:chevilles|genoux|cuisses|bas des)", "gi");
    while ((m = p7.exec(sent))) push("baissé", m[1], m[2], mode(sent, m.index, said, role), m.index, m[0].length);
    { const z = sent.match(new RegExp(B + "(?:baiss|descend|retir|enl[eè]v|ôt|gliss)\\w*[^.!?,]{0,40}? avec (ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E, "i")); if (z) push(/^(?:retir|enl|ôt)/i.test(z[0]) ? "retiré" : "baissé", z[1], z[2], mode(sent, z.index, said, role), z.index, z[0].length); }
    // « Je tire ma robe par-dessus mes épaules… jusqu'à tomber au sol »
    const p3 = new RegExp(B + "(?:tire|passe|soulève|remonte|fais passer)\\s+(ma|mon|mes|ta|ton|tes)\\s+(" + OBJ + ")" + E + "[^.!?]{0,90}?(?:par-dessus (?:ma|ta|mes|tes)|au sol|par terre|à (?:mes|tes) pieds)", "gi");
    while ((m = p3.exec(sent))) push("retiré", m[1], m[2], mode(sent, m.index, said, role), m.index, m[0].length);
    // « pour que tu puisses glisser ma jupe sur mes cuisses, et je laisse tomber le tissu au sol »
    const p6 = new RegExp(B + "(?:glisser|glisse|passer|descendre)\\s+(ma|mon)\\s+(" + OBJ + ")" + E + "[^.!?]{0,60}?(?:laisse|fais) tomber (?:le tissu|l'étoffe)", "gi");
    if (role !== "user") while ((m = p6.exec(sent))) push("retiré", m[1], m[2], "fait", m.index, m[0].length);
    const s = new RegExp(STATE.source, "gi"); while ((m = s.exec(sent))) if (!NEG.test(sent.slice(0, m.index)) && !/\?\s*$/.test(sent.trim())) push(/^(?:défai|ouver|détach|débout|dégraf|cède|s'ouvre)/i.test(m[3]) ? "ouvert" : /^(?:baiss|descend)/i.test(m[3]) ? "baissé" : "retiré", m[1], m[2], "fait", m.index, m[0].length);
    // « je retire lentement ton pantalon et ta culotte », « je retire mon pantalon et mon boxer » : tous les vêtements de la liste
    out.slice().forEach((x) => { if (x.len < 0) return; let k = sent.slice(x.at + x.len); const more = new RegExp("^\\s*(?:,|et|puis|, et|ainsi que|avec|en même temps que)\\s*(ma|mon|mes|ta|ton|tes)\\s+(?:petite?s?\\s+)?(" + OBJ + ")" + E, "i"); for (let z, n = 0; n < 4 && (z = k.match(more)); n++) { push(x.st, z[1], z[2], x.md, x.at, z[0].length); k = k.slice(z[0].length); } });
    // « Je fais descendre mon chemisier le long de mes bras jusqu'à le laisser tomber à mes pieds » : il est retiré, pas baissé
    out.forEach((x) => { if (x.st === "baissé" && /(?:tomb\w*|gliss\w*)[^.!?]{0,14}(?:au sol|par terre|aux pieds|à (?:mes|tes|vos|nos) pieds)|par-dessus (?:ma|ta) tête/i.test(sent.slice(x.at))) x.st = "retiré"; });
    // « J'ôte mon soutien-gorge et le laisse glisser le long de mes bras, pour le déposer sur le fauteuil » : retiré aussi
    out.forEach((x) => { if (x.st === "baissé" && /(?<![\wÀ-ÿ])(?:le |la |les )(?:dépos|pos|jet|lanc|abandonn)[a-zà-ÿ]* (?:sur|au|à|par|dans|derrière)(?![\wÀ-ÿ])/i.test(sent.slice(x.at))) x.st = "retiré"; });
    return out;
  }
  // Le joueur écrit souvent sans accents (« deboutonne mon pantalon », « j'enleve ») : le geste n'était pas suivi
  const accents = (t) => t.replace(/(?<=(?:retir|enl[eè]v|[oô]t|baiss|défai|débouton|deboutonn|ouvr)[a-zà-ÿ]*) (?:désormais|maintenant|ensuite|enfin|alors|aussi|également|à mon tour)(?= (?:mon|ma|mes|ton|ta|tes) )/gi, "").replace(/(?<![\wÀ-ÿ])([Dd])e(bouton|graf|tach|fai|zipp|bouc|nou|sserr)(?=[a-zà-ÿ])/g, "$1é$2").replace(/(?<![\wÀ-ÿ])([Ee])nleve/g, "$1nlève").replace(/déssé?rr/g, "desserr").replace(/(?<![\wÀ-ÿ])soutien gorge/gi, "soutien-gorge");
  const CONSENT = /(?<![\wÀ-ÿ])(?:voilà|c'est fait|je le fais|ok|oui|d'accord|comme tu veux|avec plaisir|je m'exécute|j'obéis|je t'obéis|tout de suite)(?![\wÀ-ÿ])/i;
  /** Registre à jour : { fait: {"lui|ceinture": {st, i}}, demande: {"lui|ceinture": {n, i}} }. */
  function register(messages) {
    const R = { fait: {}, demande: {} }; Object.defineProperty(R, "vu", { value: {} }); // vêtements du haut déjà nommés
    const SEE = new RegExp(B + "(mon|ma|ton|ta)\\s+(" + TOPS.join("|") + ")" + E, "gi"), list = (Array.isArray(messages) ? messages : []).filter(talk).slice(-80);
    list.forEach((m, i) => {
      const t = m.role === "user" ? accents(clean(m.content)) : clean(m.content); if (!t) return;
      // Se rhabiller, ou nouvelle journée : on repart de zéro
      if (/(?<![\wÀ-ÿ])(?:(?:se|me|te|nous) rhabill\w*|on se rhabille|rhabillée?s?|le lendemain|le jour suivant|plus tard dans la (?:journée|soirée)|quelques jours)(?![\wÀ-ÿ])/i.test(t)) { R.fait = {}; R.demande = {}; }
      // Demande acceptée sans être décrite (« ok », « voilà ») : elle est faite
      if (m.role === "user" && CONSENT.test(t) && !/(?<![\wÀ-ÿ])(?:non|pas|attends)(?![\wÀ-ÿ])/i.test(t)) Object.keys(R.demande).forEach((k) => { if (k.indexOf("lui|") === 0 && R.demande[k].i === i - 1 && R.demande[k].by === "assistant") put(R, k, R.demande[k].st, i); });
      { let z; SEE.lastIndex = 0; while ((z = SEE.exec(t))) R.vu[owner(z[1], z[2].toLowerCase(), m.role) + "|" + norm(z[2].toLowerCase())] = 1; }
      // Il écrit « ma main sous ta jupe » : elle la porte encore, c'est lui qui a raison
      if (m.role === "user") { let z; const on = new RegExp(B + "(?:sous|dans|à travers|soul[eè]v\\w*|rel[eè]v\\w*|remont\\w*|retrouss\\w*)\\s+(?:ta|ton)\\s+(" + OBJ + ")" + E, "gi"); while ((z = on.exec(t))) { const k = "elle|" + norm(z[1].toLowerCase()); if (R.fait[k] && R.fait[k].st === "retiré") delete R.fait[k]; } }
      parts(t).forEach((p) => {
        if (p.th) return;
        let b; const bk = new RegExp(BACK.source, "gi"); while ((b = bk.exec(p.s))) { const w = owner(b[1], b[2].toLowerCase(), m.role) || (m.role === "user" ? "lui" : "elle"); delete R.fait[w + "|" + norm(b[2].toLowerCase())]; }
        acts(p.s, p.said, m.role).forEach((x) => {
          // « ton haut » : le chemisier ou le pull déjà connu, pas un vêtement de plus
          if (x.o === "haut" || x.o === "top") { const real = TOPS.find((o) => R.vu[x.w + "|" + o]); if (real) x.o = real; } else if (x.w && TOPS.includes(x.o) && x.md === "fait") { const g = R.fait[x.w + "|haut"]; if (g) { delete R.fait[x.w + "|haut"]; put(R, x.w + "|" + x.o, g.st, g.i); } }
          const k = x.w + "|" + x.o; if (!x.w) return;
          if (x.md === "fait") put(R, k, x.st, i);
          else if (x.md === "ordre" && !(R.fait[k] && RANK[x.st] <= RANK[R.fait[k].st])) { const d = R.demande[k]; R.demande[k] = { n: d && i - d.i <= 8 ? d.n + (d.i === i ? 0 : 1) : 1, i, by: m.role, st: x.st }; }
        });
      });
    });
    R.n = list.length;
    return R;
  }
  function put(R, k, st, i) {
    const c = R.fait[k]; if (!c || RANK[st] >= RANK[c.st]) R.fait[k] = { st, i };
    delete R.demande[k];
    if (k === "lui|pantalon" && st !== "ouvert") ["lui|ceinture", "lui|braguette"].forEach((x) => { if (!R.fait[x]) R.fait[x] = { st: "ouvert", i }; });
    if (k === "lui|braguette" && !R.fait["lui|pantalon"]) R.fait["lui|pantalon"] = { st: "ouvert", i };
  }
  const FEM = /^(?:ceinture|braguette|chemise|veste|cravate|robe|jupe|culotte|nuisette|serviette)$/, PLUR = /^(?:chaussures|chaussettes|collants|bas|talons)$/;
  const word = (o, st) => { const f = FEM.test(o), p = PLUR.test(o), base = st === "ouvert" ? (o === "ceinture" ? "défait" : "ouvert") : st; return base + (f || /^chauss/.test(o) ? "e" : "") + (p ? "s" : ""); };
  const his = (o, w) => (w === "lui" ? (PLUR.test(o) ? "ses " : FEM.test(o) ? "sa " : "son ") : (PLUR.test(o) ? "tes " : FEM.test(o) ? "ta " : "ton ")) + o;
  /** Rappel pour la consigne : ce qui est déjà fait, ce qu'elle a déjà demandé, gestes usés. */
  function registerNote(messages) {
    const R = register(messages), f = Object.keys(R.fait).map((k) => { const [w, o] = k.split("|"); return his(o, w) + " " + word(o, R.fait[k].st); });
    const d = Object.keys(R.demande).filter((k) => R.demande[k].by === "assistant" && R.n - R.demande[k].i <= 6).map((k) => { const [w, o] = k.split("|"); return his(o, w); });
    const u = usedGestures(messages);
    return (f.length ? "DÉJÀ FAIT, acquis pour la suite (ne le refais pas, ne le redemande pas, n'en reparle pas comme d'une nouveauté) : " + f.join(", ") + ". " : "") +
      (d.length ? "Tu as DÉJÀ demandé de retirer ou défaire : " + d.join(", ") + " ; ne redonne pas cet ordre, fais-le toi-même ou passe à autre chose. " : "") +
      (u.length ? "Gestes déjà employés plusieurs fois, choisis-en d'autres : " + u.join(", ") + ". " : "");
  }

  // Gestes usés : même geste de scène répété d'une réponse à l'autre
  const TICS = [
    ["main dans sa nuque", /(?:main|mains|doigts)[^.!?«»*]{0,25}(?:dans|derrière|sur|autour de) (?:ta|la) nuque/i], ["mains sur ses épaules", /(?:mains?|doigts)[^.!?«»*]{0,20}sur tes épaules/i],
    ["poignet saisi", /(?:saisis|prends|attrape|agrippe|guide)[^.!?«»*]{0,15}(?:ton|tes) poignets?/i], ["sourire en coin", /sourire en coin/i], ["regard planté dans le sien", /(?:regard|yeux)[^.!?«»*]{0,20}(?:dans (?:le tien|les tiens)|droit dans)/i],
    ["tête penchée ou basculée", /(?:penche|bascule|incline)[^.!?«»*]{0,15}(?:la|ma) tête/i], ["lèvre mordue", /mord\w*[^.!?«»*]{0,12}(?:la|ma) lèvre/i], ["murmure à l'oreille", /(?:murmur|chuchot|souffl)\w*[^.!?«»*]{0,20}(?:à|contre|au creux de) (?:ton|l')\s?oreille/i],
    ["baiser dans le cou", /(?:baiser|lèvres|embrasse)[^.!?«»*]{0,25}(?:dans|sur|vers|contre) ton cou/i], ["bassin collé au sien", /(?:bassin|hanches)[^.!?«»*]{0,20}(?:contre|au) (?:le tien|tien|toi|ta main)/i], ["front contre le sien", /front contre le tien/i], ["mèche replacée", /mèche[^.!?«»*]{0,25}(?:oreille|visage)/i],
    ["main sur son torse", /(?:mains?|paumes?|doigts)[^.!?«»*]{0,20}sur (?:ton|le) torse/i], ["souffle coupé ou retenu", /(?:retiens (?:mon|ma) (?:souffle|respiration)|souffle (?:se )?coup|respiration s'accélère)/i]];
  const hers = (messages, n) => (Array.isArray(messages) ? messages : []).filter((m) => m && m.role === "assistant").slice(-n).map((m) => clean(m.content).replace(/«[^»]*»/g, " "));
  function usedGestures(messages) { const l = hers(messages, 6); return TICS.filter(([, re]) => l.filter((t) => re.test(t)).length >= 2).map((x) => x[0]).slice(0, 5); }

  // ---------- Correction locale de la réponse ----------
  const words = (t) => (String(t).match(/[A-Za-zÀ-ÿ]{2,}/g) || []).length;
  const cap = (t) => t.replace(/^([\s*«(]*)([a-zà-ÿ])/, (m, a, b) => a + b.toUpperCase());
  const DEP = /^(?:une? (?:à|par|après) une?|l'une? après l'autre|jusqu'(?:à|au)|lentement|doucement|en [a-zà-ÿ]+ant|sans |d'(?:un|une) (?:geste|main|coup|mouvement)|découvrant|dévoilant|révélant|laissant|libérant|complètement|entièrement)(?![\wÀ-ÿ])/i;
  const LINKED = /^(?:le |la |un |d'un )?(?:métal|cuir|boucle|cliquetis|clic|tissu qui tombe|zip|bruit)/i;
  /** Infinitif → « je » (glisser → glisse, libérer → libère). */
  const toJe = (v) => (/^(?:[a-zà-ÿ]+)er$/.test(v) ? v.replace(/er$/, "e").replace(/é([bcdfglmnprstv]{1,2}e)$/, "è$1") : "");
  /** Retire d'une phrase la proposition contenant le geste ; le reste de la phrase est gardé et recollé proprement. */
  function dropClause(sent0, at, said) {
    const ws = (sent0.match(/\s*$/) || [""])[0], sent = sent0.slice(0, sent0.length - ws.length), r = clause(sent, at, said).replace(/\s+$/, "");
    return r ? r + ws : ws.indexOf("\n") >= 0 ? "\n" : "";
  }
  function clause(sent, at, said) {
    const bits = sent.split(/(\s*,\s*(?:puis\s+|et\s+)?|\s+et\s+|\s+puis\s+|\s+avant de\s+|\s+pour\s+(?=[a-zà-ÿ]+er\b))/), segs = [];
    for (let i = 0; i < bits.length; i += 2) segs.push({ t: bits[i], j: bits[i - 1] || "" });
    let pos = 0, hit = -1; segs.forEach((g, k) => { pos += g.j.length; if (hit < 0 && at >= pos && at < pos + g.t.length) hit = k; pos += g.t.length; });
    if (hit < 0) return "";
    let n = 1; while (segs[hit + n] && LINKED.test(segs[hit + n].t.trim())) n++;
    // « je défais les boutons de ta chemise, un à un, jusqu'à ce qu'elle soit ouverte » : il restait « Je me lève, un à un, jusqu'à ce qu'elle soit ouverte »
    if (!said) while (segs[hit + n] && !/pour|avant de|puis|et/.test(segs[hit + n].j) && DEP.test(segs[hit + n].t.trim())) n++;
    // Parole : le prénom ou le mot doux qui suivait l'ordre part avec lui (« Défais ta ceinture, David, … »)
    if (said) while (segs[hit + n] && /^\s*(?:[A-ZÀ-Ý][a-zà-ÿ-]+|mon (?:cœur|chéri|amour|grand|beau)|chéri|vite|allez|maintenant|s'il te plaît)\s*$/.test(segs[hit + n].t)) n++;
    const lead = (sent.match(/^[\s*«(]*/) || [""])[0], tail = (sent.match(/[\s.!?…»)*]*$/) || [""])[0];
    const next = segs[hit + n], prev = segs.slice(0, hit), rest = segs.slice(hit + n);
    if (next) {
      let t = next.t.replace(/^[\s*]+/, "");
      const inf = /avant de|pour/.test(next.j) ? (t.match(/^((?:te |me |t'|m'|la |le |les )?)([a-zà-ÿ]+er)(?![\wÀ-ÿ])/i) || null) : null;
      if (inf) { const v = toJe(inf[2].toLowerCase()); if (!v) return ""; t = "je " + inf[1] + v + t.slice(inf[0].length); }
      else if (/avant de/.test(next.j)) return "";
      else if (!said && !/^(?:j'|l'|(?:je|tu|elle|il|on|nos|ma|mon|mes|ta|ton|tes|le|la|les|un|une|ce|ça|sans|avec|dans|contre|sur|toute?|encore|plus|lentement|doucement)(?![a-zà-ÿ]))/i.test(t) && !/^[a-zà-ÿ]+ant(?![\wÀ-ÿ])/i.test(t)) t = "je " + t;
      if (/^je (?=[aeiouyhéèêâî])/i.test(t)) t = t.replace(/^je /i, "j'");
      rest[0] = { t, j: next.j };
    }
    const kept = prev.concat(rest); if (!kept.length) return "";
    let out = kept.map((g, k) => (k ? (/avant de|pour/.test(g.j) ? " et " : g.j) : "") + g.t).join("");
    if (!prev.length) out = lead + cap(out.replace(/^[\s*«(]+/, ""));
    out = out.replace(/[\s,]+$/, "");
    if (!/[.!?…»)*]\s*$/.test(out)) out += tail.trimStart() || ".";
    return words(out) >= 3 ? out : "";
  }
  /** Réponse sans les gestes déjà faits, les ordres déjà donnés ni les gestes de scène usés. Rien n'est regénéré. */
  function fixReply(reply, messages) {
    const src = String(reply || "").replace(/[’‘ʼ]/g, "'"); if (!src.trim()) return reply;
    const R = register(messages), l6 = hers(messages, 6), l2 = l6.slice(-2);
    const usual = TICS.filter(([, re]) => l6.filter((t) => re.test(t)).length >= 2 || l2.length === 2 && re.test(l2[1]) && re.test(l2[0]));
    const total = words(src); let gone = 0, hit = false;
    const doneNow = {}, askedNow = {};
    const out = src.split(/(«[^»]*»?|\([^()]*\))/).map((seg) => {
      if (!seg || /^\(/.test(seg)) return seg;
      const said = /^«/.test(seg), open = said ? "«" : "", body = said ? seg.replace(/^«/, "").replace(/»$/, "") : seg, close = said && /»$/.test(seg) ? "»" : "";
      const ss = body.match(/[^.!?…\n]+[.!?…]*[*\s]*|\n+|[.!?…*\s]+/g) || [body];
      const kept = ss.map((s) => {
        let t = s;
        for (let g = 0; g < 3; g++) {
          const bad = acts(t, said, "assistant").find((x) => {
            const k = x.w + "|" + x.o, f = R.fait[k], d = R.demande[k];
            if (/(?<![\wÀ-ÿ])(?:déjà|toujours|encore)(?![\wÀ-ÿ])/i.test(t) && x.md === "fait" && f) return false; // « ta ceinture déjà défaite » : simple rappel
            if (f && RANK[x.st] <= RANK[f.st]) return true;
            if (doneNow[k] && RANK[x.st] <= RANK[doneNow[k]]) return true;
            return x.md === "ordre" && ((d && d.by === "assistant" && R.n - d.i <= 6) || askedNow[k]);
          });
          if (!bad) break;
          let n = dropClause(t, bad.at, said);
          if (bad.len < 0) { const end = bad.at - bad.len, k = t.slice(end).search(/(?:,\s*|\s+et\s+|\s+puis\s+)(?=(?:je |j'))/), L0 = t.slice(0, bad.at).replace(/(?:[,\s]|(?<![\wÀ-ÿ])(?:et|puis))+$/, ""), R0 = k < 0 ? "" : t.slice(end + k).replace(/^(?:[,\s]|(?:et|puis)\s)+/, ""), tl = (t.match(/[.!?…*]*\s*$/) || [""])[0]; n = words(L0) ? (R0 ? L0 + " et " + R0 : L0 + tl) : R0 ? cap(R0) : /\n/.test(tl) ? "\n" : ""; }
          gone += words(t) - words(n); hit = true;
          if (total - gone < 8) { gone -= words(t) - words(n); break; }
          t = n; if (!t.trim()) break;
        }
        if (t.trim() && !said) for (const [, re] of usual) {
          const m = re.exec(t); if (!m) continue;
          const n = dropClause(t, m.index), lost = words(t) - words(n);
          if (total - gone - lost < 25) continue;
          gone += lost; hit = true; t = n; if (!t.trim()) break;
        }
        acts(t, said, "assistant").forEach((x) => { const k = x.w + "|" + x.o; if (x.md === "fait") doneNow[k] = x.st; else if (x.md === "ordre") askedNow[k] = 1; });
        return t;
      }).join("");
      if (said) { const b = kept.replace(/\s+/g, " ").trim(); return words(b) ? open + " " + b + " " + (close || "»") : ""; }
      return kept;
    }).join("");
    if (!hit) return reply;
    // Astérisques orphelins et lignes vides laissés par une coupe
    const lines = out.split(/\n/).map((ln) => { let x = ln.replace(/\*\s*\*/g, " ").replace(/[ \t]+/g, " ").trim(); if ((x.match(/\*/g) || []).length % 2) x = /^\*/.test(x) ? x.replace(/\s*$/, "") + "*" : /\*$/.test(x) ? "*" + x : x.replace(/\*/g, ""); return x; }).filter((x) => words(x) || !x);
    const fin = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    return words(fin) >= 6 ? fin : reply;
  }

  window.leaLong = { OBJ, normObj: norm, stateWord: word, tag, resumeOf, norm, journal, block, recall, register, registerNote, usedGestures, fixReply, chapters, chapterTodo, saveChapter, okResume, dropClause, acts, BUDGET };
})();
