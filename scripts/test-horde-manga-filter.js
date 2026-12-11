// Focused regression test for false-positive AI Horde refusals on adult manga prompts.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webPath = path.join(root, 'public/native-api.js');
const androidPath = path.join(root, 'android/app/src/main/assets/www/native-api.js');
const javaPath = path.join(root, 'android/app/src/main/java/com/leastudio/app/LeaBridge.java');
const source = fs.readFileSync(webPath, 'utf8');
if (source !== fs.readFileSync(androidPath, 'utf8')) throw new Error('Web and Android native-api.js assets must be identical');

const storage = new Map();
const window = { leaIsDuo: () => false };
const context = {
  window,
  localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
  Math, Date, console, setTimeout, clearTimeout, Promise, URL, Blob,
  fetch: async () => { throw new Error('Unexpected network access in prompt regression test'); },
};
const closing = source.lastIndexOf('})();');
if (closing < 0) throw new Error('Could not locate native-api.js wrapper');
const exposed = source.slice(0, closing) + 'window.__reward = buildAnimePrompt; window.__scene = buildAnimeScenePrompt; window.__underage = containsUnderageAnimeTerms; window.__adultTags = normalizeAnimeAdultTags; ' + source.slice(closing);
vm.runInNewContext(exposed, context, { timeout: 5000 });

const reward = window.__reward({ id: 'adult-test', age: 32, physique: {} }, 'lingerie');
const scene = window.__scene({ id: 'adult-test', age: 32, physique: {} }, {
  nsfw: false, withMan: true, tags: '1woman, adult man, conversation, library, warm light',
});
const positive = (prompt) => String(prompt).split('###')[0];
const blockedWords = ['child', 'children', 'loli', 'shota', 'teen', 'teenager', 'young girl', 'little girl', 'childlike', 'school uniform', 'flat chest'];
for (const [label, prompt] of [['reward', reward], ['scene', scene]]) {
  const lower = String(prompt).toLowerCase();
  for (const word of blockedWords) {
    if (lower.includes(word)) throw new Error(label + ' prompt still sends moderation-trigger vocabulary: ' + word);
  }
  const adultPhrase = label === 'reward' ? 'clearly adult woman' : 'clearly adult characters';
  if (!positive(prompt).includes('adult-only cast') || !positive(prompt).includes(adultPhrase)) {
    throw new Error(label + ' prompt must explicitly identify an adult-only cast');
  }
  if (!positive(prompt).includes('32 years old')) throw new Error(label + ' prompt must preserve the character age');
}
if (window.__underage('adult woman, teen') !== true) throw new Error('Underage scene tags must still be rejected before submission');
if (window.__underage('adult woman, adult man') !== false) throw new Error('Clearly adult tags must remain allowed');
if (window.__adultTags('1girl, 1boy') !== '1woman, 1man') throw new Error('Scene tags must be normalized to adult woman/man vocabulary');

const java = fs.readFileSync(javaPath, 'utf8');
if (!/0\?[0-9]\|1\[0-9\]\|2\[0-2\].*years\? \\*old/i.test(java)) throw new Error('AI Horde age <=22 preflight must remain active');
if (!java.includes('throw hordeRefused(hm);') || !java.includes('throw hordeRefused(he.getMessage());') || !java.includes('throw hordeRefused(em);')) {
  throw new Error('AI Horde refusal diagnostics must preserve the server reason at every refusal path');
}
console.log('Horde manga filter regression passed: adult prompts clean, underage tags blocked, age preflight retained, refusal detail preserved.');
