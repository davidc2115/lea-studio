/**
 * Léa Studio — Léa uniquement · chat + images Cloudflare profil
 */
const state = {
  character: null,
  chat: { messages: [] },
  view: "discover",
  editMode: false,
  lbIndex: 0,
  sending: false,
  importedCharacters: [],
  castCharacters: [],
  leaCharacter: null,
  chatListMode: true,
  genRunning: false,
  genBanner: null,
};

const $ = (id) => document.getElementById(id);

/** Bannière de génération (profil + toast global) */
function setGenBanner(msg, kind) {
  const text = String(msg || "").trim();
  const k = kind === "ok" || kind === "bad" ? kind : "";
  state.genBanner = text ? { msg: text, kind: k } : null;

  const status = $("gen-status");
  if (status) {
    if (!text) {
      status.innerHTML = "";
    } else {
      const cls = k === "ok" ? "ok" : k === "bad" ? "bad" : "busy";
      status.innerHTML = '<span class="status-pill ' + cls + '">' + escapeHtml(text) + "</span>";
    }
  }

  let toast = $("gen-banner-toast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "gen-banner-toast";
    toast.setAttribute("role", "status");
    document.body.appendChild(toast);
  }
  if (!text) {
    toast.className = "gen-banner-toast";
    toast.textContent = "";
    return;
  }
  toast.textContent = text;
  toast.className = "gen-banner-toast show" + (k ? " " + k : " busy");
  if (k === "ok" || k === "bad") {
    try { clearTimeout(setGenBanner._hideTimer); } catch (_) {}
    setGenBanner._hideTimer = setTimeout(() => {
      if (toast && state.genBanner && state.genBanner.kind === k) {
        toast.classList.remove("show");
      }
    }, k === "ok" ? 5500 : 9000);
  }
}

/** Statut et installation explicites du pack SD.cpp requis par le profil img2img local. */
let sdPackPollActive = false;
function readSdCppPackStatus() {
  let status = {}, info = {};
  try { status = JSON.parse(window.LeaAndroid && window.LeaAndroid.sdCppStatus ? window.LeaAndroid.sdCppStatus() : "{}"); } catch (_) {}
  try { info = JSON.parse(window.LeaAndroid && window.LeaAndroid.bridgeInfo ? window.LeaAndroid.bridgeInfo() : "{}"); } catch (_) {}
  return { status, info };
}
function updateSdCppPackStatus() {
  const box = $("sdcpp-status"), button = $("sdcpp-download");
  if (!box) return;
  if (!window.LeaAndroid || typeof window.LeaAndroid.sdCppStatus !== "function") {
    box.textContent = "Pont Android SD.cpp indisponible. Mets à jour l’application avec le dernier APK.";
    if (button) button.disabled = true;
    return;
  }
  const { status, info } = readSdCppPackStatus();
  const detail = String(status.downloadStatus || info.dlStatus || "").trim();
  box.textContent = status.ready && status.upgrade && !status.downloading
    ? "Pack SD.cpp installé avec le SD 1.5 de base (visages déformés). Mets-le à jour : modèle photo Realistic Vision, 1,6 Go, Wi-Fi conseillé."
    : status.ready && !status.downloading
    ? "✓ Pack SD.cpp prêt · " + String(status.model || "modèle") + " · " + String(status.modelMb || 0) + " Mo"
    : status.downloading
      ? (detail || "Installation du pack SD.cpp en cours…")
      : (status.note || "Pack SD.cpp non installé.") + (/échec|erreur|http [45]\\d\\d/i.test(detail) ? " · " + detail : "");
  if (button) {
    const upgrade = !!(status.ready && status.upgrade);
    button.disabled = (!!status.ready && !upgrade) || !!status.downloading || sdPackPollActive || typeof window.LeaAndroid.downloadSdCppModel !== "function";
    button.textContent = (status.downloading || sdPackPollActive) ? "⏳ Installation en cours…" : upgrade ? "⬆️ Mettre à jour le modèle (photo réaliste)" : status.ready ? "✓ Pack installé" : (status.downloading || sdPackPollActive) ? "⏳ Installation en cours…" : "⬇️ Installer le pack SD.cpp";
  }
}
function startSdCppPackDownload() {
  const box = $("sdcpp-status"), button = $("sdcpp-download");
  if (!window.LeaAndroid || typeof window.LeaAndroid.downloadSdCppModel !== "function") {
    if (box) box.textContent = "Fonction de téléchargement absente. Installe le dernier APK.";
    return;
  }
  const cur = readSdCppPackStatus().status;
  if ((cur.ready && !cur.upgrade) || sdPackPollActive) { updateSdCppPackStatus(); return; }
  sdPackPollActive = true;
  if (button) { button.disabled = true; button.textContent = "⏳ Préparation du pack…"; }
  if (box) box.textContent = "Préparation du binaire puis téléchargement du modèle photo Realistic Vision (1,6 Go)… Wi-Fi recommandé.";
  try { window.LeaAndroid.downloadSdCppModel(""); }
  catch (e) {
    sdPackPollActive = false;
    if (box) box.textContent = "Échec du lancement : " + String(e && e.message || e);
    updateSdCppPackStatus();
    return;
  }
  const poll = () => {
    const { status, info } = readSdCppPackStatus();
    const detail = String(status.downloadStatus || info.dlStatus || "").trim();
    if (box) box.textContent = status.ready
      ? "✓ Pack SD.cpp prêt · " + String(status.model || "modèle") + " · " + String(status.modelMb || 0) + " Mo"
      : status.downloading
        ? (detail || "Installation du pack SD.cpp en cours…")
        : (status.note || "Pack SD.cpp non installé.") + (detail ? " · " + detail : "");
    if (status.ready) { sdPackPollActive = false; updateSdCppPackStatus(); return; }
    if (status.downloading === false) {
      sdPackPollActive = false;
      if (box) box.textContent = status.note || detail || "Installation terminée sans pack complet. Consulte le statut et réessaie.";
      if (button) { button.disabled = false; button.textContent = "↻ Réessayer l’installation"; }
      return;
    }
    setTimeout(poll, 1600);
  };
  setTimeout(poll, 900);
}

/** Attente AI Horde, affichée pendant qu'une image est en file (avant : aucun repère pendant toute l'attente). */
window.leaOnHordeWait = function (text) {
  if (!text) return;
  const status = state.genRunning && $("gen-status"), typing = $("chat-typing");
  if (status) status.innerHTML = '<span class="status-pill busy">⏳ ' + escapeHtml(text) + "</span>";
  if (typing && /^🎨 Illustration de la scène/.test(typing.textContent || "")) typing.textContent = "🎨 Illustration de la scène · " + text;
};

/** Progression réelle du moteur MNN, alimentée par les callbacks natifs des étapes de diffusion. */
window.leaOnImageProgress = function (payload) {
  if (!state.genRunning) return;
  const p = payload || {};
  const pct = Math.max(0, Math.min(100, Math.round(Number(p.progress) || 0)));
  const note = String(p.note || "Génération locale en cours…").slice(0, 150);
  setGenBanner("📱 " + note + " · " + pct + "%", "");
  const status = $("gen-status");
  if (status) {
    status.innerHTML =
      '<span class="status-pill busy">' + escapeHtml(note) + " · " + pct + '%</span>' +
      '<div role="progressbar" aria-label="Progression de la génération locale" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"' +
      ' style="height:6px;margin-top:8px;width:100%;overflow:hidden;border-radius:8px;background:rgba(127,127,127,.22)">' +
      '<div style="height:100%;width:' + pct + '%;border-radius:8px;background:var(--accent,#8b7cff);transition:width .25s ease"></div></div>';
  }
};


async function api(path, opts = {}) {
  if (typeof window.leaNativeApi === "function") {
    try {
      return await window.leaNativeApi(path, {
        method: opts.method || "GET",
        body: opts.body,
      });
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      const bridge = (window.LeaAndroid && typeof window.LeaAndroid.httpPostJson === "function") ? "oui" : "non";
      throw new Error(msg + " [bridge=" + bridge + "]");
    }
  }
  if (String(location.protocol || "").indexOf("file") === 0) {
    const hasBridge = !!(window.LeaAndroid);
    throw new Error(
      hasBridge
        ? "Module natif incomplet (leaNativeApi manquant) — réinstalle l'APK du dernier build vert"
        : "Pont Android absent (LeaAndroid) — ouvre l'app installée (pas Chrome) et réinstalle l'APK du dernier build"
    );
  }
  const res = await fetch(path, {
    method: opts.method || "GET",
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body,
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    let message = t || "HTTP " + res.status;
    try {
      const payload = JSON.parse(t);
      if (payload && payload.error) message = String(payload.error);
    } catch (_) {}
    throw new Error(message);
  }
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}
window.leaAppApi = api;


function resolveImgSrc(src) {
  if (!src) return "";
  src = fixLegacyImgPath(src);
  if (String(src).indexOf("gallery:") === 0) {
    if (window.LeaAndroid && typeof window.LeaAndroid.loadGalleryImage === "function") {
      try {
        const d = window.LeaAndroid.loadGalleryImage(src);
        if (d && d.length > 32) return d;
      } catch (_) {}
    }
    return "";
  }
  return src;
}

function persistGeneratedImage(charId, dataUrl) {
  if (!dataUrl) return "";
  if (String(dataUrl).indexOf("gallery:") === 0) return dataUrl;
  if (window.LeaAndroid && typeof window.LeaAndroid.saveGalleryImage === "function") {
    try {
      const key = window.LeaAndroid.saveGalleryImage(charId || "lea", dataUrl);
      if (key && key.indexOf("gallery:") === 0) return key;
    } catch (_) {}
  }
  return dataUrl;
}

// ---------- Réglages › Réalisme (realisme.js) ----------
window.leaRealismState = () => state;
window.leaRealismSrc = (k) => resolveImgSrc(k);
window.leaRealismToast = (t) => toast(t);
/** Copie retouchée ajoutée à la galerie ; l'original et la photo de profil ne changent pas. */
window.leaRealismSave = (charId, dataUrl, fromKey, c) => {
  const key = persistGeneratedImage(charId, dataUrl);
  if (!key || String(key).indexOf("gallery:") !== 0) return "";
  persistImageToCharacter(charId, key, c, { noAutoCover: true });
  try { window.leaSaveImgMeta(key, Object.assign({}, (typeof imgMeta === "function" && imgMeta(fromKey)) || {}, { realism: true, from: fromKey })); } catch (_) {}
  return key;
};
window.leaRealismDownload = (dataUrl) => {
  const name = "lea-realisme-" + Date.now() + ".jpg";
  if (window.LeaAndroid && window.LeaAndroid.saveBase64ToDownloads) return !!window.LeaAndroid.saveBase64ToDownloads(dataUrl, name);
  const a = document.createElement("a"); a.href = dataUrl; a.download = name; document.body.appendChild(a); a.click(); a.remove(); return true;
};

// ---------- Images en arrière-plan (Android) ----------
/** Met une image AI Horde en file côté Android ; renvoie {jobId} (ou le résultat complet sur une ancienne appli). */
async function hordeEnqueue(body) {
  return api("/api/image/horde", { method: "POST", body: JSON.stringify(Object.assign({}, body, { enqueueOnly: true })) });
}
async function hordeAwait(queued) {
  if (queued && queued.jobId) return api("/api/image/horde/wait", { method: "POST", body: JSON.stringify({ jobId: queued.jobId }) });
  return queued;
}
function hordeCancelQueued() {
  try { if (window.LeaAndroid && window.LeaAndroid.hordePipelineCancelQueued) return Number(window.LeaAndroid.hordePipelineCancelQueued()) || 0; } catch (_) {}
  return 0;
}
const BG_HINT = "Tu peux verrouiller le téléphone : une notification te prévient.";

function appendSceneImageToChat(charId, stored) {
  const msg = { role: "assistant", content: "", image: stored, ts: Date.now() };
  if (state.character && String(state.character.id) === String(charId) && state.chat) {
    state.chat.messages = state.chat.messages || [];
    if (!state.chat.messages.some((m) => m.image === stored)) state.chat.messages.push(msg);
    try { localStorage.setItem("lea.chat." + charId, JSON.stringify(state.chat)); } catch (_) {}
    if (state.view === "chat") { try { paintMessages(); } catch (_) {} }
    return;
  }
  try {
    const saved = JSON.parse(localStorage.getItem("lea.chat." + charId) || '{"messages":[]}');
    saved.messages = Array.isArray(saved.messages) ? saved.messages : [];
    if (!saved.messages.some((m) => m.image === stored)) saved.messages.push(msg);
    localStorage.setItem("lea.chat." + charId, JSON.stringify(saved));
  } catch (_) {}
}

/** Images terminées pendant que l'appli était fermée : on les rattache à leur profil. */
function adoptBackgroundResults() {
  if (!window.LeaAndroid || typeof window.LeaAndroid.bgResults !== "function") return 0;
  let list = [];
  try { list = JSON.parse(String(window.LeaAndroid.bgResults() || "[]")); } catch (_) { list = []; }
  const awaited = window.__leaAwaitedJobs || new Set();
  let adopted = 0;
  for (const r of list) {
    if (!r || !r.jobId || awaited.has(r.jobId)) continue; // encore suivie par l'écran en cours
    try {
      const c = r.galleryKey ? findCharacterById(r.charId) : null;
      if (c) {
        try {
          let m = r.meta; if (typeof m === "string") { try { m = JSON.parse(m); } catch (_) { m = {}; } }
          if (window.leaSaveImgMeta) window.leaSaveImgMeta(r.galleryKey, Object.assign({}, m || {}, { faceFixed: !!r.faceFixed }));
        } catch (_) {}
        persistImageToCharacter(String(r.charId), r.galleryKey, c, { noAutoCover: r.kind === "portrait" || r.kind === "reward" || r.kind === "spont" });
        if (r.kind === "spont" && typeof spontPhotoAdopt === "function") spontPhotoAdopt(String(r.charId), r.jobId, r.galleryKey);
        if (r.kind === "scene" || r.kind === "reward") appendSceneImageToChat(String(r.charId), r.galleryKey);
        adopted++;
      }
    } catch (_) {}
    try { window.LeaAndroid.bgAck(r.jobId); } catch (_) {}
  }
  return adopted;
}

/** Visage affiné sur une image déjà livrée (même fichier) : fiche mise à jour, écran redessiné. */
window.leaOnImageRefined = function () {
  let list = [];
  try { list = JSON.parse(String((window.LeaAndroid && window.LeaAndroid.bgRefined && window.LeaAndroid.bgRefined()) || "[]")); } catch (_) { list = []; }
  for (const k of list) try { window.leaSaveImgMeta(k, Object.assign({}, imgMeta(k) || {}, { faceFixed: true })); } catch (_) {}
  if (!list.length) return 0;
  const inChat = state.view === "chat" && state.chat && (state.chat.messages || []).some((m) => list.includes(m.image));
  try { if (inChat) paintMessages(); else if (state.view === "profile") renderProfile(); } catch (_) {}
  return list.length;
};

/** Retour au premier plan ou tap sur la notification « image prête ». */
window.leaOnAppResume = function () {
  if (!window.__leaBooted) return; // personnages pas encore chargés : le démarrage rappellera
  let adopted = 0;
  try { adopted = adoptBackgroundResults(); } catch (_) {}
  try { window.leaOnImageRefined(); } catch (_) {}
  try { if (typeof adoptSpontaneous === "function") adopted += adoptSpontaneous(); } catch (_) {}
  setTimeout(() => { try { if (typeof spontPhotoResume === "function") spontPhotoResume(); } catch (_) {} }, 1500);
  let req = null;
  try {
    const raw = window.LeaAndroid && window.LeaAndroid.consumeOpenRequest ? String(window.LeaAndroid.consumeOpenRequest() || "") : "";
    req = raw ? JSON.parse(raw) : null;
  } catch (_) { req = null; }
  if (req && req.charId) {
    const c = findCharacterById(req.charId);
    if (c) {
      if (!state.character || String(state.character.id) !== String(c.id)) activateCharacter(c);
      if (req.kind === "scene" || req.kind === "spont" || req.kind === "chat") { state.chatListMode = false; showView("chat"); }
      else { state.profileTab = "galerie"; showView("profile"); }
      return;
    }
  }
  if (adopted && state.view === "profile") { try { renderProfile(); } catch (_) {} }
};

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function tagPresentation(tag) {
  const value = String(tag || "").trim().toLowerCase();
  if (/^(nsfw|adult|18\+|explicite)$/.test(value)) return { icon: "🔞", kind: "adult", label: "Contenu adulte" };
  if (/orage|pluie|temp[eê]te|feu|neige|for[eê]t/.test(value)) return { icon: "🌦️", kind: "story", label: "Univers et scénario" };
  if (/timide|douce|espi[eè]gle|dr[oô]le|calme|rebelle/.test(value)) return { icon: "💭", kind: "personality", label: "Personnalité" };
  if (/romance|amie|amour|relation|flirt/.test(value)) return { icon: "💞", kind: "relationship", label: "Relation" };
  if (/brune|blonde|rousse|cheveux|yeux|voluptueuse|mince|grande|petite/.test(value)) return { icon: "✨", kind: "appearance", label: "Apparence" };
  return { icon: "✦", kind: "default", label: "Tag" };
}

function renderTagChip(tag) {
  const text = String(tag || "").trim().replace(/^#+/, "");
  if (!text) return "";
  const presentation = tagPresentation(text);
  return `<span class="tag tag--${presentation.kind}" title="${presentation.label}"><span aria-hidden="true">${presentation.icon}</span><span>#${escapeHtml(text)}</span></span>`;
}

function resolveCfModel(st) {
  const raw = String((st && st.cfModel) || "").trim();
  if (!raw || /stable-diffusion-xl|dreamshaper-8-lcm|stable-diffusion-v1-5/i.test(raw)) {
    return "@cf/black-forest-labs/flux-2-klein-9b";
  }
  return raw;
}
function shortCfModelLabel(m) {
  return String(m || "").replace(/^@cf\/[^/]+\//, "") || "FLUX.2 Klein";
}
const DEFAULT_CF_IMAGE_MODELS = [
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-2-dev",
  "@cf/leonardo/lucid-origin",
  "@cf/leonardo/phoenix-1.0",
  "@cf/black-forest-labs/flux-1-schnell",
];

function loadSettings() {
  let s = {};
  try {
    s = JSON.parse(localStorage.getItem("lea.settings") || "{}") || {};
  } catch {
    s = {};
  }
  // Backup dédié (évite perte si le champ password est vide au save)
  try {
    const backup = String(localStorage.getItem("lea.hordeApiKey") || "").trim();
    if (backup && !String(s.hordeApiKey || "").trim()) s.hordeApiKey = backup;
  } catch (_) {}
  return s;
}
function saveSettings(s) {
  try {
    localStorage.setItem("lea.settings", JSON.stringify(s || {}));
  } catch (e) {
    throw new Error("Impossible d'enregistrer (stockage plein ?): " + String(e.message || e).slice(0, 80));
  }
  try {
    const k = String((s && s.hordeApiKey) || "").trim();
    if (k && k !== "0000000000") localStorage.setItem("lea.hordeApiKey", k);
  } catch (_) {}
}

function chatBgKey(charId) {
  return "lea.chatBg." + String(charId || "lea");
}
function loadChatBg(charId) {
  try {
    return JSON.parse(localStorage.getItem(chatBgKey(charId)) || "null");
  } catch (_) {
    return null;
  }
}
function saveChatBg(charId, data) {
  try {
    localStorage.setItem(chatBgKey(charId), JSON.stringify(data || {}));
  } catch (_) {}
}
function loadChatUiPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem("lea.chatUi") || "{}");
    return {
      bubbleOpacity: Math.min(1, Math.max(0.25, Number(p.bubbleOpacity) || 0.88)),
      bgOpacity: Math.min(1, Math.max(0.05, Number(p.bgOpacity) || 0.35)),
    };
  } catch (_) {
    return { bubbleOpacity: 0.88, bgOpacity: 0.35 };
  }
}
function saveChatUiPrefs(p) {
  try {
    localStorage.setItem("lea.chatUi", JSON.stringify(p || loadChatUiPrefs()));
  } catch (_) {}
}
function applyChatAppearance() {
  const wrap = document.querySelector(".chat-wrap");
  if (!wrap) return;
  const prefs = loadChatUiPrefs();
  const c = state.character;
  const bg = c ? loadChatBg(c.id) : null;
  wrap.style.setProperty("--bubble-opacity", String(prefs.bubbleOpacity));
  wrap.style.setProperty("--chat-bg-opacity", String(prefs.bgOpacity));
  if (bg && bg.src) {
    const src = resolveImgSrc(bg.src);
    wrap.style.setProperty("--chat-bg-image", src ? 'url("' + src.replace(/"/g, '\"') + '")' : "none");
  } else {
    wrap.style.setProperty("--chat-bg-image", "none");
  }
}

function resolveHordeApiKey() {
  const st = loadSettings() || {};
  let k = String(st.hordeApiKey || st.horde_key || st.hordeKey || "").trim();
  if (!k) {
    try { k = String(localStorage.getItem("lea.hordeApiKey") || "").trim(); } catch (_) {}
  }
  if (!k || k === "0000000000") return "";
  return k;
}

function roleplayMemoryKey() {
  return "lea.memory." + String((state.character && state.character.id) || "lea");
}
function loadRoleplayMemory() {
  try {
    const raw = JSON.parse(localStorage.getItem("lea.memory." + (state.character && state.character.id || "lea")) || "{}");
    return {
      scene: typeof raw.scene === "string" ? raw.scene : "",
      wardrobe: typeof raw.wardrobe === "string" ? raw.wardrobe : "",
      clothesLocation: typeof raw.clothesLocation === "string" ? raw.clothesLocation : "",
      relationship: typeof raw.relationship === "string" ? raw.relationship : "",
      intimacy: typeof raw.intimacy === "string" ? raw.intimacy : "",
      promises: typeof raw.promises === "string" ? raw.promises : "",
      facts: typeof raw.facts === "string" ? raw.facts : "",
      story: typeof raw.story === "string" ? raw.story : "",
      updatedAt: Number(raw.updatedAt) || 0,
    };
  } catch (_) {
    return { scene: "", wardrobe: "", clothesLocation: "", relationship: "", intimacy: "", promises: "", facts: "", updatedAt: 0 };
  }
}
function saveRoleplayMemory(memory) {
  const current = loadRoleplayMemory();
  let previous = {};
  try { previous = JSON.parse(localStorage.getItem(roleplayMemoryKey()) || "{}") || {}; } catch (_) { previous = {}; }
  // Conserver les champs techniques (ex. storyUpTo) gérés par le moteur
  const next = Object.assign({}, previous, { updatedAt: Date.now() });
  const cumulative = new Set(["relationship", "intimacy", "promises", "facts"]);
  Object.keys(current).filter((key) => key !== "updatedAt").forEach((key) => {
    const limit = key === "intimacy" ? 1200 : key === "wardrobe" || key === "clothesLocation" ? 500 : key === "scene" ? 600 : key === "story" ? 2600 : 800;
    const value = String(memory[key] || "").trim();
    next[key] = cumulative.has(key) ? value : value.slice(0, limit);
  });
  localStorage.setItem(roleplayMemoryKey(), JSON.stringify(next));
}
function escapeMemoryMarkup(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function loadCharOverrides() {
  try {
    return JSON.parse(localStorage.getItem("lea.char.lea") || "null");
  } catch {
    return null;
  }
}
function saveCharOverrides(c) {
  localStorage.setItem("lea.char.lea", JSON.stringify(c));
}

// Ancien dossier des photos de Léa (renommé lea-moreau) : chemins encore présents dans les données enregistrées
function fixLegacyImgPath(src) {
  return typeof src === "string" ? src.replace("meilleure-amie-de-ta-fille/lea/images/", "meilleure-amie-de-ta-fille/lea-moreau/images/") : src;
}
function mergeGalleries(baseGallery, overrideGallery, deletedGallery) {
  const base = Array.isArray(baseGallery) ? baseGallery.slice() : [];
  const over = Array.isArray(overrideGallery) ? overrideGallery.slice() : [];
  const deleted = new Set((Array.isArray(deletedGallery) ? deletedGallery : []).map((x) => String(fixLegacyImgPath(x))));
  const seen = new Set();
  const out = [];
  function push(src) {
    src = fixLegacyImgPath(src);
    if (!src || seen.has(src)) return;
    if (deleted.has(String(src))) return; // volontairement supprimée
    seen.add(src);
    out.push(src);
  }
  over.forEach(push);
  base.forEach(push);
  return out.slice(0, 3000);
}

function mergeChar(base) {
  const o = loadCharOverrides();
  if (!o) return base;
  const gallery = mergeGalleries(base.gallery || [], o.gallery || [], o.deletedGallery || []);
  const merged = Object.assign({}, base, o, {
    id: "lea",
    gallery: gallery,
    cover: fixLegacyImgPath(o.cover || base.cover),
  });
  // Toujours réécrire si les assets d'origine manquent dans l'override
  try {
    const baseCount = (base.gallery || []).filter((x) => String(x).indexOf("images/") === 0).length;
    const overAssets = (o.gallery || []).filter((x) => String(x).indexOf("images/") === 0).length;
    if (baseCount > 0 && overAssets < baseCount) {
      saveCharOverrides(merged);
    }
  } catch (_) {}
  return merged;
}

function showView(name) {
  const mainEl = document.querySelector("main");
  if (mainEl && state.view === "discover" && name !== "discover") state.discoverScroll = mainEl.scrollTop;
  const prevView = state.view;
  state.view = name;
  ["discover", "profile", "chat", "settings", "import"].forEach((v) => {
    const el = $("view-" + v);
    if (el) el.classList.toggle("hidden", v !== name);
  });
  document.querySelectorAll(".tabbar .nav").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === name || (name === "profile" && b.dataset.view === "discover"));
  });
  if (name === "discover") renderDiscover();
  if (name === "profile") {
    try {
      renderProfile();
    } catch (error) {
      console.error("Affichage du profil impossible", error);
      const root = $("view-profile");
      if (root) root.innerHTML = `<div class="startup-state startup-state--error" role="alert"><strong>Cette fiche ne peut pas être affichée.</strong><span>${escapeHtml(String(error && error.message || error).slice(0, 180))}</span></div>`;
    }
  }
  if (mainEl && prevView !== name) {
    mainEl.scrollTop = name === "discover" ? (state.discoverScroll || 0) : 0;
  }
  if (name === "chat") renderChat();
  if (name === "settings") renderSettings();
  if (name === "import" && window.LeaImporter) window.LeaImporter.render($("view-import"));
}

// Champs calculés par l'app (jamais à stocker) et champs toujours propres à l'utilisateur.
const OVERRIDE_COMPUTED = { adultConfirmed: 1, canonicalCupSize: 1 };
const OVERRIDE_ALWAYS = { gallery: 1, cover: 1, deletedGallery: 1 };
/** Ne garde que ce qui diffère du catalogue : les mises à jour des fiches restent visibles. */
function overrideDiff(next, base) {
  if (!base) return next;
  const out = { id: String(next.id) };
  for (const k of Object.keys(next)) {
    if (k === "id" || OVERRIDE_COMPUTED[k]) continue;
    if (OVERRIDE_ALWAYS[k]) { out[k] = next[k]; continue; }
    if (JSON.stringify(next[k]) !== JSON.stringify(base[k])) out[k] = next[k];
  }
  return out;
}

function saveCastOverride(next) {
  if (!next || !next.id || String(next.id) === "lea") return;
  try {
    const ov = JSON.parse(localStorage.getItem("lea.cast.overrides") || "{}");
    ov[String(next.id)] = overrideDiff(next, findBundledCharacterForPrompt(next.id));
    localStorage.setItem("lea.cast.overrides", JSON.stringify(ov));
  } catch (_) {}
  const idx = (state.castCharacters || []).findIndex((c) => String(c.id) === String(next.id));
  if (idx >= 0) state.castCharacters[idx] = next;
}

function persistActiveCharacter(next) {
  if (!next || !next.id) return;
  if (next.id === "lea") {
    saveCharOverrides(next);
    state.leaCharacter = next;
  } else {
    const index = state.importedCharacters.findIndex((c) => c.id === next.id);
    if (index >= 0) {
      state.importedCharacters[index] = next;
      localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters));
    } else {
      // Personnage du cast embarqué
      saveCastOverride(next);
    }
  }
  state.character = next;
}

function persistImageToCharacter(charId, stored, fallbackCharacter, opts) {
  // Photo où le visage n'a pas été trouvé (récompense coupée à la bouche) : jamais photo de profil d'office
  let faceless = false;
  try { faceless = (typeof imgMeta === "function" && imgMeta(stored) || {}).face === false; } catch (_) {}
  const noAutoCover = faceless || !!(opts && opts.noAutoCover);
  const id = String(charId || "lea");
  const target = id === "lea"
    ? ((state.character && String(state.character.id) === id && state.character) || state.leaCharacter || fallbackCharacter)
    : (state.importedCharacters.find((item) => String(item.id) === id)
      || (state.castCharacters || []).find((item) => String(item.id) === id)
      || (state.character && String(state.character.id) === id ? state.character : null)
      || fallbackCharacter);
  if (!target) throw new Error("Le profil cible n’existe plus; l’image n’a pas été ajoutée à une autre fiche.");

  const currentGallery = Array.isArray(target.gallery)
    ? target.gallery
    : (Array.isArray(fallbackCharacter && fallbackCharacter.gallery) ? fallbackCharacter.gallery : []);
  const next = Object.assign({}, target, {
    gallery: [stored].concat(currentGallery.filter((item) => item !== stored)).slice(0, 3000),
    // Ne pas changer automatiquement la photo de profil (★ manuel uniquement)
    cover: target.cover || (noAutoCover ? "" : (currentGallery[0] || stored)),
  });

  if (id === "lea") {
    saveCharOverrides(next);
    state.leaCharacter = next;
  } else {
    const index = state.importedCharacters.findIndex((item) => String(item.id) === id);
    if (index >= 0) {
      state.importedCharacters[index] = next;
      localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters));
    } else {
      saveCastOverride(next);
    }
  }
  if (state.character && String(state.character.id) === id) state.character = next;
  return next;
}

function activateCharacter(next) {
  if (!next) return;
  persistActiveCharacter(next);
  state.chat = { messages: [] };
  state.editMode = false;
  localStorage.setItem("lea.activeCharacterId", next.id);
  showView("discover");
}

window.leaOnImportedCharacter = function (character) {
  if (!character || !character.id) return;
  const existing = state.importedCharacters.findIndex((item) => item.id === character.id);
  if (existing >= 0) state.importedCharacters[existing] = character;
  else state.importedCharacters.unshift(character);
  localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters));
  state.chat = { messages: [] };
  state.editMode = false;
  state.character = character;
  localStorage.setItem("lea.activeCharacterId", character.id);
  showView("discover");
};

function activeChatPath() {
  return "/api/chat/" + encodeURIComponent((state.character && state.character.id) || "lea");
}

