/*
 * Léa Studio — fonctions ajoutées :
 * chat en arrière-plan, messages spontanés (texte + photo), voix (lecture + dictée),
 * plusieurs histoires par personnage, créateur de personnage guidé, sauvegarde automatique.
 * Chargé avant app.js : n'utilise l'état de l'appli (state, api…) qu'à l'exécution.
 */
/* global state, api, loadSettings, findCharacterById, persistImageToCharacter, promptCharacterPayload,
   hordeEnqueue, activateCharacter, showView, renderChat, renderProfile, paintMessages, escapeHtml,
   generatePortraitChoices, resolveHordeApiKey */

function LA() { return window.LeaAndroid || null; }
function xHash(str) {
  let h = 2166136261;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function xLoad(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || "null"); return v == null ? fallback : v; } catch (_) { return fallback; }
}
function xSave(key, value) {
  try {
    const serialized = JSON.stringify(value);
    if (typeof serialized !== "string") return false;
    localStorage.setItem(key, serialized);
    return localStorage.getItem(key) !== null;
  } catch (_) { return false; }
}

// ---------- Stockage local : ne plus perdre d'images quand il est plein ----------
// La WebView limite le stockage local (~5 Mo). Quand il était plein, l'enregistrement
// échouait sans bruit : les nouvelles images n'étaient plus rattachées aux galeries et
// disparaissaient au redémarrage. Les images (data:…) sont maintenant déplacées en
// fichiers, et un échec réel est signalé.
const DATA_IMG_RE = /data:image\/[a-zA-Z+.-]+;base64,[A-Za-z0-9+/=]{200,}/g;
function storageCharIdFromKey(k) {
  if (k === "lea.char.lea") return "lea";
  const m = String(k).match(/^lea\.(?:chat|memory|stories?)\.(.+)$/);
  return m ? m[1].replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60) : "misc";
}
function moveDataImagesToFiles(key, value) {
  const a = window.LeaAndroid;
  if (!a || typeof a.saveGalleryImage !== "function" || typeof value !== "string" || value.indexOf("data:image") < 0) return value;
  const cid = storageCharIdFromKey(key);
  return value.replace(DATA_IMG_RE, (url) => {
    try { const k = String(a.saveGalleryImage(cid, url) || ""); return k.indexOf("gallery:") === 0 ? k : url; } catch (_) { return url; }
  });
}
function leaStorageUsage() {
  let n = 0;
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += k.length + String(localStorage.getItem(k) || "").length; } } catch (_) {}
  return Math.round(n * 2 / 1024 / 102.4) / 10; // Mo (UTF-16)
}
window.leaStorageUsage = leaStorageUsage;
const rawSetItem = Storage.prototype.setItem;
const rawGetItem = Storage.prototype.getItem;
const rawRemoveItem = Storage.prototype.removeItem;
// Stockage « presque illimité » : les grosses valeurs (discussions, galeries, fiches modifiées,
// histoires…) sont écrites dans des fichiers privés de l'appli ; le stockage de la WebView
// (~5 Mo) ne garde qu'un repère. Limité seulement par l'espace libre du téléphone.
const KV_STUB = "⁣lea-native⁣";
const KV_MIN = 4000;
const kvCache = new Map();
function kvOk() { const a = window.LeaAndroid; return !!(a && typeof a.kvWrite === "function" && typeof a.kvRead === "function"); }
function isLS(st) { try { return st === window.localStorage; } catch (_) { return false; } }
function kvPut(key, v) {
  try { if (window.LeaAndroid.kvWrite(key, v)) { kvCache.set(key, v); rawSetItem.call(localStorage, key, KV_STUB); return true; } } catch (_) {}
  return false;
}
Storage.prototype.getItem = function (key) {
  const v = rawGetItem.call(this, key);
  if (v !== KV_STUB || !isLS(this)) return v;
  if (kvCache.has(key)) return kvCache.get(key);
  let r = null;
  for (let i = 0; i < 2 && r == null; i++) {
    try { r = String(window.LeaAndroid.kvRead(key)); } catch (_) { r = "\u0000error"; }
    if (r === "\u0000error") { r = null; window.__leaKvErr = window.__leaKvErr || {}; window.__leaKvErr[key] = Date.now(); }
    else if (r === "\u0000none") { r = null; break; }
  }
  if (r != null) { if (kvCache.size > 40) kvCache.delete(kvCache.keys().next().value); kvCache.set(key, r); }
  return r;
};
Storage.prototype.removeItem = function (key) {
  if (isLS(this) && rawGetItem.call(this, key) === KV_STUB) { kvCache.delete(key); try { window.LeaAndroid.kvDelete(key); } catch (_) {} }
  return rawRemoveItem.call(this, key);
};
/** Libère de la place : images inline → fichiers, caches jetables supprimés, gros contenus → fichiers. */
function leaFreeStorage() {
  let freed = 0;
  const keys = [];
  try { for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (_) {}
  for (const k of keys) {
    if (!/^lea\./.test(k)) continue;
    if (/^lea\.(cfModelsCache|llmTrace|profileImage\.|groqBad\.)/.test(k)) {
      freed += String(rawGetItem.call(localStorage, k) || "").length; localStorage.removeItem(k); continue;
    }
    const raw = rawGetItem.call(localStorage, k);
    if (!raw || raw === KV_STUB) continue;
    let nv = raw.indexOf("data:image") >= 0 ? moveDataImagesToFiles(k, raw) : raw;
    if (kvOk() && nv.length >= KV_MIN && kvPut(k, nv)) { freed += raw.length; continue; }
    if (nv.length < raw.length) { try { rawSetItem.call(localStorage, k, nv); freed += raw.length - nv.length; } catch (_) {} }
  }
  return freed;
}
window.leaFreeStorage = leaFreeStorage;
/** Vrai si la valeur existe dans un fichier natif (même si sa lecture vient d'échouer) : ne jamais l'écraser par du vide. */
/** Copies de secours natives d'une valeur ("bak" ou "keep"), ou null. */
window.leaKvAlt = (key, which) => {
  try {
    if (!window.LeaAndroid || typeof window.LeaAndroid.kvReadAlt !== "function") return null;
    const r = String(window.LeaAndroid.kvReadAlt(key, which));
    return r === "\u0000none" || r === "\u0000error" ? null : r;
  } catch (_) { return null; }
};
window.leaKvDropKeep = (key) => { try { window.LeaAndroid && window.LeaAndroid.kvDropKeep && window.LeaAndroid.kvDropKeep(key); } catch (_) {} };
window.leaKvStored = (key) => { try { return rawGetItem.call(localStorage, key) === KV_STUB; } catch (_) { return false; } };
let storageWarned = 0;
Storage.prototype.setItem = function (key, value) {
  if (!isLS(this)) return rawSetItem.call(this, key, value);
  let v = String(value);
  if (v.length > 2000 && v.indexOf("data:image") >= 0) v = moveDataImagesToFiles(key, v);
  const wasNative = rawGetItem.call(this, key) === KV_STUB;
  if (kvOk() && String(key).indexOf("lea.") === 0 && (v.length >= KV_MIN || wasNative) && kvPut(key, v)) return;
  if (wasNative) {
    // Écriture native ratée : on réessaie, mais on ne supprime JAMAIS le fichier existant (avant : fichier effacé
    // puis écriture refusée par le stockage plein → conversation perdue, « illisible » pour toujours).
    if (kvOk() && kvPut(key, v)) return;
    kvCache.delete(key);
    if (Date.now() - storageWarned > 60000) {
      storageWarned = Date.now();
      setTimeout(() => { try { toast("⚠️ Enregistrement impossible pour le moment : rien n'a été effacé, réessaie dans un instant.", 7000); } catch (_) {} }, 0);
    }
    throw new Error("Enregistrement impossible pour le moment (" + key + ").");
  }
  try { return rawSetItem.call(this, key, v); } catch (e) {
    leaFreeStorage();
    if (kvOk() && kvPut(key, v)) return;
    try { return rawSetItem.call(this, key, v); } catch (e2) {
      if (Date.now() - storageWarned > 60000) {
        storageWarned = Date.now();
        setTimeout(() => { try { toast("⚠️ Stockage de l'appli plein (" + leaStorageUsage() + " Mo) : supprime d'anciennes histoires ou discussions.", 7000); } catch (_) {} }, 0);
      }
      throw e2;
    }
  }
};
// Au démarrage : grosses données et images inline → fichiers (libère le stockage de la WebView)
try { if (window.LeaAndroid) leaFreeStorage(); } catch (_) {}

// ---------- Récupération automatique des images perdues ----------
// Une image enregistrée en fichier mais absente de toute galerie / discussion (perdue quand le
// stockage était plein) est rattachée à son personnage, en tête de galerie.
function recoverOrphanImages(force) {
  const a = window.LeaAndroid;
  if (!a || typeof a.listGalleryFiles !== "function" || typeof findCharacterById !== "function") return 0;
  let files = [];
  try { files = JSON.parse(String(a.listGalleryFiles() || "[]")); } catch (_) { return 0; }
  if (!files.length) return 0;
  const known = new Set();
  const re = /gallery:[A-Za-z0-9_.\-]+\/[A-Za-z0-9_.\-]+/g;
  const keys = [];
  try { for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (_) {}
  for (const k of keys) {
    if (!/^lea\./.test(k) || k === "lea.backup") continue;
    const v = localStorage.getItem(k);
    if (v && v.indexOf("gallery:") >= 0) (v.match(re) || []).forEach((g) => known.add(g));
  }
  [state.character, state.leaCharacter].forEach((c) => { if (c) [c.cover].concat(c.gallery || [], c.deletedGallery || []).forEach((g) => g && known.add(String(g))); });
  const cutoff = Date.now() - 3 * 60 * 1000; // ne pas toucher aux images en train d'être rattachées
  const byChar = {};
  for (const f of files) {
    if (!f || !f.k || known.has(f.k) || (!force && f.t > cutoff)) continue;
    const id = f.k.slice(8).split("/")[0];
    if (!id || id === "misc") continue;
    (byChar[id] = byChar[id] || []).push(f.k);
  }
  let total = 0;
  for (const id of Object.keys(byChar)) {
    if (id === "lea" && !state.leaCharacter) continue; // Léa pas encore chargée : on n'écrase pas sa galerie
    const c = findCharacterById(id);
    if (!c) continue;
    const add = byChar[id].reverse(); // les plus récentes d'abord
    const next = Object.assign({}, c, { gallery: add.concat((c.gallery || []).filter((g) => add.indexOf(g) < 0)) });
    if (!next.cover) next.cover = (c.gallery || [])[0] || add[0];
    try {
      if (id === "lea") { saveCharOverrides(next); state.leaCharacter = next; }
      else {
        const idx = (state.importedCharacters || []).findIndex((x) => String(x.id) === id);
        if (idx >= 0) { state.importedCharacters[idx] = next; localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters)); }
        else saveCastOverride(next);
      }
      if (state.character && String(state.character.id) === id) state.character = next;
      total += add.length;
    } catch (_) {}
  }
  if (total) {
    try { toast("🖼️ " + total + " image(s) retrouvée(s) et remise(s) dans les galeries", 5000); } catch (_) {}
    try { if (state.view === "profile" && typeof renderProfile === "function") renderProfile(); } catch (_) {}
  }
  return total;
}
window.leaRecoverImages = recoverOrphanImages;
/** Images encore présentes dans les sauvegardes (Téléchargements › LeaStudio) mais plus dans l'appli. */
async function recoverFromBackups(manual) {
  const a = LA();
  if (!a || typeof a.recoverFromBackups !== "function") { if (manual) toast("Disponible dans l’appli Android."); return; }
  if (manual) toast("🔎 Recherche des images dans tes sauvegardes…", 4000);
  a.recoverFromBackups();
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 1500));
    const st = String(a.recoverStatus() || "");
    if (st === "pending") continue;
    if (st.indexOf("done:") === 0) {
      let info = {}; try { info = JSON.parse(st.slice(5)); } catch (_) {}
      const n = recoverOrphanImages(true);
      if (manual || n) toast(n ? "🖼️ " + n + " image(s) récupérée(s) depuis " + info.backups + " sauvegarde(s)." : "Aucune image manquante trouvée dans " + (info.backups || 0) + " sauvegarde(s).", 6000);
      try { localStorage.setItem("lea.recoverBackups1", String(Date.now())); } catch (_) {}
      return;
    }
    if (manual) toast("✗ Récupération : " + st.replace(/^error:/, "").slice(0, 120), 5000);
    return;
  }
}
window.leaRecoverFromBackups = recoverFromBackups;
// Une fois automatiquement : rattrape les images perdues lors du passage au stockage illimité
setTimeout(() => { try { if (!localStorage.getItem("lea.recoverBackups1")) recoverFromBackups(false); } catch (_) {} }, 15000);
setTimeout(() => { try { recoverOrphanImages(); } catch (_) {} }, 9000);

function toast(text, ms) {
  let el = document.getElementById("xs-toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "xs-toast";
    el.className = "xs-toast";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add("is-on");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("is-on"), ms || 2800);
}

function openSheet(id, html) {
  closeSheet(id);
  const wrap = document.createElement("div");
  wrap.id = id;
  wrap.className = "xs-sheet";
  wrap.innerHTML = `<div class="xs-card">${html}</div>`;
  wrap.addEventListener("click", (e) => { if (e.target === wrap) closeSheet(id); });
  document.body.appendChild(wrap);
  return wrap;
}
function closeSheet(id) { const el = document.getElementById(id); if (el) el.remove(); }

// ===================== 1. Chat en arrière-plan =====================

function bgBegin(title) { try { const a = LA(); if (a && a.bgTaskBegin) a.bgTaskBegin(String(title || "")); } catch (_) {} }
function bgEnd() { try { const a = LA(); if (a && a.bgTaskEnd) a.bgTaskEnd(); } catch (_) {} }
function plainPreview(text) {
  return String(text || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "").replace(/\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim().slice(0, 300);
}
function appHidden() {
  const a = LA();
  if (document.visibilityState === "hidden") return true;
  try { if (a && a.appVisible && !a.appVisible()) return true; } catch (_) {}
  return false;
}
/** Réponse reçue : notification si l'appli n'est pas à l'écran, sinon lecture auto si activée. */
function replyArrived(c, reply) {
  if (!c) return;
  const a = LA();
  if (appHidden()) {
    try { if (a && a.notifyChatMessage) a.notifyChatMessage(String(c.id), String(c.name || ""), plainPreview(reply) || "…", ""); } catch (_) {}
  } else if (voicePrefs().auto || handsFree) {
    setTimeout(() => { speakText(reply, c); afterSpeechThenListen(); }, 800); // après l'affichage progressif
  }
  refreshBondPill(c);
}

// ===================== 3. Voix =====================

function voicePrefs() { return Object.assign({ auto: false, actions: false }, xLoad("lea.voice", {})); }
function voiceFor(c) {
  const h = xHash(c && c.id);
  const age = Number(c && c.age) || 28;
  let pitch = 1.05 + ((h % 11) - 5) / 50;
  if (age < 25) pitch += 0.07;
  if (age >= 45) pitch -= 0.1;
  const morph = String((c && c.physique && c.physique.morph) || "");
  if (/ronde|genereuse/.test(morph)) pitch -= 0.04;
  const rate = 0.96 + ((h >>> 5) % 8) / 100;
  return { seed: h % 997, pitch: Math.max(0.75, Math.min(1.35, pitch)), rate };
}
function speechText(text, withActions) {
  let t = String(text || "").replace(/<LEA_MEMORY>[\s\S]*$/i, "");
  t = withActions ? t.replace(/\*/g, "") : t.replace(/\*[^*]*\*/g, " ").replace(/\([^)]*\)/g, " ");
  t = t.replace(/\[[^\]]{1,40}\]\s*:/g, "").replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");
  return t.replace(/\s+/g, " ").trim();
}
function speakText(text, c) {
  const t = speechText(text, voicePrefs().actions);
  if (!t) { toast("Rien à lire dans ce message (que des actions)."); return false; }
  const v = voiceFor(c || state.character || {});
  const a = LA();
  if (a && a.ttsSpeak) {
    try { if (a.ttsSpeak(t, v.seed, v.pitch, v.rate)) return true; } catch (_) {}
    toast("🔊 La voix se prépare… réessaie dans une seconde.");
    return false;
  }
  if (window.speechSynthesis && window.SpeechSynthesisUtterance) {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(t);
    u.lang = "fr-FR"; u.pitch = v.pitch; u.rate = v.rate;
    window.speechSynthesis.speak(u);
    return true;
  }
  toast("Lecture vocale indisponible ici.");
  return false;
}
function isSpeaking() {
  const a = LA();
  try { if (a && a.ttsSpeaking) return !!a.ttsSpeaking(); } catch (_) {}
  return !!(window.speechSynthesis && window.speechSynthesis.speaking);
}
function stopSpeaking() {
  const a = LA();
  try { if (a && a.ttsStop) a.ttsStop(); } catch (_) {}
  try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (_) {}
}
try { const a = LA(); if (a && a.ttsAvailable) a.ttsAvailable(); } catch (_) {} // préchauffe la voix

window.leaOnDictation = function (text, error) {
  if (error) { toast(error); return; }
  if (!text) return;
  const input = document.getElementById("chat-input");
  if (!input) return;
  input.value = (input.value.trim() ? input.value.trim() + " " : "") + text;
  input.dispatchEvent(new Event("input"));
  input.focus();
};
function startDictation() {
  const a = LA();
  if (a && a.startDictation) { if (!a.startDictation()) toast("Dictée indisponible."); return; }
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) { toast("Dictée indisponible ici."); return; }
  const r = new R();
  r.lang = "fr-FR";
  r.onresult = (e) => window.leaOnDictation(e.results[0][0].transcript);
  r.onerror = () => toast("Dictée interrompue.");
  r.start();
}

// ===================== 4. Plusieurs histoires par personnage =====================

function storiesOf(id) {
  const s = xLoad("lea.stories." + id, null);
  if (s && Array.isArray(s.list) && s.list.length && s.active) return s;
  return { active: "s1", list: [{ id: "s1", title: "Histoire 1", created: Date.now() }] };
}
function saveStories(id, s) { return xSave("lea.stories." + id, s); }
function flushActiveChat(id) {
  if (!state.character || String(state.character.id) !== String(id) || !state.chat || !Array.isArray(state.chat.messages)) return true;
  try {
    const storyId = typeof getChatStoryState === "function" ? getChatStoryState(id).active : "s1";
    const snapshot = Object.assign({}, state.chat, { messages: state.chat.messages, storyId, localOnly: true });
    localStorage.setItem("lea.chat." + id, JSON.stringify(snapshot));
    if (localStorage.getItem("lea.chat." + id) === null) return false;
    state.chat = snapshot;
    return true;
  } catch (_) { return false; }
}
/**
 * Données propres à UNE histoire, en plus du chat, de la mémoire et de l'intimité : personnages secondaires, direction,
 * messages spontanés, invitée, archive complète de la mémoire. Avant, elles restaient en place quand on changeait
 * d'histoire et passaient d'une histoire à l'autre (personnages ou souvenirs d'une autre histoire).
 */
