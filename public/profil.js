/*
 * Mon profil : qui est le joueur (sexe, âge, physique, vie, caractère), dans son propre onglet des Réglages.
 *
 * Avant, tout tenait dans une ligne libre (« Homme, 38 ans, … »), collée telle quelle au milieu de la consigne et coupée à
 * 260 caractères. Ici chaque information a sa case, et chacune va au bon endroit :
 *   - ce qui se voit et ce qu'on sait de lui            → toujours donné
 *   - marié, en couple, enfants                         → donné si l'histoire du personnage ne dit pas déjà autre chose
 *   - le côté intime                                    → donné aux adultes de 21 ans et plus, sans lien de sang ; elle ne
 *                                                         le découvre que quand elle le voit
 *
 *   get(st)              → profil enregistré (réglages.profil), complété par l'ancienne biographie
 *   lines(st, c, o)      → lignes de la consigne pour CE personnage
 *   bio(st, c, o)        → la même chose sur une ligne (duos, ancienne consigne)
 *   html(st) / bind(...) → l'onglet
 */
(function () {
  "use strict";
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fold = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’‘]/g, "'").replace(/œ/g, "oe");
  const woman = (st) => String((st && st.userGender) || "").toLowerCase() === "femme";
  const g = (w, m, f) => (w ? f : m);

  // [clé, libellé au masculin, au féminin]
  const C = {
    orient: [["hetero", "Hétéro", "Hétéro"], ["bi", "Bi", "Bi"], ["gay", "Gay", "Lesbienne"]],
    morph: [["mince", "Mince", "Mince"], ["elance", "Élancé", "Élancée"], ["normal", "Normal", "Normale"], ["athletique", "Athlétique", "Athlétique"], ["muscle", "Musclé", "Musclée"], ["costaud", "Costaud", "Sablier"], ["rond", "Un peu rond", "Pulpeuse"], ["tres_rond", "Rond", "Ronde"]],
    cheveux: [["noirs", "Noirs", "Noirs"], ["bruns", "Bruns", "Bruns"], ["chatains", "Châtains", "Châtains"], ["blonds", "Blonds", "Blonds"], ["roux", "Roux", "Roux"], ["gris", "Gris", "Gris"], ["rases", "Rasés", "Très courts"], ["chauve", "Chauve", "Colorés"]],
    yeux: [["marron", "Marron", "Marron"], ["noisette", "Noisette", "Noisette"], ["verts", "Verts", "Verts"], ["bleus", "Bleus", "Bleus"], ["gris", "Gris", "Gris"], ["noirs", "Noirs", "Noirs"]],
    barbe: [["rase", "Rasé"], ["trois_jours", "Barbe de 3 jours"], ["courte", "Barbe courte"], ["longue", "Barbe longue"], ["moustache", "Moustache"]],
    epais: [["fine", "Fine"], ["moyenne", "Moyenne"], ["epaisse", "Épaisse"], ["tres_epaisse", "Très épaisse"]],
    bonnet: ["A", "B", "C", "D", "E", "F", "G", "H"].map((x) => [x, x, x]),
    statut: [["celibataire", "Célibataire", "Célibataire"], ["couple", "En couple", "En couple"], ["fiance", "Fiancé", "Fiancée"], ["marie", "Marié", "Mariée"], ["separe", "Séparé", "Séparée"], ["divorce", "Divorcé", "Divorcée"], ["veuf", "Veuf", "Veuve"]],
    traits: [["doux", "Doux", "Douce"], ["drole", "Drôle", "Drôle"], ["direct", "Direct", "Directe"], ["timide", "Timide", "Timide"], ["protecteur", "Protecteur", "Protectrice"], ["romantique", "Romantique", "Romantique"], ["dominant", "Dominant", "Dominante"], ["calme", "Calme", "Calme"], ["taquin", "Taquin", "Taquine"], ["mysterieux", "Mystérieux", "Mystérieuse"], ["jaloux", "Jaloux", "Jalouse"], ["curieux", "Curieux", "Curieuse"]],
  };
  const lab = (k, v, w) => { const x = (C[k] || []).find((y) => y[0] === v); return x ? String(w && x[2] ? x[2] : x[1]) : ""; };
  const low = (t) => t.charAt(0).toLowerCase() + t.slice(1);
  const num = (v, a, b) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= a && n <= b ? n : 0; };
  const txt = (v, n) => String(v || "").replace(/[\n\r\[\]<>{}]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

  /** Ancienne biographie (« Homme, hetero , 38 ans , musclé , bite de 20 cm bien épaisse ») → cases. */
  function parse(bio, w) {
    const f = " " + fold(bio) + " ", p = {}; let m;
    if ((m = f.match(/(?<!\d)(\d{2}) ?ans/))) { const a = num(m[1], 18, 99); if (a) p.age = a; }
    if ((m = f.match(/(?<!\d)1 ?m(?:etre)? ?(\d{2})(?!\d)/)) || (m = f.match(/(?<!\d)1[.,](\d{2}) ?m/))) p.taille = num(100 + Number(m[1]), 140, 215) || undefined;
    if (/hetero/.test(f)) p.orient = "hetero"; else if (/(?<![a-z])bi(?:sexuel\w*)?(?![a-z])/.test(f)) p.orient = "bi"; else if (/(?<![a-z])(?:gay|homo\w*|lesbienne)(?![a-z])/.test(f)) p.orient = "gay";
    [["muscle", /(?<![a-z])muscle|muscul/], ["athletique", /athlet|sportif|sportive|tonique/], ["mince", /(?<![a-z])mince|maigre|fin(?:e)?(?= corps| silhouette)/], ["costaud", w ? /sablier/ : /costaud|bati|trapu/], ["rond", w ? /pulpeu/ : /un peu (?:rond|enrobe)|petit ventre/], ["tres_rond", /(?<![a-z])(?:rond|ronde|gros|grosse)(?![a-z])/]].some(([k, re]) => (re.test(f) ? (p.morph = k) : ""));
    if (!w && /(?:bite|queue|sexe|penis|verge|engin)/.test(f)) { if ((m = f.match(/(\d{1,2}) ?cm/))) p.long = num(m[1], 8, 30) || undefined; if (/tres epais/.test(f)) p.epais = "tres_epaisse"; else if (/epais|large/.test(f)) p.epais = "epaisse"; }
    if (w && (m = f.match(/(?<!\d)(\d{2,3}) ?([a-h])(?![a-z])/))) { p.tour = num(m[1], 75, 130) || undefined; p.bonnet = m[2].toUpperCase(); }
    if (/(?<![a-z])marie/.test(f)) p.statut = "marie"; else if (/en couple/.test(f)) p.statut = "couple"; else if (/celibataire/.test(f)) p.statut = "celibataire"; else if (/divorce/.test(f)) p.statut = "divorce"; else if (/(?<![a-z])(?:veuf|veuve)/.test(f)) p.statut = "veuf";
    if ((m = f.match(/(?<!\d)(\d) enfants?/))) p.enfants = num(m[1], 0, 9); else if (/un enfant|une fille|un fils/.test(f)) p.enfants = 1;
    return p;
  }
  /** Morceaux de l'ancienne biographie déjà couverts par une case (pour ne pas les dire deux fois). */
  function rest(bio, w, p) { return String(bio || "").split(/\s*[,;\n]\s*|\.\s+/).map((x) => x.trim()).filter((x) => { if (!x) return false; if (/^(?:un )?(?:homme|femme)$/i.test(x)) return false; const k = Object.keys(parse(x, w)); return !(k.length && k.every((z) => p[z] !== undefined && p[z] !== "" && p[z] !== null) && x.split(/\s+/).length <= 8); }).join(", "); }

  function get(st) { const s = st || {}, p = s.profil && typeof s.profil === "object" ? s.profil : null; return Object.assign({}, p ? {} : parse(s.userBio, woman(s)), p || {}); }

  // ---------- Ce que le personnage reçoit ----------
  // L'histoire donne déjà une compagne, une femme, un enfant au joueur : c'est elle qui compte
  const COUPLE = /(?<![\wÀ-ÿ])(?:ta|de ta|avec ta) (?:propre )?(?:compagne|femme|épouse|petite amie|copine|fiancée)(?![\wÀ-ÿ])/i, KIDS = /(?<![\wÀ-ÿ])(?:ta fille|ton fils|tes enfants|ta belle-fille)(?![\wÀ-ÿ])/i;
  const HERS = { "mere-de-ma-compagne": "ta fille", "belle-soeur": "", "amie-de-ta-compagne": "ton amie", "belle-fille": "" };
  const story = (c) => [c && c.title, c && c.scenario, c && c.greeting].map((x) => String(x || "").replace(/[’‘]/g, "'")).join("\n");
  function height(n) { return "1 m " + String(n - 100).padStart(2, "0"); }
  function facts(st) {
    const w = woman(st), p = get(st), A = [];
    if (num(p.age, 18, 99)) A.push(num(p.age, 18, 99) + " ans"); if (num(p.taille, 140, 215)) A.push(height(num(p.taille, 140, 215)));
    if (p.morph) { const m = low(lab("morph", p.morph, w)); if (m) A.push(m === "normal" || m === "normale" ? "corpulence normale" : m === "sablier" ? "silhouette en sablier" : m); }
    if (p.cheveux) { const h = low(lab("cheveux", p.cheveux, w)); if (h) A.push(/^chauve/.test(h) ? h : "cheveux " + h); } if (p.yeux) A.push("yeux " + low(lab("yeux", p.yeux, w)));
    if (!w && p.barbe) { const b = low(lab("barbe", p.barbe)); if (b) A.push(b === "rasé" ? "rasé de près" : b.replace("3 jours", "trois jours")); }
    if (txt(p.signes, 90)) A.push(txt(p.signes, 90)); if (p.orient) A.push(low(lab("orient", p.orient, w)));
    return A;
  }
  function intimate(st) { const w = woman(st), p = get(st); if (w) { const t = num(p.tour, 75, 130); return p.bonnet && /^[A-H]$/.test(p.bonnet) ? "poitrine " + (t || "bonnet ") + p.bonnet : ""; } const n = num(p.long, 8, 30), e = p.epais ? low(lab("epais", p.epais)) : ""; // En mots : le nombre ressortait à voix haute, et de travers (« Vingt centimètres d'épaisseur, c'est ce qu'on dit »)
    const t = !n ? "" : n >= 22 ? "très longue" : n >= 18 ? "longue" : n >= 15 ? "de belle taille" : n >= 12 ? "de taille moyenne" : "plutôt petite"; return n || e ? "queue " + [t, e].filter(Boolean).join(", ") : ""; }
  /** o : { role, kin (ta fille, ta sœur…), grown, blood, stranger } */
  function lines(st, c, o) {
    o = o || {}; const w = woman(st), p = get(st), s = story(c), out = [], F = facts(st), il = g(w, "il", "elle"), Il = g(w, "Il", "Elle");
    const job = txt(p.metier, 70), T = (Array.isArray(p.traits) ? p.traits : []).map((k) => low(lab("traits", k, w))).filter(Boolean).slice(0, 4), extra = txt(rest(st && st.userBio, w, p), 260);
    const age = num(p.age, 18, 99), hers = Number(c && c.age) || 0, gap = age && hers ? hers - age : 0;
    if (F.length) out.push("Son physique et son âge (faits établis, ne les change pas ; n'en parle pas artificiellement sauf si la scène s'y prête) : " + F.join(", ") + "." + (!o.duo && Math.abs(gap) >= 6 ? " " + (gap > 0 ? "Tu as " + gap + " ans de plus " + g(w, "que lui", "qu'elle") : Il + " a " + -gap + " ans de plus que toi") + (o.grown ? " : ça compte dans ta façon de " + g(w, "le", "la") + " regarder." : ".") : ""));
    const L = []; if (job) L.push("métier : " + job); if (txt(p.lieu, 60)) L.push("vit " + (/^(?:à|en|au|aux|dans|sur|chez) /i.test(txt(p.lieu, 60)) ? "" : "à ") + txt(p.lieu, 60)); if (T.length) L.push("de caractère " + T.join(", ")); if (txt(p.aime, 140)) L.push("aime " + txt(p.aime, 140).replace(/^(?:j'aime|aime)\s+/i, "")); if (extra) L.push(extra);
    if (L.length) out.push((o.stranger ? "Ce qui est vrai de " + g(w, "lui", "elle") + " (" + (o.duo ? "elles ne le savent" : "tu ne le sais") + (w ? " que si " + il : " que s'" + il) + (o.duo ? " le leur dit" : " te le dit") + " ou si ça se voit) : " : "Sa vie : ") + L.join(" ; ") + ".");
    // En couple / enfants : l'histoire d'abord, le profil ensuite
    const has = /^(?:couple|fiance|marie)$/.test(p.statut || ""), who = txt(p.partenaire, 30), named = /(?:ta|de ta) (?:compagne|femme|épouse|petite amie|copine|fiancée),? (?!Je |Tu |Elle |Il |Et |Mais )[A-ZÀ-Ý][a-zà-ÿ]{2,}/.test(s), inStory = COUPLE.test(s) || Object.prototype.hasOwnProperty.call(HERS, o.role || "");
    if (inStory) { const k = o.kin || HERS[o.role] || ""; if (has && who && !named && !/séparé|divorc|ancienne compagne|rupture/i.test(s) && (!o.name || fold(who) !== fold(o.name))) out.push((k ? "Sa compagne, " + k + "," : "Sa compagne") + " s'appelle " + who + (o.duo ? " (" + who + " n'est PAS présente dans la scène)." : " (" + who + " n'est PAS là).")); }
    else if (p.statut) {
      const f = { celibataire: "célibataire", couple: "en couple" + (who ? " avec " + who : ""), fiance: g(w, "fiancé", "fiancée") + (who ? " à " + who : ""), marie: g(w, "marié", "mariée") + (who ? " à " + who : ""), separe: g(w, "séparé", "séparée") + (who ? " de " + who : ""), divorce: g(w, "divorcé", "divorcée") + (who ? " de " + who : ""), veuf: g(w, "veuf", "veuve") }[p.statut];
      if (f) out.push("Sa situation : " + il + " est " + f + (o.stranger ? (o.duo ? " (elles l'ignorent tant qu'" + il + " n'en parle pas)" : " (tu l'ignores tant qu'" + il + " ne t'en parle pas" + (/^mari/.test(f) ? ", sauf si tu remarques son alliance" : "") + ")") : has ? (o.duo ? " ; elles le savent" : " ; tu le sais, et ça pèse dans ce qui se passe entre vous") : "") + (has && who ? (o.duo ? " (" + who + " n'est PAS présente dans la scène)" : " (" + who + " n'est PAS là)") : "") + ".");
    }
    const n = num(p.enfants, 1, 9); if (n && !KIDS.test(s)) { const nm = txt(p.enfants_noms, 70); out.push(Il + " a " + (n === 1 ? "un enfant" : n + " enfants") + (nm ? " (" + nm + ")" : "") + " : on peut en parler, " + (n === 1 ? "il ou elle n'est jamais là" : "ils ne sont jamais là") + " pendant vos scènes."); }
    if (txt(p.limites, 140)) out.push("Ses limites, à respecter toujours : " + txt(p.limites, 140) + ".");
    const i = intimate(st); if (i && o.grown && !o.blood) out.push("Son corps, côté intime : " + i + (o.duo ? ". Elles ne le découvrent qu'en le voyant ou en le touchant ; avant, elles n'en savent rien." : ". Tu ne le découvres qu'en le voyant ou en le touchant ; avant, tu n'en sais rien et tu n'en parles pas."));
    return out;
  }
  function bio(st, c, o) { return lines(st, c, o).join(" "); }

  // ---------- L'onglet ----------
  const KEYS = ["age", "taille", "morph", "cheveux", "yeux", "barbe", "signes", "orient", "metier", "lieu", "long", "epais", "tour", "bonnet", "statut", "partenaire", "enfants", "enfants_noms", "traits", "aime", "limites"];
  function html(s) {
    const w = woman(s), p = get(s), has = /^(?:couple|fiance|marie|separe|divorce)$/.test(p.statut || "");
    const chips = (k, multi) => `<div class="pf-chips" data-pf="${k}"${multi ? ' data-multi="4"' : ""}>${C[k].map((x) => { const v = p[k], on = multi ? Array.isArray(v) && v.includes(x[0]) : v === x[0]; return `<button type="button" class="pf-chip${on ? " is-on" : ""}" data-v="${x[0]}" aria-pressed="${on}">${esc(w && x[2] ? x[2] : x[1])}</button>`; }).join("")}</div>`;
    const range = (k, a, b, d, unit) => { const v = num(p[k], a, b); return `<div class="pf-range"><input type="range" min="${a}" max="${b}" step="1" value="${v || d}" data-pf-range="${k}" data-unit="${unit}" class="${v ? "" : "is-off"}" aria-label="${k}" /><output>${v ? (unit === "m" ? height(v) : v + " " + unit) : "non précisé"}</output><button type="button" class="pf-x" data-pf-clear="${k}" aria-label="Effacer"${v ? "" : " hidden"}>✕</button></div>`; };
    const input = (k, ph, max) => `<input class="edit-input" data-pf-text="${k}" maxlength="${max || 90}" value="${esc(p[k] || "")}" placeholder="${esc(ph)}" />`;
    const block = (l, body, hint) => `<div class="settings-block"><label>${l}</label>${body}${hint ? `<p class="hint">${hint}</p>` : ""}</div>`;
    return `
      <div class="section pf-head">
        <h2>👤 Mon profil</h2>
        <p class="hint">Ce que les personnages savent de toi. Tout est facultatif et enregistré aussitôt sur ce téléphone ; ce que tu remplis est envoyé à ton moteur de dialogue avec tes messages.</p>
        <div class="settings-block"><label for="set-username">Prénom</label><input class="edit-input" id="set-username" value="${esc(s.userName || "")}" placeholder="Alex" /></div>
        <div class="settings-block"><label>Je suis</label>
          <div class="set-seg" id="set-gender-seg">${[["homme", "👨 Un homme"], ["femme", "👩 Une femme"]].map(([k, l]) => `<button type="button" class="set-seg-btn${(s.userGender || "homme") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}</div>
        </div>
        ${block("Âge", `<input class="edit-input pf-num" type="number" inputmode="numeric" min="18" max="99" data-pf-num="age" value="${num(p.age, 18, 99) || ""}" placeholder="18 ans ou plus" />`)}
        ${block("Orientation", chips("orient"))}
        ${block("Métier", input("metier", "Électricien, infirmier…", 70))}
        ${block("Lieu de vie", input("lieu", "Dijon, une maison à la campagne…", 60))}
      </div>
      <div class="section">
        <h2>💪 Mon physique</h2>
        ${block("Taille", range("taille", 140, 215, w ? 165 : 178, "m"))}
        ${block("Morphologie", chips("morph"))}
        ${block("Cheveux", chips("cheveux"))}
        ${block("Yeux", chips("yeux"))}
        ${w ? "" : block("Barbe", chips("barbe"))}
        ${block("Signes particuliers", input("signes", "Tatouage à l'épaule, lunettes…", 90))}
      </div>
      <div class="section">
        <h2>🔥 Côté intime</h2>
        ${w ? block("Bonnet", chips("bonnet")) + block("Tour de poitrine", range("tour", 75, 130, 90, "cm")) : block("Longueur du sexe", range("long", 8, 30, 15, "cm")) + block("Épaisseur", chips("epais"))}
        <p class="hint">Utilisé seulement dans les scènes intimes, avec des personnages adultes : elles ne le découvrent qu'en le voyant.</p>
      </div>
      <div class="section">
        <h2>❤️ Ma vie</h2>
        ${block("Situation", chips("statut"))}
        <div class="settings-block" id="pf-partner"${has ? "" : " hidden"}><label>Prénom de ${/^(?:separe|divorce)$/.test(p.statut || "") ? "ton ex" : "la personne"}</label>${input("partenaire", "Julie", 30)}</div>
        ${block("Enfants", `<div class="pf-step" data-pf-step="enfants"><button type="button" data-d="-1" aria-label="Moins">−</button><output>${num(p.enfants, 1, 9) || 0}</output><button type="button" data-d="1" aria-label="Plus">+</button></div>`)}
        <div class="settings-block" id="pf-kids"${num(p.enfants, 1, 9) ? "" : " hidden"}><label>Leurs prénoms</label>${input("enfants_noms", "Léo et Emma", 70)}<p class="hint">On peut en parler, ils ne sont jamais présents dans les scènes.</p></div>
        <p class="hint">Quand l'histoire d'un personnage te donne déjà une compagne ou un enfant, c'est l'histoire qui compte.</p>
      </div>
      <div class="section">
        <h2>🎭 Mon caractère</h2>
        ${block("Quatre traits au plus", chips("traits", true))}
        ${block("Ce que j'aime", input("aime", "la moto, cuisiner, qu'on me taquine…", 140))}
        ${block("Mes limites", input("limites", "Ce que tu ne veux jamais dans une histoire", 140), "Respecté par tous les personnages.")}
        <div class="settings-block"><label for="set-bio">En plus, avec tes mots</label><textarea class="edit-area" id="set-bio" rows="3" placeholder="Un détail, un passé, une habitude…">${esc(s.userBio || "")}</textarea></div>
      </div>
      <div class="section">
        <h2>👁 Ce qu'elles savent</h2>
        <p class="pf-preview" id="pf-preview">${preview(s)}</p>
      </div>`;
  }
  function preview(s) { const l = lines(s, { title: "", scenario: "", greeting: "", age: 0 }, { grown: true }); return l.length ? l.map((x) => esc(x.replace(/ \(faits établis, ne les change pas\)/, "").replace(/ ; tu le sais, et ça pèse[^.]*/, "").replace(/\. Tu ne le découvres[^.]*\./, " (découvert seulement en scène).").replace(/, à respecter toujours/, ""))).join("<br>") : "Rien pour l'instant : remplis ce que tu veux, elles s'en serviront."; }

  /** o : { load, save, redraw } */
  function bind(root, o) {
    const panel = root.querySelector('[data-panel="profil"]'); if (!panel) return;
    const put = (k, v) => { const s = o.load() || {}, p = get(s); if (v === "" || v === 0 || v == null || (Array.isArray(v) && !v.length)) delete p[k]; else p[k] = v; s.profil = p; o.save(s); const e = panel.querySelector("#pf-preview"); if (e) e.innerHTML = preview(s); return p; };
    panel.querySelectorAll(".pf-chips").forEach((box) => box.querySelectorAll(".pf-chip").forEach((b) => { b.onclick = () => {
      const k = box.dataset.pf, max = Number(box.dataset.multi) || 0; let v;
      if (max) { let cur = get(o.load()).traits; cur = Array.isArray(cur) ? cur.slice() : []; v = cur.includes(b.dataset.v) ? cur.filter((x) => x !== b.dataset.v) : cur.concat(b.dataset.v).slice(-max); } else v = b.classList.contains("is-on") ? "" : b.dataset.v;
      put(k, v); box.querySelectorAll(".pf-chip").forEach((x) => { const on = max ? v.includes(x.dataset.v) : x.dataset.v === v; x.classList.toggle("is-on", on); x.setAttribute("aria-pressed", on); });
      if (k === "statut") { const z = panel.querySelector("#pf-partner"); z.hidden = !/^(?:couple|fiance|marie|separe|divorce)$/.test(v); z.querySelector("label").textContent = "Prénom de " + (/^(?:separe|divorce)$/.test(v) ? "ton ex" : "la personne"); }
    }; }));
    panel.querySelectorAll("[data-pf-range]").forEach((r) => { const out = r.parentNode.querySelector("output"), x = r.parentNode.querySelector(".pf-x"), k = r.dataset.pfRange, show = () => { const n = Number(r.value); out.textContent = r.dataset.unit === "m" ? height(n) : n + " " + r.dataset.unit; r.classList.remove("is-off"); x.hidden = false; };
      r.oninput = show; r.onchange = () => { show(); put(k, Number(r.value)); }; x.onclick = () => { put(k, ""); out.textContent = "non précisé"; r.classList.add("is-off"); x.hidden = true; }; });
    panel.querySelectorAll("[data-pf-text]").forEach((i) => { i.onchange = () => put(i.dataset.pfText, txt(i.value, Number(i.maxLength) || 140)); });
    panel.querySelectorAll("[data-pf-num]").forEach((i) => { i.onchange = () => { const n = Number(i.value), ok = num(n, 18, 99); if (i.value && !ok) i.value = ""; put(i.dataset.pfNum, ok); }; });
    panel.querySelectorAll("[data-pf-step]").forEach((b) => { const out = b.querySelector("output"); b.querySelectorAll("button").forEach((z) => { z.onclick = () => { const n = Math.max(0, Math.min(9, Number(out.textContent) + Number(z.dataset.d))); out.textContent = n; put(b.dataset.pfStep, n); const k = panel.querySelector("#pf-kids"); if (k) k.hidden = !n; }; }); });
    const again = () => { const e = panel.querySelector("#pf-preview"); if (e) e.innerHTML = preview(o.load()); }; ["set-username", "set-bio"].forEach((id) => { const e = panel.querySelector("#" + id); if (e) e.addEventListener("change", () => setTimeout(again, 0)); });
  }

  window.leaProfil = { C, KEYS, parse, rest, get, facts, intimate, lines, bio, html, bind, preview };
})();