function findBundledCharacterForPrompt(id) {
      const targetId = String(id || "");
      if (!targetId || typeof window === "undefined") return null;
      const lists = [
        window.CAST,
        window.EXTRA_CAST,
        window.LEA_CAST_NEW,
        window.LEA_CAST_SPECIAL,
        window.LEA_CAST_DIRECT,
        window.LEA_CAST_CUPS,
        window.LEA_CAST_COLLEGUES,
        window.LEA_CAST_TAQUIN,
        window.LEA_CAST_CHAMBRE,
        window.LEA_CAST_PARFAITES, window.LEA_CAST_AUDACIEUSES, window.LEA_CAST_MARRIED, window.LEA_CAST_ROLE_EXPANSION, window.LEA_CAST_DUOS, window.LEA_CAST_STYLES, window.LEA_CAST_ROSY,
        window.LEA_CAST_ROSYTALK, window.LEA_CAST_RP_PACK, window.LEA_CAST_400, window.LEA_CAST_SCENES,
      ];
      for (const list of lists) {
        if (!Array.isArray(list)) continue;
        const found = list.find((item) => item && String(item.id) === targetId);
        if (found) return found;
      }
      return null;
    }

    function promptCharacterPayload(char, imageProvider) {
      const c = char || {};
      const bundled = findBundledCharacterForPrompt(c.id);
      // Local overrides remain saved and visible in the profile, but bundled identities
      // use the latest catalogue physical fields when constructing an image prompt.
      const source = bundled ? Object.assign({}, c, {
        name: bundled.name || c.name,
        age: bundled.age != null && bundled.age !== "" ? bundled.age : c.age,
        title: bundled.title || c.title,
        tags: Array.isArray(bundled.tags) ? bundled.tags : c.tags,
        // Built-in dialogue identities must use the current catalogue, not stale
        // scenario/personality instructions retained in a localStorage character copy.
        scenario: typeof bundled.scenario === "string" ? bundled.scenario : c.scenario,
        personality: typeof bundled.personality === "string" ? bundled.personality : c.personality,
        system_extra: typeof bundled.system_extra === "string" ? bundled.system_extra : c.system_extra,
        temperament: typeof bundled.temperament === "string" ? bundled.temperament : c.temperament,
        reactions: typeof bundled.reactions === "string" ? bundled.reactions : c.reactions,
        role_hint: typeof bundled.role_hint === "string" ? bundled.role_hint : c.role_hint,
        greeting: typeof bundled.greeting === "string" ? bundled.greeting : c.greeting,
        marital_status: typeof bundled.marital_status === "string" ? bundled.marital_status : c.marital_status,
        spouse_name: typeof bundled.spouse_name === "string" ? bundled.spouse_name : c.spouse_name,
        secret_affair: typeof bundled.secret_affair === "string" ? bundled.secret_affair : c.secret_affair,
        relationship_classification: bundled.relationship_classification || c.relationship_classification,
        relationship_variant: bundled.relationship_variant || c.relationship_variant,
        blood_relation: typeof bundled.blood_relation === "boolean" ? bundled.blood_relation : c.blood_relation,
        family_relation: typeof bundled.family_relation === "boolean" ? bundled.family_relation : c.family_relation,
        appearance: typeof bundled.appearance === "string" ? bundled.appearance : c.appearance,
        looks_en: typeof bundled.looks_en === "string" ? bundled.looks_en : (c.looks_en || ""),
        ethnicity: typeof bundled.ethnicity === "string" ? bundled.ethnicity : (c.ethnicity || ""),
        body: typeof bundled.body === "string" ? bundled.body : (c.body || ""),
        Poitrine: bundled.Poitrine || bundled.poitrine || "",
        poitrine: bundled.Poitrine || bundled.poitrine || "",
        prompt_cloudflare: bundled.prompt_cloudflare || c.prompt_cloudflare || "",
        prompt_horde: bundled.prompt_horde || c.prompt_horde || "",
        cover: bundled.cover || c.cover || "",
        gallery: Array.isArray(bundled.gallery) && bundled.gallery.length ? bundled.gallery : c.gallery,
        physique: bundled.physique || c.physique || null,
        duo: Array.isArray(bundled.duo) ? bundled.duo : c.duo,
        autres: Array.isArray(bundled.autres) ? bundled.autres : c.autres,
        duo_blood: typeof bundled.duo_blood === "boolean" ? bundled.duo_blood : c.duo_blood,
        duo_type: bundled.duo_type || c.duo_type || "",
      }) : c;
      const coverPath = String(source.cover || "").trim();
      const galleryPaths = Array.isArray(source.gallery) ? source.gallery.slice(0, 12) : [];
      return {
        id: source.id,
        name: source.name,
        age: source.age,
        title: source.title,
        tags: source.tags,
        role_hint: source.role_hint || "",
        greeting: source.greeting || "",
        marital_status: source.marital_status || "",
        spouse_name: source.spouse_name || "",
        secret_affair: source.secret_affair || "",
        relationship_classification: source.relationship_classification || "",
        relationship_variant: source.relationship_variant || "",
        blood_relation: source.blood_relation === true,
        family_relation: source.family_relation === true,
        scenario: source.scenario,
        personality: source.personality,
        appearance: source.appearance,
        looks_en: source.looks_en || "",
        ethnicity: source.ethnicity || "",
        body: source.body || "",
        Poitrine: source.Poitrine || source.poitrine || "",
        poitrine: source.Poitrine || source.poitrine || "",
        prompt_cloudflare: source.prompt_cloudflare || "",
        prompt_horde: source.prompt_horde || "",
        estimatedAge: source.estimatedAge || null,
        // Duo : les deux fiches physiques (images où les deux apparaissent, dialogue à deux voix)
        duo: Array.isArray(source.duo) ? source.duo : undefined,
        // Soirées à plusieurs : une ou deux autres femmes au second plan (dialogue seulement)
        autres: Array.isArray(source.autres) ? source.autres : undefined,
        duo_blood: source.duo_blood === true,
        duo_type: source.duo_type || "",
        system_extra: source.system_extra,
        // Tempérament et réactions propres : n'étaient pas transmis au dialogue (personnages trop semblables)
        temperament: source.temperament || c.temperament || "",
        reactions: source.reactions || c.reactions || "",
        physique: source.physique || null,
        outfits: Array.isArray(source.outfits) ? source.outfits : [],
        places: Array.isArray(source.places) ? source.places : [],
        style: typeof source.style === "string" ? source.style : "",
        decor: typeof source.decor === "string" ? source.decor : "",
        cover: coverPath,
        gallery: galleryPaths,
      };
    }