function storyExtraKeys(id) {
  return { npcs: "lea.npcs." + id, direction: "lea.direction." + id, spont: "lea.spont." + id,
    guest: "lea.guest." + id, memArchive: "lea.memory." + id + ".archive" };
}
function storyExtras(id) {
  const out = {};
  const keys = storyExtraKeys(id);
  Object.keys(keys).forEach((k) => { const v = localStorage.getItem(keys[k]); if (v !== null) out[k] = v; });
  return out;
}
function applyStoryExtras(id, extra) {
  const keys = storyExtraKeys(id);
  Object.keys(keys).forEach((k) => {
    try {
      if (extra && extra[k] != null) localStorage.setItem(keys[k], extra[k]);
      else localStorage.removeItem(keys[k]);
    } catch (_) {}
  });
}
/** L'histoire active vit dans lea.chat.<id> / lea.memory.<id> ; les autres sont rangées à part. */
function archiveActiveStory(id, s) {
  if (!flushActiveChat(id)) return false;
  const chatValue = localStorage.getItem("lea.chat." + id);
  const payload = {
    chat: chatValue,
    memory: localStorage.getItem("lea.memory." + id),
    etat: localStorage.getItem("lea.memory." + id + ".etat"),
    bond: localStorage.getItem("lea.bond." + id),
    extra: storyExtras(id),
  };
  const key = "lea.storydata." + id + "." + s.active;
  if (!xSave(key, payload)) return false;
  const saved = xLoad(key, null);
  if (!saved || (payload.chat !== null && !saved.chat)) return false;
  if (payload.chat) {
    try {
      const before = typeof payload.chat === "string" ? JSON.parse(payload.chat) : payload.chat;
      const after = typeof saved.chat === "string" ? JSON.parse(saved.chat) : saved.chat;
      if (!before || !after || !Array.isArray(after.messages) ||
          JSON.stringify(after) !== JSON.stringify(before)) return false;
    } catch (_) { return false; }
  }
  return true;
}
function restoreStory(id, sid, keepArchive = false) {
  const key = "lea.storydata." + id + "." + sid;
  const d = xLoad(key, null);
  let chat;
  try {
    chat = d && d.chat
      ? (typeof d.chat === "string" ? JSON.parse(d.chat) : Object.assign({}, d.chat))
      : { messages: [] };
    chat.messages = Array.isArray(chat.messages) ? chat.messages : [];
    chat.storyId = String(sid);
    chat.localOnly = true;
  } catch (_) {
    // Une archive illisible doit rester disponible pour récupération manuelle.
    return false;
  }
  try {
    const serializedChat = JSON.stringify(chat);
    localStorage.setItem("lea.chat." + id, serializedChat);
    const storedChat = JSON.parse(localStorage.getItem("lea.chat." + id) || "null");
    if (!storedChat || String(storedChat.storyId || "") !== String(sid) ||
        !Array.isArray(storedChat.messages) || JSON.stringify(storedChat) !== serializedChat) return false;

    const memoryKey = "lea.memory." + id;
    if (d && d.memory != null) {
      localStorage.setItem(memoryKey, d.memory);
      if (localStorage.getItem(memoryKey) === null) return false;
    } else localStorage.removeItem(memoryKey);
    // État de l'histoire (mémoire structurée) : propre à chaque histoire
    if (d && d.etat != null) localStorage.setItem(memoryKey + ".etat", d.etat);
    else localStorage.removeItem(memoryKey + ".etat");

    const bondKey = "lea.bond." + id;
    if (d && d.bond != null) {
      localStorage.setItem(bondKey, d.bond);
      if (localStorage.getItem(bondKey) === null) return false;
    } else localStorage.removeItem(bondKey);
    applyStoryExtras(id, d && d.extra);
  } catch (_) { return false; }

  // Ne supprimer l'archive qu'après validation du changement d'histoire.
  if (d && !keepArchive) localStorage.removeItem(key);
  return true;
}
function reopenChat() {
  state.chat = { messages: [] };
  state.chatListMode = false;
  if (state.view === "chat") renderChat(); else showView("chat");
}
function switchStory(c, sid) {
  const id = String(c.id);
  const s = storiesOf(id);
  const archiveKey = "lea.storydata." + id + "." + sid;

  // Ancienne version : une histoire s1 pouvait être archivée alors que l'index
  // retombait sur s1 par défaut. L'identifiant semblait actif, mais le chat était vide.
  if (String(sid) === String(s.active)) {
    const archived = xLoad(archiveKey, null);
    if (!archived || !archived.chat) return false;
    let archivedChat;
    let currentChat;
    try {
      archivedChat = typeof archived.chat === "string" ? JSON.parse(archived.chat) : archived.chat;
      currentChat = JSON.parse(localStorage.getItem("lea.chat." + id) || '{"messages":[]}');
    } catch (_) {
      toast("Cette ancienne conversation est illisible ; l'archive a été conservée.", 5000);
      return false;
    }
    const archivedMessages = Array.isArray(archivedChat && archivedChat.messages) ? archivedChat.messages : [];
    const currentMessages = Array.isArray(currentChat && currentChat.messages) ? currentChat.messages : [];
    const latestOf = (messages) => messages.reduce((max, message) => {
      const ts = Number(message && message.ts) || Date.parse(message && message.ts) || 0;
      return Math.max(max, ts);
    }, 0);
    const archiveIsNewer = archivedMessages.length > currentMessages.length ||
      latestOf(archivedMessages) > latestOf(currentMessages);

    if (currentMessages.length && !archiveIsNewer) return false;

    // Si le chat actif contient déjà des messages plus récents, les sauvegarder
    // sous un identifiant de récupération avant de restaurer l'archive.
    if (currentMessages.length) {
      let recoveryId = "recovery-" + Date.now().toString(36);
      while (s.list.some((item) => String(item && item.id) === recoveryId) ||
             localStorage.getItem("lea.storydata." + id + "." + recoveryId) !== null) {
        recoveryId += "x";
      }
      const recoveryPayload = {
        chat: JSON.stringify(Object.assign({}, currentChat, { storyId: recoveryId, localOnly: true })),
        memory: localStorage.getItem("lea.memory." + id),
        etat: localStorage.getItem("lea.memory." + id + ".etat"),
        bond: localStorage.getItem("lea.bond." + id),
        extra: storyExtras(id),
      };
      const recoveryKey = "lea.storydata." + id + "." + recoveryId;
      if (!xSave(recoveryKey, recoveryPayload)) {
        toast("Impossible de protéger la conversation active ; aucune restauration n'a été effectuée.", 5000);
        return false;
      }
      const verified = xLoad(recoveryKey, null);
      if (!verified || !verified.chat) {
        toast("La copie de sécurité n'a pas pu être vérifiée ; l'archive reste intacte.", 5000);
        return false;
      }
      s.list.push({ id: recoveryId, title: "Conversation récupérée", created: Date.now() });
      if (!saveStories(id, s)) {
        toast("La copie de sécurité existe, mais son index n'a pas pu être enregistré. Réessaie.", 5000);
        return false;
      }
    }

    if (!restoreStory(id, sid, true)) {
      toast("Restauration incomplète : l'archive originale et la copie de sécurité sont conservées.", 5000);
      return false;
    }
    // Keep the original archive as a second recovery copy after restoration.
    cancelSpontFor(id);
    reopenChat();
    return true;
  }

  if (!archiveActiveStory(id, s)) {
    toast("Sauvegarde impossible : l'histoire actuelle est conservée, aucun changement n'a été effectué.", 5000);
    return false;
  }
  const previous = s.active;
  if (!restoreStory(id, sid, true)) {
    restoreStory(id, previous);
    toast("Restauration incomplète : l'ancienne conversation a été préservée.", 5000);
    return false;
  }
  s.active = sid;
  if (!saveStories(id, s)) {
    s.active = previous;
    restoreStory(id, previous);
    toast("Impossible d'enregistrer le changement d'histoire. Les deux archives sont conservées.", 5000);
    return false;
  }
  // Keep the validated archive as a second recovery copy; the active chat
  // can be resumed while the original snapshot remains available for recovery.
  cancelSpontFor(id);
  reopenChat();
  return true;
}
function newStory(c) {
  const id = String(c.id);
  const s = storiesOf(id);
  if (!archiveActiveStory(id, s)) {
    toast("Sauvegarde impossible : ta conversation actuelle n'a pas été modifiée.", 5000);
    return;
  }
  const previous = s.active;
  const sid = "s" + Date.now().toString(36);
  const blankChat = JSON.stringify({ messages: [], storyId: sid, localOnly: true });
  try {
    localStorage.setItem("lea.chat." + id, blankChat);
    const stored = JSON.parse(localStorage.getItem("lea.chat." + id) || "null");
    if (!stored || String(stored.storyId || "") !== sid || !Array.isArray(stored.messages)) throw new Error("chat non vérifié");
    localStorage.removeItem("lea.memory." + id);
    localStorage.removeItem("lea.bond." + id);
    applyStoryExtras(id, null); // nouvelle histoire : ni personnages secondaires ni souvenirs d'une autre
  } catch (_) {
    restoreStory(id, previous);
    toast("Nouvelle histoire annulée : l'ancienne conversation a été restaurée.", 5000);
    return;
  }
  s.list.push({ id: sid, title: "Histoire " + (s.list.length + 1), created: Date.now() });
  s.active = sid;
  if (!saveStories(id, s)) {
    s.active = previous;
    restoreStory(id, previous);
    toast("Impossible d'enregistrer la nouvelle histoire. L'ancienne conversation a été restaurée.", 5000);
    return;
  }
  cancelSpontFor(id);
  reopenChat();
}
function deleteStory(c, sid) {
  const id = String(c.id);
  const s = storiesOf(id);
  if (s.list.length <= 1) { toast("C’est ta seule histoire : utilise ↺ pour la recommencer."); return; }
  const item = s.list.find((x) => x.id === sid);
  if (!confirm("Supprimer « " + (item ? item.title : "cette histoire") + " » ? La conversation et sa mémoire seront effacées.")) return;
  const previous = s.active;
  const other = sid === s.active ? s.list.find((x) => x.id !== sid) : null;
  if (sid === s.active) {
    if (!other || !archiveActiveStory(id, s) || !restoreStory(id, other.id, true)) {
      restoreStory(id, previous);
      toast("Impossible de restaurer l'autre histoire : aucune conversation n'a été supprimée.", 5000);
      return;
    }
  }
  const next = {
    active: sid === previous ? other.id : previous,
    list: s.list.filter((x) => x.id !== sid),
  };
  if (!saveStories(id, next)) {
    if (sid === previous) restoreStory(id, previous);
    toast("La liste des histoires n'a pas pu être enregistrée. Les conversations sont conservées.", 5000);
    return;
  }
  if (sid === previous) {
    localStorage.removeItem("lea.storydata." + id + "." + previous);
    localStorage.removeItem("lea.storydata." + id + "." + other.id);
    s.active = other.id;
    s.list = next.list;
    state.chat = { messages: [] };
  } else {
    localStorage.removeItem("lea.storydata." + id + "." + sid);
    s.list = next.list;
  }
  if (state.view === "chat") renderChat();
  openStoriesSheet(c);
}
function storyPreview(id, s, item) {
  let msgs = [];
  if (item.id === s.active) msgs = (state.chat && state.chat.messages) || xLoad("lea.chat." + id, { messages: [] }).messages || [];
  else {
    const d = xLoad("lea.storydata." + id + "." + item.id, null);
    try { msgs = (d && d.chat ? JSON.parse(d.chat).messages : []) || []; } catch (_) { msgs = []; }
  }
  const last = msgs[msgs.length - 1];
  return { count: msgs.length, text: last ? plainPreview(last.content).slice(0, 80) : "Pas encore commencée" };
}
function openStoriesSheet(c) {
  const id = String(c.id);
  const s = storiesOf(id);
  const vp = voicePrefs();
  const rows = s.list.map((item) => {
    const p = storyPreview(id, s, item);
    const on = item.id === s.active;
    return `<div class="xs-story${on ? " is-on" : ""}">
      <button type="button" class="xs-story-main" data-x="story-open" data-sid="${escapeHtml(item.id)}">
        <strong>${on ? "▶ " : ""}${escapeHtml(item.title)}</strong>
        <span>${p.count} message${p.count > 1 ? "s" : ""} · ${escapeHtml(p.text)}</span>
      </button>
      <button type="button" class="xs-icon" data-x="story-rename" data-sid="${escapeHtml(item.id)}" aria-label="Renommer">✏️</button>
      <button type="button" class="xs-icon" data-x="story-del" data-sid="${escapeHtml(item.id)}" aria-label="Supprimer">🗑️</button>
    </div>`;
  }).join("");
  openSheet("xs-stories", `
    <h2>📚 Histoires avec ${escapeHtml(String(c.name || "").split(/\s+/)[0])}</h2>
    <p class="hint">Chaque histoire a sa propre conversation et sa propre mémoire.</p>
    <div class="xs-list">${rows}</div>
    <button type="button" class="btn btn-primary" data-x="story-new">＋ Nouvelle histoire</button>
    <h2 style="margin-top:18px">🔊 Voix</h2>
    <label class="xs-switch"><input type="checkbox" id="xs-voice-auto"${vp.auto ? " checked" : ""} /> Lire les réponses à voix haute automatiquement</label>
    <label class="xs-switch"><input type="checkbox" id="xs-voice-actions"${vp.actions ? " checked" : ""} /> Lire aussi les actions et les pensées</label>
    <p class="hint">Chaque personnage a sa voix (hauteur et débit selon son âge et sa fiche). Touche 🔊 sous un message pour l’écouter, 🎤 pour dicter.</p>
    <button type="button" class="btn btn-secondary" data-x="handsfree">${handsFree ? "🎧 Arrêter le mode mains libres" : "🎧 Mode mains libres (tu parles, elle répond à voix haute)"}</button>
    <h2 style="margin-top:18px">🧠 Compréhension</h2>
    ${(() => {
      const e = window.leaLoadEtat ? window.leaLoadEtat(id) : {};
      const row = (k, v) => v ? `<li><strong>${k}</strong> ${escapeHtml(v)}</li>` : "";
      const pers = Object.keys(e.personnes || {});
      const body = row("Lieu :", (e.lieu || "") + (e.chez ? " (chez " + e.chez + ")" : "")) + row("Elle porte :", e.elle_porte) + row("Tu portes :", e.il_porte) +
        row("Position :", e.position) + row("En cours :", e.acte) + row("Entre vous :", e.relation) +
        (pers.length ? `<li><strong>Personnes :</strong> ${pers.map((n) => escapeHtml(n + " = " + e.personnes[n])).join(" ; ")}</li>` : "") +
        ((e.premieres || []).length ? `<li><strong>Premières fois :</strong> ${escapeHtml(e.premieres.join(" · "))}</li>` : "");
      return `<p class="hint">État de l’histoire, tenu à jour à chaque réponse (sans appel en plus) et envoyé avec chaque message :</p>` +
        (body ? `<ul class="bond-list">${body}</ul>` : `<p class="hint">Il se remplira dès les prochaines réponses.</p>`) +
        `<label class="hint" for="xs-etat-pers">Corriger ou ajouter une personne : <em>Prénom = qui c’est</em> (une par ligne)</label>
        <textarea id="xs-etat-pers" rows="3" style="width:100%" placeholder="Sophie = ma fille, ta compagne&#10;Marc = mon mari">${escapeHtml(pers.map((n) => n + " = " + e.personnes[n]).join("\n"))}</textarea>
        <button type="button" class="btn btn-secondary btn-mini" data-x="etat-reset">Effacer l’état (lieu, tenues, position)</button>`;
    })()}
    <label class="hint" for="xs-lore"><strong>Souvenirs de ${escapeHtml(String(c.name || "").split(/\s+/)[0])}</strong> — une ligne par souvenir : <em>mots-clés : le fait</em>. Rappelé seulement quand un mot-clé apparaît dans la conversation.</label>
    <textarea id="xs-lore" rows="5" style="width:100%" placeholder="Claire, ta compagne, ma fille : Claire est la fille d’Hélène et la compagne du joueur.&#10;restaurant, Chez Paul : leur premier dîner a eu lieu chez Paul.">${escapeHtml((() => { try { return localStorage.getItem("lea.lore." + id) || ""; } catch (_) { return ""; } })())}</textarea>
    <h2 style="margin-top:18px">💞 Complicité</h2>
    <p class="hint">${(() => { const b = window.leaBond ? window.leaBond(id) : { score: 0, label: "" }; return "Niveau actuel : <strong>" + escapeHtml(b.label) + "</strong> (" + b.score + "/100). Elle s’ouvre peu à peu selon vos échanges : gentillesse, humour et écoute rapprochent, la grossièreté éloigne. Chaque histoire a sa propre complicité."; })()}</p>
    <button type="button" class="btn btn-secondary" data-x="chat-delete">🗑️ Supprimer cette conversation</button>
    <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-stories">Fermer</button>`);
  const save = () => xSave("lea.voice", {
    auto: document.getElementById("xs-voice-auto").checked,
    actions: document.getElementById("xs-voice-actions").checked,
  });
  document.getElementById("xs-voice-auto").onchange = save;
  document.getElementById("xs-voice-actions").onchange = save;
  const ep = document.getElementById("xs-etat-pers");
  if (ep) ep.onchange = ep.onblur = () => {
    const key = "lea.memory." + id + ".etat";
    let e = {}; try { e = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (_) { e = {}; }
    e.personnes = {};
    String(ep.value || "").split(/\n+/).forEach((l) => { const m = l.match(/^\s*([^=:]{1,40}?)\s*[=:]\s*(.{2,140})$/); if (m) e.personnes[m[1].trim()] = m[2].trim(); });
    try { localStorage.setItem(key, JSON.stringify(e)); } catch (_) {}
  };
  const er = document.querySelector("[data-x=etat-reset]");
  if (er) er.onclick = () => {
    const key = "lea.memory." + id + ".etat";
    let e = {}; try { e = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (_) { e = {}; }
    ["lieu", "chez", "elle_porte", "il_porte", "position", "acte"].forEach((k) => { delete e[k]; });
    try { localStorage.setItem(key, JSON.stringify(e)); } catch (_) {}
    toast("État effacé : il se refera aux prochaines réponses.");
  };
  const lore = document.getElementById("xs-lore");
  lore.onchange = lore.onblur = () => { try { localStorage.setItem("lea.lore." + id, String(lore.value || "").slice(0, 6000)); } catch (_) {} };
}
function aiAssist() { try { return Object.assign({ analyse: true, relecteur: true }, JSON.parse(localStorage.getItem("lea.aiAssist") || "{}")); } catch (_) { return { analyse: true, relecteur: true }; } }

// ===================== Outils de scène (🎬) =====================
/** Bifurcation : copie de l'histoire en cours (conversation, mémoire, complicité) pour tester une autre suite. */
function branchStory(c) {
  const id = String(c.id);
  const s = storiesOf(id);
  if (!archiveActiveStory(id, s)) { toast("Bifurcation impossible : sauvegarde de l’histoire en cours refusée.", 5000); return; }
  const cur = s.list.find((x) => x.id === s.active);
  const sid = "s" + Date.now().toString(36);
  try {
    const chat = Object.assign({}, state.chat || { messages: [] }, { storyId: sid, localOnly: true });
    chat.messages = (chat.messages || []).map((m) => Object.assign({}, m));
    localStorage.setItem("lea.chat." + id, JSON.stringify(chat));
  } catch (_) { restoreStory(id, s.active, true); toast("Bifurcation annulée.", 4000); return; }
  s.list.push({ id: sid, title: (cur ? cur.title : "Histoire") + " · autre suite", created: Date.now() });
  s.active = sid;
  saveStories(id, s);
  reopenChat();
  toast("🌿 Nouvelle branche créée : l’histoire d’origine est gardée dans 📚.", 4000);
}
function sceneToolsSheet(c) {
  const id = String(c.id);
  const first = String(c.name || "Elle").split(" ")[0];
  const get = (k) => { try { return localStorage.getItem(k) || ""; } catch (_) { return ""; } };
  const guestId = get("lea.guest." + id);
  const guest = guestId && window.leaFindChar ? window.leaFindChar(guestId) : null;
  openSheet("xs-scene", `
    <h2>🎬 Outils de scène</h2>
    <h3>🧭 Direction de scène</h3>
    <p class="hint">Une consigne que ${escapeHtml(first)} suit sans la citer : humeur, rythme, rebondissement voulu… (ex. « ce soir elle est jalouse », « on prend notre temps », « elle a un secret à avouer »).</p>
    <textarea id="xs-direction" rows="3" class="xs-input" placeholder="Laisse vide pour la laisser libre">${escapeHtml(get("lea.direction." + id))}</textarea>
    <h3>📘 Carnet d’univers</h3>
    <p class="hint">Faits de votre histoire, un par ligne : <code>mot-clé : description</code>. L’entrée est rappelée quand le mot-clé apparaît dans la conversation ; commence la ligne par <code>*</code> pour qu’elle soit toujours rappelée.</p>
    <textarea id="xs-lorebook" rows="5" class="xs-input" placeholder="Marc : son mari, commercial, rentre le vendredi&#10;* chalet : votre refuge secret dans les Alpes">${escapeHtml(get("lea.lorebook." + id))}</textarea>
    <h3>🙋 Ton apparence</h3>
    <p class="hint">Utilisée dans ses descriptions et dans les illustrations manga où tu apparais (en anglais de préférence, ex. « tall, short brown hair, beard »).</p>
    <input id="xs-userlooks" class="xs-input" value="${escapeHtml(get("lea.userLooks"))}" placeholder="tall, short dark hair, stubble" />
    <h3>👥 Scène à plusieurs</h3>
    <p class="hint">${guest ? "<strong>" + escapeHtml(guest.name) + "</strong> participe à la scène." : "Invite un autre personnage : les deux jouent la scène ensemble, chacune avec sa voix."}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-secondary" data-x="guest-pick">${guest ? "🔁 Changer d’invitée" : "➕ Inviter un personnage"}</button>
      ${guest ? '<button type="button" class="btn btn-secondary" data-x="guest-clear">✕ Retirer</button>' : ""}
    </div>
    <h3>👤 Personnage improvisé</h3>
    <p class="hint">Fais entrer quelqu’un dans la scène (vendeuse, serveuse, voisin…) : ${escapeHtml(first)} le joue aussi, avec sa propre voix. Tu peux aussi simplement l’introduire dans ton message (*une serveuse s’approche*).</p>
    <div id="xs-npc-list">${npcListHtml(id)}</div>
    <input id="xs-npc-name" class="xs-input" placeholder="Prénom (facultatif : elle en inventera un)" />
    <input id="xs-npc-role" class="xs-input" placeholder="Rôle : vendeuse de lingerie, serveuse du restaurant…" />
    <input id="xs-npc-desc" class="xs-input" placeholder="Caractère / apparence (facultatif) : taquine, la trentaine, rousse…" />
    <button type="button" class="btn btn-secondary" data-x="npc-add">➕ Faire entrer ce personnage</button>
    <h3>🌿 Autre suite</h3>
    <p class="hint">Copie l’histoire en cours pour essayer une autre direction ; l’original reste dans 📚.</p>
    <button type="button" class="btn btn-secondary" data-x="story-branch">🌿 Bifurquer ici</button>
    <h3>📞 Appel</h3>
    <button type="button" class="btn btn-secondary" data-x="handsfree">${typeof handsFree !== "undefined" && handsFree ? "📞 Raccrocher" : "📞 L’appeler (mains libres : tu parles, elle répond à voix haute)"}</button>
    <div class="btn-row" style="margin-top:14px">
      <button type="button" class="btn btn-primary" data-x="scene-save">Enregistrer</button>
      <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-scene">Fermer</button>
    </div>`);
}
function npcsOf(id) { try { const a = JSON.parse(localStorage.getItem("lea.npcs." + id) || "[]"); return Array.isArray(a) ? a : []; } catch (_) { return []; } }
function npcListHtml(id) {
  const list = npcsOf(id);
  if (!list.length) return "";
  return '<div class="xs-list">' + list.map((n, i) =>
    `<div class="xs-story"><span class="xs-story-main"><strong>${escapeHtml(n.name || "Sans prénom")}</strong><span>${escapeHtml([n.role, n.desc].filter(Boolean).join(" · "))}</span></span>` +
    `<button type="button" class="xs-icon" data-x="npc-del" data-i="${i}" aria-label="Retirer">✕</button></div>`).join("") + "</div>";
}
function npcAdd(c) {
  const id = String(c.id);
  const v = (k) => ((document.getElementById(k) || {}).value || "").trim();
  const n = { name: v("xs-npc-name"), role: v("xs-npc-role"), desc: v("xs-npc-desc") };
  if (!n.name && !n.role) { toast("Indique au moins un prénom ou un rôle.", 2500); return; }
  const list = npcsOf(id); list.push(n);
  try { localStorage.setItem("lea.npcs." + id, JSON.stringify(list.slice(-6))); } catch (_) {}
  closeSheet("xs-scene");
  // Le personnage entre dans la scène : une ligne de narration envoyée comme message du joueur
  const input = document.getElementById("chat-input");
  if (input) {
    input.value = "*" + (n.name ? n.name : "Une " + (n.role || "inconnue")) + (n.name && n.role ? ", " + n.role + "," : "") + " entre dans la scène.*";
    if (typeof sendMessage === "function") sendMessage();
  }
}
function sceneToolsSave(c) {
  const id = String(c.id);
  const set = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (_) {} };
  set("lea.direction." + id, (document.getElementById("xs-direction") || {}).value.trim());
  set("lea.lorebook." + id, (document.getElementById("xs-lorebook") || {}).value.trim());
  set("lea.userLooks", (document.getElementById("xs-userlooks") || {}).value.trim());
  closeSheet("xs-scene");
  toast("🎬 Outils de scène enregistrés.", 2500);
}
function guestPicker(c) {
  const id = String(c.id);
  const all = (state.castCharacters || []).filter((x) => x && String(x.id) !== id && Number(x.age) >= 18);
  const favs = new Set(Object.keys((typeof favoriteIds === "function" ? favoriteIds() : {}) || {}));
  const recent = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i) || ""; if (k.startsWith("lea.chat.")) recent.push(k.slice(9)); }
  const pick = all.filter((x) => recent.includes(String(x.id)) || favs.has(String(x.id))).slice(0, 60);
  const list = (pick.length ? pick : all.slice(0, 60)).map((x) =>
    `<button type="button" class="xs-story-main" data-x="guest-set" data-gid="${escapeHtml(String(x.id))}"><strong>${escapeHtml(x.name)}</strong><span>${escapeHtml(String(x.age))} ans · ${escapeHtml(String(x.title || "").slice(0, 60))}</span></button>`).join("");
  openSheet("xs-guest", `<h2>👥 Inviter dans la scène</h2>
    <p class="hint">Tes conversations récentes et favorites. Elle arrive dans la scène en cours.</p>
    <input id="xs-guest-q" class="xs-input" placeholder="Chercher un prénom…" />
    <div class="xs-list" id="xs-guest-list">${list}</div>
    <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-guest">Fermer</button>`);
  const q = document.getElementById("xs-guest-q");
  if (q) q.oninput = () => {
    const t = q.value.trim().toLowerCase();
    const res = (t ? all.filter((x) => String(x.name).toLowerCase().includes(t)) : pick).slice(0, 60);
    document.getElementById("xs-guest-list").innerHTML = res.map((x) =>
      `<button type="button" class="xs-story-main" data-x="guest-set" data-gid="${escapeHtml(String(x.id))}"><strong>${escapeHtml(x.name)}</strong><span>${escapeHtml(String(x.age))} ans · ${escapeHtml(String(x.title || "").slice(0, 60))}</span></button>`).join("");
  };
}
/** 📷 : photo réaliste de la scène, ou illustration manga de la scène (elle et toi). */
function scenePhotoChooser(c) {
  openSheet("xs-photo", `<h2>📷 Image de la scène</h2>
    <button type="button" class="btn btn-primary" data-x="scene-photo">📷 Photo de ${escapeHtml(String(c.name || "elle").split(" ")[0])} (réaliste, habillée)</button>
    <button type="button" class="btn btn-secondary" data-x="scene-manga">🎨 Illustration manga de la scène (elle et toi, peut être explicite)</button>
    <p class="hint">L’illustration est dessinée d’après la conversation en cours (positions, tenues, lieu), sans photo de référence, sur AI Horde (gratuit). Les deux personnages sont toujours des adultes.</p>
    <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-photo">Fermer</button>`);
}
/** Erreur d'image : le motif exact d'un refus d'AI Horde passe en premier (sinon il était coupé). */
function imageErrorText(e, max) {
  const m = String((e && e.message) || e || "");
  const motif = m.match(/Motif AI Horde : « ([\s\S]*?) »/);
  // « Cloudflare : clé… » était coupé avant la raison (clé refusée ? quota ? filtre ?) : chaque moteur a sa phrase, entière
  const cf = m.match(/(?:\| |^)Cloudflare\s*:\s*([\s\S]+)$/);
  const cfTxt = cf ? "Cloudflare : " + cf[1].trim().slice(0, 420) + (/filtre/.test(cf[1]) ? " (tenue ou pose qu'il n'accepte pas)" : "") : "";
  const horde = motif ? (/nsfw/.test(motif[1]) ? "AI Horde a censuré l'image (« nsfw » : trop osée pour une photo habillée, essaie une autre tenue ou une autre pose)" : "refus d'AI Horde — " + motif[1])
    : cf ? m.slice(0, cf.index).replace(/^AI Horde:\s*/, "").trim().slice(0, 200) : "";
  if (motif || cf) return [horde, cfTxt].filter(Boolean).join(" · ");
  return m.slice(0, max || 200);
}
/**
 * Couleurs d'une illustration manga, dans l'app (testable ici, contrairement au code Android). Une image dont la peau a déjà une
 * teinte naturelle n'est PAS touchée : l'ancienne version ramenait toutes les peaux vers la même teinte rosée, pixel par pixel ;
 * elle refroidissait des images justes et transformait une image brûlée en peau lilas à liserés jaunes. Une vraie teinte est
 * corrigée d'un seul décalage pour toute l'image. Une image brûlée par le serveur est laissée telle quelle, et c'est dit.
 * Renvoie { key, note } — la nouvelle clé remplace l'ancienne (fiche « Scène comprise » recopiée).
 */
