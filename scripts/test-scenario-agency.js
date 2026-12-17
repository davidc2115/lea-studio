import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildSystem } from "../server/roleplay-prompt.js";

const native = readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");
const android = readFileSync(new URL("../android/app/src/main/assets/www/native-api.js", import.meta.url), "utf8");

test("web and Android dialogue engines keep scenario action ownership synchronized", () => {
  assert.equal(android, native);
  assert.match(native, /SENS DES ACTIONS DU SCÉNARIO/);
  assert.match(native, /Ne transforme jamais envoyer en recevoir/);
  assert.match(native, /expéditeur → envoi → réception → réaction/);
});

test("server dialogue prompt preserves who sent the photo", () => {
  const character = {
    name: "Lana Tessier",
    age: 31,
    title: "Belle-sœur",
    scenario: "Lana t'envoie spontanément une photo ; tu la reçois sur ton téléphone.",
  };
  const system = buildSystem(character, { messages: [], memories: [], summaries: [], relationship: {} }, {});
  assert.match(system, /SENS DES ACTIONS DU SCÉNARIO/);
  assert.match(system, /le personnage qui l’envoie et le joueur qui la reçoit/);
  assert.match(system, /« tu lui envoies » signifie que le joueur est l’expéditeur/);
});
