/*
 * Fil du récit : où chacun se trouve, ce qui vient d'être fait, les gestes et les sujets déjà usés.
 * Vaut pour toutes les scènes, surtout celles de tous les jours (entrer deux fois dans la même pièce, reposer une tasse
 * déjà posée, « je tire les manches du sweat sur mes poignets » à chaque réponse, remercier dix fois de suite).
 * Tout est relu dans les messages : aucun appel d'IA, aucun état à tenir.
 *
 *   state(messages)               → { room, his, goal, sit, held, ... }
 *   note(messages, opts)          → rappel court pour la consigne
 *   fix(reply, messages, opts)    → réponse corrigée sur place, jamais regénérée
 */
(function () {
  "use strict";
  const MAP = { à: "a", â: "a", ä: "a", é: "e", è: "e", ê: "e", ë: "e", î: "i", ï: "i", ô: "o", ö: "o", ù: "u", û: "u", ü: "u", ç: "c", "’": "'", "‘": "'", "ʼ": "'" };
  const fold = (t) => String(t || "").toLowerCase().replace(/[àâäéèêëîïôöùûüç’‘ʼ]/g, (c) => MAP[c]);
  const clean = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo pour toi|Note de jeu|Sens de son message|Qui est qui|POSITION|Déjà|Écris|Il ACCEPTE|ÉTAT)[\s\S]*$/i, "").replace(/[’‘ʼ]/g, "'").trim();
  const words = (t) => (String(t).match(/[A-Za-zÀ-ÿ]{2,}/g) || []).length;
  const talk = (m) => m && (m.role === "user" || m.role === "assistant") && clean(m.content);
  const cap = (t) => t.replace(/^([\s*«(]*)([a-zà-ÿ])/, (m, a, b) => a + b.toUpperCase());
  /** Narration seule, à la même longueur (paroles et pensées effacées). */
  const narr = (t) => String(t).replace(/«[^»]*»?/g, (x) => " ".repeat(x.length)).replace(/\([^()]*\)/g, (x) => " ".repeat(x.length));

  // ---------- 1. Lieux ----------
  const ROOM = "salon|sejour|cuisine|chambre|couloir|entree|salle de bains?|salle d'eau|bureau|terrasse|balcon|jardin|garage|cave|grenier|voiture|buanderie|dressing|vestiaire|reserve|ascenseur|hall";
  const RL = { sejour: "salon", "salle de bain": "salle de bains", "salle d'eau": "salle de bains" };
  const LABEL = { entree: "l'entrée", salon: "le salon", cuisine: "la cuisine", chambre: "la chambre", couloir: "le couloir", "salle de bains": "la salle de bains", bureau: "le bureau", terrasse: "la terrasse", balcon: "le balcon", jardin: "le jardin", garage: "le garage", cave: "la cave", grenier: "le grenier", voiture: "la voiture", buanderie: "la buanderie", dressing: "le dressing", vestiaire: "le vestiaire", reserve: "la réserve", ascenseur: "l'ascenseur", hall: "le hall" };
  const rn = (r) => RL[r] || r;
  const TO = "(?:dans|vers|jusqu'a|jusque dans|au|a la|a l'|le|la|l'|en direction d(?:e la|e l'|u))\\s*(?:sa |ta |ma |la |son |ton |mon |le |l'|leur )?";
  const MOVE = [
    ["in", new RegExp("(?:j'entre|je rentre|je penetre|je me glisse|je me faufile|je retourne|je regagne|je rejoins|je reviens|avant d'entrer|pour retourner|j'arrive)[^.!?,;]{0,18}?\\s" + TO + "(" + ROOM + "|piece)(?![a-z])")],
    ["to", new RegExp("(?:je me dirige|je m'avance|j'avance|je file|je vais|je marche|je pars|je monte|je descends|je traverse)[^.!?,;]{0,18}?\\s" + TO + "(" + ROOM + ")(?![a-z])")],
    ["out", new RegExp("(?:je sors|je ressors|je quitte|je m'eloigne)[^.!?,;]{0,10}?\\s(?:d(?:e la|e l'|u|e sa|e ta|e son|e ton) ?|la |le |l'|sa |ta )(" + ROOM + "|piece)(?![a-z])")],
    ["door", /(?:je pousse|j'ouvre)[^.!?,;]{0,25}(?:porte|pour entrer)|je (?:passe sur|passe|franchis) le seuil|j'entre enfin|j'entre(?= et|[.,])/],
    ["still", /je (?:reste|m'arrete|m'immobilise|me fige|patiente)[^.!?,;]{0,12} (?:sur le seuil|devant la porte|dans l'embrasure)/],
  ];
  const HIM = [["in", new RegExp("(?:je rentre|j'entre|je suis|je reste|je retourne|je reviens|je t'attends?|je m'installe|je vais|je file|je te rejoins)[^.!?,;]{0,22}?\\s(?:dans|au|a la|a l'|sur)\\s*(?:la |le |les |l'|ma |ta |mon )?(" + ROOM + ")s?(?![a-z])")]];
  // Il est revenu près d'elle
  const WITH = /(?:avant de |je )?te (?:rejoin(?:dre|s|t)|retrouv\w*)(?! (?:dans|au|a la))|je (?:viens |vais )?(?:m'|m )?(?:assoi\w*|assoir|asseoir|assied\w*|install\w*)[^.!?]{0,30}(?:canape|a cote|pres de toi|avec toi)|(?:a cote|pres|autour|derriere|devant|contre) (?:de )?toi|je cherche avec toi|(?:je|jee) (?:me )?(?:re|r)?approche/;
  const GO = new RegExp("(?:va|vas|aller|allez|viens|monte|descends|installe-toi|entre)[^.!?]{0,30}?\\s(?:dans|au|a la|a l')\\s*(?:la |le |les |l'|ma |ta |mon )?(" + ROOM + ")(?![a-z])", "g");
  const SIT = /je (?:m'(?:assois|assieds|installe|affale|allonge)|me (?:laisse (?:re)?tomber|rassois|rassieds|pose|cale|recroqueville|blottis))[^.!?]{0,30}(?:canape|sofa|fauteuil|chaise|tabouret|banquette|lit|coussin|cheminee|dossier|accoudoir)/;
  const UP = /je me (?:leve|releve|remets debout)(?! la| le| les| sur mes)/;
  const THING = "tasse|mug|verre|telephone|sac|manteau|serviette|livre|cles|assiette|bouteille|parapluie";
  const PUT = new RegExp("je (?:re)?(?:pose|depose|range)[^.!?,;]{0,12} (?:ma|mon|mes|la|le|les) (?:[a-z]+ )?(" + THING + ")(?![a-z])"), TAKE = new RegExp("(?:je (?:re)?(?:prends|saisis|recupere|ramasse|attrape)|j'(?:attrape|empoigne))[^.!?,;]{0,18} (?:ma|mon|mes|la|le|les|une|un) (?:[a-z]+ )?(" + THING + ")(?![a-z])");
  const all = (re, t) => { const r = new RegExp(re.source, "g"), o = []; let m; while ((m = r.exec(t))) { o.push(m); if (!m[0]) r.lastIndex++; } return o; };
  /** Mouvements d'un message, dans l'ordre. */
  function events(t, role) {
    const f = narr(fold(t)), out = [], add = (k, m, v, w) => out.push({ k, at: m.index, len: m[0].length, v, w: w || "" });
    if (role === "user") { HIM.forEach(([k, re]) => all(re, f).forEach((m) => add("his", m, rn(m[1])))); all(WITH, f).forEach((m) => add("with", m)); all(GO, fold(t)).forEach((m) => add("goal", m, rn(m[1]))); return out.sort((a, b) => a.at - b.at); }
    MOVE.forEach(([k, re]) => all(re, f).forEach((m) => add(k, m, m[1] ? rn(m[1]) : "", / ta [a-z]+$/.test(m[0]) ? "toi" : / ma [a-z]+$/.test(m[0]) ? "moi" : "")));
    all(/je (?:rejoins|regagne|retourne (?:sur|vers|pres du)|reviens (?:sur|vers|pres du))[^.!?,;]{0,8} (?:canape|cheminee|feu)/, f).forEach((m) => add("sofa", m));
    all(SIT, f).forEach((m) => { if (/canape|sofa|cheminee/.test(m[0])) add("sofa", m, "assise"); add("sit", m); }); all(UP, f).forEach((m) => add("up", m));
    all(PUT, f).forEach((m) => add("put", m, m[1])); all(TAKE, f).forEach((m) => add("take", m, m[1]));
    return out.sort((a, b) => a.at - b.at);
  }
  const NEW = () => ({ room: "", inside: false, goal: "", who: "", his: "", hisAge: 0, salon: false, sit: null, held: {} });
  function apply(s, e) {
    if (e.k === "his") { s.his = e.v; s.hisAge = 0; return; }
    if (e.k === "with") { s.his = ""; return; }
    if (e.k === "goal") { s.goal = e.v; return; }
    if (e.k === "in") { if (e.v !== "piece") { s.room = e.v; s.who = e.w; } else if (s.goal && s.goal !== s.room) { s.room = s.goal; s.who = ""; } s.inside = true; s.sit = false; }
    else if (e.k === "to") { if (e.v !== "couloir") s.goal = e.v; s.room = e.v; s.inside = false; s.sit = false; }
    else if (e.k === "sofa") { s.room = s.salon ? "salon" : ""; s.inside = !!s.room; if (!e.v) s.sit = false; }
    else if (e.k === "out") { s.room = "couloir"; s.inside = false; s.sit = false; }
    else if (e.k === "door") { if (s.goal && s.goal !== "couloir") { if (s.room !== s.goal) s.who = ""; s.room = s.goal; s.inside = true; s.sit = false; } }
    else if (e.k === "sit") s.sit = true;
    else if (e.k === "up") s.sit = false;
    else if (e.k === "put") s.held[e.v] = "posé";
    else if (e.k === "take") s.held[e.v] = "pris";
  }
  function state(messages) {
    const s = NEW();
    (Array.isArray(messages) ? messages : []).filter(talk).slice(-30).forEach((m) => {
      const t = clean(m.content);
      if (/(?<![a-z])(?:le lendemain|quelques jours|plus tard dans la (?:soiree|journee))(?![a-z])/.test(fold(t))) Object.assign(s, NEW());
      // Une pièce évoquée comme but (« aller dans la chambre de ta fille ») sert à comprendre « je pousse la porte »
      if (/(?<![a-z])salon/.test(fold(t))) s.salon = true;
      if (m.role === "user") s.hisAge++;
      if (m.role === "assistant") { const g = [...all(GO, fold(t))].pop(); if (g) s.goal = rn(g[1]); }
      events(t, m.role).forEach((e) => apply(s, e));
    });
    return s;
  }

  // ---------- 2. Gestes ----------
  const NOUNS = [["feu", "feu|flammes?|cheminee|braises?|atre|foyer"], ["canapé", "canape|dossier|coussins?|sofa|fauteuil|accoudoir"], ["manches", "manches?|poignets?"], ["cheveux", "cheveux|meches?|boucles?"], ["tasse", "tasse|mug|chocolat|cafe|the"], ["verre", "verre|vin"], ["porte", "porte|seuil|poignee"],
    ["genoux", "genoux|jambes?|pieds"], ["épaules", "epaules?"], ["yeux", "yeux|regard|paupieres?"], ["lèvre", "levres?"], ["mains", "mains?|doigts|paumes?"], ["tête", "tete|menton|visage"], ["bras", "bras"], ["sourire", "sourire|rire"], ["souffle", "souffle|respiration|soupir"]];
  const VERBS = [["regarder", "regard\\w*|fix\\w*|observ\\w*|contempl\\w*|detourn\\w*|suis des yeux|glisse un regard|jette un (?:oeil|regard)|scrut\\w*"], ["s'installer", "m'assois|m'assieds|m'install\\w*|me cale|m'appuie|m'adosse|m'enfonc\\w*|me recroquevill\\w*|recroquevillee|me blottis|me laisse (?:re)?tomber|assise|calee|adossee|enfoncee|blottie"],
    ["tirer", "tir(?:e|ai|ant)|serr(?:e|ai|ant)|resserr\\w*|remont\\w*|rajust\\w*|ramen\\w*|triture|tripot\\w*"], ["passer", "pass(?:e|ant)|gliss(?:e|ant)|replac\\w*|remet\\w*|secoue"], ["croiser", "crois\\w*|repli\\w*"], ["pencher", "pench\\w*|inclin\\w*|hoch\\w*|baiss\\w*|relev\\w*|lev\\w*"], ["esquisser", "esquiss\\w*|laisse echapper un (?:petit |leger )?(?:rire|sourire)|etouffe un (?:petit )?rire|souri\\w*"], ["retenir", "retien\\w*|coupe|bloqu\\w*"]];
  const nounOf = (c) => { let k = "", at = -1; NOUNS.forEach(([n, re]) => { all(new RegExp("(?<![a-z])(?:" + re + ")(?![a-z])"), c).forEach((m) => { if (n !== "yeux" || at < 0) { if (m.index > at || k === "yeux") { k = n; at = m.index; } } }); }); return k; };
  /** Clé d'un geste : famille de verbe + objet (« je me cale contre le dossier » = « je m'enfonce dans le canapé »). */
  function key(clause) {
    const c = fold(clause), v = VERBS.find(([, re]) => new RegExp("(?<![a-z])(?:" + re + ")(?![a-z])").test(c)); if (!v) return "";
    const list = NOUNS.filter(([, re]) => new RegExp("(?<![a-z])(?:" + re + ")(?![a-z])").test(c)).map((x) => x[0]);
    if (!list.length) return v[0] === "esquisser" ? "esquisser|sourire" : "";
    // Ce que l'on regarde compte, pas les yeux ; on s'installe quelque part, pas avec ses pieds ; on tire ses manches
    const n = v[0] === "regarder" ? (list.find((x) => x === "feu" || x === "porte" || x === "tasse") || "") : v[0] === "s'installer" ? (list.includes("canapé") ? "canapé" : "") : list.includes("manches") ? "manches" : list[0];
    // Seulement les gestes de scène connus : une caresse n'est pas « la même » parce qu'elle se fait aussi avec la main
    const k = n ? v[0] + "|" + n : "";
    return NAMES[k] && !(n === "cheveux" && /(?<![a-z])tes cheveux/.test(c)) && !(/^(?:genoux|bras|manches|épaules|tête)$/.test(n) && /(?<![a-z])(?:tes|ta|ton) (?:genoux|jambes?|bras|poignets?|epaules?|tete|menton|visage)/.test(c)) ? k : "";
  }
  const pieces = (t) => narr(t).replace(/\*/g, " ").split(/[.!?…\n;]+/).flatMap((s) => s.split(/,\s*|\s+et\s+(?=je |j'|m')|\s+puis\s+|\s+(?=en [a-zà-ÿ]+ant )/)).map((x) => x.trim()).filter(Boolean);
  const NAMES = { "regarder|feu": "regarder le feu", "s'installer|canapé": "te caler contre le canapé", "tirer|manches": "tirer tes manches", "croiser|genoux": "replier tes jambes", "croiser|bras": "croiser les bras", "passer|cheveux": "toucher tes cheveux", "pencher|tête": "hocher ou baisser la tête", "pencher|yeux": "baisser ou relever les yeux", "esquisser|sourire": "petit sourire ou petit rire", "regarder|porte": "regarder la porte", "tirer|épaules": "resserrer quelque chose sur tes épaules", "retenir|souffle": "souffle retenu", "regarder|tasse": "regarder ta tasse", "tirer|genoux": "ramener tes jambes" };
  const hers = (messages, n) => (Array.isArray(messages) ? messages : []).filter((m) => m && m.role === "assistant" && clean(m.content)).slice(-n).map((m) => clean(m.content));
  const usedKeys = (l) => l.map((t) => new Set(pieces(t).map(key).filter(Boolean)));
  // Compléments accrochés à la fin d'une phrase : « un peu moins figée qu'au début », « sans rien ajouter »
  const WEAK = new Set("encore peu plus moins toujours tres trop bien tout toute legerement doucement lentement comme avec sans dans pour contre mes mon les des une qui que avant deja vers entre autre".split(" "));
  const core = (seg) => fold(seg).split(/[^a-z]+/).filter((w) => w.length > 2 && !WEAK.has(w)).map((w) => w.slice(0, 6));
  const same = (a, b) => { if (!a.length || !b.length) return false; const n = a.filter((x) => b.includes(x)).length; return n / Math.max(a.length, b.length) >= 0.75; };

  // ---------- 3. Sujets ----------
  const TOPICS = [["les remerciements", /(?<![a-z])merci(?![a-z])|c'est (?:vraiment |tres |trop )?(?:gentil|sympa|adorable)|tu es (?:vraiment |trop |si |tres |plus )?(?:gentil|doux|attentionne)/, /(?<![a-z])(?:tiens|tien|voila|je te|je vais te|te tend\w*|donn\w*|apport\w*|sers|prends|cadeau|offr\w*)(?![a-z])/],
    ["« il ne demande rien en échange »", /(?:sans|rien) (?:rien )?(?:exiger|demander|attendre)|(?:n'as|n'a) (?:meme )?(?:pas |rien )(?:demande|exige)|ne demandes? rien|n'exiges? rien|rien en (?:echange|retour)|attendu un remerciement/, /(?:demand|echange|exig|retour)/],
    ["« je ne veux pas déranger »", /(?:pas|plus) (?:trop )?(?:te )?derang|pas (?:tout )?tremper chez toi|pas oblige de|je ne veux pas (?:trop )?(?:fouiller|abuser|m'imposer)/, /(?:derang|imposer|abuser|fouill)/],
    ["ta gêne ou ton malaise", /(?<![a-z])(?:genee?|mal a l'aise|ridicule|figee|crispee)(?![a-z])/, /(?:gene|aise|ridicule|stress)/],
    ["« je vais mieux, je suis au chaud »", /(?:ca va|je vais|bien) (?:deja |un peu )?mieux|je ne tremble plus|le feu fait son effet/, /(?:mieux|froid|chaud|trembl)/]];
  const worn = (messages, n, min) => { const l = hers(messages, n).map(fold); return TOPICS.filter(([, re]) => l.filter((t) => re.test(t)).length >= min); };

  // ---------- 4. Pistes ----------
  const STOP = new Set("avec dans pour cette mais plus tout tous toute toutes comme quand alors encore aussi meme elle elles nous vous leur leurs notre votre etre avoir fait faire suis sont etait peux veux sais dire juste vraiment puis apres avant moins entre sans chez vers sous depuis pendant toujours jamais rien quelque chose ainsi donc parce cela cette petit petite".split(" "));
  const stems = (t) => fold(t).split(/[^a-z]+/).filter((w) => w.length >= 5 && !STOP.has(w)).map((w) => w.slice(0, 6));
  const HOOK = /(?:telephone|batterie|orage|pluie|appel|messag|prevenir|promis|promesse|secret|demain|ce soir|travail|examen|etude|projet|voyage|famille|mere|pere|frere|soeur|fille|fils|mari|ex(?![a-z])|patron|peur|reve|envie de|jamais dit|avou|menti|dispute|probleme|clef|cles|rendez-vous|anniversaire|musique|livre|film|cuisin)/;
  /** Éléments de l'histoire dont on n'a plus parlé depuis plusieurs messages. */
  function hooks(messages, scenario) {
    const list = (Array.isArray(messages) ? messages : []).filter(talk), recent = new Set(stems(list.slice(-8).map((m) => clean(m.content)).join(" ")));
    const src = list.slice(0, -8).filter((m) => m.role === "assistant").map((m) => clean(m.content)).concat(String(scenario || "").replace(/[*#🏠📖💬🔗]/gu, " "));
    const out = [];
    src.forEach((t) => { (t.replace(/[«»*()]/g, " ").replace(/\s+/g, " ").match(/[^.!?…]+[.!?…]*/g) || []).forEach((x) => {
      const w = stems(x); if (w.length < 2 || x.length > 170 || /^\s*(?:tu|elle ouvre|l'histoire commence)(?![\wÀ-ÿ])/i.test(x) || !HOOK.test(fold(x)) || /\?|\d+ ans/.test(x) || TOPICS.some(([, re]) => re.test(fold(x)))) return;
      const fresh = w.filter((y) => !recent.has(y)).length / w.length; if (fresh >= 0.6) out.push({ t: x.trim(), w: fresh * Math.min(6, w.length) + 2 * (fold(x).match(new RegExp(HOOK.source, "g")) || []).length });
    }); });
    const seen = []; return out.sort((a, b) => b.w - a.w).filter((x) => { const s = stems(x.t); if (seen.some((y) => same(s, y))) return false; seen.push(s); return true; }).slice(0, 3).map((x) => x.t);
  }
  /** La scène tourne en rond : gestes et sujets identiques dans presque toutes ses dernières réponses. */
  function stalled(messages) {
    const l = hers(messages, 4); if (l.length < 4) return false;
    const ks = usedKeys(l), count = {}; ks.forEach((s) => s.forEach((k) => { count[k] = (count[k] || 0) + 1; }));
    return Object.values(count).filter((n) => n >= 3).length + worn(messages, 4, 3).length >= 2;
  }
  // Ce qu'il vient de faire, dans ses mots (« je remets deux bûches dans le feu ») : c'est accompli
  const PLAN = /^(?:je |j')(?:vais|veux|voudrais|peux|pourrais|crois|pense|sais|suis sur|aimerais|dois|comprends|vois|t'aime|adore|aime|trouve|espere|imagine|n'|ne |me sens|me demande|me dis|fais (?:tout |ca |des efforts )?pour (?:ta|ma|elle|toi|vous|nous)|sens que|doute|merite|prefere|deteste|deprime|m'en|en ai|ai (?:marre|envie|peur|besoin|hate|mal|froid|chaud|faim|soif|raison|tort|du mal|reellement|toujours|jamais|passe|vecu|\d|l'impression|beaucoup|bien|pas))/;
  function hisActs(messages) {
    const last = [...(Array.isArray(messages) ? messages : [])].reverse().find((m) => m && m.role === "user" && clean(m.content)); if (!last) return [];
    // « me mettant à genoux », « descendant ta culotte » : gestes aussi, écrits au participe
    const part = (clean(last.content).match(/(?:^|[\s,])((?:(?:me|te|m'|t') ?)?[a-zà-ÿ]{3,}ant (?:glisser |descendre |tomber |remonter )?(?:les |la |le |vos |à |a |sur |dans |contre |de |lentement |doucement |tes? |ta |ton |mon |ma |mes )[^,.!?]{3,60})/gi) || []).map((x) => x.replace(/^[\s,]+/, "").replace(/\s+(?:pour|et|puis)\s.*$/, "").trim()).filter((x) => !/^(?:pendant|avant|devant|pourtant|maintenant|autant|durant|tant|quant|instant)(?![\wÀ-ÿ])/i.test(x)).slice(0, 3);
    // « je plaque Lina contre le mur, et glisse…, puis me tourne vers Inès » : la suite n'a plus de « je », c'est encore lui
    const next = []; { let je = false; clean(last.content).replace(/[«][^»]*[»]|\[[^\]]*\]/g, " ").split(/[.!?;\n]+/).forEach((ph) => { je = false; ph.replace(/\*/g, "").split(/,|\s+(?:puis|et)\s+(?=(?:je|me|la|le|les|lui) |(?:j|m|l)')/).forEach((x) => { x = x.trim(); if (/(?:^|\s)(?:je |j')/i.test(x)) { je = true; return; } if (!je) return; const m = x.match(/^(?:(?:et|puis)\s+)?((?:(?:me|la|le|les|lui|vous|te) |[mlt]')?([a-zà-ÿ]{4,}(?:e|s))\s+(?:ma|mon|mes|ta|ton|tes|sa|son|ses|vos|dans|vers|contre|sur|entre|doucement|lentement)(?![\wÀ-ÿ]).{2,60})/i); if (m && !/^(?:doigts|mains?|lèvres|cuisses?|jambes?|corps|langue|bouche|hanches?|seins|fesses|bras|cheveux|toutes?|toujours|encore|alors|mais|dans|sans|entre|contre|une|quelque|chose|comme|même)$/i.test(m[2])) next.push(m[1].replace(/\s+(?:h+m+|oh|ah|oui|tu|pour)(?![\wÀ-ÿ]).*$/i, "").trim()); }); }); }
    return clean(last.content).replace(/[«][^»]*[»]|\[[^\]]*\]/g, " ").split(/[.!?;\n,]+|\s+(?:puis|et)\s+(?=je |j')/).map((x) => x.replace(/\*/g, "").trim()).map((x) => { const m = x.match(/(?:^|\s)((?:je |j')[^]*)$/i); return m ? m[1].replace(/\s+(?:[a-zà-ÿ-]+\s+)?que (?:dirai|dirie).*$/i, "") : ""; })
      .filter((x) => words(x) >= 3 && !PLAN.test(fold(x))).map((x) => x.slice(0, 90)).slice(0, 3).concat(part, next.slice(0, 2)).slice(0, 5);
  }

  /** Rappel pour la consigne. opts : { scenario, over } */
  function note(messages, opts) {
    const o = opts || {}, s = state(messages), out = [];
    const at = [];
    if (s.room && s.inside) at.push("toi, tu es DÉJÀ dans " + LABEL[s.room] + " (tu n'y entres plus, tu ne repasses pas la porte)" + (s.sit ? ", assise" : ""));
    else if (s.sit) at.push("toi, tu es déjà assise");
    if (s.his && s.his !== s.room && s.hisAge <= 3) at.push("lui, il est dans " + LABEL[s.his]);
    if (at.length) out.push("OÙ VOUS ÊTES : " + at.join(" ; ") + ". Un déplacement se fait une seule fois, jusqu'au bout.");
    const put = Object.keys(s.held).filter((k) => s.held[k] === "posé").map((k) => ({ telephone: "téléphone", cles: "clés" }[k] || k));
    if (put.length) out.push("Déjà posé : " + put.join(", ") + ".");
    const ha = hisActs(messages); if (ha.length) out.push("C'est LUI qui vient de le FAIRE (accompli : ne le refais pas toi-même, ne l'autorise pas, réagis) : " + ha.map((x) => "« " + x + " »").join(", ") + ".");
    const l = hers(messages, 6), count = {}; usedKeys(l).forEach((k) => k.forEach((x) => { count[x] = (count[x] || 0) + 1; }));
    const g = Object.keys(count).filter((k) => count[k] >= 2 && NAMES[k]).sort((a, b) => count[b] - count[a]).slice(0, 5).map((k) => NAMES[k]);
    if (g.length) out.push("Gestes usés, interdits cette fois : " + g.join(", ") + ".");
    const w = worn(messages, 4, 2).map((x) => x[0]); if (w.length) out.push("Sujets épuisés, n'en reparle plus : " + w.join(", ") + ".");
    if (!o.over && stalled(messages)) { const h = hooks(messages, o.scenario); out.push("LA SCÈNE TOURNE EN ROND : apporte MAINTENANT du nouveau, à ta manière (une confidence précise, une question sur lui, un souvenir, un imprévu, une activité à deux)." + (h.length ? " Pistes de l'histoire laissées de côté : " + h.map((x) => "« " + x + " »").join(" ; ") + "." : "")); }
    return out.join(" ");
  }

  // ---------- 5. Correction ----------
  // Passé simple → présent (« je m'enfonçai », « je tirai ») ; jamais les futurs (« je tirerai »)
  const PAST = /(?<![\wÀ-ÿ])(je |j')((?:ne |n')?(?:me |m'|te |t'|le |la |l'|les |lui |y |en )?)([a-zà-ÿ]{2,}?)ai(?![\wÀ-ÿ])/gi;
  const ER_R = /^(?:tir|retir|attir|étir|serr|resserr|entr|rentr|montr|respir|soupir|murmur|demeur|pleur|effleur|sépar|prépar|admir|jur|dévor|ador|désir|mesur|rassur|assur|repér|libér|préfér|récupér|espér|encadr|rencontr|empar|égar|déclar|cir|vir|chavir|inspir|expir)$/i;
  const presentTense = (t) => t.replace(PAST, (m, je, pr, st) => {
    if (/r$/i.test(st) && !ER_R.test(st)) return m; // futur, ou verbe inconnu
    if (/^(?:v|s|f|h|m|ess|bal|dél|g|vr)$/i.test(st)) return m; // vais, sais, fais, essai…
    let v = st.replace(/ç$/, "c").replace(/ge$/, "g") + "e"; if (/ge$/.test(st)) v = st;
    v = v.replace(/é([bcdfglmnprstv]{1,2}e)$/, "è$1").replace(/(?:^|(?<=[a-zà-ÿ]))e([mnv])e$/, "è$1e").replace(/uye$/, "uie").replace(/oye$/, "oie").replace(/(app)ele$/, "$1elle").replace(/(j)ete$/, "$1ette");
    return je + pr + v;
  });
  const TYPO = [[/m'essayer (les cheveux|le visage|les mains|les pieds|le corps)/gi, "m'essuyer $1"], [/qu'elle me veuille (?=pour|de)/gi, "qu'elle m'en veuille "], [/(?<![\wÀ-ÿ])(affaires|vêtements|robe|pull|chambre|placards|jean) à (ta|ma|sa) (fille|mère|sœur|femme)(?![\wÀ-ÿ])/gi, "$1 de $2 $3"], [/(?<![\wÀ-ÿ])des (affaires|vêtements|habits) de (ta|ma|sa) (fille|mère|sœur|femme)/gi, "des $1 de $2 $3"]];
  const MAN = /(?<![\wÀ-ÿ])(?:(?:mon|ton|son|notre|le|un) (?:ex|mari|père|papa|fils|frère|beau-père|patron|chef|copain|mec|oncle|cousin|collègue|voisin|ami|médecin|chien|chat|livreur|serveur))(?![\wÀ-ÿ])/i;
  const THINGS = /(?<![\wÀ-ÿ])(?:mon|ton|son|le|un|ce) (?:téléphone|feu|chocolat|temps|orage|vent|froid|silence|café|thé|alcool|vin|pull|sweat)(?![\wÀ-ÿ])/i;
  const V2 = { a: "as", avait: "avais", aura: "auras", est: "es", fait: "fais", dit: "dis", voit: "vois", prend: "prends", tient: "tiens", sent: "sens", veut: "veux", connaît: "connais", comprend: "comprends", rend: "rends", met: "mets", croit: "crois", doit: "dois", attend: "attends", plaît: "plais", suit: "suis", répond: "réponds" };
  /** « Il m'a vraiment laissé faire », « mouillée chez lui », « seule dans sa maison » : c'est le joueur. */
  function heIsYou(t, ctx) {
    if (ctx.man) return t;
    // « ses chaussures », « pour qu'il ne pense pas » : les siennes, quand personne d'autre n'est en scène
    if (!ctx.woman) t = t.split(/(«[^»]*»?)/).map((g) => (/^«/.test(g) ? g : g.replace(/[^.!?…\n*]+[.!?…\n*]*/g, (q) => !/(?<![\wÀ-ÿ])(?:je(?![\wÀ-ÿ])|j')/i.test(q) ? q : q.replace(/(?<![\wÀ-ÿ])(sa|son|ses) (chaussures|carrelage|canapé|salon|maison|cuisine|pull|veste|manteau|chemise|serviettes?|cheminée|table|fauteuil|paillasson|tapis|épaule|main|mains|regard|yeux|voix|visage|bras|torse)(?![\wÀ-ÿ])/g, (m, d, w) => ({ sa: "ta ", son: "ton ", ses: "tes " }[d]) + w)
      .replace(/(?<![\wÀ-ÿ])qu'il (ne |n')?(se |s')?(pense|voie|croie|remarque|sache|comprenne|entende|parte|reste|rie|moque|fâche|imagine|devine)(?![\wÀ-ÿ])/g, (m, ng, r, v) => "que tu " + (ng || "") + (r ? (r === "se " ? "te " : "t'") : "") + v + "s")))).join("");
    // Dans une réplique, « il » peut parler de quelqu'un d'autre : seules la narration et les pensées sont corrigées
    return t.split(/(«[^»]*»?)/).map((g) => (/^«/.test(g) ? g : ctx.close ? closeHe(heIsYou1(g)) : g.split(/(\([^()]*\))/).map((q) => (/^\(/.test(q) ? closeHe(heIsYou1(q)) : heIsYou1(q))).join(""))).join("");
  }
  const conj = (v) => V2[v] || ({ va: "vas", peut: "peux", sait: "sais", vient: "viens" }[v]) || (/(?:e|end|and|ond|ord|erd)$/.test(v) ? v + "s" : /[^s]t$/.test(v) ? v.replace(/t$/, "s") : "");
  // Un nom masculin juste avant : « le silence s'installe, il me pèse » ne parle pas de lui
  const THINGM = /(?<![\wÀ-ÿ])(?:(?:le|un|ce|cet|mon|ton|son|du|au)\s|l')(?!dieu)[a-zà-ÿ]{3,}/i;
  /** « Mon Dieu, il est si proche », « il va me faire jouir », « j'ai envie de lui » : le joueur, dans ses pensées ou pendant une scène intime. */
  function closeHe(t) {
    let prev = "";
    return t.replace(/[^.!?…\n]+[.!?…]*\s*/g, (sent) => {
      const before = prev; prev = sent; const m0 = sent.search(/(?<![\wÀ-ÿ])(?:il|lui)(?![\wÀ-ÿ])/i);
      if (m0 < 0 || THINGM.test(sent.slice(0, m0)) || /^\s*[*(]*\s*il(?![\wÀ-ÿ])/i.test(sent) && THINGM.test(before)) return sent;
      const C = (m, to) => (/^I/.test(m) ? cap(to) : to);
      return sent
        .replace(/(?<![\wÀ-ÿ])(qu')?il (ne |n')?(va|peut|veut|sait|vient de|continue de) (me |m')(?=[a-zà-ÿ])/gi, (m, q, ng, v, me) => C(m, (q ? "que " : "") + "tu " + (ng || "") + (/^(?:vient|continue) de$/.test(v) ? conj(v.split(" ")[0]) + " de" : conj(v)) + " " + me))
        .replace(/(?<![\wÀ-ÿ])(qu')?il (ne |n')?(me |m')([a-zà-ÿ]+)(?![\wÀ-ÿ'])/gi, (m, q, ng, me, v) => { if (/^(?:faut|semble|reste|manque|arrive|tarde|suffit|vient|paraît|faudra|faudrait|restait)$/.test(v)) return m; const w = conj(v); return w ? C(m, (q ? "que " : "") + "tu " + (ng || "") + me + w) : m; })
        .replace(/(?<![\wÀ-ÿ])(qu')?il est (?=(?:(?:si|trop|tellement|déjà|encore|vraiment) )?(?:grand|proche|profond|fort|doux|dur|beau|gentil|excité|tendre|en moi|au fond de moi|à moi|derrière moi|contre moi|sur moi|sous moi|nu)(?![\wÀ-ÿ]))/gi, (m, q) => C(m, (q ? "que " : "") + "tu es "))
        .replace(/(?<![\wÀ-ÿ])il prend son temps/gi, (m) => C(m, "tu prends ton temps")).replace(/(?<![\wÀ-ÿ])qu'il a sur moi/gi, "que tu as sur moi")
        .replace(/(?<![\wÀ-ÿ])((?:avec|envie de|besoin de|contre|sans|près de|loin de|folle de) )lui(?![\wÀ-ÿ-])/gi, "$1toi");
    });
  }
  function heIsYou1(t) {
    return t.replace(/(^|[*(]\s*|[.!?…]\s+)Il (ne |n')?(me |m')([a-zà-ÿ]+)(?![\wÀ-ÿ'])(?! (?:fallu|semblé|paru|manqué|suffi|resté|arrivé))/g, (m, b, ng, me, v, at, whole) => { if (THINGS.test(whole.slice(Math.max(0, at - 90), at + 1)) || /^(?:faut|semble|reste|manque|arrive|tarde|suffit|vient|paraît|faudra|faudrait|restait)$/.test(v)) return m; const w = V2[v] || (/e$/.test(v) ? v + "s" : /ait$/.test(v) ? v.replace(/t$/, "s") : ""); return w ? b + "Tu " + (ng || "") + me + w : m; })
      .replace(/(?<![\wÀ-ÿ])chez lui(?![\wÀ-ÿ])/g, "chez toi")
      .replace(/(?<![\wÀ-ÿ])(sa|son|ses) (maison|canapé|salon|cuisine|appartement|cheminée|porte d'entrée)(?![\wÀ-ÿ])/g, (m, d, w, i, all0) => (/(?<![\wÀ-ÿ])[Tt]u(?![\wÀ-ÿ])/.test(all0.slice(0, i)) ? ({ sa: "ta ", son: "ton ", ses: "tes " }[d]) + w : m));
  }
  const V1 = { est: "suis", a: "ai", fait: "fais", dit: "dis", met: "mets", prend: "prends", sent: "sens", sort: "sors", vient: "viens", tient: "tiens", sourit: "souris", voit: "vois", attend: "attends", franchit: "franchis", rougit: "rougis", frémit: "frémis", hésite: "hésite" };
  /** « elle entre en hâte, les cheveux collés… » : elle se raconte à la 3e personne dans une réponse sans aucun « je ». */
  function sheIsMe(t, ctx) {
    if (ctx.woman || /(?<![\wÀ-ÿ])(?:je(?![\wÀ-ÿ])|j')/i.test(narr(t))) return t;
    const m = t.match(/^(\s*\*?\s*)elle (ne |n')?(se |s'|te |t')?([a-zà-ÿ]+)(?![\wÀ-ÿ'])/i); if (!m) return t;
    if (!/^(?:entre|s'avance|avance|sourit|rougit|baisse|relève|lève|hoche|pose|dépose|referme|recule|approche|tend|regarde|hésite|frissonne|croise|passe|glisse|reste|s'arrête|arrête|rit|secoue|franchit|serre|tire|mord|penche|souffle|frémit)$/i.test(m[4])) return t;
    const v = V1[m[4].toLowerCase()] || m[4].toLowerCase(), pr = { "se ": "me ", "s'": "m'" }[m[3]] || m[3] || "";
    const head = (m[2] || "") + pr + v, je = /^[aeiouyhéèêâî]/i.test(head) ? "J'" : "Je ";
    return m[1] + je + head + t.slice(m[0].length).replace(/^([^«\n]*)/, (x) => x.replace(/(?<![\wÀ-ÿ])(ses|son|sa) (?=(?:cheveux|yeux|lèvres|mains|joues|épaules|bras|jambes|regard|tête|voix|robe|veste|sac|vêtements|pieds))/g, (y, d) => ({ ses: "mes ", son: "mon ", sa: "ma " }[d])));
  }
  /** Retire la proposition qui commence à « at » avec ses compléments (« je penche la tête, le souffle court, et je… »). */
  function dropClause(sent, at) {
    const ws = (sent.match(/\s*$/) || [""])[0], body = sent.slice(0, sent.length - ws.length), tail = (body.match(/[.!?…*]*$/) || [""])[0], open = (body.match(/^[\s*]*/) || [""])[0];
    const left = body.slice(open.length, Math.max(open.length, at)).replace(/(?:[,;\s]|(?<![\wÀ-ÿ])(?:et|puis|mais))+$/, "");
    const rest = body.slice(at, body.length - tail.length), nx = rest.slice(1).search(/(?:,\s*|\s+)(?:(?:et|puis|mais)\s+)?(?:je |j'|tu |on |mon |ma |mes |ton |ta |tes )(?=[^,]*)/i);
    // Suite gardée seulement si c'est une vraie proposition (« et je… », « mais tu… »), pas un complément (« mes doigts tremblant »)
    let right = ""; const r = /(?:,\s*|\s+)(?:(et|puis|mais)\s+)?(?=(?:je |j'|tu |on )[a-zà-ÿ])/gi; r.lastIndex = 1; let m;
    if (nx >= 0) while ((m = r.exec(rest))) { if (m[1] || /^,/.test(m[0])) { right = (/mais/i.test(m[1] || "") && left ? "mais " : "") + rest.slice(m.index + m[0].length); break; } }
    if (!left && !right) return ws.indexOf("\n") >= 0 ? "\n" : "";
    const out = !left ? cap(right.trim()) : right ? left + (/^mais /.test(right) ? ", " : " et ") + right.trim() : left;
    return open + out.replace(/[\s,]+$/, "") + (tail || ".") + ws;
  }
  /** Retire un complément de phrase (entre virgules, ou en fin de phrase). */
  function dropBit(sent, a, b) {
    const ws = (sent.match(/\s*$/) || [""])[0], tail = (sent.slice(0, sent.length - ws.length).match(/[.!?…*]*$/) || [""])[0];
    let left = sent.slice(0, a).replace(/[,\s]+$/, ""), right = sent.slice(b).trimEnd();
    if (!/^\s*[,.!?…*]/.test(right) && right) right = ", " + right.replace(/^[\s,]+/, "");
    if (!words(left)) return cap(left + right.replace(/^[\s,]+/, "")) + ws;
    return (left + right).replace(/,\s*([.!?…*])/g, "$1").replace(/[\s,]+$/, "") + (/[.!?…*]$/.test((left + right).trim()) ? "" : tail) + ws;
  }
  /** Après une coupe : une phrase sans sujet (« La tête baissée. ») part aussi ; un complément resté devant « et je » aussi. */
  function tidy(x) {
    const ws = (x.match(/\s*$/) || [""])[0], nl = ws.indexOf("\n") >= 0 ? "\n" : "", SUBJ = /(?<![\wÀ-ÿ])(?:je|tu|on|il|elle|nous|ça)(?![\wÀ-ÿ])|(?<![\wÀ-ÿ])(?:j'|c'est)/i;
    if (!words(x)) return nl; if (!SUBJ.test(x)) return nl;
    const m = x.match(/^([\s*]*)([^.!?…]*?)(?:,\s*(?:et |puis )?|\s+et\s+)((?:je |j')[^]*)$/i);
    return m && !SUBJ.test(m[2]) ? m[1] + cap(m[3]) : x;
  }
  const cutAt = (x, e) => { const y = x.slice(e.at); if (!/^(?:avant d'entrer|pour retourner)/i.test(fold(y))) return tidy(dropClause(x, e.at)); const end = y.search(/[,.!?…]/); return dropBit(x, e.at, end < 0 ? x.length : e.at + end); };
  /** opts : { user, woman (joueuse), known (elle le connaît déjà), intimate (scène intime en cours) } */
  function fix(reply, messages, opts) {
    const o = opts || {}, src = String(reply || "").replace(/[’‘ʼ]/g, "'"); if (words(src) < 4) return reply;
    const list = (Array.isArray(messages) ? messages : []).filter(talk), users = list.filter((m) => m.role === "user"), lastU = fold(clean((users[users.length - 1] || {}).content));
    // « Je rit », « je tient » → « Je ris », « je tiens »
    const V = (window.leaVoix && window.leaVoix.V31) || {};
    let t = presentTense(src).replace(/(?<![\wÀ-ÿ])([Jj]e |[Jj]')((?:ne |n')?(?:me |m'|te |t'|le |la |l'|les |lui |y |en )?)([a-zà-ÿ]+)(?![\wÀ-ÿ])/g, (m, je, pr, v) => (V[v] && V[v] !== v && !/^(?:est|a|écrit|dit)$/.test(v) ? je + pr + V[v] : m)); TYPO.forEach(([re, to]) => { t = t.replace(re, to); });
    if (o.known) t = t.replace(/(?<![\wÀ-ÿ])((?:avec|laisser|accueillir|héberger) )une inconnue(?= (?:trempée|mouillée|sur (?:leur|son|ton) seuil|à (?:leur|sa|ta) porte|chez))/gi, "$1une invitée");
    // Un autre homme (ou un prénom) cité dans la réponse ou les derniers messages : « il » peut être lui, on n'y touche pas
    const near = [src].concat(list.slice(-5).map((m) => clean(m.content))).join(" \n").replace(/(?:le|du|au) père de (?:ta|ma|ton|mon)(?: meilleure)? (?:amie|copine|pote)/gi, " ");
    const mine = new RegExp("^(?:" + [o.user, o.first, "Dieu", "Putain", "Oh"].filter(Boolean).map((x) => String(x).replace(/[^A-Za-zÀ-ÿ-]/g, "")).join("|") + ")$", "i");
    // Prénoms : dans ses réponses à elle, une majuscule en milieu de phrase suffit ; dans les messages du joueur
    // (« ce n'est Rien », « ne t'en Fais pas »), il faut un mot qui annonce une personne
    const hersNear = [src].concat(list.slice(-5).filter((m) => m.role === "assistant").map((m) => clean(m.content))).join(" \n"), hisNear = users.slice(-3).map((m) => clean(m.content)).join(" \n");
    const named = (hersNear.match(/(?<=[a-zà-ÿ,;] )[A-ZÀ-Ý][a-zà-ÿ]{2,}/g) || []).concat(hisNear.match(/(?<=(?:avec|chez|s'appelle|mon (?:ami|pote|frère|fils|collègue)|c'est) )[A-ZÀ-Ý][a-zà-ÿ]{2,}(?= |$|[,.!?])/g) || []).some((x) => !mine.test(x) && !/^(?:Rien|Toi|Moi|Tout|Bien|Bon|Oui|Non|Normal|Vrai|Lui|Elle|Nous|Vous|Plaisir)$/.test(x));
    const ctx = { man: MAN.test(near) || named, close: !!o.intimate, woman: /(?<![a-z])(?:elle|ma fille|ma femme|ma mere|ma soeur)(?![a-z])/.test(lastU) || /(?:ta|ma) (?:fille|mère|sœur|femme|meilleure amie)/i.test(src) };
    if (!o.woman) t = heIsYou(t, ctx);
    t = sheIsMe(t, ctx);

    const s = state(messages), l6 = hers(messages, 6), prev = usedKeys(l6), last = prev[prev.length - 1] || new Set();
    const oldBits = l6.flatMap((x) => narr(x).replace(/\*/g, " ").split(/[.!?…\n;,]+/)).map((x) => x.trim()).filter((x) => x && !/(?<![\wÀ-ÿ])(?:je|j'|tu)(?![\wÀ-ÿ])/i.test(x)).map(core).filter((x) => x.length);
    const topics = worn(messages, 4, 2).filter(([, , ask]) => !ask.test(lastU)), total = words(t), floor = Math.min(26, Math.ceil(total * 0.5)); let gone = 0;
    const cut = (was, now, min) => { const n = words(was) - words(now); if (total - gone - n < (min || floor)) return false; gone += n; return true; };
    const out = t.split(/(«[^»]*»?|\([^()]*\))/).map((seg) => {
      if (!seg || !seg.trim()) return seg;
      const said = /^«/.test(seg), th = /^\(/.test(seg), body = said || th ? seg.slice(1).replace(said ? /»$/ : /\)$/, "") : seg;
      const res = (body.match(/(?:[^.!?…\n]|(?:…|\.\.\.)(?=\s*[a-zà-ÿ]))+[.!?…]*[*\s]*|\n+|[.!?…*\s]+/g) || [body]).map((x0) => {
        let x = x0; if (!words(x)) return x;
        if (said || th) { for (const [, re] of topics) if (re.test(fold(x)) && cut(x, "")) return /\n/.test(x) ? "\n" : ""; return x; }
        // Déplacements : entrer où l'on est déjà, sortir d'où l'on n'est plus, s'asseoir assise, se lever debout
        const ev = o.intimate ? [] : events(x, "assistant"), end = JSON.parse(JSON.stringify(s)); ev.forEach((e) => apply(end, e));
        const trip = ev.filter((e) => /^(?:in|to|out|door|still)$/.test(e.k));
        let bad = null;
        if (trip.length && s.room && s.inside && s.room !== "couloir" && end.room === s.room && end.who === s.who && trip.every((e) => e.k !== "out")) bad = trip[0];
        for (let g = 0; g < 3; g++) {
          const e = bad || (o.intimate ? [] : events(x, "assistant")).find((y) => (y.k === "out" && y.v !== "piece" && s.inside && s.room !== y.v && s.room !== "couloir") || (y.k === "sit" && s.sit === true && !ev.some((z) => /^(?:up|in|out|to)$/.test(z.k) && z.at < y.at)) || (y.k === "up" && s.sit === false) || (y.k === "put" && s.held[y.v] === "posé" && !ev.some((z) => z.k === "take" && z.v === y.v)));
          bad = null; if (!e) break;
          const n = cutAt(x, e); if (n === x || !cut(x, n, 8)) break; x = n; if (!words(x)) break;
          const left = events(x, "assistant").filter((e2) => /^(?:in|door|still)$/.test(e2.k)); if (s.inside && trip.length && end.room === s.room && left.length) bad = left[0];
        }
        events(x, "assistant").forEach((e) => apply(s, e));
        // Gestes usés : vus dans la réponse précédente, ou deux fois dans les six dernières
        for (let g = 0; g < 4 && words(x); g++) {
          const r = /(?:^|[\s*])(?:je |j')/gi, f = x; let m, hit = null;
          while ((m = r.exec(f))) { const at = m.index + (m[0].length - m[0].trimStart().replace(/^\*/, "").length), c = f.slice(at).split(/,|\s+et\s+(?=je |j')|\s+puis\s+|[.!?…]/)[0], k = key(c); if (k && (last.has(k) || prev.filter((z) => z.has(k)).length >= 2) && !(o.intimate && prev.filter((z) => z.has(k)).length < 2)) { hit = at; break; } }
          if (hit === null) break;
          const n = tidy(dropClause(x, hit)); if (n === x || !cut(x, n)) break; x = n;
        }
        // Compléments déjà employés (« un peu moins figée qu'au début », « sans rien ajouter »)
        for (let g = 0; g < 3 && words(x); g++) {
          let at = 0, hit = null; for (const p of x.split(/(,\s*)/)) { const q = p.replace(/[.!?…*\s]+$/, ""), st = at; at += p.length; if (words(q) < 3 || /(?<![\wÀ-ÿ])(?:je|j'|tu)(?![\wÀ-ÿ])|^\s*(?:et|mais|puis|ou) /i.test(q) || st === 0) continue; const c = core(q); if (c.length && oldBits.some((b) => same(c, b))) { hit = [st, st + q.length]; break; } }
          if (!hit) break;
          const n = dropBit(x, hit[0], hit[1]); if (!cut(x, n, 18)) break; x = n;
        }
        return x;
      }).join("");
      if (!said && !th) return res;
      if (res.replace(/\s+/g, " ").trim() === String(body).replace(/\s+/g, " ").trim()) return seg; // « surprise », « là » : un mot cité garde sa minuscule
      const b = res.replace(/\s+/g, " ").trim(); return words(b) >= (th ? 5 : 1) ? (th ? "(" + cap(b) + ")" : "« " + cap(b) + " »") : "";
    }).join("");
    const fin = out.replace(/([.!?…]) »[ \t]*« /g, "$1 ").replace(/»(?=[A-ZÀ-Ý(])/g, "» ").split("\n").map((ln) => { let x = ln.replace(/\*\s*\*/g, " ").replace(/[ \t]+/g, " ").trim(); if ((x.match(/\*/g) || []).length % 2) x = /^\*/.test(x) ? x + "*" : /\*$/.test(x) ? "*" + x : x.replace(/\*/g, ""); return x; }).filter((x) => words(x) || !x).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    const flat = (x) => x.replace(/\s+/g, " ").trim();
    return words(fin) >= 6 && flat(fin) !== flat(src) ? fin : reply;
  }
  window.leaFil = { state, note, fix, key, hooks, stalled, hisActs, presentTense };
})();
