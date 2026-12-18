// Focused regression checks for the realistic-photo provider fallback paths.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const java = read('android/app/src/main/java/com/leastudio/app/LeaBridge.java');
const native = read('public/native-api.js');
const nativeAndroid = read('android/app/src/main/assets/www/native-api.js');
const app = read('public/app.js');
const appAndroid = read('android/app/src/main/assets/www/app.js');

assert.equal(native, nativeAndroid, 'public/native-api.js and Android native-api.js must remain identical');
assert.equal(app, appAndroid, 'public/app.js and Android app.js must remain identical');

// Horde: a 429 is returned immediately, not retried by hordeRequest or resubmitted by the outer submit loop.
const horde429 = java.match(/if \(code == 429\) \{([\s\S]*?)\n                    \}/);
assert.ok(horde429, 'hordeRequest must handle HTTP 429 explicitly');
assert.ok(horde429[1].includes('throw new HordeHttpException(429'), 'Horde 429 must propagate as a typed error');
assert.ok(horde429[1].includes('Retry-After'), 'Horde 429 must preserve the server retry hint');
assert.ok(!horde429[1].includes('Thread.sleep') && !horde429[1].includes('continue;'), 'Horde 429 must not sleep/retry the same request internally');
assert.ok(java.includes('Aucune nouvelle soumission automatique n\'a été créée'), 'The generation submit loop must stop after a Horde 429 instead of creating duplicate jobs');

// A failed HD attempt must continue to the standard photo model route before Cloudflare.
const xlFallback = java.match(/catch \(Exception xlErr\) \{([\s\S]*?)\n                                \}/);
assert.ok(xlFallback && xlFallback[1].includes('Une HD saturée ne condamne pas les modèles photo SD 1.5'));
assert.ok(!xlFallback[1].includes('cfFallback'), 'HD saturation must not jump over the SD 1.5 photo route to Cloudflare');
assert.ok(xlFallback[1].includes('xlMessage.contains("HTTP 429")'), 'A global Horde 429 must stop both HD and SD 1.5 submissions');

// Cloudflare: Klein 4B is the default and Klein 9B is never an implicit fallback.
assert.ok(java.includes(') : "@cf/black-forest-labs/flux-2-klein-4b"'));
assert.ok(java.includes('isRetiredCloudflareModel(rawModel) ? "@cf/black-forest-labs/flux-2-klein-4b"'));
const models = java.match(/final String\[\] models = new String\[\] \{([\s\S]*?)\n        \};/);
assert.ok(models && !models[1].includes('flux-2-klein-9b'), 'Klein 9B may only run when explicitly selected');
assert.ok(java.includes('quotaAccounts.contains(accountId)'), 'Multiple tokens from one quota-exhausted account must not trigger repeated requests');

const nativeModels = native.match(/const CLOUDFLARE_IMAGE_MODELS = \[([\s\S]*?)\];/);
assert.ok(nativeModels && nativeModels[1].trim().startsWith('// Klein 4B') && nativeModels[1].indexOf('flux-2-klein-4b') < nativeModels[1].indexOf('flux-2-klein-9b'));
assert.ok(native.includes('if (!s || isRetiredCloudflareModel(s)) return CLOUDFLARE_IMAGE_MODELS[0]'));
assert.ok(app.includes('return "@cf/black-forest-labs/flux-2-klein-4b";'), 'Settings UI must default to Klein 4B');
const defaults = app.match(/const DEFAULT_CF_IMAGE_MODELS = \[([\s\S]*?)\];/);
assert.ok(defaults && defaults[1].trim().startsWith('"@cf/black-forest-labs/flux-2-klein-4b"'), 'The settings picker must list Klein 4B first');

console.log('Photo provider regression checks passed: Horde 429, HD→SD 1.5 fallback, Cloudflare 4B default, quota deduplication and Android asset parity.');
