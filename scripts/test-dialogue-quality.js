import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const native = readFileSync(new URL("../public/native-api.js", import.meta.url), "utf8");
const android = readFileSync(new URL("../android/app/src/main/assets/www/native-api.js", import.meta.url), "utf8");
test("Web and Android use the exact same dialogue engine", () => assert.equal(android, native));

test("family identities and scenario continuity are explicit, canonical prompt constraints", () => {
  // Version condensée (les 11 règles longues noyaient le personnage) : mêmes garanties, plus courtes
  const conv = readFileSync(new URL("../android/app/src/main/assets/www/conversation.js", import.meta.url), "utf8");
  assert.match(conv, /qui est marié à qui, qui est la fille ou la mère de qui, ce sont des faits/);
  assert.match(conv, /tu ne les intervertis jamais/);
  assert.match(native, /Ton lien avec lui \(fait établi\)/);
  assert.match(native, /function roleKeyOf\(c, pers\)/);
  assert.match(conv, /le motif et le conflit de départ évoluent par étapes/);
  assert.match(conv, /tu reviens de toi-même sur un sujet resté ouvert/);
});

const start = native.indexOf("  function replySpoken(t)");
const end = native.indexOf("  window.__leaReplyQuality", start);
assert.ok(start >= 0 && end > start, "dialogue quality helpers must remain present");
const context = { window: { leaIsDuo: () => false }, playerIsWoman: () => false, replyGenderIssue: () => false, replyPossessiveIssue: () => false };
vm.runInNewContext(native.slice(start, end) + "\nwindow.quality = { replyQualityIssue, replyScore, replyWordCount, replyHasThought, replyMotifIssue, replyTutoiementIssue, replyPlayerThirdPersonIssue, replyEchoIssue };", context);
const q = context.window.quality, char = { name: "Lana Tessier" };
const complete = "*Je garde ton regard sans bouger.* Tu viens de me surprendre, et je ne vais pas faire semblant du contraire. J'aime ta façon de répondre franchement, même quand tu cherches à me provoquer. (Cette assurance me plaît davantage que je ne veux l'admettre.) « Tu sais déjà que je ne vais pas détourner les yeux. » *Un sourire amusé me revient.*";

test("short roleplay replies are rejected", () => assert.equal(q.replyQualityIssue("*Je souris.* « Oui, David, je le sens. »", char), "courte"));
test("copied player message is rejected and asks for a fresh in-character reaction", () => {
  const messages = [{ role: "user", content: "Oui, David, crie plus fort" }];
  assert.equal(q.replyEchoIssue("Oui, David, crie plus fort.", messages), true);
  assert.equal(q.replyQualityIssue("Oui, David, crie plus fort.", char, [], { messages }), "miroir");
});
test("a natural reply that advances the scene is not an echo", () => {
  const messages = [{ role: "user", content: "Hmmm oui belle-sœur crie, je veux que les passants entendent." }];
  assert.equal(q.replyEchoIssue("*Je hausse la voix en riant.* « Tu vas finir par attirer toute la rue ! »", messages), false);
});
test("normal replies need a specific inner thought", () => {
  assert.equal(q.replyQualityIssue(complete.replace(/\([^()]+\)/, ""), char), "pensée");
  assert.equal(q.replyHasThought(complete), true);
  assert.ok(q.replyWordCount(complete) >= 34);
});
test("short spontaneous SMS remain valid", () => assert.equal(q.replyQualityIssue("Oui, je t'envoie ça demain.", char, [], { shortFormat: true }), ""));
test("sudden switch from tu to vous is detected", () => {
  const previous = ["Je te regarde, tu me fais rire.", "Tu sais que j'aime ton humour."];
  assert.equal(q.replyTutoiementIssue("Je vous embrasse doucement.", previous, char), true);
  assert.equal(q.replyQualityIssue(complete.replace("Tu sais déjà", "Vous savez déjà"), char, previous), "vouvoiement");
});
test("third-person references to the player are detected", () => assert.equal(q.replyPlayerThirdPersonIssue("Je sens son corps contre le mien.", char), true));
test("repeated metaphor families are detected", () => {
  const previous = ["La flamme monte entre nous et le feu ne s'éteint pas.", "Je sens la chaleur qui nous embrase.", "Tu attises encore ce feu."];
  assert.equal(q.replyMotifIssue("Je souris, le feu reprend dans mon regard.", previous), true);
  assert.equal(q.replyQualityIssue(complete.replace("Un sourire amusé", "La chaleur du feu"), char, previous), "répétition");
});
test("Gemini timeout budget is reduced for faster fallback", () => {
  assert.match(native, /Date\.now\(\) - geminiT0 > 22000/);
  // Flash : jusqu'à 16 s par essai (10 s coupait le meilleur modèle), les autres 10 s, toujours dans le budget de 22 s
  assert.match(native, /Math\.max\(1000, Math\.min\(\/flash\/\.test\(model\) && !\/lite\/\.test\(model\) \? 16000 : 10000, 22000 - \(Date\.now\(\) - geminiT0\)\)\)/);
});

test("character reactions are always included independently of personality bullet count", () => {
  assert.match(native, /if \(c\.reactions\) L\.push\("- Réactions propres à ce personnage/);
  assert.doesNotMatch(native, /c\.reactions && bullets\.length < 3/);
  assert.match(native, /C\.character\(c, tg, playerName\)/); assert.match(native, /il s'entend dans chaque réponse/);
});
test("un seul mémo par tour : plus de rappels empilés ni de niveau d'intimité dans la consigne", () => {
  assert.match(native, /coreSystem\(char, st, charId, histClean, eng, longTxt\) \+ "\\n" \+ window\.leaConv\.memoryRule\(\)/);
  assert.match(native, /: turnNote\(char, charId, all\.slice\(0, i \+ 1\), realMsgs, st\)/);
  assert.doesNotMatch(native, /VOTRE RELATION MAINTENANT/); assert.doesNotMatch(native, /detailed thinking off" \}/);
});
test("repeated rhetorical questions inside a paragraph are detected", () => {
  const start = native.indexOf("  function endsWithQuestion(t)");
  const end = native.indexOf("  /** Phrase recopiée", start);
  assert.ok(start >= 0 && end > start);
  const context = { window: {} };
  vm.runInNewContext(native.slice(start, end) + "\nwindow.questionLoop = questionLoop;", context);
  const previous = [{ role: "assistant", content: "Je te plais vraiment ? Tu es certain de vouloir continuer ?" }];
  assert.equal(context.window.questionLoop(previous, "*Je souris.* Tu es vraiment certain de vouloir continuer ?"), "question répétée");
});

test("mid-act NSFW backoff and already-naked clothing contradictions are caught", () => {
  assert.match(native, /SCÈNE INTIME EN COURS/);
  assert.match(native, /on\|nous\) s'arrête/);
  assert.match(native, /quand je serai prête/);
  assert.match(native, /trop\\s\+habillée\?\\s\+pour/);
});
