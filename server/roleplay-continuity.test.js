import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSystem } from "./roleplay-prompt.js";
import { conversationVariants } from "./providers.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
import {
  hasScenarioInitiativeAuthorization,
  hasInitiativeContinuityProfile,
  classifyPlayerSignal,
  buildContinuityDirective,
  shouldRepairPositiveWithdrawal,
} from "./roleplay-continuity.js";

const secretary = {
  id: "married_secretaire_24",
  role_hint: "secretaire",
  age: 24,
  tags: ["autorisation_initiatives_flirt_scenario"],
};
const colleague = {
  id: "married_collegue_12",
  role_hint: "collegue",
  age: 27,
  tags: ["autorisation_initiatives_flirt_scenario"],
};
const nina = {
  id: "au_af_07",
  name: "Nina Bertrand",
  age: 20,
  tags: ["flirt", "coquine assumée", "audacieuse"],
  greeting: "Elle vient s'asseoir tout près de toi.",
  personality: "Si tu t'approches : accueille avec un grand sourire et en redemande.",
};

test("special initiative authorization stays restricted to the 40 tagged adult profiles", () => {
  assert.equal(hasScenarioInitiativeAuthorization(secretary), true);
  assert.equal(hasScenarioInitiativeAuthorization(colleague), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: undefined }), true);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, age: 17 }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, tags: [] }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_20" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_01" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "married_secretaire_40" }), true);
  for (let n = 21; n <= 40; n++) {
    const id = "married_secretaire_" + String(n).padStart(2, "0");
    assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id }), true, id);
  }
  for (let n = 1; n <= 20; n++) {
    const id = "married_collegue_" + String(n).padStart(2, "0");
    assert.equal(hasScenarioInitiativeAuthorization({ ...colleague, id }), true, id);
  }
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, role_hint: "amie" }), false);
  assert.equal(hasScenarioInitiativeAuthorization({ ...secretary, id: "other_24" }), false);
});

