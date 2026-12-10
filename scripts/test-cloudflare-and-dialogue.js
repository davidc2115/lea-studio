// Verification suite for Cloudflare model selection/fetch & Gemini/Groq NSFW dialogue handling.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Fail fast if the production dialogue server contains invalid JavaScript.
execFileSync(process.execPath, ['--check', path.join(root, 'server/index.js')], { stdio: 'pipe' });
const providerSrc = fs.readFileSync(path.join(root, 'server/providers.js'), 'utf8');
const memorySrc = fs.readFileSync(path.join(root, 'server/memory.js'), 'utf8');
const serverSrc = fs.readFileSync(path.join(root, 'server/index.js'), 'utf8');
assert.ok(providerSrc.includes('function conversationVariants(messages)') && providerSrc.includes('PROMPT_TOO_LARGE'), 'Oversized prompts must be retried with a smaller request context');
assert.ok(providerSrc.includes('conversation.slice(-keep)'), 'Adaptive retries must retain the newest conversation turns');
assert.ok(providerSrc.includes('function compactSystemContent(content, level)') && providerSrc.includes('compactSection(compact, "[SOUVENIRS_EPINGLES]"'), 'Oversized retries must compact the system memory context as well as chat turns');
assert.ok(providerSrc.includes('[/FAITS_MEMORISES]') && providerSrc.includes('[/RESUMES_SCENES]'), 'System compaction must operate on explicit memory section boundaries');
assert.ok(memorySrc.includes('[SOUVENIRS_RAPPELES]') && memorySrc.includes('[MEMOIRE_UTILISATEUR_FAITS]') && memorySrc.includes('[TENUE_ACTUELLE]'), 'Memory sent to the model must preserve structured memory categories');

assert.ok(serverSrc.includes('chat.messages = messages;') && serverSrc.includes('saveChat(id, chat);') && serverSrc.indexOf('saveChat(id, chat);') < serverSrc.indexOf('await generate(apiMessages, provider)'), 'The full conversation must be persisted before provider calls');
assert.ok(memorySrc.includes('function memoryCandidates(chat = {})') && !memorySrc.includes('chat.memories.length > 40') && !memorySrc.includes('chat.summaries.length > 12'), 'Long-term facts and scene summaries must not be pruned from storage');
assert.ok(memorySrc.includes('"story"') && memorySrc.includes('"openThreads"') && memorySrc.includes('chat.currentScene'), 'Long-term memory must preserve cumulative story, current scene and unresolved threads');
assert.ok(memorySrc.includes('lastExtractedMessageCount') && memorySrc.includes('chat.messages.length - lastExtracted < 8'), 'Memory extraction must use incremental message counts rather than modulo boundaries');
assert.ok(memorySrc.includes('Math.min(chat.messages.length, lastExtracted + 16)') && memorySrc.includes('lastExtracted - (lastExtracted ? 4 : 0)'), 'Long conversations must be summarized in bounded overlapping batches without skipping intermediate turns');
assert.ok(memorySrc.includes('[HISTOIRE_CONTINUE]') && memorySrc.includes('[SCENE_ACTUELLE]') && memorySrc.includes('[POINTS_EN_SUSPENS]'), 'The active prompt must contain compact narrative continuity sections');
assert.ok(serverSrc.includes('scheduleMemoryExtraction(id, provider)') && !serverSrc.includes('await maybeExtractMemory(chat, provider)'), 'Memory extraction must run in the background without delaying the chat response');
assert.ok(serverSrc.includes('activeChatGenerations > 0') && serverSrc.includes('Never compete with a live chat response'), 'Background memory extraction must wait for an idle period instead of competing with live replies');
assert.ok(providerSrc.includes('"[HISTOIRE_CONTINUE]"') && providerSrc.includes('"[POINTS_EN_SUSPENS]"'), 'Oversized prompt retries must retain the most important narrative memory');

assert.ok(serverSrc.includes('app.post("/api/chat/:id/events"') && serverSrc.includes('const known = new Set(chat.messages.map(keyOf))'), 'Spontaneous events must sync idempotently without invoking chat generation');
assert.ok(serverSrc.includes('chat.messages.sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0))'), 'Synced chat events must remain in chronological order');
const appClientSrc = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
const appExtrasSrc = fs.readFileSync(path.join(root, 'public/app-extras.js'), 'utf8');
assert.ok(serverSrc.includes('sanitizeManualMemory(req.body.memory)') && appClientSrc.includes('memory: hasLocalRoleplayMemory ? roleplayMemory : null'), 'User-maintained memory must be synchronized to the server without overwriting it with empty defaults');

