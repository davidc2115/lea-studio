/*
 * Onglet Réglages › Réalisme : retouche photo locale d'une image de la galerie (peau, couleurs, grain, flou du fond).
 * But : un rendu plus agréable à l'œil. Ce n'est PAS un outil pour tromper les détecteurs d'images IA : la copie est
 * toujours marquée « image générée par IA » dans ses métadonnées (IPTC DigitalSourceType). L'original n'est pas modifié.
 */
(function () {
  "use strict";
  // Réglages de départ légers : les premiers (peau 60, couleurs 50, flou 25) grisaient la peau et ramollissaient les cheveux
  const DEF = { force: 60, peau: 40, couleurs: 35, grain: 20, flou: 0, ambiance: 75, lum: 0, contraste: 0, ombres: 0, clairs: 0, chaleur: 0, satur: 0 };
  const FINE = [["lum", "Luminosité"], ["contraste", "Contraste"], ["ombres", "Ombres"], ["clairs", "Hautes lumières"], ["chaleur", "Chaleur"], ["satur", "Saturation"]];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  /** Flou de boîte séparable (3 passes ≈ gaussien) sur un plan flottant. */
  function blur(src, w, h, r) {
    r = Math.max(1, Math.round(r));
    let a = Float32Array.from(src), b = new Float32Array(src.length);
    const n = 2 * r + 1;
    for (let p = 0; p < 3; p++) {
      for (let y = 0; y < h; y++) {
        const o = y * w; let s = 0;
        for (let i = -r; i <= r; i++) s += a[o + clamp(i, 0, w - 1)];
        for (let x = 0; x < w; x++) { b[o + x] = s / n; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; }
      }
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let i = -r; i <= r; i++) s += b[clamp(i, 0, h - 1) * w + x];
        for (let y = 0; y < h; y++) { a[y * w + x] = s / n; s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; }
      }
    }
    return a;
  }
  /** Peau probable (0 à 1), d'après la teinte en YCbCr. */
  function skinAt(r, g, b) {
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    if (y < 45) return 0;
    const d = Math.hypot((cb - 108) / 16, (cr - 152) / 15);
    return clamp(1.6 - d, 0, 1);
  }
  const RANKS = [0.02, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 0.98];
  /**
   * Étalonnage d'une photo modèle : courbe de tons (noirs, ombres, tons moyens, hautes lumières, blancs), balance des
   * couleurs dans les ombres / tons moyens / hautes lumières, saturation. Ni son grain, ni son flou, ni ses données EXIF
   * ne sont lus : ils serviraient à faire passer une image IA pour une vraie photo.
   */
  function lookOf(px, w, h) {
    const n = w * h, step = Math.max(1, Math.floor(n / 60000)), ys = [], us = [], vs = [], cs = [], sk = [];
    for (let i = 0; i < n; i += step) {
      const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2], u = -0.168736 * r - 0.331264 * g + 0.5 * b, v = 0.5 * r - 0.418688 * g - 0.081312 * b;
      ys.push(0.299 * r + 0.587 * g + 0.114 * b); us.push(u); vs.push(v); sk.push(1 - 0.92 * skinAt(r, g, b)); cs.push(Math.hypot(u, v));
    }
    const so = ys.slice().sort((a, b) => a - b), tones = RANKS.map((t) => so[Math.min(so.length - 1, Math.floor(so.length * t))]);
    // Couleur de la LUMIÈRE plutôt que des objets : les zones presque grises comptent le plus
    // (ni la peau : un portrait serré faisait passer la couleur de la peau pour celle de la lumière, et la grisait)
    const z = [[0, 0, 1e-6, 1e-6], [0, 0, 1e-6, 1e-6], [0, 0, 1e-6, 1e-6]];
    ys.forEach((y, i) => { const k = sk[i] / (1 + Math.pow(Math.hypot(us[i], vs[i]) / 16, 2)), t = zones(y, tones); for (let c = 0; c < 3; c++) { z[c][0] += us[i] * k * t[c]; z[c][1] += vs[i] * k * t[c]; z[c][2] += k * t[c]; z[c][3] += t[c]; } });
    return { tones, tint: z.map((x) => [x[0] / x[2], x[1] / x[2], clamp(x[2] / x[3] / 0.2, 0, 1)]), sat: cs.sort((a, b) => a - b)[cs.length >> 1] }; // médiane : un seul objet très coloré ne compte pas
  }
  /** Part d'ombre, de ton moyen et de haute lumière d'un point. */
  function zones(y, t) { const a = clamp((t[4] - y) / Math.max(12, t[4] - t[1]), 0, 1), b = clamp((y - t[4]) / Math.max(12, t[7] - t[4]), 0, 1); return [a, 1 - a - b, b]; }
  /** Passage de l'image (s) à la photo modèle (look), avec des bornes : jamais de peau verte ni d'image brûlée. */
  function planLook(s, look, k) {
    const xs = [], yv = [];
    s.tones.forEach((x, i) => { if (xs.length && x - xs[xs.length - 1] < 3) return; xs.push(x); yv.push(clamp(x + clamp((look.tones[i] - x) * k, -52, 44), 0, 255)); });
    // Pentes bornées en partant du milieu : pas d'aplat ni de cassure dans les dégradés
    const m = Math.floor(xs.length / 2), seg = (d, dx) => clamp(d, 0.5 * dx, 1.75 * dx);
    for (let i = m + 1; i < xs.length; i++) yv[i] = yv[i - 1] + seg(yv[i] - yv[i - 1], xs[i] - xs[i - 1]);
    for (let i = m - 1; i >= 0; i--) yv[i] = yv[i + 1] - seg(yv[i + 1] - yv[i], xs[i + 1] - xs[i]);
    xs.unshift(-1); yv.unshift(yv[0] - (xs[1] + 1) * 0.85); xs.push(256); yv.push(yv[yv.length - 1] + (256 - xs[xs.length - 2]) * 0.85);
    const raw = new Float32Array(256), lut = new Float32Array(256);
    for (let i = 0, j = 0; i < 256; i++) { while (j < xs.length - 2 && i > xs[j + 1]) j++; raw[i] = clamp(yv[j] + (yv[j + 1] - yv[j]) * (i - xs[j]) / Math.max(1e-3, xs[j + 1] - xs[j]), 0, 255); }
    for (let i = 0; i < 256; i++) { let t = 0; for (let d = -9; d <= 9; d++) t += raw[clamp(i + d, 0, 255)]; lut[i] = t / 19; }
    return { lut, tint: s.tint.map((t, i) => { const c = k * Math.min(t[2], look.tint[i][2]); return [clamp((look.tint[i][0] - t[0]) * c, -13, 13), clamp((look.tint[i][1] - t[1]) * c, -10, 10)]; }), sat: clamp(1 + ((look.sat + 4) / (s.sat + 4) - 1) * k, 0.55, 1.18) };
  }
  function applyLook(px, w, h, look, a) {
    const k = clamp(a, 0, 1); if (!look || !k) return px;
    const s = lookOf(px, w, h), p = planLook(s, look, k), zt = Array.from({ length: 256 }, (_, y) => { const t = zones(y, s.tones); return [0, 1].map((c) => t[0] * p.tint[0][c] + t[1] * p.tint[1][c] + t[2] * p.tint[2][c]); });
    return recolor(px, w, h, p.lut, (y) => zt[y], p.sat);
  }
  /** Nouvelle luminosité (lut), dominante (par niveau) et saturation ; la peau en prend un peu moins. */
  function recolor(px, w, h, lut, tint, gs) {
    for (let j = 0; j < w * h * 4; j += 4) {
      const r = px[j], g = px[j + 1], b = px[j + 2], y = 0.299 * r + 0.587 * g + 0.114 * b, sk = 1 - 0.4 * skinAt(r, g, b), yi = Math.round(y), t = tint(yi);
      const up = lut[yi] - y, ny = y + up * (up > 0 ? sk : 1); // un visage éclairci n'est jamais brûlé
      // Les couleurs suivent la luminosité, sinon une image assombrie paraît trop vive
      const q = (1 + (gs - 1) * sk) * Math.pow(clamp((ny + 12) / (y + 12), 0.5, 1.6), 0.6);
      const u = (-0.168736 * r - 0.331264 * g + 0.5 * b) * q + t[0] * sk, v = (0.5 * r - 0.418688 * g - 0.081312 * b) * q + t[1] * sk;
      px[j] = clamp(ny + 1.402 * v, 0, 255); px[j + 1] = clamp(ny - 0.344136 * u - 0.714136 * v, 0, 255); px[j + 2] = clamp(ny + 1.772 * u, 0, 255);
    }
    return px;
  }
  /** Réglages fins, de -50 à 50. */
  function fineTune(px, w, h, o) {
    if (!FINE.some(([k]) => o[k])) return px;
    const lut = new Float32Array(256), g = Math.pow(2, -o.lum / 60), c = o.contraste / 50, t = [-o.chaleur * 0.2, o.chaleur * 0.13];
    for (let i = 0; i < 256; i++) {
      let y = Math.pow(i / 255, g);
      y += c * 0.55 * (y - 0.46) * (1 - Math.pow(Math.abs(2 * y - 1), 3)); // les extrêmes ne sont pas écrasés
      y += o.ombres / 50 * 0.75 * y * Math.pow(1 - y, 3) + o.clairs / 50 * 0.75 * (1 - y) * Math.pow(y, 3) + o.clairs / 50 * 0.05 * Math.pow(y, 4);
      lut[i] = clamp(y, 0, 1) * 255;
    }
    return recolor(px, w, h, lut, () => t, 1 + o.satur / 65);
  }
  /** Ce qui a été repris de la photo modèle, en clair. */
  function lookText(s, look, k) {
    const p = planLook(s, look, clamp(k, 0, 1)), T = s.tones, at = (y) => p.lut[Math.round(y)], sg = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v);
    const c = Math.round(((at(T[7]) - at(T[1])) / Math.max(1, T[7] - T[1]) - 1) * 100), l = Math.round((at(T[4]) - T[4]) / 2.55), w = Math.round((p.tint[1][1] - p.tint[1][0]) * 2);
    return `Repris de la photo : luminosité ${sg(l)}, contraste ${sg(c)}, ombres ${sg(Math.round((at(T[1]) - T[1]) / 2.55))}, hautes lumières ${sg(Math.round((at(T[7]) - T[7]) / 2.55))}, chaleur ${sg(w)}, saturation ${sg(Math.round((p.sat - 1) * 100))}.`;
  }
  /** Retouche sur place les pixels RGBA. focus = point net (0 à 1), look = ambiance d'une photo modèle. */
  function pixels(px, w, h, opts, focus, look) {
    const o = Object.assign({}, DEF, opts || {}), k = clamp(o.force, 0, 100) / 100;
    if (look) applyLook(px, w, h, look, o.ambiance / 100);
    fineTune(px, w, h, o);
    if (!k) return px;
    const peau = k * o.peau / 100, coul = k * o.couleurs / 100, grain = k * o.grain / 100, flou = k * o.flou / 100;
    const n = w * h, unit = Math.max(1, Math.min(w, h) / 768), f = focus || { x: 0.5, y: 0.3 };
    let mask = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) mask[i] = skinAt(px[j], px[j + 1], px[j + 2]);
    mask = blur(mask, w, h, 3 * unit);
    if (flou > 0) {
      // Fond adouci loin du sujet ; la peau reste nette
      const ch = [0, 1, 2].map((c) => { const p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = px[i * 4 + c]; return blur(p, w, h, (1 + 5 * flou) * unit); });
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const dx = (x / w - f.x) / 0.34, dy = Math.max(0, Math.abs(y / h - f.y) - 0.25) / 0.6, i = y * w + x;
        const d = clamp(Math.hypot(dx, dy) - 0.75, 0, 1) * clamp(1 - 1.5 * mask[i], 0, 1) * Math.min(1, flou * 2.5);
        if (d > 0.01) for (let c = 0; c < 3; c++) px[i * 4 + c] += (ch[c][i] - px[i * 4 + c]) * d;
      }
    }
    const rand = rng(w * 7919 + h), noise = () => { const t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = rand() + rand() + rand() - 1.5; return t; };
    const fine = noise(), g1 = unit > 1.4 ? blur(fine, w, h, 1) : fine, gk = unit > 1.4 ? 3 : 1;
    const wide = blur(noise(), w, h, 1.4 * unit);
    let luma = new Float32Array(n);
    for (let i = 0; i < n; i++) luma[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
    const soft = blur(luma, w, h, 6 * unit);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      let r = px[j], g = px[j + 1], b = px[j + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b, s = mask[i];
      // Couleurs : saturation ramenée (surtout les plus vives), noirs légèrement relevés, blancs moins brûlés
      const sat = Math.max(r, g, b) - Math.min(r, g, b), q = 1 - coul * (0.08 + 0.3 * sat / 255) * (1 - 0.8 * s); // la peau garde sa chaleur
      let ny = y + coul * (3 * (1 - y / 255) * (1 - y / 255) - 7 * Math.pow(y / 255, 3));
      // Peau : reflets « plastique » atténués, léger relief de texture
      if (s > 0.02) {
        const shine = Math.max(0, y - soft[i]) * clamp((y - 150) / 70, 0, 1);
        ny += s * peau * (-0.5 * shine + 9 * wide[i] + 1.2 * fine[i]);
      }
      ny += grain * 13 * gk * g1[i] * (0.45 + 0.55 * (1 - Math.abs(y - 110) / 145));
      px[j] = clamp(ny + (r - y) * q, 0, 255); px[j + 1] = clamp(ny + (g - y) * q, 0, 255); px[j + 2] = clamp(ny + (b - y) * q, 0, 255);
    }
    return px;
  }
  /** Mention « image générée par IA » (XMP, norme IPTC) ajoutée au JPEG ; toujours présente, sans réglage. */
  function labelJpeg(dataUrl) {
    const bin = atob(String(dataUrl).split(",")[1] || "");
    if (bin.charCodeAt(0) !== 0xff || bin.charCodeAt(1) !== 0xd8) throw new Error("JPEG attendu");
    const xmp = "http://ns.adobe.com/xap/1.0/\0" + '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
      '<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmp:CreatorTool="Lea Studio" ' +
      'Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">Image generee par IA (Lea Studio), retouchee</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
    const len = xmp.length + 2;
    // Après l'en-tête JFIF s'il existe
    let at = 2;
    if (bin.charCodeAt(2) === 0xff && bin.charCodeAt(3) === 0xe0) at = 4 + bin.charCodeAt(4) * 256 + bin.charCodeAt(5);
    return "data:image/jpeg;base64," + btoa(bin.slice(0, at) + "\xff\xe1" + String.fromCharCode(len >> 8, len & 255) + xmp + bin.slice(at));
  }

  // ---------- Interface ----------
  const S = { charId: "", key: "", opts: Object.assign({}, DEF), shown: 12, focus: null, src: null, busy: 0, saved: "", look: null, lookUrl: "" };
  const isGen = (g) => String(g || "").indexOf("gallery:") === 0;
  function people() {
    const st = window.leaRealismState ? window.leaRealismState() : {}, seen = new Set(), out = [];
    [st.character, st.leaCharacter].concat(st.importedCharacters || [], st.castCharacters || []).forEach((c) => {
      if (!c || seen.has(String(c.id))) return;
      seen.add(String(c.id));
      if ((c.gallery || []).some(isGen)) out.push(c);
    });
    return out;
  }
  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function html() {
    const slider = (k, l, mid) => `<label class="real-row"><span>${l}</span><input type="range" min="${mid ? -50 : 0}" max="${mid ? 50 : 100}" step="${mid ? 2 : 5}" data-real="${k}" value="${S.opts[k]}" /><output>${S.opts[k]}</output></label>`;
    return `<div class="section"><h2>✨ Réalisme</h2>
      <p class="hint">Donne un rendu plus photo à une image IA, de la galerie d'un personnage ou de ton téléphone : peau moins lisse, couleurs plus douces, léger grain. Tout se fait sur ton téléphone.</p>
      <div class="settings-block"><label for="real-char">Personnage</label><select class="edit-input" id="real-char"></select></div>
      <div class="real-grid" id="real-grid"></div>
      <button type="button" class="btn btn-secondary" id="real-import">📁 Ouvrir une image de mon téléphone</button>
      <input type="file" id="real-file" accept="image/*" class="hidden" />
      <div id="real-work" class="hidden">
        <div class="real-view" id="real-view"><img id="real-before" alt="Avant" /><canvas id="real-after"></canvas><i id="real-line"></i><span class="real-tag">Avant</span><span class="real-tag is-right">Après</span></div>
        <input type="range" min="0" max="100" value="50" id="real-split" aria-label="Comparer avant et après" />
        <p class="hint">Glisse pour comparer. Touche le visage sur l'image pour choisir le point net.</p>
        ${slider("force", "Intensité")}${slider("peau", "Peau naturelle")}${slider("couleurs", "Couleurs douces")}${slider("grain", "Grain")}${slider("flou", "Flou du fond")}
        <h3 class="real-sub">🎨 Ambiance d'une photo</h3>
        <p class="hint">Reprend la lumière et les couleurs d'une photo de ton téléphone : luminosité, contraste, ombres, hautes lumières, chaleur et saturation.</p>
        <button type="button" class="btn btn-secondary" id="real-look">📷 Choisir la photo modèle</button>
        <input type="file" id="real-look-file" accept="image/*" class="hidden" />
        <div id="real-look-on" class="hidden"><div class="real-look-row"><img id="real-look-img" alt="Photo modèle" /><button type="button" class="btn btn-secondary" id="real-look-off">✕ Retirer</button></div>${slider("ambiance", "Force")}<p class="hint" id="real-look-info"></p></div>
        <details class="real-fine"${FINE.some(([k]) => S.opts[k]) ? " open" : ""}><summary>🎚️ Réglages fins</summary>${FINE.map(([k, l]) => slider(k, l, true)).join("")}</details>
        <div class="btn-row"><button type="button" class="btn btn-primary" id="real-save">💾 Enregistrer une copie</button><button type="button" class="btn btn-secondary" id="real-dl">⬇ Télécharger</button></div>
        <button type="button" class="btn btn-secondary" id="real-reset">↺ Réglages d'origine</button>
        <p class="hint">L'image d'origine n'est pas modifiée. La copie garde la mention « image générée par IA » dans ses informations.</p>
      </div></div>`;
  }
  function bind(root) {
    const $ = (id) => root.querySelector("#" + id), tell = (t) => { try { window.leaRealismToast(t); } catch (_) {} };
    if (!$("real-char")) return;
    const srcOf = (k) => (k === "import" ? S.imported : window.leaRealismSrc ? window.leaRealismSrc(k) : k);
    const current = () => people().find((c) => String(c.id) === S.charId);
    function drawPeople() {
      const list = people();
      if (!list.some((c) => String(c.id) === S.charId)) { S.charId = list.length ? String(list[0].id) : ""; if (S.key !== "import") S.key = ""; }
      $("real-char").innerHTML = list.length ? list.map((c) => `<option value="${esc(c.id)}"${String(c.id) === S.charId ? " selected" : ""}>${esc(c.name)} (${(c.gallery || []).filter(isGen).length})</option>`).join("") : "<option>Aucune image générée</option>";
      drawGrid();
    }
    function drawGrid() {
      const c = current(), g = c ? c.gallery.filter(isGen) : [], box = $("real-grid");
      box.innerHTML = g.slice(0, S.shown).map((k) => `<button type="button" class="real-thumb${k === S.key ? " is-on" : ""}" data-key="${esc(k)}"><img loading="lazy" src="${esc(srcOf(k))}" alt="" /></button>`).join("") +
        (g.length > S.shown ? `<button type="button" class="real-thumb real-more">+${g.length - S.shown}</button>` : "") || '<p class="hint">Génère d\'abord une image pour un personnage.</p>';
      box.querySelectorAll("[data-key]").forEach((b) => { b.onclick = () => { S.key = b.dataset.key; S.focus = null; box.querySelectorAll(".real-thumb").forEach((x) => x.classList.toggle("is-on", x === b)); open(); }; });
      const more = box.querySelector(".real-more"); if (more) more.onclick = () => { S.shown += 12; drawGrid(); };
      if (S.key !== "import" && (!S.key || !g.includes(S.key))) { S.key = ""; $("real-work").classList.add("hidden"); }
    }
    function open() {
      const url = srcOf(S.key); if (!url) { tell("Image introuvable."); return; }
      const img = new Image();
      img.onload = () => { S.src = img; $("real-before").src = url; $("real-work").classList.remove("hidden"); draw(); };
      img.onerror = () => tell("Image illisible.");
      img.src = url;
    }
    function draw() {
      const id = ++S.busy; $("real-view").classList.add("is-busy");
      setTimeout(() => {
        if (id !== S.busy || !S.src) return;
        const sc = Math.min(1, 2048 / Math.max(S.src.naturalWidth, S.src.naturalHeight)), w = Math.round(S.src.naturalWidth * sc), h = Math.round(S.src.naturalHeight * sc);
        const cv = $("real-after"); if (!cv) return;
        cv.width = w; cv.height = h;
        const cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(S.src, 0, 0, w, h);
        const d = cx.getImageData(0, 0, w, h);
        if (S.look) $("real-look-info").textContent = lookText(lookOf(d.data, w, h), S.look, S.opts.ambiance / 100);
        pixels(d.data, w, h, S.opts, S.focus, S.look); cx.putImageData(d, 0, 0);
        $("real-view").classList.remove("is-busy"); split();
      }, 30);
    }
    function split() { const v = Number($("real-split").value); $("real-after").style.clipPath = `inset(0 0 0 ${v}%)`; $("real-line").style.left = v + "%"; }
    const result = () => labelJpeg($("real-after").toDataURL("image/jpeg", 0.93));
    const ready = () => S.src && S.key && !$("real-view").classList.contains("is-busy");
    $("real-char").onchange = () => { S.charId = $("real-char").value; if (S.key !== "import") S.key = ""; S.shown = 12; drawGrid(); };
    $("real-split").oninput = split;
    // Image du téléphone : lue sur place, rien n'est envoyé
    $("real-import").onclick = () => $("real-file").click();
    $("real-file").onchange = () => {
      const f = $("real-file").files && $("real-file").files[0]; $("real-file").value = ""; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { S.imported = String(rd.result || ""); S.key = "import"; S.focus = null; root.querySelectorAll(".real-thumb").forEach((x) => x.classList.remove("is-on")); open(); };
      rd.onerror = () => tell("Image illisible.");
      rd.readAsDataURL(f);
    };
    $("real-view").onclick = (e) => { const r = $("real-view").getBoundingClientRect(); S.focus = { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; draw(); };
    root.querySelectorAll("[data-real]").forEach((el) => {
      el.oninput = () => { el.parentNode.querySelector("output").textContent = el.value; };
      el.onchange = () => { S.opts[el.dataset.real] = Number(el.value); draw(); };
    });
    // Photo modèle : réduite et mesurée sur place, jamais enregistrée ni envoyée
    const showLook = () => { $("real-look-on").classList.toggle("hidden", !S.look); if (S.look) $("real-look-img").src = S.lookUrl; $("real-look").textContent = S.look ? "📷 Changer de photo modèle" : "📷 Choisir la photo modèle"; };
    $("real-look").onclick = () => $("real-look-file").click();
    $("real-look-file").onchange = () => {
      const f = $("real-look-file").files && $("real-look-file").files[0]; $("real-look-file").value = ""; if (!f) return;
      const url = URL.createObjectURL(f), im = new Image();
      im.onload = () => {
        const sc = Math.min(1, 320 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.naturalWidth * sc)); c.height = Math.max(1, Math.round(im.naturalHeight * sc));
        const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        S.look = lookOf(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); S.lookUrl = c.toDataURL("image/jpeg", 0.8); showLook(); draw();
      };
      im.onerror = () => { URL.revokeObjectURL(url); tell("Photo illisible."); };
      im.src = url;
    };
    $("real-look-off").onclick = () => { S.look = null; S.lookUrl = ""; showLook(); draw(); };
    showLook();
    $("real-reset").onclick = () => { S.opts = Object.assign({}, DEF); S.focus = null; root.querySelectorAll("[data-real]").forEach((el) => { el.value = S.opts[el.dataset.real]; el.parentNode.querySelector("output").textContent = el.value; }); draw(); };
    $("real-save").onclick = () => {
      if (!ready()) return;
      if (!S.charId) { tell("Aucun personnage avec une galerie : utilise « Télécharger »."); return; }
      try { if (!window.leaRealismSave(S.charId, result(), S.key, current())) throw new Error("enregistrement impossible"); tell("✨ Copie ajoutée à la galerie."); drawPeople(); }
      catch (e) { tell("Copie non enregistrée : " + String((e && e.message) || e).slice(0, 80)); }
    };
    $("real-dl").onclick = () => { if (!ready()) return; try { tell(window.leaRealismDownload(result()) ? "⬇ Enregistrée dans Téléchargements." : "Téléchargement impossible."); } catch (_) { tell("Téléchargement impossible."); } };
    const start = () => { drawPeople(); if (S.key) open(); };
    const tab = root.querySelector('.set-tabs [data-tab="realisme"]');
    if (tab) tab.addEventListener("click", start);
    if (tab && tab.classList.contains("is-active")) start();
  }
  window.leaRealism = { html, bind, pixels, lookOf, lookText, labelJpeg, DEF };
})();