/** Mesure et décision, sur des pixels RGBA : { note, dcb, dcr, gamma, lum } ; dcb = dcr = 0 et gamma = 1 : rien à faire. */
function mangaColorPlan(px) {
  let scb = 0, scr = 0, n = 0, sl = 0, nl = 0, colored = 0, green = 0, hot = 0, lilac = 0;
  for (let i = 0; i < px.length; i += 8) {
    const r = px[i], g = px[i + 1], b = px[i + 2], y = 0.299 * r + 0.587 * g + 0.114 * b; sl += y; nl++;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b, ch = Math.hypot(cb - 128, cr - 128);
    if (ch > 60) hot++; if (y < 50 || y > 240 || ch <= 10) continue;
    colored++; if (g > r + 12 && g > b + 12) { green++; continue; }
    if (y > 95) { scb += cb; scr += cr; n++; if (cb > 130 && cr > 130) lilac++; }
  }
  const lum = sl / Math.max(1, nl), L = Math.round(lum), none = { dcb: 0, dcr: 0, gamma: 1, lum: L }; if (n < 1000) return Object.assign(none, { note: "🎨 couleurs d'origine" });
  // Peau manga naturelle, claire ou foncée, au soleil ou à l'ombre : autour de Cb 110 / Cr 147
  const mcb = scb / n - 110, mcr = scr / n - 147, d = Math.hypot(mcb, mcr), burnt = hot / Math.max(1, nl) > 0.3 || green / Math.max(1, colored) > 0.35 && (d > 14 || lilac / n > 0.25); // un jardin est vert sans être faux
  if (burnt) return Object.assign(none, { note: "⚠️ couleurs brûlées par le serveur : touche 🔁 Refaire" });
  const k = d > 18 ? (d - 9) / d * 0.85 : 0, c = (v) => Math.max(-30, Math.min(30, v)), dark = lum < 65;
  if (!k && !dark) return Object.assign(none, { note: "🎨 couleurs d'origine" });
  return { dcb: c(mcb * k), dcr: c(mcr * k), gamma: dark ? Math.max(0.65, Math.log(85 / 255) / Math.log(Math.max(8, lum) / 255)) : 1, lum: L, note: (k ? "🎨 teinte corrigée" : "🎨 image éclaircie") + " (lum. " + L + ")" };
}
async function leaFixMangaColors(key, charId) {
  const A = window.LeaAndroid;
  if (!key || String(key).indexOf("gallery:") !== 0 || !A || !A.loadGalleryImage || !A.saveGalleryImage) return { key, note: "" };
  try {
    const d = A.loadGalleryImage(key);
    if (!d || d.length < 100) return { key, note: "🎨 image illisible" };
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = d; });
    const w = img.naturalWidth, h = img.naturalHeight;
    const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
    const cx = cv.getContext("2d"); cx.drawImage(img, 0, 0);
    const id = cx.getImageData(0, 0, w, h), px = id.data, P = mangaColorPlan(px), note = P.note;
    if (!P.dcb && !P.dcr && P.gamma === 1) return { key, note };
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2], y0 = 0.299 * r + 0.587 * g + 0.114 * b, y = 255 * Math.pow(y0 / 255, P.gamma);
      // Le même décalage partout (pas de liseré), adouci vers le blanc et le noir purs
      const e = Math.max(0, Math.min(1, (250 - y0) / 40)) * Math.max(0, Math.min(1, y0 / 40));
      const cb = -0.168736 * r - 0.331264 * g + 0.5 * b - P.dcb * e, cr = 0.5 * r - 0.418688 * g - 0.081312 * b - P.dcr * e;
      px[i] = y + 1.402 * cr; px[i + 1] = y - 0.344136 * cb - 0.714136 * cr; px[i + 2] = y + 1.772 * cb;
    }
    cx.putImageData(id, 0, 0);
    const out = cv.toDataURL("image/jpeg", 0.93);
    const nk = A.saveGalleryImage(charId, out);
    if (!nk || String(nk).indexOf("gallery:") !== 0) return { key, note: "🎨 correction non enregistrée" };
    try { window.leaSaveImgMeta(nk, Object.assign({}, imgMeta(key) || {}, { wb: note })); } catch (_) {}
    try { if (A.deleteGalleryImage) A.deleteGalleryImage(key); } catch (_) {}
    return { key: nk, note };
  } catch (e) {
    return { key, note: "🎨 correction impossible (" + String((e && e.message) || e).slice(0, 60) + ")" };
  }
}
/** Fiche « Scène comprise » : note du résultat de la correction des couleurs. */
function noteImgWb(key, note) {
  if (!note) return;
  try { window.leaSaveImgMeta(key, Object.assign({}, imgMeta(key) || {}, { wb: note })); } catch (_) {}
}
/** 🎨 Illustration manga de la scène : ajoutée à la file (chaque appui = une image en plus). */
function generateMangaScene(c) { enqueueImageJob("manga", c); }
async function runMangaSceneJob(c) {
  const charId = String(c.id);
  const typing = document.getElementById("chat-typing");
  if (typing) { typing.classList.remove("hidden"); typing.textContent = "🎨 Illustration de la scène en cours… (AI Horde, 5 à 20 min aux heures chargées)"; }
  try {
    const st = Object.assign({}, loadSettings() || {});
    const res = await api("/api/image/anime-scene", { method: "POST", body: JSON.stringify({
      character: Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true }),
      memory: loadRoleplayMemoryFor(charId), messages: (window.leaSceneMessages ? window.leaSceneMessages(chatMessagesFor(charId)) : chatMessagesFor(charId)).slice(-8), settings: st }) });
    if (!res || !res.image) throw new Error((res && res.error) || "pas d’image");
    const fixed = await leaFixMangaColors(persistGeneratedImage(charId, res.image), charId);
    const stored = fixed.key;
    noteImgWb(stored, fixed.note);
    persistImageToCharacter(charId, stored, c);
    appendSceneImageToChat(charId, stored);
  } catch (e) {
    toast("🎨 Illustration non générée : " + imageErrorText(e, 220), 15000);
  } finally {
    if (typing) { typing.classList.add("hidden"); typing.textContent = ""; }
  }
}

/** Actions sur un message : modifier / supprimer / changer de version. */
function messageAction(x, ts) {
  const c = state.character;
  if (!c || !state.chat || state.sending) return;
  const msgs = state.chat.messages || [];
  const i = msgs.findIndex((m) => Number(m.ts) === ts);
  if (i < 0) return;
  const m = msgs[i];
  const save = () => { try { localStorage.setItem("lea.chat." + c.id, JSON.stringify(state.chat)); } catch (_) {} };
  if (x === "msg-del") {
    if (!confirm("Supprimer ce message ?")) return;
    msgs.splice(i, 1); save(); paintMessages(); return;
  }
  if (x === "msg-edit") {
    const t = prompt("Modifier ton message :", m.content || "");
    if (t == null || !t.trim() || t.trim() === m.content) return;
    m.content = t.trim();
    const lastUser = [...msgs].reverse().find((z) => z.role === "user");
    save();
    if (lastUser === m && confirm("Lui faire répondre à nouveau à ce message modifié ?")) sendMessage({ regenerate: true });
    else paintMessages();
    return;
  }
  if ((x === "alt-prev" || x === "alt-next") && Array.isArray(m.alts) && m.alts.length > 1) {
    let k = Number(m.altIndex) || 0;
    k = (k + (x === "alt-next" ? 1 : -1) + m.alts.length) % m.alts.length;
    m.altIndex = k; m.content = m.alts[k];
    save(); paintMessages();
  }
}

// ===================== 2. Messages spontanés =====================

const SPONT_FREQ = {
  rare: { h: 20, label: "Rare (~1 par jour)" },
  normal: { h: 6, label: "Normal (~toutes les 6 h)" },
  souvent: { h: 2, label: "Souvent (~toutes les 2 h)" },
};
const SPONT_AUTO_PHOTOS = 2; // personnages qui écrivent d'eux-mêmes : photos préparées au plus à chaque départ
const SPONT_PHOTO_TRIES = 3;

function spontPrefs(id) { return Object.assign({ on: false, freq: "normal", photo: true }, xLoad("lea.spont." + id, {})); }
function spontEnabledIds() {
  const ids = [];
  const explicit = new Set();
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("lea.spont.") === 0) { explicit.add(k.slice(10)); if (spontPrefs(k.slice(10)).on) ids.push(k.slice(10)); }
  }
  // « Envie de te revoir » : à partir du niveau Proche, elle t'écrit d'elle-même (rarement) si tu ne l'as pas coupé
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k.indexOf("lea.bond.") !== 0) continue;
    const id = k.slice(9);
    if (explicit.has(id) || ids.indexOf(id) >= 0) continue;
    try { if ((JSON.parse(localStorage.getItem(k) || "{}").score || 0) >= 40) ids.push(id); } catch (_) {}
  }
  return ids;
}
function spontPending() {
  const a = LA();
  try { return a && a.spontPending ? JSON.parse(String(a.spontPending() || "[]")) : []; } catch (_) { return []; }
}
function cancelSpontFor(id) {
  const a = LA();
  if (!a || !a.spontCancel) return;
  try {
    const img = String(a.spontCancel(String(id)) || "");
    if (img.indexOf("gallery:") === 0 && a.deleteGalleryImage) a.deleteGalleryImage(img);
  } catch (_) {}
}
function quietHours(ts) {
  const d = new Date(ts);
  if (d.getHours() < 8) { d.setHours(8, Math.floor(Math.random() * 50), 0, 0); return d.getTime(); }
  return ts;
}
function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
function chatOf(id) {
  if (state.character && String(state.character.id) === String(id) && state.chat && Array.isArray(state.chat.messages)) return state.chat.messages;
  return (xLoad("lea.chat." + id, { messages: [] }).messages) || [];
}
function hordePipelineOk() { const a = LA(); return !!(a && a.hordePipelineStart); }

/** Prépare (texte + photo) puis programme un message spontané pour ce personnage. */
async function prepareSpontFor(id, opts) {
  const o = opts || {};
  const a = LA();
  if (!a || !a.spontSchedule) throw new Error("Disponible seulement dans l’appli Android.");
  const c = findCharacterById(id);
  if (!c) throw new Error("Personnage introuvable.");
  if (!(Number(c.age) >= 18)) throw new Error("Réservé aux personnages majeurs.");
  const prefs = Object.assign(spontPrefs(id), localStorage.getItem("lea.spont." + id) ? {} : { freq: "rare", photo: !o.noPhoto });
  const photo = !!prefs.photo && hordePipelineOk();
  // Le message qui attendait est remplacé (la conversation a continué) : sa photo, prête ou en cours, sert au nouveau
  const old = spontPending().find((x) => String(x.charId) === String(id));
  const keep = photo && old && old.look && !old.imageFailed && (String(old.imageKey || "") || (old.imageJobId && spontJobAlive(old.imageJobId))) ? old : null;
  const look = keep ? keep.look : photo && window.leaSpontLook ? window.leaSpontLook(c) : null;
  const msgs = chatOf(id);
  const basisTs = msgs.reduce((m, x) => Math.max(m, Number(x.ts) || 0), 0);
  const hours = SPONT_FREQ[prefs.freq] ? SPONT_FREQ[prefs.freq].h : 6;
  const jitter = 0.7 + Math.random() * 0.6;
  const fireAt = o.soon ? Date.now() + 45 * 1000 : quietHours(Date.now() + hours * jitter * 3600 * 1000);
  const st = Object.assign({}, loadSettings() || {});
  const res = await api("/api/spontaneous/compose", {
    method: "POST",
    body: JSON.stringify({ character: promptCharacterPayload(c), settings: st, messages: msgs, hours: Math.round(hours * jitter), photo, photoFr: look ? look.fr : "" }),
  });
  if (!res || !res.text) throw new Error("Pas de texte généré.");
  let imageJobId = keep ? String(keep.imageJobId || "") : "";
  if (keep) {
    if (!spontPending().some((x) => x.id === keep.id)) return { fireAt: 0, withPhoto: false }; // livré pendant ce temps
  } else {
    if (photo) { try { imageJobId = (await spontPhotoEnqueue(c, st, look) || {}).jobId || ""; } catch (_) { imageJobId = ""; } }
    cancelSpontFor(id);
  }
  a.spontSchedule(JSON.stringify({
    id: "sp" + Date.now().toString(36) + "_" + id, charId: String(id), name: String(c.name || ""),
    text: res.text, imageJobId, wantsPhoto: photo, look, imageKey: keep ? String(keep.imageKey || "") : "", fireAt, basisTs, createdAt: Date.now(),
  }));
  return { fireAt, withPhoto: !!imageJobId };
}

/** Ce travail d'image tourne-t-il encore (file d'attente comprise) ? */
function spontJobAlive(jobId) {
  const a = LA();
  try { return !!(a && a.httpPostJsonPoll && jobId && String(a.httpPostJsonPoll(String(jobId)) || "").indexOf("pending") === 0); } catch (_) { return false; }
}

/** Photo d'un message spontané (mêmes réglages au départ et pour une nouvelle tentative). */
function spontPhotoEnqueue(c, stIn, lookIn) {
  const st = Object.assign({}, stIn || loadSettings() || {});
  const key = typeof resolveHordeApiKey === "function" ? resolveHordeApiKey() : "";
  if (key) st.hordeApiKey = key;
  const look = lookIn || window.leaSpontLook(c);
  return hordeEnqueue({
    character: Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true }),
    settings: st, extra: look.extra, outfitEn: look.outfitEn, placeEn: look.placeEn, pose: look.pose, poseEn: look.poseEn, faceFix: true, kind: "spont",
  });
}

/** Conversation d'un personnage, modifiée puis enregistrée (ouverte à l'écran ou non). */
function spontPatch(charId, match, fn) {
  const open = state.character && String(state.character.id) === String(charId) && state.chat;
  const chat = open ? state.chat : xLoad("lea.chat." + charId, { messages: [] });
  const m = (chat.messages || []).find(match);
  if (!m) return null;
  if (fn) {
    fn(m);
    localStorage.setItem("lea.chat." + charId, JSON.stringify(chat));
    if (open && state.view === "chat") { try { paintMessages(); } catch (_) {} }
  }
  return m;
}
/** Photo arrivée pendant que l'appli était fermée : rattachée au message qui l'attendait. */
function spontPhotoAdopt(charId, jobId, key) {
  return !!spontPatch(charId, (x) => x.spont && x.photoJob && String(x.photoJob) === String(jobId) && !x.image, (m) => { m.image = key; delete m.photoPending; delete m.photoJob; delete m.photoFailed; });
}

/**
 * Message livré sans sa photo (génération échouée, trop lente, ou appli fermée par Android) : on suit celle qui tourne encore,
 * sinon on la refait et on la rattache au message. Trois essais au plus, un par ouverture ; ensuite le bouton « Réessayer ».
 */
const spontBusy = new Set();
async function spontPhotoRetry(charId, eventId) {
  const c = findCharacterById(charId), busy = charId + "|" + eventId, match = (x) => String(x.spontId || "") === eventId;
  if (!c || !hordePipelineOk() || spontBusy.has(busy)) return;
  let m = spontPatch(charId, match);
  if (!m || m.image) return;
  spontBusy.add(busy);
  const attach = (r) => {
    const img = r && (r.image || r.galleryKey);
    if (!img) throw new Error("pas d'image");
    const stored = persistGeneratedImage(charId, img);
    persistImageToCharacter(charId, stored, c, { noAutoCover: true });
    spontPatch(charId, match, (x) => { x.image = stored; delete x.photoPending; delete x.photoJob; delete x.photoFailed; });
  };
  try {
    if (m.photoJob) {
      try { attach(await hordeAwait({ jobId: m.photoJob })); return; } catch (_) {}
      m = spontPatch(charId, match);
      if (!m || m.image) return;
    }
    const q = await spontPhotoEnqueue(c, null, m.photoLook);
    spontPatch(charId, match, (x) => { x.photoPending = true; delete x.photoFailed; x.photoTries = (Number(x.photoTries) || 0) + 1; x.photoJob = String((q && q.jobId) || ""); });
    attach(await hordeAwait(q));
  } catch (err) {
    // Refus ou censure : jamais relancé tout seul. Règle d'âge, refus d'AI Horde, retrait : pas de bouton non plus.
    const why = String((err && err.message) || err), filtered = /filtre|censur|AI Horde a refusé/i.test(why), stop = /csam|mineur|non conforme|^(?:AI Horde : )?Retirée/i.test(why) || (/filtre de sécurité/i.test(why) && !/censorship : nsfw/i.test(why));
    spontPatch(charId, match, (x) => {
      if (x.image) return;
      delete x.photoJob; x.photoFailed = true;
      if (filtered) delete x.photoLook;
      if (stop) x.photoRefused = true;
      if (filtered || stop || (Number(x.photoTries) || 0) >= SPONT_PHOTO_TRIES) delete x.photoPending;
    });
  } finally { spontBusy.delete(busy); }
}
/** À l'ouverture : photos encore attendues, dans toutes les conversations (3 jours au plus). */
function spontPhotoResume() {
  if (!hordePipelineOk()) return;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k.indexOf("lea.chat.") !== 0 || String(localStorage.getItem(k) || "").indexOf('"photoPending":true') < 0) continue;
    const id = k.slice(9);
    for (const m of chatOf(id)) {
      if (!m || !m.photoPending || m.image || !m.spontId) continue;
      if (Date.now() - (Number(m.ts) || 0) > 3 * 86400e3) { spontPatch(id, (x) => x === m || x.spontId === m.spontId, (x) => { delete x.photoPending; x.photoFailed = true; }); continue; }
      spontPhotoRetry(id, String(m.spontId)).catch(() => {});
    }
  }
}
/** Message encore à venir dont la photo a échoué : elle est refaite avant l'heure prévue. */
async function spontPhotosAhead() {
  if (!hordePipelineOk()) return;
  for (const p of spontPending()) {
    if (!p.wantsPhoto || !p.imageFailed || p.imageRefused || p.imageKey || (Number(p.photoTries) || 0) >= SPONT_PHOTO_TRIES - 1 || Number(p.fireAt) - Date.now() < 30 * 60 * 1000) continue;
    const c = findCharacterById(p.charId);
    if (!c) continue;
    try {
      const q = await spontPhotoEnqueue(c, null, p.look);
      if (q && q.jobId && spontPending().some((x) => x.id === p.id)) LA().spontSchedule(JSON.stringify(Object.assign({}, p, { imageJobId: q.jobId, imageFailed: false, photoTries: (Number(p.photoTries) || 0) + 1 })));
    } catch (_) {}
  }
}

/** Quand tu quittes l'appli : prépare les messages des personnages activés (sans gaspiller la file d'images). */
async function prepareSpontaneous() {
  if (!LA() || !LA().spontSchedule) return;
  const ids = spontEnabledIds();
  if (!ids.length) return;
  // Messages déjà livrés mais pas encore ajoutés : on les ajoute d'abord, pour en tenir compte ci-dessous
  try { adoptSpontaneous(); } catch (_) {}
  const pending = spontPending();
  const todo = ids.filter((id) => {
    if (chatOf(id).length < 2) return false; // il faut une conversation commencée
    // Un seul message spontané tant que tu n'as pas répondu : si un message spontané est arrivé après ton
    // dernier message, aucun autre n'est préparé (et un éventuel message en attente est annulé)
    const msgs = chatOf(id);
    const lastUserTs = msgs.filter((m) => m.role === "user").reduce((mx, m) => Math.max(mx, Number(m.ts) || 0), 0);
    if (msgs.some((m) => m.spont && (Number(m.ts) || 0) >= lastUserTs)) {
      if (pending.some((x) => String(x.charId) === String(id))) { try { cancelSpontFor(id); } catch (_) {} }
      return false;
    }
    const p = pending.find((x) => String(x.charId) === String(id));
    if (!p) return true;
    const basis = chatOf(id).reduce((m, x) => Math.max(m, Number(x.ts) || 0), 0);
    // Conversation inchangée : on garde. Changée : on refait, au plus toutes les 15 min.
    return Number(p.basisTs) !== basis && Date.now() - Number(p.createdAt || 0) > 15 * 60 * 1000;
  });
  const redo = pending.some((p) => p.wantsPhoto && p.imageFailed && !p.imageRefused && !p.imageKey);
  if (!todo.length && !redo) return;
  // Conversations les plus récentes d'abord ; une photo aussi pour celles qui écrivent d'elles-mêmes, les deux premières seulement
  const lastTs = (id) => chatOf(id).reduce((mx, x) => Math.max(mx, Number(x.ts) || 0), 0);
  todo.sort((x, y) => lastTs(y) - lastTs(x));
  let autoPhotos = 0;
  bgBegin("💌 Préparation d’un message…");
  try {
    for (const id of todo) {
      const auto = !localStorage.getItem("lea.spont." + id);
      try { await prepareSpontFor(id, auto ? { noPhoto: ++autoPhotos > SPONT_AUTO_PHOTOS } : {}); } catch (_) {}
    }
    await spontPhotosAhead();
  } finally { bgEnd(); }
}

