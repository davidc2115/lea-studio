/*
 * Registre des conversations (Léa Studio)
 * ----------------------------------------
 * Une copie indépendante et durable de CHAQUE conversation, quelle que soit la façon dont elle a été enregistrée
 * ailleurs (conversation active « lea.chat.<id> », histoires archivées « lea.storydata.<id>.<histoire> », copies
 * natives de secours). Toutes les écritures passent par le stockage : on les observe au niveau de setItem, donc
 * aucune des nombreuses façons d'enregistrer une discussion n'y échappe.
 *
 *   lea.conv.<id>@<histoire>   → { id, sid, title, messages, updated }
 *   lea.convIndex             → { "<id>@<histoire>": { id, sid, title, n, ts, preview } }
 *
 * Règles : on ne réduit jamais une conversation en silence. Si une version nettement plus courte arrive (relecture
 * ratée, histoire redémarrée…), l'ancienne est gardée à part comme « copie » visible dans la liste du Chat.
 * Seule une suppression demandée par l'utilisateur efface une entrée.
 */
(function () {
  "use strict";
  const PFX = "lea.conv.";
  const IDX = "lea.convIndex";
  const rawGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  let busy = false; // évite que nos propres écritures se réobservent

  const msgsOf = (chat) => (chat && Array.isArray(chat.messages) ? chat.messages.filter((m) => m && (m.role === "user" || m.role === "assistant")) : []);
  const keyOf = (id, sid) => PFX + id + "@" + sid;
  const mid = (m) => String(m.id || m.spontId || [m.role, Number(m.ts) || 0, String(m.content || "").slice(0, 80)].join("|"));
  const lastTs = (ms) => ms.reduce((a, m) => Math.max(a, Number(m && m.ts) || Date.parse(m && m.ts) || 0), 0);

  function loadIndex() { try { const o = JSON.parse(rawGet(IDX) || "{}"); return o && typeof o === "object" ? o : {}; } catch (_) { return {}; } }
  function saveIndex(ix) { busy = true; try { localStorage.setItem(IDX, JSON.stringify(ix)); } catch (_) {} finally { busy = false; } }
  function read(id, sid) { try { const o = JSON.parse(rawGet(keyOf(id, sid)) || "null"); return o && Array.isArray(o.messages) ? o : null; } catch (_) { return null; } }
  function storyTitle(id, sid) {
    try { const s = JSON.parse(rawGet("lea.stories." + id) || "null"); const it = s && Array.isArray(s.list) ? s.list.find((x) => x && String(x.id) === String(sid)) : null; if (it && it.title) return String(it.title); } catch (_) {}
    return "";
  }
  function activeStory(id) {
    try { const s = JSON.parse(rawGet("lea.stories." + id) || "null"); if (s && Array.isArray(s.list) && s.list.length) return String(s.active || s.list[0].id || "s1"); } catch (_) {}
    return "s1";
  }

  function write(id, sid, messages, title) {
    const rec = { id: String(id), sid: String(sid), title: title || storyTitle(id, sid) || "", messages, updated: Date.now() };
    busy = true;
    try { localStorage.setItem(keyOf(id, sid), JSON.stringify(rec)); } catch (_) { busy = false; return false; }
    busy = false;
    const ix = loadIndex();
    const last = messages[messages.length - 1] || {};
    ix[id + "@" + sid] = { id: String(id), sid: String(sid), title: rec.title, n: messages.length, ts: lastTs(messages) || Date.now(), preview: String(last.content || "").replace(/\s+/g, " ").slice(0, 90), user: messages.some((m) => m.role === "user") ? 1 : 0 };
    saveIndex(ix);
    return true;
  }
  function copyAside(id, sid, messages, why) {
    if (!messages.some((m) => m.role === "user")) return; // un simple message d'accueil ne mérite pas de copie
    const ix = loadIndex(), sig = messages.length + ":" + lastTs(messages);
    // même copie déjà gardée : rien à faire
    if (Object.keys(ix).some((k) => k.indexOf(id + "@" + sid + "-r") === 0 && (ix[k].n + ":" + ix[k].ts) === sig)) return;
    const cid = sid + "-r" + Date.now().toString(36);
    const d = new Date(lastTs(messages) || Date.now());
    write(id, cid, messages, "Copie gardée (" + why + ") · " + d.toLocaleDateString("fr-FR") + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
  }

  /** Écriture normale (observée) : petites retouches acceptées, grosse perte → l'ancienne version mise de côté. */
  function put(id, sid, chat) {
    const ms = msgsOf(chat);
    if (!id || !sid || !ms.length) return;
    const ex = read(id, sid);
    if (ex) {
      const em = msgsOf(ex);
      if (em.length === ms.length && lastTs(em) === lastTs(ms) && String((em[em.length - 1] || {}).content) === String((ms[ms.length - 1] || {}).content)) return;
      // Retombée à l'accueil seul alors qu'elle était longue (relecture ratée) : la version longue reste la bonne,
      // et la conversation active sera réparée (un vrai « Recommencer » retire d'abord l'entrée du registre)
      if (ms.length <= 2 && em.length >= 6) { setTimeout(() => repairOpen(id, sid), 0); return; }
      if (ms.length < em.length - 3) copyAside(id, sid, em, "version plus longue");
    }
    write(id, sid, ms);
  }
  /** Récupération (migration, copies de secours) : on n'efface rien, on ajoute seulement ce qui manque. */
  function absorb(id, sid, chat, why) {
    const ms = msgsOf(chat);
    if (!id || !sid || !ms.length) return;
    const ex = read(id, sid);
    if (!ex) { write(id, sid, ms); return; }
    const em = msgsOf(ex), have = new Set(em.map(mid));
    const extra = ms.filter((m) => !have.has(mid(m)));
    if (!extra.length) return;
    const theirs = new Set(ms.map(mid));
    if (em.every((m) => theirs.has(mid(m)))) write(id, sid, ms); // la nouvelle contient tout l'ancienne : on la prend
    else copyAside(id, sid, ms, why || "récupérée");
  }

  // ---------- Observation de toutes les écritures ----------
  const pending = new Map();
  function observe(key, value) {
    if (busy || typeof key !== "string") return;
    let m = key.match(/^lea\.chat\.(.+)$/);
    let n = !m && key.match(/^lea\.storydata\.(.+)\.([^.]+)$/);
    if (!m && !n) return;
    clearTimeout(pending.get(key));
    pending.set(key, setTimeout(() => {
      pending.delete(key);
      try {
        if (m) {
          const chat = JSON.parse(String(value || "null"));
          if (!chat) return;
          put(m[1], String(chat.storyId || activeStory(m[1])), chat);
        } else {
          const d = JSON.parse(String(value || "null"));
          const chat = d && d.chat ? (typeof d.chat === "string" ? JSON.parse(d.chat) : d.chat) : null;
          if (chat) put(n[1], n[2], chat);
        }
      } catch (_) {}
    }, 250));
  }
  const prevSet = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key, value) {
    const r = prevSet.call(this, key, value);
    try { if (this === window.localStorage) observe(key, value); } catch (_) {}
    return r;
  };

  // ---------- Migration : toutes les sources connues, une fois par démarrage (idempotent) ----------
  function migrate() {
    const keys = [];
    try { for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i)); } catch (_) {}
    let count = 0;
    keys.forEach((k) => {
      try {
        let m = k && k.match(/^lea\.chat\.(.+)$/);
        if (m) {
          const chat = JSON.parse(rawGet(k) || "null");
          if (chat) { absorb(m[1], String(chat.storyId || activeStory(m[1])), chat); count++; }
          // copies natives de secours de la conversation active
          if (typeof window.leaKvAlt === "function") ["bak", "keep"].forEach((w) => {
            try { const alt = JSON.parse(window.leaKvAlt(k, w) || "null"); if (alt) absorb(m[1], String(alt.storyId || activeStory(m[1])), alt, "copie de secours"); } catch (_) {}
          });
          return;
        }
        const n = k && k.match(/^lea\.storydata\.(.+)\.([^.]+)$/);
        if (n) {
          const d = JSON.parse(rawGet(k) || "null");
          const chat = d && d.chat ? (typeof d.chat === "string" ? JSON.parse(d.chat) : d.chat) : null;
          if (chat) { absorb(n[1], n[2], chat); count++; }
        }
      } catch (_) {}
    });
    return count;
  }

  // ---------- Liste du Chat : registre + anciennes sources ----------
  function entries() {
    const ix = loadIndex();
    return Object.keys(ix).map((k) => ix[k]).filter((e) => e && e.user);
  }
  /** Rend une entrée du registre ouvrable par le chemin habituel (histoire archivée + index des histoires). */
  function materialize(id, sid) {
    const rec = read(id, sid);
    if (!rec || !rec.messages.length) return false;
    try {
      const act = activeStory(id);
      if (String(act) === String(sid)) {
        // histoire active : si la conversation active a perdu des messages, on la répare
        const cur = msgsOf(JSON.parse(rawGet("lea.chat." + id) || "null"));
        if (cur.length < rec.messages.length - 3 || !cur.length) {
          const base = JSON.parse(rawGet("lea.chat." + id) || "null") || {};
          busy = true; try { localStorage.setItem("lea.chat." + id, JSON.stringify(Object.assign({}, base, { messages: rec.messages, storyId: sid }))); } finally { busy = false; }
        }
        return true;
      }
      const sk = "lea.storydata." + id + "." + sid;
      const d = JSON.parse(rawGet(sk) || "null") || {};
      const have = d.chat ? msgsOf(typeof d.chat === "string" ? JSON.parse(d.chat) : d.chat) : [];
      if (have.length < rec.messages.length) {
        d.chat = JSON.stringify({ messages: rec.messages, storyId: sid });
        busy = true; try { localStorage.setItem(sk, JSON.stringify(d)); } finally { busy = false; }
      }
      const s = JSON.parse(rawGet("lea.stories." + id) || "null") || { active: act, list: [{ id: act, title: "Histoire 1" }] };
      s.list = Array.isArray(s.list) ? s.list : [];
      if (!s.list.some((x) => x && String(x.id) === String(sid))) {
        s.list.push({ id: sid, title: rec.title || "Conversation retrouvée", created: Date.now() });
        localStorage.setItem("lea.stories." + id, JSON.stringify(s));
      }
      return true;
    } catch (_) { return false; }
  }
  /** Répare tout de suite une conversation active retombée à l'accueil (et l'écran si elle est ouverte). */
  function repairOpen(id, sid) {
    try {
      if (String(activeStory(id)) !== String(sid)) return;
      const rec = read(id, sid); if (!rec) return;
      materialize(id, sid);
      if (typeof state !== "undefined" && state && state.character && String(state.character.id) === String(id) && state.chat && msgsOf(state.chat).length <= 2) {
        state.chat = Object.assign({}, state.chat, { messages: rec.messages, storyId: sid });
        try { if (state.view === "chat" && typeof renderChat === "function") renderChat(); } catch (_) {}
        try { if (typeof toast === "function") toast("💾 Conversation retrouvée (" + rec.messages.length + " messages).", 5000); } catch (_) {}
      }
    } catch (_) {}
  }
  function remove(id, sid) {
    busy = true;
    try { localStorage.removeItem(keyOf(id, sid)); } catch (_) {}
    busy = false;
    const ix = loadIndex(); delete ix[id + "@" + sid]; saveIndex(ix);
  }
  function removeAllFor(id, sid) {
    // l'histoire et ses copies gardées ; les écritures en attente de cette conversation sont annulées
    ["lea.chat." + id, "lea.storydata." + id + "." + sid].forEach((k) => { clearTimeout(pending.get(k)); pending.delete(k); });
    const ix = loadIndex();
    Object.keys(ix).forEach((k) => { if (k === id + "@" + sid || k.indexOf(id + "@" + sid + "-r") === 0) { busy = true; try { localStorage.removeItem(PFX + k); } catch (_) {} busy = false; delete ix[k]; } });
    saveIndex(ix);
  }

  window.LeaConv = { put, absorb, read, entries, materialize, remove, removeAllFor, migrate, activeStory };

  // Liste du Chat : ajoute ce que le registre connaît (conversations perdues ailleurs, copies gardées) et remplace
  // une conversation affichée tronquée par sa version complète.
  if (typeof window.readSavedChats === "function" || typeof readSavedChats === "function") {
    const orig = readSavedChats;
    window.readSavedChats = readSavedChats = function () {
      const list = orig();
      try {
        entries().forEach((e) => {
          const rec = read(e.id, e.sid);
          if (!rec || !rec.messages.length) return;
          const found = list.find((x) => String(x.id) === String(e.id) && String(x.storyId) === String(e.sid));
          if (found) {
            if (found.messages.length < rec.messages.length) { found.messages = rec.messages; found.latest = lastTs(rec.messages); materialize(e.id, e.sid); }
            return;
          }
          materialize(e.id, e.sid);
          const character = (typeof resolveCharacterForChat === "function" && resolveCharacterForChat(e.id)) || { id: e.id, name: e.id };
          list.push({ id: String(e.id), storyId: String(e.sid), storyTitle: rec.title || storyTitle(e.id, e.sid) || "Conversation retrouvée", character, messages: rec.messages, latest: lastTs(rec.messages), archived: String(activeStory(e.id)) !== String(e.sid) });
        });
      } catch (_) {}
      return list.sort((a, b) => b.latest - a.latest);
    };
  }

  setTimeout(() => {
    try {
      const n = migrate();
      // Conversations actives retombées à l'accueil : réparées depuis le registre
      entries().forEach((e) => { try { if (String(activeStory(e.id)) === String(e.sid) && msgsOf(JSON.parse(rawGet("lea.chat." + e.id) || "null")).length <= 2 && e.n >= 6) materialize(e.id, e.sid); } catch (_) {} });
      if (n && !rawGet("lea.convMigrated1")) { localStorage.setItem("lea.convMigrated1", String(Date.now())); }
      if (typeof state !== "undefined" && state && state.view === "chat" && typeof renderChatHistory === "function") renderChatHistory();
    } catch (_) {}
  }, 1500);
})();
