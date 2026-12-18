import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const bridge = fs.readFileSync(new URL("../android/app/src/main/java/com/leastudio/app/LeaBridge.java", import.meta.url), "utf8");

test("settings expose the SD.cpp pack installer required by local img2img", () => {
  assert.ok(app.includes('id="sdcpp-download"'));
  assert.ok(app.includes('id="sdcpp-status"'));
  assert.ok(app.includes('sdPackButton.onclick = startSdCppPackDownload'));
  assert.ok(app.includes('window.LeaAndroid.downloadSdCppModel("")'));
  assert.ok(app.includes('window.LeaAndroid.sdCppStatus()'));
});

test("SD.cpp pack download exposes real progress and stops when finished", () => {
  assert.ok(bridge.includes("private volatile boolean sdPackDownloadBusy = false"));
  assert.ok(bridge.includes('o.put("downloading", sdPackDownloadBusy)'));
  assert.ok(bridge.includes("ensureSdBinary();"));
  assert.ok(bridge.includes("Téléchargement du modèle SD.cpp impossible"));
  assert.ok(bridge.includes("sdPackDownloadBusy = false"));
  assert.ok(app.includes('if (status.downloading === false)'));
});

test("MNN model is clearly separated and not deleted", () => {
  assert.ok(app.includes("Ancien modèle MNN (séparé)"));
  assert.ok(app.includes("Tu peux le conserver"));
});
