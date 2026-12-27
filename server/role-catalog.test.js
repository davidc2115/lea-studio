import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// Charge les scripts comme dans la WebView pour vérifier aussi leur syntaxe réelle.
function loadCatalogues() {
  const expansionPath = resolve(root, "public/characters-role-expansion.js");
  const syntax = spawnSync(process.execPath, ["--check", expansionPath], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr || syntax.stdout);
  const window = {};
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-married.js"), "utf8"), { window });
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-role-expansion.js"), "utf8"), { window });
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-audacieuses.js"), "utf8"), { window });
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-direct.js"), "utf8"), { window });
  return window;
}

test("adds exactly 20 adult, individually identified characters for each of the 12 roles", () => {
  const w = loadCatalogues();
  const cast = w.LEA_CAST_ROLE_EXPANSION;
  assert.equal(cast.length, 240);
  const roles = new Set(cast.map((c) => c.role_hint));
  assert.equal(roles.size, 12);
  for (const role of roles) {
    const group = cast.filter((c) => c.role_hint === role);
    assert.equal(group.length, 20, role);
    assert.ok(group.every((c) => Number(c.age) >= 18), role);
    assert.ok(group.every((c) => c.greeting && c.scenario.includes("🏠 Scénario de départ")), role);
  }
  assert.equal(new Set(cast.map((c) => c.id)).size, 240);
  assert.equal(new Set(cast.map((c) => c.name)).size, 240);
});

test("reclassifies every former Other character without losing their identity", () => {
  const w = loadCatalogues();
  const former = w.LEA_CAST_MARRIED.filter((c) => String(c.id).startsWith("married_autre_"));
  assert.equal(former.length, 20);
  assert.ok(former.every((c) => c.role_hint && c.role_hint !== "autre"));
  assert.ok(former.every((c) => c.name && Number(c.age) >= 18));
  assert.ok(former.every((c) => !/Rôle : autre/.test(c.scenario)));
  assert.ok(former.every((c) => c.greeting && c.scenario.includes("🏠 Scénario de départ")));
});

test("does not classify social connections as blood or family relations", () => {
  const w = loadCatalogues();
  const social = w.LEA_CAST_ROLE_EXPANSION.filter((c) =>
    ["meilleure-amie-de-ta-fille", "mere-d-un-ami"].includes(c.role_hint)
  );
  assert.equal(social.length, 40);
  assert.ok(social.every((c) => c.blood_relation === false && c.family_relation === false));
});

test("keeps names, spouse details and active openings consistent for all 60 secretaries and colleagues", () => {
  const w = loadCatalogues();
  const professional = w.LEA_CAST_MARRIED.filter((c) => /^(married_collegue_|married_secretaire_)/.test(c.id));
  assert.equal(professional.length, 60);
  for (const c of professional) {
    const first = c.name.split(/\s+/)[0];
    if (first !== "Manon") assert.doesNotMatch(c.scenario + " " + c.personality + " " + c.system_extra, /Oh Manon/);
    const spouse = ((c.scenario.match(/Conjoint\s*:\s*([^\n]+)/i) || [])[1] || "").trim();
    if (spouse) assert.ok((c.system_extra || "").includes("mariée à " + spouse), c.id);
    // L'accueil est le texte écrit (une action, des paroles), pas le résumé du scénario : ce test exigeait l'inverse, et
    // vingt secrétaires s'ouvraient sur « Elle entre avec un dossier à signer… »
    assert.match(c.greeting, /^\*[^*]+\*/, c.id); assert.ok(c.greeting.replace(/\*[^*]*\*/g, "").trim().length > 8, c.id);
    assert.ok(c.scenario.includes("💜 Scénario : " + c.title), c.id);
  }
});


test("all 60 professional profiles keep one canonical spouse identity and the active scene matches the greeting", () => {
  const w = loadCatalogues();
  const professional = w.LEA_CAST_MARRIED.filter((c) => c.id.startsWith("married_collegue_") || c.id.startsWith("married_secretaire_"));
  assert.equal(professional.length, 60);
  for (const c of professional) {
    const spouse = (c.scenario.split("Conjoint : ")[1] || "").split("\n")[0].trim();
    assert.ok(spouse, c.id + ": missing canonical spouse");
    assert.equal(c.spouse_name, spouse, c.id + ": spouse_name mismatch");
    const personalPhrase = c.role_hint === "collegue" ? "Son mariage avec " : "Elle est mariée à ";
    assert.ok(c.secret_affair.includes(personalPhrase + spouse), c.id + ": secret affair spouse mismatch");
    if (c.role_hint !== "collegue") assert.ok(c.scenario.includes(personalPhrase + spouse), c.id + ": scenario spouse mismatch");
    assert.ok(c.system_extra.toLowerCase().includes(("tu es mariée à " + spouse).toLowerCase()), c.id + ": system spouse mismatch");
    const opening = c.greeting.trim().replace(/\s+/g, " ");
    const active = ((c.system_extra.match(/SCÈNE ACTIVE[^:\n]*:\s*([^\n]+)/i) || [])[1] || "").trim();
    assert.equal(active, opening, c.id + ": stale system opening");
  }
});