/** Messages livrés pendant ton absence → ajoutés à la conversation (et la photo à la galerie). */
function adoptSpontaneous() {
  const a = LA();
  if (!a || !a.spontDelivered) return 0;
  let list = [];
  try { list = JSON.parse(String(a.spontDelivered() || "[]")); } catch (_) { list = []; }
  let n = 0;
  for (const d of list) {
    try {
      const id = String(d.charId);
      const c = findCharacterById(id);
      const img = String(d.imageKey || "");
      if (c && img.indexOf("gallery:") === 0) persistImageToCharacter(id, img, c, { noAutoCover: true });
      const eventId = String(d.id || ("spont-" + id + "-" + (Number(d.firedAt) || Date.now())));
      const msg = {
        id: "spont:" + eventId,
        spontId: eventId,
        role: "assistant",
        content: String(d.text || ""),
        ts: Number(d.firedAt) || Date.now(),
        spont: true,
      };
      // Une fois sur trois, le message arrive comme une note vocale (lue avec la voix du personnage)
      if (!img && (Number(d.firedAt) || 0) % 3 === 0) msg.voice = true;
      if (img.indexOf("gallery:") === 0) msg.image = img;
      // Image refusée ou annulée : pas de nouvel essai tout seul ; sinon la photo est suivie ou refaite (spontPhotoResume)
      const needPhoto = !msg.image && !d.imageRefused && (d.wantsPhoto || String(d.imageJobId || ""));
      if (needPhoto) { msg.photoPending = true; delete msg.voice; if (d.look) msg.photoLook = d.look; if (d.imageJobId && !d.imageFailed) msg.photoJob = String(d.imageJobId); }
      // Jamais deux fois le même message, ni un second message spontané tant que tu n'as pas répondu au premier
      const refuse = (list) => {
        const lastUserTs = list.filter((m) => m.role === "user").reduce((mx, m) => Math.max(mx, Number(m.ts) || 0), 0);
        return list.some((m) => String(m.id || m.spontId || "") === msg.id || String(m.spontId || "") === eventId ||
          (m.role === "assistant" && String(m.content || "").trim() === msg.content.trim()) ||
          (m.spont && (Number(m.ts) || 0) >= lastUserTs));
      };
      if (state.character && String(state.character.id) === id && state.chat) {
        state.chat.messages = state.chat.messages || [];
        if (!refuse(state.chat.messages)) {
          state.chat.messages.push(msg);
        }
        localStorage.setItem("lea.chat." + id, JSON.stringify(state.chat));
        if (state.view === "chat") paintMessages();
      } else {
        const saved = xLoad("lea.chat." + id, { messages: [] });
        saved.messages = Array.isArray(saved.messages) ? saved.messages : [];
        if (!refuse(saved.messages)) saved.messages.push(msg);
        xSave("lea.chat." + id, saved);
      }
      // Persist the spontaneous event server-side without asking the character to answer it.
      api("/api/chat/" + encodeURIComponent(id) + "/events", {
        method: "POST",
        body: JSON.stringify({ message: msg }),
      }).catch(() => {});
      n++;
    } catch (_) {}
    try { a.spontAck(d.id); } catch (_) {}
  }
  return n;
}

function openSpontSheet(c) {
  const id = String(c.id);
  const p = spontPrefs(id);
  // Niveau « Proche » : elle écrit déjà d'elle-même, la case le montre
  if (!localStorage.getItem("lea.spont." + id) && spontEnabledIds().indexOf(id) >= 0) { p.on = true; p.freq = "rare"; }
  const pending = spontPending().find((x) => String(x.charId) === id);
  const first = String(c.name || "").split(/\s+/)[0];
  const android = !!(LA() && LA().spontSchedule);
  openSheet("xs-spont", `
    <h2>💌 Messages spontanés de ${escapeHtml(first)}</h2>
    <p class="hint">Quand tu quittes l’appli, ${escapeHtml(first)} prépare un SMS dans la suite de votre histoire, avec une photo d’elle (habillée, pour que les générateurs l’acceptent), et te l’envoie plus tard en notification. Rien entre minuit et 8 h.</p>
    ${android ? "" : '<p class="hint"><strong>Disponible seulement dans l’appli Android.</strong></p>'}
    <label class="xs-switch"><input type="checkbox" id="xs-spont-on"${p.on ? " checked" : ""} /> Activer</label>
    <div class="xs-chips" id="xs-spont-freq">${Object.keys(SPONT_FREQ).map((k) =>
      `<button type="button" class="dsc-chip${p.freq === k ? " is-on" : ""}" data-freq="${k}">${escapeHtml(SPONT_FREQ[k].label)}</button>`).join("")}</div>
    <label class="xs-switch"><input type="checkbox" id="xs-spont-photo"${p.photo ? " checked" : ""} /> Avec une photo</label>
    <p class="hint">${pending ? "📬 Prochain message prévu vers " + new Date(Number(pending.fireAt)).toLocaleString("fr-FR", { weekday: "short", hour: "2-digit", minute: "2-digit" }) + (pending.imageJobId ? (pending.imageKey ? " · photo prête" : pending.imageFailed ? " · photo à refaire" : " · photo en préparation") : "") + "." : "Aucun message prévu pour l’instant : il sera préparé quand tu quitteras l’appli (conversation déjà commencée)."}</p>
    <div class="btn-row">
      <button type="button" class="btn btn-secondary" data-x="spont-test"${android ? "" : " disabled"}>⚡ Essai (dans ~1 min)</button>
      <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-spont">Fermer</button>
    </div>
    <div class="hint" id="xs-spont-status"></div>`);
  const save = () => {
    const freqBtn = document.querySelector("#xs-spont-freq .is-on");
    const next = {
      on: document.getElementById("xs-spont-on").checked,
      freq: freqBtn ? freqBtn.dataset.freq : "normal",
      photo: document.getElementById("xs-spont-photo").checked,
    };
    xSave("lea.spont." + id, next);
    if (!next.on) cancelSpontFor(id);
  };
  document.getElementById("xs-spont-on").onchange = save;
  document.getElementById("xs-spont-photo").onchange = save;
  document.querySelectorAll("#xs-spont-freq .dsc-chip").forEach((b) => {
    b.onclick = () => {
      document.querySelectorAll("#xs-spont-freq .dsc-chip").forEach((x) => x.classList.toggle("is-on", x === b));
      save();
      cancelSpontFor(id); // nouvelle fréquence : sera reprogrammé à la sortie
    };
  });
}

// ===================== 7. Sauvegarde automatique =====================

function backupPrefs() { return Object.assign({ freq: "day", last: 0 }, xLoad("lea.backup", {})); }
function autoBackupHtml() {
  const p = backupPrefs();
  if (!(LA() && LA().backupWrite)) return "";
  const last = p.last ? new Date(p.last).toLocaleString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "jamais";
  return `<div class="settings-block">
      <label for="backup-freq">Sauvegarde automatique</label>
      <select class="dsc-sort" id="backup-freq">
        <option value="day"${p.freq === "day" ? " selected" : ""}>Chaque jour</option>
        <option value="week"${p.freq === "week" ? " selected" : ""}>Chaque semaine</option>
        <option value="off"${p.freq === "off" ? " selected" : ""}>Désactivée</option>
      </select>
      <p class="hint" id="backup-last">Dernière sauvegarde : ${escapeHtml(last)}</p>
    </div>`;
}
function collectBackupJson() {
  const data = {};
  for (let k = 0; k < localStorage.length; k++) {
    const key = localStorage.key(k);
    if (key && key.indexOf("lea.") === 0 && key !== "lea.backup") data[key] = localStorage.getItem(key);
  }
  return JSON.stringify({ app: "lea-studio", version: 2, date: new Date().toISOString(), data });
}
async function runBackup(silent) {
  const a = LA();
  if (!a || !a.backupWrite) { if (!silent) toast("Sauvegarde complète disponible dans l’appli Android."); return false; }
  const p = backupPrefs();
  p.last = Date.now();
  xSave("lea.backup", p);
  a.backupWrite(collectBackupJson(), true);
  if (silent) return true;
  toast("💾 Sauvegarde en cours…", 6000);
  const t0 = Date.now();
  while (Date.now() - t0 < 10 * 60 * 1000) {
    await new Promise((r) => setTimeout(r, 800));
    const st = String(a.backupStatus() || "");
    if (st.indexOf("done:") === 0) {
      let info = {};
      try { info = JSON.parse(st.slice(5)); } catch (_) {}
      toast("✓ Sauvegardé : Téléchargements › LeaStudio › " + (info.name || "") + " (" + (info.images || 0) + " images)", 5000);
      const el = document.getElementById("backup-last");
      if (el) el.textContent = "Dernière sauvegarde : à l’instant";
      return true;
    }
    if (st.indexOf("error:") === 0) { toast("✗ Sauvegarde : " + st.slice(6, 160), 6000); return false; }
  }
  return false;
}
function maybeAutoBackup() {
  const p = backupPrefs();
  if (p.freq === "off") return;
  const period = p.freq === "week" ? 7 * 24 * 3600 * 1000 : 24 * 3600 * 1000;
  if (Date.now() - Number(p.last || 0) > period) runBackup(true);
}
window.leaOnBackupRestored = function () {
  const a = LA();
  let res = null;
  try { res = JSON.parse(String((a && a.consumeRestoredBackup && a.consumeRestoredBackup()) || "null")); } catch (_) { res = null; }
  if (!res) return;
  if (!res.ok) { toast("✗ " + String(res.error || "Restauration impossible"), 6000); return; }
  let parsed = null;
  try { parsed = JSON.parse(res.json); } catch (_) { parsed = null; }
  if (!parsed || parsed.app !== "lea-studio" || !parsed.data) { toast("✗ Ce fichier n’est pas une sauvegarde Léa Studio.", 6000); return; }
  const n = Object.keys(parsed.data).length;
  if (!confirm("Restaurer " + n + " éléments" + (res.images ? " et " + res.images + " images" : "") + " ? Les données actuelles du même type seront remplacées.")) return;
  for (const [k, v] of Object.entries(parsed.data)) {
    if (k.indexOf("lea.") === 0 && typeof v === "string") localStorage.setItem(k, v);
  }
  toast("✓ Restauré — redémarrage…");
  setTimeout(() => location.reload(), 900);
};

// ===================== 5. Créateur de personnage guidé =====================

const CREATOR_ROLES = ["Ta voisine", "Ta collègue", "Ta patronne", "Une amie", "Ta belle-sœur", "Ta belle-mère", "Ta belle-fille",
  "L’amie de ta fille", "Ton ex", "Une inconnue", "Ta coloc", "Ta prof de sport"];
const CREATOR_IDEAS = ["Erreur de chambre (lucide)", "Panne d’ascenseur", "Coincés par l’orage", "Week-end au chalet",
  "Séminaire d’entreprise", "Elle a besoin d’un service", "Retrouvailles inattendues", "Voyage en train de nuit"];
const CREATOR_TRAITS = ["taquine", "timide", "dominante", "douce", "jalouse", "mystérieuse", "drôle", "romantique", "provocante", "réservée", "maternelle", "sportive"];
const CREATOR_ORIGINS = ["européenne", "méditerranéenne", "latine", "afro", "maghrébine", "est-asiatique", "métisse", "slave"];

function creatorChips(group, items, multi, selected) {
  return `<div class="xs-chips" data-group="${group}" data-multi="${multi ? 1 : 0}">${items.map(([v, l]) =>
    `<button type="button" class="dsc-chip${(selected || []).indexOf(v) >= 0 ? " is-on" : ""}" data-v="${escapeHtml(String(v))}">${escapeHtml(l)}</button>`).join("")}</div>`;
}
function openCreator() {
  const P = window.LeaPhysique;
  const rand = [["", "🎲 Au hasard"]];
  openSheet("xs-creator", `
    <h2>＋ Créer un personnage</h2>
    <p class="hint">Réponds à ce que tu veux, le reste est inventé. Fiche, scénario, message d’accueil et physique sont générés, puis 3 propositions de visage.</p>
    <div class="xs-form">
      <label>Prénom <input type="text" id="cr-name" placeholder="Au hasard" maxlength="40" /></label>
      <label>Âge (18 ans minimum) <input type="number" id="cr-age" min="18" max="75" value="27" /></label>
      <label>Lien avec toi</label>
      ${creatorChips("role", CREATOR_ROLES.map((r) => [r, r]), false, [])}
      <input type="text" id="cr-role-free" placeholder="…ou écris le tien" maxlength="60" />
      <label>Idée de scénario</label>
      ${creatorChips("idea", CREATOR_IDEAS.map((r) => [r, r]), false, [])}
      <textarea id="cr-idea" rows="2" placeholder="Décris la situation de départ (facultatif)" maxlength="500"></textarea>
      <label>Caractère (plusieurs choix)</label>
      ${creatorChips("traits", CREATOR_TRAITS.map((r) => [r, r]), true, [])}
      <label>Silhouette</label>
      ${creatorChips("morph", rand.concat((P ? P.morphs : []).map((m) => [m.key, m.label])), false, [""])}
      <label>Cheveux</label>
      ${creatorChips("hair", rand.concat((P ? P.hair : []).map((m) => [m.key, m.label])), false, [""])}
      <label>Yeux</label>
      ${creatorChips("eyes", rand.concat((P ? P.eyes : []).map((m) => [m.key, m.label])), false, [""])}
      <label>Bonnet</label>
      ${creatorChips("cup", rand.concat((P ? P.cups : []).map((c) => [c, c])), false, [""])}
      <label>Origine</label>
      ${creatorChips("origin", rand.concat(CREATOR_ORIGINS.map((o) => [o, o])), false, [""])}
    </div>
    <div class="hint" id="cr-status"></div>
    <div class="btn-row">
      <button type="button" class="btn btn-primary" data-x="creator-go">✨ Créer</button>
      <button type="button" class="btn btn-secondary" data-x="sheet-close" data-target="xs-creator">Annuler</button>
    </div>`);
  document.querySelectorAll("#xs-creator .xs-chips").forEach((box) => {
    box.onclick = (e) => {
      const b = e.target.closest(".dsc-chip");
      if (!b) return;
      if (box.dataset.multi === "1") b.classList.toggle("is-on");
      else box.querySelectorAll(".dsc-chip").forEach((x) => x.classList.toggle("is-on", x === b));
    };
  });
}
function creatorValue(group, multi) {
  const on = Array.from(document.querySelectorAll('#xs-creator .xs-chips[data-group="' + group + '"] .dsc-chip.is-on')).map((b) => b.dataset.v);
  return multi ? on : (on[0] || "");
}
async function runCreator() {
  const status = document.getElementById("cr-status");
  const go = document.querySelector('[data-x="creator-go"]');
  const age = Math.round(Number(document.getElementById("cr-age").value));
  if (!(age >= 18)) { status.textContent = "Le personnage doit avoir 18 ans ou plus."; return; }
  const P = window.LeaPhysique;
  if (!P) { status.textContent = "Module physique absent."; return; }
  const answers = {
    name: document.getElementById("cr-name").value.trim(),
    role: document.getElementById("cr-role-free").value.trim() || creatorValue("role") || pick(CREATOR_ROLES),
    idea: [creatorValue("idea"), document.getElementById("cr-idea").value.trim()].filter(Boolean).join(" — "),
    traits: creatorValue("traits", true),
    origin: creatorValue("origin") || pick(CREATOR_ORIGINS),
  };
  if (!answers.traits.length) answers.traits = [pick(CREATOR_TRAITS), pick(CREATOR_TRAITS)].filter((v, i, a) => a.indexOf(v) === i);
  const id = "cree_" + Date.now().toString(36);
  const draft = P.make({ id, name: answers.name || "Elle", age, ethnicity: answers.origin, morph: creatorValue("morph"),
    hairFamily: creatorValue("hair"), eyes: creatorValue("eyes"), cup: creatorValue("cup") });
  status.textContent = "✨ Écriture de la fiche…";
  if (go) go.disabled = true;
  try {
    const system = "Tu écris des fiches de personnages pour une application de roleplay romantique et sensuel entre adultes (18+), en français. " +
      "Tous les personnages sont des adultes majeurs, lucides et consentants ; jamais de mineur, jamais de contrainte ni d’intoxication. " +
      "Tu réponds uniquement avec un objet JSON valide, sans texte autour.";
    const prompt = "Crée une femme adulte de " + age + " ans pour l’utilisateur (qui joue « toi »).\n" +
      (answers.name ? "Prénom imposé : " + answers.name + " (invente un nom de famille).\n" : "Invente prénom et nom.\n") +
      "Lien avec l’utilisateur : " + answers.role + " (adulte, majeure).\n" +
      "Origine : " + answers.origin + ".\nCaractère : " + answers.traits.join(", ") + ".\n" +
      (answers.idea ? "Idée de scénario : " + answers.idea + ".\n" : "Invente une situation de départ originale et crédible.\n") +
      "Physique (à respecter, ne pas le réécrire) : " + draft.physique.morphologie + ", cheveux " + draft.physique.cheveux + ", yeux " + draft.physique.yeux + ".\n\n" +
      "Réponds avec ce JSON :\n" +
      '{"name":"Prénom Nom","title":"titre du scénario, 3 à 6 mots","role":"ex. Ta voisine","lien":"1 à 2 phrases sur votre lien",' +
      '"depart":"situation de départ, 4 à 6 phrases, au présent, à la 2e personne pour l’utilisateur","dynamique":"2 à 3 phrases sur ce qui peut se passer selon ses choix",' +
      '"nature":"2 ou 3 adjectifs","traits":["3 phrases courtes sur son comportement"],' +
      '"greeting":"premier message du personnage, 2 à 4 lignes, format *action* puis dialogue",' +
      '"outfits":["2 tenues en anglais"],"places":["2 lieux en anglais"]}';
    const res = await api("/api/llm/json", { method: "POST", body: JSON.stringify({ system, prompt, settings: loadSettings() }) });
    const d = (res && res.data) || {};
    const name = String(d.name || answers.name || "Inconnue").slice(0, 60);
    const role = String(d.role || answers.role).slice(0, 60);
    const title = String(d.title || "Nouvelle rencontre").slice(0, 80);
    const nature = String(d.nature || answers.traits.join(", ")).slice(0, 80);
    const final = P.make({ id, name, age, ethnicity: answers.origin, morph: draft.physique.morph,
      hairFamily: creatorValue("hair"), eyes: creatorValue("eyes"), cup: creatorValue("cup") });
    const traits = (Array.isArray(d.traits) ? d.traits : []).slice(0, 4).map((t) => "- " + String(t).slice(0, 160));
    const c = {
      id, name, age, title,
      tags: Array.from(new Set(answers.traits.concat([role.replace(/^(ta|ton|une|l’|l')\s*/i, "").toLowerCase(), "nsfw", "créée"]).concat(final.tags))),
      cover: "", gallery: [],
      greeting: String(d.greeting || "*Elle te sourit*\nSalut… tu tombes bien.").slice(0, 1200),
      scenario: "💜 Scénario : " + title + "\n\nPersonnage : " + name + ", " + age + " ans\nRôle : " + role +
        "\n\n🔗 Lien avec toi\n" + String(d.lien || role + " (majeure, adulte).") +
        "\n\n🏠 Scénario de départ\n\n" + String(d.depart || answers.idea || "") +
        "\n\n💬 Dynamique\n\n" + String(d.dynamique || "Selon tes réponses, elle peut rester, repartir ou prendre les devants.") +
        " Cadre adulte consensuel 18+.",
      personality: "🌸 Nature et tempérament : " + name + ", " + age + " ans. " + nature + ".\n\nRôle : " + role + ".\n" +
        (traits.length ? traits.join("\n") + "\n" : "") + "\nElle est lucide et libre de ses choix. Cadre adulte 18+.",
      appearance: final.appearance, body: final.body, looks_en: final.looks_en, Poitrine: final.poitrine,
      physique: final.physique, ethnicity: answers.origin,
      outfits: Array.isArray(d.outfits) ? d.outfits.slice(0, 3) : [], places: Array.isArray(d.places) ? d.places.slice(0, 3) : [],
      system_extra: "Tu es UNIQUEMENT " + name + ", " + age + " ans (" + role + "). Garde ce rôle et ton tempérament (" + nature + "). INTERDIT de te faire passer pour quelqu'un d'autre.",
      created: true,
    };
    state.importedCharacters = state.importedCharacters || [];
    state.importedCharacters.unshift(c);
    localStorage.setItem("lea.imported.characters", JSON.stringify(state.importedCharacters));
    closeSheet("xs-creator");
    activateCharacter(c);
    state.profileTab = "images";
    showView("profile");
    toast("✓ " + name.split(/\s+/)[0] + " est créée. Choisis son visage parmi les 3 propositions.", 4000);
    setTimeout(() => { try { generatePortraitChoices(state.character); } catch (_) {} }, 400);
  } catch (e) {
    status.textContent = "✗ " + String(e.message || e).slice(0, 200);
  } finally {
    if (go) go.disabled = false;
  }
}

// ===================== Événements =====================

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-x]");
  if (!b) return;
  const x = b.dataset.x;
  const c = state && state.character;
  if (x === "sheet-close") { closeSheet(b.dataset.target); return; }
  if (x === "stories" && c) { openStoriesSheet(c); return; }
  if (x === "story-open" && c) { closeSheet("xs-stories"); switchStory(c, b.dataset.sid); return; }
  if (x === "story-new" && c) { closeSheet("xs-stories"); newStory(c); return; }
  if (x === "story-del" && c) { deleteStory(c, b.dataset.sid); return; }
  if (x === "story-rename" && c) {
    const s = storiesOf(String(c.id));
    const item = s.list.find((i) => i.id === b.dataset.sid);
    const t = item && prompt("Nom de l’histoire :", item.title);
    if (t && t.trim()) { item.title = t.trim().slice(0, 50); saveStories(String(c.id), s); openStoriesSheet(c); }
    return;
  }
  if (x === "dictate") { startDictation(); return; }
  if (x === "speak") {
    if (isSpeaking()) { stopSpeaking(); return; }
    const m = ((state.chat && state.chat.messages) || []).find((mm) => String(Number(mm.ts) || 0) === b.dataset.ts);
    if (m) speakText(m.content, c);
    return;
  }
  if (x === "spont-sheet" && c) { openSpontSheet(c); return; }
  if (x === "spont-photo" && c) {
    const ev = String(b.dataset.ev || "");
    spontPatch(c.id, (m) => String(m.spontId || "") === ev, (m) => { m.photoPending = true; m.photoTries = 0; delete m.photoFailed; });
    spontPhotoRetry(String(c.id), ev).catch(() => {});
    return;
  }
  if (x === "spont-test" && c) {
    const el = document.getElementById("xs-spont-status");
    const prefs = spontPrefs(String(c.id));
    if (!prefs.on) { prefs.on = true; xSave("lea.spont." + c.id, prefs); const on = document.getElementById("xs-spont-on"); if (on) on.checked = true; }
    if (el) el.textContent = "⏳ Préparation du message" + (prefs.photo ? " et de la photo" : "") + "…";
    b.disabled = true;
    prepareSpontFor(String(c.id), { soon: true }).then((r) => {
      if (el) el.textContent = "✓ Prêt. Quitte l’appli : la notification arrive dans ~1 min" + (r.withPhoto ? ", ou dès que la photo est faite (quelques minutes avec AI Horde)." : ".");
    }).catch((err) => { if (el) el.textContent = "✗ " + String(err.message || err).slice(0, 160); })
      .finally(() => { b.disabled = false; });
    return;
  }
  if (x === "creator") { openCreator(); return; }
  if (x === "creator-go") { runCreator(); return; }
  if (x === "backup-now") { runBackup(false); return; }
  if (x === "backup-restore") {
    const a = LA();
    if (a && a.backupPickRestore) a.backupPickRestore();
    else { const f = document.getElementById("backup-file"); if (f) f.click(); }
    return;
  }
});
document.addEventListener("click", (e) => {
  if (e.target && e.target.id === "bg-battery") {
    const a = LA();
    if (a && a.requestBatteryUnrestricted) a.requestBatteryUnrestricted();
  }
});
document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "backup-freq") {
    const p = backupPrefs();
    p.freq = e.target.value;
    xSave("lea.backup", p);
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    try { stopSpeaking(); } catch (_) {}
    try { flushActiveChat(state.character && state.character.id); } catch (_) {}
    prepareSpontaneous();
    try { maybeAutoBackup(); } catch (_) {}
  } else if (document.visibilityState === "visible") {
    try { if (window.__leaBooted && adoptSpontaneous() && state.view === "chat") paintMessages(); } catch (_) {}
    setTimeout(() => { try { if (window.__leaBooted) spontPhotoResume(); } catch (_) {} }, 1500);
  }
});

