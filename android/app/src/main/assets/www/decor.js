/* Décor des photos : le lieu vient de l'histoire du personnage (accueil, scénario de départ, titre), avec des meubles
 * et objets nommés. Sans eux, le modèle rendait un fond de studio uni, ou un escalier de grand hôtel tiré au hasard.
 * window.leaDecor = { of(c), byKey(key), fromEn(texte), keys } ; un décor = { key, prep, name, obj, seat, priv } */
(function () {
  "use strict";
  // clé : [préposition, lieu, ce qu'on voit derrière elle, sur quoi elle s'assoit ou s'allonge, privé ?]
  const D = {
    chambre: ["in", "a cozy lived-in bedroom", "an unmade double bed with pillows and rumpled sheets right behind her, a bedside lamp, curtains", "the bed", 1],
    studio: ["in", "a small cozy one-room flat", "a bed with pillows and rumpled blankets right behind her, a desk with a laptop, a string of warm lights on the wall", "the bed", 1],
    hotel: ["in", "a hotel room", "a large bed with white sheets right behind her, two bedside lamps, heavy curtains", "the bed", 1],
    salon: ["in", "a lived-in living room", "a sofa with cushions, a low table, a floor lamp and a bookshelf behind her", "the sofa", 1],
    cuisine: ["in", "a real home kitchen", "the counter, cupboards, a stove and hanging pans behind her", "the kitchen counter", 1],
    bain: ["in", "a bathroom", "tiled walls, a washbasin with a mirror, folded towels and a shower behind her", "the edge of the bathtub", 1],
    entree: ["in", "the entrance hall of a home", "the front door, coats on hooks and a small console table behind her", "the console table", 1],
    palier: ["on", "the landing of an apartment building", "apartment doors, the staircase railing and a wall light behind her", "the stairs", 0],
    dressing: ["in", "a walk-in wardrobe", "rails of clothes, shelves of shoes and a tall mirror behind her", "a padded bench", 1],
    buanderie: ["in", "a laundry room", "a washing machine, a laundry basket and folded linen on shelves behind her", "the washing machine", 1],
    bureau: ["in", "an office after hours", "a wooden desk with papers and a lamp, an office chair and city windows behind her", "the desk", 0],
    reunion: ["in", "a glass meeting room", "a long table, chairs and a screen behind her", "the meeting table", 0],
    archives: ["in", "an archive room", "tall metal shelves full of boxes and binders behind her, a photocopier, a bare light bulb", "a stack of boxes", 0],
    ascenseur: ["inside", "a lift", "brushed steel walls, a mirror and the button panel behind her", "the handrail", 0],
    parking: ["in", "an underground car park", "parked cars, concrete pillars and neon lights behind her", "the bonnet of a car", 0],
    voiture: ["in", "a car", "the seats, the dashboard and rainy windows around her", "the car seat", 0],
    terrasse: ["on", "a terrace at dusk", "a table with glasses, wooden chairs, plants and string lights behind her", "a terrace chair", 0],
    balcon: ["on", "an apartment balcony", "the railing, potted plants, a small table and the city behind her", "a balcony chair", 0],
    jardin: ["in", "a green garden", "trees, flower beds, a wooden bench and the house behind her", "a garden bench", 0],
    piscine: ["beside", "a private swimming pool", "the blue water, sun loungers and plants behind her", "a sun lounger", 0],
    jacuzzi: ["beside", "an outdoor hot tub at night", "steam, wooden decking, candles and folded towels behind her", "the edge of the hot tub", 0],
    spa: ["in", "a wood-panelled spa", "a massage table with towels, candles and plants behind her", "the massage table", 1],
    plage: ["on", "a sandy beach", "the sea, small waves, a parasol and a towel behind her", "a beach towel", 0],
    lac: ["on", "the shore of a lake", "calm water, a wooden jetty, reeds and trees behind her", "the wooden jetty", 0],
    bateau: ["on", "the deck of a boat", "the railing, the seats, ropes and the sea behind her", "the deck seat", 0],
    restaurant: ["in", "a restaurant in the evening", "set tables, candles, glasses and a bar behind her", "a restaurant chair", 0],
    cafe: ["in", "a small café", "wooden tables, a counter with a coffee machine and large windows behind her", "a café chair", 0],
    bar: ["in", "a dim bar", "the counter, stools, rows of bottles and warm lamps behind her", "a bar stool", 0],
    club: ["in", "a night club", "coloured lights, a dance floor, booths and a bar behind her", "a velvet booth", 0],
    scene: ["in", "a theatre dressing room", "a mirror framed with light bulbs, costumes on a rail and make-up on a table behind her", "the dressing table", 1],
    gym: ["in", "a gym", "weight racks, benches, mats and large mirrors behind her", "a workout bench", 0],
    tennis: ["on", "a tennis court", "the net, a bench with rackets and a green fence behind her", "the bench", 0],
    vestiaire: ["in", "a changing room", "lockers, a wooden bench and hanging towels behind her", "the wooden bench", 0],
    atelier: ["in", "an artist's studio", "canvases, an easel, brushes, a worn sofa and tall windows behind her", "the worn sofa", 1],
    garage: ["in", "a garage workshop", "a workbench with tools, tyres and a car with its bonnet open behind her", "the workbench", 0],
    cave: ["in", "a stone wine cellar", "rows of bottles, wooden barrels and a hanging lamp behind her", "a wooden barrel", 1],
    grenier: ["in", "a converted attic", "wooden beams, old trunks, a mattress with blankets and a skylight behind her", "the mattress", 1],
    boutique: ["in", "a clothes shop", "rails of dresses, a fitting room with a curtain and a mirror behind her", "a shop stool", 0],
    librairie: ["in", "an old bookshop", "tall shelves full of books, a ladder and a reading lamp behind her", "a reading armchair", 0],
    magasin: ["in", "a small shop", "full shelves, a counter and a till behind her", "the counter", 0],
    cabinet: ["in", "a consulting room", "an examination couch, a desk, a cabinet and a blind behind her", "the desk", 0],
    coiffure: ["in", "a hair salon", "large mirrors, styling chairs and bottles on shelves behind her", "a styling chair", 0],
    chalet: ["in", "a wooden mountain chalet", "a lit fireplace, a thick rug, a sofa with blankets and snow at the window behind her", "the sofa", 1],
    tente: ["at", "a campsite in the evening", "an open tent with sleeping bags, a lantern and pine trees behind her", "a sleeping bag", 0],
    foret: ["in", "a forest clearing", "tall trees, ferns, a path and low sunlight behind her", "a fallen tree trunk", 0],
    montagne: ["on", "a mountain path", "rocky peaks, grass and a wooden hut behind her", "a large rock", 0],
    parc: ["in", "a city park", "a bench, trees, a path and street lamps behind her", "a park bench", 0],
    rue: ["on", "a city street in the evening", "shop windows, parked cars, street lamps and wet pavement behind her", "the edge of a low wall", 0],
    train: ["in", "a train compartment", "the seats, a small table and the landscape at the window behind her", "the train seat", 0],
    avion: ["in", "an aircraft cabin", "rows of seats, portholes and soft ceiling lights behind her", "the aircraft seat", 0],
    gare: ["in", "a station hall", "benches, a departure board, suitcases and passers-by in the distance behind her", "a bench", 0],
    musee: ["in", "an art gallery", "framed paintings, spotlights and a bench behind her", "the gallery bench", 0],
    theatre: ["in", "an old theatre", "rows of red velvet seats, a heavy curtain and warm stage lights behind her", "a velvet seat", 0],
    cinema: ["in", "an empty cinema", "rows of red seats and the lit screen behind her", "a cinema seat", 0],
    concert: ["at", "a concert venue", "stage lights, amplifiers and instruments behind her", "a flight case", 0],
    foire: ["at", "a funfair at night", "a lit Ferris wheel, stalls with coloured lights and people in the distance behind her", "a bench", 0],
    ferme: ["on", "a farm", "a wooden barn, hay bales and a fence behind her", "a hay bale", 0],
    serre: ["in", "a greenhouse", "rows of plants, glass panes and terracotta pots behind her", "a wooden bench", 0],
    chantier: ["in", "a house under renovation", "bare walls, a stepladder, paint pots and dust sheets behind her", "a wooden crate", 1],
  };
  const rx = (s) => new RegExp("(?<![a-z])(?:" + s + ")(?![a-z])", "g");
  // Mots français (sans accents). Verbes et expressions voisines écartés : « elle lit », « en train de », « maillot de bain »…
  const FR = [
    ["jacuzzi", "jacuzzi|bain a remous|spa de nage"], ["spa", "sauna|hammam|table de massage|salon de massage|salle de massage|cabine de massage|institut|centre de bien-etre|spa"],
    ["piscine", "piscines?|bassin|transats?"], ["ascenseur", "ascenseur"], ["tennis", "tennis|court numero"], ["grenier", "grenier|combles"], ["cave", "cave(?! a cigares)|cellier|chai|degustation"],
    ["buanderie", "buanderie|laverie|lave-linge|machine a laver|seche-linge"], ["dressing", "dressing|penderie|garde-robe"],
    ["vestiaire", "vestiaires?"], ["gym", "salle de sport|salle de gym|gym|gymnase|tapis de (?:sol|yoga|course)|cours de (?:yoga|pilates|boxe|sport)|salle de boxe|club de sport|halteres|dojo|salle d'escalade"],
    ["coiffure", "salon de (?:coiffure|beaute)|barbier|bac a shampoing|salon de tatouage|studio de tatouage"], ["cabinet", "cabinet|clinique|hopital|infirmerie|salle de soins?|table d'examen|pharmacie|salle d'attente"],
    ["librairie", "librairie|bibliotheque(?! du salon)|rayonnages"], ["boutique", "boutique|cabine d'essayage|essayage|magasin de vetements|friperie|showroom"],
    ["magasin", "magasin|supermarche|superette|epicerie|boulangerie|fleuriste|kiosque|caisse"], ["archives", "archives|local technique|salle des serveurs|reserve|photocopieuse|local a photocopies"],
    ["reunion", "salle de reunion|salle du conseil|salle de conference|reunion"], ["parking", "parking"], ["garage", "garage|sous le capot|atelier mecanique|etabli"],
    ["atelier", "atelier|chevalet|studio photo|studio de danse|studio d'enregistrement|studio"], ["theatre", "theatre"], ["scene", "coulisses|loge|cabaret"], ["concert", "concert|festival"], ["cinema", "cinema"],
    ["musee", "musee|galerie|vernissage|exposition"], ["club", "boite de nuit|discotheque|boite|piste de danse|night-?club|karaoke"], ["restaurant", "restaurant|brasserie|traiteur|banquet|table du fond"],
    ["bar", "au bar|du bar|un bar|le bar|bar|pub|tabouret haut|tireuse|barmaid"], ["cafe", "au cafe|du cafe d'en face|terrasse d'un cafe|salon de the|cafeteria|coffee[- ]shop"],
    ["hotel", "hotel|suite|chambre d'hotes?|auberge|gite|motel"], ["avion", "avion|vol (?:long|de nuit|paris)|hublot|jet prive"], ["gare", "(?:la|une|de|en|cette) gare(?! (?:sa|la|le|dans|sur|son))|quai|aeroport|terminal|salle d'embarquement|metro"],
    ["train", "(?<!en )train(?! de)|wagon|compartiment|couchette"], ["bateau", "bateau|yacht|voilier|peniche|croisiere|pont (?:du|superieur)|catamaran"],
    ["voiture", "(?:la|ta|sa|ma|en|une|cette|notre) voiture|decapotable|road[- ]trip|tableau de bord|banquette arriere|siege passager|covoiturage|taxi|camion|camping-car|van|autoroute|habitacle|aire de repos"],
    ["tente", "(?:la|une|sa|cette|leur|ta|de) tente|camping|bivouac|sac de couchage|feu de camp"], ["chalet", "chalet|refuge|ski|cheminee|coin du feu"], ["plage", "plage|surf|vagues|bord de mer|crique|sable|dunes"],
    ["serre", "(?:la|une|sa|ma) serre|jardin d'hiver|veranda|pepiniere"], ["ferme", "(?:la|une|sa|a la|de la) ferme(?! (?:la|le|les|ta|sa|ton|son|a |d'un|avec|derriere|doucement))|grange|ecurie|haras|foin|box du cheval|vignes|vignoble"],
    ["lac", "(?:un|le|du|au) lac|kayak|pagaie|canoe|riviere|ponton|etang|paddle"], ["foire", "fete foraine|grande roue|manege|auto-tamponneuses?"], ["foret", "foret|bois(?= (?:de|du|autour|humide|sombre))|clairiere|sous-bois|randonnee"], ["montagne", "montagne|sommet|sentier|alpage"], ["chantier", "chantier|travaux|pots? de peinture|escabeau|cartons? de demenagement|demenagement|emmenag\\w+"],
    ["bain", "fuite d'eau|robinet|salle de bains?|la douche|sous la douche|baignoire|lavabo|sort de la douche|salle d'eau"], ["terrasse", "terrasse|rooftop|toit|barbecue"], ["balcon", "balcon|rambarde"],
    ["jardin", "jardin|pelouse|potager|haie|pergola|hamac|cour"], ["cuisine", "(?:la|ta|sa|ma|en|de|une|notre|d'une) cuisine|plan de travail|fourneaux?|evier|refrigerateur|frigo|ilot central|casseroles?|plats?(?= (?:au|qui|mijote))|petit[- ]dejeuner|four(?= )"],
    ["bureau", "bureau vide|kitchenette|machine a cafe|entrepot|(?:ton|mon|son|le|au|du|un|des) bureaux?|open[- ]space|etude|ordinateur portable|dossiers?|imprimante|contrat"],
    ["chambre", "chambres?|(?:le|ton|son|mon|du|au|ce|un|grand|meme|seul|votre|notre|de|dans ton) lit(?! (?:un|une|le|la|les|a) )|matelas|draps?|couette|oreillers?|table de chevet|sommeil|dormir|insomnie|pyjama|nuisette"],
    ["salon", "salon(?! de)|canape|fauteuil|sofa|chez (?:toi|moi|elle|vous)|(?:ton|mon|son) appartement|a la maison|tapis(?! de)|television|tele|serie|film|jeu de societe|console|manette|bibliotheque du salon|table basse|vinyles?|piano"],
    ["palier", "palier(?! sont)|cage d'escalier|escaliers?|hall de l'immeuble|hall d'immeuble|immeuble"], ["parc", "parc|banc(?= )|square"],
    ["entree", "paillasson|pas de (?:ta|la) porte|(?:contre|a|sur) (?:l'interieur de )?ta porte|sonne (?:a|chez) \\w+|(?:ta|la|sa|ma|a ta|a la|pas de la|sur ta) porte|chambranle|encadrement|sonne chez|sonnette|entree|seuil|couloir|frappe"],
    ["rue", "rue|trottoir|boulevard|arret de bus|sous la pluie|ruelle|place du village|marche(?= (?:de noel|du village|nocturne))"],
  ].map(([k, s]) => [k, rx(s)]);
  // Lieux anglais (champ « places », mémoire de la conversation)
  const EN = [["jacuzzi", /jacuzzi|hot tub/], ["piscine", /pool/], ["hotel", /hotel|suite/], ["dressing", /dressing room|walk-in|closet/], ["bain", /bathroom|shower|bathtub/], ["chambre", /bedroom|\bbed\b|guest room/], ["cave", /wine cellar|cellar/], ["cuisine", /kitchen/],
    ["parking", /parking|car park/], ["voiture", /\bcar\b|taxi/], ["reunion", /boardroom|meeting room/], ["gym", /gym|yoga/], ["balcon", /balcony/], ["jardin", /garden|conservatory/], ["plage", /beach|seaside/],
    ["cafe", /caf[eé]|coffee/], ["restaurant", /restaurant/], ["terrasse", /terrace|rooftop|patio|barbecue/], ["club", /night ?club|dance floor/], ["bar", /\bbar\b|lounge|pub\b/], ["librairie", /library|bookshop|bookstore/], ["palier", /building hallway|landing|stairwell/], ["ascenseur", /elevator|\blift\b/], ["bureau", /office|open-space|desk/], ["salon", /living room|sofa|couch|console/],
    ["entree", /doorway|hallway|porch|entrance|corridor/], ["atelier", /workshop|art studio/], ["foret", /forest|woods/], ["train", /train/], ["bateau", /boat|yacht/], ["rue", /street/], ["parc", /park\b/]];
  const nz = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").replace(/œ/g, "oe");
  const make = (key) => { const d = D[key]; return d ? { key, prep: d[0], name: d[1], obj: d[2], seat: d[3], priv: !!d[4] } : null; };
  /** Lieux d'un texte français, notés : « dans la cuisine » compte plus que « le dossier », et un lieu seulement cité
   *  (« son avion pour Genève », « la réunion est annulée », « en sortant du bar ») ne compte presque pas. */
  const SOFT = /^(?:sommeil|dormir|insomnie|pyjama|nuisette|frappe|couloir|entree|seuil|chambranle|encadrement|(?:.* )?porte|immeuble|contrat|dossiers?|serie|film|tele|four|console|toit|cour|etude|studio|boite|suite|caisse|reserve|travaux|emmenag\w+|demenagement|table du fond|sous la pluie|petit[- ]dejeuner|vinyles?|ordinateur portable|quai|sable|loge|draps?|bassin|imprimante|institut|concert|festival|exposition|reunion|plats?|tapis|gite|sommet|van|jet|ski|banquet|traiteur|rue|marche|escaliers?|chez (?:toi|moi|elle|vous)|(?:ton|mon|son) appartement|a la maison|(?:.* )?bureaux?|fauteuil|canape)$/;
  const IN = /(?:\b(?:dans|sur|sous|au|aux|contre|devant|derriere|pres d\w*|bord d\w*|milieu d\w*|jusqu'(?:au|a)|entre|a (?:la|l'|ta|ton|son|sa))\b[^.!?]{0,14}|\ba l'|\bd')$/;
  const PAST = /\b(?:pris|prend\w*|reprend\w*|rat\w+|annul\w*|quitt\w*|sort(?:ant|ie|ir|i|ez|ons)? d\w*|parti\w*|retour\w* d\w*|revien\w* d\w*|revenue? d\w*|rentr\w* d\w*|loin d\w*|ferme\w*|fini\w*|apres|depuis|avant|pas de|plus de|personne au|hors d\w*|conge\w*|garde a|travaille\w*)\b[^.!?]{0,16}$/;
  const OVER = /^[^.!?,]{0,18}\b(?:annul\w*|ferm[eé]e?\b|est parti|pour (?:geneve|lyon|londres|new york)|jusqu'a)/;
  function scores(txt, w, out) {
    const t = nz(txt).replace(/vide-grenier|maillots? de bain|serviettes? de bain|sorties? de bain|robes? de chambre|femme de chambre|en train de|jeu de lit|voisine?s? (?:de|sur le) palier|camping-gaz|mal gare\w*/g, " ").replace(/porte de (?:ton|mon|son|notre) bureau/g, "fond dans le bureau vide");
    for (const [k, re] of FR) { re.lastIndex = 0; let m; while ((m = re.exec(t))) {
      const pre = t.slice(Math.max(0, m.index - 34), m.index), post = t.slice(m.index + m[0].length, m.index + m[0].length + 34), soft = SOFT.test(m[0].trim());
      let n = soft ? 1 : 3; if (IN.test(pre)) n *= 1.7; if (PAST.test(pre) || OVER.test(post)) n *= 0.15;
      out[k] = Math.max(out[k] || 0, 0) + n * w * (out["#" + k] ? 0.35 : 1); out["#" + k] = 1; // une répétition compte moins
    } }
    return out;
  }
  const best = (o) => Object.keys(o).filter((k) => k[0] !== "#").sort((a, b) => o[b] - o[a])[0] || "";
  const first = (txt) => best(scores(txt, 1, {}));
  const fromEn = (s) => { const t = nz(s); for (const [k, re] of EN) if (re.test(t)) return make(k); return null; };
  const memo = new Map();
  function of(c) {
    if (!c) return make("salon");
    const id = String(c.id || c.name || "") + "|" + String(c.greeting || "").length + "|" + String(c.scenario || "").length;
    if (memo.has(id)) return Object.assign({}, memo.get(id));
    if (D[c.decor]) return make(c.decor); // lieu écrit dans la fiche
    const sc = String(c.scenario || ""), m = sc.split(/Sc[ée]nario de d[ée]part/i), start = m.length > 1 ? m[1].split(/💬|👗|🎭|🔥/)[0] : sc.replace(/^[^\n]*\n/, "").slice(0, 700);
    // L'action qui ouvre l'histoire (« *Noélie s'installe sur le bord de ton lit…* ») dit où elle est ; le titre nomme
    // souvent la scène (« Le jacuzzi privé ») ; les paroles et le scénario complètent.
    const o = {}, gr = String(c.greeting || ""), act = (gr.match(/\*[^*]+\*/g) || []).join(" ");
    for (const [txt, w] of [[act, 2.4], [gr.replace(/\*[^*]+\*/g, " "), 0.8], [String(c.title || c.scenario_title || "").split("—")[0], 2], [start, 1]]) {
      const x = scores(txt, w, {}); for (const k in x) if (k[0] !== "#") o[k] = (o[k] || 0) + x[k];
    }
    let key = best(o); if (key && o[key] < 1.6) key = "";
    const ps = (Array.isArray(c.places) ? c.places : []).filter((p) => p && !/\b(?:kids?|child\w*|enfants?)\b/i.test(p));
    // Fiches à style (geek, gothique…) : lieux décrits exprès pour ce scénario (« gaming desk with RGB keyboards »)
    if (c.style && ps[0] && String(ps[0]).split(" ").length > 3 && !/[éèêàçù]/.test(ps[0])) {
      const t = String(ps[0]), by = /^(?:desk|table|shelves|gaming desk)\b/i.test(t), base = fromEn(t) || make(key) || make("salon");
      const d = Object.assign({}, base, { key: "perso", prep: by ? "beside" : base.prep === "on" ? "on" : "in", name: (/^(?:a|an|the|shelves)\b|s$/i.test(t.split(/ (?:full|with|covered|lit|turned) /)[0]) ? "" : /^[aeiou]/i.test(t) ? "an " : "a ") + t, obj: by ? "a swivel chair, a lamp and a bed with cushions behind her" : base.obj, seat: by ? "the bed" : base.seat });
      memo.set(id, d); return Object.assign({}, d);
    }
    if (!key) {
      const rank = ["salon", "bureau", "chambre", "cuisine", "terrasse", "jardin", "cafe", "restaurant", "entree"], l = ps.map((p) => fromEn(p) || make(best(scores(p, 1, {})))).filter(Boolean).map((p) => p.key);
      key = rank.find((k) => l.includes(k)) || l[0] || "";
    }
    // Étudiante ou coloc dans « ta chambre » : un petit studio, pas une chambre conjugale
    if (key === "chambre" && /residence|studio|colocat|coloc\b|kot|cite u/.test(nz(sc + " " + c.title))) key = "studio";
    const d = make(key || "salon"); memo.set(id, d); return Object.assign({}, d);
  }
  window.leaDecor = { of, byKey: make, fromEn, first, keys: Object.keys(D) };
})();