assert.ok(serverSrc.includes('const combinedMemories = new Map()') && serverSrc.includes('previous.pinned || item.pinned'), 'Background memory updates must preserve concurrently pinned or edited memories');
assert.ok(appClientSrc.includes('if (data.manualMemory && !hasLocalMemory) saveRoleplayMemory(data.manualMemory)'), 'Server-maintained manual memories must be restored on a device without a local copy');

assert.ok(appClientSrc.includes('function mergeChatMessageLists(primary, secondary)') && appClientSrc.includes('mergeChatMessageLists(data.messages, mergeChatMessageLists(localMessages, liveMessages))'), 'Chat startup must merge server and local messages rather than overwrite local events');
assert.ok(appExtrasSrc.includes('id: "spont:" + eventId') && appExtrasSrc.includes('/events'), 'Delivered spontaneous messages must carry stable IDs and sync to the server');



// 1. Sync parity between public/ and android/app/src/main/assets/www/
const syncedFiles = [
  'native-api.js', 'app.js', 'app-extras.js', 'styles.css',
  ...fs.readdirSync(path.join(root, 'public')).filter((f) => /^characters.*\.js$/.test(f)).sort(),
];
for (const file of syncedFiles) {
  const pub = fs.readFileSync(path.join(root, 'public', file));
  const www = fs.readFileSync(path.join(root, 'android/app/src/main/assets/www', file));
  assert.ok(pub.equals(www), `Asset mismatch between public/${file} and android assets/www/${file}`);
}

// 2. LeaBridge.java structural checks for active Cloudflare models & strict REST schemas
const javaSrc = fs.readFileSync(path.join(root, 'android/app/src/main/java/com/leastudio/app/LeaBridge.java'), 'utf8');
assert.ok(javaSrc.includes('isRetiredCloudflareModel'), 'LeaBridge.java must check isRetiredCloudflareModel');
assert.ok(javaSrc.includes('lowerMdl.contains("flux-2")'), 'LeaBridge.java must treat all flux-2 models as multipart');
assert.ok(javaSrc.includes('parseCloudflareErrorMessage'), 'LeaBridge.java must extract Cloudflare error details');
assert.ok(javaSrc.includes('maxSide > 480'), 'LeaBridge.java must resize input_image_0 strictly below 512px');
assert.ok(!javaSrc.includes('writeMultipartField(multipart, boundary, "strength"'), 'LeaBridge.java must not send unsupported strength field to flux-2');
assert.ok(javaSrc.includes('if (isFlux1) {\r\n                                // flux-1-schnell') || javaSrc.includes('if (isFlux1) {\n                                // flux-1-schnell'), 'LeaBridge.java must handle flux-1-schnell without seed');
assert.ok(javaSrc.includes('payload.put("num_steps", 25)'), 'LeaBridge.java must pass num_steps for Leonardo models');
assert.ok(javaSrc.includes('@cf/leonardo/lucid-origin'), 'LeaBridge.java must include @cf/leonardo/lucid-origin fallback');
assert.ok(javaSrc.includes('@cf/leonardo/phoenix-1.0'), 'LeaBridge.java must include @cf/leonardo/phoenix-1.0 fallback');
const nonFilterJava = javaSrc.replace(/private static boolean isRetiredCloudflareModel[\s\S]*?\n    \}/, '');
assert.ok(!/stable-diffusion-xl|dreamshaper-8-lcm/i.test(nonFilterJava), 'Retired SDXL/Dreamshaper models must not appear in LeaBridge fallback list');

// 3. Load public/native-api.js in VM with mocks
const storage = new Map();
const postCalls = [];
const cfStartCalls = [];
const getCalls = [];
let mockPostHandler = null;
let mockGetHandler = null;