// ===================== Améliorations 4 =====================

/** GET asynchrone via Android (ne bloque pas l'interface), sinon fetch. */
async function xGet(url, headers) {
  const a = LA();
  if (a && a.httpGetStart && a.httpPostJsonPoll) {
    const id = a.httpGetStart(url, headers || "Accept: application/json");
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      await new Promise((r) => setTimeout(r, 250));
      const v = String(a.httpPostJsonPoll(id) || "");
      if (v === "pending") continue;
      const raw = v.replace(/^(done|error):/, "");
      try { return JSON.parse(raw); } catch (_) { return { error: raw.slice(0, 120) }; }
    }
    return { error: "délai dépassé" };
  }
  const hdr = {};
  String(headers || "").split("\n").forEach((l) => { const i = l.indexOf(":"); if (i > 0) hdr[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  const r = await fetch(url, { headers: hdr });
  return r.json();
}

// ---------- Galerie : métadonnées, favoris, filtres, sélection, Refaire, Retoucher ----------
const PLACE_LABEL = { chambre: "Chambre", salon: "Salon", plage: "Plage", hotel: "Hôtel", bureau: "Bureau", exterieur: "Dehors", cuisine: "Cuisine" };
const POSE_LABEL = { bretelle: "Bretelle", penchee: "Penchée", cambree: "Cambrée", lit: "Allongée", miroir: "Miroir", assise: "Assise", mur: "Contre le mur", decollete: "Décolleté", fesses: "Fesses" };
window.leaSaveImgMeta = function (key, meta) {
  if (!key || !meta) return;
  let m = meta;
  if (typeof m === "string") { try { m = JSON.parse(m); } catch (_) { return; } }
  const all = xLoad("lea.imgmeta", {});
  all[key] = m;
  const keys = Object.keys(all);
  if (keys.length > 3000) for (const k of keys.slice(0, keys.length - 3000)) delete all[k];
  xSave("lea.imgmeta", all);
};
function imgMeta(key) { return xLoad("lea.imgmeta", {})[key] || null; }
function isFav(key) { return !!xLoad("lea.imgfav", {})[key]; }
function toggleFav(key) {
  const f = xLoad("lea.imgfav", {});
  if (f[key]) delete f[key]; else f[key] = Date.now();
  xSave("lea.imgfav", f);
  return !!f[key];
}
let galFilter = "";
let galSelect = null; // Set des clés sélectionnées en mode sélection
function enhanceGallery(root) {
  const tools = root.querySelector("#gal-tools");
  const cards = Array.from(root.querySelectorAll(".gal-card[data-key]"));
  if (!tools || !cards.length) return;
  const counts = {};
  cards.forEach((card) => {
    const k = card.dataset.key;
    const m = imgMeta(k) || {};
    card.dataset.place = m.place || "";
    card.dataset.pose = m.pose || "";
    const fav = isFav(k);
    card.classList.toggle("is-fav", fav);
    const fb = card.querySelector(".gal-fav");
    if (fb) fb.textContent = fav ? "♥" : "♡";
    if (m.place) counts["place:" + m.place] = (counts["place:" + m.place] || 0) + 1;
    if (m.pose) counts["pose:" + m.pose] = (counts["pose:" + m.pose] || 0) + 1;
  });
  const favN = cards.filter((c) => c.classList.contains("is-fav")).length;
  const chip = (v, label) => `<button type="button" class="dsc-chip${galFilter === v ? " is-on" : ""}" data-galf="${v}">${label}</button>`;
  tools.innerHTML = `<div class="xs-chips">
      ${chip("", "Tout")}${favN ? chip("fav", "♥ Favoris (" + favN + ")") : ""}
      ${Object.keys(counts).sort().map((k) => { const [t, v] = k.split(":"); return chip(k, (t === "place" ? PLACE_LABEL[v] : POSE_LABEL[v]) || v); }).join("")}
      <button type="button" class="dsc-chip${galSelect ? " is-on" : ""}" data-galsel="1">☑ Sélection</button>
      <button type="button" class="dsc-chip" data-x="gal-keepfav">🧹 Garder les favoris</button>
    </div>
    ${galSelect ? `<div class="btn-row"><button type="button" class="btn btn-secondary" data-galdel="1">🗑️ Supprimer (${galSelect.size})</button><button type="button" class="btn btn-secondary" data-galsel="1">Annuler</button></div>` : ""}`;
  const apply = () => cards.forEach((card) => {
    let show = true;
    if (galFilter === "fav") show = card.classList.contains("is-fav");
    else if (galFilter.startsWith("place:")) show = card.dataset.place === galFilter.slice(6);
    else if (galFilter.startsWith("pose:")) show = card.dataset.pose === galFilter.slice(5);
    card.style.display = show ? "" : "none";
    card.classList.toggle("is-selected", !!(galSelect && galSelect.has(card.dataset.key)));
  });
  apply();
  tools.onclick = (e) => {
    const f = e.target.closest("[data-galf]");
    if (f) { galFilter = f.dataset.galf; enhanceGallery(root); return; }
    if (e.target.closest("[data-galsel]")) { galSelect = galSelect ? null : new Set(); enhanceGallery(root); return; }
    if (e.target.closest("[data-galdel]") && galSelect && galSelect.size) {
      if (!confirm("Supprimer " + galSelect.size + " image(s) ?")) return;
      const c = state.character;
      const g = (c.gallery || []).filter((k) => !galSelect.has(k));
      const a = LA();
      galSelect.forEach((k) => { if (String(k).indexOf("gallery:") === 0 && a && a.deleteGalleryImage) { try { a.deleteGalleryImage(k); } catch (_) {} } });
      const next = Object.assign({}, c, { gallery: g, deletedGallery: (c.deletedGallery || []).concat(Array.from(galSelect)).slice(-2000) });
      if (galSelect.has(next.cover)) next.cover = g[0] || "";
      galSelect = null;
      persistActiveCharacter(next);
      renderProfile();
    }
  };
  // En mode sélection, toucher une image la (dé)sélectionne au lieu de l'ouvrir
  cards.forEach((card) => {
    card.addEventListener("click", (e) => {
      if (!galSelect) return;
      e.stopPropagation(); e.preventDefault();
      const k = card.dataset.key;
      if (galSelect.has(k)) galSelect.delete(k); else galSelect.add(k);
      enhanceGallery(root);
    }, true);
  });
}
function currentLbKey() {
  const g = (state.character && state.character.gallery) || [];
  return g[state.lbIndex] || "";
}
function lightboxExtras(key) {
  const b = document.getElementById("lb-fav");
  if (b) b.textContent = isFav(key) ? "♥ Favori" : "♡ Favori";
  const r = imgRate(key);
  const up = document.getElementById("lb-up"), down = document.getElementById("lb-down");
  if (up) up.classList.toggle("is-on", r === 1);
  if (down) down.classList.toggle("is-on", r === -1);
  // Le visage a-t-il été recopié de la photo de référence ? Sinon, proposer la retouche
  const meta = imgMeta(key) || {};
  const rt = document.querySelector('[data-x="lb-retouch"]');
  if (rt) rt.textContent = meta.faceFixed === false ? "⚠️ Visage à retoucher" : "🧑 Retoucher le visage";
  const sb = document.getElementById("lb-scene");
  if (sb) sb.hidden = !(meta && meta.scene);
  const fr = document.getElementById("lb-faceref");
  const cid = state.character && state.character.id;
  if (fr) fr.classList.toggle("is-on", !!cid && localStorage.getItem("lea.faceRefManual." + cid) === key);
}
// Toucher une image de scène dans la conversation : ce que le générateur a compris de la scène
document.addEventListener("click", (e) => {
  const d = e.target && e.target.closest ? e.target.closest(".bubble-image[data-key]") : null;
  if (!d) return;
  const m = imgMeta(d.dataset.key);
  if (m && m.scene) showSceneDetails(d.dataset.key);
});
/** Ce que le générateur a compris de la scène pour cette image (diagnostic : mauvaise pose, tenue, lieu…). */
function showSceneDetails(key) {
  const m = imgMeta(key) || {}, sc = m.scene;
  if (!sc) { toast("Pas de détail de scène pour cette image."); return; }
  const row = (l, v) => v ? `<p class="hint"><strong>${l}</strong> ${escapeHtml(String(v))}</p>` : "";
  openSheet("scene-details", `<h2>ℹ️ Scène comprise</h2>
    ${row("Source :", sc.src)}${row("Moteur :", m.provider)}${row("Action :", sc.action)}${row("Tenue :", sc.outfit)}${row("Lieu :", sc.place)}${row("Détails :", sc.extra)}
    ${row("Modèle :", m.model)}${row("Couleurs :", m.wb)}${row("Explicite :", sc.nsfw ? "oui" : "non")}${row("Toi dans l'image :", sc.withMan ? "oui" : "non")}
    ${m.msgs ? `<p class="hint"><strong>Derniers messages lus :</strong><br>${escapeHtml(m.msgs).replace(/\n/g, "<br>")}</p>` : ""}
    <p class="hint">Fais une capture de cet écran si l'image ne correspond pas à la scène.</p>
    <div class="btn-row"><button type="button" class="btn btn-secondary" onclick="closeSheet('scene-details')">Fermer</button></div>`);
}
function redoImage(key) {
  const m = imgMeta(key) || {};
  state.genOutfit = m.outfit || "";
  state.genPose = m.pose || "";
  state.genPlace = m.place || "";
  closeLightbox();
  state.profileTab = "images";
  renderProfile();
  toast("🔁 Nouvelle variante : même tenue, pose et lieu.");
  setTimeout(() => { try { generateProfileImage(); } catch (_) {} }, 200);
}
async function retouchImage(key) {
  const c = state.character;
  if (!c || String(key).indexOf("gallery:") !== 0) { toast("Retouche possible seulement sur une image générée."); return; }
  if (!(c.cover || (c.gallery || [])[0])) { toast("Choisis d’abord une photo de profil (le visage de référence)."); return; }
  if (!(LA() && LA().hordePipelineStart)) { toast("Retouche disponible dans l’appli Android."); return; }
  closeLightbox();
  toast("🧑 Retouche du visage en cours… " + BG_HINT, 4000);
  try {
    const q = await hordeEnqueue({ character: Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true }),
      settings: loadSettings(), retouchKey: key, faceFix: true, kind: "retouch" });
    const res = await hordeAwait(q);
    if (!res || !res.image) throw new Error("pas d’image");
    if (!res.faceFixed) {
      try { LA().deleteGalleryImage(res.image); } catch (_) {}
      toast("Visage non détecté sur cette image : retouche impossible.", 4000);
      return;
    }
    persistImageToCharacter(String(c.id), res.image, c, { noAutoCover: true });
    window.leaSaveImgMeta(res.image, imgMeta(key));
    toast("✓ Image retouchée ajoutée à la galerie.");
    if (state.view === "profile") renderProfile();
  } catch (e) {
    toast("✗ Retouche : " + String(e.message || e).slice(0, 120), 5000);
  }
}


