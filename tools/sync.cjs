#!/usr/bin/env node
/*
 * Source unique : les catalogues de android/app/src/main/assets/www/characters*.js.
 * Ce script :
 *  1. réécrit ces catalogues en JSON compact (chargement plus rapide au démarrage) ;
 *  2. copie l'application web (catalogues + app.js, native-api.js, styles.css,
 *     index.html, importer.js, scenario-legacy.js) dans public/ ;
 *  3. régénère character.json / dialogue.json / descriptif.md des dossiers characters/
 *     (Android et web) à partir des catalogues.
 *
 * Après toute modification de fiche (à la main ou via tools/*.cjs) :
 *   node tools/sync.cjs
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const SRC = path.join(ROOT, "android/app/src/main/assets/www");
const WEB = path.join(ROOT, "public");
const APP_FILES = ["app.js", "native-api.js", "styles.css", "index.html", "importer.js", "scenario-legacy.js", "physique-gen.js", "app-extras.js", "lexique-fr.js", "conv-store.js", "realisme.js", "memoire-longue.js", "suivi-scene.js", "qui-est-qui.js", "fil-recit.js", "caractere.js", "temperament.js", "coherence.js", "profil.js", "conversation.js", "moteur.js", "trio.js", "decor.js"];

const catalogs = fs.readdirSync(SRC).filter((f) => /^characters.*\.js$/.test(f)).sort();
const byId = new Map();
let sizeBefore = 0, sizeAfter = 0;
for (const f of catalogs) {
  const fp = path.join(SRC, f);
  const text = fs.readFileSync(fp, "utf8");
  sizeBefore += Buffer.byteLength(text);
  const m = text.match(/^(window\.\w+)\s*=\s*([\s\S]*?);?\s*$/);
  let arr = null;
  try { arr = m ? JSON.parse(m[2]) : null; } catch (_) { arr = null; }
  if (!arr) {
    // Catalogue avec du code en plus du tableau (ex. migrations) : recopié tel quel, jamais reformaté
    global.window = global.window || {};
    vm.runInNewContext(text, { window: global.window });
    for (const k of Object.keys(global.window)) if (Array.isArray(global.window[k])) for (const c of global.window[k]) if (c && c.id && !byId.has(String(c.id))) byId.set(String(c.id), c);
    fs.writeFileSync(path.join(WEB, f), text);
    sizeAfter += Buffer.byteLength(text);
    continue;
  }
  for (const c of arr) if (!byId.has(String(c.id))) byId.set(String(c.id), c);
  // Un personnage par ligne : compact mais encore lisible dans un diff git.
  const out = m[1] + " = [\n" + arr.map((c) => JSON.stringify(c)).join(",\n") + "\n];\n";
  sizeAfter += Buffer.byteLength(out);
  fs.writeFileSync(fp, out);
  fs.writeFileSync(path.join(WEB, f), out);
}
for (const f of APP_FILES) {
  const fp = path.join(SRC, f);
  if (fs.existsSync(fp)) fs.copyFileSync(fp, path.join(WEB, f));
}

let folders = 0;
for (const base of [SRC, WEB]) {
  const croot = path.join(base, "characters");
  if (!fs.existsSync(croot)) continue;
  for (const role of fs.readdirSync(croot)) {
    const rd = path.join(croot, role);
    if (!fs.statSync(rd).isDirectory()) continue;
    for (const ch of fs.readdirSync(rd)) {
      const cj = path.join(rd, ch, "character.json");
      if (!fs.existsSync(cj)) continue;
      const old = JSON.parse(fs.readFileSync(cj, "utf8"));
      const c = byId.get(String(old.id));
      if (!c || String(c.id) === "lea") continue; // Léa Moreau : dossier géré à part
      const next = Object.assign({}, c);
      if (old.folder) next.folder = old.folder;
      fs.writeFileSync(cj, JSON.stringify(next, null, 2) + "\n");
      const dj = path.join(rd, ch, "dialogue.json");
      if (fs.existsSync(dj)) {
        const d = JSON.parse(fs.readFileSync(dj, "utf8"));
        Object.assign(d, { greeting: c.greeting, scenario: c.scenario, personality: c.personality, system_extra: c.system_extra, name: c.name });
        fs.writeFileSync(dj, JSON.stringify(d, null, 2) + "\n");
      }
      const md = path.join(rd, ch, "descriptif.md");
      if (fs.existsSync(md) && c.appearance) fs.writeFileSync(md, c.appearance + "\n");
      folders++;
    }
  }
}
console.log(`catalogues: ${catalogs.length} (${(sizeBefore / 1e6).toFixed(2)} Mo → ${(sizeAfter / 1e6).toFixed(2)} Mo), personnages: ${byId.size}, dossiers synchronisés: ${folders}`);
