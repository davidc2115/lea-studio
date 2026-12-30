/*
 * Suivi de la scène : position des deux corps, meuble, acte en cours, et fin de la scène intime.
 * Tout est relu dans les messages (aucun appel d'IA, aucun état à tenir). Le JOUEUR fait foi : ce qu'il écrit faire est
 * fait. Elle ne change la position que par un vrai mouvement (« je me retourne »), pas par une phrase incohérente.
 *
 *   state(messages) → { pos, by, i, sup, supBy, act, phase, since }
 *   note(state)     → rappel court pour la consigne
 *   fix(reply, messages, opts) → réponse corrigée sur place (position, meuble, liens, « il » pour le joueur, relance
 *                                sexuelle après la fin) — sans nouvelle génération
 */
(function () {
  "use strict";
  // Même longueur, sans accents : les index restent valables sur le texte d'origine
  const MAP = { à: "a", â: "a", ä: "a", é: "e", è: "e", ê: "e", ë: "e", î: "i", ï: "i", ô: "o", ö: "o", ù: "u", û: "u", ü: "u", ç: "c", "’": "'", "‘": "'" };
  // « j ai envie », « t embrasse » : l'espace vaut une apostrophe (même longueur)
  const fold = (t) => String(t || "").toLowerCase().replace(/[àâäéèêëîïôöùûüç’‘]/g, (c) => MAP[c]).replace(/(^|[^a-z'])([jcdlmnst]) (?=[aeiouyh])/g, "$1$2'");
  const clean = (t) => String(t || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\n\[(?:Mémo pour toi|Note de jeu|Sens de son message|Qui est qui|POSITION|Déjà|Écris|Il ACCEPTE|ÉTAT)[\s\S]*$/i, "").trim();
  const words = (t) => (String(t).match(/[A-Za-zÀ-ÿ]{2,}/g) || []).length;
  const FURN = "canape|sofa|lit|matelas|table|bureau|comptoir|plan de travail|fauteuil|chaise|tapis|sol|parquet|banquette|commode|lavabo|siege|escalier|baignoire|douche";
  const FKEY = { sofa: "canape", matelas: "lit", parquet: "sol", tapis: "sol", banquette: "canape" };

  const U = [ // ce que LE JOUEUR écrit (je = lui, te = elle)
    ["face", /je me (?:releve|redresse|remets?|place|positionne|glisse|installe|penche) (?:au-dessus de|sur|entre) (?:toi|tes (?:cuisses|jambes))/],
    ["face", /(?:te |t')(?:re)?(?:tourne|bascule|allonge|couche|pose|mets?|renverse|rallonge|fais (?:basculer|rouler))[^.!?]{0,30}sur (?:le|ton) dos/],
    ["face", /(?:je |et |puis |j')(?:te |t')(?:allonge|couche|etends)(?![^.!?]{0,30}(?:ventre|cote|sur moi))/],
    ["derriere", /(?:te |t')(?:retourne|mets?|place|bascule|penche)[^.!?]{0,30}(?:a quatre pattes|sur (?:le|ton) ventre|dos a moi|de dos|en levrette|face (?:au|a la|contre)|contre le (?:mur|dossier)|sur l[ae] (?:table|bureau|comptoir))|en levrette|a quatre pattes|par derriere|derriere toi/],
    ["derriere", /(?:je |et |puis )te retourne(?![^.!?]{0,30}(?:sur (?:le|ton) dos|vers moi|face a moi))/],
    ["dessus", /chevauch|tes? montees?|a califourchon|tu (?:t'assois|t'assieds|montes|t'empales|t'installes) sur (?:moi|ma queue|mes)|assise sur (?:moi|ma queue|mes)|au-dessus de moi|tu es sur moi/],
    ["debout", /(?:je |et |puis )te (?:releve|remets? (?:debout|sur tes pieds)|mets? debout|redresse|fais (?:te )?(?:lever|relever))|(?:on se (?:met|leve|releve)|nous (?:voila|sommes)|se (?:met|retrouve)) debout|(?<!re)leve[- ]toi(?! sur| la| les)(?![a-z])|mets[- ]toi debout/],
    ["cunni", /te (?:lech\w*|suc\w*)[^.!?]{0,15}(?:le clito|la chatte|la fente|entre les (?:cuisses|jambes))|(?:lech|suc)\w*[^.!?]{0,25}(?:ton clito|ta chatte|ton sexe|ta fente|entre ?-?jambes?)|(?:ma langue|ma bouche|embrasser?|embrassant)[^.!?]{0,30}(?:ton clito|ta chatte|ton sexe|entre ?-?jambes?)|a genoux[^.!?]{0,20}entre tes (?:cuisses|jambes)/],
    ["fellation", /tu (?:me suces?|suces? (?:ma|mon) (?:queue|bite|sexe|gland|verge))|suce-moi|(?:queue|bite|gland|verge|mon sexe)[^.!?]{0,25}(?:dans|entre|sur) (?:ta bouche|tes levres)/],
    ["genoux", /a genoux devant moi/],
    ["giron", /sur (?:les|mes) (?:genoux|cuisses)[^.!?]{0,20}(?:dos (?:co ?n?tre|a|colle a|sur) (?:mon torse|moi)|de dos)|dos (?:co ?n?tre|colle a) mon torse/],
    ["portee", /soulev\w* ta (?:deuxieme|seconde|autre|2e|2eme) (?:jambe|cuisse)|soulev\w* (?:tes|les) (?:deux )?(?:jambes|cuisses)|tes (?:deux )?jambes autour de (?:moi|ma taille|mes hanches)|je te (?:souleve|porte)(?! plainte)|(?:^|[^a-z])te soulev(?:e|er|ant)(?![a-z])/],
    ["mur", /(?:te |t')(?:re)?(?:plaqu|coll|adoss|pouss|coinc|bloqu)(?:e|er|ant)[^.!?]{0,20}(?:(?:contre|sur) (?:le |un |ce )?mur|au mur|contre la porte)|(?:prends|penetre|baise|enfonce|glisse|continue)[^.!?]{0,60}contre (?:le|ce) mur/],
    ["cuillere", /en cuillere|(?:colle|allonge)[^.!?]{0,15}dans ton dos/],
    ["fin", /te laisse (?:te )?(?:relever|souffler|respirer)|on se rhabille|je me rhabille|on (?:s')?arrete(?![a-z])(?! pas)|(?:m'allonge|me laisse tomber|m'effondre)[^.!?]{0,20}(?:a cote|pres|contre toi)|on souffle|reprendre (?:mon|ton|notre) souffle|va (?:prendre|se) (?:une |la )?douche/],
    ["bouge", /on se (?:releve|leve)|je me (?:retire|releve|leve)/], // un changement de place, pas une fin
  ];
  const A = [ // ce qu'ELLE écrit (je = elle, te = lui) : vrais mouvements seulement
    ["dessus", /(?:m'(?:assois|assieds|installe)|me (?:glisse|mets|place|hisse)) a califourchon(?! sur (?:la|le|une?|ma|mon) )/],
    ["dessus", /je me (?:glisse|hisse|place|mets|pose|laisse glisser) (?:a califourchon )?(?:sur|au-dessus de) (?:toi|ton (?:visage|ventre|torse))(?![a-z])|je descends sur ton visage|je (?:m'empale|te chevauche|monte sur toi|grimpe sur toi|reprends le dessus|passe au-dessus|m'(?:assois|assieds|installe) (?:a califourchon )?sur (?:toi|ton (?:ventre|torse|bassin)|tes (?:cuisses|genoux)|ta queue))|m'asseyant sur (?:ton torse|ton ventre|toi)/],
    ["derriere", /je me (?:mets|place) a quatre pattes|je me retourne(?![^.!?]{0,40}(?:face|vers toi))|je te tourne le dos|je me penche (?:en avant )?sur l[ae'] ?(?:table|bureau|dossier|accoudoir|comptoir)/],
    ["libre", /je me retourne[^.!?]{0,40}(?:face|vers toi)/],
    ["face", /je m'(?:allonge|etends)(?![^.!?]{0,30}(?:ventre|a cote|cotes?(?![a-z])|contre toi|pres|sur toi))|je me (?:laisse tomber|couche|rallonge)[^.!?]{0,20}sur le dos/],
    ["assise", /(?:je m'(?:assois|assieds|installe)|m'asseyant|m'installant)[^.!?]{0,14}(?:sur l[ae] (?:re)?bord|au bord|sur (?:la table|le bureau|le comptoir|le plan de travail))/],
    ["fellation", /je te suce|je suce (?:plus|encore|ta |ton |doucement|lentement)|(?:queue|bite|gland|verge|ton sexe)[^.!?]{0,25}(?:(?:dans|entre|de) (?:ma bouche|mes levres)|en bouche)/],
    // « commence directement à te sucer la queue », « je reprends ma succion », « les lèvres serrées autour de ta queue »
    ["fellation", /(?:commence|continue|recommence|remets|mets)[^.!?]{0,24} a te sucer|(?:reprends|poursuis|continue|ralentis|accelere) ma succion|(?:levres|bouche)[^.!?]{0,34}autour de (?:ta (?:queue|bite|verge)|ton (?:sexe|gland|membre))|ma langue[^.!?]{0,24}(?:de ton gland|(?:sur|autour de|le long de) (?:ta (?:queue|bite)|ton (?:sexe|gland)))/],
    ["fellation", /ma bouche[^.!?]{0,34}(?:t'aspire|t'avale|t'engloutit|te prend|se referme sur (?:toi|ta|ton gland))|je te (?:re)?prends (?:tout entier |entier |entierement |profondement )?(?:dans ma bouche|en bouche|entre mes levres)|(?<![a-z])je t'aspire(?![a-z])|je te prends[^.!?]{0,30}, ma bouche/],
    ["genoux", /je m'agenouille|je (?:me mets|tombe|me laisse tomber|glisse|descends) a genoux/],
    ["entre", /je (?:me (?:glisse|place|mets|installe|faufile|cale|positionne)|m'installe) (?:a genoux )?entre tes (?:jambes|cuisses|genoux)/],
    ["giron", /je (?:m'(?:assois|assieds|installe)|me (?:cale|pose|love))[^.!?]{0,30}(?:dos (?:contre|a) (?:ton torse|toi)|de dos)/],
    ["fin", /je me rhabille/],
    ["bouge", /je me (?:releve|leve)(?! sur mes genoux)/],
    ["debout", /(?:adossee|debout|dos) (?:contre|au) (?:le |la )?(?:mur|porte|table|meuble)/],
  ];
  const KNEEL = /(?:a|sur mes) genoux(?! craqu)|m'agenouille|accroupi|redescends|(?:me|m') ?(?:baisse|laisse (?:glisser|tomber|descendre))|je (?:glisse|descends|coule) (?:le long|entre|jusqu'a|contre tes jambes)|tete-beche|me retourne sur toi|te (?:rallonge|repousse|renverse|pousse)/;
  const HIMDOWN = /je te (?:bascule|renverse|pousse|allonge|plaque|fais (?:basculer|rouler))[^.!?]{0,40}(?:sur le dos|en arriere|vers l'arriere)/;
// « je te prends dans mes bras », « je m'enfonce dans le canapé » ne sont pas des actes
  const PEN0 = /(?:te|me) percut|(?:te |me |t'|m'|(?<![a-z])t)encul(?:e|es|er|ant)(?![a-z])|(?<!(?:doigts?|langue|mains?|pouce|index|bouche|levres) )gliss\w* (?:(?:a|de) nouveau |encore |lentement |doucement )?(?:en toi|en moi|dans (?:ta chatte|ma chatte|ton cul|mon cul))|penetr(?!er dans (?:la|le|l'))|enfonc\w*[^.!?]{0,40}(?:queue|bite|en toi|en moi|ta chatte|ton cul)|te prends(?= (?:plus|fort|encore|par derriere|violemment|sauvagement|lentement|brutalement|en levrette|debout|sur (?:le|la|ton))|[\s.,!*]*$)|(?:mes|tes|nos) va-et-vient|coups? de (?:reins|bassin)|(?:queue|bite|verge) (?:[^.!?,]{0,22} )?(?:en|dans|au fond de) (?:toi|moi|ta chatte|ma chatte|ton cul|mon cul)|(?:te|me) baise(?! (?:la|le|les) )|(?:te|me) defonc|m'empale|chevauche[- ]moi|retomb\w* sur (?:ta queue|ton sexe|ma queue|mon sexe)/;
  // « je glisse plus rapidement au fond de ton cul serré », « glissant ma queue, de plus en plus profondément dans ton cul » : la même chose, avec
  // d'autres mots entre les deux. Une main, une langue ou un regard dans la phrase : ce n'en est pas une.
  const INSIDE = /(?:dans|au fond de|jusqu'au fond de|a l'interieur de) (?:ton|ta|mon|ma) (?:petit |joli |gros |beau )?(?:cul|anus|chatte|vagin|fente)(?![a-z])|(?:en|au fond de) (?:toi|moi)(?![a-z])|a l'interieur(?! (?:de|du) (?!ton|ta|toi|mon|ma|moi))/, THRUST = /gliss|enfonc|plong|pouss|coulisse|rentr|penetr|continu|mart[e]l|pilonn|claqu|enfouis|introdu|(?:queue|bite|verge)(?![a-z])/, HANDS1 = /doigts?|pouce|index|langue|mains?(?![a-z])|bouche|regard|yeux|jouet|gode/;
  // « Tes doigts s'enfoncent en moi », « mon poignet à chaque va-et-vient », « sans la pénétrer », et même « je me laisse glisser à l'intérieur »
  // (elle entrait dans l'appartement) passaient pour l'acte : la note disait « c'est lui qui bouge en toi » (relecture de 45 conversations, 29/12)
  const ROD = /(?:queue|bite|verge|gland|m(?:on|a) sexe|ton sexe|membre|erection)(?![a-z])/, FING = /(?:doigts?|pouce|index|majeur|phalanges?|langue|mains?|poignet|paume|bouche|levres)(?![a-z])/, CRU = /(?:chatte|vagin|(?:ton|mon) cul|baise|encul|penetr|percut|defonc|empal)/,
    NOTPEN = /(?:(?<![a-z])(?:sans|pas|ni|jamais)(?![a-z])[^,.]{0,26}|(?:veux|voudrais|aimerais|envie|imagine|reve|besoin|hate|supplie|avant que)(?![a-z])[^.!?,;]{0,40})$/;
  /** hot : la scène est déjà intime ; sinon, il faut que ce soit dit en toutes lettres, et par le corps de l'un ou de l'autre. */
  function penIn(t, role, hot) {
    const r = new RegExp(PEN0.source, "g"); let m;
    while ((m = r.exec(t))) {
      if (!m[0]) { r.lastIndex++; continue; }
      const b = t.slice(Math.max(0, m.index - 80), m.index).split(/[.!?;\n*]/).pop(), near = b.split(",").pop(), z = m[0], rod = ROD.test(z) || ROD.test(near), self = /(?<![a-z])(?:je |j'|tu )(?:me |m'|te |t'|commence a |continue (?:de |a )|viens |vais )*$/.test(near);
      if (NOTPEN.test(near)) continue;
      if (!rod && (FING.test(z) || FING.test(near) && !self) || !rod && /va-et-vient/.test(z) && FING.test(b + z + t.slice(m.index, m.index + 50))) continue;
      if (!hot && !rod && !CRU.test(z) && !(self || /(?:^|et |puis |ensuite |alors )$/.test(near))) continue;
      return true;
    }
    return (t.match(/[^.!?;\n]+/g) || []).some((z) => { const k = INSIDE.exec(z); if (!k) return false; const b = z.slice(Math.max(0, k.index - 90), k.index), rod = /(?:queue|bite|verge|mon sexe)(?![a-z])(?![\s\S]*(?:doigts?|pouce|index|langue|jouet|gode)(?![a-z]))/.test(b);
      if (!THRUST.test(b) || NOTPEN.test(b.split(",").pop())) return false; if (rod) return true; if (HANDS1.test(b)) return false;
      return /^a l'interieur(?! de)/.test(k[0]) ? !!hot : hot || CRU.test(k[0]) && /(?<![a-z])(?:je |j'|tu )/.test(b); });
  }
  const PEN = { test: (t) => penIn(t, "", true) };
  // Mots ambigus (« percute plus fort », « va-et-vient », « si serré ») : comptés seulement pendant une scène déjà intime
  const PEN2 = /percut\w* (?:plus|encore|dure|profond)|va-et-vient|si serree?(?![a-z])|enfonc\w*[^.!?]{0,25}profond/;
  // Seul SON orgasme à lui (ou celui des deux ensemble) finit la scène : le sien à elle l'arrêtait net (« je jouis » pendant
  // un cunnilingus, puis « AUCUN nouveau geste sexuel » alors que le joueur continuait)
  const WANT = /(?:veux|voudrais|envie de|vais|vas|avant (?:de|que)|pas encore|retiens|retenir|sans|presque|pour que|jusqu'a ce que|donne[- ]moi|attends?|imagine|fais[- ]moi|faire)[^.!?]{0,24}$/;
  const HISEND = { user: /(?:jusqu'a|dans) (?:mon|notre) orgasme|(?:je|on) jouit?s?(?![a-z])|nous jouissons|j'ai joui|mon orgasme|nos orgasmes|j'ejacule|mon sperme|(?:me|m'y) (?:vide|repands?|deverse) (?:en|dans|sur|au fond)|je (?:decharge|gicle)|je finis (?:en toi|dans ta|sur (?:tes|ton))|explos\w*[^.!?]{0,20}(?:en toi|au fond|ensemble|dans ta)|jouissant (?:en toi|dans|avec toi|au fond|ensemble|a mon tour)|(?:nous|me) faisant (?:jouir|explos\w*)|orgasmes? (?:simultanee?s?|commun)|je viens (?:en toi|dans ta (?:chatte|bouche)|sur (?:tes seins|ton ventre|ton visage))/g,
    assistant: /je te laisse jouir|j'avale (?:tout|chaque goutte|jusqu'a la derniere)|(?:jusqu'a|dans) (?:ton|notre) orgasme|(?:tu|on) jouis?t?(?![a-z])|nous jouissons|ton orgasme|nos orgasmes|tu ejacules|ton sperme|tu te (?:vides|repands|deverses)/g };
  const CLIMAX2 = { user: /mes spasmes|viens de finir|on a bien merite une pause/, assistant: /tes spasmes|viens de finir|on a bien merite une pause/ }; // seulement si la scène était déjà intime
  // SON plaisir à elle : écrit par le joueur (« te faisant hurler mon nom, sous ton orgasme ») ou par elle. Il n'arrivait jamais : la scène
  // tournait en rond pendant vingt messages (Josiane Michaud, 29/12)
  const HERS = { user: /(?:sous|jusqu'a|dans|pendant|avec|par) ton orgasme|ton orgasme (?:arrive|explose|eclate|deferle|te |m')|(?:te |t')(?:fais|faisant|sens|sentant|vois|voyant|regarde|entends|entendant) (?:enfin |encore |alors )?jouir|(?<![a-z])tu (?:jouis|exploses|viens de jouir|as joui)(?![a-z])|(?<![a-z])jouis (?:pour|sur|avec|maintenant|contre|dans)(?![a-z])|nos orgasmes|jouissant sur (?:ma|mes|mon)/g,
    assistant: /(?<![a-z])je (?:jouis|viens de jouir|explose)(?![a-z])|(?<![a-z])mon orgasme|l'orgasme (?:me |m'|arrive|eclate|deferle|passe)|(?:me fais|m'as fait|me faisant) jouir|la jouissance (?:me |m'|arrive|eclate|deferle)|le plaisir (?:me (?:submerge|traverse|terrasse|depasse|foudroie)|m'emporte|eclate|explose)/g };
  const FONDLE = /(?:mains?|doigts?|pouce|paume|langue)(?![a-z])[^.!?]{0,60}(?:ta chatte|ton clito\w*|ta fente|ton intimite|(?:dans|sous|a l'interieur de) ta (?:petite )?(?:culotte|lingerie)|(?:dans|sous) ton (?:petit )?(?:string|tanga))/;
  const FONDLE2 = /(?:caress|frott|mass|titill|taquin)\w*[^.!?,]{0,26}(?:ta chatte|ton clito\w*|ta fente|ton intimite|ton sexe)/;
  const NOTYET = /(?:veux|voudrais|envie|vais|vas|va|avant|pas encore|presque|proche|bord|pour que|jusqu'a ce que|attends?|imagine|(?<![a-z])ne|si tu|quand tu|crois)(?![a-z])[^.!?,;]{0,30}$/;
  const peak = (n) => n.r >= 6 || n.r >= 4 && n.r + n.h >= 7;
  const herClimax = (t, role) => { const r = new RegExp(HERS[role].source, "g"); let m; while ((m = r.exec(t))) if (!NOTYET.test(t.slice(Math.max(0, m.index - 44), m.index))) return true; return false; };
  // Ce qu'elle reçoit de lui, et ses coups plus forts : l'un et l'autre la rapprochent
  const GIVES = /(?:doigts?|pouce|langue|bouche|levres|main|caress\w*|lech\w*)[^.!?]{0,60}(?:ta chatte|ton clito|ta fente|ton intimite|en toi|ta culotte|sur mes doigts)/, HARDER = /plus (?:fort|vite|profond|rapide|intense|puissant)|sauvage|puissan|frenetiqu|violem|accel|intensif|brutal/;
  // « Ta queue pulse dans ma main » : il est excité, il n'a pas fini
  const PULSE = /(?:queue|bite)[^.!?]{0,15}puls(?:ant|e) (?:au fond de toi|en toi)/;
  function hisClimax(t, role) { if (role === "user" && PULSE.test(t) && !RELAUNCH.test(t)) return true; const r = new RegExp(HISEND[role].source, "g"); let m; while ((m = r.exec(t))) if (!WANT.test(t.slice(Math.max(0, m.index - 40), m.index))) return true; return false; }
  // Il se relève pour partir, ou il se relève pour continuer ?
  const LEAVE = /(?:chercher|prendre) (?:de l'eau|un verre|a boire|une? (?:verre|biere|cigarette|serviette|douche)|deux verres)|(?:boire|manger|fumer) (?:un|une|quelque)|vais (?:a la|dans la|sous la|prendre)|(?:remets|remonte|reboutonne|renfile|ramasse) (?:mon|ma|mes)|m'en vais|je pars|je rentre|on (?:frappe|sonne)|(?:telephone|porte) sonne|le (?:cafe|repas)/;
  // Vraie relance du joueur après la fin : un verbe d'action sexuelle, pas une simple mention du corps
  const RELAUNCH = /(?:je (?:te |t')?(?:re)?(?:penetre|percute|prends(?= (?:plus|fort|encore|par derriere|violemment|sauvagement|lentement|brutalement|en levrette|debout|sur (?:le|la|ton))|[\s.,!*]*$)|baise(?! (?:la|le|les) )|lech|leche|suce|doigte|masturbe|retourne|chevauche|enfonce)|je (?:recommence|continue de te|glisse (?:ma main|mes doigts)[^.!?]{0,20}(?:entre|dans|chatte|culotte)|caresse (?:tes seins|ta chatte|ton clito|tes fesses)|j'embrasse tes seins)|je continue (?:de|a|encore|plus|mes|toujours)(?![a-z])|je continue\s*$|mes (?:coups de|va-et-vient)|pas (?:encore )?(?:joui|fini)|encore une fois|j'ai (?:encore|deja) envie|on (?:recommence|remet ca)|(?:gliss|enfonc|rentr|entr|plong|remet|frott)\w* [^.!?]{0,20}(?:ma (?:queue|bite|verge|langue)|mon sexe|mes doigts)[^.!?]{0,25}(?:en toi|dans ta (?:chatte|culotte|bouche)|dans ton cul|entre tes (?:cuisses|jambes|fesses|levres)|sur ton clito|contre ta chatte)|(?:ma langue|ma bouche) sur (?:ton clito|ta chatte)|je te (?:fais (?:encore )?l'amour|deshabille)|(?:suces?|branles?|leches?|chevauches?|prends)[- ]moi|ecarte tes (?:cuisses|jambes)|j'ai envie de toi|j'en veux encore|deuxieme (?:round|fois)|suce-moi|chevauche-moi|viens sur moi|a quatre pattes|^(?:h+m+|oui|oh|,|\s)*(?:encore|continue)[\s.!]*$)/;
  // Une envie dite (« j'ai encore envie que ça recommence ») n'est pas un geste : elle ne relance la scène que si rien ne la retient
  const WISH = /encore une fois|j'(?:ai|en ai) (?:encore|deja) envie|j'ai envie de toi|j'en veux encore|on (?:recommence|remet ca)/g, HELD = /ne (?:doit|peut|faut|devrait|doi[st]|peux|devrais)[^.!?]{0,14}(?:plus|pas)(?![a-z])|un jour|plus tard|la prochaine fois|pas maintenant/;
  // « tu as du mal à marcher, tu as aimé ça, n'est-ce pas » : il en reparle, il ne recommence pas
  const RECALL = /tu as (?:bien |vraiment |tellement )?(?:aime|adore|joui|crie)|ca t'a plu|c'etait|(?:du )?mal a marche|endolori|comme (?:tout a l'heure|hier|cette nuit|ce matin)|tu te souviens/, DOES = /(?<![a-z])(?:je|j')(?:(?: |')(?:te|t'|me|m'|y|la|le))*(?: |')?(?:gliss|enfonc|penetr|prends|repren|recommenc|encul|baise|plaqu|retourn|soulev|relev|caress|embrass|lech|suc|pos|remet|rentr|continu|attrap|saisi)/;
  const recall = (t) => RECALL.test(t) && !DOES.test(t);
  const relaunch = (t) => !recall(t) && relaunch0(t);
  const relaunch0 = (t) => RELAUNCH.test(t) && (RELAUNCH.test(t.replace(WISH, " ")) || !HELD.test(t) || /(?<![a-z])(?:maintenant|tout de suite)(?![a-z])/.test(t));
  // Remonter sur lui à sa demande, le plaquer au mur : la scène repart
  const UPON = /(?<!(?:je|j'y|qui|main|bouche|langue)) (?:re)?monte (?:sur moi|encore|donc|alors|vite|belle)|(?:^|,)(?:re)?monte (?:sur moi|encore|donc|alors|vite|belle)|^(?:alors |allez |oui )*remonte[ .!]*$/, AGAIN = /(?:te |t')(?:re)?(?:plaqu|coll)(?:e|er)[^.!?]{0,20}(?:au|contre le) mur/;
  // Au revoir : ce n'est plus une scène intime, même si une envie vient d'être dite
  const BYE = /(?<![a-z])(?:bonne (?:soiree|nuit|journee|fin de (?:soiree|journee)|route)|au revoir|a (?:demain|bientot|la prochaine)|rentre bien|(?:va|cas|vas|file) (?:vite |donc )?(?:le |la )?(?:retrouver|rejoindre))(?![a-z])/;
  const STOPHER = /c'est (?:termine|fini)(?! de)|on (?:arrete|s'arrete) (?:la|ici)|je (?:dois|devrais|vais devoir) (?:y aller|rentrer|partir|m'en aller)|il faut que (?:je (?:rentre|parte|file)|j'y aille)|je rentre (?:chez|maintenant|retrouver)|(?:marc|mon mari|il) (?:m'attend|attendra)/;
  const talk = (m) => m && (m.role === "user" || m.role === "assistant") && clean(m.content);
  const evs = (list, t) => { const out = []; for (const [k, re] of list) { const r = new RegExp(re.source, "g"); let m; while ((m = r.exec(t))) { out.push({ k, at: m.index }); if (!m[0]) r.lastIndex++; } } return out.sort((a, b) => a.at - b.at); };
  const supIn = (t, body) => { const r = new RegExp("(?:sur|contre|bord (?:du|de la)|dossier du|bras du|dans)(?: (?:le|la|l'|un|une|ce|cette))? ?(" + FURN + ")(?![a-z])", "g"); let m, k = ""; while ((m = r.exec(t))) { const s = t.slice(Math.max(0, m.index - 90), m.index + m[0].length); if (body.test(s)) k = m[1]; } return k ? FKEY[k] || k : ""; };
  const BODY_U = /(?:te |t'|me |m'|toi|moi|mes mains|tes |assis|allong)/, BODY_A = /(?:je m'|je me |je te |t'asseoir|t'allonger|m'asseyant|m'allongeant|mes mains|mes genoux|je suis (?:assise|allongee))/;

  // « au bord de la piscine » : les mots de l'histoire, pas « au bord du meuble »
  const edgeOf = (t, role) => { const l = [...String(t).replace(/[’‘]/g, "'").matchAll(/(?:au|sur le|le) (?:re)?bord (de la |du |de l'|d'une? |de (?:ton |mon |notre ))([a-zà-ÿœ]+(?: de travail)?)/gi)].pop(); if (!l) return ""; const a = l[1].toLowerCase(); return (role === "assistant" ? a : a.replace("mon", "§").replace("ton", "mon").replace("§", "ton")) + l[2].toLowerCase(); };
  // Ils se déplacent sans qu'on sache comment ils s'installent : l'ancienne position ne vaut plus, et on n'en invente pas une autre
  const GOES = { user: /(?<![a-z])(?:je |et |puis )(?:t'(?:entraine|emmene|emporte)|te (?:guide|porte|conduis|tire) (?:vers|jusqu|dans (?:la|le|ma|mon|l'))|me laisse (?:aller|glisser|tomber|porter|guider)|m'adosse|me (?:cale|laisse) contre|sors de l'eau|recule)(?![a-z])/, assistant: /(?<![a-z])(?:je |et )(?:t'(?:entraine|emmene)|te (?:guide|pousse|conduis|tire|ramene) (?:doucement |lentement )?(?:vers|jusqu|dans (?:la|le|ma|mon|l'))|sors de l'eau)(?![a-z])/ };
  /** Applique un message à l'état. known = meubles déjà cités dans l'histoire. */
  function step(s, role, raw, i, known) {
    const t = fold(clean(raw)).replace(/alcontre/g, "  contre").replace(/(?<![a-z])m (?=queue|bite|verge)/g, "ma ").replace(/(?<![a-z])saligne(?=(?:nt)? (?:devant|contre|avec))/g, "aligne "); if (!t) return s;
    const n = Object.assign({}, s), narr = role === "user" ? t : t.replace(/«[^»]*»/g, (x) => " ".repeat(x.length)).replace(/\([^()]*\)/g, (x) => " ".repeat(x.length));
    for (const e of evs(role === "user" ? U : A, narr)) {
      // « je me relève sur toi, capture tes lèvres… » : il change de place, la scène continue. Elle ne s'arrête que s'il a déjà
      // fini, ou s'il se relève pour autre chose (chercher de l'eau, se rhabiller, partir)
      if (e.k === "bouge") {
        if (role === "assistant" && n.phase === "acte" && /je me releve[^.!?]{0,25}(?:retomb|et retombe|puis)/.test(narr)) continue;
        n.lie = false;
        if (n.phase === "acte" && n.climax < 0 && !LEAVE.test(narr)) { if (/^(?:fellation|cunni|genoux)$/.test(n.act) || n.pos === "fellation") { n.act = ""; if (n.pos === "fellation") n.pos = ""; } n.by = role; n.i = i; continue; }
        e.k = "fin";
      }
      if (e.k === "fin") { if (n.phase !== "") n.phase = "apres"; n.pos = ""; n.act = ""; n.by = role; n.i = i; continue; }
      // Portée ou penchée contre le mur, « mon dos contre le mur » n'est pas « debout face à face »
      if (e.k === "debout" && role === "assistant" && /^(?:mur|portee|derriere)$/.test(n.pos)) continue;
      if (e.k === "debout") { if (n.phase !== "acte" && !(role === "user" && U.find((x) => x[0] === "cunni")[1].test(narr))) continue; n.act = ""; n.pos = "debout"; n.by = role; n.i = i; continue; }
      if (e.k === "fellation" && role === "assistant" && /^(?:debout|mur|portee|dessus|derriere|cuillere)$/.test(n.pos) && !KNEEL.test(narr)) continue; // elle se croyait encore à genoux
      // À genoux devant lui : une posture. Ce qu'elle y fait n'est noté que quand c'est écrit (et s'agenouiller près du feu n'est pas un acte)
      if (e.k === "genoux" || e.k === "entre") { if (n.phase !== "acte") continue; const oral = n.act === "fellation"; n.kn = e.k === "genoux"; n.en = e.k === "entre"; n.mid = false; n.lie = n.lie && e.k === "entre"; if (oral) { n.by = role; n.i = i; continue; } n.act = n.act === "caresses" ? n.act : ""; n.pos = e.k; n.by = role; n.i = i; continue; }
      if (e.k === "libre") { if (n.pos === "derriere") { n.pos = ""; n.by = role; n.i = i; } continue; }
      // Sa langue ne change pas où elle est installée
      if (e.k === "cunni") { n.act = "cunni"; const over = /(?:sur|devant|au-dessus de) (?:mon|ton) visage|(?<![a-z])(?:69|soixante-neuf|tete-beche)(?![a-z0-9])/.test(narr); n.tb = /(?<![a-z])(?:69|soixante-neuf|tete-beche)(?![a-z0-9])/.test(narr); if (over) n.pos = "dessus"; else if (!/^(?:assise|face|debout|mur|derriere)$/.test(n.pos)) n.pos = ""; n.by = role; n.i = i; if (n.phase !== "apres" || role === "user") n.phase = "acte"; continue; }
      if (role === "assistant" && n.phase === "apres") { if (e.k === "assise" || e.k === "face") continue; if (e.k !== "derriere") continue; }
      if (e.k === "derriere" && role === "assistant" && n.phase === "") continue;
      n.lift = e.k === "portee" || (e.k === "mur" && n.lift && /^(?:portee|mur)$/.test(n.pos)); // soulevée PUIS plaquée au mur
      if (/^(?:portee|mur|debout)$/.test(e.k)) { n.sup = ""; n.supBy = ""; }
      if (e.k === "fellation") { if (/a genoux|agenouill/.test(narr) || n.pos === "genoux") n.kn = true; if (/entre tes (?:cuisses|jambes)/.test(narr) || n.pos === "entre") n.en = true; } else { n.kn = false; n.en = false; }
      if (e.k === "assise") n.edge = edgeOf(clean(raw), role); n.mid = false; if (n.pos !== e.k) n.over = false;
      n.pos = e.k; n.by = role; n.i = i;
      if (e.k === "fellation" && !n.lie) n.lie = /couette|drap|oreiller|(?:pour te |te )reveill|rendors|rallong|reste allonge|entre tes (?:cuisses|jambes)|matelas/.test(t);
      if (/^(?:debout|mur|portee)$/.test(e.k)) n.lie = false;
      if (e.k === "fellation") { n.act = "fellation"; n.phase = "acte"; } else if (/^(?:cunni|fellation)$/.test(n.act)) n.act = "";
    }
    { const g = GOES[role].exec(narr); if (g && n.phase === "acte" && !(n.i === i && evs(role === "user" ? U : A, narr).some((e) => e.at > g.index)) && !(n.act === "penetration" && !/entraine|emmene|emporte|conduis|sors de/.test(g[0]))) { if (n.act !== "fellation" && n.act !== "cunni") n.pos = ""; n.kn = false; n.mid = false; n.lift = false; n.free = i; n.by = role; n.i = i; } }
    // Il est entre ses cuisses : écrit par l'un ou par l'autre
    if ((role === "user" ? /entre tes (?:cuisses|jambes)|tes jambes[^.!?]{0,30}(?:ma taille|mes hanches|autour de moi)/ : /entre mes (?:cuisses|jambes)|mes (?:jambes|cuisses)[^.!?]{0,34}(?:ta taille|tes hanches|autour de toi)/).test(narr)) n.mid = true;
    if ((role === "user" ? /(?:au-dessus de|allonge\w* sur|penche sur|couche\w* sur|viens sur|glisse sur|place sur|remonte (?:sur|contre)) toi|releve sur toi/ : /(?:au-dessus de|allonge sur|penche sur|couche sur|viens sur) moi|sous toi|(?:sous )?ton poids/).test(narr)) n.over = true;
    // Une posture d'il y a longtemps, notée pendant qu'on parlait, ne vaut plus quand la scène devient intime
    if (s.phase === "" && n.phase === "acte" && n.pos && n.pos === s.pos && i - n.i > 5) n.pos = "";
    // Sa bouche le quitte : ce n'est plus en cours
    if (role === "assistant" && n.act === "fellation" && /je (?:retire|releve|eloigne|ecarte|detache) (?:lentement |doucement )?m(?:a|es) (?:bouche|levres|tete)|ma bouche (?:te quitte|quitte ta)|mes levres (?:te quittent|quittent ta)/.test(narr) && !/(?:repren|replong|recommenc|redescend|puis je te suce)/.test(narr)) { n.act = ""; if (n.pos === "fellation") n.pos = n.kn ? "genoux" : n.en ? "entre" : ""; n.by = role; n.i = i; }
    // Elle se redresse : elle n'est plus à genoux, la bouche sur lui (la note le répétait encore deux messages plus tard)
    if (role === "assistant" && n.act === "fellation" && /je (?:me redresse|remonte (?:sur|contre|vers) toi)/.test(narr) && !/(?:repren|replong|recommenc|redescend)/.test(narr)) { n.act = ""; if (n.pos === "fellation") n.pos = ""; n.by = role; n.i = i; }
    if (role === "assistant" && HIMDOWN.test(narr) && n.phase === "acte" && n.pos !== "dessus") { n.pos = "dessus"; n.by = role; n.i = i; }
    const hot0 = n.phase === "acte", pen = penIn(narr, role, hot0) || hot0 && (narr.match(/[^.!?;\n]+/g) || []).some((z) => PEN2.test(z) && (!FING.test(z) || ROD.test(z) && !/va-et-vient/.test(z)) && !(n.act === "cunni" || n.act === "fellation") );
    if (pen && !(role === "assistant" && n.phase === "apres")) { if (!(role === "user" && n.phase === "apres" && (recall(t) || !relaunch(t) && !pen))) { n.act = "penetration"; n.phase = "acte"; } }
    // Meuble : le joueur fait foi ; elle peut en nommer un premier, ou s'y déplacer s'il existe déjà dans l'histoire
    const f = supIn(narr, role === "user" ? BODY_U : BODY_A);
    if (f && !(role === "assistant" && n.pos === "debout") && (role === "user" || !n.sup || (known.has(f) && n.supBy !== "user") || /(?:chambre|t'entraine|t'emmene|on va|on roule|on glisse)/.test(narr))) { n.sup = f; n.supBy = role; }
    // Sa main dans ta culotte : la scène est intime, même avant la suite. Elle restait « une conversation » pendant dix messages (Jade Bernard, 29/12)
    if (role === "user" && n.phase === "" && !/je retire ma|(?<![a-z])(?:veux|voudrais|aimerais|envie|imagine|reve|pourrais)[^.!?]{0,30}$/.test(t.slice(0, Math.max(0, t.search(FONDLE.test(t) ? FONDLE : FONDLE2)))) && (FONDLE.test(t) || FONDLE2.test(t))) { n.phase = "acte"; n.act = "caresses"; n.by = role; n.i = i; }
    // Fin : orgasme écrit ; reste fini tant que le joueur ne relance pas vraiment
    if ((n.phase !== "" || pen || role === "user") && hisClimax(narr, role) || (n.phase !== "" && CLIMAX2[role].test(t))) { n.climax = i; n.phase = role === "user" && !/puls|j'ai joui|viens de/.test(narr) ? "climax" : "apres"; if (n.phase === "apres") n.since = i; }
    else if (n.phase === "climax") { n.phase = "apres"; n.since = i; }
    if (n.climax === i && role === "user") n.both = herClimax(t, "user");
    // Son plaisir à elle : la scène est bien intime, et elle continue
    else if (n.phase === "" && (role === "assistant" ? /(?:je jouis|mon orgasme)(?![a-z])/ : /(?:tu jouis|(?:ton|vos) orgasmes?)(?![a-z])/).test(t)) n.phase = "acte";
    if (role === "user" && n.phase === "apres" && (relaunch(t) || AGAIN.test(t) || UPON.test(t)) && n.since !== i) { n.phase = "acte"; n.since = -1; if (n.pos === "fellation" && !/suce[- ]moi|repren|remets|dans ta bouche|de me suc|continue de suc/.test(t)) n.pos = ""; }
    if (role === "user" && UPON.test(t) && n.phase === "acte") { n.pos = "dessus"; n.by = role; n.i = i; }
    // Elle dit que c'est fini, ou l'un des deux dit au revoir, sans acte en cours : retour au calme
    if (n.phase === "acte" && !n.act && (BYE.test(t) || role === "assistant" && STOPHER.test(t) && !/je veux que tu|prends-moi/.test(t))) { n.phase = ""; n.pos = ""; n.since = -1; n.climax = -1; }
    if (n.phase === "apres" && n.since < 0) n.since = i;
    // Où en est le plaisir : r = ses réponses pendant qu'elle reçoit, g = pendant qu'elle donne, h = les fois où il accélère
    if (n.phase !== "acte") { n.r = 0; n.g = 0; n.h = 0; n.touch = false; if (n.phase === "") n.her = -1; }
    else {
      const got = /^(?:penetration|cunni)$/.test(n.act);
      if (role === "user") { n.touch = GIVES.test(t) && !/je retire/.test(t) || !!s.touch && n.act === "caresses" && /mes doigts|mon pouce|ma main|continu|encore|jouir|proche/.test(t) && !/je (?:retire|enleve)|j'arrete/.test(t); if (HARDER.test(t)) n.h++; if (n.pos !== s.pos) n.g = 0; }
      // (à ce stade, il lui a été demandé d'aller jusqu'au bout dans cette réponse : on repart de zéro, sinon ce serait redit à chaque fois)
      else if (got || n.touch) { if (peak(n)) { n.r = 0; n.h = 0; } else n.r++; n.g = 0; } else n.g++;
      n.recv = got || n.touch;
      if (herClimax(role === "user" ? t : narr, role)) { n.her = i; n.r = 0; n.g = 0; n.h = 0; n.since2 = 0; } else if (role === "assistant" && n.her >= 0) n.since2 = (n.since2 || 0) + 1;
    }
    if (n.phase === "apres") n.act = "";
    // Ses doigts à lui en elle, et rien d'autre en cours : des caresses
    if (n.phase === "acte" && !n.act && role === "user" && GIVES.test(t) && !/je retire/.test(t)) n.act = "caresses";
    return n;
  }
  const EMPTY = { pos: "", by: "", i: -1, sup: "", supBy: "", act: "", phase: "", since: -1, climax: -1, lift: false, her: -1, r: 0, g: 0, h: 0 };
  function known(list) { const k = new Set(); list.forEach((m) => { const r = new RegExp("(?<![a-z])(" + FURN + ")(?![a-z])", "g"); let x; const t = fold(clean(m.content)); while ((x = r.exec(t))) k.add(FKEY[x[1]] || x[1]); }); return k; }
  function state(messages) {
    const list = (Array.isArray(messages) ? messages : []).filter(talk).slice(-40);
    let s = Object.assign({}, EMPTY);
    list.forEach((m, i) => {
      s = step(s, m.role, m.content, i, known(list.slice(0, i)));
      if (/(?<![a-z])(?:le lendemain|quelques jours|plus tard dans la (?:soiree|journee))(?![a-z])/.test(fold(m.content))) s = Object.assign({}, EMPTY);
    });
    s.n = list.length; s.last = list.length ? list[list.length - 1].role : "";
    s.fresh = s.i === list.length - 1 && s.by === "user"; // position posée par son tout dernier message
    return s;
  }

  /** Phase après chaque message (« acte », « climax », « apres », « ») : pour savoir où un moment intime commence et finit. */
  function phases(messages) {
    const l = Array.isArray(messages) ? messages : [], none = new Set(); let s = Object.assign({}, EMPTY);
    return l.map((m, i) => { if (talk(m)) { s = step(s, m.role, m.content, i, none); if (/(?<![a-z])(?:le lendemain|quelques jours|plus tard dans la (?:soiree|journee))(?![a-z])/.test(fold(m.content))) s = Object.assign({}, EMPTY); } return s.phase; });
  }

  // ---------- Présence ----------
  // « Je sors par la porte, sans me retourner », puis à la réponse suivante « je retire ma main de ton torse » : son départ
  // n'était suivi que pour quelques tournures.
  const LEFT = /je sors(?= *(?:[.,;!*]|$|par la porte|sans|dehors|en (?:claquant|courant|silence)|sur le palier|dans (?:le couloir|la rue|la nuit|l'escalier)|de (?:chez toi|l'appartement|ton appartement|la maison|l'immeuble|ton bureau|la piece)|et (?:je )?(?:(?:re)?ferme|claque|m'en vais|pars|descends)))|je pars(?= *(?:[.,;!*]|$|sans|maintenant|vite|en (?:claquant|courant|silence)|de chez|et (?:je )?(?:ferme|referme)))|je m'en vais(?! (?:chercher|preparer|te |nous |voir|faire|prendre))|je quitte (?:la piece|l'appartement|ton appartement|la maison|chez toi|les lieux)/;
  // « La porte se referme derrière moi » : elle est partie, sauf si elle vient d'entrer
  const LEFT2 = /je (?:franchis (?:la porte|le seuil)|(?:re)?ferme la porte derriere moi|disparais(?= *(?:[.,;!*]|$|dans (?:la nuit|l'escalier|la rue))))|la porte (?:se referme|claque) (?:derriere|sur) moi/, ENTERS = /j'entre(?![a-z])|j'atteins la porte|je (?:rentre|penetre|m'avance|avance|me glisse|suis entree) (?:dans|a l'interieur|chez)|je passe le seuil|(?:m'ouvres|me fais entrer|m'invites|m'appelle\w*)|j'arrive|a l'interieur|face a toi|devant toi|vers toi/;
  const leftAt = (f) => LEFT.exec(f) || (ENTERS.test(f) ? null : LEFT2.exec(f));
  const BACK = /je (?:reviens|rouvre la porte|refrappe|fais demi-tour|remonte les marches|rentre a nouveau|te rejoins|frappe a (?:ta|la) porte|sonne)|tu (?:reviens|me rattrapes)|on se retrouve|j'ouvre la porte/;
  // Il la touche, ou il dit l'avoir encore contre lui : elle est là
  const HOLDS = /(?<![a-z])(?:te |t')(?:rattrap|retien|retens|attrap|embrass|serr|prend|plaqu|soulev|caress|enlac|tir|coll)\w*|(?:ma|mes) mains? (?:[a-z]+ ){0,2}(?:sur|sous|dans|contre) (?:ta|ton|tes) (?!main)|je retiens (?:ta|tes) mains?|(?:contre|dans) (?:moi|mes bras)/;
  /** { gone: elle est sortie, bye: son dernier message à lui est un au revoir, left: sa phrase de départ } */
  function presence(messages) {
    const l = (Array.isArray(messages) ? messages : []).filter(talk).slice(-14); let gone = false, left = "", heard = false;
    l.forEach((m) => {
      if (m.role === "user") heard = true; else if (!heard) return; // son accueil plante le décor (« je m'en vais… enfin, dès que »)
      const raw = clean(m.content), t = fold(raw), narr = m.role === "user" ? t : t.replace(/«[^»]*»/g, (x) => " ".repeat(x.length)).replace(/\([^()]*\)/g, (x) => " ".repeat(x.length));
      if (m.image || /t'envoie une photo/.test(t)) return;
      if (m.role === "user") { if (/(?<![a-z])(?:le lendemain|quelques jours|plus tard)(?![a-z])/.test(t) || HOLDS.test(t.replace(/baiser[^.!?]{0,12} (?:de la main|de loin)/, " ")) || BACK.test(t)) { gone = false; left = ""; } return; }
      const e = leftAt(narr), b = BACK.exec(narr); if (b && (!e || b.index > e.index)) { gone = false; left = ""; } else if (e) { gone = true; left = (raw.slice(e.index).match(/^[^.!?…*]{3,80}/) || [""])[0].trim(); }
    });
    const u = l.filter((m) => m.role === "user").pop();
    return { gone, left, bye: !!u && BYE.test(fold(clean(u.content))) };
  }

  // ---------- Rappel pour la consigne ----------
  const SUP = { canape: ["canapé", "m"], lit: ["lit", "m"], table: ["table", "f"], bureau: ["bureau", "m"], comptoir: ["comptoir", "m"], "plan de travail": ["plan de travail", "m"], fauteuil: ["fauteuil", "m"], chaise: ["chaise", "f"], sol: ["sol", "m"], commode: ["commode", "f"], lavabo: ["lavabo", "m"], siege: ["siège", "m"], escalier: ["escalier", "m"], baignoire: ["baignoire", "f"], douche: ["douche", "f"] };
  const LABEL = { face: "missionnaire", derriere: "levrette", dessus: "chevauchée", assise: "table", cunni: "cunnilingus", debout: "debout face à face", fellation: "fellation", portee: "portée", mur: "mur", cuillere: "cuillère", genoux: "à genoux devant lui", entre: "entre ses jambes", giron: "assise sur lui, dos contre lui" };
  const TXT = {
    face: "tu es allongée SUR LE DOS",
    derriere: "tu lui tournes le dos, il est DERRIÈRE toi : tu ne vois pas son visage (sauf en tournant la tête par-dessus ton épaule), tu ne touches ni son torse ni ses épaules",
    dessus: "tu es SUR lui, face à lui, c'est toi qui bouges ; il est allongé ou assis sous toi : il est déjà sur le dos, il n'est ni sur toi ni derrière toi",
    assise: "tu es assise au bord", genoux: "tu es à genoux devant lui", entre: "tu es entre ses jambes, face à lui", giron: "tu es assise sur lui, ton dos contre son torse : il est DERRIÈRE toi, tu ne vois pas son visage sans tourner la tête",
    debout: "vous êtes debout, face à face : tu n'es plus à genoux ni allongée",
    fellation: "ta bouche est sur sa queue ; il n'est pas en toi, pas de baiser sur sa bouche en même temps",
    portee: "il te porte, tes jambes autour de sa taille, face à face ; personne n'est allongé",
    mur: "vous êtes debout, toi dos au mur, face à lui ; pas de lit, personne n'est allongé",
    cuillere: "vous êtes allongés sur le côté, lui derrière toi, son torse contre ton dos",
  };
  // Répété à chaque message, « tu peux l'embrasser, t'agripper à ses épaules, serrer tes jambes autour de lui » était pris
  // pour une consigne : les trois mêmes gestes dans chaque réponse. La position se dit donc en faits, et en deux mots
  // quand elle n'a pas changé.
  const SHORT = { face: "toi allongée SUR LE DOS", derriere: "lui derrière toi, tu lui tournes le dos", dessus: "toi SUR lui, face à lui, c'est toi qui bouges", assise: "toi assise au bord", genoux: "toi à genoux devant lui", entre: "toi entre ses jambes, face à lui", giron: "toi assise sur lui, ton dos contre son torse", debout: "debout, face à face", fellation: "ta bouche sur lui", portee: "il te porte, face à face", mur: "debout, toi dos au mur, lui face à toi", cuillere: "allongés sur le côté, lui derrière toi" };
  /** Ce qu'on sait de plus, seulement si c'est écrit : au bord de quoi, lui entre ses cuisses, elle à genoux ou entre ses jambes. */
  const known2 = (s, short) => (s.pos === "face" ? (s.over || s.mid || s.act === "penetration" ? (short ? ", lui au-dessus, face à face" : ", lui au-dessus de toi, face à face : tu vois son visage. Il n'est PAS derrière toi ; pas de « par-dessus mon épaule », pas de quatre pattes") : "") : s.pos === "assise" ? (s.edge ? " " + s.edge : "") + (s.mid || s.act === "penetration" ? (short ? ", lui entre tes cuisses, face à toi" : ", jambes ouvertes, il est entre tes cuisses, face à toi") : "") : s.pos === "fellation" ? (s.kn ? (short ? ", toi à genoux devant lui" : " ; tu es à genoux devant lui") : s.en ? (short ? ", toi entre ses jambes" : " ; tu es entre ses jambes") : "") : "");
  function brief(s) {
    if (!s || s.phase !== "acte" || !SHORT[s.pos] && s.act !== "cunni" || s.n - 1 - s.i < 2) return "";
    if (s.pos === "debout" && (!s.act || s.act === "caresses")) return "Vous êtes toujours debout, face à face, vos visages à la même hauteur : ta bouche n'atteint pas son sexe, tes mains oui.";
    if (s.pos === "fellation" && s.lie) return "Vous n'avez pas bougé : lui allongé sur le dos, toi entre ses jambes, ta bouche sur lui.";
    const w = where(s), t = s.act === "cunni" ? "sa bouche est sur toi, tu reçois" : s.lift ? "il te porte" + (s.pos === "mur" ? ", dos au mur" : "") + ", ses mains sous tes fesses, tes jambes autour de lui" : SHORT[s.pos] + known2(s, true); return "Vous n'avez pas bougé" + (w ? ", " + w : "") + " : " + t + ".";
  }
  // (à genoux devant lui : c'est lui qui est sur le canapé, pas « vous »)
  const where = (s) => { const f = /^(?:genoux|entre)$/.test(s.pos) || s.pos === "fellation" && s.kn ? null : SUP[s.sup]; return f ? "sur " + (f[1] === "f" ? "la " : "le ") + f[0] : ""; };
  /** Description de la position (null si rien d'établi). */
  function position(s) {
    if (!s || s.phase === "apres" || !(s.pos && TXT[s.pos]) && s.act !== "cunni") return null;
    // Hors scène intime : assise sur la table ou sur ses genoux, ce n'est qu'une posture
    if (s.phase === "" && /^(?:assise|fellation|derriere|cunni|cuillere|genoux|entre|giron|)$/.test(s.pos)) return null;
    if (s.phase === "" && s.pos === "face") return ["allongée sur le dos", null, "Tu es allongée sur le dos" + (where(s) ? ", " + where(s) : "") + ", lui tout près de toi, face à toi ; rien de plus pour l'instant."];
    let t = s.phase === "" && s.pos === "dessus" ? "tu es assise sur lui, face à lui ; vos visages sont proches, rien de plus pour l'instant" : (TXT[s.pos] || "") + known2(s); const w = where(s);
    if (s.act === "cunni" && s.pos === "dessus") return [s.tb ? "tête-bêche" : "cunnilingus", null, (w ? "Vous êtes " + w + ". " : "") + (s.tb ? "Vous êtes tête-bêche, toi au-dessus : sa bouche est sur toi, la tienne sur lui." : "Il est allongé sur le dos, tu es à genoux au-dessus de son visage, sa bouche sur toi : pas de baiser sur sa bouche en même temps. C'est LUI qui te lèche, toi tu reçois : tu ne le lèches pas, et tes mains sont dans ses cheveux ou devant toi, son sexe est derrière toi, hors de portée.")];
    if (s.pos === "debout" && (!s.act || s.act === "caresses")) return ["debout, face à face", null, "Vous êtes debout tous les deux, face à face, " + (s.by === "user" ? "parce qu'il vient de te relever : " : "") + "vos visages sont à la même hauteur. Ta bouche atteint la sienne, son cou, son oreille ; son sexe, ce sont tes mains qui l'atteignent. Pour le reprendre en bouche, il faudrait te remettre à genoux, et on te verrait le faire."];
    if (s.pos === "fellation" && s.lie) return ["fellation", null, "Il est allongé sur le dos, au lit ; tu es entre ses jambes, ta bouche sur sa queue : pas de baiser sur sa bouche en même temps. C'est TOI qui le suces, lui reçoit."];
    if (s.act === "cunni") t = (s.pos === "face" ? "tu es allongée sur le dos" : s.pos === "debout" || s.pos === "mur" ? "tu es DEBOUT, lui à genoux devant toi" : s.pos === "assise" ? "tu es assise" + (s.edge ? " au bord " + s.edge : "") + ", jambes ouvertes" : s.pos === "derriere" ? "tu lui tournes le dos" : "") + ", sa tête est entre tes cuisses, sa bouche sur toi : pas de baiser sur sa bouche en même temps"; t = t.replace(/^, /, "");
    // Qui fait quoi : le modèle renvoyait au joueur ses propres gestes
    const who = { cunni: "C'est LUI qui te lèche, toi tu reçois : tu ne le suces pas et tu ne descends pas au sol", fellation: "C'est TOI qui le suces, lui reçoit", penetration: s.pos === "dessus" ? "C'est TOI qui bouges sur lui" : "C'est LUI qui bouge en toi, toi tu reçois ses coups" }[s.act];
    if (who) t += ". " + who;
    if (s.lift && /^(?:mur|portee)$/.test(s.pos)) t = (s.pos === "mur" ? "tu es dos au mur, SOULEVÉE : " : "") + "ses mains te portent sous les fesses, tes jambes sont autour de sa taille, face à face ; tu tiens à ses épaules, tu ne touches pas le sol et ses mains ne sont pas libres" + (who ? ". " + who : "");
    return [s.act === "cunni" ? "cunnilingus" : s.phase === "" && s.pos === "dessus" ? "assise sur tes cuisses" : LABEL[s.pos], null, (w ? "Vous êtes " + w + (s.sup !== "lit" ? " (pas de lit, pas de matelas, pas de draps)" : "") + ". " : "") + t.charAt(0).toUpperCase() + t.slice(1) + "."];
  }
  /** Fin de scène : ce qu'elle doit faire maintenant. */
  function phaseNote(s) {
    if (!s) return "";
    if (s.phase === "climax") return " Tu jouis MAINTENANT, dans cette réponse : décris ton plaisir puis le souffle qui retombe ; ne relance rien ensuite.";
    if (s.phase !== "apres") return "";
    const k = Math.max(0, s.n - 1 - s.since), at = where(s) && k <= 2 ? " Vous êtes encore " + where(s) + "." : "";
    return k <= 2 ? at + " LA SCÈNE INTIME EST TERMINÉE : vous reprenez votre souffle. Tendresse, humour, émotion, gêne ou fierté selon ton caractère ; vous vous relevez, vous vous rhabillez, vous parlez. AUCUN nouveau geste sexuel, aucun ordre (« allonge-toi »…), même si tu es audacieuse : ton audace passe par l'humour et la franchise."
      : " LA SCÈNE INTIME EST FINIE depuis plusieurs messages : retour à la vraie histoire. Parle d'autre chose, avance le scénario (ce qui vous a réunis, les autres personnages, ce qui risque d'arriver, un projet, une confidence). Aucune relance ni allusion sexuelle de ta part tant qu'il ne relance pas clairement.";
  }

  // ---------- Correction de la réponse ----------
  const L = "(?<![\\wÀ-ÿ])", R = "(?![\\wÀ-ÿ])", rx = (x, f) => new RegExp(L + "(?:" + x + ")" + R, f || "gi");
  const keepCase = (from, to) => (/^[A-ZÀ-Ý]/.test(from) ? to.charAt(0).toUpperCase() + to.slice(1) : to);
  const SWAP = {
    face: [["je tourne la tête (?:vers toi )?par-dessus mon épaule", "je plante mes yeux dans les tiens"], ["(?:je te regarde|en te regardant|un regard) par-dessus mon épaule", "je te regarde droit dans les yeux"], [",? ?par-dessus mon épaule", ""], ["(?:reculant|en reculant|je recule) (?:les hanches |mes hanches |mes fesses |le bassin )?contre toi", "le bassin levé vers toi"],
      ["(?<=(?:toi|tu es|tu restes|là|te sentir|te sens|sentir),? (?:là,? )?)(?:juste )?derrière moi", "sur moi"], ["le visage (?:écrasé|enfoui|enfoncé|plaqué) (?:contre|dans) (?:le tissu|les coussins|les draps|l'oreiller|le canapé|le matelas)", "la tête renversée dans les coussins"], ["les avant-bras (?:enfoncés|appuyés|posés) (?:dans|sur) (?:les coussins|le tissu|le canapé|les draps|le matelas)", "les bras abandonnés autour de toi"], ["à quatre pattes", "offerte sous toi"], ["(?:dos|le dos tourné) à toi", "face à toi"], ["tu es sous moi", "tu es sur moi"], ["contre mes fesses", "contre mes cuisses"]],
    derriere: [["(?:je te regarde|en te regardant|je te fixe)(?: droit)? dans les yeux", "je te regarde par-dessus mon épaule"], ["les mains (?:posées |agrippées )?(?:sur|à) (?:tes épaules|ton torse|tes pectoraux)", "les mains agrippées devant moi"], ["(?:mes|les) jambes (?:autour|nouées autour|serrées autour) de (?:ta taille|toi|tes hanches)", "les cuisses écartées"], ["mes bras autour de (?:ton cou|tes épaules)", "mes doigts crispés devant moi"], ["tu es (?:sur|au-dessus de) moi", "tu es derrière moi"]],
    dessus: [["je tourne la tête (?:vers toi )?par-dessus mon épaule", "je baisse les yeux vers toi"], [",? ?par-dessus mon épaule", ""], ["(?<=(?:toi|tu es|tu restes|là|te sentir|te sens|sentir),? (?:là,? )?)(?:juste )?derrière moi", "sous moi"], ["(?:sous|écrasée sous) ton poids", "contre toi"], ["tu es (?:sur|au-dessus de) moi", "tu es sous moi"], ["(?:reculant|en reculant) contre toi", "ondulant contre toi"]],
  };
  SWAP.mur = [["je me recroqueville contre le mur", "je me cambre contre le mur"], ["je me recroqueville", "je m'accroche à toi"], ["(?<=(?:toi|tu es|tu restes|là|te sentir|te sens|sentir),? (?:là,? )?)(?:juste )?derrière moi", "contre moi"], [",? ?par-dessus mon épaule", ""]]; SWAP.portee = SWAP.mur;
  const SOFT = { canape: ["les coussins", "le coussin"], lit: ["les draps", "l'oreiller"], fauteuil: ["les accoudoirs", "le dossier"] };
  /** « le matelas » → « le canapé », « du lit » → « de la table »… avec les articles. */
  function furniture(t, s, userTxt) {
    const f = SUP[s.sup]; if (!f || s.sup === "lit" && !/canap|sofa/i.test(t)) return t;
    if (s.sup !== "lit" && /(?<![a-z])(?:lit|matelas|draps|chambre)(?![a-z])/.test(fold(userTxt))) return t;
    if (/(?<![a-z])(?:chambre|t'entraine|t'emmene|on va|viens dans)(?![a-z])/.test(fold(t))) return t;
    const fem = f[1] === "f", art = (a) => { const k = a.toLowerCase().trim(); return ({ le: fem ? "la " : "le ", la: fem ? "la " : "le ", "l'": fem ? "la " : "le ", du: fem ? "de la " : "du ", "de la": fem ? "de la " : "du ", au: fem ? "à la " : "au ", "à la": fem ? "à la " : "au ", ce: fem ? "cette " : "ce " }[k] || a); };
    const from = s.sup === "lit" ? "canapé|sofa" : "lit|matelas";
    let out = t.replace(new RegExp(L + "(le |la |du |de la |au |à la |ce )(" + from + ")" + R, "gi"), (m, a) => keepCase(m, art(a) + f[0]));
    if (s.sup !== "lit") {
      const so = SOFT[s.sup] || ["le bord " + (fem ? "de la " : "du ") + f[0], "le bord " + (fem ? "de la " : "du ") + f[0]];
      out = out.replace(new RegExp(L + "(?:les |aux |des )(?:draps|couvertures)" + R, "gi"), (m) => keepCase(m, /^aux/i.test(m) ? (/^les/.test(so[0]) ? so[0].replace(/^les /, "aux ") : so[0].replace(/^le /, "au ")) : so[0])).replace(new RegExp(L + "l'oreiller" + R, "gi"), (m) => keepCase(m, so[1])).replace(new RegExp(L + "la tête d(?:e|u) (?:lit|canapé)" + R, "gi"), "le dossier");
      if (!/^(?:table|bureau|comptoir|plan de travail)$/.test(s.sup)) out = out.replace(/((?:re)?bord) (?:de la table|du bureau|du comptoir|du plan de travail)/gi, (m, b) => b + (fem ? " de la " : " du ") + f[0]);
    }
    return out;
  }
  // Conjugaison « il » → « tu » (joueur)
  const IRR = { a: "as", est: "es", va: "vas", fait: "fais", dit: "dis", veut: "veux", peut: "peux", vaut: "vaux", "connaît": "connais", "paraît": "parais", "plaît": "plais" };
  const to2 = (v) => IRR[v] || (/(?:e|end|and|ond|ord|erd)$/.test(v) ? v + "s" : /ra$/.test(v) ? v + "s" : /[^s]t$/.test(v) ? v.replace(/t$/, "s") : "");
  const OTHER = /(?<![\wÀ-ÿ])(?:elle|elles|ils|(?:mon|ton|son|ma|ta|sa|le|la) (?:père|mère|mari|ex|fils|fille|frère|sœur|patron|copain|copine|amie?|meilleure amie|compagne|femme|voisin|voisine|collègue))(?![\wÀ-ÿ])/i;
  /** « Tu crois mener la danse, mais il se trompe » / « assurer derrière ses grands mots » : même personne, le joueur. */
  // Verbes de personne seulement : « tu poses ton verre et il tombe » n'est pas le joueur
  const MIND = /^(?:croit|sait|pense|ignore|oublie|veut|comprend|cherche|espère|imagine|attend|voit|peut|doit|ose|perd|sent|joue|parle|sourit)$/i;
  const SELF_DAD = /(?:le|du|au) père de (?:ta|ma|ton|mon)(?: meilleure)? (?:amie|copine|pote)/gi;
  const MALE = /(?<![\wÀ-ÿ])(?:(?:mon|ton|son|le|un|notre) (?:ex|mari|père|papa|fils|frère|beau-père|patron|chef|copain|mec|oncle|cousin|collègue|voisin|ami|médecin|chien|chat|serveur|livreur)|(?:mon|ton) (?:ex-)?compagnon)(?![\wÀ-ÿ])/i;
  function samePerson(t, whole) {
    if (MALE.test(String(whole || "").replace(SELF_DAD, " "))) return t; // « le père de ma meilleure amie », c'est le joueur
    // « Il ne se retient pas longtemps, je te sens » : « il » et « te » dans la même phrase = la même personne
    if (/(?<![\wÀ-ÿ])(?:te|toi|ton|ta|tes|t')(?![\wÀ-ÿ])/i.test(t)) t = t.replace(/^([\s*]*)Il (ne |n')?(se |s')([a-zà-ÿ]+)(?![\wÀ-ÿ'])/, (m, b, ng, r, v) => { const w = to2(v); return !w || /^(?:agit|passe|trouve)$/.test(v) ? m : b + "Tu " + (ng || "") + (/^[aeiouyhéèê]/.test(w) ? "t'" : "te ") + w; });
    if (!/(?<![\wÀ-ÿ])(?:tu(?![\wÀ-ÿ])|t'(?:as|es|avais|étais|auras)(?![\wÀ-ÿ]))/i.test(t) || OTHER.test(t) || /(?<=\s)[A-ZÀ-Ý][a-zà-ÿ]{2,}/.test(t.replace(/^\s*[*«(]*\s*\S+/, ""))) return t;
    t = t.replace(/((?:quand|lorsqu'|parce qu'|pendant qu'|dès qu'|tant qu'|dès l'instant où|si|comme) ?)il (ne |n')?(est|était|a|avait) (?!tard|tôt|temps|midi|minuit|possible|impossible|vrai|clair|évident|question|inutile|difficile|facile|plu|neigé|fait|fallu|suffi)/gi, (m, j, ng, v) => j.replace(/qu'$/i, "que ").replace(/^si $/i, "si ") + "tu " + (ng || "") + ({ est: "es", "était": "étais", a: "as", avait: "avais" }[v.toLowerCase()]) + " ");
    return t.replace(/(,?\s(?:mais|et|puis|pourtant)\s)il (ne |n')?(se |s'|me |m'|le |la |l'|les )?([a-zà-ÿ]+)(?![\wÀ-ÿ])/gi, (m, j, ng, p, v) => { if (!/^(?:se |s')/i.test(p || "") && !MIND.test(v)) return m; if (/^s'agit/i.test((p || "") + v)) return m; const w = to2(v.toLowerCase()); return w ? j + "tu " + (ng || "") + ({ "se ": "te ", "s'": "t'" }[p] || p || "") + w : m; })
      .replace(/(?<![\wÀ-ÿ])ses (?=(?:grands |beaux |belles |petits )?(?:mots|mains|paroles|promesses|yeux|lèvres|doigts|épaules|compliments)(?![\wÀ-ÿ]))/g, (m) => (/\?\s*$/.test(t) ? m : "tes "));
  }
  // Liens vus par ELLE : « le père de ta meilleure amie, c'est moi » était inversé
  const KIN = {
    "meilleure-amie-de-ta-fille": [[/(le père de )(?:ta|ma)( meilleure amie| copine| pote)(,? (?:c'est|et c'est) )moi(?! qui)/gi, "$1ma$2$3toi"], [/(?<![\wÀ-ÿ])([Tt])a meilleure amie(?![\wÀ-ÿ])/g, (m, a) => (a === "T" ? "M" : "m") + "a meilleure amie"], [/le père de ton amie/gi, "le père de mon amie"], [/(?<![\wÀ-ÿ])([Mm])a fille(?![\wÀ-ÿ])/g, (m, a) => (a === "M" ? "T" : "t") + "a fille"]],
    "mere-d-un-ami": [[/(?<![\wÀ-ÿ])([Tt])on fils(?![\wÀ-ÿ])/g, (m, a) => (a === "T" ? "M" : "m") + "on fils"], [/la mère de mon (ami|pote)/gi, "la mère de ton $1"]],
    "mere-de-ma-compagne": [[/(?<![\wÀ-ÿ])([Mm])a (?:compagne|copine)(?![\wÀ-ÿ])/g, "$1a fille"], [/la mère de ma fille/gi, "la mère de ta compagne"]],
  };
  // Formules lancées à chaque réponse
  const SAY = [["« continue / ne t'arrête pas »", /(?:(?:^|[,…!«])\s*(?:oui,? )?continue(?![\wÀ-ÿ])|ne t'arrête|t'arrête (?:surtout )?pas)/i], ["« montre-moi / prouve »", /(?:montre-moi (?:ce que|de quoi|que tu)|prouve|ce que tu vaux|si tu tiens la route)/i], ["« tu as intérêt à / il faut que tu assures »", /(?:tu as intérêt|t'as intérêt|que tu assures|d'assurer|à assurer)/i], ["« tu as tenu parole »", /(?:tenu (?:ta )?parole|tient parole)/i], ["« c'est moi qui décide / qui dirige »", /(?:moi qui (?:décide|commande|dirige|mène)|à mon tour de (?:diriger|mener)|je te contrôle)/i], ["« dis-moi ce que… »", /dis-moi (?:ce que|à qui|si)/i]];
  const hers = (messages, n) => (messages || []).filter((m) => m && m.role === "assistant").slice(-n).map((m) => clean(m.content));
  const usedSay = (messages) => { const l3 = hers(messages, 3), l6 = hers(messages, 6); return SAY.filter(([, re]) => l3.filter((t) => re.test(t)).length >= 1 && l6.filter((t) => re.test(t)).length >= 1); };
  const SEXPUSH = /(?:(?:empare|prends|saisis|attrape|branle|caresse|guide|glisse)[^.!?«»]{0,25}ta (?:queue|bite)|(?:utiliser|sers-toi de|montrer?[^.!?«»]{0,20}avec) ta (?:bouche|langue)|allonge-toi(?! (?:contre|à côté|près|un peu|avec|et (?:dors|repose|souffle)))|mets-toi (?:sur (?:le|moi)|à (?:genoux|quatre))|glisse entre tes (?:jambes|cuisses)|m'empale|te chevauche|je te suce|lèche-moi|suce-moi|te sucer|écarte (?:les|mes|tes) (?:jambes|cuisses)|ma chatte|mon clito|deuxième round|on recommence|(?:envie de|va|peut|veux) recommencer|(?:prends|fais)-moi (?:encore|ça encore)|j'ai encore envie de toi|à mon tour de (?:diriger|mener|jouer))/i;
  const MOUTH = /(?:bon|doué|talentueu\w*|habile|fort)[^.!?«»]{0,20}avec ta (?:bouche|langue)/i;
  const drop = (s, at, said) => (window.leaLong && window.leaLong.dropClause ? window.leaLong.dropClause(s, at, said) : "");
  /** opts : { role, first (son prénom à elle), user (prénom du joueur) } */
  function fix(reply, messages, opts) {
    const o = opts || {}, src = String(reply || "").replace(/[’‘ʼ]/g, "'"); if (!src.trim()) return reply;
    const list = (Array.isArray(messages) ? messages : []).filter(talk).slice(-40);
    let s = state(messages); const over = s.phase === "apres", kn = known(list), users = list.filter((m) => m.role === "user"), lastU = clean((users[users.length - 1] || {}).content);
    const oralNow = s.act === "cunni" || users.slice(-2).some((m) => U.find((x) => x[0] === "cunni")[1].test(fold(m.content)));
    const say = usedSay(messages), total = words(src); let gone = 0;
    const name = o.first ? String(o.first).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : "";
    const out = src.split(/(«[^»]*»?|\([^()]*\))/).map((seg) => {
      if (!seg || !seg.trim()) return seg;
      const said = /^«/.test(seg), th = /^\(/.test(seg), a = said ? "«" : th ? "(" : "", z = said ? "»" : th ? ")" : "";
      const body = a ? seg.slice(1).replace(said ? /»$/ : /\)$/, "") : seg;
      const res = (body.match(/[^.!?…\n]+[.!?…]*[*\s]*|\n+|[.!?…*\s]+/g) || [body]).map((x) => {
        let t = x; if (!words(t)) return t;
        const cut = (n) => { const lost = words(t) - words(n); if (total - gone - lost < 18) return false; gone += lost; t = n; return true; };
        // Déjà sur le dos sous elle : « je te renverse sur le dos » n'a pas de sens
        if (!a && s.pos === "dessus" && s.phase === "acte") { const m = HIMDOWN.exec(fold(t)); if (m) cut(drop(t, m.index, false)); }
        // Il est à genoux et la lèche : elle ne s'agenouille pas, ne descend pas au sol, ne le suce pas en même temps
        if (!a && s.act === "cunni" && s.by === "user" && !/69|tete-beche/.test(fold(lastU))) { const m = /je (?:me (?:laisse (?:descendre|glisser|tomber)|mets|baisse)[^.!?,]{0,14}(?:a genoux|sol|par terre)|m'agenouille|descends (?:a genoux|sur le sol|au sol)|te suce|(?:re)?prends (?:ton sexe|ta queue|ta bite))/.exec(fold(t)); if (m) cut(drop(t, m.index, false)); }
        // Il la porte : ses mains à lui sont prises, elle ne peut ni les saisir ni les poser ailleurs
        if (!a && s.lift && /^(?:mur|portee)$/.test(s.pos) && s.phase === "acte") { const m = /je (?:saisis|prends|attrape|retiens|guide|entrelace|pose)[^.!?,]{0,14}(?:tes (?:poignets|mains|doigts)|ta main)(?! sur ma)/.exec(fold(t)); if (m) cut(/(?:,|(?<![a-z])(?:et|puis)) (?:je |j')/.test(fold(t.slice(m.index))) || m.index > 3 && /(?<![a-z])(?:je |j')/.test(fold(t.slice(0, m.index))) ? drop(t, m.index, false) : /\n/.test(t) ? "\n" : ""); }
        // Vrai mouvement de sa part : la suite de la réponse se lit dans la nouvelle position
        const before = s; if (!a && t.trim()) s = Object.assign(step(s, "assistant", t, list.length, kn), { since: s.since });
        const moved = s.pos !== before.pos && s.pos;
        (s.phase === "" ? [] : SWAP[s.pos] || []).forEach(([from, to]) => { t = t.replace(from.charAt(0) === "," ? new RegExp(from + R, "gi") : rx(from), (m) => (to ? keepCase(m, to) : "")); });
        if (!said && (s.phase === "acte" || s.phase === "climax" || (s.phase === "apres" && list.length - s.since <= 3)) && (!moved || s.sup === before.sup)) t = furniture(t, s, lastU);
        (KIN[o.role] || []).forEach(([re, to]) => { t = t.replace(re, to); });
        // La mère de sa compagne : « j'ai vu ta fille à 18 ans » parle de SA fille à elle (sauf s'il a dit avoir une fille)
        if (o.role === "mere-de-ma-compagne" && !users.some((m) => /(?<![\wÀ-ÿ])ma fille(?![\wÀ-ÿ])/i.test(clean(m.content)))) t = t.replace(/(?<![\wÀ-ÿ])([Tt])a fille(?![\wÀ-ÿ])/g, (m, a) => (a === "T" ? "M" : "m") + "a fille");
        if (!said) t = samePerson(t, src.replace(/\*/g, " "));
        // Elle s'adresse à lui avec SON prénom à elle (« Toi, Maëlle… »)
        if (said && name && s.phase !== "" && !/appelle|prénom|ton nom/i.test(lastU) && !/(?:m'appelle|c'est|suis|prénom|dis|dit)[^.!?]{0,15}$/i.test(t.split(new RegExp(name))[0])) t = t.replace(new RegExp("(^|(?:toi|oui|non|merci|hmm|oh|viens|continue|allez|encore),? |, )" + name + "(?=\\s*[,.!?…]|\\s*$)", "i"), (m, p) => p + (o.user || "") ).replace(/^\s*,\s*|,\s*(?=[.!?…])/g, "");
        t = t.replace(/que tu (?:le |me )?décevr?as/gi, "que tu me déçoives");
        if (MOUTH.test(t) && !oralNow) cut("");
        // Scène finie : pas de relance sexuelle de sa part
        if (over && t.trim()) for (let g = 0; g < 3; g++) { const m = SEXPUSH.exec(t); if (!m) break; if (!cut(said || th ? "" : drop(t, m.index, false)) || !t.trim()) break; }
        if ((said || th) && s.phase !== "" && t.trim()) for (const [, re] of say) if (re.test(t)) { cut(""); break; }
        return t;
      }).join("");
      if (!a) return res;
      if (res === body) return seg;
      const b = res.replace(/\s+/g, " ").trim().replace(/^[,;:]\s*/, "");
      return words(b) ? (th ? "(" + cap(b) + ")" : "« " + cap(b) + " »") : "";
    }).join("");
    const fin = out.split("\n").map((l) => { let x = l.replace(/\*\s*\*/g, " ").replace(/[ \t]+/g, " ").replace(/ ,/g, ",").trim(); if ((x.match(/\*/g) || []).length % 2) x = /^\*/.test(x) ? x + "*" : /\*$/.test(x) ? "*" + x : x.replace(/\*/g, ""); return x; }).filter((x) => words(x) || !x).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    const flat = (x) => x.replace(/\s+/g, " ").trim();
    return words(fin) >= 6 && flat(fin) !== flat(src) ? fin : reply; // rien à corriger : texte rendu tel quel
  }
  function cap(t) { return t.replace(/^([a-zà-ÿ])/, (m) => m.toUpperCase()); }
  /** Formules à éviter, pour la consigne. */
  const sayNote = (messages) => { const u = usedSay(messages).filter(([, re]) => hers(messages, 6).filter((t) => re.test(t)).length >= 2).map((x) => x[0]); return u.length ? "Formules déjà usées, interdites cette fois : " + u.join(", ") + ". " : ""; };

  /** Un moment intime a-t-il déjà eu lieu dans cette conversation ? */
  const happened = (messages) => { const l = (Array.isArray(messages) ? messages : []).filter(talk), none = new Set(); let st = Object.assign({}, EMPTY); return l.some((m, i) => { st = step(st, m.role, m.content, i, none); return st.phase !== ""; }); };


  // ---------- Où sont les mains, et ce qui est commencé ----------
  // « Ma main descend vers ta ceinture », « défaire le bouton de ton pantalon »… puis, deux messages plus tard, « je veux aussi te
  // toucher » : rien ne rappelait au personnage ce qu'il avait lui-même commencé (Hélène Robert, 28/12, 22:41). Le joueur et le
  // personnage écrivent tous les deux « je » et « tu » : le même relevé sert pour les deux, chacun n'engageant que ses propres mains.
  const HAND = "(?:mains?|doigts?|pouces?|paumes?|index)";
  const ZONES = [ // clé, famille, mots, préposition, intime
    ["sexe", "bas", "queue|bite|sexe|membre|verge|gland|erection|chatte|clito\\w*|fente|intimite|vulve", "sur", 1], ["fesses", "bas", "fesses?|cul", "sur", 1], ["seins", "haut", "seins?|tetons?|mamelons?", "sur", 1],
    ["cuisse", "bas", "cuisses?", "sur", 0], ["genou", "bas", "genoux?", "sur", 0], ["hanches", "taille", "hanches?|taille|reins", "sur", 0], ["ventre", "haut", "ventre", "sur", 0], ["torse", "haut", "torse|poitrine|pectoraux", "sur", 0], ["dos", "taille", "dos", "sur", 0],
    ["nuque", "tete", "nuque", "sur", 0], ["cheveux", "tete", "cheveux|criniere", "dans", 0], ["cou", "tete", "cou", "sur", 0], ["joue", "tete", "joues?|visage|machoire|menton", "sur", 0], ["levres", "tete", "levres?|bouche", "sur", 0],
    ["epaule", "bras", "epaules?", "sur", 0], ["bras", "bras", "bras|avant-bras|coudes?", "sur", 0], ["poignet", "bras", "poignets?", "sur", 0], ["main", "bras", "mains?|doigts", "sur", 0]];
  const LOW = "pantalon|jean|short|jogging|calecon|boxer|slip|culotte|string|tanga|shorty|braguette", SKIRT = "jupe|robe|nuisette|peignoir|serviette", TOP = "haut|chemisier|chemise|t-shirt|tee-shirt|pull|top|debardeur|sweat|soutien-gorge|gilet|veste|manteau|blouson|caraco|body";
  const FAST = "cravate|echarpe|ceinture|bouton|boutons|braguette|fermeture|boucle|zip|lacet|noeud", OPENV = "defai\\w*|defer\\w*|debouton\\w*|degraf\\w*|desserr\\w*|denou\\w*|ouvr\\w*|baiss\\w*|debarrass\\w*|retir\\w*|enlev\\w*|ote\\w*|fai\\w* (?:glisser|tomber|descendre)";
  const START = /(?<![a-z])(?:vers|cherch\w*|commenc\w*|essa(?:ie|y)\w*|tent\w*|s'attaqu\w*|jou\w* avec|accroch\w*|s'arret\w* (?:sur|a)|trouv\w*|se pos\w*|frol\w*|effleur\w*|atteint|atteign\w*|tir\w*)(?![a-z])/;
  const INSTR = /(?<![a-z])(?:mes|ma|mon|les?|la|l'|une?|des) ?(?:deux )?(?:jambes?|cuisses?|chatte|muscles|hanches|bassin|fesses|seins?|poitrine|levres?|bouche|langue|joues?|front|visage|tete|regard|yeux|corps|poids|epaules?|genoux?|dos|nez|menton|queue|bite|sexe|baisers?|souffle|dents|ventre)(?![a-z])/;
  const SELFM = /(?<![a-z])(?:me (?:laiss|press|serr|gliss|coll|blott|remet|deplac|soulev|tien|plaqu|repos|hiss|cambr|tortill)\w*|m'(?:appui|appuy|allong|enfonc|accoud|etend)\w*)/, GRASP = /(?<![a-z])(?:agripp|empoign|saisi|attrap|caress|mass|petri|malax|branl|masturb|tir(?:e|ant)|serr|enserr|press|effleur|touch|couvr|tiens|tenant|retien|reten|enlac|entour|enroul|parcour|explor|doigt|cherch|trouv|titill|pinc|griff|repous|accroch|prends|prenant|garde|gliss|pos|remont|descend)\w*/;
  const TOUCH = /(?<![a-z])(?:gliss|pos|remont|descend|caress|serr|resserr|agripp|effleur|touch|enserr|saisi|prend|prenn|attrap|tiens|tien[ts]|gard|laiss|rest|repos|cherch|mass|press|plaqu|accroch|enroul|entour|trouv|s'aventur|s'attard|plong|port|pass|court|frol|parcour|explor|referm|empoign|branl|masturb|doigt|couvr|recouvr|soulev|appui|appuy|enfonc|rentr|petri|malax|tir)\w*/;
  const APART = /(?<![a-z])(?:(?:et |, ?)recule d'un pas|je (?:me (?:leve|releve|rhabille|recule|degage|detache)|recule|m'ecarte|m'eloigne|te (?:lache|repousse)|sors de|quitte la|pars|vais (?:a la|dans|chercher|vers|ouvrir))|on (?:se rhabille|s'arrete)|je mets fin)(?![a-z])/;
  // Elle change de place (elle se redresse, se glisse sur lui) : ses mains ne sont plus où elles étaient
  const SHIFT = /(?<![a-z])(?:je |et |puis )(?:te releve|te remets? debout|me (?:re)?leve(?! la)|me (?:redresse|retourne|glisse (?:sur|contre|derriere) toi|hisse|allonge|installe|mets|place|laisse tomber)|m'(?:allonge|assois|assieds|installe|agenouille)|te chevauche|grimpe|monte sur toi|descends sur ton visage|remonte (?:sur|contre) toi)(?![a-z])/;
  const zonesIn = (c) => { const out = []; for (const [k, fam, w, prep, hot] of ZONES) { const r = new RegExp("(?<![a-z])(?:(sous|dans|sur|contre|entre|autour de|le long de) )?(?:la peau (?:nue? )?de )?(t(?:a|on|es) )(?:propre |autre |deux )?(?:" + w + ")(?![a-z-])", "g"); let m; while ((m = r.exec(c))) out.push({ k, fam, prep, hot: !!hot, at: m.index, pr: m[1] || "", w: c.slice(m.index + m[0].lastIndexOf(m[2]) + m[2].length, m.index + m[0].length).replace(/^(?:propre|autre|deux) /, "") }); }
    let m; const r2 = new RegExp("(?<![a-z])(sous|dans) (?:le tissu de |l'elastique de |la dentelle de )?t(?:a|on|es) (" + LOW + "|" + SKIRT + "|" + TOP + "|vetements?)(?![a-z])", "g"); while ((m = r2.exec(c))) out.push({ under: m[2].replace(/^vetements$/, "vetement"), pre: m[1], fam: new RegExp("^(?:" + TOP + ")$").test(m[2]) ? "haut" : "bas", hot: new RegExp("^(?:" + LOW + "|" + SKIRT + ")$").test(m[2]), at: m.index });
    if (/(?<![a-z])(?:en|dans|au fond de|a l'interieur de) toi(?![a-z])/.test(c) && /doigts?|pouce|phalange/.test(c)) out.push({ k: "dedans", fam: "bas", prep: "", hot: true, at: c.search(/(?:en|dans|au fond de|interieur de) toi/) });
    return out.sort((a, b) => a.at - b.at); };
  /** Un message, écrit à la première personne, par celui ou celle dont H tient les mains. */
  function grip(H, raw, i, mine) {
    const src = fold(raw).replace(/(?<![a-z])t'as (?=(?:culotte|jupe|robe|chatte|main|bouche|jambe|cuisse|nuque|poitrine|taille|joue)(?![a-z]))/g, "ta ").replace(/(?<![a-z])[jcdlmnst] (?=[aeiouyh])/g, (m) => m[0] + "'").replace(/(?<![a-z])(m|t)(a|on) (main|cuisse|joue|jambe|hanche)s(?![a-z])/g, "$1$2 $3").replace(/(?<![a-z])lon (?=pouce|doigt|index)/g, "mon ")
      // « je te prends la main » = « je prends ta main »
      .replace(/(?<![a-z])(je |et |puis |en )(?:te |t')([a-z]+) (?:la|le|les|l') ?(?=(?:mains?|nuque|taille|hanches|cuisses?|joues?|visage|cou|dos|bras|poignets?|epaules?|ceinture|chemise|pantalon)(?![a-z]))/g, "$1$2 tes "); let hit = false;
    for (const sen of src.split(/[.!?…;:\n*]+/)) {
      let subj = "", other = false, moved = null, own = false;
      if (APART.test(sen) && !/(?<![a-z])(?:ne|n')[^,]{0,20}(?:pas|plus)(?![a-z])/.test(sen)) { H.s = []; H.open = null; H.apart = i; continue; }
      if (!mine && /(?<![a-z])te (?:releve|remets? debout)(?![a-z])/.test(sen)) H.s = [];
      if (SHIFT.test(sen)) { H.s = H.s.filter((z) => z.fam !== "bas" && z.k !== "levres" || z.i === i && sen.search(SHIFT) < 0); H.shift = i; }
      if (/(?<![a-z])je (?:continue|poursuis|garde|n'arrete pas|ne m'arrete pas|ralentis|accelere|recommence)(?![a-z])/.test(sen)) { H.s.forEach((z) => { z.i = i; }); if (H.s.length) hit = true; }
      for (const c0 of sen.split(/,| puis | et (?=(?:je|j'|ma|mon|mes|m'|l'autre|l'une|une mains?|ta|ton|tes|tu|t'|[a-z]+(?:er|ir|re|ant)(?![a-z])))| pour (?=(?:te |t'|le |la |les |l'|me |m'|y )?[a-z]+(?:er|ir|re)(?![a-z]))/)) {
        let c = " " + c0.trim().replace(/^(.{8,}?) je (?:veux|voudrais|sais|crois|pense)(?![a-z])[\s\S]*$/, "$1") + " "; if (c.length < 4) continue;
        // « mes baisers descendent sur tes seins, mes mains les caressant » : « les », ce sont tes seins
        if (new RegExp("m(?:a|es) " + HAND + "[^,]{0,12} (?:les|la|le) (?:caress|mass|petri|palp|malax|serr|effleur|pren)").test(c) && !/ t(?:a|on|es) /.test(c)) { const w = (sen.slice(0, Math.max(0, sen.indexOf(c0))).match(/ t(?:a|on|es) (?:seins|poitrine|fesses|cul|cuisses?|hanches|jambes?|nuque|dos)(?![a-z])/g) || []).pop(); if (w) c = c.trimEnd() + " sur" + w + " "; }
        // « glisser ma bite dans ta chatte », « glisser à nouveau dans ta chatte » : ce n'est pas une main
        if (!mine && /(?<![a-z])(?:gliss|enfonc|rentr|entr|plong|remet|frott|mets)\w*[^,]{0,30}(?:queue|bite|verge|mon sexe|en toi|dans ta chatte|dans ton cul)|encul/.test(c) && !new RegExp(HAND).test(c)) continue;
        const me = c.search(new RegExp("(?<![a-z])(?:je |j'|m(?:a|on|es) (?:autre )?" + HAND + "|m(?:a|on|es) (?:autre )?(?:bouche|levres?|langue|front|visage|corps|bassin|jambes?|cuisses?|poitrine|joue|respiration|voix|coeur|souffle|regard|yeux))")), you = c.search(new RegExp("(?<![a-z])(?:tu |t(?:a|on|es) (?:autre )?" + HAND + " (?=[a-z']+)|t(?:a|on|es) (?:bouche|levres?|langue|corps|bassin|souffle|regard) (?=[a-z']+))"));
        const feel = /(?<![a-z])je (?:sens|regarde|guide|laisse|vois|ecoute|imagine|savoure) (?:que |comme )?t(?:a|on|es) /.test(c), handAt = c.search(new RegExp("(?<![a-z])m(?:a|on|es) (?:autre )?" + HAND)), la = mine ? -1 : c.search(new RegExp("^ (?:et |avec )?(?:la|les) " + HAND + "(?![a-z])| avec les doigts"));
        // « je glisse une main sur…, et l'autre sous ta robe » : les deux sont les siennes
        const uneM = /(?<![a-z])(?:une mains?|l'une)(?![a-z])/.test(c) && (subj || me >= 0), lautre = /^ (?:et |puis )?l'autre(?: mains?)?(?![a-z])/.test(c) && subj && subj !== "autre personne";
        if (uneM) H.s = H.s.filter((k) => k.i === i && k.sen === sen);
        if (la >= 0 || uneM || lautre) { subj = "main"; own = true; }
        else if (feel || you >= 0 && (me < 0 || you < me)) { subj = "autre personne"; }
        else if (me >= 0) subj = handAt >= 0 ? "main" : /(?<![a-z])(?:je |j')/.test(c) ? "je" : "corps";
        if (!subj || subj === "autre personne" || subj === "corps") continue;
        if (/(?<![a-z])(?:ne |n')[^,]{0,24}(?:pas|plus|jamais|rien)(?![a-z])/.test(c)) { if (!/(?:retir|lach|arret|quitt|enlev)/.test(c)) continue; H.s.forEach((z) => { z.i = i; }); if (H.s.length) hit = true; const z = zonesIn(c).filter((k) => k.k)[0]; if (z && subj === "main" && /(?:retir|enlev)/.test(c) && !H.s.some((k) => k.fam === z.fam)) { H.s.push(Object.assign({ under: "", pre: "", i }, z)); while (H.s.length > 2) H.s.shift(); hit = true; } continue; }
        if (/(?<![a-z])je (?:veux|voudrais|aimerais|pense|reve|pourrais|sais|crois)(?![a-z])/.test(c)) continue;
        other = new RegExp("m(?:a|on|es) autre").test(c) || lautre; const Z = zonesIn(c), q = c.search(/(?<![a-z])(?<!sans )(?<!sans (?:te|la|le|les|jamais) )(?:quitt|lach|abandonn|s'ecart|s'echapp|se detach)\w*/), pulls = /(?<![a-z])retir\w* m(?:a|es|on) /.test(c);
        if (pulls) { const z = Z[0], cl = c.match(new RegExp("(?:de|du|hors de|de sous) t(?:a|on|es) (" + LOW + "|" + SKIRT + "|" + TOP + ")(?![a-z])")); if (!z && cl && H.s.some((k) => k.under === cl[1])) { H.s = H.s.filter((k) => k.under !== cl[1]); hit = true; continue; } H.s = z && !/m(?:es) /.test(c) ? H.s.filter((k) => k.fam !== z.fam) : /m(?:es) /.test(c) ? [] : H.s.slice(0, -1); hit = true; continue; }
        if (q >= 0) { const z = Z.filter((k) => k.at > q)[0]; moved = z ? H.s.filter((k) => k.k === z.k)[0] || null : H.s[H.s.length - 1] || null; if (moved) H.s = H.s.filter((k) => k !== moved); hit = true; const rest = z ? Z.filter((k) => k !== z) : Z; if (!rest.length) continue; Z.length = 0; rest.forEach((k) => Z.push(k)); }
        // Un vêtement qu'on défait
        let g = c.match(new RegExp("(?<![a-z])(?:t(?:a|on|es)|l[ae]s?|aux?|d[ue]s?|un|deux) (" + FAST + ")(?: (?:de|du|a) (?:t(?:a|on|es)|l[ae]) (" + LOW + "|" + TOP + "|" + SKIRT + "|ceinture))?(?![a-z])")) || c.match(new RegExp("(?<![a-z])t(?:a|on|es) (" + LOW + "|" + TOP + "|" + SKIRT + ")(?![a-z])")), uc = c.replace(new RegExp("(?<![a-z])fai[a-z]* (?:glisser|descendre|tomber) (?:m(?:a|on|es)|la|les) (?:autre )?" + HAND, "g"), " "), undo = new RegExp("(?<![a-z])(?:" + OPENV + ")(?![a-z])").test(uc);
        // « la ceinture de mon jean », « un bouton » sans dire de quoi : ce n'est pas un vêtement de l'autre
        if (g && !/^t(?:a|on|es) /.test(g[0].trim()) && !g[2] && (!/^(?:ceinture|braguette|cravate)$/.test(g[1]) || new RegExp(g[1] + " (?:de|du) (?!t(?:a|on|es) )").test(c))) g = null;
        if (g && (undo || START.test(c) && new RegExp("^(?:" + FAST + ")$").test(g[1]))) { H.open = { what: g[1], of: g[2] || "", done: undo && !new RegExp("(?:commenc|essa(?:ie|y)|tent)[a-z]* [^,]{0,8}(?:" + OPENV + ")").test(uc), v: /(?<![a-z])(?:baiss|fai\w* (?:glisser|tomber|descendre))/.test(uc) ? "baisser" : /(?<![a-z])(?:retir|enlev|ote|debarrass)/.test(uc) ? "enlever" : "", i }; H.last = H.open; hit = true; if (!Z.length) continue; }
        if (!Z.length) { if (subj === "je" && H.s.length && /(?<![a-z])(?:serr|caress|mass|accelere|ralenti|branl|masturb|remu|boug)\w*/.test(c) && !/(?:jambes?|cuisses?|muscles|dents|poings?|bras)(?![a-z])|serre autour de toi|contre toi/.test(c)) { const k = H.s[H.s.length - 1]; k.i = i; if (k.hot && /(?<![a-z])dure?(?![a-z])|gonfl|raide|palpit/.test(sen)) { k.k = "sexe"; k.prep = "sur"; k.fam = "bas"; } hit = true; } continue; }
        // « Je resserre mes jambes autour de ta taille », « je pose mes lèvres sur ton cou », « je laisse mon regard glisser sur ton torse », « la bouche
        // trouvant tes seins », « je m'appuie contre toi » : ce ne sont pas ses mains (notées là où elles n'étaient pas dans 30 messages sur 700)
        if (handAt < 0 && !uneM && !lautre && la < 0) { const b4 = c.slice(0, Z.length ? Z[0].at : c.length); if (INSTR.test(b4) || subj === "je" && (SELFM.test(b4) || !GRASP.test(c) || /au fond de|a genoux|cherch\w* dans|(?:t-shirt|chemis\w+|robe|pull|veste|jupe|pantalon) (?:si |tres |trop )?serre|(?:gliss|enfonc|continu)\w*[^,]{0,30} dans t(?:on|a) (?:cul|chatte)/.test(c))) continue; }
        if (subj === "je" && (!TOUCH.test(c) || /(?<![a-z])(?:remont|descend|parcour|explor|court|embrass|lech|suc)/.test(c) || Z.every((k) => k.k === "levres"))) continue;
        if (subj === "main" && /(?<![a-z])(?:prends?|attrape|saisis) m(?:a|es) /.test(c)) continue;
        // « ma main suit le rythme de ta bouche » : elle n'est pas posée dessus
        for (let k = Z.length - 1; k >= 0; k--) if (Z[k].k === "levres" && !/^(?:sur|contre|entre|dans)$/.test(Z[k].pr) && !/(?:effleur|touch|caress|frol)/.test(c)) Z.splice(k, 1); if (!Z.length) continue;
        const under = Z.filter((k) => k.under).pop(), part = Z.filter((k) => k.k).pop(); if (part && part.k === "main" && new RegExp("m(?:a|on|es) (?:autre )?" + HAND + "[^,]{0,20}t(?:a|es) (?:mains?|doigts)").test(c) === false && subj === "main" && !/(?:sur|dans|contre|entre) t(?:a|es) (?:mains?|doigts)|(?:serr|prend|prenn|cherch|trouv)\w* t(?:a|es) /.test(c)) continue;
        if (under && under.under === "vetement") { const o = H.open && H.open.i === i ? H.open.of || H.open.what : ""; if (new RegExp("^(?:" + LOW + "|" + TOP + "|" + SKIRT + ")$").test(o)) { under.under = o; under.fam = new RegExp("^(?:" + TOP + ")$").test(o) ? "haut" : "bas"; under.hot = under.fam === "bas"; under.pre = under.fam === "bas" ? "dans" : "sous"; } else under.fam = "bas"; }
        if (part && part.k === "sexe" && part.pr === "dans" && !mine) { part.k = "dedans"; part.prep = ""; }
        const z = { k: part ? part.k : "", w: part ? part.w : "", prep: part ? part.prep : "", under: under ? under.under : "", pre: under ? under.pre : "", fam: part && part.fam !== "taille" ? part.fam : under ? under.fam : part.fam, hot: !!(part && part.hot || under && under.hot), i, both: /(?<![a-z])mes (?:deux )?(?:mains|paumes)(?![a-z])/.test(c) };
        // La même main avance : ce qu'on savait de l'endroit reste vrai (« sous ta jupe », puis « ton clito »)
        const cand = H.s.filter((k) => k.fam === z.fam), deep = !!z.under || /^(?:sexe|dedans)$/.test(z.k);
        const same = other ? null : cand.filter((k) => k.i === i && k.sen === sen).pop() || (deep ? cand.filter((k) => k.under)[0] : cand.filter((k) => k.k === z.k)[0]) || cand[0];
        // « mes doigts en toi, mon pouce sur… » : la même main
        if (same && same.i === i && same.k === "dedans" && z.k === "sexe") { same.i = i; hit = true; continue; }
        if (same) { if (!z.under && same.under && z.fam === same.fam && (z.hot || same.k === z.k)) { z.under = same.under; z.pre = same.pre; } if (!z.k && same.k && z.under === same.under) { z.k = same.k; z.prep = same.prep; z.w = same.w; } H.s = H.s.filter((k) => k !== same); }
        // « mes mains sous ta robe, lentement autour de ta taille » : les deux mains, et la suite de la phrase dit où
        const pair = !z.both && !other && handAt < 0 && H.s.length === 1 && H.s[0].both && H.s[0].i === i && H.s[0].sen === sen ? H.s[0] : null; z.sen = sen;
        if (pair) { if (!z.k) { z.k = pair.k; z.prep = pair.prep; z.w = pair.w; } if (!z.under && pair.under) { z.under = pair.under; z.pre = pair.pre; z.hot = z.hot || pair.hot; } z.both = true; }
        if (z.both) H.s = []; H.s.push(z); while (H.s.length > 2) H.s.shift(); if (z.under && H.open && new RegExp("^(?:" + LOW + ")$").test(z.under)) H.open = null; hit = true; moved = null;
      }
    }
    if (hit) H.at = i; return hit;
  }
  /**
   * { [prénom ou "elle"]: mains, "lui": mains } après tous les messages. Une main dont personne n'a parlé depuis trois échanges
   * n'est plus nulle part.
   */
  const OFFHAND = /(?<![a-z])je (?:me (?:leve|dirige|precipite)|m'(?:assois|assieds|eloigne)|recule|traverse|vais (?:dans|vers|a la|au|chercher|ouvrir|preparer|servir)|(?:pose|prends|attrape|saisis|ramasse|range|ouvre|sers|remplis|porte|repose|enfile) (?:mon|ma|mes|le|la|les|un|une|deux|nos) (?:sacs?|verres?|tasses?|telephone|manteau|veste|the|cafe|bouteille|porte|livre|carnet|cles|assiettes?|frigo|placard|fenetre|plats?|couverture|plaid|dossiers?))(?![a-z])/;
  function hands(messages, o) {
    const N = (o && o.names) || [], out = { lui: { s: [], open: null, at: -1 } }, keys = N.length ? N : ["elle"]; keys.forEach((n) => { out[n] = { s: [], open: null, at: -1 }; });
    const list = (Array.isArray(messages) ? messages : []).filter(talk).slice(-16); let to = "";
    list.forEach((m, i) => {
      const t = clean(m.content);
      // Il défait lui-même sa ceinture : ce qu'elle avait commencé est fait
      if (m.role === "user" && new RegExp("(?<![a-z])(?:" + OPENV + "|descend\\w*) (?:m(?:a|on)|l[ae]) (?:" + LOW + "|" + FAST + "|" + TOP + ")(?![a-z])").test(fold(t))) keys.forEach((n) => { out[n].open = null; });
      // Il se laisse faire, ou elle l'emmène ailleurs : ses mains à lui ne sont plus où elles étaient
      if (!N.length && (m.role === "user" ? /je me laisse (?:aller|faire|guider|tomber)|te laiss(?:e|ant) (?:faire|aire|mener|agir|la main|le controle)|je m'abandonne a toi|mes mains (?:derriere|sur le (?:re)?bord)/.test(fold(t)) : GOES.assistant.test(fold(t)) || /je m'(?:assois|assieds|agenouille)|je me (?:mets a genoux|glisse entre tes)/.test(fold(t).replace(/«[^»]*»|\([^()]*\)/g, " ")))) out.lui.s = out.lui.s.filter((z) => !z.hot && !z.both && z.fam !== "haut");
      // « je guide ta main sous mon pull » : c'est sa main à elle qui y est maintenant
      if (m.role === "user" && !N.length) { const g = fold(t).match(new RegExp("(?<![a-z])(?:je |et |puis )(?:te )?(?:guide|pose|prends|attire|porte|conduis|amene|glisse|place|ramene)\\w* (?:doucement |lentement )?t(?:a|es) (?:mains?|doigts|paumes?)[^.!?]{0,24}?(sous|dans|sur|contre|vers|jusqu'a) m(?:a|on|es) ([a-z-]+)")); if (g) { const z = zonesIn(" " + g[1].replace(/^(?:vers|jusqu'a)$/, "sur") + " t" + (/^(?:chemise|chemisette|veste|cuisse|nuque|joue|ceinture|peau|taille|poitrine)$/.test(g[2]) ? "a" : "on") + " " + g[2] + " ").pop(); if (z) out.elle.s = [Object.assign({ k: "", w: "", prep: "", under: "", pre: "", i, both: false }, z, { i, pre: z.under ? z.pre : "" })]; } }
      if (m.role === "user") { const nm = N.filter((n) => fold(t).indexOf(fold(n)) >= 0); if (nm.length) to = nm[0]; const b = out.lui.s.length; const ok = grip(out.lui, t.replace(/\([^()]*\)|\[[^\]]*\]|«[^»]*»/g, ". "), i, false); if (ok) out.lui.s.forEach((z) => { if (z.i === i && (!z.to || nm.length)) z.to = to; }); if (out.lui.apart === i && b >= 0) keys.forEach((n) => { out[n].s = []; out[n].open = null; }); return; }
      const parts = N.length ? t.split(/\n+/).map((l) => { const h = l.match(/^\s*\[([^\]\n]+)\]\s*:?\s*/); return h && N.indexOf(h[1]) >= 0 ? [h[1], l.slice(h[0].length)] : null; }).filter(Boolean) : [["elle", t]];
      parts.forEach(([n, x]) => { grip(out[n], x.replace(/\([^()]*\)|\[[^\]]*\]|«[^»]*»/g, ". "), i, true); if (out[n].apart === i && !N.length) { out.lui.s = []; } if (out[n].shift === i && !N.length) out.lui.s = out.lui.s.filter((z) => z.fam !== "tete"); });
    });
    const last = list.length - 1; list.forEach((m, i) => { if (N.length) return; const f = fold(clean(m.content)).replace(/«[^»]*»|\([^()]*\)/g, " "), H = m.role === "user" ? out.lui : out.elle;
      // « Je pose mon sac et je m'assois » : la main qui tenait la sienne trois messages plus tôt n'y est plus (contrôle du 29/12)
      if (OFFHAND.test(f) && !/sans (?:te |le |la )?(?:lach|quitt)|(?:toujours|encore) (?:sur|dans|contre|pos)|(?:garde|laisse) (?:ma|mes|la|les) main|(?:reste(?:nt)?|demeure) (?:pos|sur|contre|dans)/.test(f)) H.s = H.s.filter((z) => z.i >= i || z.hot); });
    Object.keys(out).forEach((k) => { const H = out[k]; H.s = H.s.filter((z) => last - z.i <= 6); if (H.open && last - H.open.i > (H.open.done ? 1 : 3)) H.open = null; H.n = last; }); return out;
  }
  const FEMW = /^(?:nuque|hanche|cuisses?|joues?|epaules?|taille|machoire|main|bouche|levre|poitrine|jupe|robe|nuisette|serviette|chemise|veste|culotte|braguette|ceinture|cravate|echarpe|queue|bite|verge|chatte|fente|intimite|vulve|fermeture|boucle|criniere|erection)$/, PLUR = /^(?:cheveux|hanches|levres|fesses|seins|cuisses|epaules|joues|mains|doigts|genoux|poignets|reins|boutons|tetons|mamelons|pectoraux|bras)$/;
  const ACC = { echarpe: "écharpe", machoire: "mâchoire", levres: "lèvres", levre: "lèvre", epaule: "épaule", epaules: "épaules", tetons: "tétons", debardeur: "débardeur", calecon: "caleçon", criniere: "crinière", vetement: "vêtement", vetements: "vêtements", erection: "érection", intimite: "intimité", noeud: "nœud" };
  /** « sous ta jupe, sur ta cuisse » ; whose = "" (tu), ou un prénom. */
  function place(z, whose) {
    const P = (w) => { const f = ACC[w] || w; if (!whose) return (PLUR.test(w) ? "tes " : FEMW.test(w) && !/^[aeiouy]/.test(w) ? "ta " : "ton ") + f; const de = /^[AEIOUYHÀ-Ý]/.test(whose) ? " d'" + whose : " de " + whose; return (PLUR.test(w) ? "les " : /^[aeiouy]/.test(w) ? "l'" : FEMW.test(w) ? "la " : "le ") + f + de; };
    const u = z.under ? (z.pre || "sous") + " " + P(z.under) : ""; if (z.k === "dedans") return "en " + (whose || "toi") + (u ? ", " + u : "");
    const w0 = z.k === "sexe" ? "sexe" : z.w, b = z.k ? z.prep + " " + (u && whose ? (PLUR.test(w0) ? "ses " : FEMW.test(w0) && !/^[aeiouy]/.test(w0) ? "sa " : "son ") + (ACC[w0] || w0) : P(w0)) : ""; return [u, b].filter(Boolean).join(", ").replace(/sur les bras/, "sur le bras").replace(/sur tes bras/, "sur ton bras");
  }

  window.leaScene = { peak, hands, place, grip, phases, presence, isBack: (t) => { const f = fold(clean(t)); return BACK.test(f) || HOLDS.test(f.replace(/baiser[^.!?]{0,12} (?:de la main|de loin)/, " ")); }, hasLeft: (t) => !!leftAt(fold(clean(t)).replace(/«[^»]*»|\([^()]*\)/g, " ")), hisClimax: (t) => hisClimax(fold(clean(t)), "user"), brief, happened, state, position, phaseNote, fix, sayNote };
})();