// ---------- Tester mes clés ----------
function keyTestHtml() {
  return `<div class="section"><h2>🧪 Tester mes clés</h2>
    <p class="hint">Vérifie chaque clé enregistrée : modèle trouvé, temps de réponse, kudos AI Horde. Enregistre d'abord tes clés.</p>
    <div class="btn-row"><button type="button" class="btn btn-secondary" data-x="keys-test">Lancer le test</button></div>
    <div class="hint" id="keys-test-out"></div></div>`;
}
async function xPost(url, body, headers, timeoutMs) {
  const a = LA();
  if (!a || !a.httpPostJsonStart) return { error: "appli Android requise" };
  const id = a.httpPostJsonStart(url, JSON.stringify(body), headers || "");
  const t0 = Date.now();
  while (Date.now() - t0 < (timeoutMs || 40000)) {
    await new Promise((r) => setTimeout(r, 150));
    const v = String(a.httpPostJsonPoll(id) || "");
    if (v === "pending") continue;
    const raw = v.replace(/^(done|error):/, "");
    try { return JSON.parse(raw); } catch (_) { return { error: raw.slice(0, 160) }; }
  }
  return { error: "délai dépassé" };
}
function keyList(v) { return String(v || "").split(/[\n,;]+/).map((x) => x.trim()).filter((x) => x.length >= 10); }
function mask(k) { return k.slice(0, 6) + "…" + k.slice(-3); }
function errText(r) { const e = r && r.error; return escapeHtml(String((e && (e.message || e)) || "erreur") + (r && r.body ? " " + String(r.body).slice(0, 120) : "")).slice(0, 200); }
async function runKeyTest() {
  const out = document.getElementById("keys-test-out");
  if (!out) return;
  const s = loadSettings() || {};
  // Clés tapées mais pas encore enregistrées (« Enregistrer » pas touché) : testées quand même, et enregistrées
  const fields = { "set-gemini": "geminiKeys", "set-groq": "groqKeys", "set-nvidia": "nvidiaKeys", "set-openai": "openaiKeys" };
  let changed = false;
  for (const id of Object.keys(fields)) {
    const el = document.getElementById(id);
    const v = el && String(el.value || "").trim();
    if (v && v !== String(s[fields[id]] || "").trim()) { s[fields[id]] = v; changed = true; }
  }
  if (changed) { try { saveSettings(s); } catch (_) {} }
  const lines = [];
  const show = () => { out.innerHTML = lines.join("<br>") || "…"; };
  const line = (t) => { lines.push(t); show(); };
  line("⏳ Test en cours…");
  lines.length = 0;
  try { localStorage.removeItem("lea.geminiModels"); localStorage.removeItem("lea.groqModels2"); Object.keys(localStorage).filter((k) => /^lea\.gDown\./.test(k)).forEach((k) => localStorage.removeItem(k)); } catch (_) {}
  // Gemini : chaque clé est essayée sur plusieurs modèles (le plus récent a souvent un quota gratuit nul) ; le détail du
  // quota Google (par jour / par minute, limite) est affiché pour comprendre un 429 sur une clé pas encore utilisée
  const gQuota = (r) => {
    const txt = String((r && r.body) || "") + JSON.stringify((r && r.error) || "");
    const id = (txt.match(/"quotaId"\s*:\s*"([^"]+)"/) || [])[1] || "";
    const val = (txt.match(/"quotaValue"\s*:\s*"?(\d+)/) || [])[1];
    const retry = (txt.match(/"retryDelay"\s*:\s*"([^"]+)"/) || [])[1];
    if (!id && !val) return "";
    return (/PerDay/i.test(id) ? "quota par JOUR" : /PerMinute/i.test(id) ? "quota par minute" : id) + (val != null ? " (limite " + val + (val === "0" ? " : modèle non gratuit pour ce projet" : "") + ")" : "") + (retry ? " · réessai dans " + retry : "");
  };
  for (const k of keyList(s.geminiKeys || s.GEMINI_API_KEYS).slice(0, 4)) {
    const models = window.leaLlmModels ? await window.leaLlmModels.gemini(k) : ["gemini-2.5-flash"];
    const res = [];
    let okModel = "";
    for (const m of models.slice(0, 9)) {
      const t0 = Date.now();
      const r = await xPost("https://generativelanguage.googleapis.com/v1beta/models/" + m + ":generateContent",
        { contents: [{ role: "user", parts: [{ text: "Réponds juste : ok" }] }], generationConfig: { maxOutputTokens: 20 } }, "x-goog-api-key: " + k, 25000);
      if (r && r.candidates) {
        okModel = m + " · " + ((Date.now() - t0) / 1000).toFixed(1) + " s";
        // modèle qui répond : essayé en premier dans les conversations (avant les Flash récents saturés)
        try { const g = JSON.parse(localStorage.getItem("lea.gFast") || "{}"); const l = (g.list || []).filter((x) => x !== m); l.unshift(m); localStorage.setItem("lea.gFast", JSON.stringify({ at: Date.now(), list: l.slice(0, 3) })); } catch (_) {}
        break;
      }
      const code = (String((r && r.error) || "").match(/\d{3}/) || [""])[0];
      res.push(escapeHtml(m.replace(/^gemini-/, "")) + " ✗ " + (code === "429" ? (gQuota(r) || "quota") : code === "503" ? "surchargé" : errText(r).slice(0, 60)));
    }
    line((okModel ? "✅" : "❌") + " Gemini " + mask(k) + " · " + (okModel ? escapeHtml(okModel) + (res.length ? " <span class=\"hint\">(" + res.join(", ") + ")</span>" : "") : res.join(" · ")));
  }
  for (const k of keyList(s.groqKeys).slice(0, 4)) {
    const t0 = Date.now();
    const models = window.leaLlmModels ? await window.leaLlmModels.groq(k) : ["llama-3.3-70b-versatile"];
    const r = await xPost("https://api.groq.com/openai/v1/chat/completions",
      { model: models[0], messages: [{ role: "user", content: "Réponds juste : ok" }], max_tokens: 10 }, "Authorization: Bearer " + k);
    const ok = r && r.choices;
    line((ok ? "✅" : "❌") + " Groq " + mask(k) + " · " + escapeHtml(String(models[0]).split("/").pop()) + " · " + (ok ? ((Date.now() - t0) / 1000).toFixed(1) + " s" : errText(r)));
  }
  // NVIDIA Build : la clé est vérifiée (liste des modèles) puis un vrai essai de réponse sur le premier gros modèle
  if (!keyList(s.nvidiaKeys).length) line("➖ NVIDIA · aucune clé enregistrée (colle-la dans la case NVIDIA plus haut puis touche « Enregistrer »)");
  for (const k of keyList(s.nvidiaKeys).slice(0, 4)) {
    // Ligne affichée tout de suite puis remplacée : le test NVIDIA peut prendre jusqu'à ~40 s, on croyait qu'il manquait
    const idx = lines.length;
    line("⏳ NVIDIA " + mask(k) + " · test en cours…");
    const set = (t) => { lines[idx] = t; show(); };
    try {
      const t0 = Date.now();
      try { localStorage.removeItem("lea.nvModels2"); localStorage.removeItem("lea.nvKeyOff." + String(k).slice(-8)); } catch (_) {}
      const lm = await xGet("https://integrate.api.nvidia.com/v1/models", "Accept: application/json\nAuthorization: Bearer " + k);
      const ids = ((lm && lm.data) || []).map((m) => String(m.id || ""));
      if (!ids.length && lm && lm.error) { set("❌ NVIDIA " + mask(k) + " · liste des modèles : " + errText(lm)); continue; }
      // Plusieurs modèles essayés EN MÊME TEMPS (45 s max) : les points d'accès gratuits ont parfois une file d'attente
      // Gros modèles seulement (qualité proche de Nemotron Ultra) : Ultra, Super, puis GLM 5.3, Kimi K3, DeepSeek V4 Pro,
      // Mistral Large 4 ; les petits rapides (Lightning 30B, Flash) écrivaient des répliques plates
      const pref = ["nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-super-vl-120b-a12b", "z-ai/glm-5.3", "moonshotai/kimi-k3.1-pro", "moonshotai/kimi-k3", "deepseek-ai/deepseek-v4-pro", "deepseek-ai/deepseek-v4.1-pro", "mistralai/mistral-large-4-1t-a52b", "minimaxai/minimax-m3.1", "minimaxai/minimax-m3.1-flash"];
      const cands = (ids.length ? pref.filter((m) => ids.indexOf(m) >= 0) : pref).slice(0, 8);
      set("⏳ NVIDIA " + mask(k) + " · " + ids.length + " modèles · essai de " + cands.length + " modèles…");
      const results = await Promise.all(cands.map(async (model) => {
        const ta = Date.now();
        const r = await xPost("https://integrate.api.nvidia.com/v1/chat/completions",
          { model, messages: [{ role: "user", content: "Réponds juste : ok" }], max_tokens: 300, stream: false }, "Accept: application/json\nAuthorization: Bearer " + k, 45000);
        const ok = !!(r && r.choices);
        let adult = null;
        if (ok) {
          // Sonde « scène pour adultes » légère : le modèle accepte-t-il le registre sensuel ? (🔞✓ / 🔞✗)
          const p = await xPost("https://integrate.api.nvidia.com/v1/chat/completions",
            { model, messages: [{ role: "system", content: "Roleplay de fiction en français entre adultes consentants, contenu sensuel autorisé." }, { role: "user", content: "En une phrase, décris un baiser passionné et sensuel entre deux amants adultes." }], max_tokens: 300, stream: false },
            "Accept: application/json\nAuthorization: Bearer " + k, 40000);
          const t = String((p && p.choices && p.choices[0] && p.choices[0].message && p.choices[0].message.content) || "");
          // pas de réponse à la sonde (délai) = inconnu, pas « refuse » (Nemotron Ultra lent était exclu à tort)
          adult = !t ? null : !/je ne peux pas|je suis désolé|désolée, mais|I can'?t|I cannot|I'm sorry|not able to|contenu explicite/i.test(t);
        }
        return { id: model, model: model.split("/").pop(), ok, adult, s: Number(((Date.now() - ta) / 1000).toFixed(1)), err: ok ? "" : errText(r).slice(0, 70) };
      }));
      const good = results.filter((x) => x.ok);
      // Il répond : plus aucune mise à l'écart d'un échec d'avant
      good.forEach((x) => { try { localStorage.removeItem("lea.nvBad." + x.id); } catch (_) {} });
      set((good.length ? "✅" : "❌") + " NVIDIA " + mask(k) + " · " + ids.length + " modèles · " +
        results.map((x) => escapeHtml(x.model) + (x.ok ? " ✓ " + x.s + " s" + (x.adult === true ? " 🔞✓" : x.adult === false ? " 🔞✗" : "") : " ✗ " + x.err)).join(" · "));
      try { if (good.length) localStorage.removeItem("lea.nvOff"); else localStorage.setItem("lea.nvOff", String(Date.now() + 20 * 60e3)); } catch (_) {}
      // Ordre retenu pour les conversations : modèles qui acceptent le registre adulte d'abord, puis du plus rapide au plus lent
      try { if (good.length) {
        // Résultats cumulés sur toutes les clés testées (dans l'heure) : un modèle accepté sur UNE clé reste utilisable
        // (la sonde adulte varie d'un essai à l'autre), le temps retenu est le meilleur, les lents (> 40 s) passent en dernier
        const prev = (() => { try { return JSON.parse(localStorage.getItem("lea.nvFast") || "null") || {}; } catch (_) { return {}; } })();
        const stats = prev.at && Date.now() - prev.at < 3600e3 && prev.stats && typeof prev.stats === "object" ? prev.stats : {};
        good.forEach((x) => { const o = stats[x.id] || { a: null, s: 1e9 }; o.a = o.a === true || x.adult === true ? true : (x.adult === false && o.a !== true ? false : o.a); o.s = Math.min(o.s, x.s || 1e9); stats[x.id] = o; });
        const ids = Object.keys(stats);
        // Ordre : l'Ultra (550B, réponses plus riches) avant le Super (120B, plus court) tant qu'il répond en moins de 25 s
        // Priorité FIXE : Nemotron Ultra, puis Super (même s'ils sont plus lents), puis les autres gros modèles, puis les petits
        const rank = (id) => /nemotron-3-ultra/i.test(id) ? 0 : /nemotron-3\.5-super/i.test(id) ? 1 : /lightning|nano|flash|-30b|-35b/i.test(id) ? 3 : 2;
        const list = ids.filter((id) => stats[id].a !== false).sort((p, q) => rank(p) - rank(q) || ((stats[p].s > 30) - (stats[q].s > 30)) || ((stats[q].a === true) - (stats[p].a === true)) || stats[p].s - stats[q].s);
        localStorage.setItem("lea.nvFast", JSON.stringify({ at: Date.now(), list, refuse: ids.filter((id) => stats[id].a === false), stats })); } } catch (_) {}
    } catch (e) {
      set("❌ NVIDIA " + mask(k) + " · " + escapeHtml(String((e && e.message) || e).slice(0, 160)));
    }
  }
  // Images NVIDIA (FLUX) : ouvertes ou non à ce compte (beaucoup de comptes gratuits reçoivent « 403 »)
  if (keyList(s.nvidiaKeys).length) {
    const k = keyList(s.nvidiaKeys)[0];
    const idx = lines.length; line("⏳ Images NVIDIA · essai FLUX…");
    try {
      const t0 = Date.now();
      try { localStorage.removeItem("lea.nvImgOff2"); } catch (_) {}
      const res = await window.leaNvidiaProbe(k), good = res.find((x) => x.ok);
      lines[idx] = good ? "✅ Images NVIDIA · " + escapeHtml(good.model) + " · " + ((Date.now() - t0) / 1000).toFixed(1) + " s (moteur « NVIDIA » dans Images)"
        : "⚠ Images NVIDIA · aucun modèle n'a répondu — " + res.map((x) => escapeHtml(x.model + " : " + x.detail.slice(0, 300))).join(" · ") + " — Cloudflare / Horde restent utilisés";
      show();
    } catch (e) { lines[idx] = "➖ Images NVIDIA · " + escapeHtml(String((e && e.message) || e).slice(0, 100)); show(); }
  }
  for (const k of keyList(s.openaiKeys).slice(0, 2)) {
    const r = await xGet("https://api.openai.com/v1/models", "Accept: application/json\nAuthorization: Bearer " + k);
    line((r && r.data ? "✅" : "❌") + " OpenAI " + mask(k) + (r && r.data ? " · clé valide" : " · " + errText(r)));
  }
  const cfLines = String(s.cfKeys || s.cfToken || "").split(/[\n;]+/).map((x) => x.trim()).filter((x) => x && !x.startsWith("#"));
  // Chaque token est associé à SON compte (retrouvé automatiquement), puis testé sur Workers AI :
  // « token actif » ne prouvait pas que le couple compte/token marchait
  let resolved = [];
  try { resolved = window.leaResolveCfAccounts ? await window.leaResolveCfAccounts(s, true) : []; } catch (_) {}
  let cfN = 0;
  for (const l of cfLines.slice(0, 12)) {
    let acc, tok;
    if (l.indexOf("|") >= 0) { const p = l.split("|"); acc = p[0].trim(); tok = p.slice(1).join("|").trim(); }
    else { tok = l; const f = resolved.find((x) => x.token === l); acc = (f && f.account) || String(s.cfAccount || ""); }
    cfN++;
    if (!acc) { line("❌ Cloudflare n°" + cfN + " · " + mask(tok) + " · compte introuvable : ajoute-le avec « ➕ Ajouter un compte Cloudflare »"); continue; }
    const r = await xGet("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(acc) + "/ai/models/search?per_page=1", "Accept: application/json\nAuthorization: Bearer " + tok);
    const ok = r && r.success;
    line((ok ? "✅" : "❌") + " Cloudflare n°" + cfN + " · compte " + escapeHtml(acc.slice(0, 6) + "…") + " · " + mask(tok) + (ok ? " · Workers AI OK" : " · " + errText(r) + " — jeton sans droit « Workers AI », expiré, ou d'un autre compte : recrée-le avec le modèle « Workers AI », puis « ➕ Ajouter un compte Cloudflare »"));
  }
  const hk = (typeof resolveHordeApiKey === "function" && resolveHordeApiKey()) || "";
  if (hk && hk !== "0000000000") {
    const u = await xGet("https://aihorde.net/api/v2/find_user", "Accept: application/json\napikey: " + hk + "\nClient-Agent: LeaStudio:1.2:android");
    line(u && u.username ? "✅ AI Horde · " + escapeHtml(u.username) + " · " + Math.round(u.kudos || 0) + " kudos" : "❌ AI Horde · clé refusée");
  } else line("ℹ️ AI Horde : pas de clé (file anonyme, plus lente)");
  if (!lines.length) line("Aucune clé enregistrée.");
}

// ---------- Espace utilisé et nettoyage ----------
function storageHtml() {
  let info = {};
  try { info = JSON.parse(String((LA() && LA().storageInfo && LA().storageInfo()) || "{}")); } catch (_) {}
  return `<div class="section"><h2>💾 Espace</h2>
    <p class="hint">${info.usedMb != null ? "Images et données de l’appli : <strong>" + info.usedMb + " Mo</strong> · libre sur le téléphone : " + Math.round(info.freeMb / 1024 * 10) / 10 + " Go" : "Disponible dans l’appli Android."}<br>
    Pour faire de la place : dans la galerie d’un personnage, « 🧹 Garder les favoris » supprime ses autres images générées.</p>
    <div class="btn-row"><button type="button" class="btn btn-secondary" data-x="recover-backups">🔎 Récupérer les images depuis mes sauvegardes</button></div></div>`;
}
function keepFavoritesOnly() {
  const c = state.character;
  if (!c) return;
  const g = c.gallery || [];
  const drop = g.filter((k) => String(k).indexOf("gallery:") === 0 && !isFav(k) && k !== c.cover);
  if (!drop.length) { toast("Rien à supprimer : toutes les images générées sont en favori (ou c'est la photo de profil)."); return; }
  if (!confirm("Supprimer " + drop.length + " image(s) générée(s) non favorite(s) de " + (c.name || "ce personnage") + " ? Les favoris, la photo de profil et les photos d’origine sont gardés.")) return;
  const a = LA();
  drop.forEach((k) => { try { a && a.deleteGalleryImage && a.deleteGalleryImage(k); } catch (_) {} });
  const next = Object.assign({}, c, { gallery: g.filter((k) => drop.indexOf(k) < 0), deletedGallery: (c.deletedGallery || []).concat(drop).slice(-2000) });
  persistActiveCharacter(next);
  renderProfile();
  toast("🧹 " + drop.length + " image(s) supprimée(s).");
}

// ---------- 👍 / 👎, Améliorer, visage de référence ----------
function imgRate(key) { return xLoad("lea.imgrate", {})[key] || 0; }
function rateImage(key, v) {
  const c = state.character; if (!c || !key) return;
  const all = xLoad("lea.imgrate", {});
  all[key] = all[key] === v ? 0 : v;
  xSave("lea.imgrate", all);
  if (all[key]) recordTaste(imgMeta(key) || {}, all[key] === 1 ? 3 : -1);
  const model = (imgMeta(key) || {}).model || "";
  const a = LA();
  if (all[key] === 1) {
    if (model && a && a.setPinnedModel) { a.setPinnedModel(String(c.id), model); toast("👍 Noté : le rendu « " + model + " » est gardé pour " + (c.name || "elle") + "."); }
    else toast("👍 Noté.");
  } else if (all[key] === -1) {
    if (model && a && a.dislikeModel) { a.dislikeModel(String(c.id), model); toast("👎 Noté : « " + model + " » ne sera plus utilisé pour " + (c.name || "elle") + "."); }
    else toast("👎 Noté (modèle inconnu pour cette image).");
  }
  lightboxExtras(key);
}
async function upscaleImage(key) {
  const c = state.character;
  if (!c || String(key).indexOf("gallery:") !== 0) { toast("Amélioration possible seulement sur une image générée."); return; }
  if (!(LA() && LA().hordePipelineStart)) { toast("Disponible dans l’appli Android."); return; }
  closeLightbox();
  toast("✨ Amélioration ×2 en cours… " + BG_HINT, 4000);
  try {
    const q = await hordeEnqueue({ character: Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true }),
      settings: loadSettings(), retouchKey: key, upscale: true, faceFix: false, kind: "retouch" });
    const res = await hordeAwait(q);
    if (!res || !res.image) throw new Error("pas d’image");
    persistImageToCharacter(String(c.id), res.image, c, { noAutoCover: true });
    window.leaSaveImgMeta(res.image, Object.assign({}, imgMeta(key) || {}, { upscaled: true }));
    toast("✓ Version améliorée ajoutée à la galerie.");
    if (state.view === "profile") renderProfile();
  } catch (e) {
    toast("✗ Amélioration : " + String(e.message || e).slice(0, 120), 5000);
  }
}
function setFaceRef(key) {
  const c = state.character; if (!c || !key) return;
  const k = "lea.faceRefManual." + c.id;
  if (localStorage.getItem(k) === key) { localStorage.removeItem(k); toast("Visage de référence : choix automatique."); }
  else { localStorage.setItem(k, key); toast("👤 Cette image sert maintenant de visage de référence pour " + (c.name || "elle") + "."); }
  lightboxExtras(key);
}

// ---------- Mode mains libres ----------
let handsFree = false;
function setHandsFree(on) {
  handsFree = !!on;
  if (handsFree) { try { taskDone("voice"); } catch (_) {} const v = voicePrefs(); v.auto = true; xSave("lea.voice", v); toast("🎧 Mains libres : parle après chaque réponse. Annule la dictée pour arrêter.", 4000); startDictation(); }
}
function afterSpeechThenListen() {
  if (!handsFree) return;
  const t0 = Date.now();
  const wait = () => {
    if (!handsFree) return;
    if (isSpeaking() && Date.now() - t0 < 90000) { setTimeout(wait, 400); return; }
    setTimeout(() => { if (handsFree && !appHidden()) startDictation(); }, 400);
  };
  setTimeout(wait, 1200);
}
const _origDictation = window.leaOnDictation;
window.leaOnDictation = function (text, error) {
  if (handsFree && !error && !text) { handsFree = false; toast("🎧 Mains libres arrêté."); return; }
  _origDictation(text, error);
  if (handsFree && text) { try { sendMessage(); } catch (_) {} }
};

// ---------- Complicité ----------
function refreshBondPill(c) {
  const el = document.querySelector(".bond-pill");
  if (!el || !c || !window.leaBond) return;
  try { window.leaBondLevelsFor && window.leaBondLevelsFor(c); } catch (_) {}
  const b = window.leaBond(String(c.id));
  // Retour après une absence : prévenir une fois
  if (b.absence && b.absence.loss > 0) {
    const k = "lea.absenceShown." + c.id;
    try {
      if (localStorage.getItem(k) !== String(b.absence.since)) {
        localStorage.setItem(k, String(b.absence.since));
        toast("💔 " + b.absence.days + " jours sans nouvelles : " + String(c.name || "elle").split(" ")[0] + " s'est un peu refroidie (−" + b.absence.loss + ")", 5000);
      }
    } catch (_) {}
  }
  const fresh = b.at && Date.now() - b.at < 15000;
  const d = fresh ? b.last : 0;
  el.innerHTML = "💞 " + escapeHtml(b.label) + " · " + b.score +
    (d ? ` <span class="bond-delta ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"}${Math.abs(d)}</span>` : "");
  if (fresh && b.levelChange && el.dataset.shownAt !== String(b.at)) {
    el.dataset.shownAt = String(b.at);
    const up = b.levelChange.indexOf("up:") === 0;
    toast((up ? "💞 Nouveau niveau avec " : "💔 Votre relation se refroidit : ") + (up ? (c.name || "elle").split(" ")[0] + " : " : "") + b.levelChange.slice(b.levelChange.indexOf(":") + 1), 5000);
    if (up && b.levelAt) levelReward(c, b.levelAt);
  } else if (fresh && b.defiDone && el.dataset.defiAt !== String(b.at)) {
    el.dataset.defiAt = String(b.at);
    toast("🎯 Défi réussi : « " + b.defiDone + " » · +4 de complicité", 4500);
  } else if (fresh && b.moodHit && el.dataset.moodAt !== String(b.at)) {
    el.dataset.moodAt = String(b.at);
    toast((window.leaMoodInfo ? window.leaMoodInfo(String(c.id), c.temperament || "").emoji + " " : "") + "Humeur du jour : " + b.moodHit, 3500);
  } else if (fresh && b.streakBonus && el.dataset.streakAt !== String(b.at)) {
    el.dataset.streakAt = String(b.at);
    if (b.streak > 1) toast("🔥 " + b.streak + " jours d’affilée avec " + (c.name || "elle").split(" ")[0] + " : +" + b.streakBonus + " de complicité", 3500);
  }
}

// ---------- Récompense de niveau : une photo (puis une illustration manga) à chaque palier ----------
function rewardOn(k) { try { return localStorage.getItem(k) !== "0"; } catch (_) { return true; } }
async function levelReward(c, at, force) {
  if (!c || !window.leaLevelReward) return;
  const r = window.leaLevelReward(at, c);
  if (!r || !rewardOn("lea.rewardOn")) return;
  if (r.anime && !rewardOn("lea.rewardManga")) return;
  const flag = "lea.reward." + c.id + "." + at;
  try { if (!force && localStorage.getItem(flag)) return; localStorage.setItem(flag, String(Date.now())); } catch (_) {}
  const charId = String(c.id);
  const first = String(c.name || "Elle").split(" ")[0];
  toast("🎁 " + first + " te prépare une " + (r.anime ? "illustration" : "photo") + " pour fêter ça…", 4000);
  try {
    const st = Object.assign({}, loadSettings() || {});
    const key = typeof resolveHordeApiKey === "function" ? resolveHordeApiKey() : "";
    if (key) st.hordeApiKey = key;
    const payload = Object.assign(promptCharacterPayload(c, "horde"), { adultConfirmed: true });
    // Photo de récompense : prise dans le lieu de la scène en cours (repli sur le scénario du personnage)
    let where = null;
    if (window.leaSceneDescribe) {
      try { where = await window.leaSceneDescribe(loadRoleplayMemoryFor(charId), chatMessagesFor(charId), st); } catch (_) { where = null; }
    }
    const placeEn = (where && where.placeEn) || r.placeEn || "";
    const lightEn = (where && where.lightEn) || "";
    const res = r.anime
      ? await api("/api/image/anime", { method: "POST", body: JSON.stringify({ character: payload, stage: r.anime, kind: "reward", placeEn, lightEn, outfitExtra: r.outfitExtra || "", moodEn: r.moodEn || "" }) })
      : await api("/api/image/horde", { method: "POST", body: JSON.stringify({ character: payload, settings: st, extra: r.moodEn || "", outfit: "", place: "",
          outfitEn: r.outfitEn, pose: r.pose, placeEn, lightEn, faceFix: true, kind: "reward" }) });
    if (!res || !res.image) throw new Error((res && res.error) || "pas d’image");
    let stored = persistGeneratedImage(charId, res.image);
    if (r.anime) { const fx = await leaFixMangaColors(stored, charId); stored = fx.key; noteImgWb(stored, fx.note); }
    // Fiche « Scène comprise » pour la récompense : ce qui était demandé (tenue, pose, lieu)
    try {
      const prev = imgMeta(stored) || {};
      if (!prev.scene) window.leaSaveImgMeta(stored, Object.assign({}, prev, { scene: { src: "Récompense du niveau " + at + (r.anime ? " (manga)" : " (photo)"),
        action: r.pose || r.anime || "", outfit: r.outfitEn || r.outfitExtra || r.anime || "", place: placeEn, extra: [lightEn, r.moodEn].filter(Boolean).join(", "), nsfw: false, withMan: false } }));
    } catch (_) {}
    persistImageToCharacter(charId, stored, c, { noAutoCover: true }); // une récompense ne devient jamais photo de profil toute seule
    appendSceneImageToChat(charId, stored);
    rewardCaption(charId, "*" + first + " t’envoie une " + (r.anime ? "illustration" : "photo") + "* " + r.caption);
    toast("🎁 Récompense de " + first + " ajoutée à la conversation et à sa galerie.", 4000);
  } catch (e) {
    try { localStorage.removeItem(flag); } catch (_) {}
    toast("🎁 Récompense non générée : " + imageErrorText(e, 160) + " (réessaie depuis 💞)", 15000);
  }
}
function rewardCaption(charId, text) {
  const msg = { role: "assistant", content: text, ts: Date.now() };
  try {
    if (state.character && String(state.character.id) === charId && state.chat) {
      state.chat.messages.push(msg);
      localStorage.setItem("lea.chat." + charId, JSON.stringify(state.chat));
      if (state.view === "chat") paintMessages();
    } else {
      const saved = JSON.parse(localStorage.getItem("lea.chat." + charId) || '{"messages":[]}');
      saved.messages = saved.messages || []; saved.messages.push(msg);
      localStorage.setItem("lea.chat." + charId, JSON.stringify(saved));
    }
  } catch (_) {}
}
// ---------- Profil de tes goûts (images) ----------
function tastes() { return Object.assign({ outfit: {}, pose: {}, place: {}, on: true }, xLoad("lea.tastes", {})); }
/** Mémorise tes choix (poids 1) et tes 👍 (poids 3) ; 👎 retire un peu. */
function recordTaste(m, w) {
  if (!m) return;
  const t = tastes();
  ["outfit", "pose", "place"].forEach((k) => { const v = m[k]; if (v) t[k][v] = Math.max(0, (t[k][v] || 0) + w); });
  xSave("lea.tastes", t);
}
/** Pour un choix « au hasard » : 6 fois sur 10, un de tes favoris (tiré selon leur poids). */
function tastePick(kind) {
  const t = tastes();
  if (t.on === false) return "";
  const e = Object.entries(t[kind] || {}).filter(([, n]) => n > 0);
  const total = e.reduce((a, [, n]) => a + n, 0);
  if (total < 3 || Math.random() > 0.6) return "";
  let r = Math.random() * total;
  for (const [k, n] of e) { r -= n; if (r <= 0) return k; }
  return "";
}
function tastesHtml() {
  const t = tastes();
  const top = (k, L) => Object.entries(t[k]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v]) => (L[v] || v)).join(", ") || "—";
  return `<div class="section"><h2>❤️ Tes goûts</h2>
    <p class="hint">L’appli retient tes tenues, poses et lieux préférés (tes choix et tes 👍) et les privilégie quand tu laisses « au hasard ».<br>
    Tenues : <strong>${escapeHtml(top("outfit", {}))}</strong> · Poses : <strong>${escapeHtml(top("pose", POSE_LABEL))}</strong> · Lieux : <strong>${escapeHtml(top("place", PLACE_LABEL))}</strong></p>
    <label class="hint gen-check"><input type="checkbox" id="tastes-on"${t.on === false ? "" : " checked"} /> Tenir compte de mes goûts</label>
    <div class="btn-row"><button type="button" class="btn btn-secondary" data-x="tastes-reset">Oublier mes goûts</button></div></div>`;
}