function stripLeaMemory(text) {
  return String(text || "")
    .replace(/<\s*LEA_MEMORY\s*>[\s\S]*?<\s*\/\s*LEA_MEMORY\s*>/gi, "")
    .replace(/<\s*LEA_MEMORY\s*>[\s\S]*$/gi, "")
    .replace(/\{\s*"wardrobe"\s*:[\s\S]{0,900}$/g, "")
    .trim();
}

function formatMessageHtml(text, options) {
  let raw = stripLeaMemory(text);
  // Scène à plusieurs : une bulle par femme, avec ce qu'elle fait, ce qu'elle dit et ce qu'elle pense. La narration n'est plus
  // posée entre les bulles (six morceaux pour une réponse) : chaque geste va dans la bulle de celle qui le fait.
  const cast = typeof state !== "undefined" && state.character && Array.isArray(state.character.duo) ? state.character.duo.concat(Array.isArray(state.character.autres) ? state.character.autres : []).map((p) => String((p && p.name) || "").split(/\s+/)[0]).filter(Boolean) : [];
  if (cast.length > 1 && options && options.bubbleTurns && window.leaMoteur && window.leaMoteur.passages) {
    try { const P = window.leaMoteur.passages(raw, cast); if (P.length) raw = P.map((p) => (p.who ? "[" + p.who + "] : " + p.text : "[__recit__] : " + p.text)).join("\n"); } catch (_) {}
  }
  // Format remis d'aplomb à l'affichage (tes messages comme les siens) : actions sur plusieurs lignes, « paroles » dans une action
  try { if (window.leaNormalizeRp) raw = window.leaNormalizeRp(raw); } catch (_) {}
  raw = raw
    .replace(/\*\*([^*]+)\*\*/g, "*$1*")
    .replace(/(^|\n)[ \t]*(?:\*{0,2})(?:actions?|dialogues?|pens[eé]es?|thoughts?|paroles?)\s*[:：]\s*/gi, "$1")
    // (sur la même ligne seulement : l'étoile qui ferme la narration de la ligne d'avant était avalée)
    .replace(/\*{1,2}[ \t]*\[([^\]]{1,80})\][ \t]*:\*{0,2}/g, "[$1]:")
    .replace(/\*{1,2}[ \t]*\[([^\]]{1,80})\][ \t]*\*{0,2}[ \t]*:/g, "[$1]:")
    .replace(/\b(?:actions?|dialogues?|pens[eé]es?|thoughts?)\s*[:：]\s*/gi, "");

  // Speaker labels may appear mid-line or at the beginning of a line.
  const nonSpeakerLabels = /^(?:euh|eh|hé|hum|hmm|oh|ah|bah|ben|bon|alors|voilà|oui|non)$/i;
      raw = raw.replace(/\[([^\]]{1,80})\]\s*:\s*/g, function (_match, name) {
        return nonSpeakerLabels.test(String(name).trim()) ? String(name).trim() + ": " : "\n@@@SPEAKER:" + name + "@@@\n";
      });
  raw = raw.replace(
    /(^|\n)((?:La |Le |Ma |Mon |Sa |Son |Ta |Ton )?(?:fille|femme|m[eè]re|s[oe]ur|belle-?[mèe]re|belle-?s[oe]ur|amie|mari|fr[eè]re|p[eè]re|coloc|voisin(?:e)?|[A-ZÀ-Ü][A-Za-zÀ-ÿ'’\-]{2,28})(?:\s+[A-ZÀ-Ü][A-Za-zÀ-ÿ'’\-]{1,28})?)\s*:\s+/g,
    function (_match, prefix, name) {
      if (/^(actions?|dialogues?|pens[eé]es?|thoughts?|paroles?)$/i.test(String(name).trim())) return prefix;
      if (nonSpeakerLabels.test(String(name).trim())) return prefix + String(name).trim() + ": ";
      return prefix + "\n@@@SPEAKER:" + name + "@@@\n";
    }
  );

  function escapeText(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      // « et ? ne restent plus seuls en bout ou en début de ligne
      .replace(/« /g, "«\u00a0").replace(/ (?=[»?!:;](?:\s|$|[»)*]))/g, "\u00a0");
  }

  function formatSegments(value) {
    const source = String(value || "");
    const markers = /(\*[^*\n]+\*|\*[^*\n]+(?=\n|$)|\([^)\n]{1,200}\))/g;
    let html = "";
    let cursor = 0;
    let match;
    function speech(text) {
      if (!text) return;
      html += '<span class="speech">' + escapeText(text).replace(/\n/g, "<br>") + "</span>";
    }
    while ((match = markers.exec(source))) {
      speech(source.slice(cursor, match.index));
      const token = match[0];
      if (token.charAt(0) === "*") {
        const action = token.replace(/^\*/, "").replace(/\*$/, "");
        html += '<span class="action">' + escapeText(action) + "</span>";
      } else {
        html += '<span class="thought">' + escapeText(token.slice(1, -1)) + "</span>";
      }
      cursor = match.index + token.length;
    }
    speech(source.slice(cursor));
    return html;
  }

  // Dans une scène à plusieurs : ce qu'elle fait, ce qu'elle dit, ce qu'elle pense, chacun sur sa ligne
  function formatCast(value) {
    const out = [];
    (String(value || "").match(/\*[^*\n]+\*|\([^()\n]{1,300}\)|«[^»]*»[ \t.,;!?…]*|[^*(«\n]+/g) || []).forEach((g) => {
      if (!/[A-Za-zÀ-ÿ0-9]/.test(g)) return; const k = /^\*/.test(g) ? "act" : /^\(/.test(g) ? "think" : "say", t = (k === "say" ? g : g.slice(1, -1)).trim(), p = out[out.length - 1];
      if (p && p.k === k) p.t += k === "say" ? " " + t : " " + t; else out.push({ k, t });
    });
    return out.map((p) => '<div class="cast-' + p.k + '"><span class="' + { act: "action", think: "thought", say: "speech" }[p.k] + '">' + escapeText(p.t) + "</span></div>").join("");
  }
  const parts = raw.split(/\n?@@@SPEAKER:([^@]+)@@@\n?/);
  const activeName = typeof state !== "undefined" && state.character ? String(state.character.name || "") : "";
  // Duo : chacune des deux a sa propre bulle (avant, « [Ambre] » était confondue avec « Ambre & Nora »)
  const duoNames = typeof state !== "undefined" && state.character && Array.isArray(state.character.duo)
    ? state.character.duo.concat(Array.isArray(state.character.autres) ? state.character.autres : []).map((p) => String(p && p.name || "").split(/\s+/)[0]).filter(Boolean) : [];
  const nrm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const duoOf = (name) => duoNames.find((d) => nrm(d) === nrm(name) || nrm(name).split(" ")[0] === nrm(d)) || "";
  const bubbleTurns = !!(options && options.bubbleTurns);
    function isMainSpeaker(name) {
    if (!name) return true;
    const normalize = (value) => String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase()
      .replace(/\bpersonnage principal\b/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (duoNames.length) return nrm(name) === nrm(duoNames[0]) || (!duoOf(name) && nrm(name) === nrm(activeName));
    const candidate = normalize(name);
    const active = normalize(activeName);
    if (!candidate || candidate === active) return true;
    return candidate === active.split(/\s+/)[0];
  }
  function renderTurn(name, body) {
    if (name === "__recit__") return '<div class="scene-line">' + formatSegments(body) + "</div>";
    // À chacune sa couleur, toujours la même ; paroles, gestes et pensées comme dans une conversation à deux
    const ci = bubbleTurns ? duoNames.indexOf(duoOf(name)) : -1;
    if (ci >= 0) return '<div class="bubble them speaker-turn cast-turn cast-' + (ci % 5) + '"><div class="speaker"><span class="cast-dot' + (ci < 2 ? " face-" + ci : "") + '">' + escapeText(duoNames[ci].charAt(0)) + "</span>" + escapeText(duoNames[ci]) + '</div><div class="speaker-turn-body cast-body">' + formatCast(body) + "</div></div>";
    const isMain = isMainSpeaker(name);
    const formatted = formatSegments(body);
    if (!bubbleTurns) {
      if (isMain) return formatted;
      return '<div class="third-party"><div class="speaker">' + escapeText(name) +
        '</div><div class="third-party-body">' + formatted + "</div></div>";
    }
    const speaker = escapeText(name || activeName || "Personnage");
    const bubbleClass = isMain ? "bubble them speaker-turn speaker-main" : "bubble them speaker-turn third-party-turn";
    const bodyClass = isMain ? "speaker-turn-body" : "third-party-body";
    const face = isMain ? '<span class="cast-dot face-solo">' + escapeText(String(name || activeName || "").trim().charAt(0)) + "</span>" : "";
    return '<div class="' + bubbleClass + '"><div class="speaker">' + face + speaker +
      '</div><div class="' + bodyClass + '">' + formatted + "</div></div>";
  }
  const groups = [];
      const bySpeaker = new Map();
      function addTurn(name, body) {
        const content = String(body || "").trim();
        if (!content) return;
        if (name === "__recit__") {
          const g0 = groups[groups.length - 1]; if (g0 && g0.key === "__recit__") g0.bodies.push(content); else groups.push({ name, key: name, bodies: [content] });
          return;
        }
        const main = isMainSpeaker(name);
        const dn = duoNames.length ? duoOf(name) : "";
        const label = dn ? dn : main ? (activeName || String(name || "Personnage").trim()) : String(name || "Tierce personne").trim();
        const key = dn ? "__duo_" + nrm(dn) : main ? "__main__" : label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        // Ordre chronologique : une nouvelle bulle à chaque changement de personne qui parle
        // (avant : tout ce que disait le personnage principal était regroupé avant les tierces personnes)
        const lastGroup = groups[groups.length - 1];
        let group = lastGroup && lastGroup.key === key ? lastGroup : null;
        if (!group) {
          group = { name: label, bodies: [], key };
          bySpeaker.set(key, group);
          groups.push(group);
        }
        group.bodies.push(content);
      }
      // Duo : un début sans prénom appartient à la femme nommée seule, ou au duo si les deux ou aucune ne sont nommées
      let lead = activeName;
      // (seulement pour ses messages à elle : tes propres messages ne sont jamais attribués à Ambre ou Nora)
      if (bubbleTurns && duoNames.length >= 2 && String(parts[0] || "").trim()) {
        const t = nrm(parts[0]);
        const named = duoNames.filter((d) => (" " + t + " ").indexOf(" " + nrm(d) + " ") >= 0);
        if (named.length === 1) lead = named[0];
        else if (named.length >= 2) lead = activeName;
        else {
          const next = duoOf(String(parts[1] || "").trim());
          lead = next && /^\s*\*?\s*(?:je |j')/i.test(t) ? (duoNames.find((d) => d !== next) || duoNames[0]) : activeName;
        }
      }
      addTurn(lead, parts[0]);
      for (let i = 1; i < parts.length; i += 2) {
        addTurn(String(parts[i] || "").trim(), parts[i + 1]);
      }
      return groups.map((group) => renderTurn(group.name, group.bodies.join("\n"))).join("");
    }

    // ---------- Découvrir : recherche, filtres rapides, chargement progressif ----------
    const DISCOVER_PAGE = 30;
    // Séries de scènes : étiquette de la fiche → bouton
    const DISCOVER_SCENES = [["trio", "👯 Trio"], ["orgie", "🔥 Orgie"], ["dernier homme", "🌍 Dernier homme sur Terre"], ["belle-mère et ses amies", "👠 Belle-mère et ses amies"], ["réveil coquin", "☀️ Réveil coquin"]];
    const DISCOVER_ROLES = [
      ["amie-fille", "Amie de ta fille", /meilleure amie de ta fille|amie de ta fille/],
      ["mere-compagne", "Mère de ma compagne", /mere de ta compagne|mere de ma compagne/],
      ["belle-mere", "Femme de ton père", /femme de ton pere|belle mere/],
      ["belle-fille", "Belle-fille", /belle fille/],
      ["belle-soeur", "Belle-sœur", /belle soeur/],
      ["demi-soeur", "Demi-sœur (par alliance)", /demi soeur/],
      ["tante", "Tante", /tante/],
      ["amie-mere", "Amie de ta mère", /amie de ta mere/],
      ["amie-copine", "Amie de ta femme / copine", /amie de ta (?:femme|compagne|petite amie|copine)|meilleure amie de ta (?:femme|compagne|petite amie|copine)/],
      ["ex", "Ex", /^(?:ton )?ex\b|ex[- ]?petite[- ]?amie|meilleure amie de ton ex/],
      ["patronne", "Patronne", /patronne/],
      ["amie-soeur", "Amie de ta sœur", /amie de ta soeur/],
      ["soeur-ami", "Sœur d’un ami", /soeur d un ami|soeur d ami|soeur de ton (?:meilleur )?ami/],
      ["fille-ami", "Fille d’un ami", /fille d un ami|fille d ami|fille de ton (?:meilleur )?ami/],
      ["etudiante", "Étudiante", /\betudiante\b/],
      ["professeur", "Professeur", /\bprofesseure?\b|\bprof\b/],
      ["colocataire", "Colocataire", /colocataire/],
      ["commercante", "Commerçante", /commercante|barista|fleuriste|libraire/],
      ["voisine", "Voisine", /voisine/],
      ["collegue", "Collègue", /collegue/],
      ["secretaire", "Secrétaire", /secretaire/],
      ["babysitter", "Babysitter", /babysitter/],
      ["mere-ami", "Mère d’un ami", /mere d un ami|mere d ami/],
      ["amie", "Amie", /^(?:ton )?amie$/],
      ["jumelles", "👯 Jumelles", /\bjumelles?\b/],
      ["mere-fille", "👯 Mères-filles", /mere.?fille/],
      ["duo", "👯 Duos", /^duo$/],
      ["rencontre", "Rencontre", /rencontre|inconnue|\bbar\b|boite de nuit|discotheque|restaurant|serveuse|barmaid|vendeuse|plage|croisiere|train de nuit|salle de sport|festival/],
      ["creation", "Mes créations", /^creation$/],
    ];
    const DISCOVER_MORPHS = ["très mince", "mince", "élancée", "athlétique", "musclée", "silhouette naturelle", "sablier",
      "pulpeuse", "en poire", "généreuse", "ronde", "très ronde", "compacte"];
    const DISCOVER_HAIR = [["blonde", "Blonde"], ["brune", "Brune"], ["châtaine", "Châtaine"], ["rousse", "Rousse"],
      ["cheveux noirs", "Cheveux noirs"], ["cheveux argentés", "Argentés"]];
    const DISCOVER_TRAITS = [["timide", "Timide"], ["directe", "Directe"], ["flirt", "Flirteuse"], ["taquine", "Taquine"], ["chaleureuse", "Chaleureuse"]];
    const DISCOVER_SYNONYMS = {
      roux: ["rousse", "roux"], rousse: ["rousse", "roux"], blond: ["blonde", "blond"], brun: ["brune", "brun"],
      noir: ["noir", "noire"], maigre: ["tres mince"], fine: ["mince", "tres mince"], sportive: ["athletique", "musclee"],
      grosse: ["ronde", "tres ronde"], forte: ["ronde", "genereuse", "tres ronde"], grande: ["elancee"], petite: ["compacte"],
      plantureuse: ["tres ronde", "genereuse"], formes: ["pulpeuse", "sablier", "genereuse"], muscle: ["musclee", "athletique"],
      flirteuse: ["flirt"], belle: ["belle"], secretaire: ["secretaire"], collegue: ["collegue"], marâtre: ["femme de ton pere"],
    };
    function normText(v) {
      return String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae").toLowerCase().replace(/[-_’\x27]/g, " ");
    }
    // Tags affichés et filtrables (comme sur les sites de roleplay) ; les tags techniques sont masqués
    const HIDDEN_TAGS = /^(nsfw|adulte|personnage inedit|nouveau personnage|autorisation initiatives flirt scenario|attirance pour le joueur|flirt reciproque|relation professionnelle|2 femmes)$/;
    function visibleTags(c) {
      const seen = new Set();
      const out = [];
      for (const t of (Array.isArray(c && c.tags) ? c.tags : [])) {
        const label = String(typeof t === "string" ? t : (t && (t.name || t.label)) || "").trim();
        const n = normText(label);
        if (!label || n.length > 32 || HIDDEN_TAGS.test(n) || seen.has(n)) continue;
        seen.add(n);
        out.push(label);
      }
      return out;
    }
    window.leaVisibleTags = visibleTags;
    function isAudaciousProfile(c) {
      const id = String((c && c.id) || "");
      const adult = Number(c && c.age) >= 18;
      const catalogueMatch = Array.isArray(window.LEA_CAST_AUDACIEUSES) &&
        window.LEA_CAST_AUDACIEUSES.some((item) => item && String(item.id) === id);
      const audaciousTag = Array.isArray(c && c.tags) && c.tags.some((tag) => {
        const normalized = normText(tag);
        return normalized === "audacieuse" || normalized === "audacieux";
      });
      const hasInitiativeAuthorization = (profile) => Array.isArray(profile && profile.tags) &&
        profile.tags.some((tag) => normText(tag) === "autorisation initiatives flirt scenario");
      const initiativeAuthorizationTag = hasInitiativeAuthorization(c);
      // Vérifier aussi la fiche canonique : un ancien override local ne doit pas
      // retirer par accident le tag d'autorisation du filtre Audacieuse.
      const authorizedCatalogueMatch = Array.isArray(window.LEA_CAST_MARRIED) &&
        window.LEA_CAST_MARRIED.some((item) => item && String(item.id) === id && hasInitiativeAuthorization(item));
      // Réunit les 110 profils du catalogue Audacieuses et les 40 profils
      // secrétaires/collègues explicitement autorisés, sans inclure les autres rôles.
      return adult && (catalogueMatch || audaciousTag || initiativeAuthorizationTag || authorizedCatalogueMatch);
    }
    function discoverRole(c) {
      const character = c || {};
      const scenario = String(character.scenario || "");
      const explicitScenarioRole = (scenario.match(/R[oô]le : ([^\n]+)/) || [])[1] || "";
      const roleHint = normText(character.role_hint || character.role || character.category || "");
      const roleAliases = {
        "meilleure amie de ta fille": "amie-fille",
        "mere de ma compagne": "mere-compagne",
        "mere de ta compagne": "mere-compagne",
        "mere-de-ma-compagne": "mere-compagne",
        "mere d un ami": "mere-ami",
        "mere-d-un-ami": "mere-ami",
        "belle mere": "belle-mere",
        "belle-mere": "belle-mere",
        "belle fille": "belle-fille",
        "belle-fille": "belle-fille",
        "belle soeur": "belle-soeur",
        "belle-soeur": "belle-soeur",
        "demi-soeur": "demi-soeur", "demi soeur": "demi-soeur",
        "tante-alliance": "tante", "tante alliance": "tante",
        "amie-de-ta-mere": "amie-mere", "amie de ta mere": "amie-mere",
        "amie-de-ta-soeur": "amie-soeur", "amie de ta soeur": "amie-soeur",
        "amie-de-ta-femme": "amie-copine", "amie de ta femme": "amie-copine",
        "amie-de-ta-compagne": "amie-copine", "amie de ta compagne": "amie-copine",
        "amie de ta petite amie": "amie-copine", "meilleure amie de ta petite amie": "amie-copine",
        "amie de ta copine": "amie-copine", "amie-copine": "amie-copine",
        "soeur d un ami": "soeur-ami", "soeur-d-un-ami": "soeur-ami", "soeur-ami": "soeur-ami",
        "fille d un ami": "fille-ami", "fille-d-un-ami": "fille-ami", "fille-ami": "fille-ami",
        "ex-petite-amie": "ex", "ex petite amie": "ex",
        "etudiante": "etudiante", "professeur": "professeur", "professeure": "professeur",
        "patronne": "patronne", "colocataire": "colocataire", "commercante": "commercante", "ex": "ex",
      };
      const duoType = normText(character.duo_type || "");
      if (/^jumelles?$/.test(duoType)) return { key: "jumelles", label: "👯 Jumelles" };
      if (/^mere.?fille$/.test(duoType)) return { key: "mere-fille", label: "👯 Mères-filles" };
      const directKey = roleAliases[roleHint] || roleHint;
      const direct = DISCOVER_ROLES.find(([key]) => key === directKey);
      if (direct) return { key: direct[0], label: direct[1] };
      const sources = [
        explicitScenarioRole,
        character.role_hint,
        character.role,
        character.category,
        character.sourceCategory,
        character.folder,
        character.relationship,
        character.relation,
        character.title,
        character.personality,
        (Array.isArray(character.tags) ? character.tags : []).join(" ")
      ].map(normText).filter(Boolean);
      for (const source of sources) {
        for (const [key, label, re] of DISCOVER_ROLES) {
          if (re.test(source)) return { key, label };
        }
      }
      // Ne jamais déduire le rôle « Amie » d'un trait, d'un tag libre ou d'un texte narratif.
      // Seuls les champs relationnels explicites peuvent compléter les rôles déjà reconnus.
      const explicitRelationshipSources = [
        explicitScenarioRole, character.role_hint, character.role, character.category,
        character.relationship, character.relation
      ].map(normText).filter(Boolean);
      if (explicitRelationshipSources.some((source) => /^(?:une |ton )?amie(?: de longue date)?$/.test(source))) {
        return { key: "amie", label: "Amie" };
      }
      // Plus de section « Autre » : les créations et imports ont la leur, le reste va dans « Rencontre »
      if (character.sourceScenario != null || character.imported || character.userCreated || /^(user|custom|import|perso)[-_]/.test(String(character.id || ""))) return { key: "creation", label: "Mes créations" };
      return { key: "rencontre", label: "Rencontre" };
    }
    function discoverMorph(c) {
      if (c.physique && c.physique.morphologie) return String(c.physique.morphologie);
      const t = (Array.isArray(c.tags) ? c.tags : []).map(String);
      return DISCOVER_MORPHS.find((m) => t.indexOf(m) >= 0) || "";
    }
    function discoverHair(c) {
      const t = (Array.isArray(c.tags) ? c.tags : []).map(String);
      const h = DISCOVER_HAIR.find(([k]) => t.indexOf(k) >= 0);
      return h ? h[1] : "";
    }
    function discoverTitle(c) {
      const t = String(c.title || "");
      const parts = t.split("·").map((x) => x.trim()).filter(Boolean);
      return parts.length >= 2 ? parts[1] : t;
    }
    function discoverIndex(c) {
      const role = discoverRole(c);
      const ph = c.physique || {};
      return {
        name: normText(c.name),
        title: normText(c.title),
        role: normText(role.label),
        tags: normText((Array.isArray(c.tags) ? c.tags : []).join(" ")),
        rest: normText([c.age ? c.age + " ans" : "", c.ethnicity, ph.morphologie, ph.cheveux, ph.yeux, ph.peau,
          (ph.signes || []).join(" "), String(c.personality || "").slice(0, 160)].join(" ")),
        story: normText(String(c.scenario || "").split("🏠")[1] || "").slice(0, 400),
      };
    }
    function scoreDiscover(ix, tokens) {
      let score = 0;
      for (const tok of tokens) {
        const alts = [tok].concat(DISCOVER_SYNONYMS[tok] || []);
        let best = 0;
        for (const a of alts) {
          if (ix.name.startsWith(a) || ix.name.indexOf(" " + a) >= 0) best = Math.max(best, 60);
          else if (ix.name.indexOf(a) >= 0) best = Math.max(best, 40);
          if (ix.role.indexOf(a) >= 0) best = Math.max(best, 25);
          if (ix.tags.indexOf(a) >= 0) best = Math.max(best, 20);
          if (ix.title.indexOf(a) >= 0) best = Math.max(best, 15);
          if (ix.rest.indexOf(a) >= 0) best = Math.max(best, 10);
          if (ix.story.indexOf(a) >= 0) best = Math.max(best, 4);
        }
        if (!best) return -1;
        score += best;
      }
      return score;
    }
    function avatarHue(id) {
      let h = 0;
      const s = String(id || "");
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
      return h;
    }
    function initials(name) {
      return String(name || "?").split(/\s+/).filter((w) => w && w !== "&").slice(0, 2).map((w) => w[0].toUpperCase()).join("");
    }

    function loadFavorites() {
      try { const a = JSON.parse(localStorage.getItem("lea.favorites") || "[]"); return Array.isArray(a) ? a.map(String) : []; }
      catch (_) { return []; }
    }
    function toggleFavorite(id) {
      const favs = loadFavorites();
      const i = favs.indexOf(String(id));
      if (i >= 0) favs.splice(i, 1); else favs.unshift(String(id));
      try { localStorage.setItem("lea.favorites", JSON.stringify(favs)); } catch (_) {}
      return i < 0;
    }

    function renderDiscover() {
  const c = state.character;
  const root = $("view-discover");
  if (!root) return;
  if (!c) {
    root.innerHTML = `
      <div class="startup-state startup-state--error" role="alert">
        <strong>Le profil n’a pas pu se charger.</strong>
        <span>Réessaie en touchant « Découvrir » ou ferme puis relance l’application.</span>
      </div>`;
    return;
  }
  const candidates = [
    ...(Array.isArray(state.castCharacters) ? state.castCharacters : []),
    ...(Array.isArray(state.importedCharacters) ? state.importedCharacters : []),
  ].filter(Boolean);
  if (c && !candidates.some((x) => String(x.id) === String(c.id))) candidates.unshift(c);
  const seen = new Set();
  const characters = candidates.filter((item) => {
    const id = String(item.id || "");
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const meta = new Map();
  characters.forEach((item, order) => {
    const vt = visibleTags(item);
    meta.set(String(item.id), { order, role: discoverRole(item), morph: discoverMorph(item), hair: discoverHair(item), ix: discoverIndex(item), tags: vt, tagset: new Set(vt.map(normText)) });
  });
  // Tags les plus fréquents : une rangée de filtres
  const tagFreq = new Map();
  meta.forEach((m) => m.tags.forEach((t) => { const n = normText(t); const e = tagFreq.get(n) || { label: t, n: 0 }; e.n++; tagFreq.set(n, e); }));
  const topTags = [...tagFreq.values()].filter((e) => e.n >= 3).sort((a, b) => b.n - a.n).slice(0, 40);
  const f = state.discover = Object.assign({ q: "", role: "", tag: "", audacieuse: false, morph: "", hair: "", trait: "", photo: false, chambre: false, scene: "", fav: false, sort: "pertinence", open: false }, state.discover || {});
  const favorites = loadFavorites();
  let recent = [];
  try { recent = readSavedChats().filter((e) => e.messages.length > 1).slice(0, 10); } catch (_) { recent = []; }
  const roleCounts = {};
  meta.forEach((m) => { roleCounts[m.role.key] = (roleCounts[m.role.key] || 0) + 1; });
  characters.forEach((item) => {
    if (window.leaIsDuo && window.leaIsDuo(item) && meta.get(String(item.id)).role.key !== "duo") {
      roleCounts.duo = (roleCounts.duo || 0) + 1;
    }
  });
  const lastChatTs = new Map();
  try { readSavedChats().forEach((e) => { if (e.messages.length > 1 && !(lastChatTs.get(e.id) > e.latest)) lastChatTs.set(e.id, e.latest); }); } catch (_) {}
  const bondCache = new Map();
  function bondScoreOf(id) {
    id = String(id);
    if (!bondCache.has(id)) {
      let v = -1;
      try { if (localStorage.getItem("lea.bond." + id) && window.leaBond) v = window.leaBond(id).score; } catch (_) {}
      bondCache.set(id, v);
    }
    return bondCache.get(id);
  }
  // Coup de cœur du jour : un personnage avec photo, différent chaque jour
  const withPhoto = characters.filter((x) => x.cover || (Array.isArray(x.gallery) && x.gallery.length));
  let featured = null;
  if (withPhoto.length) {
    const day = new Date().toISOString().slice(0, 10);
    let h = 7; for (let i = 0; i < day.length; i++) h = (h * 31 + day.charCodeAt(i)) >>> 0;
    featured = withPhoto[h % withPhoto.length];
  }
  const chip = (group, value, label, active) =>
    `<button type="button" class="dsc-chip${active ? " is-on" : ""}" data-group="${group}" data-value="${escapeHtml(value)}">${escapeHtml(label)}</button>`;

  root.innerHTML = `
    <div class="dsc-sticky">
      <div class="dsc-search">
        <span class="dsc-search-icon" aria-hidden="true">🔍</span>
        <input type="search" id="discover-search" placeholder="Nom, rôle, physique, #tag…" autocomplete="off" value="${escapeHtml(f.q)}" />
        <button type="button" class="dsc-clear${f.q ? "" : " hidden"}" id="dsc-clear" aria-label="Effacer">✕</button>
      </div>
    </div>
    <div class="dsc-resume${recent.length ? "" : " hidden"}" id="dsc-resume">
      <div class="dsc-label">Reprendre</div>
      <div class="dsc-resume-row">${recent.map((e) => {
        const ch = e.character || {};
        const src = resolveImgSrc(ch.cover || (Array.isArray(ch.gallery) && ch.gallery[0]) || "");
        return `<button type="button" class="dsc-resume-item" data-character-id="${escapeHtml(e.id)}">
          <span class="dsc-resume-av" style="--hue:${avatarHue(e.id)}">${src ? `<img src="${escapeHtml(src)}" alt="" loading="lazy" onerror="this.remove()" />` : ""}<span>${escapeHtml(initials(ch.name || e.id))}</span></span>
          <span class="dsc-resume-name">${escapeHtml(String(ch.name || e.id).split(/\s+/)[0])}</span>
        </button>`;
      }).join("")}</div>
    </div>
    ${featured ? (() => {
      const fsrc = resolveImgSrc(featured.cover || featured.gallery[0]);
      const fm = meta.get(String(featured.id));
      return `<section class="dsc-featured" id="dsc-featured" data-character-id="${escapeHtml(featured.id)}">
        <div class="dsc-featured-img kenburns" style="background-image:url('${escapeHtml(fsrc)}')"></div>
        <div class="dsc-featured-shade"></div>
        <div class="dsc-featured-info">
          <span class="dsc-featured-badge">✨ Coup de cœur du jour</span>
          <strong>${escapeHtml(featured.name || "")}${featured.age ? " · " + escapeHtml(featured.age) + " ans" : ""}</strong>
          <small>${escapeHtml(discoverTitle(featured))}</small>
          <div class="dsc-featured-actions">
            <button type="button" class="btn btn-primary btn-mini" data-feat="chat">💬 Discuter</button>
            <button type="button" class="btn btn-secondary btn-mini" data-feat="profile">Voir le profil</button>
            ${fm && fm.role ? `<span class="dsc-featured-role">${escapeHtml(fm.role.label)}</span>` : ""}
          </div>
        </div>
      </section>`;
    })() : ""}
    <div class="dsc-head">
      <div class="dsc-chips dsc-roles">
        <button type="button" class="dsc-chip dsc-create" data-x="creator">＋ Créer</button>
        ${chip("role", "", "Tous", !f.role)}
        ${chip("fav", "1", "⭐ Favoris", f.fav)}
        ${DISCOVER_SCENES.map(([k, l]) => chip("scene", k, l, f.scene === k)).join("")}
        ${chip("chambre", "1", "🛏️ Erreur de chambre", f.chambre)}
        ${chip("reve", "1", "✨ Silhouettes de rêve", f.reve)}
        ${chip("audacieuse", "1", "🔥 Audacieuse", f.audacieuse)}
        ${[["geek", "🎮 Geek"], ["gothique", "🖤 Gothique"], ["extravagante", "🎉 Extravagante"], ["ultra-sexy", "💋 Ultra sexy"]].map(([k, l]) => chip("style", k, l, f.style === k)).join("")}
        ${DISCOVER_ROLES.filter(([k]) => roleCounts[k]).map(([k, label]) => chip("role", k, label, f.role === k)).join("")}
      </div>
      <div class="dsc-chips dsc-tagrow">${f.tag && !topTags.some((e) => normText(e.label) === normText(f.tag)) ? chip("tag", f.tag, "#" + f.tag, true) : ""}${topTags.map((e) => chip("tag", e.label, "#" + e.label, normText(f.tag) === normText(e.label))).join("")}</div>
      <div class="dsc-bar">
        <button type="button" class="dsc-toggle${f.open ? " is-open" : ""}" id="dsc-toggle">⚙️ Filtres<span id="dsc-count"></span></button>
        <select id="dsc-sort" class="dsc-sort" aria-label="Trier">
          <option value="pertinence"${f.sort === "pertinence" ? " selected" : ""}>Pertinence</option>
          <option value="intimite"${f.sort === "intimite" ? " selected" : ""}>💞 Intimité</option>
          <option value="recents"${f.sort === "recents" ? " selected" : ""}>💬 Conversations récentes</option>
          <option value="nom"${f.sort === "nom" ? " selected" : ""}>Nom A→Z</option>
          <option value="age-asc"${f.sort === "age-asc" ? " selected" : ""}>Âge ↑</option>
          <option value="age-desc"${f.sort === "age-desc" ? " selected" : ""}>Âge ↓</option>
        </select>
      </div>
      <div class="dsc-filters${f.open ? "" : " hidden"}" id="dsc-filters">
        <div class="dsc-label">Morphologie</div>
        <div class="dsc-chips dsc-wrap">${DISCOVER_MORPHS.map((m) => chip("morph", m, m, f.morph === m)).join("")}</div>
        <div class="dsc-label">Cheveux</div>
        <div class="dsc-chips dsc-wrap">${DISCOVER_HAIR.map(([k, l]) => chip("hair", l, l, f.hair === l)).join("")}</div>
        <div class="dsc-label">Caractère</div>
        <div class="dsc-chips dsc-wrap">${DISCOVER_TRAITS.map(([k, l]) => chip("trait", k, l, f.trait === k)).join("")}
          ${chip("photo", "1", "📷 Avec photo", f.photo)}</div>
      </div>
      <div class="dsc-meta"><span id="discover-search-meta"></span><button type="button" class="dsc-reset hidden" id="dsc-reset">Réinitialiser</button></div>
    </div>
    <div class="dsc-grid" id="discover-grid"></div>
    <div class="dsc-empty hidden" id="dsc-empty">Aucun personnage ne correspond.<br/><button type="button" class="btn btn-secondary" id="dsc-empty-reset">Effacer les filtres</button></div>
    <div class="dsc-sentinel" id="dsc-sentinel"></div>
  `;

  const grid = $("discover-grid");
  const metaEl = $("discover-search-meta");
  let results = [];
  let shown = 0;
  let cardSeq = 0;

  function cardHtml(item) {
    const m = meta.get(String(item.id));
    const cover = item.cover || (Array.isArray(item.gallery) && item.gallery[0]) || "";
    const src = resolveImgSrc(cover);
    const id = escapeHtml(item.id);
    const canDelete = String(item.id) !== "lea" && (state.importedCharacters || []).some((x) => String(x.id) === String(item.id));
    const sub = [m.morph, m.hair].filter(Boolean).join(" · ");
    const bs = bondScoreOf(item.id);
    const bondBadge = bs >= 0 && window.leaBond ? `<span class="dsc-bond">💞 ${escapeHtml(window.leaBond(String(item.id)).label)}</span>` : "";
    return `<article class="dsc-card dsc-anim${String(item.id) === String(c.id) ? " is-active" : ""}" data-character-id="${id}" tabindex="0" style="--d:${(cardSeq++ % DISCOVER_PAGE) * 35}ms">
      <div class="dsc-media" style="--hue:${avatarHue(item.id)}">
        ${src ? `<img src="${escapeHtml(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : ""}
        <span class="dsc-initials" aria-hidden="true">${escapeHtml(initials(item.name))}</span>
        <span class="dsc-role">${escapeHtml(m.role.label)}</span>${bondBadge}
        <button type="button" class="dsc-chat" data-character-id="${id}" aria-label="Discuter avec ${escapeHtml(item.name || "")}">💬</button>
        <button type="button" class="dsc-fav${favorites.indexOf(String(item.id)) >= 0 ? " is-on" : ""}" data-character-id="${id}" aria-label="Favori">${favorites.indexOf(String(item.id)) >= 0 ? "★" : "☆"}</button>
        ${canDelete ? `<button type="button" class="dsc-del" data-character-id="${id}" aria-label="Supprimer">🗑️</button>` : ""}
      </div>
      <div class="dsc-info">
        <div class="dsc-name">${escapeHtml(item.name || "Sans nom")}${item.age ? `<span class="dsc-age">${escapeHtml(item.age)}</span>` : ""}</div>
        <div class="dsc-title">${escapeHtml(discoverTitle(item))}</div>
        ${sub ? `<div class="dsc-sub">${escapeHtml(sub)}</div>` : ""}
        ${m.tags.length ? `<div class="dsc-tags">${m.tags.slice(0, 3).map((t) => `<span class="dsc-tag" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</span>`).join("")}</div>` : ""}
      </div>
    </article>`;
  }

  function compute() {
    // « #tag » dans la recherche = filtre exact sur un tag
    const rawTokens = String(f.q || "").split(/[\s,]+/).filter(Boolean);
    const hashTags = rawTokens.filter((t) => t.startsWith("#") && t.length > 1).map((t) => normText(t.slice(1)));
    const tokens = rawTokens.filter((t) => !t.startsWith("#")).map(normText).filter((t) => t.length > 0);
    const out = [];
    for (const item of characters) {
      const m = meta.get(String(item.id));
      if (f.role && !(f.role === "duo" && window.leaIsDuo && window.leaIsDuo(item)) && m.role.key !== f.role) continue;
      if (f.tag && !m.tagset.has(normText(f.tag))) continue;
      if (hashTags.length && !hashTags.every((h) => [...m.tagset].some((t) => t === h || t.startsWith(h)))) continue;
      if (f.audacieuse && !isAudaciousProfile(item)) continue;
      if (f.style && item.style !== f.style) continue;
      if (f.scene && m.ix.tags.indexOf(normText(f.scene)) < 0) continue;
      if (f.morph && m.morph !== f.morph) continue;
      if (f.hair && m.hair !== f.hair) continue;
      if (f.trait && m.ix.tags.indexOf(normText(f.trait)) < 0 && m.ix.rest.indexOf(normText(f.trait)) < 0) continue;
      if (f.photo && !(item.cover || (Array.isArray(item.gallery) && item.gallery.length))) continue;
      if (f.chambre && m.ix.tags.indexOf("erreur de chambre") < 0) continue;
      if (f.reve && m.ix.tags.indexOf("silhouette de reve") < 0 && m.ix.tags.indexOf("silhouette de rêve") < 0) continue;
      if (f.fav && favorites.indexOf(String(item.id)) < 0) continue;
      const score = tokens.length ? scoreDiscover(m.ix, tokens) : 0;
      if (score < 0) continue;
      out.push({ item, score, order: m.order });
    }
    const byName = (a, b) => String(a.item.name || "").localeCompare(String(b.item.name || ""), "fr");
    if (f.sort === "nom") out.sort(byName);
    else if (f.sort === "age-asc") out.sort((a, b) => (Number(a.item.age) || 0) - (Number(b.item.age) || 0) || byName(a, b));
    else if (f.sort === "age-desc") out.sort((a, b) => (Number(b.item.age) || 0) - (Number(a.item.age) || 0) || byName(a, b));
    else if (f.sort === "intimite") out.sort((a, b) => bondScoreOf(b.item.id) - bondScoreOf(a.item.id) || byName(a, b));
    else if (f.sort === "recents") out.sort((a, b) => (lastChatTs.get(String(b.item.id)) || 0) - (lastChatTs.get(String(a.item.id)) || 0) || a.order - b.order);
    else if (tokens.length) out.sort((a, b) => b.score - a.score || a.order - b.order);
    return out.map((r) => r.item);
  }

  function renderMore() {
    if (shown >= results.length) return;
    const next = results.slice(shown, shown + DISCOVER_PAGE);
    grid.insertAdjacentHTML("beforeend", next.map(cardHtml).join(""));
    shown += next.length;
    state.discoverShown = shown;
  }

  function refresh(keepPosition) {
    results = compute();
    const target = keepPosition ? (state.discoverShown || 0) : 0;
    if (!keepPosition) state.discoverScroll = 0;
    shown = 0;
    grid.innerHTML = "";
    renderMore();
    while (shown < target && shown < results.length) renderMore();
    const active = [f.role, f.tag, f.audacieuse ? "1" : "", f.morph, f.hair, f.trait, f.photo ? "1" : "", f.chambre ? "1" : "", f.scene, f.reve ? "1" : "", f.fav ? "1" : ""].filter(Boolean).length;
    const resume = $("dsc-resume");
    if (resume) resume.classList.toggle("hidden", !recent.length || !!f.q || active > 0);
    const featEl = $("dsc-featured");
    if (featEl) featEl.classList.toggle("hidden", !!f.q || active > 0);
    const nFilters = [f.audacieuse ? "1" : "", f.morph, f.hair, f.trait, f.photo ? "1" : ""].filter(Boolean).length;
    if (metaEl) metaEl.textContent = results.length + (results.length > 1 ? " personnages" : " personnage") + (f.q || active ? " trouvé" + (results.length > 1 ? "s" : "") : "");
    const countEl = $("dsc-count");
    if (countEl) countEl.textContent = nFilters ? " (" + nFilters + ")" : "";
    const reset = $("dsc-reset");
    if (reset) reset.classList.toggle("hidden", !(f.q || active));
    const empty = $("dsc-empty");
    if (empty) empty.classList.toggle("hidden", results.length > 0);
    const clear = $("dsc-clear");
    if (clear) clear.classList.toggle("hidden", !f.q);
  }

  function resetFilters() {
    Object.assign(f, { q: "", role: "", tag: "", audacieuse: false, morph: "", hair: "", trait: "", photo: false, chambre: false, scene: "", fav: false });
    renderDiscover();
  }

  function openCharacter(id, view) {
    const selected = characters.find((item) => String(item.id) === String(id));
    if (!selected) return;
    const characterId = String(selected.id);
    if (view === "chat") {
      const savedForCharacter = readSavedChats()
        .filter((entry) => String(entry.id) === characterId)
        .sort((a, b) => b.latest - a.latest);
      const previousId = state.character && String(state.character.id);
      if (previousId && previousId !== characterId && state.chat && Array.isArray(state.chat.messages)) {
        try { localStorage.setItem("lea.chat." + previousId, JSON.stringify(state.chat)); } catch (_) {}
      }
      if (previousId !== characterId) {
        persistActiveCharacter(selected);
        localStorage.setItem("lea.activeCharacterId", characterId);
        try {
          state.chat = JSON.parse(localStorage.getItem("lea.chat." + characterId) || '{"messages":[]}');
        } catch (_) {
          state.chat = { messages: [] };
        }
      }
      state.chatListMode = false;
      const latestSaved = savedForCharacter[0];
      const activeStory = getChatStoryState(characterId).active;
      // Si la dernière discussion est archivée, la rouvrir au lieu de démarrer
      // silencieusement sur une histoire vide.
      if (latestSaved && (latestSaved.archived || String(latestSaved.storyId) !== String(activeStory)) &&
          typeof switchStory === "function") {
        switchStory(selected, String(latestSaved.storyId));
        if (state.view !== "chat") showView(view);
        return;
      }
    } else if (String(selected.id) !== String(state.character.id)) {
      activateCharacter(selected);
    }
    state.profileTab = "histoire";
    showView(view);
  }

  grid.onclick = (e) => {
    const del = e.target.closest(".dsc-del");
    if (del) {
      e.stopPropagation();
      const id = String(del.dataset.characterId || "");
      if (!id || id === "lea") return;
      const selected = characters.find((item) => String(item.id) === id);
      const label = selected && selected.name ? selected.name : id;
      if (!confirm("Supprimer définitivement « " + label + " » de ta bibliothèque ?")) return;
      state.importedCharacters = (state.importedCharacters || []).filter((item) => String(item.id) !== id);
      localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters));
      try { localStorage.removeItem("lea.chat." + id); } catch (_) {}
      try { localStorage.removeItem("lea.memory." + id); localStorage.removeItem("lea.memory." + id + ".etat"); } catch (_) {}
      if (state.character && String(state.character.id) === id) {
        state.character = state.leaCharacter || state.character;
        localStorage.setItem("lea.activeCharacterId", "lea");
      }
      renderDiscover();
      return;
    }
    const fav = e.target.closest(".dsc-fav");
    if (fav) {
      e.stopPropagation();
      const on = toggleFavorite(fav.dataset.characterId);
      fav.classList.toggle("is-on", on);
      fav.textContent = on ? "★" : "☆";
      favorites.splice(0, favorites.length, ...loadFavorites());
      if (f.fav && !on) refresh(true);
      return;
    }
    const tg = e.target.closest(".dsc-tag");
    if (tg) {
      e.stopPropagation();
      f.tag = tg.dataset.tag || "";
      root.querySelectorAll('.dsc-chip[data-group="tag"]').forEach((x) => x.classList.toggle("is-on", normText(x.dataset.value) === normText(f.tag)));
      refresh();
      try { root.scrollIntoView({ block: "start" }); } catch (_) {}
      return;
    }
    const chat = e.target.closest(".dsc-chat");
    if (chat) { e.stopPropagation(); openCharacter(chat.dataset.characterId, "chat"); return; }
    const card = e.target.closest(".dsc-card");
    if (card) openCharacter(card.dataset.characterId, "profile");
  };

  const feat = $("dsc-featured");
  if (feat) feat.onclick = (e) => {
    const b = e.target.closest("[data-feat]");
    openCharacter(feat.dataset.characterId, b && b.dataset.feat === "chat" ? "chat" : "profile");
  };
  root.querySelectorAll(".dsc-chip").forEach((b) => {
    b.onclick = () => {
      const g = b.dataset.group;
      const v = b.dataset.value;
      if (g === "photo" || g === "chambre" || g === "reve" || g === "fav" || g === "audacieuse") f[g] = !f[g];
      else f[g] = (f[g] === v && g !== "role") ? "" : v;
      root.querySelectorAll('.dsc-chip[data-group="' + g + '"]').forEach((x) => {
        x.classList.toggle("is-on", (g === "photo" || g === "chambre" || g === "reve" || g === "fav" || g === "audacieuse") ? f[g] : (x.dataset.value === f[g]));
      });
      refresh();
    };
  });
  const searchInput = $("discover-search");
  let timer = null;
  if (searchInput) {
    searchInput.oninput = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { f.q = searchInput.value; refresh(); }, 120);
    };
    searchInput.onkeydown = (e) => { if (e.key === "Enter") searchInput.blur(); };
  }
  if ($("dsc-clear")) $("dsc-clear").onclick = () => { f.q = ""; if (searchInput) { searchInput.value = ""; searchInput.focus(); } refresh(); };
  if ($("dsc-reset")) $("dsc-reset").onclick = resetFilters;
  if ($("dsc-empty-reset")) $("dsc-empty-reset").onclick = resetFilters;
  root.querySelectorAll(".dsc-resume-item").forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.characterId;
      const selected = resolveCharacterForChat(id);
      if (!selected) return;
      if (String(selected.id) !== String(state.character.id)) activateCharacter(selected);
      state.chatListMode = false;
      showView("chat");
    };
  });
  if ($("dsc-sort")) $("dsc-sort").onchange = (e) => { f.sort = e.target.value; refresh(); };
  if ($("dsc-toggle")) $("dsc-toggle").onclick = () => {
    f.open = !f.open;
    $("dsc-filters").classList.toggle("hidden", !f.open);
    $("dsc-toggle").classList.toggle("is-open", f.open);
  };

  refresh(true);
  const sentinel = $("dsc-sentinel");
  if (state.discoverObserver) { try { state.discoverObserver.disconnect(); } catch (_) {} }
  if (sentinel && "IntersectionObserver" in window) {
    state.discoverObserver = new IntersectionObserver((entries) => {
      if (entries.some((en) => en.isIntersecting)) renderMore();
    }, { root: document.querySelector("main"), rootMargin: "600px 0px" });
    state.discoverObserver.observe(sentinel);
  } else {
    while (shown < results.length) renderMore();
  }
}


/** Photo de profil animée : lent zoom (CSS) et diaporama en fondu entre les photos de sa galerie. */
function startProfileSlideshow(c) {
  clearInterval(window.__profSlide);
  const pics = [c.cover].concat(Array.isArray(c.gallery) ? c.gallery : []).filter(Boolean)
    .filter((x, i, a) => a.indexOf(x) === i).slice(0, 8);
  if (pics.length < 2) return;
  let i = 0;
  window.__profSlide = setInterval(() => {
    const img = document.getElementById("prof-cover");
    if (!img || state.view !== "profile") { clearInterval(window.__profSlide); return; }
    i = (i + 1) % pics.length;
    const next = new Image();
    next.onload = () => {
      img.classList.add("is-fading");
      setTimeout(() => { img.src = next.src; img.classList.remove("is-fading"); img.style.animation = "none"; void img.offsetWidth; img.style.animation = ""; }, 450);
    };
    next.src = resolveImgSrc(pics[i]);
  }, 6500);
}

function renderProfile() {
  setTimeout(() => { try { if (state.character) startProfileSlideshow(state.character); } catch (_) {} }, 300);
  const c = state.character;
  const root = $("view-profile");
  if (!root) return;
  if (!c) {
    root.innerHTML = '<div class="startup-state startup-state--error" role="alert"><strong>Aucun personnage sélectionné.</strong><span>Retourne dans « Découvrir » et choisis une fiche.</span></div>';
    return;
  }
  const edit = state.editMode;
  const gallery = Array.isArray(c.gallery) ? c.gallery : [];
  const tags = Array.isArray(c.tags) ? c.tags : [];
  const declaredAge = c.age == null || c.age === "" ? null : Number(c.age);
  const adultCharacter = Number.isInteger(declaredAge) && declaredAge >= 18;
  const knownMinor = Number.isInteger(declaredAge) && declaredAge < 18;
  const coverSrc = resolveImgSrc(c.cover || gallery[0] || "");
  const field = (key, label, emoji, multiline) => {
    const val = c[key] || "";
    if (!edit) {
      return `<div class="section"><h2>${emoji} ${label}</h2><div class="body-text">${
        key === "greeting"
          ? (typeof formatMessageHtml === "function" ? formatMessageHtml(val) : escapeHtml(val))
          : escapeHtml(val)
      }</div></div>`;
    }
    return `<div class="section"><h2>${emoji} ${label}</h2>${
      multiline
        ? `<textarea class="edit-area" data-field="${key}">${escapeHtml(val)}</textarea>`
        : `<input class="edit-input" data-field="${key}" value="${escapeHtml(val)}" />`
    }</div>`;
  };

  const tab = state.profileTab || "histoire";
  const P = (name, html) => edit ? html : `<div class="prof-panel${tab === name ? " is-active" : ""}" data-panel="${name}">${html}</div>`;
  const ph = c.physique || null;
  const chestSize = String((ph && (ph.taille_poitrine || ph.poitrine || ph.breast_size)) || c.breast_size || c.Poitrine || c.poitrine || "").trim();
  const roleLabel = ((String(c.scenario || "").match(/R[oô]le : ([^\n]+)/) || [])[1] || "").trim();
  const firstName = Array.isArray(c.duo) ? String(c.name || "") : (String(c.name || "").split(/\s+/)[0] || "elle");
  const summaryChips = ph ? [
    ["🧍", ph.morphologie], ["📏", ph.taille_cm ? (ph.taille_cm / 100).toFixed(2).replace(".", ",") + " m" : ""],
    ["💕", chestSize ? "Poitrine " + chestSize : ""], ["💇", String(ph.cheveux || "").split(",")[0]],
    ["👁️", String(ph.yeux || "").split(",")[0]],
  ].filter((x) => x[1]).map((x) => `<span class="prof-chip"><span aria-hidden="true">${x[0]}</span>${escapeHtml(x[1])}</span>`).join("") : "";
  const physiqueCard = ph ? `
    <div class="section prof-physique">
      <h2>🧬 Fiche physique</h2>
      <dl class="prof-dl">
        <div><dt>Morphologie</dt><dd>${escapeHtml(ph.morphologie || "")}</dd></div>
        <div><dt>Taille</dt><dd>${ph.taille_cm ? escapeHtml((ph.taille_cm / 100).toFixed(2).replace(".", ",") + " m") : "—"}</dd></div>
        <div><dt>Poitrine</dt><dd>${escapeHtml(chestSize || "—")}</dd></div>
        <div><dt>Cheveux</dt><dd>${escapeHtml(ph.cheveux || "")}</dd></div>
        <div><dt>Yeux</dt><dd>${escapeHtml(ph.yeux || "")}</dd></div>
        <div><dt>Peau</dt><dd>${escapeHtml(ph.peau || "")}</dd></div>
        <div><dt>Visage</dt><dd>${escapeHtml(ph.visage || "")}</dd></div>
        ${(ph.signes || []).length ? `<div><dt>Signes</dt><dd>${escapeHtml(ph.signes.join(" · "))}</dd></div>` : ""}
      </dl>
    </div>` : "";
  // Duo : une présentation pour CHACUNE des deux femmes (avant : seule la première, via c.physique / c.appearance)
  // … et pour les autres femmes de la soirée, quand il y en a (c.autres)
  const duoList = Array.isArray(c.duo) && c.duo.length === 2 ? c.duo.concat(Array.isArray(c.autres) ? c.autres : []) : null;
  const duoFirst = (p) => String((p && p.name) || "").split(/\s+/)[0] || "Elle";
  const chipsOf = (p2) => {
    const q = (p2 && p2.physique) || null;
    if (!q) return "";
    const chest = String(q.taille_poitrine || q.poitrine || q.breast_size || "").trim();
    return [["🧍", q.morphologie], ["📏", q.taille_cm ? (q.taille_cm / 100).toFixed(2).replace(".", ",") + " m" : ""],
      ["💕", chest ? "Poitrine " + chest : ""], ["💇", String(q.cheveux || "").split(",")[0]], ["👁️", String(q.yeux || "").split(",")[0]]]
      .filter((x) => x[1]).map((x) => `<span class="prof-chip"><span aria-hidden="true">${x[0]}</span>${escapeHtml(x[1])}</span>`).join("");
  };
  const physCardOf = (q, title) => q ? `
    <div class="section prof-physique">
      <h2>🧬 ${escapeHtml(title)}</h2>
      <dl class="prof-dl">
        <div><dt>Morphologie</dt><dd>${escapeHtml(q.morphologie || "")}</dd></div>
        <div><dt>Taille</dt><dd>${q.taille_cm ? escapeHtml((q.taille_cm / 100).toFixed(2).replace(".", ",") + " m") : "—"}</dd></div>
        <div><dt>Poitrine</dt><dd>${escapeHtml(String(q.taille_poitrine || q.poitrine || q.breast_size || "").trim() || "—")}</dd></div>
        <div><dt>Cheveux</dt><dd>${escapeHtml(q.cheveux || "")}</dd></div>
        <div><dt>Yeux</dt><dd>${escapeHtml(q.yeux || "")}</dd></div>
        <div><dt>Peau</dt><dd>${escapeHtml(q.peau || "")}</dd></div>
        <div><dt>Visage</dt><dd>${escapeHtml(q.visage || "")}</dd></div>
        ${(q.signes || []).length ? `<div><dt>Signes</dt><dd>${escapeHtml(q.signes.join(" · "))}</dd></div>` : ""}
      </dl>
    </div>` : "";
  const duoChips = duoList ? duoList.map((p2) => { const h = chipsOf(p2); return h ? `<div class="prof-chips prof-chips--duo"><span class="prof-chip prof-chip--name">${escapeHtml(duoFirst(p2))}${p2.age ? " · " + escapeHtml(p2.age + " ans") : ""}</span>${h}</div>` : ""; }).join("") : "";
  const duoPhysique = duoList ? duoList.map((p2) => physCardOf(p2.physique, duoFirst(p2) + (p2.age ? " — " + p2.age + " ans" : "")) +
    (p2.appearance ? `<div class="section"><h2>✨ ${escapeHtml(duoFirst(p2))} — descriptif physique</h2><div class="body-text">${escapeHtml(p2.appearance)}</div></div>` : "")).join("") : "";
  const duoTemper = duoList ? `<div class="section"><h2>👯 ${duoList.length > 2 ? "Chacune d'elles" : "Les deux"}</h2><div class="body-text">${duoList.map((p2) =>
    escapeHtml(String(p2.name || duoFirst(p2)) + (p2.age ? ", " + p2.age + " ans" : "") + (p2.role ? " — " + p2.role : "") + (p2.temperament ? " · tempérament : " + String(p2.temperament).replace(/_/g, " et ").replace(/\bfiere\b/g, "fière").replace(/\bpudique\b/g, "pudique") : ""))).join("<br>")}</div></div>` : "";
  const TABS = [["histoire", "Histoire"], ["physique", "Physique"], ["caractere", "Caractère"], ["galerie", "Galerie (" + gallery.length + ")"], ["images", "Créer"]];

  root.innerHTML = `
    <div class="hero-card prof-hero" style="margin-bottom:12px">
      ${coverSrc ? `<img class="cover kb-img" id="prof-cover" src="${escapeHtml(coverSrc)}" alt="${escapeHtml(c.name)}" style="max-height:36vh" onerror="this.classList.add('cover-broken');this.removeAttribute('src');this.alt='Image indisponible';" />` : `<div class="cover prof-avatar" role="img" aria-label="Pas encore de photo" style="--hue:${avatarHue(c.id)}"><span class="prof-avatar-initials">${escapeHtml(initials(c.name))}</span><span class="prof-avatar-hint">Pas encore de photo · onglet « Créer »</span></div>`}
      <div class="hero-gradient">
        <h1>💜 ${escapeHtml(c.name)}</h1>
        <div class="meta">${escapeHtml(duoList && duoList.every((p2) => p2.age) ? duoList.map((p2) => duoFirst(p2) + " " + p2.age + " ans").join(" · ") : c.age == null ? "Âge non renseigné" : c.age + " ans")}${roleLabel ? " · " + escapeHtml(roleLabel) : ""}${c.estimatedAge ? ` · Estimation visuelle : ${escapeHtml(c.estimatedAge)} ans (indicative)` : ""}</div>
        ${c.title ? `<div class="prof-title">${escapeHtml(c.title)}</div>` : ""}
      </div>
    </div>
    ${!edit && duoChips ? duoChips : !edit && summaryChips ? `<div class="prof-chips">${summaryChips}</div>` : ""}
    ${!edit && typeof window.leaVisibleTags === "function" && window.leaVisibleTags(c).length ? `<div class="prof-tags">${window.leaVisibleTags(c).map((t) => `<button type="button" class="dsc-tag prof-tag" data-x="tag-search" data-tag="${escapeHtml(t)}">#${escapeHtml(t)}</button>`).join("")}</div>` : ""}
    ${!edit ? `<div class="prof-tabs" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" class="prof-tab${tab === k ? " is-active" : ""}" data-tab="${k}">${escapeHtml(l)}</button>`).join("")}</div>` : ""}
    ${edit ? `
      <div class="section">
        <h2>✏️ Identité</h2>
        <label class="hint">Nom</label>
        <input class="edit-input" data-field="name" value="${escapeHtml(c.name || "")}" />
        <label class="hint" style="margin-top:8px">Âge</label>
        <input class="edit-input" data-field="age" type="number" value="${c.age || ""}" placeholder="Non précisé" />
        <label class="hint" style="margin-top:8px">Titre</label>
        <input class="edit-input" data-field="title" value="${escapeHtml(c.title || "")}" />
        <label class="hint" style="margin-top:8px">Tags (virgules)</label>
        <input class="edit-input" data-field="tags" value="${escapeHtml(tags.map((tag) => typeof tag === "string" ? tag : (tag && (tag.name || tag.label)) || "").filter(Boolean).join(", "))}" />
        <label class="hint" style="margin-top:8px">Image de couverture (chemin)</label>
        <input class="edit-input" data-field="cover" value="${escapeHtml(c.cover || "")}" />
      </div>
    ` : ""}
    ${P("histoire", field("scenario", "Scénario", "📖", true) + field("greeting", "Message d'accueil", "💌", true))}
    ${edit ? field("personality", "Tempérament & caractère", "🎭", true) + field("reactions", "Réactions selon son tempérament", "🎬", true) : ""}
    ${P("physique", (!edit && duoPhysique) ? duoPhysique : (edit ? "" : physiqueCard) + field("appearance", "Descriptif physique", "✨", true) + ((c.nonHumanTraits || edit) ? field("nonHumanTraits", "Traits non humains", "👽", true) : "") + ((!ph && (c.Poitrine || c.bustEstimate)) ? `
      <div class="section">
        <h2>📏 Taille de poitrine</h2>
        <div class="body-text">${c.Poitrine ? `Valeur de la fiche : ${escapeHtml(c.Poitrine)}` : `Estimation visuelle indicative : ${escapeHtml(c.bustEstimate)}`}</div>
      </div>` : ""))}
    ${P("caractere", (edit ? "" : duoTemper + field("personality", "Tempérament & caractère", "🎭", true) + (c.reactions ? field("reactions", "Réactions selon son tempérament", "🎬", true) : "")) + (c.sourceScenario != null ? `
      <div class="section">
        <h2>📥 Fiche source conservée</h2>
        <p class="hint">Origine : <a href="${escapeHtml(c.sourceUrl || "#")}" target="_blank" rel="noopener noreferrer">${escapeHtml(c.source || "Import")}</a></p>
        <label class="hint">Scénario d'origine (inchangé)</label>
        <div class="body-text">${escapeHtml(c.sourceScenario || "Aucun scénario source.")}</div>
        <label class="hint" style="display:block;margin-top:10px">Message d'accueil d'origine (inchangé)</label>
        <div class="body-text">${escapeHtml(c.sourceGreeting || "Aucun message source.")}</div>
        <details class="source-card-details">
          <summary>Afficher un aperçu de la fiche source</summary>
          <pre>Ouvre cette section pour charger l’aperçu.</pre>
        </details>
      </div>
    ` : ""))}
    ${P("galerie", `<div class="section">
      <h2>🖼️ Galerie (${gallery.length})</h2>
      <p class="hint">★ = photo de profil · ♥ = favori · 🗑️ = supprimer · touche une image pour Refaire ou Retoucher le visage</p>
      <div id="gal-tools"></div>
      <div class="gallery-grid">
        ${gallery.filter(Boolean).map((src, i) => {
          const isCover = (c.cover === src) || (!c.cover && i === 0);
          const resolved = resolveImgSrc(src) || "";
          return `<div class="gal-card" data-key="${escapeHtml(String(src))}" data-i="${i}">
            <button type="button" class="gal-img-btn" data-i="${i}">
              ${resolved
                ? `<img src="${escapeHtml(resolved)}" alt="${escapeHtml(c.name || "Personnage")} ${i+1}" loading="lazy" onerror="this.style.opacity=0.3" />`
                : `<div class="cover-placeholder" style="height:120px;display:grid;place-items:center">🖼️</div>`}
              ${isCover ? '<span class="gal-badge">★ Profil</span>' : ''}
            </button>
            <div class="gal-actions">
              <button type="button" class="gal-btn gal-cover" data-i="${i}" title="Photo de profil">★</button>
              <button type="button" class="gal-btn gal-fav" data-x="img-fav" data-key="${escapeHtml(String(src))}" title="Favori">♡</button>
              <button type="button" class="gal-btn gal-del" data-i="${i}" title="Supprimer">🗑️</button>
            </div>
          </div>`;
        }).join("")}
      </div>
      ${edit ? `<label class="hint" style="margin-top:10px">Galerie (une URL / chemin par ligne)</label>
        <textarea class="edit-area" data-field="gallery">${gallery.join("\n")}</textarea>` : ""}
    </div>`)}
    ${!edit ? P("images", `
    <div class="section portrait-card">
      <h2>🧑 ${c.cover ? "Refaire sa photo de profil" : "Choisir son visage"}</h2>
      <p class="hint">3 propositions en pied fidèles à la fiche physique. Tu gardes la meilleure : elle devient la photo de profil et sert de visage de référence pour toutes les images suivantes.</p>
      <button type="button" class="btn ${c.cover ? "btn-secondary" : "btn-primary"}" id="gen-portraits">🧑 3 propositions</button>
      <div id="portrait-status" class="hint"></div>
    </div>
    <div class="section">
      <h2>✨ Générer une image</h2>
      <p class="hint">Image réaliste en pied, tenue différente à chaque fois (sexy, jamais explicite). Le visage est repris de la photo de profil et le corps suit la fiche physique. AI Horde peut attendre en file.</p>
      <label class="hint" for="gen-provider">Moteur</label>
      <select class="edit-input" id="gen-provider" style="margin:4px 0 10px">
        <option value="cloudflare" ${!resolveHordeApiKey() && localStorage.getItem("lea.imgEngine") !== "mnn" ? "selected" : ""}>Cloudflare · ${escapeHtml(shortCfModelLabel(resolveCfModel(loadSettings())))}</option>
        <option value="horde" ${resolveHordeApiKey() && localStorage.getItem("lea.imgEngine") !== "mnn" ? "selected" : ""}>AI Horde · img2img${resolveHordeApiKey() ? "" : " (clé recommandée)"}</option>
         <option value="mnn" ${localStorage.getItem("lea.imgEngine") === "mnn" ? "selected" : ""}>📱 Local SD.cpp · img2img (pack requis)</option>
         ${String(loadSettings().nvidiaKeys || "").trim() ? `<option value="nvidia" ${localStorage.getItem("lea.imgEngine") === "nvidia" ? "selected" : ""}>🟩 NVIDIA · FLUX (habillée, sans photo de référence)</option>` : ""}
      </select>
      <div class="dsc-label">Tenue</div>
      <div class="dsc-chips dsc-wrap gen-chips" data-gen="outfit">
        ${[["", "🎲 Au hasard"], ["lingerie", "Lingerie"], ["soiree", "Soirée"], ["plage", "Maillot"], ["bureau", "Bureau"], ["decontracte", "Décontractée"], ["nuit", "Nuisette"], ["sport", "Sport"]]
          .concat(Array.isArray(c.outfits) && c.outfits.length ? [["perso", "👗 Les siennes"]] : [])
          .map(([k, l]) => `<button type="button" class="dsc-chip${(state.genOutfit || "") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
      </div>
      <div class="dsc-label">Lieu</div>
      <div class="dsc-chips dsc-wrap gen-chips" data-gen="place">
        ${[["", "🎲 Au hasard"], ["chambre", "Chambre"], ["salon", "Salon"], ["plage", "Plage"], ["hotel", "Hôtel"], ["bureau", "Bureau"], ["exterieur", "Dehors"], ["cuisine", "Cuisine"]]
          .concat(Array.isArray(c.places) && c.places.length ? [["perso", "📍 Ses lieux"]] : [])
          .map(([k, l]) => `<button type="button" class="dsc-chip${(state.genPlace || "") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
      </div>
      <div class="dsc-label">Pose</div>
      <div class="dsc-chips dsc-wrap gen-chips" data-gen="pose">
        ${[["", "🎲 Au hasard"], ["bretelle", "Bretelle qui glisse"], ["penchee", "Penchée en avant"], ["cambree", "Cambrée, de dos"], ["lit", "Allongée sur le lit"], ["miroir", "Selfie miroir"], ["assise", "Assise, jambes croisées"], ["mur", "Contre le mur"], ["decollete", "Décolleté (gros plan)"], ["fesses", "Fesses, de dos (gros plan)"]]
          .map(([k, l]) => `<button type="button" class="dsc-chip${(state.genPose || "") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
      </div>
      <label class="hint gen-check"><input type="checkbox" id="gen-facefix"${state.genFaceFix === false ? "" : " checked"} /> Visage fidèle à la photo de profil (AI Horde, 2 passes : plus lent)</label>
      <div class="gen-row">
        <label class="hint" for="gen-count">Images</label>
        <select class="dsc-sort" id="gen-count">${[1, 2, 3, 4].map((n) => `<option value="${n}"${(state.genCount || 1) === n ? " selected" : ""}>${n}</option>`).join("")}</select>
      </div>
      <label class="hint gen-check"><input type="checkbox" id="gen-session"${state.genSession ? " checked" : ""} /> 📸 Séance photo : 3-4 poses différentes, même tenue, même lieu, même visage</label>
      <input class="edit-input" id="gen-extra" placeholder="Optionnel : détail en plus (ex. regard espiègle, cheveux attachés…)" style="margin:10px 0" />
      ${knownMinor
        ? `<p class="hint bad">La génération est désactivée : l’âge renseigné est inférieur à 18 ans.</p>`
        : `${adultCharacter ? "" : `<label class="hint" style="display:flex;align-items:center;gap:8px;margin-bottom:10px"><input id="gen-adult-confirm" type="checkbox" /> Je confirme que ce personnage est majeur.</label>`}
          <button type="button" class="btn btn-primary" id="btn-gen-img">✨ Générer (physique fidèle)</button>`}
      <div id="gen-status" class="hint" style="margin-top:10px"></div>
      <div id="gen-preview" style="margin-top:12px"></div>
    </div>
    `) : ""}
    ${edit ? `
      <div class="edit-actions">
        <button type="button" class="btn btn-primary" id="save-char">💾 Enregistrer</button>
        <button type="button" class="btn btn-secondary" id="cancel-edit">Annuler</button>
        ${c.id === "lea" ? '<button type="button" class="btn btn-secondary" id="reset-char">♻️ Défaut</button>' : ""}
      </div>
    ` : `
      <div class="prof-spacer"></div>
      <div class="prof-actionbar">
        <button type="button" class="btn btn-primary" id="prof-chat">💬 Discuter avec ${escapeHtml(firstName)}</button>
        <button type="button" class="btn btn-secondary prof-edit-btn" data-x="spont-sheet" aria-label="Messages spontanés" title="Messages spontanés">💌</button>
        <button type="button" class="btn btn-secondary prof-edit-btn" id="prof-edit" aria-label="Modifier">✏️</button>
      </div>
    `}
  `;

  root.querySelectorAll(".prof-tab").forEach((b) => {
    b.onclick = () => {
      state.profileTab = b.dataset.tab;
      root.querySelectorAll(".prof-tab").forEach((x) => x.classList.toggle("is-active", x === b));
      root.querySelectorAll(".prof-panel").forEach((p) => p.classList.toggle("is-active", p.dataset.panel === state.profileTab));
      b.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
    };
  });

  root.querySelectorAll(".gen-chips").forEach((group) => {
    group.querySelectorAll(".dsc-chip").forEach((b) => {
      b.onclick = () => {
        const key = { outfit: "genOutfit", place: "genPlace", pose: "genPose" }[group.dataset.gen] || "genPlace";
        state[key] = b.dataset.value;
        group.querySelectorAll(".dsc-chip").forEach((x) => x.classList.toggle("is-on", x === b));
      };
    });
  });
  if ($("gen-portraits")) $("gen-portraits").onclick = () => generatePortraitChoices(c);
  if ($("gen-count")) $("gen-count").onchange = (e) => { state.genCount = Number(e.target.value) || 1; };
  if ($("gen-session")) $("gen-session").onchange = (e) => { state.genSession = !!e.target.checked; };
  if ($("gen-facefix")) $("gen-facefix").onchange = (e) => { state.genFaceFix = !!e.target.checked; };

  const sourceDetails = root.querySelector(".source-card-details");
  if (sourceDetails) {
    sourceDetails.addEventListener("toggle", () => {
      if (!sourceDetails.open || sourceDetails.dataset.loaded) return;
      sourceDetails.dataset.loaded = "true";
      const preview = sourceDetails.querySelector("pre");
      try {
        const source = JSON.stringify(c.sourceCard || {}, null, 2);
        preview.textContent = source.length > 12000 ? source.slice(0, 12000) + "\n… (aperçu tronqué)" : source;
      } catch (_) {
        preview.textContent = "La fiche source ne peut pas être affichée.";
      }
    });
  }

  root.querySelectorAll(".gal-img-btn").forEach((btn) => {
    btn.onclick = () => openLightbox(Number(btn.dataset.i) || 0);
  });
  root.querySelectorAll(".gal-cover").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const i = Number(btn.dataset.i) || 0;
      const g = (state.character && state.character.gallery) || [];
      if (!g[i]) return;
       const next = Object.assign({}, state.character, { cover: g[i] });
       persistActiveCharacter(next);
      renderProfile();
    };
  });
  root.querySelectorAll(".gal-del").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const i = Number(btn.dataset.i) || 0;
      const g = ((state.character && state.character.gallery) || []).slice();
      if (!g[i]) return;
      if (!confirm("Supprimer cette image de la galerie ?")) return;
      const removed = g.splice(i, 1)[0];
      if (removed && String(removed).indexOf("gallery:") === 0 && window.LeaAndroid && window.LeaAndroid.deleteGalleryImage) {
        try { window.LeaAndroid.deleteGalleryImage(removed); } catch (_) {}
      }
      const deleted = Array.isArray(state.character.deletedGallery)
        ? state.character.deletedGallery.slice()
        : [];
      if (removed && deleted.indexOf(removed) < 0) deleted.push(removed);
      const next = Object.assign({}, state.character, {
        gallery: g,
        deletedGallery: deleted.slice(-2000),
      });
      if (next.cover === removed) next.cover = g[0] || "";
      persistActiveCharacter(next);
      renderProfile();
    };
  });
  if (typeof enhanceGallery === "function") { try { enhanceGallery(root); } catch (_) {} }
  if ($("btn-gen-img")) {
    $("btn-gen-img").onclick = () => generateProfileImage();
    if (state.genRunning) {
      $("btn-gen-img").disabled = true;
      $("btn-gen-img").textContent = "⏳ Génération…";
      const bmsg = (state.genBanner && state.genBanner.msg)
        ? state.genBanner.msg
        : "⏳ Génération…";
      setGenBanner(bmsg, (state.genBanner && state.genBanner.kind) || "");
    } else if (state.genBanner && state.genBanner.msg) {
      setGenBanner(state.genBanner.msg, state.genBanner.kind || "");
    }
  }
  if ($("prof-chat")) $("prof-chat").onclick = () => { state.chatListMode = false; showView("chat"); };
  if ($("prof-edit")) $("prof-edit").onclick = () => { state.editMode = true; renderProfile(); };
  if ($("cancel-edit")) $("cancel-edit").onclick = () => { state.editMode = false; renderProfile(); };
  if ($("reset-char")) $("reset-char").onclick = () => {
    localStorage.removeItem("lea.char.lea");
    state.editMode = false;
    initCharacter().then(() => renderProfile());
  };
  if ($("save-char")) $("save-char").onclick = () => {
       const next = Object.assign({}, c);
    root.querySelectorAll("[data-field]").forEach((el) => {
      const k = el.dataset.field;
      let v = el.value;
       if (k === "age") v = parseInt(v, 10) || null;
      if (k === "tags") v = v.split(/[,;#]+/).map((x) => x.trim()).filter(Boolean);
      if (k === "gallery") v = v.split("\n").map((x) => x.trim()).filter(Boolean);
      next[k] = v;
    });
      if (next.sourceScenario != null) {
        next.system_extra = Number(next.age) >= 18
          ? "Personnage importé. Respecte son scénario et son tempérament; l'intimité doit rester facultative et réciproque."
          : "Âge adulte non confirmé. Roleplay strictement non sexuel; ne sexualise pas le personnage.";
      }
     persistActiveCharacter(next);
    state.editMode = false;
    renderProfile();
  };
}

function mergeChatMessageLists(primary, secondary) {
  const merged = [];
  const seen = new Set();
  const add = (m) => {
    if (!m || !["assistant", "user", "system"].includes(m.role)) return;
    const key = String(m.id || m.spontId || [
      m.role, Number(m.ts) || 0, String(m.content || ""), String(m.image || "")
    ].join("|"));
    if (seen.has(key)) return;
    seen.add(key);
    merged.push(m);
  };
  (Array.isArray(primary) ? primary : []).forEach(add);
  (Array.isArray(secondary) ? secondary : []).forEach(add);
  // Même message enregistré deux fois avec une heure différente (copie de l'app + copie Android) : un seul gardé.
  // Le doublon était relu par le dialogue et par le générateur de scène.
  const sorted = merged.map((m, i) => ({ m, i }))
    .sort((a, b) => (Number(a.m.ts) || 0) - (Number(b.m.ts) || 0) || a.i - b.i)
    .map((x) => x.m);
  return sorted.filter((m, i) => {
    const p = sorted[i - 1];
    const t = String(m.content || "").trim();
    return !(p && t && !m.image && !p.image && p.role === m.role && String(p.content || "").trim() === t);
  });
}

async function ensureChatStarted() {
  const c = state.character;
  if (!c) return;
  const activeStoryId = getChatStoryState(c.id).active;
  let localMessages = [];
  let localChat = {};
  let localOnly = false;
  try {
    localChat = JSON.parse(localStorage.getItem("lea.chat." + c.id) || '{"messages":[]}');
    if (localChat && Array.isArray(localChat.messages)) localMessages = localChat.messages;
    localOnly = !!(localChat && localChat.localOnly === true &&
      String(localChat.storyId || activeStoryId) === String(activeStoryId));
  } catch (_) {}
  if (localOnly) {
    // Une histoire restaurée ou nouvellement créée est isolée : le serveur ne stocke
    // qu'un seul fil par personnage et son ancien fil mélangerait les histoires.
    // Doublons déjà enregistrés dans une histoire isolée : nettoyés au chargement (même règle que la fusion)
    const cleaned = mergeChatMessageLists(localMessages, []);
    state.chat = Object.assign({}, localChat, { messages: cleaned, storyId: activeStoryId, localOnly: true });
    if (cleaned.length !== localMessages.length) { try { localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat)); } catch (_) {} }
  } else {
    try {
      const data = await api("/api/chat/" + encodeURIComponent(c.id));
      // Personnage changé pendant le chargement : ne pas mettre sa conversation dans celle d'un autre.
      if (!state.character || String(state.character.id) !== String(c.id)) return;
      if (data && Array.isArray(data.messages)) {
        const liveMessages = state.character && String(state.character.id) === String(c.id) && state.chat && Array.isArray(state.chat.messages)
          ? state.chat.messages : [];
        const merged = mergeChatMessageLists(data.messages, mergeChatMessageLists(localMessages, liveMessages));
        state.chat = Object.assign({}, data, { messages: merged, storyId: activeStoryId });
        // Restore server-side manual memories on a device that has no local copy yet.
        const localMemory = loadRoleplayMemory();
        const hasLocalMemory = Number(localMemory.updatedAt) > 0 ||
          Object.entries(localMemory).some(([key, value]) => key !== "updatedAt" && typeof value === "string" && value.trim());
        if (data.manualMemory && !hasLocalMemory) saveRoleplayMemory(data.manualMemory);
        localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat));
        // Réconcilie les événements présents localement mais absents du serveur.
        const serverKeys = new Set(data.messages.map((m) => String(m.id || m.spontId || [m.role, Number(m.ts) || 0, String(m.content || ""), String(m.image || "")].join("|"))));
        const missing = merged.filter((m) => !serverKeys.has(String(m.id || m.spontId || [m.role, Number(m.ts) || 0, String(m.content || ""), String(m.image || "")].join("|"))));
        if (missing.length) {
          api("/api/chat/" + encodeURIComponent(c.id) + "/events", {
            method: "POST", body: JSON.stringify({ messages: missing }),
          }).catch(() => {});
        }
      } else if (localMessages.length) {
        state.chat = Object.assign({}, localChat, { messages: localMessages, storyId: activeStoryId });
      }
    } catch (_) {
      if (localMessages.length) state.chat = Object.assign({}, localChat, { messages: localMessages, storyId: activeStoryId });
    }
  }
  // Ne jamais effacer un fil au seul motif que son premier message assistant
  // diffère du message d'accueil actuel : la fiche a pu évoluer depuis la conversation.
  // Une ancienne ouverture reste un message historique, pas un motif de réinitialisation.
  if (!state.chat.messages || !state.chat.messages.length) {
    // Conversation vide en apparence : avant d'écrire le message d'accueil (qui écraserait tout), on vérifie
    // qu'elle n'existe pas ailleurs — fichier natif momentanément illisible, ou copie de secours de CETTE histoire.
    const rescued = rescueLostChat(c.id, activeStoryId);
    if (rescued === "unreadable") {
      state.chat = { messages: [], storyId: activeStoryId };
      toast("⚠️ Conversation momentanément illisible : rien n'a été effacé. Reviens dans un instant.", 7000);
      return;
    }
    if (rescued) {
      state.chat = rescued;
      try { localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat)); } catch (_) {}
      toast("💾 Conversation récupérée depuis la copie de secours.", 5000);
      return;
    }
    // Inject greeting as first message, en conservant l'identité de l'histoire active.
    const greet = c.greeting || "Salut…";
    const greetChat = {
      messages: [{ role: "assistant", content: greet, ts: Date.now() }],
      storyId: activeStoryId,
      ...(localOnly ? { localOnly: true } : {}),
    };
    state.chat = greetChat;
    try {
      await api("/api/chat/" + encodeURIComponent(c.id), {
        method: "POST",
        body: JSON.stringify({ messages: greetChat.messages, init: true }),
      });
    } catch (_) {
      // Keep the local conversation available even when the server is offline.
    }
    localStorage.setItem("lea.chat." + c.id, JSON.stringify(greetChat));
  } else {
    // Les métadonnées permettent de retrouver et de réouvrir le bon fil après rechargement.
    state.chat.storyId = activeStoryId;
    if (localOnly) state.chat.localOnly = true;
    localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat));
  }
  offerKeptChat(c, activeStoryId);
}

/**
 * Conversation introuvable : fichier natif présent mais illisible → "unreadable" (ne rien écrire) ;
 * sinon la plus longue copie de secours de la même histoire (lea.storydata.<id>.<histoire> ou « Conversation récupérée »
 * plus récente), ou null s'il n'y en a pas.
 */
function rescueLostChat(id, storyId) {
  const key = "lea.chat." + id;
  if (typeof window.leaKvStored === "function" && window.leaKvStored(key)) {
    try { const again = JSON.parse(localStorage.getItem(key) || "null"); if (again && Array.isArray(again.messages) && again.messages.length) return Object.assign({}, again, { storyId }); } catch (_) {}
    // Fichier principal illisible ou abîmé : avant-dernière version, puis la plus longue version gardée
  }
  const stubbed = typeof window.leaKvStored === "function" && window.leaKvStored(key);
  const alt = bestAltChat(key, storyId);
  if (alt) return alt;
  let best = null;
  try {
    const raw = localStorage.getItem("lea.storydata." + id + "." + storyId);
    const d = raw ? JSON.parse(raw) : null;
    const chat = d && d.chat ? (typeof d.chat === "string" ? JSON.parse(d.chat) : d.chat) : null;
    if (chat && Array.isArray(chat.messages) && chat.messages.length > 1) best = chat;
  } catch (_) {}
  if (best) return Object.assign({}, best, { storyId, localOnly: true });
  // « Illisible » seulement si la lecture a échoué (fichier présent) ; un fichier absent sans aucune copie ne
  // reviendra jamais : on le dit, et on laisse recommencer au lieu de bloquer la conversation pour toujours.
  if (stubbed && !(window.__leaKvErr && window.__leaKvErr[key])) {
    setTimeout(() => { try { toast("⚠️ Cette conversation n'a pas pu être retrouvée (aucune copie). Elle repart du début.", 7000); } catch (_) {} }, 0);
    return null;
  }
  return stubbed ? "unreadable" : null;
}

/** Copie native de secours (« bak » puis « keep ») de la même histoire, avec des messages, ou null. */
function bestAltChat(key, storyId) {
  if (typeof window.leaKvAlt !== "function") return null;
  let best = null;
  for (const which of ["bak", "keep"]) {
    try {
      const d = JSON.parse(window.leaKvAlt(key, which) || "null");
      if (!d || !Array.isArray(d.messages) || d.messages.length < 2) continue;
      if (d.storyId && storyId && String(d.storyId) !== String(storyId)) continue;
      if (!best || d.messages.length > best.messages.length) best = d;
    } catch (_) {}
  }
  return best ? Object.assign({}, best, { storyId }) : null;
}

/**
 * Conversation bien plus courte que sa version gardée (même histoire) : elle a sans doute été réécrite à partir
 * d'une lecture ratée. On propose de la restaurer ; les messages récents sont conservés (fusion par date).
 */
function offerKeptChat(c, storyId) {
  try {
    const key = "lea.chat." + c.id;
    if (typeof window.leaKvAlt !== "function" || !state.chat || !Array.isArray(state.chat.messages)) return;
    const kept = JSON.parse(window.leaKvAlt(key, "keep") || "null");
    if (!kept || !Array.isArray(kept.messages)) return;
    if (kept.storyId && String(kept.storyId) !== String(storyId)) return;
    const cur = state.chat.messages;
    if (kept.messages.length < cur.length + 4) return;
    setTimeout(() => {
      if (!state.character || String(state.character.id) !== String(c.id)) return;
      if (!confirm("Une version plus longue de cette conversation a été retrouvée (" + kept.messages.length + " messages, contre " + cur.length + " affichés). La restaurer ? Les messages récents seront gardés.")) {
        window.leaKvDropKeep(key);
        return;
      }
      const merged = mergeChatMessageLists(kept.messages, state.chat.messages);
      state.chat = Object.assign({}, kept, state.chat, { messages: merged, storyId });
      try { localStorage.setItem(key, JSON.stringify(state.chat)); window.leaKvDropKeep(key); } catch (_) {}
      try { renderChat(); } catch (_) {}
      toast("💾 Conversation restaurée (" + merged.length + " messages).", 5000);
    }, 400);
  } catch (_) {}
}

function resolveCharacterForChat(id) {
  const sid = String(id || "");
  if (!sid) return null;
  // Recherche complète : cast + importés + Léa + personnage actif
  const found = (typeof findCharacterById === "function" ? findCharacterById(sid) : null)
    || (state.character && String(state.character.id) === sid ? state.character : null)
    || (state.leaCharacter && String(state.leaCharacter.id) === sid ? state.leaCharacter : null);
  if (found) return found;
  // Dernier recours : parcourir cast + importés
  const pools = [
    ...(Array.isArray(state.castCharacters) ? state.castCharacters : []),
    ...(Array.isArray(state.importedCharacters) ? state.importedCharacters : []),
  ];
  return pools.find((x) => x && String(x.id) === sid) || null;
}

function getChatStoryState(id) {
  try {
    const saved = JSON.parse(localStorage.getItem("lea.stories." + id) || "null");
    if (saved && Array.isArray(saved.list) && saved.list.length) {
      return { active: String(saved.active || saved.list[0].id || "s1"), list: saved.list };
    }
  } catch (_) {}
  return { active: "s1", list: [{ id: "s1", title: "Histoire 1" }] };
}

function readSavedChats() {
  const entries = [];
  const addEntry = (id, storyId, chat, archived) => {
    if (!id || !chat || !Array.isArray(chat.messages) || !chat.messages.length) return;
    const sid = String(storyId || "s1");
    const latest = chat.messages.reduce((max, message) => {
      const ts = Number(message && message.ts) || Date.parse(message && message.ts) || 0;
      return Math.max(max, ts);
    }, 0);
    const character = resolveCharacterForChat(id) || { id, name: id };
    const stories = getChatStoryState(id);
    const storyIndex = stories.list.findIndex((item) => String(item && item.id) === sid);
    const story = storyIndex >= 0 ? stories.list[storyIndex] : null;
    const storyTitle = String((story && story.title) || (archived ? "Histoire archivée" : "Histoire en cours"));
    const existing = entries.find((entry) => entry.id === String(id) && entry.storyId === sid);
    if (existing) {
      // Même identifiant d'histoire présent à la fois dans le stockage actif et une archive :
      // fusionner les messages au lieu de masquer l'archive derrière le premier exemplaire.
      existing.messages = typeof mergeChatMessageLists === "function"
        ? mergeChatMessageLists(existing.messages, chat.messages)
        : existing.messages.concat(chat.messages);
      existing.latest = existing.messages.reduce((max, message) => {
        const ts = Number(message && message.ts) || Date.parse(message && message.ts) || 0;
        return Math.max(max, ts);
      }, 0);
      existing.archived = existing.archived || !!archived;
      if (archived && existing.storyTitle === "Histoire en cours") existing.storyTitle = storyTitle;
      return;
    }
    entries.push({ id: String(id), storyId: sid, storyTitle, character, messages: chat.messages, latest, archived: !!archived });
  };

  // Conversations actives : lea.chat.<personnage>
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key || !key.startsWith("lea.chat.")) continue;
    const id = key.slice("lea.chat.".length);
    try {
      const chat = JSON.parse(localStorage.getItem(key) || "{}");
      addEntry(id, getChatStoryState(id).active, chat, false);
    } catch (_) {}
  }

  // Histoires précédentes : lea.storydata.<personnage>.<histoire>
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const prefix = "lea.storydata.";
    if (!key || !key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const separator = rest.lastIndexOf(".");
    if (separator <= 0 || separator === rest.length - 1) continue;
    const id = rest.slice(0, separator);
    const storyId = rest.slice(separator + 1);
    try {
      const archived = JSON.parse(localStorage.getItem(key) || "null");
      if (!archived || !archived.chat) continue;
      const chat = typeof archived.chat === "string" ? JSON.parse(archived.chat) : archived.chat;
      addEntry(id, storyId, chat, true);
    } catch (_) {}
  }

  const currentId = state.character && String(state.character.id);
  if (currentId && state.chat && Array.isArray(state.chat.messages) && state.chat.messages.length) {
    const activeStory = getChatStoryState(currentId).active;
    addEntry(currentId, activeStory, state.chat, false);
  }
  return entries.sort((a, b) => b.latest - a.latest);
}
function renderChatHistory() {
  const root = $("chat-history-list");
  if (!root) return;
  const entries = readSavedChats();
  if (!entries.length) {
    root.innerHTML = '<p class="chat-history-empty">Les conversations apparaîtront ici après le premier message.</p>';
    return;
  }
  root.innerHTML = entries.map((entry) => {
    const character = entry.character || resolveCharacterForChat(entry.id) || {};
    const displayName = String(character.name || character.title || entry.id || "?").trim();
    const last = entry.messages[entry.messages.length - 1] || {};
    const preview = String(last.content || "").replace(/\s+/g, " ").trim().slice(0, 90);
    const activeStory = getChatStoryState(entry.id).active;
    const active = state.character && String(state.character.id) === entry.id && String(activeStory) === String(entry.storyId);
    const stamp = entry.latest ? new Date(entry.latest).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "";
    const coverRaw = character.cover || (Array.isArray(character.gallery) && character.gallery[0]) || "";
    const image = resolveImgSrc(coverRaw);
    const avatarHtml = image
      ? `<img class="chat-history-photo" src="${escapeHtml(image)}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling&&(this.nextElementSibling.style.display='grid')" />`
        + `<span class="chat-history-avatar" style="display:none">💬</span>`
      : '<span class="chat-history-avatar">💬</span>';
    return `<div class="chat-history-row">
      <button type="button" class="chat-history-item${active ? " is-active" : ""}" data-chat-id="${escapeHtml(entry.id)}" data-story-id="${escapeHtml(entry.storyId)}" data-chat-archived="${entry.archived ? "1" : "0"}">
        ${avatarHtml}
        <span class="chat-history-copy"><strong>${escapeHtml(displayName)}</strong><small>${escapeHtml(entry.storyTitle)} · ${escapeHtml(stamp)}</small><span>${escapeHtml(preview)}</span></span>
      </button>
      <button type="button" class="chat-history-delete" data-delete-chat="${escapeHtml(entry.id)}" data-delete-story="${escapeHtml(entry.storyId)}" title="Supprimer cette conversation">🗑️</button>
    </div>`;
  }).join("");
  root.querySelectorAll("[data-chat-id]").forEach((button) => {
    button.onclick = () => { try { openHistoryChat(button); } catch (e) {
      // Une conversation qui ne s'ouvrait pas restait muette : on affiche l'erreur et on ouvre quand même le chat
      try { toast("⚠️ Ouverture : " + String((e && e.message) || e).slice(0, 140), 6000); } catch (_) {}
      try { state.chatListMode = false; showView("chat"); } catch (_) {}
    } };
  });
  function openHistoryChat(button) {
    {
      const id = button.dataset.chatId;
      const storyId = button.dataset.storyId || "s1";
      const selected = resolveCharacterForChat(id) || findCharacterById(id);
      if (!selected) {
        // Conversation orpheline (personnage retiré) : ouvrir quand même avec un stub.
        state.character = { id, name: id, age: 18, title: "", appearance: "", gallery: [], cover: "" };
      } else {
        state.character = selected;
      }
      // Charger d'abord l'histoire active de ce personnage : switchStory doit l'archiver
      // sans jamais écraser la conversation du personnage précédemment affiché.
      try { state.chat = JSON.parse(localStorage.getItem("lea.chat." + id) || '{"messages":[]}'); }
      catch (_) { state.chat = { messages: [] }; }
      state.editMode = false;
      state.chatListMode = false;
      localStorage.setItem("lea.activeCharacterId", id);
      const storyState = getChatStoryState(id);
      const archived = button.dataset.chatArchived === "1";
      if ((String(storyState.active) !== String(storyId) || archived) && typeof switchStory === "function") {
        switchStory(state.character, storyId);
        if (state.view !== "chat") showView("chat");
        return;
      }
      showView("chat");
    }
  }
  root.querySelectorAll("[data-delete-chat]").forEach((button) => {
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = button.dataset.deleteChat;
      const storyId = button.dataset.deleteStory || "s1";
      if (!id) return;
      if (!confirm("Supprimer cette conversation ?")) return;
      try { window.LeaConv && window.LeaConv.removeAllFor(String(id), String(storyId)); } catch (_) {}
      const activeStory = getChatStoryState(id).active;
      if (String(storyId) !== String(activeStory)) {
        // Mettre à jour l'index avant de supprimer l'archive : un échec de stockage
        // ne doit jamais faire disparaître une conversation encore récupérable.
        try {
          const stories = getChatStoryState(id);
          const updated = {
            active: stories.active,
            list: stories.list.filter((item) => String(item && item.id) !== String(storyId)),
          };
          localStorage.setItem("lea.stories." + id, JSON.stringify(updated));
          const verified = JSON.parse(localStorage.getItem("lea.stories." + id) || "null");
          if (!verified || verified.list.some((item) => String(item && item.id) === String(storyId))) {
            throw new Error("index non vérifié");
          }
          localStorage.removeItem("lea.storydata." + id + "." + storyId);
        } catch (_) {
          if (typeof toast === "function") toast("Suppression annulée : l'archive est conservée car le stockage n'a pas confirmé l'opération.", 5000);
          else alert("Suppression annulée : l'archive est conservée.");
          return;
        }
      } else {
        try { localStorage.removeItem("lea.chat." + id); } catch (_) {}
        try { localStorage.removeItem("lea.memory." + id); localStorage.removeItem("lea.memory." + id + ".etat"); } catch (_) {}
        if (state.character && String(state.character.id) === String(id)) state.chat = { messages: [] };
      }
      renderChatHistory();
    };
  });
}

function renderChat() {
  const c = state.character;
  const root = $("view-chat");
  if (!c || !root) return;
  if (state.chatListMode) {
    root.innerHTML = `
      <section class="chat-history-panel chat-history-picker">
        <h2>Conversations <span>plus récente en premier</span></h2>
        <div class="chat-history-list" id="chat-history-list"></div>
      </section>`;
    renderChatHistory();
    return;
  }
  const cover = c.cover || (c.gallery && c.gallery[0]) || "";
  const coverSrc = resolveImgSrc(cover);
  root.innerHTML = `
    <div class="chat-wrap">
      <div class="chat-header chat-header--compact">
        <button type="button" class="chat-back-icon" id="chat-back" title="Conversations">←</button>
        <button type="button" class="chat-header-avatar" id="chat-open-profile" title="Voir le profil" style="--hue:${avatarHue(c.id)}">
          ${coverSrc ? `<img src="${escapeHtml(coverSrc)}" alt="" onerror="this.remove()" />` : ""}
          <span class="chat-header-initials" aria-hidden="true">${escapeHtml(initials(c.name))}</span>
        </button>
        <div class="info" id="chat-open-profile-info" role="button" tabindex="0" title="Voir le profil">
           <strong>${escapeHtml(c.name)}</strong>
           <small>${(() => { const b = window.leaBond ? window.leaBond(String(c.id)) : null; return b ? `<span class="bond-pill" data-x="bond-info" title="Affinité : touche pour les détails">💞 ${escapeHtml(b.label)} · ${b.score}</span> ` : ""; })()}${c.age ? escapeHtml(String(c.age)) + " ans" : ""} · ${escapeHtml(c.title || "")}</small>
        </div>
        <button type="button" class="icon-btn" data-x="surprise" title="Surprends-moi" aria-label="Surprends-moi">🎲</button>
        <button type="button" class="icon-btn" data-x="stories" title="Histoires, voix, mains libres" aria-label="Histoires">📚</button>
        <button type="button" class="icon-btn" id="chat-photo" title="Image de la scène" aria-label="Image de la scène">📷</button>
        <button type="button" class="icon-btn" data-x="scene-tools" title="Outils de scène" aria-label="Outils de scène">🎬</button>
        <button type="button" class="icon-btn" id="chat-reset" title="Nouvelle conversation" aria-label="Nouvelle conversation">↺</button>
        <button type="button" class="icon-btn hidden" id="chat-delete" title="Supprimer la conversation">🗑️</button>
      </div>
      <div class="chat-update hidden" id="chat-update">📖 ${escapeHtml(String(c.name || "").split(/\s+/)[0])} a un nouveau scénario. <button type="button" id="chat-update-btn">↺ Recommencer</button></div>
      <div class="chat-msgs" id="chat-msgs"></div>
      <div class="typing hidden" id="chat-typing"></div>
      <div class="chat-suggest" id="chat-suggest"></div>
      <div class="chat-bg-panel" id="chat-bg-panel">
        <div class="chat-bg-sliders">
          <label>Transparence bulles <input type="range" id="chat-bubble-opacity" min="25" max="100" value="88" /></label>
          <label>Visibilité fond <input type="range" id="chat-bg-opacity" min="5" max="90" value="35" /></label>
        </div>
        <div class="chat-bg-grid" id="chat-bg-grid"></div>
        <button type="button" class="chat-bg-btn" id="chat-bg-clear">Aucun fond</button>
      </div>
      <div class="chat-input-row">
        <button type="button" class="chat-mic" data-x="dictate" title="Dicter" aria-label="Dicter">🎤</button>
        <textarea id="chat-input" rows="1" placeholder="Écris…  *geste*  (ressenti)"></textarea>
        <button type="button" class="send" id="chat-send">➤</button>
      </div>
    </div>
  `;
  // Fiche « Intro » à la première ouverture d'une histoire (une fois par personnage)
  try {
    const cid = String(c.id || "");
    const fresh = !(state.chat && Array.isArray(state.chat.messages) && state.chat.messages.some((m) => m && m.role === "user"));
    if (cid && fresh && window.leaOpenIntro && !localStorage.getItem("lea.introSeen." + cid)) { localStorage.setItem("lea.introSeen." + cid, "1"); setTimeout(() => window.leaOpenIntro(c, true), 350); }
  } catch (_) {}
  paintMessages();
  applyChatAppearance();
  setupChatBackgroundUi();
  (function hideTyping() {
    const t = $("chat-typing");
    if (t && !state.sending) {
      t.classList.remove("is-on");
      t.classList.add("hidden");
      t.style.display = "none";
      t.textContent = "";
    }
  })();
  ensureChatStarted().then(() => {
    // Conversation pas encore commencée (seulement l'ancien accueil) : on met l'accueil à jour
    try {
      const ms = state.chat && state.chat.messages;
      if (ms && ms.length === 1 && ms[0].role === "assistant" && c.greeting && ms[0].content !== c.greeting && !ms[0].spont && !ms[0].image) {
        ms[0].content = c.greeting;
        localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat));
      }
    } catch (_) {}
    paintMessages();
    renderChatHistory();
    const first = (state.chat.messages || [])[0];
    const outdated = first && first.role === "assistant" && c.greeting && first.content !== c.greeting && state.chat.messages.length > 1;
    if ($("chat-update")) $("chat-update").classList.toggle("hidden", !outdated);
    applyChatAppearance();
    const t = $("chat-typing");
    if (t && !state.sending) {
      t.classList.remove("is-on");
      t.classList.add("hidden");
      t.style.display = "none";
    }
  });

  const input = $("chat-input");
  if (input) {
    try {
      const draft = localStorage.getItem("lea.chatDraft." + c.id) || "";
      if (draft && !state.sending) {
        input.value = draft;
        input.style.height = "auto";
        input.style.height = Math.min(120, input.scrollHeight) + "px";
      }
    } catch (_) {}
    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
      try {
        const v = input.value || "";
        if (v.trim()) localStorage.setItem("lea.chatDraft." + c.id, v);
        else localStorage.removeItem("lea.chatDraft." + c.id);
      } catch (_) {}
    });
  }
  $("chat-send") && ($("chat-send").onclick = sendMessage);
    $("chat-back") && ($("chat-back").onclick = () => {
    state.chatListMode = true;
    renderChat();
  });
  input && input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  const openProfile = () => {
    state.editMode = false;
    showView("profile");
  };
  $("chat-open-profile") && ($("chat-open-profile").onclick = openProfile);
  setTimeout(() => { try { if (typeof refreshBondPill === "function") refreshBondPill(c); } catch (_) {} }, 700);
  $("chat-open-profile-info") && ($("chat-open-profile-info").onclick = (e) => { if (e && e.target && e.target.closest(".bond-pill")) return; openProfile(); });
  const resetChat = async () => {
       if (!confirm("Recommencer la conversation avec " + c.name + " depuis le début ? L’ancienne conversation, ses souvenirs (mémoire) et l’intimité seront effacés.")) return;
    const oldStory = state.chat && state.chat.storyId;
    // Effacement demandé : retiré aussi du registre des conversations (sinon gardé comme « copie »)
    try { window.LeaConv && window.LeaConv.removeAllFor(String(c.id), String(oldStory || window.LeaConv.activeStory(String(c.id)))); } catch (_) {}
    state.chat = { messages: [] };
       localStorage.removeItem("lea.chat." + c.id);
    // Tout ce qui appartient à l'ancienne conversation part avec elle : avant, la mémoire (résumé, moments, scène…)
    // restait et le personnage parlait de baisers qui n'avaient jamais eu lieu dans la nouvelle ; les copies de
    // secours (.bak / .keep, copie de l'histoire) pouvaient aussi faire « récupérer » l'ancienne.
    try {
      const id = String(c.id), drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || "";
        if (k === "lea.memory." + id || k.startsWith("lea.memory." + id + ".") || k.startsWith("lea.memory." + id + ":")) drop.push(k);
      }
      ["lea.direction.", "lea.spont.", "lea.npcs.", "lea.absenceShown.", "lea.chatDraft."].forEach((p) => drop.push(p + id));
      drop.forEach((k) => { try { localStorage.removeItem(k); } catch (_) {} });
      if (window.leaResetBond) window.leaResetBond(id, true);
      if (window.leaKvDropKeep) window.leaKvDropKeep("lea.chat." + id);
      try { window.LeaAndroid && window.LeaAndroid.kvDelete && window.LeaAndroid.kvDelete("lea.chat." + id); } catch (_) {}
      if (oldStory) {
        const sk = "lea.storydata." + id + "." + oldStory;
        const d = JSON.parse(localStorage.getItem(sk) || "null");
        if (d && typeof d === "object") { delete d.chat; delete d.memory; delete d.bond; localStorage.setItem(sk, JSON.stringify(d)); }
      }
    } catch (_) {}
    try {
         await api(activeChatPath(), { method: "DELETE" });
    } catch (_) {}
    await ensureChatStarted();
    if ($("chat-update")) $("chat-update").classList.add("hidden");
    paintMessages();
    renderChatHistory();
  };
  $("chat-reset") && ($("chat-reset").onclick = resetChat);
  $("chat-photo") && ($("chat-photo").onclick = () => (typeof scenePhotoChooser === "function" ? scenePhotoChooser(c) : generateSceneImage(c)));
  try { updateImgQueueBadge(); } catch (_) {}
  $("chat-update-btn") && ($("chat-update-btn").onclick = resetChat);
  $("chat-delete") && ($("chat-delete").onclick = async () => {
    if (!confirm("Supprimer définitivement la conversation avec " + c.name + " ?")) return;
    try { window.LeaConv && window.LeaConv.removeAllFor(String(c.id), String((state.chat && state.chat.storyId) || window.LeaConv.activeStory(String(c.id)))); } catch (_) {}
    state.chat = { messages: [] };
    try { localStorage.removeItem("lea.chat." + c.id); } catch (_) {}
    try { localStorage.removeItem("lea.memory." + c.id); localStorage.removeItem("lea.memory." + c.id + ".etat"); } catch (_) {}
    try { await api(activeChatPath(), { method: "DELETE" }); } catch (_) {}
    state.chatListMode = true;
    renderChat();
  });
}

/**
 * Photo de profil sur les bulles. L'adresse de l'image est posée une seule fois, sur la conversation : une image de galerie pèse
 * plusieurs mégaoctets et ne doit pas être recopiée dans chaque bulle. À deux, chacune a sa moitié de la photo (gauche, droite) ;
 * si elles sont inversées sur l'image, un appui sur la pastille les échange.
 */
function bubbleFace(box, c) {
  let src = ""; try { src = c ? resolveImgSrc(c.cover || (c.gallery && c.gallery[0]) || "") : ""; } catch (_) {}
  if (src) box.style.setProperty("--ava", 'url("' + String(src).replace(/["\\\n]/g, encodeURIComponent) + '")'); else box.style.removeProperty("--ava");
  let swap = false; try { swap = !!(c && localStorage.getItem("lea.faces." + c.id) === "1"); } catch (_) {}
  box.classList.toggle("has-ava", !!src); box.classList.toggle("ava-swap", swap);
  if (!box.dataset.faces) { box.dataset.faces = "1"; box.addEventListener("click", (e) => {
    const d = e.target && e.target.closest ? e.target.closest(".cast-dot") : null, k = state.character; if (!d || !k || !box.classList.contains("has-ava") || !Array.isArray(k.duo)) return;
    const on = !box.classList.contains("ava-swap"); box.classList.toggle("ava-swap", on); try { if (on) localStorage.setItem("lea.faces." + k.id, "1"); else localStorage.removeItem("lea.faces." + k.id); } catch (_) {} toast("Visages échangés sur les bulles.");
  }); }
}

function paintMessages() {
  const box = $("chat-msgs");
  if (!box) return;
  bubbleFace(box, state.character);
  const msgs = (state.chat && state.chat.messages) || [];
  // Longues conversations (200+ messages) : tout re-dessiner à chaque message figeait l'appli. On affiche les 50
  // derniers ; « messages précédents » en ajoute 50 de plus. La conversation entière reste enregistrée.
  const chatKey = String((state.character && state.character.id) || "") + "|" + String((state.chat && state.chat.id) || "");
  if (state.paintFor !== chatKey) { state.paintFor = chatKey; state.paintLimit = 50; }
  const limit = Math.max(50, Number(state.paintLimit) || 50);
  const hidden = Math.max(0, msgs.length - limit);
  const shown = hidden ? msgs.slice(hidden) : msgs;
  box.innerHTML = (hidden ? `<div class="chat-regen-row"><button type="button" class="chat-regen" id="chat-more">⬆ ${hidden} message${hidden > 1 ? "s" : ""} précédent${hidden > 1 ? "s" : ""}</button></div>` : "") + shown
    .map((m) => {
      const who = m.role === "user" ? "me" : "them";
      const img = m.image ? `<div class="bubble-image" data-key="${escapeHtml(String(m.image))}"><img src="${escapeHtml(resolveImgSrc(m.image))}" alt="scène" loading="lazy" /></div>` : "";
      let text = "";
      try {
        text = !m.content
          ? ""
          : who === "them"
            ? formatMessageHtml(m.content, { bubbleTurns: true })
            : `<div class="bubble ${who}">${formatMessageHtml(m.content)}</div>`;
      } catch (_) {
        // Un message mal formé ne doit pas empêcher l'ouverture de toute la conversation
        text = `<div class="bubble ${who}">${escapeHtml(String(m.content || ""))}</div>`;
      }
      const ts = Number(m.ts) || 0;
      const alts = who === "them" && Array.isArray(m.alts) && m.alts.length > 1
        ? `<button type="button" class="msg-speak" data-x="alt-prev" data-ts="${ts}" aria-label="Version précédente">‹</button><span class="msg-alt-n">${(Number(m.altIndex) || 0) + 1}/${m.alts.length}</span><button type="button" class="msg-speak" data-x="alt-next" data-ts="${ts}" aria-label="Version suivante">›</button>` : "";
      const edit = who === "me" ? `<button type="button" class="msg-speak" data-x="msg-edit" data-ts="${ts}" aria-label="Modifier">✏️</button>` : "";
      const del = m.content ? `<button type="button" class="msg-speak" data-x="msg-del" data-ts="${ts}" aria-label="Supprimer">🗑</button>` : "";
      const say = who === "them" && m.content ? `<button type="button" class="msg-speak" data-x="speak" data-ts="${ts}" aria-label="Écouter">🔊</button>` : "";
      const speak = m.content ? `<span class="msg-tools${who === "me" ? " is-me" : ""}">${alts}${say}${edit}${del}</span>` : "";
      const spont = m.spont ? (m.voice
        ? `<div class="msg-spont">🎙️ Note vocale <button type="button" class="msg-speak" data-x="speak" data-ts="${Number(m.ts) || 0}">▶ Écouter</button></div>`
        : '<div class="msg-spont">💌 Message spontané</div>') : "";
      const pending = m.image || !m.spont || !(m.photoPending || m.photoFailed) ? "" : m.photoFailed
        ? `<div class="msg-spont">📷 Sa photo n’a pas pu se faire${m.photoRefused ? "" : ` <button type="button" class="msg-speak" data-x="spont-photo" data-ev="${escapeHtml(String(m.spontId || ""))}">↻ Réessayer</button>`}</div>`
        : '<div class="msg-spont">📷 Sa photo arrive…</div>';
      return `<div class="msg-wrap" data-ts="${Number(m.ts) || 0}">${spont + img + text + pending + speak}</div>`;
    })
    .join("");
  const last = msgs[msgs.length - 1];
  if (last && last.role === "assistant" && msgs.length > 1 && !state.sending) {
    box.insertAdjacentHTML("beforeend", '<div class="chat-regen-row"><button type="button" class="chat-regen" id="chat-regen">↻ Autre réponse</button></div>');
    const rb = $("chat-regen");
    if (rb) rb.onclick = () => sendMessage({ regenerate: true });
    // Selfie qui suit la scène : proposé quand sa tenue ou le lieu change
    try {
      const mem = loadRoleplayMemory();
      const sig = String(mem.wardrobe || "").slice(0, 160) + "|" + String(mem.scene || "").slice(0, 160);
      const k = "lea.sceneSig." + (state.character && state.character.id);
      const prev = localStorage.getItem(k);
      if (prev === null) localStorage.setItem(k, sig);
      else if (sig.length > 2 && sig !== prev && msgs.length > 3) {
        localStorage.setItem(k, sig);
        const first = String((state.character && state.character.name) || "Elle").split(" ")[0];
        box.insertAdjacentHTML("beforeend", `<div class="chat-regen-row"><button type="button" class="chat-regen selfie-offer" data-x="selfie-offer">📸 ${escapeHtml(first)} t’envoie un selfie de la scène ?</button></div>`);
      }
    } catch (_) {}
  }
  const more = $("chat-more");
  if (more) more.onclick = () => {
    const h0 = box.scrollHeight;
    state.paintLimit = limit + 50;
    state.keepScroll = true;
    paintMessages();
    box.scrollTop = box.scrollHeight - h0; // reste sur le même message
  };
  if (!state.keepScroll) box.scrollTop = box.scrollHeight;
  state.keepScroll = false;
  renderSuggestions();
  // Affichage progressif de la nouvelle réponse (mise en forme conservée)
  if (state.revealTs && last && Number(last.ts) === state.revealTs) {
    const wrap = box.querySelector('.msg-wrap[data-ts="' + state.revealTs + '"]');
    state.revealTs = 0;
    if (wrap) revealText(wrap, box);
  }
}

function revealText(el, scroller) {
  const nodes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const texts = nodes.map((n) => n.nodeValue);
  const total = texts.reduce((a, t) => a + t.length, 0);
  if (!total) return;
  nodes.forEach((n) => { n.nodeValue = ""; });
  const step = Math.max(3, Math.ceil(total / 40)); // ~0,7 s quelle que soit la longueur
  let shown = 0;
  const tick = () => {
    shown = Math.min(total, shown + step);
    let left = shown;
    for (let i = 0; i < nodes.length; i++) {
      const t = texts[i];
      nodes[i].nodeValue = left >= t.length ? t : t.slice(0, Math.max(0, left));
      left -= t.length;
    }
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
    if (shown < total) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** 3 propositions de photo de profil, puis choix (les autres peuvent être supprimées). */
async function generatePortraitChoices(c) {
  if (state.portraitRunning) return;
  const charId = String(c.id);
  const savedImageEngine = localStorage.getItem("lea.imgEngine") || "";
  const provider = ($("gen-provider") && $("gen-provider").value) || (savedImageEngine === "mnn" ? "mnn" : (resolveHordeApiKey() ? "horde" : "cloudflare"));
  const st = Object.assign({}, loadSettings() || {});
  const key = resolveHordeApiKey();
  if (key) st.hordeApiKey = key;
  const status = $("portrait-status");
  const btn = $("gen-portraits");
  state.portraitRunning = true;
  if (btn) btn.disabled = true;
  const made = [];
  const outfits = ["decontracte", "soiree", "bureau"];
  // Pour le moteur local, conserver les références existantes : SD.cpp les utilise comme image de départ img2img.
  // Les autres moteurs gardent le comportement historique de création d’un nouveau visage sans référence.
  const base = provider === "mnn" ? Object.assign({}, c) : Object.assign({}, c, { cover: "", gallery: [] });
  const bodyFor = (i) => ({
    character: Object.assign(promptCharacterPayload(base, provider), { adultConfirmed: true }),
    settings: st, extra: "", outfit: outfits[i], place: "", faceFix: provider === "mnn", seedVariant: i + 1, kind: "portrait",
  });
  // AI Horde : les 3 propositions partent tout de suite dans la file Android (continue écran verrouillé).
  const queued = [];
  if (provider === "horde") {
    for (let i = 0; i < 3; i++) {
      try { queued.push(await hordeEnqueue(bodyFor(i))); } catch (e) { queued.push({ enqueueError: e }); }
    }
  }
  for (let i = 0; i < 3; i++) {
    if (status) status.textContent = "⏳ Proposition " + (i + 1) + "/3…" + (provider === "horde" ? " " + BG_HINT : "");
    try {
      if (queued[i] && queued[i].enqueueError) throw queued[i].enqueueError;
      const res = provider === "horde" ? await hordeAwait(queued[i]) : await api(provider === "mnn" ? "/api/image/mnn" : provider === "nvidia" ? "/api/image/nvidia" : "/api/image/cloudflare", {
        method: "POST",
        body: JSON.stringify(bodyFor(i)),
      });
      if (!res || !res.image) throw new Error((res && res.error) || "Pas d'image");
      const stored = persistGeneratedImage(charId, res.image);
      persistImageToCharacter(charId, stored, c, { noAutoCover: true });
      made.push(stored);
    } catch (e) {
      if (status) status.textContent = "✗ " + String(e.message || e).slice(0, 120);
    }
  }
  state.portraitRunning = false;
  if (btn) btn.disabled = false;
  if (!made.length) return;
  if (status) status.textContent = "";
  openPortraitPicker(charId, made);
}

function openPortraitPicker(charId, images) {
  const old = $("portrait-picker");
  if (old) old.remove();
  const wrap = document.createElement("div");
  wrap.id = "portrait-picker";
  wrap.className = "picker";
  wrap.innerHTML = `
    <div class="picker-card">
      <h2>Choisis son visage</h2>
      <p class="hint">Touche l’image à garder comme photo de profil.</p>
      <div class="picker-grid">${images.map((src, i) => `<button type="button" class="picker-item" data-i="${i}"><img src="${escapeHtml(resolveImgSrc(src))}" alt="Proposition ${i + 1}" /></button>`).join("")}</div>
      <label class="hint gen-check"><input type="checkbox" id="picker-clean" checked /> Supprimer les autres propositions</label>
      <button type="button" class="btn btn-secondary" id="picker-cancel">Plus tard</button>
    </div>`;
  document.body.appendChild(wrap);
  $("picker-cancel").onclick = () => wrap.remove();
  wrap.querySelectorAll(".picker-item").forEach((b) => {
    b.onclick = () => {
      const chosen = images[Number(b.dataset.i)];
      const clean = $("picker-clean") && $("picker-clean").checked;
      const target = (state.castCharacters || []).find((x) => String(x.id) === charId) ||
        (state.importedCharacters || []).find((x) => String(x.id) === charId) || state.character;
      let gallery = Array.isArray(target.gallery) ? target.gallery.slice() : [];
      if (clean) {
        images.forEach((src) => {
          if (src === chosen) return;
          gallery = gallery.filter((g) => g !== src);
          if (String(src).indexOf("gallery:") === 0 && window.LeaAndroid && window.LeaAndroid.deleteGalleryImage) {
            try { window.LeaAndroid.deleteGalleryImage(src); } catch (_) {}
          }
        });
      }
      const next = Object.assign({}, target, { cover: chosen, gallery });
      if (state.character && String(state.character.id) === charId) persistActiveCharacter(next);
      else saveCastOverride(next);
      wrap.remove();
      if (state.view === "profile") renderProfile();
    };
  });
}

/** Image de la scène en cours : ajoutée à la file (chaque appui = une image en plus). */
function generateSceneImage(c) { try { if (window.leaTaskDone) window.leaTaskDone("photo", c && c.id); } catch (_) {} enqueueImageJob("scene", c); }

/** Génère l'image de la scène d'un personnage (appelée par la file) : tenue et lieu tirés de SA conversation. */
async function runSceneImageJob(c) {
  const charId = String(c.id);
  const mem = loadRoleplayMemoryFor(charId);
  // Sans les bulles d'image ni les légendes « t'envoie une photo » (sinon l'image décrit le dernier selfie)
  const chatMsgs = window.leaSceneMessages ? window.leaSceneMessages(chatMessagesFor(charId)) : chatMessagesFor(charId);
  const st = Object.assign({}, loadSettings() || {});
  const key = resolveHordeApiKey();
  if (key) st.hordeApiKey = key;
  const typing = $("chat-typing");
  if (typing) { typing.classList.remove("hidden"); typing.textContent = "📷 Image de la scène en cours… " + BG_HINT; }
  try {
    // Tenue et lieu actuels lus dans la conversation par le modèle de dialogue (repli : dictionnaire)
    let desc = null;
    const allowNude = !!(window.leaRealNudityOk && window.leaRealNudityOk(c));
    try { desc = window.leaSceneDescribe ? await window.leaSceneDescribe(mem, chatMsgs, Object.assign({}, st, { allowNude, charId })) : null; } catch (_) { desc = null; }
    // Repli sans modèle de texte : baiser / étreinte des derniers messages (avant : photo seule, bras levés contre un mur)
    const lastTxt2 = chatMsgs.slice(-2).map((m) => m.content || "").join(" ");
    const fbPose = !desc && window.leaPoseEnFromText ? window.leaPoseEnFromText(lastTxt2) : "";
    const res = await api("/api/image/horde", {
      method: "POST",
      body: JSON.stringify({
        character: Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true }),
        settings: st, extra: "", outfit: "", place: "",
        outfitEn: (desc && desc.outfitEn) || "", placeEn: (desc && desc.placeEn) || "",
        // Ce qu'elle fait, son expression et la lumière de la scène (lus dans la conversation) ; sinon pose par mots-clés
        poseEn: (desc && desc.poseEn) || fbPose || "", moodEn: (desc && desc.moodEn) || "", lightEn: (desc && desc.lightEn) || "",
        intensity: (desc && desc.intensity) || 0, pov: !desc || desc.pov !== false, nude: !!(allowNude && desc && desc.nude), nudeOutfit: (allowNude && desc && desc.nudeOutfit) || "",
        pose: ((desc && desc.poseEn) || fbPose) ? "" : (window.leaPoseFromText && window.leaPoseFromText(lastTxt2)) || "",
        outfitText: mem.wardrobe || "", placeText: mem.scene || "", faceFix: true, kind: "scene",
      }),
    });
    if (!res || !res.image) throw new Error((res && res.error) || "Pas d'image renvoyée");
    const stored = persistGeneratedImage(charId, res.image);
    // Fiche « Scène comprise » : ce que la photo a retenu de la conversation
    try {
      if (window.leaSaveImgMeta) window.leaSaveImgMeta(stored, {
        provider: ((typeof imgMeta === "function" && imgMeta(stored)) || {}).provider || "",
        scene: desc ? { src: "IA (photo réaliste)" + (desc.nude ? " · nudité" : ""), action: desc.poseEn || "", outfit: desc.nude ? (desc.nudeOutfit || "nude") : (desc.outfitEn || ""), place: desc.placeEn || "",
          extra: [desc.moodEn, desc.lightEn].filter(Boolean).join(", "), nsfw: !!desc.nude, withMan: desc.pov !== false }
          : { src: "repli (IA indisponible) — mots-clés", action: fbPose, outfit: mem.wardrobe || "", place: mem.scene || "", extra: "", nsfw: false, withMan: true },
        msgs: chatMsgs.slice(-2).map((m) => (m.role === "user" ? "Toi : " : "Elle : ") + String(m.content || "").slice(0, 300)).join("\n"),
        // Le modèle Cloudflare qui a répondu (la fiche arrive en texte : il n'était jamais affiché)
        model: ((typeof imgMeta === "function" && imgMeta(stored)) || {}).model || (() => { try { return (typeof res.meta === "string" ? JSON.parse(res.meta) : res.meta || {}).model || ""; } catch (_) { return ""; } })(),
      });
    } catch (_) {}
    persistImageToCharacter(charId, stored, c);
    // Ajoutée à la bonne conversation, même si tu as changé de personnage entre-temps
    appendSceneImageToChat(charId, stored);
  } catch (e) {
    if (typing) typing.textContent = "✗ " + String(e.message || e).slice(0, 140);
    setTimeout(() => { if (typing && !state.sending) typing.classList.add("hidden"); }, 4000);
  } finally {
    if (typing && typing.textContent.indexOf("✗") !== 0 && !state.sending) typing.classList.add("hidden");
  }
}

/* ——— File d'attente des images de scène (📷 photo et 🎨 manga) ———
 * Chaque appui ajoute une demande ; elles passent l'une après l'autre. La file est enregistrée : une génération
 * coupée par une mise à jour ou un arrêt forcé est relancée au redémarrage (3 essais max, 12 h max). */
const IMG_QUEUE_KEY = "lea.imgQueue";
function imgQueueLoad() { try { const q = JSON.parse(localStorage.getItem(IMG_QUEUE_KEY) || "[]"); return Array.isArray(q) ? q : []; } catch (_) { return []; } }
function imgQueueSave(q) { try { localStorage.setItem(IMG_QUEUE_KEY, JSON.stringify(q.slice(-20))); } catch (_) {} }
function enqueueImageJob(type, c) {
  if (!c || c.id == null) return;
  const q = imgQueueLoad();
  q.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type, charId: String(c.id), ts: Date.now(), tries: 0 });
  imgQueueSave(q);
  if (q.length > 1) toast((type === "manga" ? "🎨" : "📷") + " Ajoutée à la file d'attente (" + q.length + " image" + (q.length > 1 ? "s" : "") + ")", 3500);
  updateImgQueueBadge();
  pumpImageQueue();
}
let imgQueueBusy = false;
async function pumpImageQueue() {
  if (imgQueueBusy) return;
  imgQueueBusy = true;
  try {
    for (;;) {
      const q = imgQueueLoad().filter((j) => j && Date.now() - Number(j.ts || 0) < 12 * 3600e3 && Number(j.tries || 0) < 3);
      imgQueueSave(q);
      const job = q[0];
      if (!job) break;
      job.tries = Number(job.tries || 0) + 1; // compté avant : un arrêt en plein travail compte comme un essai
      imgQueueSave(q);
      updateImgQueueBadge();
      const c = findCharacterById(job.charId) || resolveCharacterForChat(job.charId);
      try {
        if (c) { if (job.type === "manga") await runMangaSceneJob(c); else await runSceneImageJob(c); }
      } catch (_) {}
      imgQueueSave(imgQueueLoad().filter((j) => j.id !== job.id));
    }
  } finally {
    imgQueueBusy = false;
    updateImgQueueBadge();
  }
}
function updateImgQueueBadge() {
  const b = $("chat-photo");
  if (!b) return;
  const n = imgQueueLoad().length;
  b.textContent = n ? "📷" + n : "📷";
  b.title = n ? n + " image(s) en cours ou en file d'attente" : "Image de la scène";
}
/** Mémoire et messages d'un personnage donné (pas forcément celui affiché : la file tourne en arrière-plan). */
/** Journal de l'histoire (onglet Mémoire) : une ligne par échange, la plus récente en haut. */
function journalHtml() {
  try {
    const id = String((state.character && state.character.id) || "lea");
    const msgs = chatMessagesFor(id), l = window.leaLong ? window.leaLong.journal(msgs) : [];
    if (!l.length) return "";
    const ch = window.leaLong.chapters(id, msgs);
    return `<details class="set-adv"><summary>📖 Journal de l’histoire · ${l.length} échange${l.length > 1 ? "s" : ""}</summary>
      <p class="hint">Toute la conversation, gardée sur ton téléphone. Elle le relit avant chaque réponse, avec les anciens passages dont tu reparles.</p>
      ${ch.map((c, i) => `<p class="hint"><strong>Chapitre ${i + 1}</strong> ${escapeHtml(c.t)}</p>`).join("")}
      <ol class="journal-list" reversed>${l.slice().reverse().slice(0, 300).map((x) => `<li>${escapeHtml(x.t)}</li>`).join("")}</ol></details>`;
  } catch (_) { return ""; }
}
function loadRoleplayMemoryFor(charId) {
  if (state.character && String(state.character.id) === String(charId)) return loadRoleplayMemory();
  try {
    const raw = JSON.parse(localStorage.getItem("lea.memory." + charId) || "{}");
    const pick = (k) => (typeof raw[k] === "string" ? raw[k] : "");
    return { scene: pick("scene"), wardrobe: pick("wardrobe"), clothesLocation: pick("clothesLocation"), relationship: pick("relationship"), intimacy: pick("intimacy"), promises: pick("promises"), facts: pick("facts") };
  } catch (_) { return { scene: "", wardrobe: "" }; }
}
function chatMessagesFor(charId) {
  if (state.character && String(state.character.id) === String(charId) && state.chat) return state.chat.messages || [];
  try { const saved = JSON.parse(localStorage.getItem("lea.chat." + charId) || "{}"); return Array.isArray(saved.messages) ? saved.messages : []; } catch (_) { return []; }
}

// Réponses suggérées : un tap remplit le champ (modifiable avant envoi).
const CHAT_SUGGESTIONS = {
  start: ["*Je souris* Qu’est-ce qui t’amène ?", "Entre, ne reste pas là.", "*Je la regarde, amusé* Tu es sûre de toi ?",
    "Assieds-toi, je t’écoute.", "*Je hausse un sourcil* Vraiment ?", "Tu veux boire quelque chose ?"],
  flow: ["*Je me rapproche doucement*", "Dis-m’en plus.", "(Je ne m’attendais pas à ça…)", "*Je ris* Tu es impossible.",
    "Et maintenant, on fait quoi ?", "*Je pose ma main sur la sienne*", "Tu veux rester encore un peu ?", "*Je recule d’un pas* Attends…",
    "Pourquoi tu me regardes comme ça ?", "*Je baisse la voix* Personne ne le saura."],
};
function renderSuggestions() {
  const box = $("chat-suggest");
  if (!box) return;
  const msgs = (state.chat && state.chat.messages) || [];
  if (state.sending || !msgs.length || msgs[msgs.length - 1].role !== "assistant") { box.innerHTML = ""; return; }
  const lastMsg = msgs[msgs.length - 1];
  const pool = msgs.length <= 1 ? CHAT_SUGGESTIONS.start : CHAT_SUGGESTIONS.flow;
  const seed = msgs.length * 7 + String((state.character && state.character.id) || "").length;
  // Suggestions écrites par le personnage pour CETTE scène ; sinon la liste générique
  const picks = Array.isArray(lastMsg.suggest) && lastMsg.suggest.length ? lastMsg.suggest.slice(0, 3) : [];
  for (let i = 0; picks.length < 3 && i < pool.length * 2; i++) {
    const p = pool[(seed + i * 7) % pool.length];
    if (picks.indexOf(p) < 0) picks.push(p);
  }
  box.innerHTML = picks.map((p) => `<button type="button" class="chat-suggest-chip">${escapeHtml(p)}</button>`).join("");
  box.querySelectorAll(".chat-suggest-chip").forEach((b) => {
    b.onclick = () => {
      const input = $("chat-input");
      if (!input) return;
      input.value = b.textContent;
      state.suggUsed = b.textContent;
      input.focus();
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    };
  });
}

// Carnet écrit après la réponse (native-api.js) : résumé et suggestions rejoignent le message affiché
window.addEventListener("lea:carnet", (ev) => {
  const d = (ev && ev.detail) || {};
  try {
    if (!state.character || String(state.character.id) !== String(d.charId) || !state.chat || !window.leaMoteur) return;
    const l = state.chat.messages || []; let m = null;
    for (let i = l.length - 1; i >= 0 && !m; i--) if (l[i] && l[i].role === "assistant" && window.leaMoteur.mark(l[i].content) === d.mark) m = l[i];
    if (!m) return;
    if (d.resume && window.leaLong) window.leaLong.tag(m, d.resume);
    if (Array.isArray(d.suggest) && d.suggest.length) m.suggest = d.suggest;
    try { localStorage.setItem("lea.chat." + state.character.id, JSON.stringify(state.chat)); } catch (_) {}
    if (!state.sending) renderSuggestions();
  } catch (_) {}
});

async function sendMessage(opts) {
  if (state.sending) return;
  const regenerate = !!(opts && opts.regenerate);
  const surprise = !!(opts && opts.surprise);
  const input = $("chat-input");
  let text = "";
  state.chat.messages = state.chat.messages || [];
  if (surprise) {
    // Rebondissement : aucun message du joueur, le personnage prend l'initiative
    if (!state.chat.messages.length) return;
  } else if (regenerate) {
    // Retirer la dernière réponse et redemander à partir du dernier message utilisateur
    const msgs = state.chat.messages;
    // Les réponses remplacées restent consultables (‹ 1/3 ›) au lieu d'être perdues
    state.regenAlts = [];
    while (msgs.length && msgs[msgs.length - 1].role === "assistant" && msgs.length > 1) {
      const old = msgs.pop();
      const vers = Array.isArray(old.alts) && old.alts.length ? old.alts : [old.content];
      state.regenAlts = vers.concat(state.regenAlts);
    }
    const lastUser = msgs[msgs.length - 1];
    if (!lastUser || lastUser.role !== "user") { paintMessages(); return; }
    text = lastUser.content;
  } else {
    text = (input && input.value || "").trim();
    if (!text) return;
    // Tâches du jour : premier message, réplique suggérée
    try { if (window.leaTaskDone) { window.leaTaskDone("msg"); if (state.suggUsed && text === String(state.suggUsed).trim()) window.leaTaskDone("sugg"); } } catch (_) {}
    state.suggUsed = "";
    input.value = "";
    input.style.height = "auto";
    state.chat.messages.push({ role: "user", content: text, ts: Date.now() });
  }
  try { localStorage.setItem("lea.chat." + state.character.id, JSON.stringify(state.chat)); } catch (_) {}
  try { localStorage.removeItem("lea.chatDraft." + state.character.id); } catch (_) {}
  paintMessages();
  state.sending = true;
  const replyChar = state.character;
  // La réponse appartient à CETTE conversation, même si tu passes sur une autre pendant qu'elle écrit
  // (avant : elle était ajoutée à la conversation ouverte au moment où elle arrivait → mélange)
  const convId = String(replyChar && replyChar.id);
  const sentMessages = state.chat.messages.slice();
  const roleplayMemory = loadRoleplayMemory();
  const hasLocalRoleplayMemory = Number(roleplayMemory.updatedAt) > 0 ||
    Object.entries(roleplayMemory).some(([key, value]) => key !== "updatedAt" && typeof value === "string" && value.trim());
  const isHere = () => !!(state.character && String(state.character.id) === convId);
  const convChat = () => {
    if (isHere() && state.chat) { state.chat.messages = state.chat.messages || []; return state.chat; }
    try { const c = JSON.parse(localStorage.getItem("lea.chat." + convId) || '{"messages":[]}'); c.messages = Array.isArray(c.messages) ? c.messages : []; return c; }
    catch (_) { return { messages: [] }; }
  };
  const saveConv = (c) => { try { localStorage.setItem("lea.chat." + convId, JSON.stringify(c)); } catch (_) {} };
  bgBegin("💬 " + String((replyChar && replyChar.name) || "Ton personnage").split(/\s+/)[0] + " écrit…");
  const typing = $("chat-typing");
  if (typing) {
    const who = (state.character && state.character.name) ? state.character.name : "Personnage";
    typing.textContent = who + " écrit…";
    typing.classList.add("is-on");
    typing.classList.remove("hidden");
    typing.style.display = "block";
  }
  try {
    const res = await api(activeChatPath(), {
      method: "POST",
      body: JSON.stringify({
        message: text,
        messages: sentMessages,
        character: promptCharacterPayload(replyChar),
        settings: loadSettings(),
        memory: hasLocalRoleplayMemory ? roleplayMemory : null,
        surprise,
      }),
    });
    let reply = (res && (res.reply || res.content || res.message)) || (res && res.messages && res.messages.slice(-1)[0]?.content);
    const conv = convChat();
    if (reply) {
      reply = stripLeaMemory(reply);
      const replyTs = Date.now();
      const lastSrv = res && Array.isArray(res.messages) ? res.messages[res.messages.length - 1] : null;
      const am = { role: "assistant", content: reply, ts: replyTs };
      if (regenerate && Array.isArray(state.regenAlts) && state.regenAlts.length) {
        am.alts = state.regenAlts.slice(-7).concat([reply]);
        am.altIndex = am.alts.length - 1;
      }
      if (lastSrv && Array.isArray(lastSrv.suggest)) am.suggest = lastSrv.suggest;
      if (lastSrv && lastSrv.resume && window.leaLong) window.leaLong.tag(am, lastSrv.resume);
      conv.messages.push(am);
      if (isHere()) state.revealTs = replyTs;
      replyArrived(replyChar, reply);
    } else if (res && Array.isArray(res.messages)) {
      conv.messages = res.messages.map((m) =>
        m && m.role === "assistant" ? Object.assign({}, m, { content: stripLeaMemory(m.content) }) : m
      );
    } else {
      conv.messages.push({
        role: "assistant",
        content: "(Je… je sais pas quoi dire.)\n*elle joue avec une mèche mouillée*\nTu peux répéter… ?",
        ts: Date.now(),
      });
    }
    saveConv(conv);
  } catch (e) {
    const conv = convChat();
    conv.messages.push({
      role: "assistant",
      content: "Je n'arrive pas à répondre pour le moment. Notre conversation est conservée ; tu peux réessayer avec « Autre réponse » dans un instant.",
      ts: Date.now(),
    });
    saveConv(conv);
    // La raison (quota du jour, clés invalides, réseau…) : avant, seul ce message générique s'affichait
    try { toast("⚠️ " + String((e && e.message) || "Aucun moteur de dialogue n'a répondu").slice(0, 240), 9000); } catch (_) {}
  }
  bgEnd();
  state.sending = false;
  if (typing) {
    typing.classList.remove("is-on");
    typing.classList.add("hidden");
    typing.style.display = "none";
    typing.textContent = "";
  }
  if (isHere()) paintMessages();
  renderChatHistory();
}




function setupChatBackgroundUi() {
  const c = state.character;
  if (!c) return;
  const panel = $("chat-bg-panel");
  const grid = $("chat-bg-grid");
  const toggle = $("chat-bg-toggle");
  const clearBtn = $("chat-bg-clear");
  const bubbleRange = $("chat-bubble-opacity");
  const bgRange = $("chat-bg-opacity");
  const prefs = loadChatUiPrefs();
  const current = loadChatBg(c.id) || {};

  if (bubbleRange) bubbleRange.value = String(Math.round(prefs.bubbleOpacity * 100));
  if (bgRange) bgRange.value = String(Math.round(prefs.bgOpacity * 100));

  if (grid) {
    const imgs = [];
    if (c.cover) imgs.push(c.cover);
    (Array.isArray(c.gallery) ? c.gallery : []).forEach((g) => {
      if (g && imgs.indexOf(g) < 0) imgs.push(g);
    });
    grid.innerHTML = imgs.slice(0, 150).map((src, i) => {
      const resolved = resolveImgSrc(src);
      const active = current.src && (current.src === src || current.src === resolved);
      return `<button type="button" class="${active ? "is-active" : ""}" data-bg-src="${escapeHtml(src)}" title="Fond ${i + 1}">
        ${resolved ? `<img src="${escapeHtml(resolved)}" alt="" loading="lazy" />` : "🖼️"}
      </button>`;
    }).join("") || "<span class='hint'>Aucune image dans la galerie</span>";

    grid.querySelectorAll("button[data-bg-src]").forEach((btn) => {
      btn.onclick = () => {
        const src = btn.getAttribute("data-bg-src");
        saveChatBg(c.id, { src: src });
        grid.querySelectorAll("button").forEach((b) => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        applyChatAppearance();
      };
    });
  }

  if (toggle) {
    toggle.onclick = () => {
      if (panel) panel.classList.toggle("open");
    };
  }
  if (clearBtn) {
    clearBtn.onclick = () => {
      saveChatBg(c.id, {});
      if (grid) grid.querySelectorAll("button").forEach((b) => b.classList.remove("is-active"));
      applyChatAppearance();
    };
  }
  const onSlide = () => {
    const next = {
      bubbleOpacity: bubbleRange ? Number(bubbleRange.value) / 100 : 0.88,
      bgOpacity: bgRange ? Number(bgRange.value) / 100 : 0.35,
    };
    saveChatUiPrefs(next);
    applyChatAppearance();
  };
  if (bubbleRange) bubbleRange.oninput = onSlide;
  if (bgRange) bgRange.oninput = onSlide;
}


async function generateProfileImage() {
  if (state.genRunning) {
    setGenBanner("⏳ Une génération est déjà en cours…", "");
    return;
  }
  const c = state.character;
  if (!c) return;
  const declaredAge = c.age == null || c.age === "" ? null : Number(c.age);
  if (Number.isInteger(declaredAge) && declaredAge < 18) {
    setGenBanner("La génération est désactivée pour un personnage dont l’âge renseigné est inférieur à 18 ans.", "bad");
    return;
  }
  const confirmedAdult = Number.isInteger(declaredAge) && declaredAge >= 18;
  if (!confirmedAdult && (!Number.isInteger(Number(c.estimatedAge)) || Number(c.estimatedAge) < 18 ||
      !$("gen-adult-confirm")?.checked)) {
    setGenBanner("Confirme que le personnage est majeur; une estimation visuelle ne prouve pas son âge.", "bad");
    return;
  }
  const st = Object.assign({}, loadSettings() || {});
  const hordeKey = resolveHordeApiKey();
  if (hordeKey) st.hordeApiKey = hordeKey;
  // Ne pas forcer 0000000000 ici : generateHordeImage gère anonyme + message clair
  const extra = ($("gen-extra") && $("gen-extra").value.trim()) || "";
  const selectedProvider = $("gen-provider")?.value || localStorage.getItem("lea.imgEngine") || "cloudflare";
  const provider = selectedProvider === "horde" || selectedProvider === "mnn" || selectedProvider === "nvidia" ? selectedProvider : "cloudflare";
  const btn = $("btn-gen-img");
  if (btn) { btn.disabled = true; btn.textContent = "⏳ Génération…"; }
  state.genRunning = true;
  const startMsg = provider === "horde"
    ? (hordeKey ? "⏳ Horde… file en cours" : "⏳ Horde anonyme… file en cours")
    : provider === "mnn" ? "📱 Génération locale SD.cpp img2img…"
    : provider === "nvidia" ? "⏳ NVIDIA FLUX…"
    : "⏳ Cloudflare…";
  setGenBanner(startMsg, "");
  const statusEl = $("gen-status");
  if (statusEl) {
    statusEl.innerHTML = '<span class="status-pill busy">' + escapeHtml(startMsg) + "</span>";
  }
  await new Promise((r) => setTimeout(r, 30));
  // Job détaché : survit au changement d'onglet
  const jobChar = Object.assign({}, c);
  const session = !!state.genSession;
  const total = session ? Math.max(3, Math.min(4, Number(state.genCount) || 4)) : Math.max(1, Math.min(4, Number(state.genCount) || 1));
  // Séance photo : une tenue et un lieu tirés une fois, des poses différentes, la même graine (même corps)
  // Cloudflare : séance et goûts retenus sans lingerie ni gros plan, que son filtre refuse (un choix explicite reste envoyé tel quel)
  const cfSage = provider === "cloudflare", sage = (k, v) => cfSage && (k === "outfit" ? /^(?:lingerie|nuit|plage)$/ : /^(?:bretelle|decollete|penchee|fesses|cambree)$/).test(String(v || "")) ? "" : v;
  const SESSION_POSES = (cfSage ? ["selfie", "assise", "mur", "miroir"] : ["bretelle", "decollete", "penchee", "fesses", "assise", "mur", "lit", "miroir", "cambree"]).sort(() => Math.random() - 0.5);
  const sessionSeed = 1 + Math.floor(Math.random() * 8);
  const SESSION_OUTFITS = cfSage ? ["soiree", "bureau", "decontracte"] : ["lingerie", "nuit", "soiree"];
  if (typeof recordTaste === "function") recordTaste({ outfit: state.genOutfit, pose: state.genPose, place: state.genPlace }, 1);
  const outfitChoice = state.genOutfit || (provider !== "nvidia" && typeof tastePick === "function" && sage("outfit", tastePick("outfit"))) || (session ? SESSION_OUTFITS[Math.floor(Math.random() * SESSION_OUTFITS.length)] : "");
  const placeChoice = state.genPlace || (typeof tastePick === "function" && tastePick("place")) || (session ? "chambre" : "");
  // Goûts retenus : jamais un gros plan sans choix explicite, ni une tenue ou pose que NVIDIA refuse
  const tasteFit = (k) => { const v = typeof tastePick === "function" ? tastePick(k) : ""; return provider === "nvidia" || (k === "pose" && /^(?:decollete|fesses)$/.test(v)) ? "" : sage(k, v); };
  const poseChoice = state.genPose || (!session && tasteFit("pose")) || "";
  const sessionOutfitEn = session && window.leaChoiceText ? window.leaChoiceText("outfit", outfitChoice) : "";
  const sessionPlaceEn = session && window.leaChoiceText ? window.leaChoiceText("place", placeChoice) : "";
  const adultOk = confirmedAdult || $("gen-adult-confirm")?.checked === true;
  const genBody = (n) => ({
    character: Object.assign(promptCharacterPayload(jobChar, provider === "mnn" ? "horde" : provider), { adultConfirmed: adultOk }),
    settings: st,
    extra,
    outfit: outfitChoice,
    place: placeChoice,
    pose: session ? (poseChoice && n === 0 ? poseChoice : SESSION_POSES[(n || 0) % SESSION_POSES.length]) : poseChoice,
    outfitEn: session ? sessionOutfitEn : "",
    placeEn: session ? sessionPlaceEn : "",
    faceFix: state.genFaceFix !== false,
    kind: "profile",
    // Graine variable (parmi 8) : une série ou « Refaire » ne donne pas deux fois la même image
    seedVariant: session ? sessionSeed : 1 + Math.floor(Math.random() * 8), // 8 graines par personnage : variété sans perdre la cohérence
  });
  (async () => {
   let done = 0, failed = 0, lastError = "";
   // AI Horde : toutes les images partent dans la file Android, qui continue écran verrouillé.
   const queued = [];
   if (provider === "horde") {
     for (let n = 0; n < total; n++) {
       try { queued.push(await hordeEnqueue(genBody(n))); } catch (e) { queued.push({ enqueueError: e }); }
     }
     setGenBanner("⏳ " + (total > 1 ? total + " images en file. " : "Image en file. ") + BG_HINT, "");
   }
   for (let n = 0; n < total; n++) {
    if (total > 1) setGenBanner("⏳ Image " + (n + 1) + "/" + total + "…" + (provider === "horde" ? " " + BG_HINT : ""), "");
    try {
      if (queued[n] && queued[n].enqueueError) throw queued[n].enqueueError;
      let res = null;
      try {
        res = provider === "horde" ? await hordeAwait(queued[n]) : await api(provider === "mnn" ? "/api/image/mnn" : provider === "nvidia" ? "/api/image/nvidia" : "/api/image/cloudflare", {
          method: "POST",
          body: JSON.stringify(genBody(n)),
        });
      } catch (cfErr) {
        // Clés Cloudflare refusées ou quota du jour épuisé : AI Horde prend le relais, comme annoncé dans les Réglages.
        // Une image refusée par un filtre n'est jamais renvoyée ailleurs.
        const why = String((cfErr && cfErr.message) || cfErr);
        if (provider !== "cloudflare" || /filtre|3030|flagged/i.test(why) || !/401|403|429|quota|Configure Cloudflare/i.test(why)) throw cfErr;
        setGenBanner("⏳ " + imageErrorText(why, 200) + " → AI Horde prend le relais. " + BG_HINT, "");
        try { res = await hordeAwait(await hordeEnqueue(Object.assign(genBody(n), { noCf: true }))); }
        catch (hErr) { throw new Error(String((hErr && hErr.message) || hErr) + " | " + why); }
      }
      if (!res || !res.image) throw new Error((res && res.error) || "Pas d'image renvoyée");
      const dataUrl = res.image;
      const targetId = String(jobChar.id || "lea");
      const stored = persistGeneratedImage(targetId, dataUrl);
      const next = persistImageToCharacter(targetId, stored, jobChar);
      jobChar.gallery = next.gallery; jobChar.cover = next.cover;
      done++;
      const via = res.engine === "mnn_opencl" ? " · MNN local (GPU OpenCL)" + (res.faceFixed ? " · visage de référence appliqué" : " · visage non corrigé")
        : res.engine === "mnn_cpu" ? " · MNN local (CPU)" + (res.faceFixed ? " · visage de référence appliqué" : " · visage non corrigé")
        : res.fallbackFrom === "horde" ? " (Horde saturé → Cloudflare, moins NSFW — réessaie plus tard)"
        : res.fallbackFrom === "nvidia" ? " · ⚠ NVIDIA indisponible (" + String(res.nvidiaError || "").slice(0, 700) + ") → Cloudflare"
        : res.engine === "nvidia" ? " via NVIDIA " + String(res.model || "").split("/").pop()
        : (res.engine === "horde" ? " via Horde" + (res.faceFixed ? " · visage fidèle" : res.facePending ? " · son visage est affiné en arrière-plan" : "") : res.engine === "cloudflare" ? " via Cloudflare " + String((imgMeta(stored) || {}).model || "") : "");
      setGenBanner("✓ " + done + (total > 1 ? "/" + total : "") + " image" + (done > 1 ? "s" : "") + " ajoutée" + (done > 1 ? "s" : "") + " au profil de " + String(next.name || "la personne choisie") + via, "ok");
      if (state.view === "profile" && state.character && String(state.character.id) === targetId) {
        try { renderProfile(); } catch (_) {}
      }
    } catch (e) {
      failed++;
      lastError = String(e.message || e);
    }
   }
    state.genRunning = false;
    if (failed) {
      setGenBanner((done ? "✓ " + done + " ok, " : "") + "✗ " + failed + " échec(s) : " + imageErrorText(lastError, 300), done ? "" : "bad");
      const status = $("gen-status");
      if (status) status.innerHTML = '<span class="status-pill bad">✗ ' + escapeHtml(imageErrorText(lastError, 400)) + "</span>";
    }
    if (state.view === "profile") { try { renderProfile(); } catch (_) {} }
    const b = $("btn-gen-img");
    if (b) { b.disabled = false; b.textContent = "✨ Générer (physique fidèle)"; }
  })();
}

// ---------- Photos de profil en série ----------
function missingPhotoCharacters() {
  return (state.castCharacters || []).filter((c) => c && String(c.id) !== "lea" &&
    Number(c.age) >= 18 && !c.cover && !(Array.isArray(c.gallery) && c.gallery.length));
}
function batchSectionHtml() {
  const b = state.batch || {};
  const missing = missingPhotoCharacters().length;
  const hasKey = !!resolveHordeApiKey();
  return `
    <h2>📸 Photos de profil manquantes</h2>
    <p class="hint">${missing} personnage(s) sans photo. Une image en pied par personnage, fidèle à sa fiche physique, devient sa photo de profil. ${hasKey ? "" : "Sans clé AI Horde, les demandes passent en dernier : ajoute ta clé plus bas."} Avec AI Horde, la série continue même téléphone verrouillé ou appli fermée en arrière-plan, avec une notification par image.</p>
    ${b.running ? `
      <div class="batch-progress"><div class="batch-bar" style="width:${b.total ? Math.round((b.done + b.failed) / b.total * 100) : 0}%"></div></div>
      <p class="hint">${b.done + b.failed}/${b.total} — ✓ ${b.done} · ✗ ${b.failed}${b.current ? " · en cours : " + escapeHtml(b.current) : ""}</p>
      <button type="button" class="btn btn-secondary" id="batch-stop">⏹ Arrêter après l’image en cours</button>
    ` : `
      <div class="gen-row">
        <select class="dsc-sort" id="batch-engine"><option value="horde"${hasKey ? " selected" : ""}>AI Horde</option><option value="cloudflare"${hasKey ? "" : " selected"}>Cloudflare</option></select>
        <select class="dsc-sort" id="batch-count">${[5, 10, 25, 50].map((n) => `<option value="${n}">${n} personnages</option>`).join("")}<option value="0">Tous (${missing})</option></select>
      </div>
      <button type="button" class="btn btn-primary" id="batch-start" style="margin-top:10px"${missing ? "" : " disabled"}>📸 Générer les photos manquantes</button>
      ${b.total ? `<p class="hint">Dernière série : ✓ ${b.done} · ✗ ${b.failed}${b.lastError ? " — " + escapeHtml(imageErrorText(b.lastError, 160)) : ""}</p>` : ""}
    `}`;
}
function refreshBatchUi() {
  const el = $("batch-section");
  if (!el) return;
  el.innerHTML = batchSectionHtml();
  if ($("batch-start")) $("batch-start").onclick = () => {
    const engine = $("batch-engine") ? $("batch-engine").value : "horde";
    const count = Number($("batch-count") ? $("batch-count").value : 10);
    runPhotoBatch(engine, count);
  };
  if ($("batch-stop")) $("batch-stop").onclick = () => { if (state.batch) state.batch.stop = true; hordeCancelQueued(); $("batch-stop").disabled = true; };
}
async function runPhotoBatch(engine, count) {
  if (state.batch && state.batch.running) return;
  let list = missingPhotoCharacters();
  if (count > 0) list = list.slice(0, count);
  const st = Object.assign({}, loadSettings() || {});
  const key = resolveHordeApiKey();
  if (key) st.hordeApiKey = key;
  state.batch = { running: true, stop: false, total: list.length, done: 0, failed: 0, current: "", lastError: "" };
  refreshBatchUi();
  const batchBody = (c) => ({ character: Object.assign(promptCharacterPayload(c, engine), { adultConfirmed: true }), settings: st, extra: "", outfit: "", place: "", kind: "profile" });
  // AI Horde : toute la série part dans la file Android (continue écran verrouillé, notification par image).
  const queued = new Map();
  if (engine === "horde") {
    for (const c of list) {
      state.batch.current = "mise en file de " + (c.name || c.id);
      refreshBatchUi();
      try { queued.set(c, await hordeEnqueue(batchBody(c))); } catch (e) { queued.set(c, { enqueueError: e }); }
    }
  }
  for (const c of list) {
    if (state.batch.stop && !queued.size) break;
    state.batch.current = c.name || c.id;
    refreshBatchUi();
    try {
      const q = queued.get(c);
      if (q && q.enqueueError) throw q.enqueueError;
      const res = engine === "horde" ? await hordeAwait(q) : await api("/api/image/cloudflare", {
        method: "POST",
        body: JSON.stringify(batchBody(c)),
      });
      if (!res || !res.image) throw new Error((res && res.error) || "Pas d'image renvoyée");
      const stored = persistGeneratedImage(String(c.id), res.image);
      persistImageToCharacter(String(c.id), stored, c);
      state.batch.done++;
    } catch (e) {
      const msg = String(e.message || e);
      if (/Retirée de la file/.test(msg)) { state.batch.total--; continue; }
      state.batch.failed++;
      state.batch.lastError = msg;
    }
    refreshBatchUi();
  }
  state.batch.running = false;
  state.batch.current = "";
  refreshBatchUi();
  if (state.view === "discover") renderDiscover();
}

function bgGenerationHint() {
  const A = window.LeaAndroid;
  if (!A || typeof A.hordePipelineStart !== "function") return "";
  let notif = true;
  try { notif = A.notificationsAllowed ? !!A.notificationsAllowed() : true; } catch (_) {}
  let battery = true;
  try { battery = A.batteryUnrestricted ? !!A.batteryUnrestricted() : true; } catch (_) {}
  return `<div class="section">
      <h2>🔔 Génération en arrière-plan</h2>
      <p class="hint">Les images AI Horde continuent écran verrouillé ou appli en arrière-plan. Une notification suit la file, puis montre l’image terminée ; touche-la pour ouvrir le personnage.</p>
      <p class="hint">${notif ? "✓ Notifications autorisées." : "<strong>✗ Notifications bloquées :</strong> autorise-les pour Léa Studio dans les réglages Android (Applications › Léa Studio › Notifications). La génération continue quand même."}</p>
      <p class="hint">${battery ? "✓ Batterie : Léa Studio n’est pas restreinte en arrière-plan." : "<strong>⚠ Batterie optimisée :</strong> Android peut ralentir ou couper la génération écran verrouillé."}</p>
      ${battery ? "" : '<button type="button" class="btn btn-secondary" id="bg-battery">🔋 Autoriser en arrière-plan</button>'}
      <p class="hint">Sur Xiaomi, Samsung, Huawei, Oppo… mets aussi Léa Studio sur « Aucune restriction » (Batterie) et active le démarrage automatique si l’option existe.${resolveHordeApiKey() ? "" : " <strong>Sans clé AI Horde</strong>, tes demandes passent en dernier : la clé est gratuite (aihorde.net)."}</p>
    </div>`;
}

function renderSettings() {
  const root = $("view-settings");
  const s = loadSettings();
  // Conversations commencées avant : l'onglet Mémoire reprend tout de suite l'état suivi
  try { if (state.character && state.character.id && window.leaMirrorEtat) window.leaMirrorEtat(state.character.id); } catch (_) {}
  const memory = loadRoleplayMemory();
  const origin = (state.character && state.character.scenario) ||
    "Léa est surprise par un orage, vient frapper à la porte et est la meilleure amie de ta fille.";
  const tab = state.settingsTab || "general";
  const hasCf = !!(s.cfKeys || s.cfToken);
  const hasHorde = !!resolveHordeApiKey();
  const statusChip = (ok, label, detail) =>
    `<div class="set-stat${ok ? " is-ok" : ""}"><span class="set-stat-dot"></span><div><strong>${label}</strong><span>${detail}</span></div></div>`;
  const statusCards = (v) => {
    const gc = String(v.geminiKeys || v.GEMINI_API_KEYS || "").split(/\n+/).filter((x) => x.trim()).length;
    const eng = { gemini: "Gemini", openai: "OpenAI", groq: "Groq" }[v.chatEngine || "gemini"] || "Gemini";
    const horde = !!(v.hordeApiKey || resolveHordeApiKey());
    const cf = !!(v.cfKeys || v.cfToken);
    return statusChip(gc > 0 || !!v.openaiKeys || !!v.groqKeys, "Dialogue", gc ? eng + " · " + gc + " clé" + (gc > 1 ? "s" : "") : (v.openaiKeys || v.groqKeys ? eng : "Ajoute une clé")) +
      statusChip(horde || cf, "Images", [horde ? "Horde ✓" : "Horde anonyme", cf ? "Cloudflare ✓" : ""].filter(Boolean).join(" · ")) +
      statusChip(!!v.userName, "Toi", v.userName ? escapeHtml(v.userName) : "Non renseigné");
  };
  const P = (name, html) => `<div class="set-panel${tab === name ? " is-active" : ""}" data-panel="${name}">${html}</div>`;
  const secret = (id, value, placeholder, rows) => `
    <div class="set-secret">
      <textarea class="edit-area set-masked" id="${id}" rows="${rows || 2}" placeholder="${placeholder}" autocomplete="off" spellcheck="false">${escapeHtml(value || "")}</textarea>
      <button type="button" class="set-eye" data-target="${id}" aria-label="Afficher / masquer">👁</button>
    </div>`;
  const activeName = (state.character && state.character.name) || "le personnage actif";

  root.innerHTML = `
    <div class="set-status" id="set-status-cards">${statusCards(s)}</div>
    <div class="prof-tabs set-tabs" role="tablist">
      ${[["general", "Général"], ["profil", "Mon profil"], ["ia", "Clés IA"], ["images", "Images"], ["realisme", "Réalisme"], ["memoire", "Mémoire"], ["donnees", "Données"]]
        .map(([k, l]) => `<button type="button" role="tab" class="prof-tab${tab === k ? " is-active" : ""}" data-tab="${k}">${l}</button>`).join("")}
    </div>

    ${P("profil", window.leaProfil ? window.leaProfil.html(s) : "")}
    ${P("realisme", window.leaRealism ? window.leaRealism.html() : "")}
    ${P("general", `
      ${typeof privacyHtml === "function" ? privacyHtml() : ""}
      <button type="button" class="section pf-link" id="pf-open"><span>👤</span><span><strong>Mon profil</strong><small>${escapeHtml(s.userName || "Prénom, âge, physique, situation…")}</small></span><span aria-hidden="true">›</span></button>
      <div class="section">
        <h2>✍️ Écriture</h2>
        <div class="settings-block">
          <label>Modèle NVIDIA</label>
          <div class="set-seg" id="set-nvmodel-seg" data-key="nvModel">
            ${[["super", "Super 120B"], ["ultra", "Ultra 550B"]].map(([k, l]) => `<button type="button" class="set-seg-btn${(s.nvModel || "super") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
          </div>
          <p class="hint">Celui qui écrit d'abord ; l'autre prend le relais s'il ne répond pas.</p>
        </div>
        <div class="settings-block">
          <label>Relire la scène avant de répondre</label>
          <div class="set-seg" id="set-nvthink-seg" data-key="nvReflexion">
            ${[["auto", "✨ Auto"], ["low", "🧠 Toujours"], ["off", "⚡ Jamais"]].map(([k, l]) => `<button type="button" class="set-seg-btn${(s.nvReflexion || (s.nvThink === "low" ? "low" : "auto")) === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
          </div>
          <p class="hint">Avant chaque réponse, le modèle note pour lui où en est la scène : ce que tu viens de faire, qui est où, ce qui change maintenant. « Auto » : une note de quelques mots, environ une seconde. « Toujours » : une longue relecture, plusieurs secondes de plus. « Jamais » : il répond directement, avec plus de risques d'incohérence.</p>
        </div>
      </div>
      <div class="section">
        <h2>🎨 Affichage</h2>
        <label class="hint">Thème</label>
        <div class="set-seg" id="ui-theme-seg">
          ${[["dark", "🌙 Sombre"], ["light", "☀️ Clair"]].map(([k, l]) => `<button type="button" class="set-seg-btn${loadUiPrefs().theme === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
        </div>
        <label class="hint" style="margin-top:10px;display:block">Taille du texte dans le chat</label>
        <div class="set-seg" id="ui-size-seg">
          ${[["s", "A−"], ["m", "A"], ["l", "A+"], ["xl", "A++"]].map(([k, l]) => `<button type="button" class="set-seg-btn${loadUiPrefs().size === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
        </div>
      </div>
      <div class="section">
        <h2>💬 Moteur de dialogue</h2>
        <div class="set-seg" id="set-model-seg">
          ${[["gemini", "Gemini"], ["openai", "OpenAI"], ["groq", "Groq"]].map(([k, l]) =>
            `<button type="button" class="set-seg-btn${(s.chatEngine || "gemini") === k ? " is-on" : ""}" data-value="${k}">${l}</button>`).join("")}
        </div>
        <select class="hidden" id="set-model">
          ${["gemini", "openai", "groq"].map((k) => `<option value="${k}"${(s.chatEngine || "gemini") === k ? " selected" : ""}>${k}</option>`).join("")}
        </select>
        <p class="hint">Les clés se règlent dans l’onglet « Clés IA ».</p>
      </div>
    `)}

    ${P("ia", `
      ${typeof llmTraceHtml === "function" ? llmTraceHtml() : ""}
      <div class="section">
        <h2>🔑 Clés de dialogue</h2>
        <p class="hint">Une clé par ligne. En cas de quota dépassé (429), l’app passe automatiquement à la clé suivante. Les clés restent sur cet appareil.</p>
        <div class="settings-block"><label for="set-gemini">Gemini</label>${secret("set-gemini", s.geminiKeys || s.GEMINI_API_KEYS || "", "AIza… ou aq…", 3)}</div>
        <div class="settings-block"><label for="set-openai">OpenAI <span class="hint">(optionnel)</span></label>${secret("set-openai", s.openaiKeys, "sk-…")}</div>
        <div class="settings-block"><label for="set-groq">Groq <span class="hint">(optionnel)</span></label>${secret("set-groq", s.groqKeys, "gsk_…")}</div>
        <div class="settings-block"><label for="set-nvidia">NVIDIA <span class="hint">(optionnel, test)</span></label>${secret("set-nvidia", s.nvidiaKeys, "nvapi-…")}
          <p class="hint">Clé gratuite sur build.nvidia.com (connexion, puis « Generate API Key » sur la page d'un modèle). Pas de plafond par jour, environ 40 messages par minute ; gros modèles (Kimi, GLM, DeepSeek…). Répond en premier (Groq puis Gemini en secours).</p></div>
        <div class="settings-block"><label>📱 Gemini Nano (local, sur ton téléphone)</label>
          <p class="hint">Secours sans quota pour les échanges du quotidien (SFW) quand Groq et Gemini sont épuisés ou en panne ; il suit moins bien le scénario, donc Groq puis Gemini répondent d'abord.</p>
          <div class="hint" id="nano-status">Vérification…</div>
          <div class="btn-row" style="margin-top:6px"><button type="button" class="btn btn-secondary" id="nano-download">⬇️ Installer Gemini Nano</button></div></div>
        <div class="settings-block"><label>🔓 Modèle local sans censure (scènes intimes comprises)</label>
          <p class="hint">Tourne entièrement sur ton téléphone : aucune clé, aucun quota, rien n'est envoyé en ligne. Il ne répond que si aucune clé en ligne (Groq, Gemini, NVIDIA) n'est renseignée : bien plus petit, il ne tient pas les rôles ni le scénario, et en secours il écrivait des répliques incohérentes. Wi-Fi conseillé pour le téléchargement.</p>
          <div id="llm-list"></div>
          <div class="hint" id="llm-status" style="margin-top:6px"></div></div>
      </div>
      ${typeof keyTestHtml === "function" ? keyTestHtml() : ""}
    `)}

    ${P("images", `
      <div class="section" id="sdcpp-section">
        <h2>📱 Moteur local SD.cpp · img2img</h2>
        <p class="hint">Nécessaire pour générer des portraits guidés par la photo du personnage. Le pack installe le binaire Android arm64 et le modèle Stable Diffusion 1.5 GGUF. Téléchargement volumineux : Wi-Fi et espace libre recommandés.</p>
        <div class="hint" id="sdcpp-status" role="status" aria-live="polite">Vérification du pack SD.cpp…</div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn btn-primary" id="sdcpp-download">⬇️ Installer le pack SD.cpp</button>
        </div>
        <p class="hint">Quand le statut « Pack SD.cpp prêt » apparaît, sélectionne « Local SD.cpp · img2img » dans la génération de portraits. Les personnages, conversations et données existantes ne sont pas modifiés.</p>
        <h3 style="margin-top:14px">🧬 Pack Ressemblance (optionnel)</h3>
        <p class="hint">IP-Adapter Plus Face : le visage de référence guide le modèle local (comme la référence sur Cloudflare) au lieu d'être collé. Visage plus ressemblant, sans halo ni raccord. 1,4 Go à télécharger (Wi-Fi conseillé), génération un peu plus longue. Toujours sans nudité en local.</p>
        <div class="hint" id="sdcpp-ip-status" role="status" aria-live="polite">Vérification…</div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn" id="sdcpp-ip-download">⬇️ Installer le pack Ressemblance</button>
        </div>
      </div>
      <div class="section" id="mnn-section">
        <h2>📦 Ancien modèle MNN (séparé)</h2>
        <p class="hint">Le modèle MNN téléchargé précédemment ne contient pas le binaire ni le modèle GGUF nécessaires au nouveau parcours img2img. Tu peux le conserver ; il n’est pas utilisé par cette génération de portraits.</p>
        <div class="hint" id="mnn-status" role="status" aria-live="polite">Modèle MNN conservé.</div>
      </div>
      ${typeof imageSpeedHtml === "function" ? imageSpeedHtml() : ""}
      ${typeof hordeStatusHtml === "function" ? hordeStatusHtml() : ""}
      ${typeof storageHtml === "function" ? storageHtml() : ""}
      ${typeof tastesHtml === "function" ? tastesHtml() : ""}
      ${bgGenerationHint()}
      <div class="section">
        <h2>🔞 Photos de scène réalistes</h2>
        <label class="hint gen-check"><input type="checkbox" id="real-nudity"${localStorage.getItem("lea.realNudity") === "1" ? " checked" : ""} /> Nudité autorisée quand la scène l’est</label>
        <p class="hint">Personnages seuls (pas les duos), du catalogue ou créés dans l’appli, 25 ans et plus (pas les personnages importés) ; en dessous, la photo reste habillée. Nudité seulement, jamais d’acte sexuel. AI Horde uniquement. Désactivé : rien ne change.</p>
      </div>
      <div class="section" id="batch-section">${batchSectionHtml()}</div>
      <div class="section">
        <h2>🎨 AI Horde</h2>
        <p class="hint">Fonctionne sans clé, en dernier dans la file. Avec une clé (gratuite, aihorde.net), ce sont tes kudos qui donnent de l’avance : 1 000 kudos ≈ 3 min d’attente en moins.${hasHorde ? " <strong>Clé enregistrée.</strong>" : ""}</p>
        <div class="settings-block">
          <label for="set-horde-key">Clé API</label>
          <div class="set-secret">
            <input class="edit-input set-masked" id="set-horde-key" type="text" autocomplete="off" spellcheck="false" value="${escapeHtml(s.hordeApiKey || resolveHordeApiKey() || "")}" placeholder="${hasHorde ? "Laisser vide pour garder la clé actuelle" : "Optionnelle"}" />
            <button type="button" class="set-eye" data-target="set-horde-key" aria-label="Afficher / masquer">👁</button>
          </div>
        </div>
      </div>
      <div class="section">
        <h2>☁️ Cloudflare</h2>
        <div class="settings-block">
          <label for="set-cf-account">Account ID</label>
          <input class="edit-input" id="set-cf-account" value="${escapeHtml(s.cfAccount || "")}" placeholder="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" />
        </div>
        <div class="settings-block"><label for="set-cf-keys">Tokens API <span class="hint">(un par ligne, ou accountId|token)</span></label>${secret("set-cf-keys", s.cfKeys || s.cfToken || "", "token…")}</div>
        <details class="set-adv">
          <summary>Modèle d’image Cloudflare · <span id="set-cf-model-label">${escapeHtml(shortCfModelLabel(resolveCfModel(s)))}</span></summary>
          <div class="settings-block">
            <input class="edit-input" id="set-cf-model" type="text" autocomplete="off" spellcheck="false" value="${escapeHtml(resolveCfModel(s))}" placeholder="@cf/black-forest-labs/flux-2-klein-9b" />
            <div class="cf-models-toolbar">
              <button type="button" class="btn btn-secondary" id="btn-cf-models">🔄 Modèles disponibles</button>
              <span id="cf-models-status" class="hint"></span>
            </div>
            <div id="cf-models-picker" class="cf-models-picker"></div>
            <p class="hint">Recommandé : flux-2-klein-9b (bien plus fidèle que le 4b, toujours rapide). flux-2-dev : le plus réaliste, plus lent et plus coûteux en quota.</p>
          </div>
        </details>
      </div>
    `)}

    ${P("memoire", `
      <div class="section memory-section">
        <h2>🧠 Mémoire · ${escapeHtml(activeName)}</h2>
        <p class="hint">Souvenirs de la conversation en cours avec ${escapeHtml(activeName)}, mis à jour au fil du chat. Tu peux les corriger ici.</p>
        <details class="set-adv">
          <summary>Scénario d’origine</summary>
          <p class="memory-origin">${escapeMemoryMarkup(origin)}</p>
        </details>
        ${journalHtml()}
        <div class="settings-block"><label>Résumé du début <span class="hint">(à toi : note ici ce qu’elle doit toujours savoir de votre histoire)</span></label><textarea class="edit-area" id="memory-story" rows="4" placeholder="Ex. : on s’est rencontrés à Lyon, elle ne sait pas que je suis marié…">${escapeMemoryMarkup(memory.story || "")}</textarea></div>
        <div class="settings-block"><label>Scène actuelle</label><textarea class="edit-area" id="memory-scene" rows="3" placeholder="Lieu, moment, action en cours…">${escapeMemoryMarkup(memory.scene)}</textarea></div>
        <div class="settings-block"><label>Tenue actuelle</label><textarea class="edit-area" id="memory-wardrobe" rows="2" placeholder="Ce qui est porté maintenant…">${escapeMemoryMarkup(memory.wardrobe)}</textarea></div>
        <div class="settings-block"><label>Vêtements retirés</label><textarea class="edit-area" id="memory-clothesLocation" rows="2" placeholder="Où ils se trouvent…">${escapeMemoryMarkup(memory.clothesLocation || "")}</textarea></div>
        <div class="settings-block"><label>Relation</label><textarea class="edit-area" id="memory-relationship" rows="2" placeholder="Confiance, affection, limites…">${escapeMemoryMarkup(memory.relationship)}</textarea></div>
        <div class="settings-block"><label>Moments intimes et limites</label><textarea class="edit-area" id="memory-intimacy" rows="2" placeholder="Ce qui s’est passé, ce qui est refusé…">${escapeMemoryMarkup(memory.intimacy)}</textarea></div>
        <div class="settings-block"><label>Promesses</label><textarea class="edit-area" id="memory-promises" rows="2" placeholder="Ce qui a été promis…">${escapeMemoryMarkup(memory.promises || "")}</textarea></div>
        <div class="settings-block"><label>Faits partagés</label><textarea class="edit-area" id="memory-facts" rows="2" placeholder="Infos durables…">${escapeMemoryMarkup(memory.facts)}</textarea></div>
        <div class="btn-row">
          <button type="button" class="btn btn-primary" id="save-memory">💾 Enregistrer la mémoire</button>
          <button type="button" class="btn btn-secondary" id="clear-memory">Effacer</button>
        </div>
        <div id="memory-status"></div>
      </div>
    `)}

    ${P("donnees", `
      <div class="section">
        <h2>💾 Sauvegarde</h2>
        <p class="hint">Réglages, clés, conversations, histoires, favoris, mémoires, personnages créés <strong>et images</strong>, dans Téléchargements › LeaStudio. Les 5 dernières sont gardées.</p>
        ${autoBackupHtml()}
        <div class="btn-row">
          <button type="button" class="btn btn-primary" data-x="backup-now">💾 Sauvegarder maintenant</button>
          <button type="button" class="btn btn-secondary" data-x="backup-restore">⬆️ Restaurer</button>
        </div>
        <div class="btn-row" style="margin-top:8px">
          <button type="button" class="btn btn-secondary" id="backup-export">⬇️ Exporter sans images (.json)</button>
          <button type="button" class="btn btn-secondary" id="backup-import">⬆️ Restaurer un .json</button>
        </div>
        <input type="file" id="backup-file" accept="application/json,.json" class="hidden" />
        <div id="backup-status" class="hint"></div>
      </div>
      <div class="section">
        <h2>🔒 Confidentialité</h2>
        <p class="hint">Clés, conversations et images restent sur ce téléphone. Elles ne sont envoyées qu’aux services que tu as configurés (Gemini, OpenAI, Groq, Cloudflare, AI Horde).</p>
      </div>
    `)}

    <div class="set-toast" id="set-status-top" aria-live="polite"></div>
    <div class="hidden"><button type="button" id="save-settings"></button><div id="set-status"></div><div id="set-status-bottom"></div></div>
  `;
  refreshBatchUi();
  const llmRender = () => {
    const box = $("llm-list"), stBox = $("llm-status");
    if (!box) return false;
    if (!window.leaLocalStatus || !window.LeaAndroid || typeof window.LeaAndroid.localLlmStatus !== "function") { box.innerHTML = '<p class="hint">Installe le dernier APK pour les modèles locaux.</p>'; return false; }
    const st = window.leaLocalStatus() || {};
    const models = Array.isArray(st.models) ? st.models : [];
    const busy = models.some((m) => m.downloading);
    box.innerHTML = models.map((m) => `<div class="settings-block" style="margin:6px 0;padding:8px;border:1px solid rgba(255,255,255,.12);border-radius:10px">
        <label class="hint gen-check"><input type="radio" name="llm-sel" value="${escapeHtml(m.id)}"${st.selected === m.id ? " checked" : ""}${m.installed ? "" : " disabled"} /> <strong>${escapeHtml(m.label)}</strong> · ${(m.mb / 1000).toFixed(1).replace(".", ",")} Go</label>
        <div class="hint">${escapeHtml(m.desc)}${m.installed ? " · ✓ installé" : ""}</div>
        <div class="btn-row" style="margin-top:4px">${m.installed
          ? `<button type="button" class="btn btn-secondary btn-mini" data-llm-del="${escapeHtml(m.id)}">🗑️ Supprimer</button>`
          : `<button type="button" class="btn btn-secondary btn-mini" data-llm-dl="${escapeHtml(m.id)}"${busy ? " disabled" : ""}>${m.downloading ? "⏳ Téléchargement…" : "⬇️ Installer"}</button>`}</div></div>`).join("") +
      `<label class="hint gen-check"><input type="radio" name="llm-sel" value=""${st.selected ? "" : " checked"} /> Aucun (Groq / Gemini comme avant)</label>`;
    const srv = { ready: "✓ prêt", starting: "⏳ chargement en mémoire…", off: "arrêté (démarre au prochain message)", error: "⚠️ erreur" }[st.server] || String(st.server || "");
    if (stBox) stBox.textContent = (st.binary ? "Moteur : " + srv + (st.detail ? " — " + st.detail : "") : "Moteur llama.cpp absent de cet APK.") + (st.download ? " · " + st.download : "");
    box.querySelectorAll("input[name=llm-sel]").forEach((r) => { r.onchange = () => { try { window.LeaAndroid.localLlmSelect(r.value); if (r.value) window.LeaAndroid.localLlmEnsure(); } catch (_) {} setTimeout(llmRender, 400); }; });
    box.querySelectorAll("[data-llm-dl]").forEach((b) => { b.onclick = () => { try { window.LeaAndroid.localLlmDownload(b.getAttribute("data-llm-dl")); } catch (_) {} llmPoll(); }; });
    box.querySelectorAll("[data-llm-del]").forEach((b) => { b.onclick = () => { if (!confirm("Supprimer ce modèle du téléphone ?")) return; try { window.LeaAndroid.localLlmDelete(b.getAttribute("data-llm-del")); } catch (_) {} llmRender(); }; });
    return busy || st.server === "starting";
  };
  const llmPoll = () => { if (llmRender() && $("llm-list")) setTimeout(llmPoll, 2000); };
  setTimeout(llmPoll, 350);
  const nanoBtn = $("nano-download");
  const nanoRefresh = () => {
    const box = $("nano-status");
    if (!box) return false;
    if (!window.leaNanoStatus || !window.LeaAndroid || typeof window.LeaAndroid.nanoStatus !== "function") { box.textContent = "Installe le dernier APK pour Gemini Nano."; if (nanoBtn) nanoBtn.disabled = true; return false; }
    const st = window.leaNanoStatus() || {};
    const s0 = String(st.status || "");
    box.textContent = s0 === "available" ? "✓ Gemini Nano prêt : secours pour les réponses SFW quand Groq et Gemini ne répondent pas." : s0 === "downloadable" ? "Disponible sur ce téléphone : à installer (quelques centaines de Mo, Wi-Fi conseillé)."
      : s0 === "downloading" ? (st.detail || "Téléchargement en cours…") : s0 === "unavailable" ? "Non disponible sur ce téléphone (AICore absent ou pas encore prêt)." : "État inconnu : " + String(st.detail || "");
    const gs = window.leaGrammaState ? String(window.leaGrammaState() || "") : "";
    box.textContent += " · Correcteur français local : " + (gs === "ready" ? "✓ actif" : /^off/.test(gs) ? "indisponible (" + gs.replace(/^off:\s*/, "") + ")" : "se charge après le 1er message");
    if (nanoBtn) { nanoBtn.disabled = s0 !== "downloadable"; nanoBtn.textContent = s0 === "available" ? "✓ Installé" : s0 === "downloading" ? "⏳ Téléchargement…" : "⬇️ Installer Gemini Nano"; }
    return s0 === "downloading";
  };
  setTimeout(nanoRefresh, 300);
  if (nanoBtn) nanoBtn.onclick = () => {
    try { window.LeaAndroid.nanoDownload(); } catch (_) {}
    const poll = () => { if (nanoRefresh()) setTimeout(poll, 2500); };
    setTimeout(poll, 1200);
  };
  const sdPackButton = $("sdcpp-download");
  if (sdPackButton) sdPackButton.onclick = startSdCppPackDownload;
  updateSdCppPackStatus();
  const ipBtn = $("sdcpp-ip-download");
  const ipRefresh = () => {
    const box = $("sdcpp-ip-status");
    if (!box) return false;
    if (!window.LeaAndroid || typeof window.LeaAndroid.sdCppIpStatus !== "function") { box.textContent = "Installe le dernier APK pour ce pack."; if (ipBtn) ipBtn.disabled = true; return false; }
    let st = {}; try { st = JSON.parse(window.LeaAndroid.sdCppIpStatus() || "{}"); } catch (_) {}
    box.textContent = st.ready ? (st.status || "✓ Pack Ressemblance installé") : st.downloading ? (st.status || "Téléchargement en cours…") : (st.status || "Pack Ressemblance non installé.");
    if (ipBtn) { ipBtn.disabled = !!st.ready || !!st.downloading; ipBtn.textContent = st.ready ? "✓ Pack installé" : st.downloading ? "⏳ Téléchargement…" : "⬇️ Installer le pack Ressemblance"; }
    return !!st.downloading;
  };
  ipRefresh();
  if (ipBtn) ipBtn.onclick = () => {
    try { window.LeaAndroid.downloadSdCppIpPack(); } catch (_) {}
    const poll = () => { if (ipRefresh()) setTimeout(poll, 1600); };
    setTimeout(poll, 600);
  };
  // Affiche immédiatement l'état réel du modèle MNN (sans lancer de téléchargement).
  if (typeof updateMnnStatus === "function") setTimeout(updateMnnStatus, 0);

  function doSaveSettings() {
    try {
      const prevKey = resolveHordeApiKey();
      const typedHorde = ($("set-horde-key") && $("set-horde-key").value.trim()) || "";
      const hordeApiKey = typedHorde || prevKey || s.hordeApiKey || "";
      const typedCfModel = ($("set-cf-model") && $("set-cf-model").value.trim()) || "";
      const cfModel = resolveCfModel({ cfModel: typedCfModel });
      if ($("set-cf-model") && typedCfModel && typedCfModel !== cfModel) {
        $("set-cf-model").value = cfModel;
      }
      const next = Object.assign({}, s, {
        geminiKeys: ($("set-gemini") && $("set-gemini").value.trim()) || "",
        openaiKeys: ($("set-openai") && $("set-openai").value.trim()) || "",
        groqKeys: ($("set-groq") && $("set-groq").value.trim()) || "",
        nvidiaKeys: ($("set-nvidia") && $("set-nvidia").value.trim()) || "",
        cfAccount: ($("set-cf-account") && $("set-cf-account").value.trim()) || "",
        cfKeys: ($("set-cf-keys") && $("set-cf-keys").value.trim()) || "",
        cfModel: cfModel,
        hordeApiKey: hordeApiKey,
        userName: ($("set-username") && $("set-username").value.trim()) || "",
        userBio: ($("set-bio") && $("set-bio").value.trim()) || "",
        profil: (loadSettings() || {}).profil,
        userGender: (() => { const b = document.querySelector("#set-gender-seg .set-seg-btn.is-on"); return b ? b.dataset.value : (s.userGender || "homme"); })(),
        chatEngine: ($("set-model") && $("set-model").value) || "gemini",
        nvModel: (() => { const b = document.querySelector("#set-nvmodel-seg .set-seg-btn.is-on"); return b ? b.dataset.value : (s.nvModel || "super"); })(),
        nvReflexion: (() => { const b = document.querySelector("#set-nvthink-seg .set-seg-btn.is-on"); return b ? b.dataset.value : (s.nvReflexion || "auto"); })(),
        promptV1: false,
      });
      saveSettings(next);
      if (hordeApiKey && hordeApiKey !== "0000000000") {
        try { localStorage.setItem("lea.hordeApiKey", hordeApiKey); } catch (_) {}
      }
      const bits = [];
      if (next.geminiKeys) bits.push("Gemini");
      if (next.cfKeys || next.cfAccount) bits.push("Cloudflare");
      if (hordeApiKey) bits.push("Horde ✓");
      else bits.push("Horde anonyme");
      if ($("set-status-cards")) $("set-status-cards").innerHTML = statusCards(next);
      const toast = $("set-status-top");
      if (toast) {
        toast.textContent = "✓ Enregistré";
        toast.classList.add("is-on");
        clearTimeout(state.setToastTimer);
        state.setToastTimer = setTimeout(() => toast.classList.remove("is-on"), 1600);
      }
      return true;
    } catch (e) {
      const bad = '<span class="status-pill bad">✗ ' + String(e.message || e).slice(0, 120) + "</span>";
      ["set-status", "set-status-top", "set-status-bottom"].forEach((id) => {
        const el = $(id);
        if (el) el.innerHTML = bad;
      });
      return false;
    }
  }
  ["save-settings", "save-settings-top", "save-settings-bottom"].forEach((id) => {
    const btn = $(id);
    if (btn) btn.onclick = doSaveSettings;
  });
  // placeholder to replace start of old handler
  // save handlers bound via doSaveSettings
  // Sauvegarde auto des clés quand on quitte un champ
  ["set-gemini", "set-openai", "set-groq", "set-cf-account", "set-cf-keys", "set-cf-model", "set-horde-key", "set-model"].forEach((id) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener("change", () => {
      doSaveSettings();
      if (id === "set-cf-model") {
        renderCfModelsPicker();
        if ($("set-cf-model-label")) $("set-cf-model-label").textContent = shortCfModelLabel(resolveCfModel({ cfModel: el.value }));
      }
    });
  });
  if (window.leaRealism) window.leaRealism.bind(root);
  // Onglets
  root.querySelectorAll(".set-tabs .prof-tab").forEach((b) => {
    b.onclick = () => {
      state.settingsTab = b.dataset.tab;
      root.querySelectorAll(".set-tabs .prof-tab").forEach((x) => x.classList.toggle("is-active", x === b));
      root.querySelectorAll(".set-panel").forEach((p) => p.classList.toggle("is-active", p.dataset.panel === state.settingsTab));
    };
  });
  // Moteur de dialogue (boutons segmentés → select caché)
  // Genre du joueur : enregistré tout de suite (pas besoin du bouton Enregistrer)
  // Onglet « Mon profil » : redessiné quand le genre change (les choix ne sont pas les mêmes)
  const bindProfil = () => {
    const panel = root.querySelector('[data-panel="profil"]'); if (!panel || !window.leaProfil) return;
    window.leaProfil.bind(root, { load: loadSettings, save: saveSettings });
    ["set-username", "set-bio"].forEach((id) => { const el = $(id); if (el) el.addEventListener("change", doSaveSettings); });
    panel.querySelectorAll("#set-gender-seg .set-seg-btn").forEach((b) => {
      b.onclick = () => {
        panel.querySelectorAll("#set-gender-seg .set-seg-btn").forEach((x) => x.classList.toggle("is-on", x === b));
        doSaveSettings();
        panel.innerHTML = window.leaProfil.html(loadSettings()); bindProfil();
        try { toast(b.dataset.value === "femme" ? "👩 Les personnages s'adresseront à toi au féminin." : "👨 Les personnages s'adresseront à toi au masculin."); } catch (_) {}
      };
    });
  };
  bindProfil();
  if ($("pf-open")) $("pf-open").onclick = () => { const t = root.querySelector('.set-tabs [data-tab="profil"]'); if (t) { t.click(); try { t.scrollIntoView({ inline: "center", block: "nearest" }); } catch (_) {} } };
  root.querySelectorAll("#set-nvmodel-seg, #set-nvthink-seg").forEach((seg) => {
    seg.querySelectorAll(".set-seg-btn").forEach((b) => {
      b.onclick = () => {
        seg.querySelectorAll(".set-seg-btn").forEach((x) => x.classList.toggle("is-on", x === b));
        try { saveSettings(Object.assign({}, loadSettings(), { [seg.dataset.key]: b.dataset.value })); } catch (_) {}
        try { toast(b.textContent.trim() + " : c'est noté."); } catch (_) {}
      };
    });
  });
  root.querySelectorAll("#set-model-seg .set-seg-btn").forEach((b) => {
    b.onclick = () => {
      $("set-model").value = b.dataset.value;
      root.querySelectorAll("#set-model-seg .set-seg-btn").forEach((x) => x.classList.toggle("is-on", x === b));
      doSaveSettings();
    };
  });
  // Affichage : thème et taille du texte
  [["ui-theme-seg", "theme"], ["ui-size-seg", "size"]].forEach(([segId, field]) => {
    root.querySelectorAll("#" + segId + " .set-seg-btn").forEach((b) => {
      b.onclick = () => {
        const prefs = loadUiPrefs();
        prefs[field] = b.dataset.value;
        saveUiPrefs(prefs);
        applyUiPrefs();
        root.querySelectorAll("#" + segId + " .set-seg-btn").forEach((x) => x.classList.toggle("is-on", x === b));
      };
    });
  });
  // Afficher / masquer les clés
  root.querySelectorAll(".set-eye").forEach((b) => {
    b.onclick = () => { const t = $(b.dataset.target); if (t) t.classList.toggle("set-masked"); };
  });
  // Sauvegarde / restauration
  const BACKUP_PREFIX = "lea.";
  if ($("backup-export")) $("backup-export").onclick = () => {
    const data = {};
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (key && key.indexOf(BACKUP_PREFIX) === 0) data[key] = localStorage.getItem(key);
    }
    const json = JSON.stringify({ app: "lea-studio", version: 1, date: new Date().toISOString(), data });
    const name = "lea-studio-sauvegarde-" + new Date().toISOString().slice(0, 10) + ".json";
    let ok = false;
    try {
      if (window.LeaAndroid && typeof window.LeaAndroid.saveBase64ToDownloads === "function") {
        const b64 = btoa(unescape(encodeURIComponent(json)));
        ok = !!window.LeaAndroid.saveBase64ToDownloads("data:application/json;base64," + b64, name);
      }
    } catch (_) { ok = false; }
    if (!ok) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    $("backup-status").innerHTML = '<span class="status-pill ok">✓ Sauvegarde « ' + escapeHtml(name) + ' » ' + (ok ? "dans Téléchargements" : "créée") + "</span>";
  };
  if ($("backup-import")) $("backup-import").onclick = () => $("backup-file").click();
  if ($("backup-file")) $("backup-file").onchange = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || parsed.app !== "lea-studio" || !parsed.data) throw new Error("Ce fichier n’est pas une sauvegarde Léa Studio.");
      const n = Object.keys(parsed.data).length;
      if (!confirm("Restaurer " + n + " éléments ? Les données actuelles du même type seront remplacées.")) return;
      for (const [k, v] of Object.entries(parsed.data)) {
        if (k.indexOf(BACKUP_PREFIX) === 0 && typeof v === "string") localStorage.setItem(k, v);
      }
      $("backup-status").innerHTML = '<span class="status-pill ok">✓ Restauré — redémarrage…</span>';
      setTimeout(() => location.reload(), 900);
    } catch (err) {
      $("backup-status").innerHTML = '<span class="status-pill bad">✗ ' + escapeHtml(String(err.message || err)) + "</span>";
    }
  };

  function loadCachedCfModels() {
    try {
      const arr = JSON.parse(localStorage.getItem("lea.cfModelsCache") || "[]");
      if (Array.isArray(arr) && arr.length) return arr;
    } catch (_) {}
    return DEFAULT_CF_IMAGE_MODELS.slice();
  }
  function renderCfModelsPicker(models) {
    const box = $("cf-models-picker");
    if (!box) return;
    const rawList = Array.isArray(models) && models.length ? models : loadCachedCfModels();
    const current = resolveCfModel({ cfModel: ($("set-cf-model") && $("set-cf-model").value) || s.cfModel });
    const list = rawList.includes(current) ? rawList : [current].concat(rawList);
    box.innerHTML = list.map((m) => {
      const active = m === current ? " is-active" : "";
      return `<button type="button" class="cf-model-chip${active}" data-cf-model="${escapeHtml(m)}" title="${escapeHtml(m)}">${escapeHtml(shortCfModelLabel(m))}</button>`;
    }).join("");
    box.querySelectorAll("button[data-cf-model]").forEach((chip) => {
      chip.onclick = () => {
        const picked = chip.getAttribute("data-cf-model") || "";
        if ($("set-cf-model")) $("set-cf-model").value = picked;
        doSaveSettings();
        renderCfModelsPicker(list);
      };
    });
  }
  renderCfModelsPicker();

  const btnCfModels = $("btn-cf-models");
  if (btnCfModels) {
    btnCfModels.onclick = async () => {
      const stEl = $("cf-models-status");
      btnCfModels.disabled = true;
      if (stEl) stEl.innerHTML = '<span class="status-pill busy">⏳ Récupération…</span>';
      try {
        const res = await api("/api/cloudflare/models", {
          method: "POST",
          body: JSON.stringify({
            settings: {
              cfAccount: ($("set-cf-account") && $("set-cf-account").value.trim()) || "",
              cfKeys: ($("set-cf-keys") && $("set-cf-keys").value.trim()) || "",
            },
          }),
        });
        const list = Array.isArray(res && res.models) ? res.models : [];
        if (!list.length) throw new Error("Aucun modèle actif trouvé");
        try { localStorage.setItem("lea.cfModelsCache", JSON.stringify(list)); } catch (_) {}
        const currentInput = $("set-cf-model") ? $("set-cf-model").value.trim() : "";
        if ($("set-cf-model") && (!currentInput || !list.includes(currentInput))) {
          $("set-cf-model").value = list[0];
          doSaveSettings();
        }
        renderCfModelsPicker(list);
        if (stEl) stEl.innerHTML = `<span class="status-pill ok">✓ ${list.length} modèles dispos</span>`;
      } catch (e) {
        if (stEl) stEl.innerHTML = `<span class="status-pill bad">✗ ${escapeHtml(String(e.message || e).slice(0, 140))}</span>`;
      } finally {
        btnCfModels.disabled = false;
      }
    };
  }

  $("save-memory").onclick = () => {
    saveRoleplayMemory({
      scene: $("memory-scene").value,
      wardrobe: $("memory-wardrobe").value,
      clothesLocation: ($("memory-clothesLocation") && $("memory-clothesLocation").value) || "",
      relationship: $("memory-relationship").value,
      intimacy: $("memory-intimacy").value,
      promises: ($("memory-promises") && $("memory-promises").value) || "",
      facts: $("memory-facts").value,
      story: ($("memory-story") && $("memory-story").value) || "",
    });
    // La correction vaut aussi pour l'état suivi (lieu, position, vêtements retirés), lu par tous les moteurs
    try { const id = state.character && state.character.id; if (id && window.leaEtatFromMemory) window.leaEtatFromMemory(id, { scene: $("memory-scene").value, wardrobe: $("memory-wardrobe").value, clothesLocation: ($("memory-clothesLocation") && $("memory-clothesLocation").value) || "" }); } catch (_) {}
    $("memory-status").innerHTML = '<span class="status-pill ok">✓ Mémoire enregistrée sur cet appareil</span>';
  };
  $("clear-memory").onclick = () => {
    if (!confirm("Effacer la scène, la tenue, la relation et les souvenirs mémorisés ? Le scénario d'origine et l'historique du chat resteront inchangés.")) return;
    saveRoleplayMemory({ scene: "", wardrobe: "", clothesLocation: "", relationship: "", intimacy: "", promises: "", facts: "", story: "" });
    try { const id = state.character && state.character.id; if (id && window.leaEtatClear) window.leaEtatClear(id); } catch (_) {}
    try { const raw = JSON.parse(localStorage.getItem(roleplayMemoryKey()) || "{}"); delete raw.storyUpTo; localStorage.setItem(roleplayMemoryKey(), JSON.stringify(raw)); } catch (_) {}
    ["memory-scene", "memory-wardrobe", "memory-clothesLocation", "memory-relationship", "memory-intimacy", "memory-promises", "memory-facts", "memory-story"].forEach((id) => { $(id).value = ""; });
    $("memory-status").innerHTML = '<span class="status-pill ok">✓ Souvenirs évolutifs effacés</span>';
  };
}

function openLightbox(i) {
  const g = (state.character && state.character.gallery) || [];
  if (!g.length) return;
  state.lbIndex = ((i % g.length) + g.length) % g.length;
  const lb = $("lightbox");
  const img = $("lightbox-img");
  img.src = resolveImgSrc(g[state.lbIndex]);
  lb.classList.remove("is-zoomed");
  lb.classList.remove("hidden");
  const isCover = state.character && state.character.cover === g[state.lbIndex];
  if ($("lb-cover")) { $("lb-cover").textContent = isCover ? "★ Photo de profil" : "☆ Mettre en profil"; $("lb-cover").disabled = !!isCover; }
  if ($("lb-count")) $("lb-count").textContent = (state.lbIndex + 1) + " / " + g.length;
  if (typeof lightboxExtras === "function") { try { lightboxExtras(g[state.lbIndex]); } catch (_) {} }
}
function closeLightbox() {
  $("lightbox").classList.add("hidden");
}


function cupSizeFromCollectionTitle(title) {
  const text = String(title || "").trim();
  const bandCup = text.match(/\b(\d{2,3})\s*([A-K])\b/i);
  if (bandCup) return bandCup[1] + bandCup[2].toUpperCase();
  const namedCup = text.match(/\b(?:cup|bonnet)\s*[-:]?\s*([A-K])\b/i)
    || text.match(/\b([A-K])\s*[- ]?(?:cup|bonnet)\b/i)
    || text.match(/^(?:bonnet\s*)?([A-K])$/i);
  return namedCup ? (namedCup[1] || namedCup[2]).toUpperCase() : "";
}


function mergeAllCasts() {
  const lists = [
    window.CAST,
    window.EXTRA_CAST,
    window.LEA_CAST_NEW,
    window.LEA_CAST_SPECIAL,
    window.LEA_CAST_DIRECT,
    window.LEA_CAST_CUPS,
    window.LEA_CAST_COLLEGUES,
    window.LEA_CAST_TAQUIN,
    window.LEA_CAST_CHAMBRE,
    window.LEA_CAST_PARFAITES, window.LEA_CAST_AUDACIEUSES, window.LEA_CAST_MARRIED, window.LEA_CAST_ROLE_EXPANSION, window.LEA_CAST_DUOS, window.LEA_CAST_STYLES, window.LEA_CAST_ROSY,
    window.LEA_CAST_ROSYTALK, window.LEA_CAST_RP_PACK, window.LEA_CAST_400, window.LEA_CAST_SCENES,
  ];
  const byId = new Map();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (!c || c.id == null) continue;
      const id = String(c.id);
      if (byId.has(id)) continue;
      const age = c.age == null || c.age === "" ? null : Number(c.age);
      if (Number.isInteger(age) && age < 18) continue;
      const titleCup = list === window.LEA_CAST_CUPS ? cupSizeFromCollectionTitle(c.title) : "";
      byId.set(id, Object.assign({}, c, {
        id: id,
        ...(titleCup ? { canonicalCupSize: titleCup } : {}),
        adultConfirmed: Number.isInteger(age) && age >= 18 ? true : c.adultConfirmed,
      }));
    }
  }
  // Overrides locaux (modifs utilisateur) — ne pas écraser scénario/accueil packagés par d'anciennes versions génériques
  try {
    const ov = JSON.parse(localStorage.getItem("lea.cast.overrides") || "{}");
    // Mise à jour unique : les copies locales (créées à chaque image générée / modif)
    // gardaient l'ancien scénario générique et masquaient le nouveau pack.
    // Chaque pack retire une fois les champs qu'il a renouvelés (images et autres modifs conservées).
    const PACK_MIGRATIONS = [
      ["scenarios-uniques-v1", ["scenario", "greeting", "title"]],
      ["physique-v1", ["appearance", "body", "looks_en", "Poitrine", "poitrine", "tags", "physique", "prompt_horde", "prompt_cloudflare"]],
      // Scénarios audacieux réécrits (déc. 2026) : une ancienne copie locale gardait l'ancien accueil ou l'ancien
      // scénario, d'où un message d'accueil qui ne correspondait plus à l'histoire
      ["audacieuses-scenes-v3", ["scenario", "greeting", "title", "system_extra", "opening_action", "personality"]],
      // Hélène Bernard : nouveau physique demandé (sablier, peau mate, cheveux brun foncé ondulés, 100H) — l'ancienne
      // copie locale du physique (ronde, caramel) le masquait ; photos et conversation conservées
      ["helene-bernard-look-v1", ["appearance", "body", "looks_en", "physique", "breast_size", "prompt_horde", "prompt_cloudflare", "Poitrine", "poitrine"], "married_collegue_03"],
      // 240 fiches réécrites (accueil, voix, âge, lien) et 40 accueils écrasés au chargement : l'ancienne copie locale masquait le nouveau texte
      ["role-expansion-v2", ["scenario", "greeting", "title", "personality", "temperament", "opening_action", "age", "appearance", "looks_en", "outfits", "places"], /^role_/],
      // Scènes « un peu ivre » : elle reste pompette, mais lucide ; ses « oui » comptent vraiment
      ["lucide-v1", ["scenario", "greeting", "title", "system_extra", "personality", "reactions"], /^(?:rp400_(?:097|101|105|109|113|187|189|191|192|193|195|197|199|201|202|203|205|207|209)|game_18|rp_mereami_estelle|rp_mereami_diane)$/],
      // Jumelles, sœurs, mère et fille, tantes : devenues deux amies, colocataires, voisines ou associées, sans lien de famille
      ["duos-sans-famille-v1", ["name", "scenario", "greeting", "title", "system_extra", "personality", "appearance", "looks_en", "physique", "body", "Poitrine", "poitrine", "ethnicity", "tags", "age", "duo", "duo_type", "duo_blood", "blood_relation", "temperament", "opening_action"], /^(?:duo_(?:jumelles|soeurs|mere_fille)_|rosy_duo_harper_sarah$|rosy_duo_elena_clara$|rp_duo_voisines_juliette_laure$)/],
      ["married-accueil-v2", ["scenario", "greeting", "title", "system_extra"], /^married_(?:secretaire|autre)_/],
    ];
    if (ov && typeof ov === "object") {
      let done = [];
      try { done = JSON.parse(localStorage.getItem("lea.packsApplied") || "[]") || []; } catch (_) { done = []; }
      if (localStorage.getItem("lea.scenarioPack") === "scenarios-uniques-v1" && done.indexOf("scenarios-uniques-v1") < 0) done.push("scenarios-uniques-v1");
      let changed = false;
      for (const [pack, keys, only] of PACK_MIGRATIONS) {
        if (done.indexOf(pack) >= 0) continue;
        for (const id of Object.keys(ov)) {
          if (id === "lea" || !byId.has(id) || !ov[id] || typeof ov[id] !== "object") continue;
          if (only && (only.test ? !only.test(id) : id !== only)) continue;
          for (const k of keys) delete ov[id][k];
        }
        done.push(pack);
        changed = true;
      }
      // Conversion unique des anciennes copies complètes en simples différences.
      if (done.indexOf("diff-v1") < 0) {
        for (const id of Object.keys(ov)) {
          if (id === "lea" || !byId.has(id) || !ov[id] || typeof ov[id] !== "object") continue;
          ov[id] = overrideDiff(Object.assign({ id }, ov[id]), byId.get(id));
        }
        done.push("diff-v1");
        changed = true;
      }
      if (changed) {
        try {
          localStorage.setItem("lea.cast.overrides", JSON.stringify(ov));
          localStorage.setItem("lea.packsApplied", JSON.stringify(done));
        } catch (_) {}
      }
    }
    if (ov && typeof ov === "object") {
      for (const id of Object.keys(ov)) {
        if (!byId.has(id) || !ov[id] || typeof ov[id] !== "object") continue;
        const base = byId.get(id);
        const o = ov[id];
        const oSc = String(o.scenario || "");
        // Copie locale d'un ancien scénario générique (remplacé par un scénario unique) : on reprend le pack.
        const oHeader = (oSc.match(/💜 Scénario : ([^\n]*)/) || [])[1] || "";
        const legacyScenario =
          id !== "lea" && !!oHeader && oHeader !== String(base.title || "") &&
          Array.isArray(window.LEA_LEGACY_SCENARIO_TITLES) &&
          window.LEA_LEGACY_SCENARIO_TITLES.indexOf(oHeader) >= 0;
        const staleScenario = legacyScenario ||
          /orage,\s*dispute|débarque\s*\(|soirée qui dérape|au choix|\(orage/i.test(oSc) ||
          (oSc.length > 0 && oSc.length < 120 && !oSc.includes("💜") && !oSc.includes("🏠"));
        const oGr = String(o.greeting || "");
        const staleGreeting = legacyScenario ||
          /je passais|venais voir si t.?étais seul|Je passais\. Enfin non/i.test(oGr);
        const merged = Object.assign({}, base, o, { id: id });
        // Toujours préférer le pack APK pour titre / scénario / accueil / personnalité si override obsolète ou générique
        if (staleScenario || !o.scenario || String(o.scenario || "").trim().length < 40) {
          merged.scenario = base.scenario;
          merged.title = base.title || merged.title;
        }
        if (staleGreeting || !o.greeting || String(o.greeting || "").trim().length < 10) {
          merged.greeting = base.greeting;
        }
        if (!o.personality || String(o.personality).length < 40) {
          merged.personality = base.personality;
        }
        // Nom / apparence / prompts / cover : ne jamais laisser un override vide ou cassé masquer le catalogue
        if (!o.name || String(o.name).trim().length < 2 || String(o.name).toLowerCase() === String(id).toLowerCase()) {
          merged.name = base.name || merged.name;
        }
        if (!o.appearance || String(o.appearance).trim().length < 40) {
          merged.appearance = base.appearance || merged.appearance;
        }
        if (!o.looks_en || String(o.looks_en).trim().length < 20) {
          merged.looks_en = base.looks_en || merged.looks_en;
        }
        if (!o.body) merged.body = base.body || merged.body;
        if (!o.ethnicity) merged.ethnicity = base.ethnicity || merged.ethnicity;
        if (!(o.Poitrine || o.poitrine)) {
          merged.Poitrine = base.Poitrine || base.poitrine || "";
          merged.poitrine = merged.Poitrine;
        }
        if (!o.prompt_cloudflare) merged.prompt_cloudflare = base.prompt_cloudflare || "";
        if (!o.prompt_horde) merged.prompt_horde = base.prompt_horde || "";
        // Cover: si l'override pointe vers un chemin absent / vide, garder le pack
        if (!o.cover || String(o.cover).trim().length < 5) {
          merged.cover = base.cover || merged.cover;
        }
        // Toujours fusionner galeries : images générées (gallery:) + assets catalogue
        merged.gallery = mergeGalleries(base.gallery || [], o.gallery || [], o.deletedGallery || []);
        // Cover utilisateur gallery: prioritaire
        if (o.cover && String(o.cover).indexOf("gallery:") === 0) {
          merged.cover = o.cover;
        } else if (!o.cover || String(o.cover).trim().length < 5) {
          merged.cover = base.cover || merged.cover;
        }
        // Id amelie = catalogue Sidonie pour texte, mais CONSERVER galerie/cover générées
        if (id === "amelie") {
          for (const key of ["name", "age", "title", "tags", "scenario", "greeting", "personality", "appearance", "looks_en", "ethnicity", "body", "Poitrine", "poitrine", "prompt_cloudflare", "prompt_horde"]) {
            if (Object.prototype.hasOwnProperty.call(base, key) && base[key] != null && base[key] !== "") {
              merged[key] = base[key];
            }
          }
          merged.name = "Sidonie Perrin";
          merged.gallery = mergeGalleries(base.gallery || [], o.gallery || [], o.deletedGallery || []);
          // Cover: garder gallery: ou ★ utilisateur, sinon pack
          if (o.cover && String(o.cover).indexOf("gallery:") === 0) {
            merged.cover = o.cover;
          } else if (o.cover && String(o.cover).trim() && String(o.cover) !== String(base.cover || "")) {
            merged.cover = o.cover;
          } else {
            merged.cover = base.cover || o.cover || merged.cover;
          }
        }
        // L'ancienne fiche locale d'Hortense ne doit pas masquer les valeurs canoniques du catalogue.
        if (id === "aya") {
          for (const key of ["name", "age", "tags", "appearance", "looks_en", "ethnicity", "body", "Poitrine", "poitrine", "nonHumanTraits"]) {
            if (Object.prototype.hasOwnProperty.call(base, key)) merged[key] = base[key];
          }
          merged.Poitrine = base.Poitrine || base.poitrine || "";
          merged.poitrine = merged.Poitrine;
          merged.canonicalCupSize = base.canonicalCupSize || "";
          merged.bustEstimate = base.bustEstimate || "";
        }
        // Conserver liste des suppressions volontaires
        if (Array.isArray(o.deletedGallery) && o.deletedGallery.length) {
          merged.deletedGallery = o.deletedGallery.slice();
        }
        byId.set(id, merged);
      }
    }
  } catch (_) {}
  return Array.from(byId.values());
}

window.leaAppFindChar = (id) => findCharacterById(id);
function findCharacterById(id) {
  const sid = String(id || "");
  if (!sid) return null;
  if (state.leaCharacter && String(state.leaCharacter.id) === sid) return state.leaCharacter;
  const imp = (state.importedCharacters || []).find((x) => String(x.id) === sid);
  if (imp) return imp;
  const fromCast = (state.castCharacters || []).find((x) => String(x.id) === sid);
  if (fromCast) return fromCast;
  // Fallback catalogue si le cast mémoire est vide / partiel
  const lists = [window.CAST, window.EXTRA_CAST, window.LEA_CAST_NEW, window.LEA_CAST_SPECIAL,
    window.LEA_CAST_DIRECT, window.LEA_CAST_CUPS, window.LEA_CAST_COLLEGUES, window.LEA_CAST_TAQUIN, window.LEA_CAST_CHAMBRE, window.LEA_CAST_PARFAITES, window.LEA_CAST_AUDACIEUSES, window.LEA_CAST_MARRIED, window.LEA_CAST_ROLE_EXPANSION, window.LEA_CAST_DUOS, window.LEA_CAST_STYLES, window.LEA_CAST_ROSY, window.LEA_CAST_ROSYTALK, window.LEA_CAST_RP_PACK, window.LEA_CAST_400, window.LEA_CAST_SCENES];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    const hit = list.find((x) => x && String(x.id) === sid);
    if (hit) return hit;
  }
  return null;
}

async function initCharacter() {
  try {
    const saved = JSON.parse(localStorage.getItem("lea.imported.characters") || "[]");
    state.importedCharacters = Array.isArray(saved)
      ? saved.filter((item) => item && item.id != null).map((item) => Object.assign({}, item, { id: String(item.id) }))
      : [];
  } catch (_) {
    state.importedCharacters = [];
  }
  let base = window.__LEA_DEFAULT__ || null;
  try {
    const list = await Promise.race([
      api("/api/characters"),
      new Promise((resolve) => setTimeout(() => resolve(null), 3500)),
    ]);
    if (Array.isArray(list) && list[0]) base = list.find((x) => x.id === "lea") || list[0];
  } catch (_) {}
  if (!base) {
    // last resort minimal
    base = {
      id: "lea",
      name: "Léa Moreau",
      age: 18,
      title: "Meilleure amie de ta fille · Orage",
      tags: ["timide", "amie", "orage"],
      cover: "characters/meilleure-amie-de-ta-fille/lea-moreau/images/lea-orage-dentelle.jpg",
      gallery: ["characters/meilleure-amie-de-ta-fille/lea-moreau/images/lea-orage-dentelle.jpg", "characters/meilleure-amie-de-ta-fille/lea-moreau/images/lea-portrait.jpg"],
      greeting: "Euh… désolée de te déranger… L'orage m'a surprise… Je peux entrer ?",
      scenario: "Léa, trempée, frappe à ta porte.",
      personality: "Timide, douce.",
      appearance: "Brune, cheveux longs, 95D.",
    };
  }
  const lea = mergeChar(base);
  state.leaCharacter = lea;
  state.castCharacters = mergeAllCasts();
  // Remplacer lea du cast par la version enrichie
  const leaIdx = state.castCharacters.findIndex((c) => String(c.id) === "lea");
  if (leaIdx >= 0) state.castCharacters[leaIdx] = Object.assign({}, state.castCharacters[leaIdx], lea);
  else state.castCharacters.unshift(lea);
  const activeId = localStorage.getItem("lea.activeCharacterId");
  state.character = findCharacterById(activeId) || lea;
}

function bindNav() {
  document.querySelectorAll(".tabbar .nav").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.view === "chat") state.chatListMode = true;
      showView(b.dataset.view);
    };
  });
  $("btn-edit-toggle") && ($("btn-edit-toggle").onclick = () => {
    if (state.view !== "profile") showView("profile");
    state.editMode = !state.editMode;
    renderProfile();
  });
  $("lb-close") && ($("lb-close").onclick = closeLightbox);
  $("lightbox") && ($("lightbox").onclick = (e) => {
    if (e.target.id === "lightbox") closeLightbox();
  });
  $("lb-prev") && ($("lb-prev").onclick = (e) => {
    e.stopPropagation();
    openLightbox(state.lbIndex - 1);
  });
  $("lb-next") && ($("lb-next").onclick = (e) => {
    e.stopPropagation();
    openLightbox(state.lbIndex + 1);
  });
  $("lb-cover") && ($("lb-cover").onclick = (e) => {
    e.stopPropagation();
    const g = (state.character && state.character.gallery) || [];
    if (!g[state.lbIndex]) return;
    persistActiveCharacter(Object.assign({}, state.character, { cover: g[state.lbIndex] }));
    openLightbox(state.lbIndex);
    if (state.view === "profile") renderProfile();
  });
  $("lb-download") && ($("lb-download").onclick = (e) => {
    e.stopPropagation();
    const g = (state.character && state.character.gallery) || [];
    const src = resolveImgSrc(g[state.lbIndex] || "");
    if (!src) return;
    const name = "lea-" + String(state.character.id) + "-" + (state.lbIndex + 1) + ".jpg";
    let ok = false;
    try { if (window.LeaAndroid && window.LeaAndroid.saveBase64ToDownloads && src.indexOf("data:") === 0) ok = !!window.LeaAndroid.saveBase64ToDownloads(src, name); } catch (_) {}
    if (!ok) { const a = document.createElement("a"); a.href = src; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
    $("lb-download").textContent = "✓ Enregistrée";
    setTimeout(() => { if ($("lb-download")) $("lb-download").textContent = "⬇ Télécharger"; }, 1500);
  });
  // Double tap : zoom ; glisser : image suivante / précédente
  const lbImg = $("lightbox-img");
  if (lbImg) {
    let lastTap = 0, sx = 0, sy = 0;
    lbImg.addEventListener("click", (e) => {
      e.stopPropagation();
      const now = Date.now();
      if (now - lastTap < 320) $("lightbox").classList.toggle("is-zoomed");
      lastTap = now;
    });
    lbImg.addEventListener("touchstart", (e) => { const t = e.touches[0]; sx = t.clientX; sy = t.clientY; }, { passive: true });
    lbImg.addEventListener("touchend", (e) => {
      if ($("lightbox").classList.contains("is-zoomed")) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) openLightbox(state.lbIndex + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }
}

function loadUiPrefs() {
  try { return Object.assign({ theme: "dark", size: "m" }, JSON.parse(localStorage.getItem("lea.ui") || "{}")); }
  catch (_) { return { theme: "dark", size: "m" }; }
}
function saveUiPrefs(p) {
  try { localStorage.setItem("lea.ui", JSON.stringify(p)); } catch (_) {}
}
function applyUiPrefs() {
  const p = loadUiPrefs();
  document.documentElement.dataset.theme = p.theme === "light" ? "light" : "dark";
  const scale = { s: 0.9, m: 1, l: 1.12, xl: 1.25 }[p.size] || 1;
  document.documentElement.style.setProperty("--chat-scale", String(scale));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", p.theme === "light" ? "#f6effb" : "#12081f");
}

(async function boot() {
  try {
    applyUiPrefs();
    bindNav();
    await initCharacter();
    // Toujours rouvrir sur Découvrir (pas Import)
    showView("discover");
    // Images terminées en arrière-plan pendant que l'appli était fermée
    window.__leaBooted = true;
    try { window.leaOnAppResume(); } catch (_) {}
    // Images de scène interrompues (mise à jour, arrêt forcé) : relancées là où la file s'était arrêtée
    setTimeout(() => {
      try {
        const n = imgQueueLoad().length;
        if (n) { toast("🔄 Reprise de " + n + " image" + (n > 1 ? "s" : "") + " interrompue" + (n > 1 ? "s" : ""), 5000); pumpImageQueue(); }
      } catch (_) {}
    }, 3000);
    // Double-sécurité: si quelque chose bascule vers Import juste après le boot, revenir
    setTimeout(() => {
      try {
        if (state.view === "import") showView("discover");
      } catch (_) {}
    }, 1200);
  } catch (error) {
    console.error("Léa Studio startup failed", error);
    const root = $("view-discover");
    if (root) {
      root.innerHTML = `
        <div class="startup-state startup-state--error" role="alert">
          <strong>Le profil n’a pas pu se charger.</strong>
          <span>Ferme puis relance l’application. Si le problème revient, installe la dernière version.</span>
        </div>`;
    }
  }
})();

// Au retour au premier plan: rester sur la vue actuelle, ne pas ouvrir Import sans raison
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    try {
      const inp = document.getElementById("chat-input");
      const cid = state.character && state.character.id;
      if (inp && cid) {
        const v = inp.value || "";
        if (v.trim()) localStorage.setItem("lea.chatDraft." + cid, v);
      }
      if (state.character && state.chat && state.chat.messages) {
        localStorage.setItem("lea.chat." + state.character.id, JSON.stringify(state.chat));
      }
    } catch (_) {}
    return;
  }
  if (document.visibilityState !== "visible") return;
  if (state.view === "import") {
    // Si aucun import en cours, revenir à Découvrir
    try {
      if (window.LeaImporter && typeof window.LeaImporter.hasPendingWork === "function") {
        if (!window.LeaImporter.hasPendingWork()) showView("discover");
      }
    } catch (_) {}
  }
});