test("the Audacieuse filter combines 110 existing, 40 authorized professional and 12 restored role profiles", () => {
  const w = loadCatalogues();
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  assert.ok(app.includes("window.LEA_CAST_AUDACIEUSES"), "Discover merge must include all audacious profiles");
  assert.ok(app.includes("window.LEA_CAST_ROLE_EXPANSION"), "Discover merge must include all role-expansion profiles");
  const expanded = w.LEA_CAST_ROLE_EXPANSION;
  const audacious = w.LEA_CAST_AUDACIEUSES;
  const direct = w.LEA_CAST_DIRECT;
  assert.equal(expanded.length, 240);
  assert.equal(audacious.length, 110);
  assert.equal(direct.length, 110);
  assert.equal(new Set(expanded.map((c) => c.id)).size, 240);
  assert.equal(new Set(audacious.map((c) => c.id)).size, 110);
  assert.equal(new Set(direct.map((c) => c.id)).size, 110);
  for (const c of expanded) {
    // L'initiative est dans l'accueil lui-même (avant : une phrase « Elle vient… » collée dans ses paroles)
    assert.ok(!c.opening_action && c.greeting.startsWith("*" + c.name.split(" ")[0] + " "), c.id);
    assert.match(c.greeting, /\*\n« [\s\S]{15,} »$/, c.id);
  }
  const authorized = w.LEA_CAST_MARRIED.filter((c) => c.id.startsWith("married_collegue_") && Number(c.id.slice(-2)) <= 20 || c.id.startsWith("married_secretaire_") && Number(c.id.slice(-2)) >= 21);
  assert.equal(authorized.length, 40);
  assert.equal(new Set(expanded.concat(authorized).map((c) => c.id)).size, 280);
  const appSource = readFileSync(resolve(root, "public/app.js"), "utf8");
  const start = appSource.indexOf("function mergeAllCasts()");
  const end = appSource.indexOf("\nfunction findCharacterById", start);
  assert.ok(start >= 0 && end > start, "Discover merge function must be available");
  const context = {
    window: w,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    cupSizeFromCollectionTitle: () => "",
    overrideDiff: (value) => value,
  };
  vm.runInNewContext(appSource.slice(start, end) + "\nthis.mergeAllCasts = mergeAllCasts;", context);
  const merged = context.mergeAllCasts();
  const mergedIds = new Set(merged.map((c) => String(c.id)));
  assert.ok(audacious.every((c) => mergedIds.has(String(c.id))), "All 110 audacious profiles must appear in Discover's merged cast");

  const authorizedIds = new Set(authorized.map((c) => String(c.id)));
  assert.ok(authorized.every((c) => (c.tags || []).includes("autorisation_initiatives_flirt_scenario")));
  const predicateStart = appSource.indexOf("function isAudaciousProfile(c) {");
  const predicateEnd = appSource.indexOf("\n    function discoverRole", predicateStart);
  assert.ok(predicateStart >= 0 && predicateEnd > predicateStart, "Audacieuse filter predicate must be available");
  const predicateContext = {
    window: w,
    normText: (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae").toLowerCase().replace(/[-_’\x27]/g, " "),
  };
  vm.runInNewContext(appSource.slice(predicateStart, predicateEnd) + "\nthis.isAudaciousProfile = isAudaciousProfile;", predicateContext);
  const inAudacieuse = merged.filter((c) => predicateContext.isAudaciousProfile(c));
  const recoveredRoles = expanded.filter((c) => (c.tags || []).includes("audacieuse"));
  assert.equal(recoveredRoles.length, 12, "All 12 previously audacious role profiles must be restored");
  assert.ok(recoveredRoles.every((c) => inAudacieuse.some((x) => String(x.id) === String(c.id))));
  assert.equal(inAudacieuse.length, 162, "Audacieuse must show 110 existing + 40 authorized + 12 restored role profiles");
  assert.equal(new Set(inAudacieuse.map((c) => String(c.id))).size, 162);
  assert.ok(audacious.every((c) => inAudacieuse.some((x) => String(x.id) === String(c.id))));
  assert.ok(authorized.every((c) => inAudacieuse.some((x) => String(x.id) === String(c.id))));
  const expandedInAudacieuse = inAudacieuse.filter((c) => expanded.some((x) => String(x.id) === String(c.id)));
  assert.deepEqual(new Set(expandedInAudacieuse.map((c) => String(c.id))),
    new Set(recoveredRoles.map((c) => String(c.id))),
    "Only the 12 recovered audacious role-expansion profiles must appear in Audacieuse");
});
