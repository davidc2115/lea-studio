/* Tous les personnages, lus comme l'appli les lit : mêmes fichiers, même ordre (index.html), scripts vraiment exécutés.
 * Avant, chaque test découpait les fichiers avec une expression régulière et IGNORAIT en silence ceux d'un autre format :
 * 240 personnages (characters-role-expansion.js) n'étaient jamais contrôlés. Un fichier sans personnage est une erreur. */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
export const TOTAL_MIN = 2806;
export function loadCatalogue(dir = "android/app/src/main/assets/www") {
  const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const files = [...html.matchAll(/<script[^>]*src="(characters[^"?]*\.js)/g)].map((m) => m[1]);
  const onDisk = fs.readdirSync(dir).filter((f) => /^characters.*\.js$/.test(f));
  const missing = onDisk.filter((f) => !files.includes(f));
  if (missing.length) throw new Error("Fichiers de personnages absents d'index.html : " + missing.join(", "));
  const win = { console }; win.window = win; vm.createContext(win);
  const owner = new Map();
  for (const f of files) {
    const before = new Set(Object.keys(win));
    vm.runInContext(fs.readFileSync(path.join(dir, f), "utf8"), win, { filename: f });
    const added = Object.keys(win).filter((k) => !before.has(k) && Array.isArray(win[k]) && win[k][0] && win[k][0].id);
    if (!added.length) throw new Error("Aucun personnage lu dans " + f);
    for (const k of added) owner.set(k, f);
  }
  const all = [];
  for (const [k, f] of owner) for (const c of win[k]) all.push(Object.assign(JSON.parse(JSON.stringify(c)), { _file: f }));
  const ids = new Set(all.map((c) => String(c.id)));
  if (ids.size !== all.length) throw new Error("Identifiants en double : " + (all.length - ids.size));
  if (all.length < TOTAL_MIN) throw new Error("Seulement " + all.length + " personnages lus sur " + TOTAL_MIN + " attendus");
  return all;
}