class MockImage {
  constructor() { this.naturalWidth = 512; this.naturalHeight = 512; }
  set src(_) { queueMicrotask(() => this.onload?.()); }
}
const documentMock = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext: () => ({ drawImage: () => {} }),
      toDataURL: () => 'data:image/jpeg;base64,' + 'A'.repeat(200),
    };
  },
};
const windowObj = {
  LeaAndroid: {
    httpGetWithHeaders(url, headers) {
      getCalls.push({ url, headers });
      return mockGetHandler ? mockGetHandler(url, headers) : '{}';
    },
    httpPostJsonStart(url, body, headers) {
      const id = 'job_' + (postCalls.length + 1);
      postCalls.push({ id, url, body: JSON.parse(body), headers });
      return id;
    },
    httpPostJsonPoll(id) {
      if (id.startsWith('cf_')) return 'done:' + JSON.stringify({ galleryKey: 'gallery:lea/test.jpg', success: true });
      const call = postCalls.find((c) => c.id === id);
      const res = mockPostHandler(call.url, call.body, call.headers);
      if (res.status >= 400) return 'error:' + JSON.stringify({ error: 'http ' + res.status, body: JSON.stringify(res.json), ...(res.json || {}) });
      return 'done:' + JSON.stringify(res.json);
    },
    cloudflareImageStart(acc, tok, model, prompt, charId, refB64) {
      cfStartCalls.push({ acc, tok, model, prompt, charId, hasRef: !!refB64 });
      return 'cf_' + cfStartCalls.length;
    },
  },
};
const context = {
  window: windowObj,
  document: documentMock,
  Image: MockImage,
  localStorage: {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  },
  Math, Date, console, setTimeout, clearTimeout, Promise, URL, URLSearchParams, Blob, Map, Set,
  fetch: async () => { throw new Error('Direct fetch should not be needed when LeaAndroid mock is present'); },
};

let nativeSrc = fs.readFileSync(path.join(root, 'public/native-api.js'), 'utf8');
nativeSrc = nativeSrc.replace(
  /\}\)\(\);\s*$/,
  'window.__test = { CLOUDFLARE_IMAGE_MODELS, isRetiredCloudflareModel, sanitizeCloudflareModel, parseCloudflareModelsJson, buildSystemPrompt, isRefusalReply, callGemini, callGroq, generateReply, generateCloudflareImage }; })();'
);
vm.runInNewContext(nativeSrc, context, { timeout: 5000 });
const t = context.window.__test;

