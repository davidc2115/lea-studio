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
source = source.replace(/\}\)\(\);\s*$/, 'window.__buildHordePrompt = buildPhysicalImagePrompt; window.__profileReferenceForTest = profileReferenceImageB64; window.__animePromptNeedsNsfwFlag = animePromptNeedsNsfwFlag; window.__animeStageNeedsNsfwFlag = animeStageNeedsNsfwFlag; window.__normalizeAnimeAdultTags = normalizeAnimeAdultTags; window.__containsUnderageAnimeTerms = containsUnderageAnimeTerms; window.__buildAnimePromptForTest = buildAnimePrompt; window.__buildAnimeScenePromptForTest = buildAnimeScenePrompt; window.__containsUnderageAnimeTermsForTest = containsUnderageAnimeTerms; })();');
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
for (const term of ['child', 'loli', 'shota', 'teen', 'young girl', 'childlike', 'school uniform', 'flat chest']) if (String(rewardPrompt).toLowerCase().includes(term)) throw new Error('Horde prompt must not contain moderation-trigger vocabulary, even in negative tags: ' + term);
if (!positive(rewardPrompt).includes('adult-only cast') || !positive(rewardPrompt).includes('clearly adult woman')) throw new Error('Reward prompt must explicitly describe an adult-only cast');
if (window.__containsUnderageAnimeTermsForTest('adult woman, teen') !== true) throw new Error('Underage scene tags must still be rejected before submission');
if (/\b(?:hentai|nsfw)\b/i.test(positive(rewardPrompt))) throw new Error('Lingerie reward prompt must not ask for explicit content');
const explicitRewardPrompt = window.__buildAnimePromptForTest({ id: 'adult-test', age: 29, physique: {} }, 'topless');
if (!/\b(?:hentai|nsfw)\b/i.test(explicitRewardPrompt)) throw new Error('Explicit adult reward must carry its NSFW classification');
const scenePrompt = window.__buildAnimeScenePromptForTest({ id: 'adult-test', age: 29, physique: {} }, { nsfw: true, withMan: true, tags: '1girl kissing 1boy' });
if (/\b(?:1girl|2girls|girl|girls|1boy|boys?)\b/i.test(positive(scenePrompt))) throw new Error('Scene prompt still contains generic girl/boy tags');
for (const term of ['child', 'loli', 'shota', 'teen', 'young girl', 'childlike', 'school uniform', 'flat chest']) if (String(scenePrompt).toLowerCase().includes(term)) throw new Error('Scene prompt must not contain moderation-trigger vocabulary: ' + term);
if (!positive(scenePrompt).includes('clearly adult characters')) throw new Error('Scene prompt must explicitly identify adult characters');
if (!/1woman/.test(scenePrompt) || !/1man/.test(scenePrompt)) throw new Error('Scene prompt must identify adult woman and adult man');
if (!/const HORDE_COMMON_DENOISE\s*=\s*0\.58/.test(source)) throw new Error('Expected current Horde common denoise 0.58');
if (!/anime: true, nsfw: animeStageNeedsNsfwFlag/.test(source)) throw new Error('Manga jobs must pass their NSFW classification to native generation');
if (!/animePromptNeedsNsfwFlag\(j\.nsfw, tags\)/.test(source)) throw new Error('Scene tags must be checked against the model NSFW flag');

await window.__profileReferenceForTest({ cover: 'data:image/jpeg;base64,source' }, 'image/jpeg', true, true);
const crop = draws.at(-1);
if (!crop || crop[4] < 677 * 0.42 || crop[4] >= 677 * 0.60 || crop[2] !== 0) {
  throw new Error(`Face crop does not include enough of a portrait face: ${JSON.stringify(crop?.slice(1, 5))}`);
}

const catalogueFiles = fs.readdirSync(path.join(root, 'public')).filter((name) => /^characters.*\.js$/.test(name)).sort();
let checked = 0, customPrompts = 0;
const failures = [];
for (const file of catalogueFiles) {
  const text = fs.readFileSync(path.join(root, 'public', file), 'utf8');
  const start = text.indexOf('[');
  let end = -1, depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '[') depth++; else if (ch === ']' && --depth === 0) { end = i; break; }
  }
  for (const profile of JSON.parse(text.slice(start, end + 1))) {
    checked++;
    if (profile.prompt_horde || profile.image_prompt_horde) customPrompts++;
    const first = window.__buildHordePrompt(profile, '', 'horde');
    const second = window.__buildHordePrompt(profile, '', 'horde');
    const outfit1 = first.match(/OUTFIT \(must follow\): ([^.]+)\. POSE/);
    const pose1 = first.match(/POSE \(must follow\): ([^.]+)\. LOCATION/);
    const outfit2 = second.match(/OUTFIT \(must follow\): ([^.]+)\. POSE/);
    const pose2 = second.match(/POSE \(must follow\): ([^.]+)\. LOCATION/);
    if (!outfit1 || !pose1 || !outfit2 || !pose2) failures.push(`${profile.id}: missing explicit outfit/pose`);
    if (first.length > 1400) failures.push(`${profile.id}: prompt exceeds 1400 chars`);
    if (!Number.isInteger(Number(profile.age)) || Number(profile.age) < 18) failures.push(`${profile.id}: adult age missing`);
    if (!first.includes(`${Number(profile.age)} year old`)) failures.push(`${profile.id}: exact age missing`);
    if (outfit1?.[1] === outfit2?.[1]) failures.push(`${profile.id}: outfit repeats immediately`);
    if (pose1?.[1] === pose2?.[1]) failures.push(`${profile.id}: pose repeats immediately`);
    if ((profile.cover || profile.gallery?.[0]) && !first.includes('identity/body reference only')) failures.push(`${profile.id}: missing identity/body reference instruction`);
    if (!first.includes('FULL-LENGTH WIDE SHOT')) failures.push(`${profile.id}: missing full-body framing instruction`);
    if (/plus-size|chubby|ronde|bbw/i.test([profile.body, profile.looks_en, profile.appearance, ...(profile.tags || [])].join(' ')) && !first.includes('BODY TYPE LOCK')) failures.push(`${profile.id}: missing explicit body-type lock`);
  }
}
if (failures.length) {
  console.error(failures.slice(0, 25).join('\n'));
  console.error(`Failures: ${failures.length}`);
  process.exit(1);
}
console.log(`Horde audit passed: ${checked} profiles; ${customPrompts} custom sheets; ${checked - customPrompts} profile-derived; portrait face crop ${crop[4]}px.`);
