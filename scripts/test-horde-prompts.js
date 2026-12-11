// Runtime audit of Horde prompts and face-reference cropping for all bundled character profiles.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const storage = new Map();
const draws = [];
class MockImage {
  constructor() { this.naturalWidth = 453; this.naturalHeight = 677; }
  set src(value) { queueMicrotask(() => this.onload?.()); }
}
const document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext: () => ({ drawImage: (...args) => draws.push(args) }),
      toDataURL: () => 'data:image/jpeg;base64,' + 'a'.repeat(120),
    };
  },
};
const window = { leaIsDuo: () => false };
const context = {
  window, document, Image: MockImage,
  localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) },
  Math, Date, console, setTimeout, clearTimeout, Promise, URL, Blob,
  fetch: async () => { throw new Error('Unexpected network access in prompt test'); },
};
let source = fs.readFileSync(path.join(root, 'public/native-api.js'), 'utf8');
source = source.replace(/\}\)\(\);\s*$/, 'window.__buildHordePrompt = buildPhysicalImagePrompt; window.__profileReferenceForTest = profileReferenceImageB64; window.__animePromptNeedsNsfwFlag = animePromptNeedsNsfwFlag; window.__animeStageNeedsNsfwFlag = animeStageNeedsNsfwFlag; window.__normalizeAnimeAdultTags = normalizeAnimeAdultTags; window.__containsUnderageAnimeTerms = containsUnderageAnimeTerms; window.__buildAnimePromptForTest = buildAnimePrompt; window.__buildAnimeScenePromptForTest = buildAnimeScenePrompt; })();');
vm.runInNewContext(source, context, { timeout: 5000 });
if (typeof window.__buildHordePrompt !== 'function') throw new Error('Could not load runtime prompt builder');
if (window.__animePromptNeedsNsfwFlag(false, 'couple, embrace, smiling') !== false) throw new Error('A non-explicit manga scene must remain non-NSFW');
if (window.__animePromptNeedsNsfwFlag(false, 'adult woman, topless, nipples') !== true) throw new Error('Explicit tags must override an incorrect false NSFW classification');
if (window.__animeStageNeedsNsfwFlag('lingerie', null) !== true) throw new Error('Level rewards (lingerie included) are adult content and must not be sent with censorship on');
if (window.__animeStageNeedsNsfwFlag('nude', null) !== true) throw new Error('Nude reward must be classified as NSFW');
if (window.__animeStageNeedsNsfwFlag('scene', { nsfw: false }) !== false) throw new Error('Scene classification must use the generated scene flag');
if (window.__normalizeAnimeAdultTags('1girl, 2girls, multiple girls, 1boy') !== '1woman, 2women, multiple adult women, 1man') throw new Error('NSFW prompts must use adult woman/man terms, never girl/boy');
if (window.__containsUnderageAnimeTerms('adult woman, teen') !== true) throw new Error('Underage markers must be rejected, not silently stripped');
if (window.__containsUnderageAnimeTerms('adult woman, adult man') !== false) throw new Error('Clearly adult scene tags must remain valid');
const rewardPrompt = window.__buildAnimePromptForTest({ id: 'adult-test', age: 29, physique: {} }, 'lingerie');
const positive = (p) => String(p).split('###')[0], negative = (p) => String(p).split('###')[1] || '';
if (/\b(?:1girl|2girls|girl|girls|1boy|boys?)\b/i.test(positive(rewardPrompt))) throw new Error('Reward prompt still contains generic girl/boy tags');
for (const term of ['child', 'loli', 'teen', 'young girl', 'childlike', 'school uniform', 'flat chest']) if (!negative(rewardPrompt).includes(term)) throw new Error('Reward negative prompt must keep the minor-appearance safeguard: ' + term);
if (/\b(?:hentai|nsfw)\b/i.test(positive(rewardPrompt))) throw new Error('Lingerie reward prompt must not ask for explicit content');
const explicitRewardPrompt = window.__buildAnimePromptForTest({ id: 'adult-test', age: 29, physique: {} }, 'topless');
if (!/\b(?:hentai|nsfw)\b/i.test(explicitRewardPrompt)) throw new Error('Explicit adult reward must carry its NSFW classification');
const scenePrompt = window.__buildAnimeScenePromptForTest({ id: 'adult-test', age: 29, physique: {} }, { nsfw: true, withMan: true, tags: '1girl kissing 1boy' });
if (/\b(?:1girl|2girls|girl|girls|1boy|boys?)\b/i.test(positive(scenePrompt))) throw new Error('Scene prompt still contains generic girl/boy tags');
for (const term of ['child', 'loli', 'teen', 'young girl', 'childlike', 'school uniform', 'flat chest']) if (!negative(scenePrompt).includes(term)) throw new Error('Scene negative prompt must keep the minor-appearance safeguard: ' + term);
if (!/1woman/.test(scenePrompt) || !/1man/.test(scenePrompt)) throw new Error('Scene prompt must identify adult woman and adult man');
if (!/const HORDE_COMMON_DENOISE\s*=\s*0\.58/.test(source)) throw new Error('Expected current Horde common denoise 0.58');
if (!/anime: true, nsfw: animeStageNeedsNsfwFlag/.test(source)) throw new Error('Manga jobs must pass their NSFW classification to native generation');
if (!/animePromptNeedsNsfwFlag\(j\.nsfw, safeTags\)/.test(source)) throw new Error('Scene tags must be checked against the model NSFW flag');

await window.__profileReferenceForTest({ cover: 'data:image/jpeg;base64,source' }, 'image/jpeg', true, true);
const crop = draws.at(-1);
if (!crop || crop[4] < 677 * 0.42 || crop[4] >= 677 * 0.60 || crop[2] !== 0) {
  throw new Error(`Face crop does not include enough of a portrait face: ${JSON.stringify(crop?.slice(1, 5))}`);
}

console.log(`AI Horde manga prompt audit passed: adult-only tags, underage-tag rejection, NSFW classification, negative safeguards, and portrait reference crop (${crop[4]}px).`);
