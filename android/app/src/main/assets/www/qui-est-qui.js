/*
 * Qui est qui : à qui est chaque corps, chaque lien, chaque vêtement, et qui fait quoi.
 *
 * Le modèle écrit au « je » d'une femme et répond à des messages écrits au « je » du joueur. Il garde parfois ses mots tels quels :
 * « Ma bite ? C'est toi qui l'as voulue », « Tu as rempli ma tante » (Josiane Michaud, 29/12, 11:57). Chaque réponse passe ici :
 *
 *   fix(texte, o)   → la réponse, chaque chose rendue à son propriétaire
 *   check(texte, o) → ce qui reste confondu (sert à redemander la réponse, et aux contrôles sur toutes les fiches)
 *
 * o : { role, first, user, woman (joueuse), group, sheet (texte de la fiche), said (derniers messages du joueur), pose, others }
 */
(function () {
  "use strict";
  const L = "(?<![\\wÀ-ÿ'-])", R = "(?![\\wÀ-ÿ-])", low = (t) => String(t || "").toLowerCase(), cap = (t) => t.charAt(0).toUpperCase() + t.slice(1), like = (a, b) => (/^[A-ZÀ-Ý]/.test(a) ? cap(b) : b);
  const YOURS = { ma: "ta", mon: "ton", mes: "tes" }, MINE = { ta: "ma", ton: "mon", tes: "mes" };
  const ADJ = "(?:(?:grosse?s?|belles?|beaux?|bel|longue?s?|dures?|petite?s?|jolie?s?|pauvres?|propres?|énormes?|épaisses?|grande?s?|chère?s?|deux|si|très|foutue?s?|putain de|sacrée?s?) )*";
  // Corps : ce que lui seul a, ce qu'elle seule a (joueur homme)
  const HIS = "(?:bites?|queue(?! (?:de (?:cheval|poisson|pie|billard|rat|vache)|leu))|verge|gland|prépuce|couilles?|testicules|érections?|sperme|foutre|pénis|bourses(?! d))";
  const HER = "(?:chatte|clito(?:ris)?|vagin|vulve|cyprine|seins|soutien-gorge|soutif|culotte|string|tanga|nuisette|jarretelles|porte-jarretelles|jupe|robe(?! de chambre)|décolleté|corsage|escarpins|talons aiguilles)";
  // Ce qu'on cite n'est pas une confusion : « quand tu dis « ma tante » », « le mot « bite » »
  const QUOTE = /(?<![a-zà-ÿ])(?!dis-(?:moi|le|nous)(?![a-zà-ÿ]))(?:appel\w*|dis(?:ais|ait|ent)?|dit(?:es)?|red[iî]\w*|répèt\w*|mots?|surnom\w*|prénom\w*|prononc\w*|entendre)(?![a-zà-ÿ])/i;

  /**
   * Les liens, vus par elle. his : ce qui est à lui (« ma tante », dans sa bouche à elle, devient « ta tante ») ; hers : ce qui est à
   * elle (« ta fille » devient « ma fille » quand elle est la mère de sa compagne).
   */
  const WIFE = "compagne|femme|épouse|fiancée|petite amie";
  const KIN = {
    tante: { his: "tante|tatie|tata|tantine|oncle|tonton", hers: "neveu|nièce" },
    "belle-mere": { his: "belle-mère|belle-maman", hers: "beau-fils" },
    "mere-de-ma-compagne": { his: "belle-mère|belle-maman|copine|" + WIFE, hers: "fille|gendre" },
    "belle-soeur": { his: "belle-sœur|" + WIFE, hers: "beau-frère" },
    "belle-fille": { his: "belle-fille|" + WIFE, hers: "beau-père" },
    "demi-soeur": { his: "demi-sœur", hers: "demi-frère" },
    "meilleure-amie-de-ta-fille": { his: "fille|" + WIFE, hers: "meilleure amie" },
    "mere-d-un-ami": { his: WIFE, hers: "fils" },
    "soeur-d-un-ami": { his: WIFE, hers: "frère" },
    "fille-d-un-ami": { his: WIFE, hers: "père|papa" },
    "amie-de-ta-compagne": { his: WIFE, hers: "" },
    secretaire: { his: "secrétaire|" + WIFE, hers: "patron|directeur" },
    patronne: { his: "patronne|cheffe|directrice|supérieure|" + WIFE, hers: "employé|assistant" },
    babysitter: { his: "baby-sitter|babysitter|nounou|" + WIFE, hers: "" },
    professeur: { his: "prof|professeure|" + WIFE, hers: "" },
  };
  KIN["tante-alliance"] = KIN.tante;
  // Le lien exact (« belle-sœur » dit aussi bien la sœur de sa compagne que la femme de son frère) : « tu te caches derrière ta sœur », dit par la
  // sœur de sa compagne, c'est la sienne (essai avec le vrai Nemotron, 30/12). [lien, ce qui est à lui, ce qui est à elle]
  const LINK = [[/SŒUR DE LA COMPAGNE/, "", "sœur"], [/FEMME DU FRÈRE|FIANCÉE DU FRÈRE/, "frère", ""], [/FEMME DU PÈRE/, "père", ""], [/FEMME DU FILS/, "fils", ""], [/AMIE DE LA SŒUR/, "sœur", ""], [/AMIE DE LA MÈRE/, "mère", ""], [/AMIE DE LA COMPAGNE/, "compagne|femme", ""]];
  function kinOf(o) {
    const k = KIN[o.role] || { his: WIFE, hers: "" }, S = low(o.sheet), said = low(o.said), keep = (det) => (w) => w && !new RegExp(L + det + " " + w + R).test(S);
    // Ce que sa fiche dit elle-même (« ma femme », pour une femme mariée à une femme) n'est pas une erreur
    let his = k.his.split("|").filter(keep("(?:ma|mon)")), hers = k.hers.split("|").filter(keep("(?:ta|ton)"));
    // Le nom que LUI vient de lui donner : « ma voisine », « ma collègue », « mon amie »
    const T = said.match(/(?<![\wÀ-ÿ])(?:ma|mon|chère) (?:chère |petite |belle |jolie |adorable |douce )?(voisine|collègue|colocataire|coloc|amie|copine|maîtresse|cheffe|patronne|secrétaire|prof)(?![\wÀ-ÿ])/); if (T && !his.includes(T[1]) && keep("(?:ma|mon)")(T[1])) his = his.concat(T[1]);
    if (!o.woman && !/(?<![\wÀ-ÿ])mon (?:mari|époux)(?![\wÀ-ÿ])/.test(said)) hers = hers.concat("mari");
    // Un père, un frère, un fils, le joueur peut en avoir aussi : « ton père » ne devient « mon père » que s'il vient de parler du sien à elle
    hers = hers.filter((w) => !/^(?:père|papa|frère)$/.test(w) || new RegExp(L + "ton " + w + R).test(said)).filter((w) => !/^(?:fils|fille)$/.test(w) || !new RegExp(L + "(?:ma|mon) " + w + R).test(said));
    { const g = LINK.find(([r]) => r.test(String(o.link || ""))), free = (w, det) => !new RegExp(L + det + " " + w + R).test(said) && keep("(?:ma|mon|ta|ton)")(w); if (g) { his = his.concat(g[1].split("|").filter((w) => w && !his.includes(w) && free(w, "(?:ta|ton)"))); hers = hers.concat(g[2].split("|").filter((w) => w && !hers.includes(w) && free(w, "(?:ma|mon)"))); } }
    // « Depuis bien avant ta rupture » : c'est elle qui débarque « après sa rupture »
    { const E = low(o.open) + " " + S; hers = hers.concat("rupture|divorce|séparation|veuvage|licenciement|déménagement|entretien|promotion".split("|").filter((w) => new RegExp(L + "(?:sa|son|ma|mon) " + w + R).test(low(o.open)) && !new RegExp(L + "(?:ma|mon) " + w + R).test(said) && !new RegExp(w + " de (?:" + low(esc(o.user || "david")) + ")").test(E))); }
    return { his: his.filter(Boolean), hers: hers.filter(Boolean) };
  }
  const isPart = (g) => /^[«(]/.test(g), split = (t) => String(t || "").split(/(«[^»]*»|\([^()\n]*\))/), sent = /[^.!?…\n]+[.!?…]*/g;

  // ---------- Liens ----------
  function kin(t, o) {
    const k = kinOf(o), W = (l) => "(" + ADJ + "(?:" + l.join("|") + "))", swap = (z, dets, map, l) => (!l.length ? z : z.replace(new RegExp(L + "(" + dets + ") " + W(l) + R, "gi"), (m, d, n, at, all) => {
      // « ma femme de ménage », « ma fille de service » ; « c'est ma femme » dit d'une autre reste rare : la fiche l'aurait dit
      if (/^ (?:de ménage|de chambre|au pair)/i.test(all.slice(at + m.length))) return m; return like(d, map[low(d)]) + " " + n; }));
    // En apostrophe (« …, ma tante ? », « Ma tante, tu exagères »), ce nom-là n'est pas pour lui : il s'en va
    const T = k.his.filter((w) => !new RegExp("^(?:" + WIFE + "|copine|fille|oncle|tonton)$").test(w)), A = T.length ? new RegExp(",\\s*(?:ma|mon|chère) " + ADJ + "(?:" + T.join("|") + ")(?=\\s*(?:[,;:?!.…]|$))", "gi") : null, B = T.length ? new RegExp("^(\\s*(?:«\\s*)?)(?:ma|mon) " + ADJ + "(?:" + T.join("|") + ")\\s*,\\s*(\\S)", "i") : null;
    if (A) t = t.replace(sent, (z) => (QUOTE.test(z) ? z : z.replace(A, "").replace(B, (m, a, c) => a + c.toUpperCase())));
    return t.replace(sent, (z) => (QUOTE.test(z) ? z : swap(swap(z, "ma|mon|mes", YOURS, k.his), "ta|ton|tes", MINE, k.hers)));
  }

  // ---------- Corps ----------
  // Joueur homme : ce qui entre, ce qui jouit en l'autre, c'est lui ; elle reçoit
  const ME = [["me glisse", "te glisses"], ["m'enfonce", "t'enfonces"], ["glisse", "glisses"], ["entre", "entres"], ["rentre", "rentres"], ["pénètre", "pénètres"], ["plonge", "plonges"], ["pousse", "pousses"], ["me vide", "te vides"], ["me répands", "te répands"], ["m'introduis", "t'introduis"], ["jouis", "jouis"], ["éjacule", "éjacules"], ["bute", "butes"]];
  const YOU = [["pénètre", "pénètres"], ["encule", "encules"], ["remplis", "remplis"], ["percute", "percutes"], ["défonce", "défonces"], ["laboure", "laboures"], ["martèle", "martèles"], ["besogne", "besognes"], ["lime", "limes"]], VOW = /^[aeiouyhéèê]/;
  const INTO = "(?:en|au fond de|à l'intérieur de|jusqu'au fond de|tout au fond de|dans)";
  function body(t, o) {
    if (o.woman) return t; let z0 = t.replace(/’/g, "'");
    z0 = z0.replace(new RegExp(L + "(ma|mon|mes) (" + ADJ + HIS + ")" + R, "gi"), (m, d, n) => like(d, YOURS[low(d)]) + " " + n);
    if (!o.group) z0 = z0.replace(new RegExp(L + "(ta|ton|tes) (" + ADJ + HER + ")" + R, "gi"), (m, d, n, at, all) => (new RegExp("(?:mis|enfil|port|essay)\\w* $|offert\\w* $", "i").test(all.slice(Math.max(0, at - 12), at)) ? m : like(d, MINE[low(d)]) + " " + n));
    if (o.group) return z0;
    const adv = "((?: (?:lentement|doucement|encore|profondément|plus \\w+|d'un coup|tout entière?|enfin|à nouveau|de nouveau))*)";
    ME.forEach(([a, b]) => { z0 = z0.replace(new RegExp(L + "(" + (VOW.test(a) ? "j'|je " : "je ") + ")" + a + adv + " (" + INTO + ") toi" + R, "gi"), (m, j, ad, pr) => like(j, "tu ") + b + ad + " " + pr + " moi"); });
    YOU.forEach(([a, b]) => { z0 = z0.replace(new RegExp(L + "(je) (?:te |t')" + a + R, "gi"), (m, j) => like(j, "tu ") + (VOW.test(b) ? "m'" : "me ") + b); });
    z0 = z0.replace(new RegExp(L + "(je) te prends(?= (?:par derrière|en levrette|contre le mur))", "gi"), (m, j) => like(j, "tu ") + "me prends")
      .replace(new RegExp(L + "(tu) me chevauches" + R, "gi"), (m, j) => like(j, "je ") + "te chevauche").replace(new RegExp(L + "(tu) t'empales sur moi" + R, "gi"), (m, j) => like(j, "je ") + "m'empale sur toi").replace(new RegExp(L + "(tu) me suces(?= (?:la|ta) (?:queue|bite|verge))", "gi"), (m, j) => like(j, "je ") + "te suce");
    // « ta queue au fond de toi », « je te sens en toi »
    z0 = z0.replace(new RegExp(L + "((?:ta|ton|tes) " + ADJ + "(?:" + HIS + "|sexe|doigts?|pouce|langue)" + R + "(?:(?!" + L + "(?:ma|mon|mes|moi) )[^.!?…*«»]){0,50}? " + INTO + ") toi" + R, "gi"), "$1 moi").replace(new RegExp(L + "(je (?:te|vous) sens(?: [a-zà-ÿ]+){0,3} (?:en|au fond de)) toi" + R, "gi"), "$1 moi")
      .replace(new RegExp(L + "((?:ma|mon) " + ADJ + "(?:chatte|vagin|sexe|ventre)" + R + "[^.!?…*«»]{0,30} (?:autour|sur) (?:de )?)moi" + R, "gi"), "$1toi");
    // Portée ou allongée sous lui : ce sont ses jambes à elle qui l'entourent
    if (/^(?:portee|mur|face)$/.test(o.pose || "")) z0 = z0.replace(new RegExp(L + "(tes) (jambes|cuisses)((?: [a-zà-ÿ]+)?) autour de (?:ma taille|mes hanches|moi)" + R, "gi"), (m, d, n, a) => like(d, "mes") + " " + n + a + " autour de ta taille");
    return z0;
  }

  // ---------- Vêtements que les deux peuvent porter ----------
  // « je relève ton peignoir », écrit par lui : le peignoir est à elle, et « ton peignoir s'ouvre », dans sa bouche à elle, est le sien
  const BOTH = "peignoir|kimono|chemise|chemisier|pull|t-shirt|tee-shirt|débardeur|sweat|pantalon|jean|short|veste|manteau|gilet|pyjama|maillot|ceinture|cravate|braguette|boxer|caleçon|slip", MEN = /^(?:boxer|caleçon|braguette|slip|cravate)$/;
  function clothes(t, o) {
    if (o.woman || o.group) return t; const said = low(o.said).replace(/’/g, "'"), of = (d) => new Set((said.match(new RegExp(L + "(?:" + d + ") (?:" + BOTH + ")" + R, "g")) || []).map((k) => k.replace(/^\S+ /, ""))), hers = of("ta|ton|tes"), his = of("ma|mon|mes"), sheet = low(o.sheet);
    return t.replace(sent, (z) => (QUOTE.test(z) || /(?:prêt|emprunt|offer|enfil|vol[ée]|garder?|rend)/i.test(z) ? z : z.replace(new RegExp(L + "(ma|mon|mes|ta|ton|tes) (" + BOTH + ")" + R, "gi"), (m, d, n, at, all) => {
      // « Je glisse mes doigts sous ton pull », à son tour : SA main sous SON pull à lui, même s'il vient de parler du sien à elle
      const pre = all.slice(0, at).split(/[.!?…*]|,(?= (?:et |puis )?(?:ta|tes|tu) )/).pop();
      const k = low(n), mine = /^m/i.test(d); if (!mine && /(?:sous|dans|contre|sur) $/i.test(pre) && /(?:^|[^a-zà-ÿ])(?:je (?:glisse|passe|pose|remonte|plonge|faufile|cherche)|ma main|ma paume|mes (?:mains|doigts|paumes))(?![a-zà-ÿ])/i.test(pre) && !/(?:^|[^a-zà-ÿ])(?:ta|tes) (?:mains?|doigts|paumes?)/i.test(pre)) return m; if (!mine && hers.has(k) && !his.has(k)) return like(d, MINE[low(d)]) + " " + n; if (mine && !hers.has(k) && (his.has(k) || MEN.test(k)) && !new RegExp("mon " + k).test(sheet)) return like(d, YOURS[low(d)]) + " " + n; return m; })));
  }

  // ---------- Prénoms dans la narration ----------
  const IR = { a: "as", est: "es", va: "vas", fait: "fais", dit: "dis", veut: "veux", peut: "peux", sait: "sais", voit: "vois", doit: "dois", croit: "crois", met: "mets", bat: "bats", tient: "tiens", vient: "viens", prend: "prends", rit: "ris", sourit: "souris", sent: "sens", sort: "sors", rend: "rends", tend: "tends", attend: "attends", boit: "bois", lit: "lis", suit: "suis", reçoit: "reçois", ouvre: "ouvres", finit: "finis", jouit: "jouis", gémit: "gémis" };
  const you = (v) => IR[v] || (/e$/.test(v) ? v + "s" : /(?:a|d)$/.test(v) ? v + "s" : /t$/.test(v) ? v.slice(0, -1) + "s" : "");
  const esc = (n) => String(n || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function names(t, o) {
    const U = o.user && o.user !== "le joueur" && o.user.length > 1 ? esc(o.user) : "", F = o.first && o.first.length > 1 ? esc(o.first) : ""; if (o.group) return t; const others = (o.others || []).filter(Boolean);
    const V = window.leaVoix; let out = split(t);
    if (F && V && V.self1) {
      // « Josiane rit et pose sa tasse » : c'est elle qui raconte
      const me = new RegExp("(?:^|[.!?…*]\\s*|, |et |puis )" + F + " (?:ne |n'|se |s'|te |t'|lui |le |la |les |l'|y |en )*[a-zà-ÿ]+", "");
      out = out.map((g) => { if (isPart(g) || !me.test(g) || others.some((n) => g.indexOf(n) >= 0)) return g; const w = /\*/.test(g) ? g : "*" + g + "*"; try { const r = V.self1(w, o.first); return /\*/.test(g) ? r : r.replace(/^\*|\*$/g, ""); } catch (_) { return g; } });
    }
    if (U) out = out.map((g) => { if (isPart(g) || !new RegExp(L + U + R).test(g)) return g; const P = { la: "ta", le: "ton", les: "tes", "l'": "ton", une: "ta", un: "ton" };
      return g.replace(new RegExp(L + "(la|les?|l') ?([a-zà-ÿœ]+(?: [a-zà-ÿ]+)?) de " + U + R, "gi"), (m, d, n) => like(d, P[low(d)]) + " " + n)
        .replace(new RegExp("(^|[.!?…*]\\s*|, |" + R + " et | puis |quand | que )" + U + " ((?:ne |n'|me |m'|se |s'|le |la |les |l'|y |en )*)([a-zà-ÿ]+)" + R, "g"), (m, p, c, v) => { const w = you(v); if (!w || /^(?:et|de|que|qui|à|dans)$/.test(v)) return m; const s = /^$|[.!?…*]\s*$/.test(p) ? "Tu " : "tu "; return p + s + c.replace(/se /g, "te ").replace(/s'/g, "t'") + w; })
        .replace(new RegExp(L + "(contre|vers|sur|avec|pour|chez|devant|derrière|sous|près de|face à|autour de|à côté de|à|de) " + U + R, "g"), "$1 toi"); });
    return out.join("");
  }

  // ---------- Accords ----------
  // « Je suis trempé et je me sens prêt », dit par elle ; « Tu es toute mouillée », dit à un homme
  const PAIR = "prêt/prête fier/fière content/contente seul/seule nu/nue perdu/perdue tendu/tendue déçu/déçue sûr/sûre certain/certaine vivant/vivante tremblant/tremblante brûlant/brûlante chaud/chaude froid/froide fou/folle doux/douce gentil/gentille méchant/méchante patient/patiente impatient/impatiente têtu/têtue vieux/vieille grand/grande petit/petite beau/belle assis/assise surpris/surprise mort/morte ouvert/ouverte offert/offerte conscient/consciente direct/directe franc/franche étendu/étendue venu/venue revenu/revenue devenu/devenue descendu/descendue parti/partie sorti/sortie endormi/endormie ravi/ravie ébloui/éblouie étourdi/étourdie discret/discrète inquiet/inquiète coquin/coquine malin/maligne joueur/joueuse taquin/taquine jaloux/jalouse mignon/mignonne lent/lente brillant/brillante charmant/charmante insolent/insolente puissant/puissante présent/présente absent/absente debout/debout exigeant/exigeante émouvant/émouvante attirant/attirante excitant/excitante fort/forte dur/dure long/longue bon/bonne gros/grosse léger/légère premier/première dernier/dernière entier/entière régulier/régulière confus/confuse soumis/soumise pris/prise compris/comprise conquis/conquise vêtu/vêtue dévêtu/dévêtue connu/connue reconnu/reconnue attendu/attendue vaincu/vaincue ému/émue essoufflé/essoufflée joli/jolie poli/polie hardi/hardie réjoui/réjouie épanoui/épanouie adouci/adoucie amorti/amortie saisi/saisie".split(" ").map((k) => k.split("/"));
  const FEM = new Map(PAIR), MASC = new Map(PAIR.map(([a, b]) => [b, a])), NOE = /^(?:café|thé|côté|été|passé|marché|clé|gré|blé|pré|curé|député|invité-surprise|bébé|canapé|lycée|musée|idée|année|soirée|journée|matinée|pensée|fée|poupée|dragée|épée|entrée|allée|arrivée|moitié|amitié|pitié|mieux|deux|eux|ceux|yeux|cheveux|feux|jeux|vœux|aveux|adieux|lieux|milieux|creux|cieux|messieurs|côtés?|degré|volonté|santé|liberté|vérité|bonté|beauté|gaieté|intimité|sécurité|réalité|qualité|chiné|karaté|ciné|métro|risqué)$/;
  const fem = (w) => FEM.get(w) || (NOE.test(w) ? "" : /[a-zà-ÿ]{2,}é$/.test(w) ? w + "e" : /[a-zà-ÿ]{2,}eux$/.test(w) ? w.slice(0, -1) + "se" : ""), masc = (w) => MASC.get(w) || (NOE.test(w) ? "" : /[a-zà-ÿ]{2,}ée$/.test(w) ? w.slice(0, -1) : /[a-zà-ÿ]{2,}euse$/.test(w) ? w.slice(0, -2) + "x" : "");
  const ADV = "(?:(?:très|trop|si|aussi|plus|moins|bien|vraiment|encore|déjà|toujours|presque|un peu|tellement|complètement|totalement|enfin|soudain|même|là|assez|entièrement|juste|pas|jamais|à moitié|peut-être|tout à coup|tout|toute) )*";
  function chain(t, head, conv, all) {
    // « je suis fière, contente et un peu perdue » : tous les adjectifs de la suite
    return t.replace(new RegExp("(" + head + " )(" + ADV + ")([a-zà-ÿ]+)((?:(?:, | et | mais | ni | ou )(?!(?:je|j|tu|il|elle|on|nous|vous|ils|elles|me|m|te|t|se|ne|n|le|la|les|l|un(?! peu)|une|des|du|de|mon|ma|mes|ton|ta|tes|son|sa|ses|ça|ce|c|qui|que|qu|puis|alors|prête à)(?![a-zà-ÿ]))" + ADV + "[a-zà-ÿ]+){0,3})" + R, "gi"), (m, h, a, w, rest, at, src) => {
      const k = conv(low(w)); if (/^ (?:comme|que|qu'il|tel que) ?(?:tu|toi|lui|il)(?![\wÀ-ÿ])/.test(src.slice(at + m.length)) || new RegExp("(?:, | et )" + w + "$").test(m) && /^ comme (?:tu|toi)/.test(src.slice(at + m.length))) return m; const known = !!k || conv === fem && (MASC.has(low(w)) || /ée$|euse$/.test(low(w))) || conv === masc && (FEM.has(low(w)) || /[^é]é$|eux$/.test(low(w))); if (!known) return m;
      const adv = (x) => (all ? x.replace(/(?<![a-zà-ÿ])toute(?= )/g, "tout") : x);
      return h + adv(a) + (k || w) + rest.replace(new RegExp("(, | et | mais | ni | ou )(" + ADV + ")([a-zà-ÿ]+)", "g"), (z, j, b, v) => j + adv(b) + (conv(v) || v)); });
  }
  const BE1 = "(?<![\\wÀ-ÿ])(?:je (?:ne |n')?(?:suis|reste|deviens|redeviens|serai|serais|demeure)|j'(?:étais|ai été)|je n'étais|je (?:ne )?me (?:sens|retrouve|sentais|trouve|découvre|sais))", BE2 = "(?<![\\wÀ-ÿ])(?:tu (?:ne |n')?(?:es|étais|restes|deviens|redeviens|seras|serais|as été|as l'air)|t'(?:es|étais|as l'air)|tu (?:ne )?te (?:sens|retrouves|trouves|sentais))";
  const MOVE1 = "(?<![\\wÀ-ÿ])(?:je me (?:suis|serais))", MOVED = /^(?:levé|relevé|approché|rapproché|tourné|retourné|arrêté|redressé|penché|réveillé|couché|habillé|rhabillé|déshabillé|trompé|attaché|installé|allongé|endormi|assis|perdu|avancé|reculé|précipité|glissé|calé|blotti|accroché|agrippé|figé|raidi|détendu|effondré|réfugié|sauvé|amusé|ennuyé|inquiété|fâché|énervé|excusé|lancé|lâché|offert|donné)$/;
  function accord(t, o) {
    let r = t.replace(/’/g, "'"); r = chain(r, BE1, fem, false); r = r.replace(new RegExp("(" + MOVE1 + " )([a-zà-ÿ]+)" + R + "(?! (?:un|une|le|la|les|mon|ma|mes|des) )", "gi"), (m, h, w) => (MOVED.test(low(w)) ? h + fem(low(w)) : m));
    if (!o.group) r = chain(r, BE2, o.woman ? fem : masc, !o.woman);
    return r;
  }
  // « Elle rit et pose sa main sur son bras », alors que personne d'autre n'est là : elle se raconte de loin
  function herself(t, o) {
    if (!o.tu || (o.others || []).length && (o.others || []).some((n) => t.indexOf(n) >= 0)) return t; const V = window.leaVoix, narr = split(t).filter((g) => !isPart(g)).join(" ").replace(/’/g, "'");
    if (!V || !/(?:^|[.!?…*]\s*)Elle (?:ne |n'|se |s'|te |t'|lui |le |la |les |l'|y |en )*[a-zà-ÿ]+/.test(narr) || /(?<![\wÀ-ÿ])(?:je|j'|me|m'|ma|mon|mes)(?![\wÀ-ÿ])/i.test(narr) || /(?<![\wÀ-ÿ])(?:elle|compagne|femme|fille|mère|sœur|amie|copine|voisine|collègue|patronne)(?![\wÀ-ÿ])/i.test(o.said || "")) return t;
    return split(t).map((g) => { if (isPart(g) || !/\S/.test(g)) return g; const g1 = g.replace(/(?<![\wÀ-ÿ])(sur|contre|dans|vers|autour de|le long de) (son|sa|ses) (bras|épaules?|torse|main|mains|nuque|genoux?|joue|dos)(?![\wÀ-ÿ])/g, (m, p, d, n) => p + " " + { sa: "ta", son: "ton", ses: "tes" }[d] + " " + n), w = /\*/.test(g1) ? g1 : "*" + g1 + "*"; try { const r = V.self1(w, o.first || "Elle").replace(new RegExp(L + "(sa|son|ses) (bras|épaules?|main|mains|torse|cou|nuque|visage|joue|joues|genoux?|dos|regard|yeux|oreille|lèvres|bouche|cheveux)" + R, "g"), (m, d, n) => ({ sa: "ta", son: "ton", ses: "tes" }[d]) + " " + n).replace(/(?<![\wÀ-ÿ])(vers|contre|sur|avec|près de|face à|devant|derrière) lui(?![\wÀ-ÿ])/g, "$1 toi"); return /\*/.test(g) ? r : r.replace(/^\*|\*$/g, ""); } catch (_) { return g; } }).join("");
  }

  // ---------- Le côté du corps ----------
  /** Il est derrière elle : c'est son ventre qui touche le comptoir, pas son dos. Dos au mur : l'inverse. */
  function side(t, o) {
    if (!/^(?:derriere|mur|portee)$/.test(o.pose || "")) return t;
    return split(t).map((g) => { if (isPart(g) || /(?:me retourn|fais face|face à toi|me redress)/i.test(g) && o.pose === "derriere") return g;
      return o.pose === "derriere" ? g.replace(new RegExp(L + "(le|mon) dos((?: encore| toujours| bien)? (?:appuyé|collé|plaqué|calé|pressé) (?:au|à la|contre (?:le|la)|sur (?:le|la))| (?:contre|au|sur) (?:le |la )?)(?= ?(?:marbre|mur|comptoir|table|bureau|plan de travail|bord|évier|porte|vitre|carrelage|plâtre|bois|meuble|lavabo))", "gi"), (m, d, r) => d + " ventre" + r)
        : g.replace(new RegExp(L + "(le|mon) (?:ventre|front|visage|torse)( (?:appuyé|collé|plaqué|pressé|écrasé)? ?(?:au|contre (?:le|la)))(?= (?:mur|plâtre|carrelage|porte|vitre))", "gi"), (m, d, r) => d + " dos" + r); }).join("");
  }

  function fix(t, o) {
    o = o || {}; const src = String(t || ""); if (!src.trim()) return src; let r = src;
    try { r = body(r, o); r = accord(r, o); if (!o.group) { r = herself(r, o); r = kin(r, o); r = clothes(r, o); r = names(r, o); r = side(r, o); } } catch (_) { return src; }
    return r;
  }
  /** Ce qui reste confondu après correction. */
  function check(t, o) {
    o = o || {}; const src = String(t || "").replace(/’/g, "'"), bad = [], f = fix(src, o); if (f !== src) { const a = src.match(sent) || [], b = f.match(sent) || []; a.forEach((z, i) => { if (z !== b[i]) bad.push(z.trim()); }); if (!bad.length) bad.push(src.trim()); }
    const narr = split(src).filter((g) => !isPart(g)).join(" "); if (!o.group) {
      if (o.user && o.user !== "le joueur" && new RegExp(L + esc(o.user) + R).test(narr.replace(new RegExp("(?:,\\s*|(?:^|[.!?…*]\\s*)(?:(?:oh|ah|hmm*|non|oui|mais|et|alors),?\\s+)?)" + esc(o.user) + "(?=\\s*(?:[,.!?…;:*»]|$))", "gi"), " "))) bad.push(o.user + " dans la narration");
      if (o.first && new RegExp(L + esc(o.first) + " (?:ne |se |s'|te |t'|me )?[a-zà-ÿ]{2,}" + R).test(narr)) bad.push(o.first + " à la troisième personne"); }
    return bad;
  }
  window.leaQui = { fix, check, kinOf, KIN };
})();
