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