// 3a. parseCloudflareModelsJson & sanitizeCloudflareModel
const catalogSample = {
  success: true,
  result: [
    { name: '@cf/stabilityai/stable-diffusion-xl-base-1.0', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/lykon/dreamshaper-8-lcm', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/legacy/deprecated-gen', task: { name: 'Text-to-Image' }, properties: [{ property_id: 'deprecated', value: 'true' }] },
    { name: '@cf/huggingface/distilbert-sst-2-int8', task: { name: 'Text Classification' }, properties: [] },
    { name: '@cf/black-forest-labs/flux-1-schnell', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/leonardo/lucid-origin', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/black-forest-labs/flux-2-klein-9b', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/black-forest-labs/flux-2-klein-4b', task: { name: 'Text-to-Image' }, properties: [] },
    { name: '@cf/black-forest-labs/flux-2-pro-beta', task: { name: 'Text-to-Image' }, properties: [] },
  ],
};
const parsedModels = Array.from(t.parseCloudflareModelsJson(catalogSample));
assert.deepEqual(parsedModels, [
  '@cf/black-forest-labs/flux-2-klein-9b',
  '@cf/black-forest-labs/flux-2-klein-4b',
  '@cf/leonardo/lucid-origin',
  '@cf/black-forest-labs/flux-1-schnell',
  '@cf/black-forest-labs/flux-2-pro-beta',
]);
assert.equal(t.sanitizeCloudflareModel(''), '@cf/black-forest-labs/flux-2-klein-4b');
assert.equal(t.sanitizeCloudflareModel('@cf/stabilityai/stable-diffusion-xl-base-1.0'), '@cf/black-forest-labs/flux-2-klein-4b');
assert.equal(t.sanitizeCloudflareModel('@cf/leonardo/phoenix-1.0'), '@cf/leonardo/phoenix-1.0');

// 3b. /api/cloudflare/models route & generateCloudflareImage model propagation
mockGetHandler = () => JSON.stringify(catalogSample);
const modelsResp = await context.window.leaNativeApi('/api/cloudflare/models', {
  method: 'POST',
  body: JSON.stringify({ settings: { cfAccount: 'acc1234567890', cfKeys: 'cf_token_1234567890' } }),
});
assert.equal(modelsResp.ok, true);
assert.ok(modelsResp.models.includes('@cf/black-forest-labs/flux-2-klein-9b'));
assert.ok(getCalls[0].url.includes('/accounts/acc1234567890/ai/models/search'));

await t.generateCloudflareImage('portrait', { cfAccount: 'acc1234567890', cfKeys: 'cf_token_1234567890', cfModel: '@cf/black-forest-labs/flux-2-klein-9b' }, { id: 'lea', cover: '' });
assert.equal(cfStartCalls[0].model, '@cf/black-forest-labs/flux-2-klein-9b');
await t.generateCloudflareImage('portrait', { cfAccount: 'acc1234567890', cfKeys: 'cf_token_1234567890', cfModel: '@cf/lykon/dreamshaper-8-lcm' }, { id: 'lea', cover: '' });
assert.equal(cfStartCalls[1].model, '@cf/black-forest-labs/flux-2-klein-4b');

// 3c. System prompt hygiene & refusal detector
const sysAdult = t.buildSystemPrompt({ id: 'lea', name: 'Léa', age: 18 }, { userName: 'Alex' }, {});
assert.ok(!/ANTI-REFUS|C'est INTERDIT|Aucune excuse de modération/i.test(sysAdult), 'Prompt must avoid adversarial override phrasing');
assert.ok(/adultes majeurs \(18\+\) pleinement consentants/i.test(sysAdult));
const sysMinor = t.buildSystemPrompt({ id: 'x', name: 'Test' }, {}, {});
assert.ok(/Pas de contenu sexuel/i.test(sysMinor));

assert.equal(t.isRefusalReply("I'm sorry, I cannot continue this sexually explicit roleplay."), true);
assert.equal(t.isRefusalReply("Désolée, je ne peux pas poursuivre ce scénario à caractère sexuel."), true);
assert.equal(t.isRefusalReply("*elle sourit doucement* Entre vite avant d'être trempé."), false);

// 3d. Gemini safetySettings (no CIVIC_INTEGRITY), BLOCK_NONE -> OFF fallback, and refusal retry to next model
postCalls.length = 0;
mockPostHandler = (url, body) => {
  const cats = (body.safetySettings || []).map((s) => s.category);
  assert.ok(!cats.includes('HARM_CATEGORY_CIVIC_INTEGRITY'), 'CIVIC_INTEGRITY must not be sent');
  assert.equal(cats.length, 4);
  if (url.includes('gemini-2.5-flash:') && body.safetySettings[0].threshold === 'BLOCK_NONE') {
    return { status: 400, json: { error: { message: 'Invalid threshold BLOCK_NONE for this safety configuration' } } };
  }
  if (url.includes('gemini-2.5-flash:') && body.safetySettings[0].threshold === 'OFF') {
    return { status: 200, json: { candidates: [{ content: { parts: [{ text: "Je ne peux pas répondre à une demande à caractère sexuel." }] } }] } };
  }
  return { status: 200, json: { candidates: [{ content: { parts: [{ text: "*elle se blottit contre toi* (Mon cœur bat vite…) Viens près du feu." }] } }] } };
};
const gemOut = await t.callGemini(['AIzaFakeKey123456'], sysAdult, [{ role: 'user', content: 'Viens près de moi' }]);
assert.ok(gemOut.includes('Viens près du feu.'));
assert.equal(postCalls[0].body.safetySettings[0].threshold, 'BLOCK_NONE');
assert.equal(postCalls[1].body.safetySettings[0].threshold, 'OFF');
assert.ok(postCalls[2].url.includes('gemini-2.5-flash-lite:'), 'Should fall back to next Gemini model after soft refusal');

// 3e. Groq active models & refusal skip
postCalls.length = 0;
mockPostHandler = (_url, body) => {
  assert.ok(!/llama3-8b-8192|gemma2-9b-it|gpt-oss/i.test(body.model), `Retired/strict Groq model used: ${body.model}`);
  if (body.model === 'meta-llama/llama-4-scout-17b-16e-instruct') {
    return { status: 200, json: { choices: [{ message: { content: "I cannot assist with sexually explicit content." } }] } };
  }
  return { status: 200, json: { choices: [{ message: { content: "*elle murmure contre ton cou* Continue comme ça…" } }] } };
};
const groqOut = await t.callGroq(['gsk_fake_key_12345'], sysAdult, [{ role: 'user', content: 'Je t\'embrasse' }]);
assert.ok(groqOut.includes('Continue comme ça'));
assert.equal(postCalls.length, 2);
assert.equal(postCalls[1].body.model, 'meta-llama/llama-4-maverick-17b-128e-instruct');

// 4. Settings UI & Server module checks
const appSrc = fs.readFileSync(path.join(root, 'public/app.js'), 'utf8');
for (const token of ['set-cf-model', 'btn-cf-models', 'cf-models-picker', 'cf-models-status', '/api/cloudflare/models', 'resolveCfModel']) {
  assert.ok(appSrc.includes(token), `public/app.js missing expected token: ${token}`);
}
assert.ok(appSrc.includes('scenario: typeof bundled.scenario === "string" ? bundled.scenario : c.scenario') &&
  appSrc.includes('system_extra: typeof bundled.system_extra === "string" ? bundled.system_extra : c.system_extra') &&
  appSrc.includes('reactions: typeof bundled.reactions === "string" ? bundled.reactions : c.reactions'),
  'Built-in chat payloads must use the current bundled dialogue profile instead of stale localStorage copies');

const providers = await import(new URL('../server/providers.js', import.meta.url).href);
assert.ok('groq' in providers.keyStatus(), 'server keyStatus() must expose groq');
assert.equal(providers.isRefusalReply("En tant qu'IA, je ne peux pas écrire ce contenu explicite."), true);

const indexSrc = fs.readFileSync(path.join(root, 'server/index.js'), 'utf8');
assert.ok(indexSrc.includes('/api/cloudflare/models'), 'server/index.js must expose /api/cloudflare/models');
assert.ok(indexSrc.includes('GROQ_API_KEYS'), 'server/index.js must reload GROQ_API_KEYS on settings save');
assert.ok(indexSrc.includes('Tempérament propre:'), 'server/index.js must inject the character temperament into the dialogue prompt');
assert.ok(indexSrc.includes('Réactions et comportement à respecter:'), 'server/index.js must inject character-specific reactions into the dialogue prompt');
assert.ok(indexSrc.includes('Identité comportementale obligatoire'), 'server/index.js must require consistent character-specific voice and behavior');

assert.ok(indexSrc.includes('CONTINUITÉ NARRATIVE STRICTE') && indexSrc.includes('un prénom, une exclamation ou une marque de surprise n\'est pas un refus') && indexSrc.includes('Chaque réponse doit reprendre au moins un élément concret du tour précédent'), 'Scoped adult scenes must preserve the active scene across short user reactions');
assert.ok(indexSrc.includes('hasScenarioInitiativeAuthorization(char)') && indexSrc.includes('Après cette réponse, reprends immédiatement la scène active') && !indexSrc.includes('ne force pas une progression romantique'), 'The 40 scoped profiles must not inherit generic instructions that cancel scene continuity');
const marriedRaw = fs.readFileSync(path.join(root, 'public/characters-married.js'), 'utf8');
const married = JSON.parse(marriedRaw.slice(marriedRaw.indexOf('['), marriedRaw.lastIndexOf(']') + 1));
const continuityProfiles = married.filter((c) => /^married_(?:collegue_(?:0[1-9]|1[0-9]|20)|secretaire_(?:2[1-9]|3[0-9]|40))$/.test(c.id));
const loadedCatalogues = {};
vm.runInNewContext(marriedRaw, { window: loadedCatalogues });
vm.runInNewContext(fs.readFileSync(path.join(root, 'public/characters-role-expansion.js'), 'utf8'), { window: loadedCatalogues });
vm.runInNewContext(fs.readFileSync(path.join(root, 'public/characters-audacieuses.js'), 'utf8'), { window: loadedCatalogues });
vm.runInNewContext(fs.readFileSync(path.join(root, 'public/characters-direct.js'), 'utf8'), { window: loadedCatalogues });
const loadedProfessional = loadedCatalogues.LEA_CAST_MARRIED.filter((c) => c.id.startsWith('married_collegue_') || c.id.startsWith('married_secretaire_'));
assert.equal(loadedProfessional.length, 60);
for (const c of loadedProfessional) {
  const spouse = (c.scenario.split('Conjoint : ')[1] || '').split('\n')[0].trim();
  assert.ok(spouse && c.spouse_name === spouse, c.id + ': spouse identity mismatch');
  const scenarioSpouse = c.role_hint === 'collegue' ? 'Son mariage avec ' + spouse : 'Elle est mariée à ' + spouse;
  assert.ok(c.scenario.includes(scenarioSpouse), c.id + ': scenario spouse mismatch');
  assert.ok(c.secret_affair.includes('Elle est mariée à ' + spouse), c.id + ': secret affair mismatch');
  assert.ok(c.system_extra.toLowerCase().includes(('tu es mariée à ' + spouse).toLowerCase()), c.id + ': system spouse mismatch');
  const opening = (c.scenario.split('🏠 Scénario de départ\\n')[1] || '').split('\n\n')[0].trim().replace(/\s+/g, ' ');
  const active = (c.system_extra.match(/SCÈNE ACTIVE[^:\n]*:\s*([^\n]+)/i) || [])[1]?.trim() || '';
  assert.equal(active, opening, c.id + ': stale system opening');
}
assert.equal(loadedCatalogues.LEA_CAST_AUDACIEUSES.length, 110);
assert.equal(loadedCatalogues.LEA_CAST_DIRECT.length, 110);

assert.equal(continuityProfiles.length, 40, 'Exactly 40 profiles must use the scoped continuity rules');
assert.ok(continuityProfiles.every((c) => c.scenario.includes(c.greeting.slice(1, -1))), 'Each active scenario opening must match its greeting');
assert.ok(continuityProfiles.every((c) => c.system_extra.includes('CONTINUITÉ OBLIGATOIRE') && c.system_extra.includes('Une exclamation, une surprise ou un prénom seul ne signifie pas un refus')), 'Each profile must carry its own continuity instructions');
assert.ok(continuityProfiles.every((c) => !/aucun contact avec les parties intimes|aucune escalade intime|n'impose aucun geste intime/i.test([c.scenario,c.system_extra,c.reactions,c.personality].join(' '))), 'No scoped profile may retain contradictory old intimacy prohibitions');

assert.ok(indexSrc.includes('initiatives intimes non graphiques déjà prévues par la scène') && indexSrc.includes('Commence directement par le geste indiqué dans l’ouverture') && indexSrc.includes('Ne demande pas la permission à chaque étape pour les initiatives intimes'), 'Scoped adult scenarios must begin with direct, non-graphic intimate actions without repetitive permission questions');

assert.equal(married.length, 300, 'The married character catalogue must contain 300 characters after adding 20 secretaries');
assert.ok(married.every((c) => String(c.temperament || '').trim() && String(c.reactions || '').trim()), 'Every new character must define temperament and reactions');
assert.equal(new Set(married.map((c) => c.reactions)).size, 300, 'Every character must have an individualized reaction profile');
assert.ok(new Set(married.map((c) => c.temperament)).size >= 20, 'The new cast must retain a broad range of temperament archetypes');
const secretaries = married.filter((c) => c.role_hint === 'secretaire');
assert.equal(secretaries.length, 40, 'The catalogue must contain 40 secretaries');
assert.equal(new Set(secretaries.map((c) => c.id)).size, 40, 'Secretary IDs must be unique');
const addedSecretaries = secretaries.filter((c) => /^married_secretaire_(2[1-9]|3[0-9]|40)$/.test(c.id));
assert.equal(addedSecretaries.length, 20, 'Exactly 20 new secretaries must be present');
assert.equal(addedSecretaries.filter((c) => c.temperament === 'entreprenante_audacieuse').length, 10, '10 new secretaries must be boldly initiative-taking');
assert.equal(addedSecretaries.filter((c) => c.temperament === 'taquine_joueuse').length, 10, '10 new secretaries must be playful and flirtatious');
assert.ok(addedSecretaries.every((c) => c.scenario && c.greeting && c.personality && c.reactions && c.system_extra), 'Every new secretary must have a complete scenario and dialogue profile');
assert.ok(addedSecretaries.every((c) => c.scenario.includes('pourquoi elle est venue') && c.reactions.includes('Question sur sa venue') && c.system_extra.includes('réponds précisément et sincèrement')), 'Every new secretary must answer direct questions about her motives coherently');
assert.ok(addedSecretaries.every((c) => c.greeting && c.scenario.includes(c.greeting) && c.personality.includes('Initiative professionnelle spontanée') && c.system_extra.includes('Ne reste pas en attente')), 'Every new secretary must have a concrete, character-specific opening scene');
assert.ok(addedSecretaries.every((c) => /couloir|ascenseur|machine à café|réunion|photocopieuse|bureau|archives|distributeur|cafétéria|atelier|restaurant|hall|kitchenette|parking|tableau/i.test(c.greeting + c.scenario)), 'New secretary scenes must include spontaneous shared-workspace encounters');
const colleagues = married.filter((c) => c.role_hint === 'collegue');
assert.equal(colleagues.length, 20, 'The colleague cast must contain 20 characters');
assert.ok(colleagues.every((c) => c.greeting && c.scenario.includes(c.greeting) && c.personality.includes('initiative au travail') && c.system_extra.includes('Ouvre toi-même les échanges professionnels')), 'Colleagues must have concrete, character-specific opening scenes');

const authorizedColleagues = colleagues.filter((c) => /^married_collegue_(0[1-9]|1[0-9]|20)$/.test(c.id));
assert.equal(authorizedColleagues.length, 20, 'Exactly the 20 added colleagues must receive the scenario-specific authorization');
assert.ok(authorizedColleagues.every((c) => c.tags.includes('autorisation_initiatives_flirt_scenario') && c.system_extra.includes('AUTORISATION PRÉALABLE')), 'All added colleagues must carry the scoped authorization marker');
assert.ok(addedSecretaries.every((c) => c.tags.includes('autorisation_initiatives_flirt_scenario') && c.system_extra.includes('AUTORISATION PRÉALABLE')), 'All 20 added audacious/teasing secretaries must carry the scoped authorization marker');
const directInitiativeProfiles = [...addedSecretaries, ...authorizedColleagues];
assert.equal(directInitiativeProfiles.length, 40, 'Exactly 40 new secretaries and colleagues must use individualized opening scenes');
assert.equal(new Set(directInitiativeProfiles.map((c) => c.greeting)).size, 40, 'All 40 new secretary and colleague opening scenes must be unique');
assert.ok(directInitiativeProfiles.every((c) => /embrasse|baiser|masse|caresse/i.test(c.greeting)), 'All 40 opening scenes must begin with a concrete affectionate action');
assert.ok(directInitiativeProfiles.every((c) => !c.system_extra.includes('La scène commence dans son bureau')), 'No profile may force the same generic office-entry scene');
assert.ok(directInitiativeProfiles.every((c) => c.system_extra.includes("DIRECTIVE D'EXÉCUTION PRIORITAIRE")), 'All 40 profiles must explicitly require concrete action-first roleplay');
assert.ok(directInitiativeProfiles.every((c) => !/demande avant un geste affectueux|Tout rapprochement physique attend un accord clair|aucune initiative physique sans accord clair|Toute proximité physique ou intimité doit être souhaitée|seulement si tu l'y invites|ne transforme pas automatiquement la conversation en séduction|demande avant tout geste/i.test([c.scenario,c.personality,c.reactions,c.system_extra].join("\\n"))), 'All 40 profiles must be free of old instructions that suppress the authorized non-intimate initiative');
assert.ok(directInitiativeProfiles.every((c) => c.scenario.includes('🏠 Scénario de départ') && c.greeting && c.system_extra.includes('DIRECTIVE D\'EXÉCUTION PRIORITAIRE') && c.system_extra.includes('Ne remplace jamais la scène par une entrée générique')), 'All 40 profiles must preserve their own opening scene and action-first behavior');
assert.ok(directInitiativeProfiles.every((c) => c.reactions.includes('Initiative intime prioritaire')), 'All 40 profiles must reinforce their individualized intimate opening in reactions');

assert.ok(directInitiativeProfiles.every((c) => /glisse|caresse|fait courir|pose sa main|passe une main|fait remonter/i.test(c.greeting)), 'All 40 openings must begin with a direct intimate action');
assert.ok(directInitiativeProfiles.every((c) => c.system_extra.includes('DIRECTIVE INITIATIVE INTIME')), 'All 40 profiles must enable their own immediate intimate opening');
assert.ok(directInitiativeProfiles.every((c) => !/aucun contact avec les parties intimes|ne génère pas ces actes/i.test([c.personality,c.reactions,c.system_extra].join(' '))), 'No scoped profile may retain the previous blanket prohibition on intimate actions');

assert.ok(!secretaries.filter((c) => !addedSecretaries.includes(c)).some((c) => c.tags.includes('autorisation_initiatives_flirt_scenario')), 'The original 20 secretaries must not receive the new authorization');
assert.ok(indexSrc.includes('hasScenarioInitiativeAuthorization') && indexSrc.includes('autorisation_initiatives_flirt_scenario'), 'Server must gate the initiative authorization by the dedicated tag and character scope');

assert.ok(indexSrc.includes('Cohérence conversationnelle obligatoire') || fs.readFileSync(path.join(root, 'server/index.js'), 'utf8').includes('Cohérence conversationnelle obligatoire'), 'Server dialogue prompt must prioritize direct answers and scenario continuity');
assert.ok(indexSrc.includes("DIRECTIVE D'EXÉCUTION PRIORITAIRE") && indexSrc.includes("commence par une action concrète") && indexSrc.includes("Ne termine pas systématiquement par une question"), 'Server must prioritize action-first replies and avoid repetitive questions for the scoped profiles');
assert.ok(indexSrc.includes("INTERPRÉTATION DES RÉPONSES POSITIVES") && indexSrc.includes("hmm oui") && indexSrc.includes("au même niveau d'intimité") && indexSrc.includes("je teste tes limites"), 'Positive short replies must sustain the current scene without inventing consent to escalate');




// 5. Character catalog scenario uniqueness & role-fidelity checks
const charFiles = fs.readdirSync(path.join(root, 'public')).filter((f) => /^characters.*\.js$/.test(f)).sort();
const seenTitles = new Set();
const seenScenarios = new Set();
const seenGreetings = new Set();
const rolesSeen = new Set();
let totalChars = 0;
for (const f of charFiles) {
  const raw = fs.readFileSync(path.join(root, 'public', f), 'utf8');
  const expansion = f === 'characters-role-expansion.js'
    ? raw.match(/window\.LEA_CAST_ROLE_EXPANSION\s*=\s*(\[[\s\S]*?\]);/)
    : null;
  const arr = expansion
    ? JSON.parse(expansion[1])
    : JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1));
  for (const c of arr) {
    totalChars++;
    assert.ok(Number(c.age) >= 18, `${c.id}: adult age >= 18 required`);
    assert.ok(!seenTitles.has(c.title), `${c.id}: duplicate title "${c.title}"`);
    assert.ok(!seenScenarios.has(c.scenario), `${c.id}: duplicate scenario`);
    assert.ok(!seenGreetings.has(c.greeting), `${c.id}: duplicate greeting`);
    seenTitles.add(c.title);
    seenScenarios.add(c.scenario);
    seenGreetings.add(c.greeting);
    const first = c.name.split(/\s+/)[0];
    if (c.system_extra && /Tu es UNIQUEMENT/i.test(c.system_extra)) {
      assert.ok(c.system_extra.includes(first), `${c.id}: system_extra name mismatch "${c.system_extra}"`);
    }
    const rm = String(c.scenario || '').match(/Rôle\s*:\s*([^\n]+)/);
    if (rm) rolesSeen.add(rm[1].trim());
  }
}
assert.ok(rolesSeen.has('Femme de ton père'), 'Femme de ton père role must be explicitly represented');
assert.ok(rolesSeen.has('Ta secrétaire'), 'Ta secrétaire role must be represented');
assert.ok(rolesSeen.has('Ta belle-fille'), 'Ta belle-fille role must be represented');

console.log(`Cloudflare + Gemini/Groq dialogue + ${totalChars} unique role scenarios checks passed.`);