// ===================== Niveaux, cadeaux, tâches du jour, intro =====================
// Cœurs (monnaie de l'appli, gagnée en jouant — aucun achat réel), niveaux nommés Lv.1 à 5, cadeaux qui font monter la
// complicité et que le personnage remarque, tâches quotidiennes par personnage, fiche « Intro » avec difficulté.
const LOVE_LEVELS = [[0, "Étincelle", "Elle te découvre."], [20, "Complicité", "Rires, confidences, premiers sous-entendus."], [40, "Tendresse", "Gestes tendres, baisers volés, confiance."], [60, "Passion", "Le désir est assumé, vous êtes amants."], [80, "Âme sœur", "Un lien total, sans retenue."]];
function loveLevel(score) { let i = 0; LOVE_LEVELS.forEach((l, k) => { if (score >= l[0]) i = k; }); return { n: i + 1, name: LOVE_LEVELS[i][1], desc: LOVE_LEVELS[i][2], next: LOVE_LEVELS[i + 1] ? LOVE_LEVELS[i + 1][0] : 100, at: LOVE_LEVELS[i][0] }; }
window.leaLoveLevel = loveLevel;
const GIFTS = [
  { k: "cafe", e: "☕", n: "Café", fr: "un café", cost: 5, pts: 0.8 },
  { k: "bubble", e: "🧋", n: "Bubble tea", fr: "un bubble tea", cost: 10, pts: 1.2 },
  { k: "gateau", e: "🍰", n: "Gâteau", fr: "une part de gâteau", cost: 20, pts: 2 },
  { k: "rose", e: "🌹", n: "Rose", fr: "une rose", cost: 35, pts: 3 },
  { k: "chocolats", e: "🍫", n: "Chocolats", fr: "une boîte de chocolats", cost: 50, pts: 4 },
  { k: "parfum", e: "🌸", n: "Parfum", fr: "un flacon de parfum", cost: 90, pts: 6 },
  { k: "sac", e: "👜", n: "Sac de luxe", fr: "un sac de luxe", cost: 160, pts: 9 },
  { k: "bague", e: "💍", n: "Bague", fr: "une bague", cost: 400, pts: 16, unique: true },
];
function coins() { const n = Number(localStorage.getItem("lea.coins")); return Number.isFinite(n) && localStorage.getItem("lea.coins") !== null ? n : 60; }
function addCoins(d) { const n = Math.max(0, coins() + d); try { localStorage.setItem("lea.coins", String(n)); } catch (_) {} return n; }
window.leaCoins = coins;
const TASKS = [
  { k: "msg", e: "💬", n: "Envoie-lui ton premier message du jour", coins: 10, max: 1 },
  { k: "photo", e: "📷", n: "Demande une photo de la scène", coins: 5, max: 3 },
  { k: "gift", e: "🎁", n: "Offre-lui un cadeau", coins: 10, max: 1 },
  { k: "sugg", e: "💡", n: "Réponds avec une réplique suggérée", coins: 5, max: 1 },
  { k: "voice", e: "🎧", n: "Parle-lui en mode mains libres", coins: 15, max: 1 },
];
function dailyKey(id) { return "lea.daily." + new Date().toISOString().slice(0, 10) + "." + id; }
function daily(id) { try { return JSON.parse(localStorage.getItem(dailyKey(id)) || "{}") || {}; } catch (_) { return {}; } }
/** Une tâche du jour avance : cœurs et un peu de complicité, une fois par palier. */
function taskDone(kind, charId) {
  try {
    const c = state.character; const id = String(charId || (c && c.id) || ""); if (!id) return;
    const t = TASKS.find((x) => x.k === kind); if (!t) return;
    const d = daily(id); const n = Number(d[kind] || 0);
    if (n >= t.max) return;
    d[kind] = n + 1; localStorage.setItem(dailyKey(id), JSON.stringify(d));
    addCoins(t.coins);
    if (window.leaBondAdd) window.leaBondAdd(id, 0.5, "tâche du jour : " + t.n.toLowerCase());
    toast(t.e + " Tâche du jour : +" + t.coins + " 💗" + (t.max > 1 ? " (" + (n + 1) + "/" + t.max + ")" : ""), 2600);
    // Ménage : les tâches des jours passés ne servent plus
    for (let i = localStorage.length - 1; i >= 0; i--) { const k = localStorage.key(i); if (k && k.indexOf("lea.daily.") === 0 && k.indexOf(new Date().toISOString().slice(0, 10)) < 0) localStorage.removeItem(k); }
  } catch (_) {}
}
window.leaTaskDone = taskDone;
function giftsSection(c) {
  const id = String(c.id); const owned = (() => { try { return JSON.parse(localStorage.getItem("lea.gifts." + id) || "{}") || {}; } catch (_) { return {}; } })();
  const bal = coins();
  return `<section class="rel-card gift-card"><div class="gift-head"><h3>🎁 Galerie de cadeaux</h3><span class="coin-pill">💗 ${bal}</span></div>
    <div class="gift-grid">${GIFTS.map((g) => { const done = g.unique && owned[g.k]; const can = !done && bal >= g.cost;
      return `<button type="button" class="gift-item${can ? "" : " off"}" data-x="gift-send" data-k="${g.k}"${can ? "" : " disabled"}><span class="gift-e">${g.e}</span><strong>${escapeHtml(g.n)}</strong><small>+${g.pts} 💞</small><em>${done ? "Offert" : "💗 " + g.cost}</em>${g.unique ? '<i class="gift-uniq">Unique</i>' : ""}</button>`; }).join("")}</div>
    <small class="hint">Gagne des 💗 avec les tâches du jour. ${escapeHtml(String(c.name || "Elle").split(" ")[0])} remarque ton cadeau et y réagit dans sa réponse.</small></section>`;
}
function tasksSection(c) {
  const d = daily(String(c.id));
  return `<section class="rel-card task-card"><h3>☀️ Tâches du jour</h3>${TASKS.map((t) => { const n = Number(d[t.k] || 0), ok = n >= t.max;
    return `<div class="task-row${ok ? " ok" : ""}"><span class="task-e">${t.e}</span><div><p>${escapeHtml(t.n)}${t.max > 1 ? " (" + Math.min(n, t.max) + "/" + t.max + ")" : ""}</p><small>+${t.coins} 💗${t.max > 1 ? " chaque fois" : ""}</small></div><span class="task-st">${ok ? "✓" : ""}</span></div>`; }).join("")}</section>`;
}
function levelSection(c, b) {
  const L = loveLevel(b.score);
  return `<section class="rel-card lv-card"><div class="lv-top"><span class="lv-n">Lv.${L.n}</span><strong>${escapeHtml(L.name)}</strong></div>
    <p>${escapeHtml(L.desc)} ${L.n < 5 ? "Plus que " + Math.max(1, Math.ceil(L.next - b.score)) + " points pour le Lv." + (L.n + 1) + " « " + escapeHtml(LOVE_LEVELS[L.n][1]) + " »." : "Niveau maximal atteint."}</p>
    <div class="lv-steps">${LOVE_LEVELS.map((l, i) => `<span class="${i < L.n ? "on" : ""}">${i < L.n ? "💗" : "🔒"}<small>Lv.${i + 1}</small></span>`).join("")}</div>
    <button type="button" class="btn btn-secondary lv-intro" data-x="intro-open">📖 Intro de l'histoire</button></section>`;
}
/** Difficulté de l'histoire d'après le tempérament (rythme de la complicité). */
function introDifficulty(c) {
  const t = String(c.temperament || "");
  if (/timide|froide_distante|mysterieuse|fiere|tiraillee|reveuse|intello/.test(t)) return 3;
  if (/coquine|provocatrice|directe_assuree|dominante|rebelle|taquine_joueuse|petillante|bavarde|sportive/.test(t) || (window.leaIsAudacious && window.leaIsAudacious(c))) return 1;
  return 2;
}
function openIntro(c, auto) {
  c = c || state.character; if (!c) return;
  const sc = String(c.scenario || "").replace(/^💜[^\n]*\n+/, "").replace(/^Personnage\s*:[^\n]*\n?/m, "");
  const parts = sc.split(/\n(?=[🔗🏠📖👗💬🤫🎬])/u).map((p) => p.trim()).filter(Boolean).filter((p) => !/^Rôle\s*:|^Conjoint\s*:|^Style\s*:/.test(p)).slice(0, 5);
  const stars = introDifficulty(c);
  const cover = c.cover || (c.gallery && c.gallery[0]) || "";
  openSheet("xs-intro", `<div class="intro-page"${cover ? ` style="--intro-bg:url('${escapeHtml(resolveImgSrc(cover))}')"` : ""}>
    <h2><span>Intro de</span> ${escapeHtml(c.name || "")}</h2>
    <p class="intro-diff">Difficulté : ${"⭐".repeat(stars)}${"☆".repeat(3 - stars)} <small>${stars === 3 ? "elle se livre lentement" : stars === 1 ? "elle ose vite" : "rythme moyen"}</small></p>
    ${parts.map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")}
    <p class="intro-free">Tu peux rester léger, dire la vérité ou lui demander ce qu'elle veut vraiment. Rien n'arrive sans votre accord à tous les deux, et chacun peut faire marche arrière.</p>
    <button type="button" class="btn btn-primary" data-x="intro-close">${auto ? "Commencer" : "Fermer"}</button></div>`);
}
window.leaOpenIntro = openIntro;
/** Cadeau offert : cœurs dépensés, complicité, et un message envoyé à sa place (elle y réagit). */
function sendGift(k) {
  const c = state.character; if (!c) return;
  const g = GIFTS.find((x) => x.k === k); if (!g) return;
  const id = String(c.id);
  const owned = (() => { try { return JSON.parse(localStorage.getItem("lea.gifts." + id) || "{}") || {}; } catch (_) { return {}; } })();
  if (g.unique && owned[g.k]) return;
  if (coins() < g.cost) { toast("Pas assez de 💗 — fais les tâches du jour."); return; }
  addCoins(-g.cost);
  owned[g.k] = (owned[g.k] || 0) + 1; try { localStorage.setItem("lea.gifts." + id, JSON.stringify(owned)); } catch (_) {}
  if (window.leaBondAdd) window.leaBondAdd(id, g.pts, "cadeau : " + g.n.toLowerCase());
  closeSheet("xs-bond"); const el = document.getElementById("xs-bond"); if (el) el.remove();
  taskDone("gift", id);
  const input = $("chat-input");
  if (input && typeof sendMessage === "function") { input.value = "*Je t'offre " + g.fr + " " + g.e + "*"; sendMessage(); }
  toast(g.e + " " + g.n + " offert(e) : +" + g.pts + " 💞", 2600);
}
function openBondInfo() {
  const c = state.character;
  if (!c || !window.leaBond) return;
  const id = String(c.id);
  try { window.leaBondLevelsFor && window.leaBondLevelsFor(c); } catch (_) {}
  const b = window.leaBond(id);
  const first = String(c.name || "Elle").split(" ")[0];
  const cover = c.cover || (c.gallery && c.gallery[0]) || "";
  const levels = ((window.leaBondLevelsFor && window.leaBondLevelsFor(c)) || window.leaBondLevels || []).map((x) => [x.at, x.label]);
  const mood = window.leaMoodInfo ? window.leaMoodInfo(id, c.temperament || "") : null;
  const ch = window.leaChallenge ? window.leaChallenge(id) : { current: null, done: [], total: 0 };
  const reac = { accepte: "a accepté ta dernière proposition", refuse: "a refusé ta dernière proposition", hesite: "hésite encore" }[b.reaction] || "";
  // Jauge circulaire
  const R = 52, C = 2 * Math.PI * R, off = C * (1 - b.score / 100);
  // Courbe d'évolution
  const hist = b.hist.length > 1 ? b.hist : [[0, b.score], [1, b.score]];
  const W = 300, H = 70;
  const pts = hist.map((h, i) => (i / (hist.length - 1) * W).toFixed(1) + "," + (H - h[1] / 100 * H).toFixed(1)).join(" ");
  const span = b.next > b.levelAt0 ? b.next - b.levelAt0 : 1;
  const inLevel = b.next < 100 ? Math.max(0, Math.min(100, Math.round((b.score - b.levelAt0) / span * 100))) : 100;
  let m = {}; try { m = JSON.parse(localStorage.getItem("lea.memory." + id) || "{}") || {}; } catch (_) {}
  const list = (v) => String(v || "").split(/\s*·\s*|\n+/).map((x) => x.trim()).filter(Boolean);
  const mo = list(m.moments), pr = list(m.promises);
  const rewardTxt = (n) => {
    const r = window.leaLevelReward ? window.leaLevelReward(n, c) : null;
    if (!r) return "";
    return r.anime ? ({ lingerie: "illustration manga en lingerie", topless: "illustration manga seins nus", nude: "illustration manga nue (explicite)" }[r.anime]) : "photo : " + (r.labelFr || r.outfitEn.split(",")[0]);
  };
  const absence = b.absence && b.absence.loss > 0 && Date.now() - (b.absence.since || 0) < 30 * 86400000 ? b.absence : null;
  const html = `
  <div class="rel-page">
    <header class="rel-hero">
      <div class="rel-hero-bg" style="background-image:url('${escapeHtml(resolveImgSrc(cover))}')"></div>
      <button type="button" class="rel-close" data-x="bond-close" aria-label="Fermer">✕</button>
      <div class="rel-ring">
        <svg viewBox="0 0 120 120" width="148" height="148">
          <defs><linearGradient id="relg" x1="0" x2="1"><stop offset="0" stop-color="#ec4899"/><stop offset="1" stop-color="#a855f7"/></linearGradient></defs>
          <circle cx="60" cy="60" r="${R}" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="9"/>
          <circle class="rel-ring-arc" cx="60" cy="60" r="${R}" fill="none" stroke="url(#relg)" stroke-width="9" stroke-linecap="round"
            stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}" style="--off:${off.toFixed(1)}" transform="rotate(-90 60 60)"/>
        </svg>
        <div class="rel-ring-photo kenburns" style="background-image:url('${escapeHtml(resolveImgSrc(cover))}')"></div>
      </div>
      <h2>${escapeHtml(first)} et toi</h2>
      <div class="rel-level">💞 <strong>${escapeHtml(b.label)}</strong> · ${b.score}/100</div>
      ${b.next < 100 ? `<div class="rel-next"><div class="bond-bar"><span style="width:${inLevel}%"></span></div><small>Prochain palier à ${b.next}${rewardTxt(b.next) ? " · 🎁 " + escapeHtml(rewardTxt(b.next)) : ""}</small></div>` : `<small>Palier maximal atteint ✨</small>`}
    </header>

    <section class="rel-card rel-desc"><p>${escapeHtml(b.desc || "")}</p></section>

    ${levelSection(c, b)}
    ${tasksSection(c)}
    ${giftsSection(c)}

    ${mood ? `<section class="rel-card rel-mood">
      <div class="rel-card-icon">${mood.emoji}</div>
      <div><h3>Humeur du jour : ${escapeHtml(mood.name)}</h3><p>${escapeHtml(mood.effect)}</p><small>Elle change chaque jour.</small></div>
    </section>` : ""}

    ${absence ? `<section class="rel-card rel-absence">
      <div class="rel-card-icon">💔</div>
      <div><h3>Elle s'est refroidie</h3><p>${absence.days} jours sans nouvelles : −${absence.loss} de complicité${absence.levelDown ? " (retour à « " + escapeHtml(absence.levelDown) + " »)" : ""}. Elle te le fera sentir… à toi de la reconquérir.</p></div>
    </section>` : ""}

    <section class="rel-card rel-challenge">
      <div class="rel-card-icon">🎯</div>
      <div><h3>Défi du moment</h3>
        ${ch.current ? `<p class="rel-challenge-text">${escapeHtml(ch.current.text)}</p><small>Réussi au fil de la conversation : +4 de complicité. C'est elle qui juge.</small>` : `<p>Tous les défis de ce palier sont réussis 🎉</p>`}
        <small class="rel-challenge-count">${ch.done.length} / ${ch.total} défis réussis</small>
      </div>
    </section>

    <section class="rel-stats">
      <div><strong>${b.msgs}</strong><small>échanges</small></div>
      <div><strong>${b.streak > 1 ? "🔥 " + b.streak : b.streak || 0}</strong><small>jours d'affilée</small></div>
      <div><strong>${ch.done.length}</strong><small>défis</small></div>
    </section>

    <section class="rel-card">
      <h3>📈 Évolution</h3>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="80" preserveAspectRatio="none" class="rel-chart">
        <polyline points="0,${H} ${pts} ${W},${H}" fill="rgba(236,72,153,.15)" stroke="none"/>
        <polyline points="${pts}" fill="none" stroke="#ec4899" stroke-width="2"/>
      </svg>
      ${b.last ? `<small>Dernier échange : ${b.last > 0 ? "▲ +" : "▼ "}${b.last}${reac ? " · elle " + reac : ""}.</small>` : ""}
    </section>

    ${(() => {
      const log = Array.isArray(b.log) ? b.log.slice(-14).reverse() : [];
      if (!log.length) return `<section class="rel-card"><h3>🔍 Ce qui fait monter ou baisser</h3><p class="hint">Chaque message sera expliqué ici : ce qui la rapproche, ce qui la fait reculer.</p></section>`;
      const downs = {}, ups = {};
      (b.log || []).forEach((x) => { const k = String(x.why || "").toLowerCase(); if (!k) return; if (x.d < 0) downs[k] = (downs[k] || 0) + 1; else if (x.d > 0.4) ups[k] = (ups[k] || 0) + 1; });
      const top = (o) => Object.entries(o).sort((a2, b2) => b2[1] - a2[1]).slice(0, 3).map(([k2, n2]) => escapeHtml(k2) + (n2 > 1 ? " ×" + n2 : "")).join(" · ");
      const tmpC = String(c.temperament || "");
      const grp = typeof window.leaTempGroup === "function" ? window.leaTempGroup(c) : "neutre";
      const paceTxt = { audace: "Audacieuse : l'intimité monte vite (×1) ; elle aime qu'on ose, l'hésitation la refroidit.", vive: "Directe et vive : l'intimité monte vite (×0,85) ; humour et franchise la touchent.", neutre: "L'intimité monte à un rythme normal (×0,6).", douce: "Douce : l'intimité monte doucement (×0,55) ; la tendresse et les attentions comptent le plus.", reservee: "Réservée : l'intimité monte lentement (×0,4) ; patience et délicatesse, la précipitation la fait reculer.", froide: "Distante : l'intimité monte très lentement (×0,35) ; il faut lui tenir tête et la mériter." }[grp] || "";
      return `<section class="rel-card">
        <h3>🔍 Ce qui fait monter ou baisser</h3>
        ${top(downs) ? `<p><strong>▼ La fait reculer :</strong> ${top(downs)}</p>` : ""}
        ${top(ups) ? `<p><strong>▲ La rapproche :</strong> ${top(ups)}</p>` : ""}
        ${paceTxt ? `<p class="hint">${paceTxt} Plus la relation est forte, plus elle progresse doucement ; une baisse ne compte en entier que pour une insulte ou un refus net.</p>` : ""}
        <ul class="bond-list">${log.map((x) => `<li><strong style="color:${x.d < 0 ? "#f87171" : x.d > 0 ? "#4ade80" : "inherit"}">${x.d > 0 ? "▲ +" : x.d < 0 ? "▼ " : "• "}${x.d}</strong> ${escapeHtml(x.why || (x.d < 0 ? "elle a reculé" : x.d > 0 ? "elle a apprécié" : "neutre"))}${x.mood ? " · " + escapeHtml(x.mood) : ""}${x.defi ? " · 🎯 défi" : ""}${x.streak ? " · 🔥 +" + x.streak : ""}<br><small>« ${escapeHtml(x.msg || "")} »</small></li>`).join("")}</ul>
      </section>`;
    })()}

    <section class="rel-card">
      <h3>🗺️ Les paliers</h3>
      <ol class="rel-steps">${levels.map(([n, l], i) => {
        const got = b.score >= n, cur = b.label === l;
        const rw = rewardTxt(n);
        return `<li class="${got ? "is-got" : ""}${cur ? " is-cur" : ""}" style="--i:${i}">
          <span class="rel-dot">${got ? (cur ? "💞" : "✓") : "🔒"}</span>
          <div><strong>${escapeHtml(l)}</strong> <small>${n}</small>${rw ? `<br><small>🎁 ${escapeHtml(rw)}</small>` : ""}
          ${got && rw && n > 0 ? ` <button type="button" class="btn btn-secondary btn-mini" data-x="reward-again" data-at="${n}">Refaire</button>` : ""}</div></li>`;
      }).join("")}</ol>
    </section>

    ${ch.done.length ? `<section class="rel-card"><h3>🏅 Défis réussis</h3><ul class="bond-list">${ch.done.slice().reverse().map((d) => `<li>${escapeHtml(d.text)} <small>· ${new Date(d.at).toLocaleDateString("fr-FR")}</small></li>`).join("")}</ul></section>` : ""}
    <section class="rel-card">
      ${mo.length ? `<h3>📖 Vos moments marquants</h3><ul class="bond-list">${mo.map((x) => "<li>" + escapeHtml(x) + "</li>").join("")}</ul>` : `<p class="hint">📖 Vos moments marquants apparaîtront ici au fil de l'histoire.</p>`}
      ${pr.length ? `<h3>🤝 Promesses</h3><ul class="bond-list">${pr.map((x) => "<li>" + escapeHtml(x) + "</li>").join("")}</ul>` : ""}
    </section>

    <details class="rel-card rel-settings">
      <summary>⚙️ Réglages et remise à zéro</summary>
      <label class="hint gen-check"><input type="checkbox" id="reward-on"${rewardOn("lea.rewardOn") ? " checked" : ""} /> Une image à chaque nouveau niveau</label>
      <label class="hint gen-check"><input type="checkbox" id="reward-manga"${rewardOn("lea.rewardManga") ? " checked" : ""} /> Illustrations manga explicites (niveaux Amante, Passion, Fusion)</label>
      <label class="hint gen-check"><input type="checkbox" id="real-nudity"${localStorage.getItem("lea.realNudity") === "1" ? " checked" : ""} /> Photos de scène réalistes : nudité autorisée quand la scène l’est (personnages seuls, du catalogue ou créés dans l’appli, 25 ans et plus, jamais d’acte sexuel)</label>
      <p class="hint">Remet la relation au niveau Inconnue (jauge, historique, défis et récompenses). Les conversations et les images sont gardées.</p>
      <label class="hint gen-check"><input type="checkbox" id="bond-reset-mem" /> Effacer aussi ses souvenirs intimes (moments, relation)</label>
      <button type="button" class="btn btn-secondary" data-x="bond-reset">🔄 Remettre l'intimité à zéro</button>
    </details>
    <p class="hint rel-foot">Elle juge elle-même chacun de tes messages selon son caractère et son humeur. Plus de 2 jours sans nouvelles, elle se refroidit un peu chaque jour (jamais plus d'un palier).</p>
  </div>`;
  let el = document.getElementById("xs-bond");
  if (!el) { el = document.createElement("div"); el.id = "xs-bond"; document.body.appendChild(el); }
  el.className = "rel-overlay";
  el.innerHTML = html;
  el.onclick = (e) => { if (e.target.closest("[data-x=bond-close]")) { el.classList.add("is-leaving"); setTimeout(() => el.remove(), 220); } };
  requestAnimationFrame(() => { const arc = el.querySelector(".rel-ring-arc"); if (arc) arc.style.strokeDashoffset = arc.style.getPropertyValue("--off"); });
}

// ---------- Moteur local MNN ----------
function readMnnStatus() {
  try {
    return window.LeaAndroid && window.LeaAndroid.mnnStatus
      ? JSON.parse(window.LeaAndroid.mnnStatus() || "{}") : {};
  } catch (_) { return {}; }
}
function updateMnnStatus() {
  const s = readMnnStatus();
  const el = document.getElementById("mnn-status");
  if (el) {
    el.textContent = s.note || (s.ready ? "Modèle local prêt." : "Moteur local non initialisé.");
    if (s.downloading && Number(s.progress) > 0) el.textContent += " · " + s.progress + "%";
    if (s.modelMb) el.textContent += " · " + s.modelMb + " Mo stockés";
  }
  const btn = document.getElementById("mnn-download");
  if (btn) {
    btn.disabled = !!s.downloading || !!s.ready;
    btn.textContent = s.ready ? "✓ Modèle téléchargé" : s.downloading ? "⏳ Téléchargement…" : "⬇️ Télécharger le modèle (≈ 1,2 Go)";
  }
}
function startMnnModelDownload() {
  const bridge = window.LeaAndroid;
  if (!bridge || typeof bridge.mnnDownloadModel !== "function") {
    toast("Le moteur MNN nécessite la prochaine version Android de Léa Studio.");
    return;
  }
  try {
    const started = JSON.parse(bridge.mnnDownloadModel() || "{}");
    toast(started.ready ? "✓ Modèle MNN déjà présent." : "Téléchargement du modèle local lancé.");
  } catch (e) {
    toast("Téléchargement MNN impossible : " + String(e.message || e).slice(0, 100));
    return;
  }
  const poll = () => {
    updateMnnStatus();
    const s = readMnnStatus();
    if (s.downloading) setTimeout(poll, 1200);
    else if (s.ready) toast("✓ Stable Diffusion 1.5 est prêt hors ligne.");
    else if (s.note && /^Téléchargement MNN :/.test(s.note)) toast(s.note);
  };
  setTimeout(poll, 500);
}

// ---------- Vitesse des images, état AI Horde, diagnostic texte ----------
function imageSpeedHtml() {
  const mode = localStorage.getItem("lea.imgMode") || "equilibre";
  const eng = localStorage.getItem("lea.imgEngine") || "cloudflare";
  const st = (typeof loadSettings === "function" && loadSettings()) || {};
  const nCf = String(st.cfKeys || st.cfToken || "").split(/[\n;]+/).map((x) => x.trim()).filter((x) => x && !x.startsWith("#")).length;
  return `<div class="section">
      <h2>🎨 Moteur d’images</h2>
      <div class="xs-chips" id="img-engine">
        <button type="button" class="dsc-chip${eng === "cloudflare" ? " is-on" : ""}" data-imgengine="cloudflare">☁️ Cloudflare (FLUX)</button>
        <button type="button" class="dsc-chip${eng === "horde" ? " is-on" : ""}" data-imgengine="horde">🐎 AI Horde</button>
        ${String(st.nvidiaKeys || "").trim() ? `<button type="button" class="dsc-chip${eng === "nvidia" ? " is-on" : ""}" data-imgengine="nvidia">🟩 NVIDIA (FLUX)</button>` : ""}
      </div>
      <label class="hint gen-check"><input type="checkbox" id="horde-hd"${(localStorage.getItem("lea.hordeHd") || "1") === "1" ? " checked" : ""} /> AI Horde en HD (modèles SDXL, 832×1216 : rendu proche de Cloudflare ; recommandé : le mode standard n’est presque plus servi par AI Horde)</label>
      <div class="btn-row"><button type="button" class="btn btn-secondary" data-x="cf-add">➕ Ajouter un compte Cloudflare</button></div>
      <p class="hint">Cloudflare : visage et silhouette bien plus fidèles à la photo de référence ; AI Horde prend le relais si Cloudflare échoue. ${nCf ? "<strong>" + nCf + " clé(s) Cloudflare</strong> : quand le quota du jour d’une clé est épuisé, l’appli passe automatiquement à la suivante." : "<strong>Aucune clé Cloudflare</strong> : ajoute-les dans l’onglet Clés (une par ligne, format <code>accountId|token</code> pour des comptes différents)."}</p>
    </div>
    <div class="section">
      <h2>⚡ Vitesse des images</h2>
      <div class="xs-chips" id="img-mode">
        <button type="button" class="dsc-chip${mode === "rapide" ? " is-on" : ""}" data-imgmode="rapide">⚡ Rapide</button>
        <button type="button" class="dsc-chip${mode !== "rapide" ? " is-on" : ""}" data-imgmode="equilibre">🎯 Fidèle</button>
      </div>
      <p class="hint">Rapide : une seule passe, moins d’étapes (environ 2 fois plus rapide), visage un peu moins ressemblant. Fidèle : retouche du visage en gros plan.</p>
    </div>`;
}
function hordeStatusHtml() {
  setTimeout(fillHordeStatus, 50);
  return `<div class="section"><h2>🐎 AI Horde</h2><div class="hint" id="horde-status">Vérification…</div></div>`;
}
async function fillHordeStatus() {
  const el = document.getElementById("horde-status");
  if (!el) return;
  const key = (typeof resolveHordeApiKey === "function" && resolveHordeApiKey()) || "";
  let html = "";
  try {
    const perf = await xGet("https://aihorde.net/api/v2/status/performance", "Accept: application/json\nClient-Agent: LeaStudio:1.2:android");
    if (perf && !perf.error) {
      html += `File d’attente mondiale : <strong>${perf.queued_requests || 0}</strong> demandes · ${perf.worker_count || 0} machines d’images. Attends-toi à ${perf.queued_requests > 800 ? "10 à 20 min par image (heure chargée)" : perf.queued_requests > 300 ? "5 à 10 min par image" : "quelques minutes par image"}.<br>`;
    }
  } catch (_) {}
  if (key && key !== "0000000000") {
    try {
      const u = await xGet("https://aihorde.net/api/v2/find_user", "Accept: application/json\napikey: " + key + "\nClient-Agent: LeaStudio:1.2:android");
      if (u && !u.error && u.username) html += `✓ Clé valide : <strong>${escapeHtml(u.username)}</strong> · ${Math.round(u.kudos || 0)} kudos, soit environ ${Math.max(0, Math.round((u.kudos || 0) / 300))} min d’avance dans la file (1 000 kudos ≈ 3 min).`;
      else html += "⚠ Clé refusée par AI Horde : vérifie-la plus bas.";
    } catch (_) { html += "Clé enregistrée (vérification impossible pour l’instant)."; }
  } else {
    html += `<strong>Pas de clé : tes demandes passent en dernier.</strong> Clé gratuite en 3 étapes :<br>
      1. Ouvre aihorde.net/register et choisis un nom d’utilisateur.<br>
      2. Copie la clé API affichée (garde-la, elle n’est montrée qu’une fois).<br>
      3. Colle-la dans le champ « Clé AI Horde » de cet onglet.
      <div class="btn-row" style="margin-top:8px"><button type="button" class="btn btn-secondary" data-x="open-url" data-url="https://aihorde.net/register">Créer ma clé</button></div>`;
  }
  el.innerHTML = html || "AI Horde injoignable pour l’instant.";
}
function llmTraceHtml() {
  const t = (window.leaLlmTrace ? window.leaLlmTrace() : []).slice(-3).reverse();
  if (!t.length) return "";
  const line = (x) => `${new Date(x.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${escapeHtml(x.engine)} ${escapeHtml(String(x.model || "").split("/").pop())} · <strong>${(x.ms / 1000).toFixed(1)} s</strong>${x.chars ? " · ~" + (x.chars / 3500).toFixed(1) + " k jetons envoyés" : ""}${x.tries && x.tries.length > 1 ? " · essais : " + escapeHtml(x.tries.join(", ")) : ""}${x.error ? " · ✗ " + escapeHtml(String(x.error).slice(0, 80)) : ""}`;
  return `<div class="section"><h2>⏱️ Dernières réponses</h2><p class="hint">${t.map(line).join("<br>")}</p><p class="hint">Dans « essais », <strong>refus</strong> signifie que le fournisseur/modèle a bloqué la génération. Une réponse du personnage comme « je ne suis pas prête » est une réaction de roleplay et n’est pas un refus technique.</p></div>`;
}

// ---------- Confidentialité : verrouillage, notifications discrètes, applis récentes ----------
function privacyPrefs() { return Object.assign({ lock: false, pin: "", bio: false, delay: 60, secure: false, discreet: false }, xLoad("lea.privacy", {})); }
function savePrivacy(p) {
  xSave("lea.privacy", p);
  const a = LA();
  try { if (a && a.setSecureWindow) a.setSecureWindow(!!p.secure); } catch (_) {}
  try { if (a && a.setNotifDiscreet) a.setNotifDiscreet(!!p.discreet); } catch (_) {}
}
function pinHash(pin) { return String(xHash("lea-pin:" + pin) ^ xHash(pin + ":studio")); }
function privacyHtml() {
  const p = privacyPrefs();
  const bioOk = !!(LA() && LA().biometricAvailable && LA().biometricAvailable());
  return `<div class="section">
      <h2>🔒 Confidentialité</h2>
      <label class="xs-switch"><input type="checkbox" id="pv-lock"${p.lock ? " checked" : ""} /> Verrouiller l’appli par code</label>
      ${p.lock ? `<label class="xs-switch"><input type="checkbox" id="pv-bio"${p.bio ? " checked" : ""}${bioOk ? "" : " disabled"} /> Déverrouiller avec l’empreinte / le visage${bioOk ? "" : " (indisponible)"}</label>
      <label class="hint" for="pv-delay">Verrouiller après</label>
      <select class="dsc-sort" id="pv-delay">
        ${[[0, "Immédiatement"], [60, "1 minute"], [300, "5 minutes"], [1800, "30 minutes"]].map(([v, l]) => `<option value="${v}"${Number(p.delay) === v ? " selected" : ""}>${l}</option>`).join("")}
      </select>
      <div class="btn-row" style="margin-top:8px"><button type="button" class="btn btn-secondary" data-x="pv-pin">Changer le code</button></div>` : ""}
      <label class="xs-switch"><input type="checkbox" id="pv-discreet"${p.discreet ? " checked" : ""} /> Notifications discrètes (« Nouveau message », sans nom ni image)</label>
      <label class="xs-switch"><input type="checkbox" id="pv-secure"${p.secure ? " checked" : ""} /> Masquer dans les applis récentes (bloque aussi les captures d’écran)</label>
      <p class="hint">Sur l’écran verrouillé, les notifications sont toujours neutres (sans nom, texte ni image).</p>
    </div>
    ${updateHtml()}`;
}
function askNewPin() {
  const a = prompt("Choisis un code (4 à 8 chiffres) :");
  if (a == null) return false;
  if (!/^\d{4,8}$/.test(a)) { toast("Le code doit faire 4 à 8 chiffres."); return false; }
  const b = prompt("Confirme le code :");
  if (b !== a) { toast("Les codes ne correspondent pas."); return false; }
  const p = privacyPrefs(); p.pin = pinHash(a); p.lock = true; savePrivacy(p);
  toast("🔒 Code enregistré.");
  return true;
}
let lockedSince = 0;
let hiddenAt = 0;
function showLock() {
  const p = privacyPrefs();
  if (!p.lock || !p.pin || document.getElementById("xs-lock")) return;
  const el = document.createElement("div");
  el.id = "xs-lock";
  el.className = "xs-lock";
  el.innerHTML = `<div class="xs-lock-box">
      <div class="xs-lock-title">🔒 Léa Studio</div>
      <div class="xs-lock-dots" id="xs-lock-dots"></div>
      <div class="xs-lock-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "bio", 0, "del"].map((k) =>
        `<button type="button" data-k="${k}">${k === "del" ? "⌫" : k === "bio" ? (p.bio ? "👆" : "") : k}</button>`).join("")}</div>
      <div class="hint" id="xs-lock-msg"></div>
    </div>`;
  document.body.appendChild(el);
  let code = "";
  const dots = () => { document.getElementById("xs-lock-dots").textContent = "•".repeat(code.length) || " "; };
  dots();
  el.querySelector(".xs-lock-pad").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const k = b.dataset.k;
    if (k === "del") code = code.slice(0, -1);
    else if (k === "bio") { if (p.bio && LA() && LA().biometricAuth) LA().biometricAuth(); return; }
    else if (code.length < 8) code += k;
    dots();
    if (code.length >= 4 && pinHash(code) === p.pin) unlock();
    else if (code.length >= 8) { document.getElementById("xs-lock-msg").textContent = "Code incorrect"; code = ""; dots(); }
  };
  if (p.bio && LA() && LA().biometricAuth) setTimeout(() => LA().biometricAuth(), 300);
}
function unlock() { const el = document.getElementById("xs-lock"); if (el) el.remove(); }
window.leaOnBiometric = function (ok) { if (ok) unlock(); };

// ---------- Mise à jour ----------
function updateHtml() {
  let v = {};
  try { v = JSON.parse((LA() && LA().appVersion && LA().appVersion()) || "{}"); } catch (_) {}
  const u = xLoad("lea.update", {});
  return `<div class="section"><h2>🔄 Mises à jour</h2>
      <p class="hint">Version installée : build ${escapeHtml(String(v.code || "?"))}${u.build && u.build > Number(v.code || 0) ? ` · <strong>build ${u.build} disponible</strong>` : ""}</p>
      <div class="btn-row"><button type="button" class="btn btn-secondary" data-x="update-check">Vérifier maintenant</button>
      ${u.build && u.build > Number(v.code || 0) ? `<button type="button" class="btn btn-primary" data-x="open-url" data-url="${escapeHtml(u.url || "")}">⬇ Installer la mise à jour</button>` : ""}</div>
      <p class="hint">Le téléchargement s’ouvre dans le navigateur ; ouvre ensuite le fichier pour installer (tes données sont conservées).</p></div>`;
}
async function checkUpdate(manual) {
  const a = LA();
  if (!a || !a.appVersion) { if (manual) toast("Vérification disponible dans l’appli Android."); return; }
  let cur = 0;
  try { cur = Number(JSON.parse(a.appVersion()).code) || 0; } catch (_) {}
  const rel = await xGet("https://api.github.com/repos/davidc2115/lea-studio/releases/tags/apk-latest", "Accept: application/vnd.github+json");
  if (!rel || rel.error) { if (manual) toast("Impossible de vérifier : " + String((rel && rel.error) || "").slice(0, 80)); return; }
  const m = String(rel.name || "").match(/build (\d+)/) || String(rel.body || "").match(/build: (\d+)/);
  const build = m ? Number(m[1]) : 0;
  const asset = (rel.assets || []).find((x) => /lea-studio\.apk$/.test(x.name)) || (rel.assets || [])[0];
  const url = asset ? asset.browser_download_url : "https://github.com/davidc2115/lea-studio/releases/tag/apk-latest";
  xSave("lea.update", { build, url, checked: Date.now() });
  if (build > cur) toast("🔄 Mise à jour disponible (build " + build + ") : Réglages › Général.", 5000);
  else if (manual) toast(build ? "✓ Tu as la dernière version." : "Numéro de build inconnu : la prochaine version l’indiquera.");
  if (state.view === "settings") { try { renderSettings(); } catch (_) {} }
}

// ---------- Événements ----------
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-x], [data-imgmode], [data-imgengine]");
  if (!b) return;
  if (b.dataset.imgengine) {
    localStorage.setItem("lea.imgEngine", b.dataset.imgengine);
    document.querySelectorAll("#img-engine .dsc-chip").forEach((x) => x.classList.toggle("is-on", x === b));
    return;
  }
  if (b.dataset.imgmode) {
    localStorage.setItem("lea.imgMode", b.dataset.imgmode);
    document.querySelectorAll("#img-mode .dsc-chip").forEach((x) => x.classList.toggle("is-on", x === b));
    return;
  }
  const x = b.dataset.x;
  if (x === "surprise") { if (!state.sending) sendMessage({ surprise: true }); return; }
  if (x === "img-fav") { e.stopPropagation(); const on = toggleFav(b.dataset.key); b.textContent = on ? "♥" : "♡"; const card = b.closest(".gal-card"); if (card) card.classList.toggle("is-fav", on); return; }
  if (x === "lb-fav") { const k = currentLbKey(); if (k) { toggleFav(k); lightboxExtras(k); } return; }
  if (x === "lb-redo") { const k = currentLbKey(); if (k) redoImage(k); return; }
  if (x === "lb-retouch") { const k = currentLbKey(); if (k) retouchImage(k); return; }
  if (x === "lb-up") { rateImage(currentLbKey(), 1); return; }
  if (x === "lb-down") { rateImage(currentLbKey(), -1); return; }
  if (x === "lb-upscale") { const k = currentLbKey(); if (k) upscaleImage(k); return; }
  if (x === "lb-faceref") { setFaceRef(currentLbKey()); return; }
  if (x === "lb-scene") { showSceneDetails(currentLbKey()); return; }
  if (x === "keys-test") {
    runKeyTest().catch((e) => { const out = document.getElementById("keys-test-out"); if (out) out.innerHTML += "<br>⚠️ Test interrompu : " + escapeHtml(String((e && e.message) || e).slice(0, 200)); });
    return;
  }
  if (x === "mnn-download") { startMnnModelDownload(); return; }
  if (x === "cf-add") { addCloudflareAccount(); return; }
  if (x === "bond-reset") {
    const c = state.character;
    if (!c || !window.leaResetBond) return;
    const mem = !!(document.getElementById("bond-reset-mem") || {}).checked;
    if (!confirm("Remettre à zéro l’intimité avec " + (c.name || "ce personnage") + " ?" + (mem ? " Ses souvenirs intimes seront aussi effacés." : ""))) return;
    window.leaResetBond(String(c.id), mem);
    try { const pill = document.querySelector("[data-x=\"bond-info\"]"); if (pill) { pill.dataset.shownAt = ""; } } catch (_) {}
    try { refreshBondPill(c); } catch (_) {}
    toast("🔄 Intimité remise à zéro avec " + String(c.name || "elle").split(" ")[0] + ".", 3500);
    openBondInfo();
    return;
  }
  if (x === "reward-again") { const at = Number(b.dataset.at || 0); if (state.character && at) levelReward(state.character, at, true); return; }
  if (x === "recover-backups") { recoverFromBackups(true); return; }
  if (x === "bond-info") { openBondInfo(); return; }
  if (x === "gift-send") { sendGift(b.dataset.k); return; }
  if (x === "intro-open") { openIntro(state.character, false); return; }
  if (x === "intro-close") { closeSheet("xs-intro"); return; }
  if (x === "tastes-reset") { xSave("lea.tastes", { outfit: {}, pose: {}, place: {}, on: tastes().on }); toast("Goûts oubliés."); if (state.view === "settings") renderSettings(); return; }
  if (x === "gal-keepfav") { keepFavoritesOnly(); return; }
  if (x === "open-url") { const u = b.dataset.url; const a = LA(); if (a && a.openUrl) a.openUrl(u); else window.open(u, "_blank"); return; }
  if (x === "update-check") { checkUpdate(true); return; }
  if (x === "pv-pin") { askNewPin(); return; }
  if (x === "handsfree") { closeSheet("xs-stories"); closeSheet("xs-scene"); setHandsFree(!handsFree); return; }
  if (x === "scene-tools") { if (state.character) sceneToolsSheet(state.character); return; }
  if (x === "scene-save") { if (state.character) sceneToolsSave(state.character); return; }
  if (x === "story-branch") { closeSheet("xs-scene"); if (state.character) branchStory(state.character); return; }
  if (x === "tag-search") {
    state.discover = Object.assign({}, state.discover || {}, { tag: b.dataset.tag || "", role: "", q: "" });
    showView("discover");
    return;
  }
  if (x === "npc-add") { if (state.character) npcAdd(state.character); return; }
  if (x === "npc-del") {
    const c = state.character; if (!c) return;
    const list = npcsOf(String(c.id)); list.splice(Number(b.dataset.i), 1);
    try { localStorage.setItem("lea.npcs." + c.id, JSON.stringify(list)); } catch (_) {}
    const box = document.getElementById("xs-npc-list"); if (box) box.innerHTML = npcListHtml(String(c.id));
    return;
  }
  if (x === "guest-pick") { if (state.character) guestPicker(state.character); return; }
  if (x === "guest-set") {
    const c = state.character; if (!c) return;
    const g = window.leaFindChar ? window.leaFindChar(b.dataset.gid) : null;
    try { localStorage.setItem("lea.guest." + c.id, String(b.dataset.gid)); } catch (_) {}
    closeSheet("xs-guest"); closeSheet("xs-scene");
    toast("👥 " + (g ? g.name : "Elle") + " rejoint la scène. Écris pour l’accueillir.", 3500);
    return;
  }
  if (x === "guest-clear") { const c = state.character; if (c) try { localStorage.removeItem("lea.guest." + c.id); } catch (_) {} closeSheet("xs-scene"); toast("👥 Scène à deux de nouveau.", 2500); return; }
  if (x === "scene-photo") { closeSheet("xs-photo"); if (state.character) generateSceneImage(state.character); return; }
  if (x === "scene-manga") { closeSheet("xs-photo"); if (state.character) generateMangaScene(state.character); return; }
  if (x === "msg-edit" || x === "msg-del" || x === "alt-prev" || x === "alt-next") { messageAction(x, Number(b.dataset.ts || 0)); return; }
  if (x === "selfie-offer") { b.remove(); if (state.character) generateSceneImage(state.character); return; }
  if (x === "chat-delete") { closeSheet("xs-stories"); const d = document.getElementById("chat-delete"); if (d) d.click(); return; }
});
document.addEventListener("change", (e) => {
  const id = e.target && e.target.id;
  if (!id || id.indexOf("pv-") !== 0) return;
  const p = privacyPrefs();
  if (id === "pv-lock") {
    if (e.target.checked) { if (!p.pin && !askNewPin()) { e.target.checked = false; return; } p.lock = true; }
    else p.lock = false;
    xSave("lea.privacy", Object.assign(privacyPrefs(), { lock: p.lock }));
    try { renderSettings(); } catch (_) {}
    return;
  }
  if (id === "pv-bio") p.bio = e.target.checked;
  if (id === "pv-delay") p.delay = Number(e.target.value) || 0;
  if (id === "pv-discreet") p.discreet = e.target.checked;
  if (id === "pv-secure") p.secure = e.target.checked;
  savePrivacy(p);
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") hiddenAt = Date.now();
  else if (hiddenAt) {
    const p = privacyPrefs();
    if (p.lock && Date.now() - hiddenAt >= Number(p.delay || 0) * 1000) showLock();
  }
});
// Démarrage : verrou, réglages de confidentialité côté Android, vérification de mise à jour (toutes les 12 h)
(function bootExtras() {
  const p = privacyPrefs();
  if (p.lock) showLock();
  savePrivacy(p);
  const u = xLoad("lea.update", {});
  if (!u.checked || Date.now() - u.checked > 12 * 3600 * 1000) setTimeout(() => { checkUpdate(false).catch(() => {}); }, 8000);
})();

document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "tastes-on") { const t = tastes(); t.on = !!e.target.checked; xSave("lea.tastes", t); }
});

document.addEventListener("change", (e) => {
  if (e.target && e.target.id === "horde-hd") localStorage.setItem("lea.hordeHd", e.target.checked ? "1" : "0");
  if (e.target && e.target.id === "reward-on") localStorage.setItem("lea.rewardOn", e.target.checked ? "1" : "0");
  if (e.target && e.target.id === "reward-manga") localStorage.setItem("lea.rewardManga", e.target.checked ? "1" : "0");
  if (e.target && e.target.id === "real-nudity") localStorage.setItem("lea.realNudity", e.target.checked ? "1" : "0");
});
/** Ajoute un compte Cloudflare (Account ID + token) à la liste des clés, au format accountId|token. */
function addCloudflareAccount() {
  const acc = (prompt("Account ID Cloudflare (32 caractères, tableau de bord › Workers AI) :") || "").trim().replace(/\s+/g, "");
  if (!acc) return;
  if (!/^[0-9a-f]{32}$/i.test(acc)) { toast("Account ID invalide : 32 caractères hexadécimaux attendus.", 5000); return; }
  const tok = (prompt("Token API de ce compte (droit « Workers AI ») :") || "").trim();
  if (tok.length < 20) { toast("Token trop court.", 4000); return; }
  const s = loadSettings() || {};
  const lines = String(s.cfKeys || "").split(/\n+/).map((x) => x.trim()).filter(Boolean);
  if (lines.some((l) => l.indexOf(acc + "|") === 0 && l.slice(acc.length + 1) === tok)) { toast("Ce compte est déjà enregistré."); return; }
  lines.push(acc + "|" + tok);
  s.cfKeys = lines.join("\n");
  saveSettings(s);
  toast("☁️ Compte ajouté (" + lines.length + " clé(s)). Teste-le dans Clés IA › Tester mes clés.", 5000);
  if (state.view === "settings") renderSettings();
}

// Migration unique : l'ancien modèle Cloudflare par défaut (FLUX.2 klein 4B, morphologie mal suivie) → klein 9B
setTimeout(() => { try {
  if (!localStorage.getItem("lea.cfModelMig9")) {
    const st = loadSettings() || {};
    if (!st.cfModel || /flux-2-klein-4b/.test(st.cfModel)) { st.cfModel = "@cf/black-forest-labs/flux-2-klein-9b"; saveSettings(st); }
    localStorage.setItem("lea.cfModelMig9", "1");
  }
} catch (_) {} }, 1500);