test("positive physical response is recognized", () => {
  assert.equal(classifyPlayerSignal("Je passe ma main sur tes hanches, continue, j'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("Hmm oui Camille"), "positive");
  assert.equal(classifyPlayerSignal("Je lui rends son baiser"), "positive");
  assert.equal(classifyPlayerSignal("J'aime beaucoup ta façon de me féliciter."), "positive");
  assert.equal(classifyPlayerSignal("Hmmm oui alicia, j'apprécie même bcp"), "positive");
  assert.equal(classifyPlayerSignal("Tu peux m'aider à me détendre ?"), "positive");
});

test("explicit refusal takes priority over positive wording", () => {
  assert.equal(classifyPlayerSignal("Oui, mais arrête maintenant"), "refusal");
  assert.equal(classifyPlayerSignal("Je ne veux pas continuer"), "refusal");
  assert.equal(classifyPlayerSignal("Ça va trop loin"), "refusal");
  assert.equal(classifyPlayerSignal("Ne continue pas."), "refusal");
});

test("surprise or a neutral response is not consent or refusal", () => {
  assert.equal(classifyPlayerSignal("Oh Camille..."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je souris."), "ambiguous");
  assert.equal(classifyPlayerSignal("Je ne sais pas trop"), "ambiguous");
});

test("Nina Bertrand receives continuity without special intimate initiative authorization", () => {
  assert.equal(hasInitiativeContinuityProfile(nina), true);
  assert.equal(hasScenarioInitiativeAuthorization(nina), false);
  const directive = buildContinuityDirective(nina, [{ role: "user", content: "Oui, j'aime beaucoup." }]);
  assert.match(directive, /poursuis la même scène/i);
  assert.match(directive, /n'accorde aucune autorisation/i);
  assert.match(directive, /ne deviens pas soudainement timide ou distante/i);
});

test("all 110 audacious catalogue characters receive scene continuity", () => {
  const window = {};
  vm.runInNewContext(
    readFileSync(new URL("../public/characters-audacieuses.js", import.meta.url), "utf8"),
    { window }
  );
  const cast = window.LEA_CAST_AUDACIEUSES;
  assert.equal(cast.length, 110);
  assert.ok(cast.every((character) => hasInitiativeContinuityProfile(character)));
  const ninaBertrand = cast.find((character) => character.name === "Nina Bertrand" && character.id === "au_af_07");
  assert.ok(ninaBertrand);
  assert.equal(ninaBertrand.title, "L'orage — Nina Bertrand");
});

test("all adult married profiles with canonical attraction receive continuity", () => {
  const reserved = {
    id: "married_amie_07",
    age: 37,
    tags: ["attirance pour le joueur"],
    secret_affair: "Elle est tombée amoureuse de toi mais reste réservée.",
    personality: "Elle hésite à se dévoiler.",
  };
  assert.equal(hasInitiativeContinuityProfile(reserved), true);
  const directive = buildContinuityDirective(reserved, [{ role: "user", content: "J'aime beaucoup ta présence." }]);
  assert.match(directive, /RÉACTION FAVORABLE/);
  assert.match(directive, /n'accorde aucune autorisation/i);
});

test("the 40 professional profiles retain their bounded authorization and respect refusal", () => {
  const directive = buildContinuityDirective(secretary, [
    { role: "user", content: "Je te serre contre moi." },
  ]);
  assert.match(directive, /BLOC DE CONTINUITÉ DE SCÈNE/);
  assert.match(directive, /RÉACTION FAVORABLE/);
  assert.match(directive, /ne retire pas ton initiative/);

  const refusal = buildContinuityDirective(secretary, [
    { role: "user", content: "Arrête, je ne veux pas." },
  ]);
  assert.match(refusal, /REFUS \/ LIMITE/);
});

test("Alicia Blanc keeps her initiative when the player says he appreciates it", () => {
  const window = {};
  vm.runInNewContext(
    readFileSync(new URL("../public/characters-married.js", import.meta.url), "utf8"),
    { window }
  );
  const alicia = window.LEA_CAST_MARRIED.find((character) => character.id === "married_secretaire_37");
  assert.ok(alicia);
  assert.equal(alicia.name, "Alicia Blanc");
  assert.equal(hasScenarioInitiativeAuthorization(alicia), true);
  const directive = buildContinuityDirective(alicia, [
    { role: "assistant", content: "Alicia vient de prendre l'initiative et de se rapprocher." },
    { role: "user", content: "Hmmm oui alicia, j'apprécie même bcp" },
  ]);
  assert.match(directive, /Dernier signal du joueur : POSITIF/i);
  assert.match(directive, /poursuis la même scène et l'initiative déjà engagée/i);
  assert.match(directive, /Ne transforme jamais ce retour positif en reproche, bouderie/i);
  assert.match(directive, /N'invente pas une réunion imminente/i);
  assert.match(directive, /Une limite réelle ou un refus explicite reste prioritaire/i);
});


test("Alicia real server prompt keeps positive-response rules in every provider compaction variant", () => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../public/characters-married.js", import.meta.url), "utf8"), { window });
  const alicia = window.LEA_CAST_MARRIED.find((character) => character.id === "married_secretaire_37");
  assert.ok(alicia);
  const messages = [
    { role: "assistant", content: "Alicia pose le dossier sur le bureau, vient près du fauteuil et prend l'initiative." },
    { role: "user", content: "Hmmm oui alicia, j'apprécie même bcp" },
  ];
  const system = buildSystem(alicia, { memories: [], summaries: [], relationship: {} }, {}, "", messages);
  assert.match(system, /Nom: Alicia Blanc/);
  assert.match(system, /Autorisation narrative préalable/);
  assert.match(system, /Dernier signal du joueur : POSITIF/);
  assert.match(system, /reconnais-le sans détour/i);
  assert.match(system, /Ne transforme jamais ce retour positif en reproche, bouderie/i);
  assert.match(system, /réunion imminente/i);
  assert.match(system, /Une limite réelle ou un refus explicite reste prioritaire/i);
  const variants = conversationVariants([{ role: "system", content: system }, ...Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? "user" : "assistant", content: "Échange de test " + i }))]);
  assert.ok(variants.length >= 5);
  for (const [index, variant] of variants.entries()) {
    const prompt = variant.find((message) => message.role === "system")?.content || "";
    assert.match(prompt, /Dernier signal du joueur : POSITIF/, "positive signal missing in provider variant " + index);
    assert.match(prompt, /Ne transforme jamais ce retour positif en reproche, bouderie/, "anti-withdrawal rule missing in provider variant " + index);
    assert.match(prompt, /réunion imminente/i, "no invented meeting rule missing in provider variant " + index);
  }
});

test("positive compliments and appreciation are recognized without requiring exact phrasing", () => {
  for (const phrase of ["Oui, j'apprécie.", "Hmmm oui, j'apprécie même beaucoup.", "Oui, j'aime ça.", "Ça me plaît beaucoup.", "C'est très agréable.", "Je suis content, continue."]) {
    assert.equal(classifyPlayerSignal(phrase), "positive", phrase);
  }
});

test("a boundary inside an otherwise positive reply takes priority", () => {
  for (const phrase of ["Oui, mais pas maintenant.", "J'apprécie, mais pas ici.", "C'est agréable, mais arrête.", "Je ne suis pas à l'aise."]) {
    assert.equal(classifyPlayerSignal(phrase), "refusal", phrase);
  }
});


test("the Alicia regression output is detected and receives one repair only for a clear positive response", () => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../public/characters-married.js", import.meta.url), "utf8"), { window });
  const alicia = window.LEA_CAST_MARRIED.find((character) => character.id === "married_secretaire_37");
  const history = [
    { role: "assistant", content: "Alicia contourne le bureau et vient se placer près de ton fauteuil. Elle commence à te caresser doucement." },
    { role: "user", content: "Hmmm oui alicia, j'apprécie même bcp" },
  ];
  const badReply = "Je pousse un petit soupir agacé et retire mes mains brusquement de ta veste pour les croiser devant moi. Je lève les yeux au ciel. On est en plein milieu des bureaux, avec trois heures de réunion qui approchent.";
  assert.equal(shouldRepairPositiveWithdrawal(alicia, history, badReply), true);
  assert.equal(shouldRepairPositiveWithdrawal(alicia, [
    { role: "assistant", content: "Elle commence à te caresser doucement." },
    { role: "user", content: "Hmmm oui, j'apprécie." },
  ], badReply), true);
  assert.equal(shouldRepairPositiveWithdrawal(alicia, history, "Je souris, ravie que tu apprécies, et garde doucement ma main à ta taille."), false);
  assert.equal(shouldRepairPositiveWithdrawal(alicia, [{ role: "user", content: "Hmmm oui, j'apprécie." }], badReply), false);
  assert.equal(shouldRepairPositiveWithdrawal({ ...alicia, tags: [] }, history, badReply), false);
  assert.equal(shouldRepairPositiveWithdrawal(alicia, history, "Je ne suis pas à l'aise, je préfère arrêter."), false);
  assert.equal(shouldRepairPositiveWithdrawal(alicia, history, "Je ne suis pas prête à continuer."), false);
});

test("all 40 authorized professional profiles have positive-response continuity in the actual prompt", () => {
  const window = {};
  vm.runInNewContext(readFileSync(new URL("../public/characters-married.js", import.meta.url), "utf8"), { window });
  const authorized = window.LEA_CAST_MARRIED.filter(hasScenarioInitiativeAuthorization);
  assert.equal(authorized.length, 40);
  for (const character of authorized) {
    const system = buildSystem(character, { memories: [], summaries: [], relationship: {} }, {}, "", [
      { role: "assistant", content: "Le personnage prend l'initiative et se rapproche." },
      { role: "user", content: "Oui, j'apprécie beaucoup." },
    ]);
    assert.match(system, /Dernier signal du joueur : POSITIF/, character.name);
    assert.match(system, /maintiens le rapprochement ou le geste déjà commencé/i, character.name);
    assert.match(system, /ne transforme jamais ce retour positif en reproche/i, character.name);
  }
});

test("chat endpoint wires the bounded positive-withdrawal repair into the actual response path", () => {
  const server = readFileSync(resolve(root, "server/index.js"), "utf8");
  assert.match(server, /shouldRepairPositiveWithdrawal\(char, messages, reply\)/);
  assert.match(server, /const repaired = await generate\(repairMessages, provider\)/);
  assert.match(server, /if \(repaired\) reply = repaired/);
  assert.match(server, /Positive-scene repair failed; keeping original response/);
});

test("non-eligible characters do not receive initiative continuity", () => {
  assert.equal(hasInitiativeContinuityProfile({ id: "ordinary", age: 30, tags: ["timide"] }), false);
  assert.equal(buildContinuityDirective({ id: "ordinary", age: 30, tags: ["timide"] }, []), "");
});


test("discover Audacieuse filter exposes the 110 existing profiles and 40 authorized professional profiles", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const match = app.match(/function isAudaciousProfile\(c\) \{[\s\S]*?\n    \}/);
  assert.ok(match, "isAudaciousProfile must exist in the Web catalogue view");
  const window = {};
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-audacieuses.js"), "utf8"), { window });
  vm.runInNewContext(readFileSync(resolve(root, "public/characters-married.js"), "utf8"), { window });
  const context = {
    window,
    normText: (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe").replace(/æ/g, "ae").toLowerCase().replace(/[-_’\x27]/g, " "),
  };
  vm.runInNewContext(match[0] + "\nthis.isAudaciousProfile = isAudaciousProfile;", context);
  const audacious = window.LEA_CAST_AUDACIEUSES;
  const authorized = window.LEA_CAST_MARRIED.filter((character) =>
    (character.id.startsWith("married_collegue_") && Number(character.id.slice(-2)) <= 20) ||
    (character.id.startsWith("married_secretaire_") && Number(character.id.slice(-2)) >= 21)
  );
  assert.equal(audacious.length, 110);
  assert.equal(authorized.length, 40);
  assert.equal(audacious.filter((character) => context.isAudaciousProfile(character)).length, 110);
  assert.equal(authorized.filter((character) => context.isAudaciousProfile(character)).length, 40);
  assert.equal(context.isAudaciousProfile({ id: "minor", age: 17, tags: ["audacieuse"] }), false);
});

test("opening a character from discovery prefers their most recent saved conversation", () => {
  const app = readFileSync(resolve(root, "public/app.js"), "utf8");
  const start = app.indexOf("function openCharacter(id, view)");
  assert.ok(start >= 0);
  const end = app.indexOf("\n  }", start);
  const body = app.slice(start, end);
  assert.match(body, /readSavedChats\(\)/);
  assert.match(body, /latestSaved/);
  assert.match(body, /switchStory\(selected, String\(latestSaved\.storyId\)\)/);
});

test("every character receives concise turn-by-turn continuity rules without changing its canon", () => {
  const ordinary = {
    id: "ordinary_profile_01",
    name: "Lana Tessier",
    age: 31,
    title: "Personnage de test",
    scenario: "La scène se déroule dans un appartement.",
    personality: "Elle est ironique et joueuse.",
    temperament: "Taquine mais attentive.",
    reactions: "Répond avec humour, sans perdre le fil.",
  };
  const system = buildSystem(ordinary, { memories: [], summaries: [], relationship: {} }, {}, "", [
    { role: "assistant", content: "Elle pose son téléphone sur la table." },
    { role: "user", content: "Je lui demande de me montrer l'original." },
  ]);
  assert.match(system, /COHÉRENCE DE CHAQUE TOUR/);
  assert.match(system, /STYLE NATUREL/);
  assert.match(system, /2 à 4 phrases/);
  assert.match(system, /La personnalité, le tempérament et les réactions canoniques/);
  assert.match(system, /Personnalité: Elle est ironique et joueuse/);
  assert.match(system, /Tempérament propre: Taquine mais attentive/);
  assert.match(system, /Réactions et comportement à respecter/);
});


test("all characters receive anti-loop, anatomy and time-continuity rules", () => {
  const ordinary = { id: "ordinary", name: "Lana Tessier", age: 31, appearance: "Femme adulte, cheveux bruns." };
  const system = buildSystem(ordinary, { memories: [], summaries: [], relationship: {} }, {}, "", [
    { role: "assistant", content: "Elle murmure à ton oreille et pose sa main sur ton épaule." },
    { role: "user", content: "Je souris." },
    { role: "assistant", content: "Elle se rapproche et effleure encore ton épaule." },
    { role: "user", content: "Je lui réponds avec humour." },
  ]);
  assert.match(system, /ANTI-BOUCLE ET ANATOMIE/);
  assert.match(system, /compare les trois dernières réponses/i);
  assert.match(system, /Ne fais pas avancer le temps sans indice explicite/i);
  assert.match(system, /n'attribue jamais à un personnage un organe/i);
});

test("authorized audacious profiles are not instructed to repeat a fixed list of physical actions", () => {
  const character = {
    id: "married_secretaire_24",
    name: "Personnage de test",
    role_hint: "secretaire",
    age: 24,
    tags: ["autorisation_initiatives_flirt_scenario"],
    scenario: "Scène de flirt entre adultes.",
  };
  const system = buildSystem(character, { memories: [], summaries: [], relationship: {} }, {}, "", [
    { role: "assistant", content: "Elle vient de se rapprocher." },
    { role: "user", content: "Je souris." },
  ]);
  assert.match(system, /Ne transforme pas chaque tour en nouvelle initiative physique/i);
  assert.match(system, /une réaction émotionnelle ou un changement subtil/i);
  assert.match(system, /Reste non graphique et fidèle à l'anatomie canonique/i);
  assert.doesNotMatch(system, /caresses sous la veste ou la chemise/i);
});
