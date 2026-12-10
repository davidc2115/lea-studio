import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const androidDir = path.join(root, "android/app/src/main/assets/www");
const files = fs.readdirSync(publicDir).filter((file) => /^characters.*\.js$/.test(file)).sort();

function readCatalogue(file) {
  const raw = fs.readFileSync(path.join(publicDir, file), "utf8");
  const start = raw.indexOf("[");
  const end = raw.indexOf("];", start);
  assert.ok(start >= 0 && end > start, file + ": catalogue array not found");
  return JSON.parse(raw.slice(start, end + 1));
}

const titles = new Set();
const scenarios = new Set();
const greetings = new Set();
const roles = new Set();
let total = 0;
let auditedProfiles = 0;
const auditedFiles = new Set(["characters-married.js", "characters-audacieuses.js", "characters-direct.js", "characters-role-expansion.js"]);

for (const file of files) {
  const catalogue = readCatalogue(file);
  for (const character of catalogue) {
    total++;
    assert.ok(Number(character.age) >= 18, character.id + ": adult age >= 18 required");
    assert.ok(character.title, character.id + ": missing title");
    assert.ok(character.scenario, character.id + ": missing scenario");
    assert.ok(character.greeting, character.id + ": missing greeting");
    if (auditedFiles.has(file)) {
      auditedProfiles++;
      assert.ok(!titles.has(character.title), character.id + ": duplicate title " + character.title);
      assert.ok(!scenarios.has(character.scenario), character.id + ": duplicate scenario");
      assert.ok(!greetings.has(character.greeting), character.id + ": duplicate greeting");
      titles.add(character.title);
      scenarios.add(character.scenario);
      greetings.add(character.greeting);
    }
    const first = String(character.name || "").split(/\s+/)[0];
    if (character.system_extra && /Tu es UNIQUEMENT/i.test(character.system_extra)) {
      assert.ok(character.system_extra.includes(first), character.id + ": system identity mismatch");
    }
    const role = String(character.scenario || "").match(/Rôle\s*:\s*([^\n]+)/);
    if (role) roles.add(role[1].trim());
  }
}

assert.ok(roles.has("Femme de ton père"), "Femme de ton père role must be explicitly represented");
assert.ok(roles.has("Ta secrétaire"), "Ta secrétaire role must be represented");
assert.ok(roles.has("Ta belle-fille"), "Ta belle-fille role must be represented");

const syncedFiles = [
  "native-api.js", "app.js", "app-extras.js", "styles.css",
  ...files,
];
for (const file of syncedFiles) {
  const webPath = path.join(publicDir, file);
  const androidPath = path.join(androidDir, file);
  assert.ok(fs.existsSync(webPath) && fs.existsSync(androidPath), file + ": Web or Android asset missing");
  assert.ok(fs.readFileSync(webPath).equals(fs.readFileSync(androidPath)),
    "Asset mismatch between public/" + file + " and Android assets/www/" + file);
}

const married = readCatalogue("characters-married.js");
const audacious = readCatalogue("characters-audacieuses.js");
const direct = readCatalogue("characters-direct.js");
const expansionRaw = fs.readFileSync(path.join(publicDir, "characters-role-expansion.js"), "utf8");
const expansionMatch = expansionRaw.match(/window\.LEA_CAST_ROLE_EXPANSION\s*=\s*(\[[\s\S]*?\]);/);
assert.ok(expansionMatch, "Role expansion catalogue assignment missing");
const expansion = JSON.parse(expansionMatch[1]);

assert.equal(married.length, 300);
assert.equal(audacious.length, 110);
assert.equal(direct.length, 110);
assert.equal(expansion.length, 240);
const restoredAudaciousRoles = expansion.filter((character) =>
  (character.tags || []).some((tag) => String(tag).toLowerCase() === "audacieuse")
);
assert.equal(restoredAudaciousRoles.length, 12,
  "The 12 existing curious-and-audacious characters from other roles must appear in Audacieuse");
assert.ok(restoredAudaciousRoles.every((character) => Number(character.age) >= 18),
  "Audacieuse filter must contain adults only");
const authorizedProfessionalProfiles = married.filter((character) =>
  (character.tags || []).some((tag) => String(tag).toLowerCase() === "autorisation_initiatives_flirt_scenario")
);
assert.equal(authorizedProfessionalProfiles.length, 40,
  "The 20 secretaries and 20 colleagues remain included in Audacieuse");
assert.equal(auditedProfiles, 760);
assert.equal(titles.size, 760);
assert.equal(scenarios.size, 760);
assert.equal(greetings.size, 760);
console.log("Catalogue integrity: scanned " + total + " adult profiles; verified unique titles/scenarios/greetings for " + auditedProfiles + " PR profiles; Web/Android assets synchronized.");
