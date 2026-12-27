package com.leastudio.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.app.ActivityManager;
import android.webkit.JavascriptInterface;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ConcurrentHashMap;
import android.system.Os;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Pont JS ↔ natif.
 * Local SD 1.5 : le pack (clip/unet/vae) doit être dans filesDir/models/sd15/.
 * Tant que le pack n'est pas là, on renvoie une erreur claire au lieu de
 * lancer une inférence qui ferait chauffer / planter le téléphone.
 */
public class LeaBridge {
    private final Context ctx;
    private boolean nativeOk;
    private static final ExecutorService HTTP_POOL = Executors.newCachedThreadPool();
    private static final ConcurrentHashMap<String, String> HTTP_JOBS = new ConcurrentHashMap<>();
    private static final AtomicLong HTTP_SEQ = new AtomicLong(1);
    private static volatile long HORDE_PHOTO_MODELS_CACHED_AT = 0;
    private static volatile String HORDE_PHOTO_MODELS_CACHE = "";

    public LeaBridge(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        // Ne pas charger MNN au démarrage : évite un crash au lancement si .so absente / incompatible.
        nativeOk = false;
    }

    /** Ouvre Chub AI dans un WebView isolé, sans pont JS exposé au site. */
    @JavascriptInterface
    public boolean openChubCharacter(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            if (!"https".equalsIgnoreCase(uri.getScheme())
                    || !"chub.ai".equalsIgnoreCase(uri.getHost())
                    || uri.getUserInfo() != null) {
                return false;
            }
            Intent intent = new Intent(ctx, ChubBrowserActivity.class);
            intent.putExtra(ChubBrowserActivity.EXTRA_URL, uri.toString());
            intent.putExtra(ChubBrowserActivity.EXTRA_PROVIDER, "chub");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public boolean openBotbooru() {
        try {
            Intent intent = new Intent(ctx, ChubBrowserActivity.class);
            intent.putExtra(ChubBrowserActivity.EXTRA_URL, "https://botbooru.com/");
            intent.putExtra(ChubBrowserActivity.EXTRA_PROVIDER, "botbooru");
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @JavascriptInterface
    public String consumePendingBotbooruId() {
        android.content.SharedPreferences prefs = ctx.getSharedPreferences("lea_catalog_import", Context.MODE_PRIVATE);
        String id = prefs.getString("lea_catalog_pending_id", "");
        prefs.edit().remove("lea_catalog_pending_id").apply();
        return id != null && id.matches("\\d{1,12}") ? id : "";
    }

    /** Renvoie la dernière paire JSON/PNG téléchargée depuis le navigateur Chub intégré. */
    @JavascriptInterface
    public String getPendingChubCard() {
        File root = new File(ctx.getFilesDir(), "chub-pending");
        File[] sessions = root.listFiles(File::isDirectory);
        if (sessions == null) return "";
        java.util.Arrays.sort(sessions, (a, b) -> b.getName().compareTo(a.getName()));
        long nowMs = System.currentTimeMillis();
        for (File session : sessions) {
            if (!session.getName().matches("\\d{12,17}")) continue;
            try {
                long ts = Long.parseLong(session.getName());
                if (nowMs - ts > 5L * 60L * 1000L) {
                    deleteChubPendingTree(session);
                    continue;
                }
            } catch (Exception ignoredAge) {}

            File jsonFile = new File(session, "card.json");
            File pngFile = new File(session, "card.png");
            try {
                if (!jsonFile.isFile() || !pngFile.isFile()
                        || jsonFile.length() > 5L * 1024 * 1024
                        || pngFile.length() > 12L * 1024 * 1024) continue;
                byte[] jsonBytes = readChubPendingFile(jsonFile, 5L * 1024 * 1024);
                byte[] pngBytes = readChubPendingFile(pngFile, 12L * 1024 * 1024);
                JSONObject payload = new JSONObject();
                payload.put("sessionId", session.getName());
                payload.put("cardText", new String(jsonBytes, StandardCharsets.UTF_8));
                payload.put("imageDataUrl", "data:image/png;base64,"
                        + android.util.Base64.encodeToString(pngBytes, android.util.Base64.NO_WRAP));
                return payload.toString();
            } catch (Exception ignored) {}
        }
        return "";
    }

    @JavascriptInterface
    public boolean clearPendingChubCard(String sessionId) {
        if (sessionId == null || !sessionId.matches("\\d{12,17}")) return false;
        File root = new File(ctx.getFilesDir(), "chub-pending");
        File session = new File(root, sessionId);
        if (!session.getParentFile().equals(root) || !session.isDirectory()) return false;
        deleteChubPendingTree(session);
        return !session.exists();
    }

    private byte[] readChubPendingFile(File file, long maxBytes) throws Exception {
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int count;
            long total = 0;
            while ((count = input.read(buffer)) != -1) {
                total += count;
                if (total > maxBytes) throw new IllegalStateException("Chub card file too large");
                output.write(buffer, 0, count);
            }
            return output.toByteArray();
        }
    }

    private void deleteChubPendingTree(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) deleteChubPendingTree(child);
        file.delete();
    }

    /** Locate one frontal face without uploading the reference to another service. */
    @JavascriptInterface
    public String detectProfileFace(String encoded) {
        android.graphics.Bitmap decoded = null;
        android.graphics.Bitmap rgb = null;
        try {
            if (encoded == null || encoded.length() > 3000000) {
                return "{\"ok\":false,\"error\":\"Référence trop volumineuse.\"}";
            }
            int comma = encoded.indexOf(',');
            if (encoded.startsWith("data:") && comma >= 0) encoded = encoded.substring(comma + 1);
            byte[] bytes = android.util.Base64.decode(encoded, android.util.Base64.DEFAULT);
            android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            int originalWidth = opts.outWidth, originalHeight = opts.outHeight;
            if (originalWidth < 40 || originalHeight < 40) {
                return "{\"ok\":false,\"error\":\"Référence illisible ou trop petite.\"}";
            }
            opts.inSampleSize = 1;
            while (Math.max(originalWidth, originalHeight) / opts.inSampleSize > 1024) opts.inSampleSize *= 2;
            opts.inJustDecodeBounds = false;
            opts.inPreferredConfig = android.graphics.Bitmap.Config.RGB_565;
            decoded = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            if (decoded == null) return "{\"ok\":false,\"error\":\"Image non décodable.\"}";
            int width = decoded.getWidth() & ~1, height = decoded.getHeight();
            rgb = android.graphics.Bitmap.createBitmap(width, height, android.graphics.Bitmap.Config.RGB_565);
            new android.graphics.Canvas(rgb).drawBitmap(decoded, 0, 0, null);
            android.media.FaceDetector.Face[] faces = new android.media.FaceDetector.Face[2];
            int count = new android.media.FaceDetector(width, height, 2).findFaces(rgb, faces);
            if (count != 1 || faces[0] == null || faces[0].confidence() < .35f) {
                return "{\"ok\":false,\"error\":\"Choisis une photo avec un seul visage bien visible de face.\"}";
            }
            android.graphics.PointF eyes = new android.graphics.PointF();
            faces[0].getMidPoint(eyes);
            float distance = faces[0].eyesDistance();
            double sx = (double) originalWidth / decoded.getWidth();
            double sy = (double) originalHeight / decoded.getHeight();
            double x = Math.max(0, (eyes.x - distance * 1.6) * sx);
            double y = Math.max(0, (eyes.y - distance * 2.4) * sy);
            JSONObject face = new JSONObject();
            face.put("x", x); face.put("y", y);
            face.put("width", Math.min(distance * 3.2 * sx, originalWidth - x));
            face.put("height", Math.min(distance * 4.3 * sy, originalHeight - y));
            JSONObject result = new JSONObject();
            result.put("ok", true); result.put("face", face);
            return result.toString();
        } catch (Throwable error) {
            return "{\"ok\":false,\"error\":\"Détection du visage indisponible.\"}";
        } finally {
            if (rgb != null) rgb.recycle();
            if (decoded != null) decoded.recycle();
        }
    }

    public native String nativeSd(String prompt, String modelDir, String outPath);

    // MNN 3.6.2 Diffusion API: OpenCL first, CPU fallback.
    private native long nativeMnnCreate(String modelDir, int backendType, int memoryMode);
    private native String nativeMnnGenerate(long handle, String prompt, String outPath, int steps, int seed);
    private native void nativeMnnRelease(long handle);

    /** Local-only preparation for the visually validated segmented profile flow. */
    @JavascriptInterface
    public String prepareSegmentedProfileHead(String encoded) {
        return ProfileHeadProcessor.prepare(ctx, encoded);
    }

    private synchronized boolean ensureNative() {
        if (nativeOk) return true;
        try {
            System.loadLibrary("MNN");
            System.loadLibrary("lea_local");
            nativeOk = true;
            return true;
        } catch (Throwable t) {
            nativeOk = false;
            return false;
        }
    }


    /** GET HTTP (texte) — pour APIs type Chub sans CORS WebView. */
    @JavascriptInterface
    public String httpGet(String url) {
        return httpGetWithHeaders(url, "Accept: application/json\nOrigin: https://chub.ai\nReferer: https://chub.ai/");
    }

    /** GET asynchrone (résultat via httpPostJsonPoll) : ne bloque pas l'interface. */
    @JavascriptInterface
    public String httpGetStart(final String url, final String headersJoined) {
        final String id = "g" + HTTP_SEQ.getAndIncrement();
        HTTP_JOBS.put(id, "pending");
        HTTP_POOL.execute(() -> {
            String r = httpGetWithHeaders(url, headersJoined);
            HTTP_JOBS.put(id, (r != null && r.startsWith("{\"error\"") ? "error:" : "done:") + (r == null ? "" : r));
        });
        return id;
    }

    @JavascriptInterface
    public String httpGetWithHeaders(String url, String headersJoined) {
        HttpURLConnection conn = null;
        try {
            if (url == null || url.isEmpty()) return "{\"error\":\"empty url\"}";
            URL u = new URL(url);
            conn = (HttpURLConnection) u.openConnection();
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(45000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36");
            if (headersJoined != null) {
                for (String line : headersJoined.split("\n")) {
                    int c = line.indexOf(':');
                    if (c > 0) {
                        conn.setRequestProperty(line.substring(0, c).trim(), line.substring(c + 1).trim());
                    }
                }
            }
            int code = conn.getResponseCode();
            InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            if (in == null) return "{\"error\":\"http " + code + "\"}";
            BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line).append('\n');
            br.close();
            if (code >= 400) return "{\"error\":\"http " + code + "\",\"body\":" + JSONObject.quote(sb.toString().substring(0, Math.min(500, sb.length()))) + "}";
            return sb.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        } finally {
            if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
        }
    }


    /** POST JSON → réponse texte (ex: Cloudflare Workers AI). */
    @JavascriptInterface
    public String httpPostJson(String url, String jsonBody, String headersJoined) {
        boolean isTextApi = url != null && (
            url.contains("generativelanguage.googleapis.com")
            || url.contains("api.groq.com")
            || url.contains("api.openai.com"));
        int attempts = isTextApi ? 3 : 1;
        String lastErr = "";
        for (int attempt = 1; attempt <= attempts; attempt++) {
            HttpURLConnection conn = null;
            File tmp = null;
            try {
                if (url == null || url.isEmpty()) return "{\"error\":\"empty url\"}";
                URL u = new URL(url);
                conn = (HttpURLConnection) u.openConnection();
                conn.setConnectTimeout(isTextApi ? 15000 : 45000);
                conn.setReadTimeout(isTextApi ? 45000 : 180000);
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "LeaStudio/3.2 (Android)");
                conn.setRequestProperty("Connection", "close");
                conn.setInstanceFollowRedirects(true);
                if (headersJoined != null) {
                    for (String line : headersJoined.split("\n")) {
                        int c = line.indexOf(':');
                        if (c > 0) {
                            conn.setRequestProperty(line.substring(0, c).trim(), line.substring(c + 1).trim());
                        }
                    }
                }
                byte[] body = (jsonBody != null ? jsonBody : "{}").getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(body.length);
                OutputStream os = conn.getOutputStream();
                os.write(body);
                os.flush();
                os.close();
                int code = conn.getResponseCode();
                InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                if (in == null) return "{\"error\":\"http " + code + " empty\"}";
                tmp = new File(ctx.getCacheDir(), "http_" + System.currentTimeMillis() + ".bin");
                FileOutputStream fos = new FileOutputStream(tmp);
                byte[] buf = new byte[65536];
                int n;
                long total = 0;
                while ((n = in.read(buf)) > 0) {
                    fos.write(buf, 0, n);
                    total += n;
                    if (total > 25L * 1024 * 1024) break;
                }
                fos.close();
                in.close();
                byte[] bytes = new byte[(int) Math.min(tmp.length(), 20L * 1024 * 1024)];
                FileInputStream fis = new FileInputStream(tmp);
                int read = fis.read(bytes);
                fis.close();
                String resp = new String(bytes, 0, Math.max(0, read), StandardCharsets.UTF_8);
                if (code >= 400) {
                    return "{\"error\":\"http " + code + "\",\"body\":" + JSONObject.quote(resp.substring(0, Math.min(url.contains("ai.api.nvidia.com") ? 12000 : 800, resp.length()))) + "}";
                }
                return resp;
            } catch (Exception e) {
                lastErr = e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage());
                String msg = String.valueOf(e.getMessage());
                boolean retryable = isTextApi && attempt < attempts && (
                    e instanceof java.net.SocketException
                    || e instanceof java.net.SocketTimeoutException
                    || (msg != null && (msg.contains("connection abort")
                        || msg.contains("Connection reset")
                        || msg.contains("Broken pipe")
                        || msg.contains("timeout")
                        || msg.contains("failed to connect"))));
                if (retryable) {
                    try { Thread.sleep(400L * attempt); } catch (InterruptedException ignored) {}
                    continue;
                }
                return "{\"error\":" + JSONObject.quote(lastErr) + "}";
            } finally {
                if (tmp != null) try { tmp.delete(); } catch (Exception ignored) {}
                if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
            }
        }
        return "{\"error\":" + JSONObject.quote(lastErr.isEmpty() ? "http failed" : lastErr) + "}";
    }

    @JavascriptInterface
    public String httpPostJsonStart(final String url, final String jsonBody, final String headersJoined) {
        final String id = "j" + HTTP_SEQ.getAndIncrement();
        HTTP_JOBS.put(id, "pending");
        HTTP_POOL.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    String result = httpPostJson(url, jsonBody, headersJoined);
                    if (result == null) result = "";
                    if (result.length() >= 8 && result.startsWith("{\"error\"")) {
                        HTTP_JOBS.put(id, "error:" + result);
                        return;
                    }
                    if (url != null && url.contains("api.cloudflare.com") && result.length() > 80000) {
                        try {
                            int imgKey = result.indexOf("\"image\"");
                            if (imgKey >= 0) {
                                int colon = result.indexOf(':', imgKey);
                                int q1 = result.indexOf('"', colon + 1);
                                if (q1 > 0) {
                                    StringBuilder sb = new StringBuilder();
                                    for (int pi = q1 + 1; pi < result.length(); pi++) {
                                        char ch = result.charAt(pi);
                                        if (ch == '"') break;
                                        sb.append(ch);
                                    }
                                    String b64 = sb.toString();
                                    if (b64.length() > 1000) {
                                        String key = saveGalleryImage("lea", "data:image/jpeg;base64," + b64);
                                        if (key != null && key.startsWith("gallery:")) {
                                            HTTP_JOBS.put(id, "done:{\"galleryKey\":\"" + key + "\",\"success\":true}");
                                            return;
                                        }
                                    }
                                }
                            }
                        } catch (Exception ignored) {}
                    }
                    HTTP_JOBS.put(id, "done:" + result);
                } catch (Exception e) {
                    String msg = String.valueOf(e.getMessage());
                    if (msg == null) msg = "error";
                    msg = msg.replace("\"", "'");
                    HTTP_JOBS.put(id, "error:{\"error\":\"" + msg + "\"}");
                }
            }
        });
        return id;
    }

    @JavascriptInterface
    public String httpPostJsonPoll(String jobId) {
        if (jobId == null || jobId.length() == 0) return "missing";
        String v = HTTP_JOBS.get(jobId);
        if (v == null) return "missing";
        if (v.equals("pending") || v.startsWith("pending:")) return v;
        HTTP_JOBS.remove(jobId);
        return v;
    }


    private static void writeMultipartField(OutputStream out, String boundary, String name, String value) throws Exception {
        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Disposition: form-data; name=\"" + name + "\"\r\n\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(value.getBytes(StandardCharsets.UTF_8));
        out.write("\r\n".getBytes(StandardCharsets.UTF_8));
    }

    private static void writeMultipartFile(OutputStream out, String boundary, String name, String filename, byte[] data) throws Exception {
        out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
        out.write(("Content-Disposition: form-data; name=\"" + name + "\"; filename=\"" + filename + "\"\r\n").getBytes(StandardCharsets.UTF_8));
        out.write("Content-Type: image/jpeg\r\n\r\n".getBytes(StandardCharsets.UTF_8));
        out.write(data);
        out.write("\r\n".getBytes(StandardCharsets.UTF_8));
    }

    private static boolean isRetiredCloudflareModel(String mdl) {
        if (mdl == null) return false;
        String m = mdl.trim().toLowerCase(java.util.Locale.ROOT);
        return m.contains("stable-diffusion-xl")
            || m.contains("dreamshaper-8-lcm")
            || m.contains("stable-diffusion-v1-5");
    }

    private static String parseCloudflareErrorMessage(String resp) {
        if (resp == null || resp.isEmpty()) return "reponse vide";
        try {
            org.json.JSONObject obj = new org.json.JSONObject(resp);
            if (obj.has("errors") && obj.get("errors") instanceof org.json.JSONArray) {
                org.json.JSONArray errs = obj.getJSONArray("errors");
                if (errs.length() > 0 && errs.get(0) instanceof org.json.JSONObject) {
                    org.json.JSONObject e0 = errs.getJSONObject(0);
                    String code = e0.has("code") ? String.valueOf(e0.get("code")) : "";
                    String msg = e0.optString("message", "");
                    if (!msg.isEmpty()) return (code.isEmpty() ? "" : code + " ") + msg;
                }
            }
            String err = obj.optString("error", "");
            if (!err.isEmpty()) return err;
        } catch (Exception ignored) {}
        String clean = resp.replace("\"", "'").replace('\n', ' ').replace('\r', ' ').trim();
        return clean.length() > 160 ? clean.substring(0, 160) : clean;
    }

    /** Génère une image CF et l'enregistre sur disque. Résultat = done:gallery:… */
    @JavascriptInterface
    public String cloudflareImageStart(final String accountId, final String token, final String model, final String prompt, final String charId, final String referenceImageB64) {
        return cloudflareImageStartX(accountId, token, model, prompt, charId, referenceImageB64, "");
    }

    /** Réduit une image base64 en JPEG ≤ 480 px (les entrées FLUX.2 doivent faire moins de 512×512). */
    private static byte[] cfRefJpeg(String raw) {
        try {
            byte[] decoded = android.util.Base64.decode(raw, android.util.Base64.DEFAULT);
            android.graphics.Bitmap src = android.graphics.BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
            if (src == null) return null;
            int mx = Math.max(src.getWidth(), src.getHeight());
            android.graphics.Bitmap out = src;
            if (mx > 480) {
                float sc = 480f / mx;
                out = android.graphics.Bitmap.createScaledBitmap(src, Math.max(1, Math.round(src.getWidth() * sc)), Math.max(1, Math.round(src.getHeight() * sc)), true);
                if (out != src) src.recycle();
            }
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            out.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, bo);
            out.recycle();
            byte[] b = bo.toByteArray();
            return b.length < 100 ? null : b;
        } catch (Throwable t) { return null; }
    }

    /**
     * Comme cloudflareImageStart, avec un 2e visage de référence (input_image_1) : la toile plein pied (input_image_0)
     * donne le cadrage et la silhouette, le gros plan du visage donne l'identité. Avec la toile seule, son visage
     * (petit, en haut) était ignoré : FLUX dessinait une inconnue, la silhouette grise devenant un t-shirt gris.
     */
    @JavascriptInterface
    public String cloudflareImageStartX(final String accountId, final String token, final String model, final String prompt, final String charId, final String referenceImageB64, final String faceB64) {
        final String id = "cf" + HTTP_SEQ.getAndIncrement();
        final String faceRaw = faceB64 == null ? "" : faceB64.replaceFirst("^data:image/[^;]+;base64,", "").trim();
        HTTP_JOBS.put(id, "pending");
        final String cid = (charId == null || charId.isEmpty()) ? "lea" : charId;
        final String acc = accountId == null ? "" : accountId.trim().replaceAll("\\s+", "");
        final String tok = token == null ? "" : token.trim();
        final String rawModel = (model != null && model.length() > 5) ? model.trim() : "@cf/black-forest-labs/flux-2-klein-9b";
        final String selectedModel = isRetiredCloudflareModel(rawModel) ? "@cf/black-forest-labs/flux-2-klein-9b" : rawModel;
        final String refRaw = referenceImageB64 == null ? "" : referenceImageB64.replaceFirst("^data:image/[^;]+;base64,", "").trim();
        final boolean hasReference = refRaw.length() > 80 && refRaw.length() <= 12000000; // réduite à 480 px plus bas ; à 900 000, une scène un peu lourde partait SANS image
        // Modèles Cloudflare Workers AI actifs par ordre de priorité (les modèles retirés SDXL/Dreamshaper ont été retirés)
        final String[] models = new String[] {
            selectedModel,
            "@cf/black-forest-labs/flux-2-klein-9b",
            "@cf/black-forest-labs/flux-2-klein-4b",
            "@cf/black-forest-labs/flux-2-dev",
            "@cf/leonardo/lucid-origin",
            "@cf/leonardo/phoenix-1.0",
            "@cf/black-forest-labs/flux-1-schnell"
        };
        final String ptxt = (prompt == null ? "" : prompt).trim();
        final String promptSafe = ptxt.length() > 2000 ? ptxt.substring(0, 2000) : ptxt;
        HTTP_POOL.execute(new Runnable() {
            @Override
            public void run() {
                if (acc.isEmpty() || tok.isEmpty()) {
                    HTTP_JOBS.put(id, "error:{\"error\":\"Account ID ou token Cloudflare manquant\"}");
                    return;
                }
                if (promptSafe.length() < 3) {
                    HTTP_JOBS.put(id, "error:{\"error\":\"prompt vide\"}");
                    return;
                }
                byte[] referenceBytes = null;
                if (hasReference) {
                    try {
                        byte[] decoded = android.util.Base64.decode(refRaw, android.util.Base64.DEFAULT);
                        if (decoded.length == 0) throw new IllegalArgumentException("photo de profil vide");
                        android.graphics.Bitmap srcBmp = android.graphics.BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                        if (srcBmp == null) throw new IllegalArgumentException("decodage bitmap impossible");
                        int sw = srcBmp.getWidth();
                        int sh = srcBmp.getHeight();
                        int maxSide = Math.max(sw, sh);
                        android.graphics.Bitmap outBmp = srcBmp;
                        if (maxSide > 480) {
                            float sc = 480f / (float) maxSide;
                            int nw = Math.max(1, Math.round(sw * sc));
                            int nh = Math.max(1, Math.round(sh * sc));
                            outBmp = android.graphics.Bitmap.createScaledBitmap(srcBmp, nw, nh, true);
                            if (outBmp != srcBmp) srcBmp.recycle();
                        }
                        java.io.ByteArrayOutputStream jpegRef = new java.io.ByteArrayOutputStream();
                        outBmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 90, jpegRef);
                        outBmp.recycle();
                        referenceBytes = jpegRef.toByteArray();
                        if (referenceBytes.length < 100) referenceBytes = null;
                    } catch (Exception e) {
                        referenceBytes = null;
                    }
                }
                // Retouche sans image à retoucher : FLUX inventait un portrait au hasard à partir de la consigne
                if (promptSafe.contains("[[edit]]") && referenceBytes == null) {
                    HTTP_JOBS.put(id, "error:{\"error\":\"image à retoucher illisible\"}");
                    return;
                }
                final byte[] faceBytes = (referenceBytes != null && faceRaw.length() > 500 && faceRaw.length() <= 1500000) ? cfRefJpeg(faceRaw) : null;
                String lastErr = "http 400";
                StringBuilder errSummary = new StringBuilder();
                for (int mi = 0; mi < models.length; mi++) {
                    String mdl = models[mi];
                    if (mdl == null || mdl.isEmpty() || isRetiredCloudflareModel(mdl)) continue;
                    // Éviter doublons dans la liste
                    boolean dup = false;
                    for (int j = 0; j < mi; j++) if (mdl.equals(models[j])) { dup = true; break; }
                    if (dup) continue;
                    final String lowerMdl = mdl.toLowerCase(java.util.Locale.ROOT);
                    final boolean isFlux2 = lowerMdl.contains("flux-2");
                    final boolean isFlux2Dev = lowerMdl.contains("flux-2-dev");
                    final boolean isFlux1 = lowerMdl.contains("flux-1") || (lowerMdl.contains("flux") && !isFlux2);
                    final boolean isPhoenix = lowerMdl.contains("phoenix");
                    final boolean isLucid = lowerMdl.contains("lucid-origin");
                    // Seuls les FLUX.2 reçoivent l'image : les autres rendaient un inconnu en portrait
                    if (!isFlux2 && promptSafe.contains("[[edit]]")) continue;
                    HttpURLConnection conn = null;
                    File tmp = null;
                    try {
                        String mdlPath = mdl.trim().replace(" ", "%20");
                        String urlStr = "https://api.cloudflare.com/client/v4/accounts/" + acc + "/ai/run/" + mdlPath;
                        URL u = new URL(urlStr);
                        conn = (HttpURLConnection) u.openConnection();
                        conn.setConnectTimeout(45000);
                        conn.setReadTimeout(180000);
                        conn.setRequestMethod("POST");
                        conn.setDoOutput(true);
                        conn.setRequestProperty("Authorization", "Bearer " + tok);
                        conn.setRequestProperty("User-Agent", "LeaStudio/3.2 (Android)");
                        conn.setRequestProperty("Connection", "close");
                        int seed = (int) ((System.nanoTime() ^ System.currentTimeMillis() ^ (long) (Math.random() * 1e12)) & 0x7fffffff);
                        // [[wide]] : duo, image en paysage pour que les deux tiennent côte à côte
                        final boolean cfWide = promptSafe.contains("[[wide]]");
                        final boolean editMode = promptSafe.contains("[[edit]]");
                        String promptClean = promptSafe.replace("[[wide]]", "").replace("[[edit]]", "").replaceAll("\\[\\[cf_strength:[0-9.]+\\]\\]\\s*", "").trim();
                        if (isFlux2) {
                            // [[edit]] : input_image_0 est une vraie photo à retoucher (pas une toile de mise en page)
                            String p2 = editMode ? promptClean : faceBytes != null
                                ? "input_image_1 is a close-up of HER FACE: the woman must have exactly this face, hair colour and skin tone. input_image_0 is only a rough layout: the blurred grey shape shows where and how big her body is, it is NOT her clothing and NOT a grey garment. " + promptClean
                                : promptClean;
                            String flux2Prompt = p2.length() > 1600 ? p2.substring(0, 1600) : p2;
                            String boundary = "----LeaStudioCF" + id + "_" + mi;
                            conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary);
                            ByteArrayOutputStream multipart = new ByteArrayOutputStream();
                            writeMultipartField(multipart, boundary, "prompt", flux2Prompt);
                            // Portrait 2:3 pour le téléphone (duos compris, plus de paysage)
                            writeMultipartField(multipart, boundary, "width", "768");
                            writeMultipartField(multipart, boundary, "height", "1152");
                            if (isFlux2Dev) {
                                // flux-2-dev accepte steps, guidance et seed ; flux-2-klein-* les rejette en 400
                                writeMultipartField(multipart, boundary, "steps", "25");
                                writeMultipartField(multipart, boundary, "guidance", "4.5");
                                writeMultipartField(multipart, boundary, "seed", String.valueOf(seed));
                            }
                            if (referenceBytes != null) {
                                // Schema FLUX.2 : input_image_0 (< 512px) sans champ non supporte (pas de strength)
                                writeMultipartFile(multipart, boundary, "input_image_0", "profile-reference.jpg", referenceBytes);
                                if (faceBytes != null) writeMultipartFile(multipart, boundary, "input_image_1", "face-reference.jpg", faceBytes);
                            }
                            multipart.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
                            byte[] body = multipart.toByteArray();
                            conn.setFixedLengthStreamingMode(body.length);
                            OutputStream os = conn.getOutputStream();
                            os.write(body);
                            os.flush();
                            os.close();
                        } else {
                            String jsonPrompt = promptClean.length() > 1200 ? promptClean.substring(0, 1200) : promptClean;
                            conn.setRequestProperty("Content-Type", "application/json");
                            org.json.JSONObject payload = new org.json.JSONObject();
                            payload.put("prompt", jsonPrompt);
                            if (isFlux1) {
                                // flux-1-schnell rejette seed / width / height (HTTP 400 Additional properties)
                                payload.put("steps", 6);
                            } else if (isPhoenix) {
                                payload.put("width", 768);
                                payload.put("height", 1152);
                                payload.put("num_steps", 25);
                                payload.put("guidance", 4);
                                payload.put("seed", seed);
                            } else if (isLucid) {
                                payload.put("width", 768);
                                payload.put("height", 1152);
                                payload.put("num_steps", 25);
                                payload.put("guidance", 4.5);
                                payload.put("seed", seed);
                            }
                            byte[] body = payload.toString().getBytes(StandardCharsets.UTF_8);
                            conn.setFixedLengthStreamingMode(body.length);
                            OutputStream os = conn.getOutputStream();
                            os.write(body);
                            os.flush();
                            os.close();
                        }
                        int code = conn.getResponseCode();
                        String contentType = conn.getContentType();
                        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                        if (in == null) {
                            lastErr = "http " + code + " empty (" + mdl + ")";
                            continue;
                        }
                        tmp = new File(ctx.getCacheDir(), "cf_" + System.currentTimeMillis() + ".json");
                        FileOutputStream fos = new FileOutputStream(tmp);
                        byte[] buf = new byte[65536];
                        int n;
                        while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
                        fos.close();
                        in.close();
                        byte[] bytes = new byte[(int) Math.min(tmp.length(), 22L * 1024 * 1024)];
                        FileInputStream fis = new FileInputStream(tmp);
                        int read = 0;
                        while (read < bytes.length) {
                            int count = fis.read(bytes, read, bytes.length - read);
                            if (count < 0) break;
                            read += count;
                        }
                        fis.close();
                        if (code < 400 && contentType != null
                                && contentType.toLowerCase(java.util.Locale.ROOT).startsWith("image/")) {
                            // Cloudflare Workers AI renvoie le PNG directement, pas un objet JSON/base64.
                            android.graphics.Bitmap bitmap = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, read);
                            if (bitmap != null) {
                                java.io.ByteArrayOutputStream jpeg = new java.io.ByteArrayOutputStream();
                                boolean compressed;
                                try {
                                    compressed = bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, jpeg);
                                } finally {
                                    bitmap.recycle();
                                }
                                if (compressed && jpeg.size() > 100) {
                                    String imageB64 = android.util.Base64.encodeToString(jpeg.toByteArray(), android.util.Base64.NO_WRAP);
                                    String key = saveGalleryImage(cid, "data:image/jpeg;base64," + imageB64);
                                    if (key != null && key.startsWith("gallery:")) {
                                        HTTP_JOBS.put(id, "done:{\"galleryKey\":\"" + key + "\",\"success\":true,\"model\":\"" + mdl.replace("\"", "") + "\"" + cfNote(key, mdl, errSummary) + "}");
                                        return;
                                    }
                                    lastErr = "échec sauvegarde galerie [" + mdl + "]";
                                } else {
                                    lastErr = "échec conversion de l'image [" + mdl + "]";
                                }
                            } else {
                                lastErr = "image binaire illisible [" + mdl + "]";
                            }
                            continue;
                        }
                        String resp = new String(bytes, 0, Math.max(0, read), StandardCharsets.UTF_8);
                        if (code >= 400) {
                            String shortMdl = mdl.replaceFirst("^@cf/[^/]+/", "");
                            String cfDetail = parseCloudflareErrorMessage(resp);
                            lastErr = shortMdl + " HTTP " + code + ": " + cfDetail;
                            if (errSummary.length() < 420) {
                                if (errSummary.length() > 0) errSummary.append(" | ");
                                errSummary.append(lastErr);
                            }
                            String lowerDetail = cfDetail.toLowerCase(java.util.Locale.ROOT);
                            // Erreurs propres au compte, quota, filtre ou panne serveur : changer de modèle
                            // avec le même compte ne peut pas les résoudre. Le pipeline pourra alors essayer
                            // un autre compte (si quota/auth) ou basculer vers AI Horde.
                            if (code == 401 || code == 403 || code == 429 || code >= 500
                                    || lowerDetail.contains("3030") || lowerDetail.contains("flagged")
                                    || lowerDetail.contains("choose another prompt")
                                    || lowerDetail.contains("rate limit") || lowerDetail.contains("quota")) {
                                HTTP_JOBS.put(id, "error:{\"error\":" + JSONObject.quote(lastErr) + "}");
                                return;
                            }
                            // Les erreurs de modèle / paramètres (400, 404, modèle retiré) peuvent
                            // être résolues en essayant le modèle suivant.
                            continue;
                        }
                        // Chercher base64 image dans result.image ou image
                        String b64 = extractImageB64(resp);
                        if (b64 == null || b64.length() < 500) {
                            lastErr = "pas d'image dans réponse [" + mdl + "]";
                            continue;
                        }
                        String key = saveGalleryImage(cid, "data:image/jpeg;base64," + b64);
                        if (key == null || !key.startsWith("gallery:")) {
                            lastErr = "échec sauvegarde galerie";
                            continue;
                        }
                        HTTP_JOBS.put(id, "done:{\"galleryKey\":\"" + key + "\",\"success\":true,\"model\":\"" + mdl.replace("\"", "") + "\"" + cfNote(key, mdl, errSummary) + "}");
                        return;
                    } catch (Exception e) {
                        lastErr = e.getClass().getSimpleName() + ": " + String.valueOf(e.getMessage());
                        if (lastErr.length() > 180) lastErr = lastErr.substring(0, 180);
                        // Timeout / erreur réseau : ne pas relancer immédiatement le même prompt
                        // sur 5 autres modèles. Cela doublonnait les requêtes et ajoutait jusqu'à
                        // plusieurs minutes avant le repli gratuit AI Horde.
                        if (e instanceof java.io.IOException || e instanceof java.net.SocketTimeoutException) {
                            HTTP_JOBS.put(id, "error:{\"error\":" + JSONObject.quote(lastErr) + "}");
                            return;
                        }
                    } finally {
                        if (tmp != null) try { tmp.delete(); } catch (Exception ignored) {}
                        if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
                    }
                }
                String finalErr = errSummary.length() > 0 ? errSummary.toString() : lastErr;
                if (finalErr.length() > 440) finalErr = finalErr.substring(0, 440);
                HTTP_JOBS.put(id, "error:{\"error\":" + JSONObject.quote(finalErr) + "}");
            }
        });
        return id;
    }

    private static final String[] HORDE_HOSTS = new String[] {
        "https://aihorde.net",
        "https://stablehorde.net"
    };

    private static final class HordeHttpException extends java.io.IOException {
        final int statusCode;
        HordeHttpException(int statusCode, String message) {
            super(message);
            this.statusCode = statusCode;
        }
    }

    private long hordeRetryDelayMillis(HttpURLConnection conn, int attempt) {
        String retryAfter = conn == null ? null : conn.getHeaderField("Retry-After");
        if (retryAfter != null) {
            try {
                long seconds = Long.parseLong(retryAfter.trim());
                return Math.max(1000L, Math.min(120000L, seconds * 1000L));
            } catch (NumberFormatException ignored) {}
        }
        return Math.min(60000L, 5000L * (1L << attempt));
    }

    private String hordeRequest(String method, String path, String body, String apiKey) throws Exception {
        Exception last = null;
        for (String host : HORDE_HOSTS) {
            for (int attempt = 0; attempt < 3; attempt++) {
                HttpURLConnection conn = null;
                try {
                    conn = (HttpURLConnection) new URL(host + path).openConnection();
                    conn.setConnectTimeout(25000);
                    conn.setReadTimeout(90000);
                    conn.setRequestMethod(method);
                    conn.setRequestProperty("apikey", apiKey);
                    conn.setRequestProperty("Client-Agent", "LeaStudio:1.1.0:android");
                    conn.setRequestProperty("Accept", "application/json");
                    conn.setRequestProperty("Connection", "close");
                    if (body != null) {
                        conn.setDoOutput(true);
                        conn.setRequestProperty("Content-Type", "application/json");
                        byte[] request = body.getBytes(StandardCharsets.UTF_8);
                        conn.setFixedLengthStreamingMode(request.length);
                        try (OutputStream out = conn.getOutputStream()) {
                            out.write(request);
                        }
                    }
                    int code = conn.getResponseCode();
                    InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
                    java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                    if (in != null) {
                        try (InputStream responseStream = in) {
                            byte[] buffer = new byte[16384];
                            int n;
                            while ((n = responseStream.read(buffer)) > 0) {
                                if (bytes.size() + n > 24 * 1024 * 1024) throw new java.io.IOException("Réponse AI Horde trop volumineuse");
                                bytes.write(buffer, 0, n);
                            }
                        }
                    }
                    String response = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                    if (code == 429) {
                        if (attempt >= 2) {
                            throw new HordeHttpException(429, "AI Horde HTTP 429 après 3 tentatives: "
                                + response.substring(0, Math.min(300, response.length())));
                        }
                        long delay = Math.max(hordeRetryDelayMillis(conn, attempt), 8000L * (attempt + 1));
                        conn.disconnect();
                        conn = null;
                        Thread.sleep(delay);
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new HordeHttpException(code, "AI Horde HTTP " + code + ": " + response.substring(0, Math.min(400, response.length())));
                    }
                    return response;
                } catch (HordeHttpException e) {
                    if (e.statusCode == 429 || e.statusCode < 500) throw e;
                    last = e;
                    break;
                } catch (java.net.UnknownHostException e) {
                    String failedHost = host.substring(host.indexOf("://") + 3);
                    last = new java.io.IOException("DNS: impossible de joindre " + failedHost + ". Vérifie Wi‑Fi / données mobiles ou le DNS privé.");
                    break; // aucun POST n'a atteint le serveur; passe directement à l'hôte de secours
                } catch (Exception e) {
                    last = e;
                    // ne pas abandonner toute la boucle d'hôtes sur une erreur réseau ponctuelle
                } finally {
                    if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
                }
            }
        }
        throw last != null ? last : new java.io.IOException("AI Horde inaccessible (aihorde.net). Vérifie la connexion réseau.");
    }

    /** Dernière raison d'échec Cloudflare (lisible depuis l'appli : Réglages › Tester mes clés). */
    static volatile String LAST_CF_ERROR = "";
    @JavascriptInterface public String lastCloudflareError() { return LAST_CF_ERROR; }

    private static volatile String HORDE_NAMES_CACHE = "";
    private static volatile long HORDE_NAMES_AT = 0;
    /**
     * Modèles de la liste que le réseau AI Horde connaît, TOUS envoyés dans la même demande : la première machine libre
     * qui en sert un la prend. L'attente annoncée par modèle ne sert plus à en écarter : elle est trompeuse (les mêmes
     * machines servent plusieurs modèles) et la machine la plus rapide du réseau change de modèle toutes les quelques
     * minutes selon les demandes en file. Le filtre « moins de 2 min 30 » vidait la liste HD aux heures chargées et
     * renvoyait l'image vers les modèles SD 1.5, servis par une seule petite carte (plus d'une heure de travail devant elle).
     */
    private JSONArray hordeKnownModels(String[] wanted, String apiKey) throws Exception {
        long now = System.currentTimeMillis();
        String names = HORDE_NAMES_CACHE;
        if (names.isEmpty() || now - HORDE_NAMES_AT > 10 * 60 * 1000L) {
            JSONArray all = new JSONArray(hordeRequest("GET", "/api/v2/status/models?type=image", null, apiKey));
            JSONArray n = new JSONArray();
            for (int i = 0; i < all.length(); i++) { JSONObject m = all.optJSONObject(i); if (m != null) n.put(m.optString("name", "")); }
            names = n.toString();
            HORDE_NAMES_CACHE = names; HORDE_NAMES_AT = now;
        }
        JSONArray known = new JSONArray(names), out = new JSONArray();
        for (String w : wanted) for (int i = 0; i < known.length(); i++) if (w.equalsIgnoreCase(known.optString(i))) { out.put(known.optString(i)); break; }
        return out;
    }

    /** Modèles manga : seulement la famille Illustrious / NoobAI (mêmes tags, mêmes négatifs). Animagine XL ignorait la scène
     *  et rendait un visage au style trop juvénile ; les modèles Pony ne lisent pas ces prompts. */
    static final String[] HORDE_ANIME = { "WAI-NSFW-illustrious-SDXL", "Nova Anime XL", "Hassaku XL", "Nova Flat XL", "HolyMix ILXL",
        "Rag Illustrious Mix", "NTR MIX IL-Noob XL", "KaynegIllustriousXL", "noobEvo" };
    /** Modèles photo SDXL (1024 px) qui lisent des phrases normales. */
    static final String[] HORDE_XL = { "Juggernaut XL", "AlbedoBase XL (SDXL)", "ICBINP XL", "AlbedoBase XL 3.1", "SDXL 1.0",
        "NatViS", "Ultraspice", "ZavyChromaXL" };

    /** Heure limite de TOUTE l'image (1re passe, visage…), héritée par les fils lancés pour un duo. Avant, chaque passe avait
     *  son propre délai et repartait en bout de file : 15 + 8 + 20 + 20 + 9 + 20 min, soit plus d'une heure et demie. */
    private static final InheritableThreadLocal<Long> HORDE_UNTIL = new InheritableThreadLocal<>();
    /** Solution de secours (Cloudflare, images habillées) essayée UNE fois après 12 min d'attente, sans annuler la demande AI
     *  Horde : si elle échoue (clé refusée, quota), on n'a pas perdu sa place et l'attente continue. */
    private static final ThreadLocal<java.util.concurrent.Callable<String>> HORDE_PLAN_B = new ThreadLocal<>();
    private static final class HordePlanB extends java.io.IOException {
        final String key;
        HordePlanB(String key) { super("Image faite par Cloudflare."); this.key = key; }
    }
    private static long hordeLeft() { Long u = HORDE_UNTIL.get(); return u == null ? Long.MAX_VALUE : u - System.currentTimeMillis(); }

    private JSONArray hordePhotoModels(String apiKey) throws Exception {
        long now = System.currentTimeMillis();
        String cached = HORDE_PHOTO_MODELS_CACHE;
        if (!cached.isEmpty() && now - HORDE_PHOTO_MODELS_CACHED_AT < 90 * 1000L) {
            return new JSONArray(cached);
        }
        synchronized (LeaBridge.class) {
            now = System.currentTimeMillis();
            cached = HORDE_PHOTO_MODELS_CACHE;
            if (!cached.isEmpty() && now - HORDE_PHOTO_MODELS_CACHED_AT < 90 * 1000L) {
                return new JSONArray(cached);
            }
            JSONArray available = new JSONArray(hordeRequest("GET", "/api/v2/status/models", null, apiKey));
            // Uniquement des modèles SD 1.5 photoréalistes (512×768). Pas de Dreamshaper / Deliberate
            // (rendus illustration / 3D) ni de modèles XL (prévus pour 1024 px).
            String[] preferred = new String[] {
                "ICBINP - I Can't Believe It's Not Photography", "Realistic Vision", "Photon",
                "AbsoluteReality", "Analog Madness", "Edge Of Realism", "URPM", "Woop-Woop Photo",
                // Autres modèles photo SD 1.5 souvent servis par un worker libre (file vide)
                "Zeipher Female Model", "Analog Diffusion"
            };
            java.util.List<Object[]> found = new java.util.ArrayList<>();
            for (int pi = 0; pi < preferred.length; pi++) {
                String wanted = preferred[pi];
                for (int i = 0; i < available.length(); i++) {
                    JSONObject model = available.optJSONObject(i);
                    if (model == null || model.optInt("count", 0) <= 0) continue;
                    if (!"image".equalsIgnoreCase(model.optString("type", ""))) continue;
                    String name = model.optString("name", "").trim();
                    if (wanted.equalsIgnoreCase(name) && !name.toLowerCase().contains("inpainting")) {
                        found.add(new Object[] { name, model.optInt("eta", 900), model.optInt("count", 0), pi });
                        break;
                    }
                }
            }
            // ETA la plus courte d'abord, puis nombre de workers et ordre de préférence
            java.util.Collections.sort(found, new java.util.Comparator<Object[]>() {
                @Override public int compare(Object[] a, Object[] b) {
                    // tranches de 45 s : à file comparable, le meilleur modèle d'abord ; file courte toujours devant
                    int eta = Integer.compare((Integer) a[1] / 45, (Integer) b[1] / 45);
                    if (eta != 0) return eta;
                    int pref0 = Integer.compare((Integer) a[3], (Integer) b[3]);
                    if (pref0 != 0) return pref0;
                    int workers = Integer.compare((Integer) b[2], (Integer) a[2]);
                    return workers != 0 ? workers : Integer.compare((Integer) a[3], (Integer) b[3]);
                }
            });
            JSONArray selected = new JSONArray();
            for (Object[] f : found) selected.put((String) f[0]);
            if (selected.length() == 0) {
                // Dernier recours : modèle généraliste plutôt qu'aucune image
                for (int i = 0; i < available.length(); i++) {
                    JSONObject model = available.optJSONObject(i);
                    if (model != null && "Deliberate".equalsIgnoreCase(model.optString("name", "")) && model.optInt("count", 0) > 0) selected.put("Deliberate");
                }
            }
            if (selected.length() == 0) {
                throw new java.io.IOException(
                    "Aucun modèle photo AI Horde recommandé n’a de worker actif. Réessaie plus tard."
                );
            }
            HORDE_PHOTO_MODELS_CACHE = selected.toString();
            HORDE_PHOTO_MODELS_CACHED_AT = now;
            return new JSONArray(HORDE_PHOTO_MODELS_CACHE);
        }
    }

    private byte[] hordeDownloadImage(String imageUrl) throws Exception {
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(imageUrl).openConnection();
            conn.setConnectTimeout(30000);
            conn.setReadTimeout(60000);
            conn.setRequestProperty("User-Agent", "LeaStudio/1.0.0");
            InputStream in = conn.getInputStream();
            java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int n;
            while ((n = in.read(buffer)) > 0) {
                if (bytes.size() + n > 20 * 1024 * 1024) throw new java.io.IOException("Image AI Horde trop volumineuse");
                bytes.write(buffer, 0, n);
            }
            in.close();
            return bytes.toByteArray();
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @JavascriptInterface
    public String hordeImageStart(final String prompt, final String charId, final String referenceImageB64, final String apiKey) {
        return hordeImageStartWithStrength(prompt, charId, referenceImageB64, apiKey, "");
    }

    @JavascriptInterface
    public String hordeImageStartWithStrength(final String prompt, final String charId, final String referenceImageB64, final String apiKey, final String strengthRaw) {
        final String id = "horde" + HTTP_SEQ.getAndIncrement();
        HTTP_JOBS.put(id, "pending");
        final String cid = (charId == null || charId.isEmpty()) ? "lea" : charId;
        final String rawPrompt = prompt == null ? "" : prompt.trim();
        final String promptSafe = rawPrompt.substring(0, Math.min(rawPrompt.length(), 2400));
        final String reference = referenceImageB64 == null ? "" : referenceImageB64.trim();
        // Mode anonyme autorisé (clé vide → 0000000000). Une vraie clé reste prioritaire si fournie.
        final String hordeKeyRaw = apiKey == null ? "" : apiKey.trim();
        final String hordeKey = (hordeKeyRaw.isEmpty() || "0000000000".equals(hordeKeyRaw))
            ? "0000000000"
            : hordeKeyRaw;
        final boolean registered = !"0000000000".equals(hordeKey);
        double strengthParsed = -1;
        try {
            if (strengthRaw != null && strengthRaw.trim().length() > 0)
                strengthParsed = Double.parseDouble(strengthRaw.trim().replace(",", "."));
        } catch (Exception ignored) {}
        final double strengthOverride = strengthParsed;
        GenService.begin(ctx, "");
        HTTP_POOL.execute(new Runnable() {
            @Override public void run() {
                try {
                    String key = hordeGenerateBlocking(promptSafe, charId, cid, reference, hordeKey, registered, strengthOverride,
                        (queue, wait) -> {
                            HTTP_JOBS.put(id, "pending:queue=" + queue + ",wait=" + wait + "s");
                            GenService.progress(ctx, queue, wait);
                        });
                    HTTP_JOBS.put(id, "done:{\"galleryKey\":" + JSONObject.quote(key) + ",\"success\":true,\"provider\":\"AI Horde\"}");
                } catch (Exception e) {
                    String message = String.valueOf(e.getMessage());
                    HTTP_JOBS.put(id, "error:{\"error\":" + JSONObject.quote(message.length() > 280 ? message.substring(0, 280) : message) + "}");
                } finally {
                    GenService.end(ctx);
                }
            }
        });
        return id;
    }

    // ---------- Génération en arrière-plan (file série + service au premier plan) ----------

    // Quatre images attendent en même temps avec une clé AI Horde (deux en anonyme) : la priorité monte avec l'attente, une
    // image qui patiente dans le téléphone au lieu d'être envoyée perd ce temps-là
    private static final ExecutorService GEN_QUEUE = Executors.newFixedThreadPool(4);
    private static final java.util.concurrent.Semaphore GEN_ANON = new java.util.concurrent.Semaphore(2, true);
    private static final java.util.Set<String> GEN_QUEUED = ConcurrentHashMap.newKeySet();
    private static final java.util.Set<String> GEN_CANCELLED = ConcurrentHashMap.newKeySet();
    private static final Object INBOX_LOCK = new Object();
    private static volatile String PENDING_OPEN = "";

    /** Retire de la file les générations pas encore commencées. Renvoie leur nombre. */
    static int cancelQueuedJobs() {
        int n = 0;
        for (String id : GEN_QUEUED) { if (GEN_CANCELLED.add(id)) n++; }
        return n;
    }

    @JavascriptInterface
    public int hordePipelineCancelQueued() { return cancelQueuedJobs(); }

    /** Nombre de générations en file ou en cours (service). */
    @JavascriptInterface
    public int hordePipelineActive() { return GenService.active(); }

    /**
     * Génération complète côté Java (passe 1 + visage fidèle + passe 2) : continue écran verrouillé
     * ou appli en arrière-plan. spec = {charId,label,kind,prompt,ref,apiKey,strength,faceFix,cover,prompt2,strength2}.
     */
    @JavascriptInterface
    public String hordePipelineStart(String specJson) {
        final String id = "hpipe" + HTTP_SEQ.getAndIncrement();
        final JSONObject spec;
        try { spec = new JSONObject(specJson == null ? "{}" : specJson); }
        catch (Exception e) { return ""; }
        final String charId = spec.optString("charId", "lea").isEmpty() ? "lea" : spec.optString("charId", "lea");
        final String label = spec.optString("label", "");
        final String kind = spec.optString("kind", "profile");
        final String rawPrompt = spec.optString("prompt", "").trim();
        final String prompt1 = rawPrompt.substring(0, Math.min(rawPrompt.length(), 2400));
        final String rawPrompt2 = spec.optString("prompt2", "").trim();
        final String prompt2 = rawPrompt2.substring(0, Math.min(rawPrompt2.length(), 2400));
        final String ref = spec.optString("ref", "").trim();
        final String cover = spec.optString("cover", "");
        final boolean faceFix = spec.optBoolean("faceFix", false) && cover.length() > 100 && prompt2.length() > 3;
        final double strength1 = spec.optDouble("strength", -1);
        final double strength2 = spec.optDouble("strength2", 0.32);
        final boolean faceDetail = spec.optBoolean("faceDetail", false);
        final String keyRaw = spec.optString("apiKey", "").trim();
        final String hordeKey = (keyRaw.isEmpty() || "0000000000".equals(keyRaw)) ? "0000000000" : keyRaw;
        final boolean registered = !"0000000000".equals(hordeKey);
        final JSONObject cfFallback = spec.optJSONObject("cf");
        final String meta = spec.optString("meta", "");
        final String baseKey = spec.optString("baseKey", ""); // retouche du visage d'une image existante
        final String controlMap = spec.optString("control", ""); // squelette OpenPose de la pose choisie
        final boolean upscale = spec.optBoolean("upscale", false); // « Améliorer » : image ×2 plus nette
        final boolean cfFirst = spec.optBoolean("cfFirst", false); // Cloudflare (FLUX) d'abord, AI Horde en secours
        final boolean hd = spec.optBoolean("hd", false); // AI Horde HD : modèles SDXL
        final boolean faceXl = spec.optBoolean("faceXl", hd); // visage en gros plan : SDXL aussi pour une image de la galerie
        final boolean anime = spec.optBoolean("anime", false); // illustration manga (récompense de niveau) : modèles anime SDXL, sans visage de référence
        final boolean animeNsfw = spec.optBoolean("nsfw", true); // classification réelle de la scène manga (compatibilité : true par défaut)
        HTTP_JOBS.put(id, "pending:queued");
        GEN_QUEUED.add(id);
        GenService.begin(ctx, label);
        GEN_QUEUE.execute(new Runnable() {
            @Override public void run() {
                String key = null;
                boolean anonHeld = false;
                try {
                    if (!registered) { GEN_ANON.acquireUninterruptibly(); anonHeld = true; }
                    GEN_QUEUED.remove(id);
                    if (GEN_CANCELLED.remove(id)) throw new java.io.IOException("Retirée de la file.");
                    GenService.current(ctx, label);
                    // Une seule horloge pour toute l'image : AI Horde supprime de lui-même une demande que personne n'a prise en 20 min
                    final long t0 = System.currentTimeMillis();
                    HORDE_UNTIL.set(t0 + 22 * 60 * 1000L);
                    final String[] planBWhy = { null };
                    final boolean cfReady = cfFallback != null && !cfFallback.optString("token").isEmpty() && !baseKey.startsWith("gallery:");
                    if (cfReady && !cfFirst && !(anime && animeNsfw)) HORDE_PLAN_B.set(() -> {
                        GenService.status(ctx, "AI Horde est long, j'essaie Cloudflare…");
                        try { return cloudflareBlocking(cfFallback, charId); }
                        catch (Exception cfErr) { planBWhy[0] = String.valueOf(cfErr.getMessage()); return null; }
                    });
                    HordeProgress prog = (queue, wait) -> {
                        HTTP_JOBS.put(id, "pending:queue=" + queue + ",wait=" + wait + "s");
                        GenService.progress(ctx, queue, wait);
                    };
                    String provider = "AI Horde";
                    final int[] duoDone = { 0 };
                    final boolean[] duoTried = { false };
                    // Moteur Cloudflare choisi : FLUX (visage et corps d'après la photo de référence),
                    // AI Horde seulement si Cloudflare échoue (quota, réseau…)
                    if (anime) {
                        provider = "AI Horde · manga";
                        // Duo, méthode « retouche par moitié » (celle des guides SDXL quand le découpage régional
                        // n'existe pas) : 1) la scène des deux femmes en une fois — décor, poses, vue subjective
                        // corrects ; 2) en parallèle, chaque moitié de l'image est agrandie et redessinée (img2img)
                        // avec la fiche d'UNE seule femme : cheveux, peau, poitrine, âge reviennent à la bonne
                        // personne ; 3) les deux moitiés sont recollées sur l'image, bords fondus.
                        final JSONArray parts = spec.optJSONArray("parts");
                        if (parts != null && parts.length() == 2) {
                            duoDone[0] = 0; duoTried[0] = true;
                            String base = null;
                            final String[] keys = new String[2];
                            final Exception[] errs = new Exception[2];
                            try {
                                GenService.status(ctx, "Manga duo : la scène…");
                                base = hordeAnimeBlocking("[[anime]] [[xl]] [[nsfw:" + animeNsfw + "]] " + prompt1, charId, charId, "", hordeKey, registered, 1.0, prog);
                                final String baseImg = loadGalleryImage(base);
                                final String[] crops = { duoHalfCrop(baseImg, 0), duoHalfCrop(baseImg, 1) };
                                if (crops[0] == null || crops[1] == null) throw new java.io.IOException("Découpage impossible.");
                                final double den = Math.max(0.4, Math.min(0.8, spec.optDouble("partsDenoise", 0.75)));
                                GenService.status(ctx, "Manga duo : chaque femme d'après sa fiche…");
                                Thread[] th = new Thread[2];
                                for (int p = 0; p < 2; p++) {
                                    final int pi = p;
                                    final HordeProgress pp = pi == 0 ? prog : (q, w) -> {};
                                    th[p] = new Thread(() -> {
                                        try {
                                            keys[pi] = hordeAnimeBlocking("[[anime]] [[xl]] [[nsfw:" + animeNsfw + "]] " + parts.optString(pi), charId + (pi == 0 ? "_pa" : "_pb"), charId, crops[pi], hordeKey, registered, den, pp);
                                        } catch (Exception e) { errs[pi] = e; }
                                    });
                                    th[p].start();
                                }
                                for (Thread t : th) t.join();
                                // Ne pas relancer séquentiellement une moitié en échec : cela pouvait ajouter
                                // 12 à 25 minutes après les deux passes parallèles. La moitié concernée conserve
                                // simplement le rendu de la scène initiale ; l'autre retouche réussie est gardée.
                                for (int p = 0; p < 2; p++) {
                                    if (errs[p] == null) continue;
                                    String em = String.valueOf(errs[p].getMessage());
                                    if (em.startsWith("Retirée") || em.startsWith(HORDE_AGE_RULE) || em.contains("csam")) throw errs[p];
                                }
                                duoDone[0] = (errs[0] == null ? 1 : 0) + (errs[1] == null ? 1 : 0);
                                String l = errs[0] == null ? loadGalleryImage(keys[0]) : null;
                                String r = errs[1] == null ? loadGalleryImage(keys[1]) : null;
                                rejected[0] = 0;
                                String merged = (l != null || r != null) ? duoHalfPaste(baseImg, l, r) : null;
                                duoDone[0] = Math.max(0, duoDone[0] - rejected[0]);
                                if (merged != null) {
                                    String saved = saveGalleryImage(charId, merged);
                                    if (saved.startsWith("gallery:")) { key = saved; deleteGalleryImage(base); base = null; }
                                }
                                if (key == null) { key = base; base = null; } // retouche ratée : la scène telle quelle
                            } catch (Exception partErr) {
                                String m = String.valueOf(partErr.getMessage());
                                if (m.startsWith("Retirée") || m.startsWith(HORDE_AGE_RULE) || m.contains("csam")) throw partErr;
                                if (base != null && base.startsWith("gallery:")) { key = base; base = null; }
                            } finally {
                                for (String k : keys) try { if (k != null && k.startsWith("gallery:")) deleteGalleryImage(k); } catch (Exception ignored) {}
                            }
                        }
                        if (key == null || !key.startsWith("gallery:")) {
                            GenService.status(ctx, "Illustration manga (AI Horde)…");
                            try {
                                key = hordeAnimeBlocking("[[anime]] [[xl]] [[nsfw:" + animeNsfw + "]] " + prompt1, charId, charId, "", hordeKey, registered, 1.0, prog);
                            } catch (Exception animeErr) {
                                String am = String.valueOf(animeErr.getMessage()).toLowerCase();
                                if (animeErr instanceof HordePlanB) key = ((HordePlanB) animeErr).key;
                                // Repli seulement pour une scène habillée, jamais après un refus, une censure ou un retrait
                                else if (animeNsfw || !cfReady || planBWhy[0] != null || hordeStop(animeErr) || am.contains("csam") || am.contains("censur"))
                                    throw planBWhy[0] == null ? animeErr : new java.io.IOException(animeErr.getMessage() + " | Cloudflare : " + planBWhy[0]);
                                else { GenService.status(ctx, "AI Horde indisponible → manga via Cloudflare…"); key = cloudflareBlocking(cfFallback, charId); }
                                provider = "Cloudflare · manga";
                            }
                        }
                    }
                    String cfFirstWhy = ""; // refus ou panne de Cloudflare au 1er passage : la même demande n'est pas renvoyée après AI Horde
                    if (!anime && cfFirst && !baseKey.startsWith("gallery:") && cfFallback != null && !cfFallback.optString("token").isEmpty()) {
                        try {
                            GenService.status(ctx, "Cloudflare (FLUX)…");
                            key = cloudflareBlocking(cfFallback, charId);
                            if (key != null && key.startsWith("gallery:")) provider = "Cloudflare";
                            else key = null;
                        } catch (Exception cfFirstErr) {
                            key = null;
                            // Raison affichée (quota épuisé sur toutes les clés, compte refusé…) au lieu d'un repli muet
                            String why = String.valueOf(cfFirstErr.getMessage());
                            cfFirstWhy = why;
                            if (why.length() > 90) why = why.substring(0, 90);
                            LAST_CF_ERROR = why;
                            GenService.status(ctx, "Cloudflare : " + why + " → AI Horde…");
                        }
                    }
                    if (!anime && !"Cloudflare".equals(provider)) try {
                        if (baseKey.startsWith("gallery:")) {
                            // Pas de 1re passe : on repart d'une copie de l'image choisie
                            if (upscale) {
                                GenService.status(ctx, "Amélioration (×2)…");
                                key = hordeGenerateBlocking("[[upscale]] " + prompt1, charId, charId, loadGalleryImage(baseKey), hordeKey, registered, 0.2, prog);
                            } else key = saveGalleryImage(charId, loadGalleryImage(baseKey));
                            if (key == null || !key.startsWith("gallery:")) throw new java.io.IOException("Image introuvable.");
                        } else {
                            key = null;
                            if (hd) {
                                // HD (SDXL 832×1216) : rendu bien plus proche de FLUX ; la pose suit le texte.
                                // En cas d'échec (kudos, file), on repasse sur la version SD 1.5 avec pose guidée.
                                try {
                                    GenService.status(ctx, "AI Horde HD (SDXL)…");
                                    // Partir de la photo de profil (img2img, débruitage fort) : la silhouette, le teint
                                    // et la coiffure du personnage sont conservés, la tenue et la pose suivent le texte.
                                    // Sans elle, SDXL inventait une autre femme (corps, âge, visage).
                                    final boolean xlRef = ref.length() > 100;
                                    // (0,88 au moins : en dessous, SDXL 1.0 gardait parfois l'aplat de la toile — fond uni, rendu dessiné)
                                    final double xlStrength = xlRef ? Math.max(0.88, Math.min(0.92, strength1 > 0 ? strength1 : 0.9)) : 1.0;
                                    key = hordeGenerateBlocking("[[xl]] " + prompt1, charId, charId, xlRef ? ref : "", hordeKey, registered, xlStrength, prog);
                                } catch (Exception xlErr) {
                                    if (hordeStop(xlErr)) throw xlErr;
                                    // File saturée : jamais d'autre attente AI Horde derrière (la demande suivante repartirait en
                                    // bout de file). La version standard ne sert que si la HD est refusée tout de suite.
                                    if (String.valueOf(xlErr.getMessage()).contains("saturé") || hordeLeft() < 6 * 60 * 1000L) throw xlErr;
                                    key = null;
                                }
                            }
                            if (key == null && controlMap.length() > 100) {
                                // Pose imposée par ControlNet OpenPose ; si aucun worker ne le permet, on repart de la silhouette
                                try {
                                    GenService.status(ctx, "Pose guidée (ControlNet)…");
                                    key = hordeGenerateBlocking("[[control:openpose]] " + prompt1, charId, charId, controlMap, hordeKey, registered, 1.0, prog);
                                } catch (Exception controlErr) {
                                    if (hordeStop(controlErr)) throw controlErr;
                                    if (hordeLeft() < 4 * 60 * 1000L) throw controlErr;
                                    key = null;
                                }
                            }
                            if (key == null) key = hordeGenerateBlocking(prompt1, charId, charId, ref, hordeKey, registered, strength1, prog);
                        }
                    } catch (HordePlanB fast) {
                        key = fast.key; provider = "Cloudflare";
                    } catch (Exception hordeErr) {
                        if (planBWhy[0] != null) cfFirstWhy = planBWhy[0]; // Cloudflare déjà essayé pendant l'attente
                        // AI Horde saturé ou refus : repli automatique sur Cloudflare si configuré
                        if (cfFallback == null || cfFallback.optString("token").isEmpty()) throw hordeErr;
                        // Refus du filtre de sécurité : pas d'envoi de la même demande ailleurs
                        if (hordeStop(hordeErr)) throw hordeErr;
                        GenService.status(ctx, "AI Horde indisponible → Cloudflare…");
                        if (!cfFirstWhy.isEmpty() && !cfFirstWhy.contains("délai") && !cfFirstWhy.contains("http 5"))
                            throw new java.io.IOException(String.valueOf(hordeErr.getMessage()) + " | Cloudflare : " + cfFirstWhy);
                        try {
                            key = cloudflareBlocking(cfFallback, charId);
                            provider = "Cloudflare";
                        } catch (Exception cfErr) {
                            throw new java.io.IOException(String.valueOf(hordeErr.getMessage()) + " | Cloudflare : " + cfErr.getMessage());
                        }
                    }
                    HORDE_PLAN_B.remove();
                    boolean faceFixed = false;
                    // Visage hors du cadre (récompense « selfie » coupée à la bouche) : un seul nouvel essai, la meilleure des deux est gardée
                    final boolean wantFace = spec.optBoolean("wantFace", false) && !anime && !upscale && !baseKey.startsWith("gallery:") && key != null;
                    boolean faceSeen = !wantFace || hasFace(key);
                    // Refaire la photo = une nouvelle attente entière : seulement si la première a été rapide (toujours avec Cloudflare)
                    final boolean quickFirst = System.currentTimeMillis() - t0 < 6 * 60 * 1000L;
                    if (!faceSeen && (quickFirst || provider.startsWith("Cloudflare"))) {
                        try {
                            GenService.status(ctx, "Visage hors du cadre, je refais la photo…");
                            String k2;
                            if (provider.startsWith("Cloudflare")) {
                                JSONObject c2 = new JSONObject(cfFallback.toString());
                                String cp = "Her whole head, hair and face are inside the picture, with space above her head. " + c2.optString("prompt");
                                c2.put("prompt", cp.length() > 2048 ? cp.substring(0, 2048) : cp);
                                k2 = cloudflareBlocking(c2, charId);
                            } else {
                                HORDE_UNTIL.set(System.currentTimeMillis() + 7 * 60 * 1000L);
                                k2 = hordeGenerateBlocking((hd ? "[[xl]] " : "") + spec.optString("promptHead", prompt1), charId, charId, ref, hordeKey, registered, ref.length() > 100 ? 0.9 : 1.0, prog);
                            }
                            if (k2 != null && k2.startsWith("gallery:")) {
                                faceSeen = hasFace(k2);
                                try { deleteGalleryImage(faceSeen ? key : k2); } catch (Exception ignored) {}
                                if (faceSeen) key = k2;
                            }
                        } catch (Exception keepFirst) { /* on garde la première */ }
                    }
                    final String usedModel = key != null ? MODEL_OF.getOrDefault(key, "") : "";
                    String metaOut = meta;
                    if (!usedModel.isEmpty()) {
                        try { JSONObject mo = meta.isEmpty() ? new JSONObject() : new JSONObject(meta); mo.put("model", usedModel); metaOut = mo.toString(); } catch (Exception ignoredMeta) {}
                    }
                    if (wantFace) {
                        // Lu par l'appli : une photo sans visage ne devient jamais photo de profil toute seule
                        try { JSONObject mo = metaOut.isEmpty() ? new JSONObject() : new JSONObject(metaOut); mo.put("face", faceSeen); metaOut = mo.toString(); } catch (Exception ignoredMeta) {}
                    }
                    // Nouvelle image : elle est livrée tout de suite, et son visage est affiné ensuite SUR LA MÊME image (faceLater) —
                    // avant, l'image déjà faite attendait encore une ou deux files entières. Bouton « Retoucher » : fait ici.
                    final boolean later = faceFix && faceDetail && !upscale && "AI Horde".equals(provider) && !baseKey.startsWith("gallery:");
                    if (faceFix && !later && !upscale && "AI Horde".equals(provider)) {
                        try {
                            String detailed = null;
                            if (faceDetail) {
                                GenService.status(ctx, "Visage fidèle (gros plan)…");
                                detailed = faceDetailPass(key, cover, prompt2, charId, hordeKey, registered, strength2, faceXl, prog);
                            }
                            if (detailed != null) {
                                deleteGalleryImage(key);
                                key = detailed;
                                faceFixed = true;
                            }
                            // Gros plan impossible (visage non détecté, contrôle qualité) : on tente quand même
                            // le collage du visage de référence + 2e passe, plutôt que de garder un visage inconnu
                            // (jamais après une attente trop longue : ce serait une 2e attente complète)
                            String composite = detailed == null && hordeLeft() > 5 * 60 * 1000L ? composeFaceOnto(loadGalleryImage(key), cover) : null;
                            if (composite != null) {
                                GenService.status(ctx, "Visage fidèle (2e passe)…");
                                String second = hordeGenerateBlocking((faceXl ? "[[xl]] " : "") + prompt2, charId, charId, composite, hordeKey, registered, strength2, prog);
                                if (second != null && second.startsWith("gallery:")) {
                                    deleteGalleryImage(key);
                                    key = second;
                                    faceFixed = true;
                                }
                            }
                        } catch (Exception ignoredSecondPass) { /* on garde la première passe */ }
                    }
                    JSONObject res = new JSONObject();
                    res.put("galleryKey", key);
                    res.put("faceFixed", faceFixed);
                    res.put("facePending", later);
                    res.put("success", true);
                    res.put("provider", provider);
                    res.put("meta", metaOut);
                    HTTP_JOBS.put(id, "done:" + res.toString());
                    if ("spont".equals(kind)) {
                        Spont.onImageDone(ctx, id, key); // photo gardée pour le message spontané
                    } else {
                        inboxAdd(id, charId, kind, key, faceFixed, metaOut);
                        // Duo manga : nombre de femmes retouchées d'après leur fiche, visible dans la notification
                        String wbNote = anime ? " · " + (LAST_WB.get() != null ? LAST_WB.get() : "🎨 non appliquée") + (usedModel.isEmpty() ? "" : " · " + usedModel) : "";
                        LAST_WB.set(null);
                        GenService.notifyFinished(ctx, id, charId, (duoTried[0] ? label + " · retouche " + duoDone[0] + "/2" : label) + wbNote, kind, galleryFile(key), null);
                    }
                    if (later) faceLater(key, cover, prompt2, charId, label, hordeKey, registered, strength2, faceXl);
                } catch (Exception e) {
                    String message = String.valueOf(e.getMessage());
                    if (message.length() > 600) message = message.substring(0, 600);
                    HTTP_JOBS.put(id, "error:{\"error\":" + JSONObject.quote(message) + "}");
                    if ("spont".equals(kind)) Spont.onImageDone(ctx, id, null);
                    else if (!message.startsWith("Retirée")) GenService.notifyFinished(ctx, id, charId, label, kind, null, message);
                } finally {
                    HORDE_UNTIL.remove(); HORDE_PLAN_B.remove();
                    if (anonHeld) GEN_ANON.release();
                    GenService.end(ctx);
                }
            }
        });
        return id;
    }

    private static final ExecutorService GEN_FACE = Executors.newFixedThreadPool(3);
    /**
     * Visage fidèle d'une image AI Horde DÉJÀ livrée : gros plan refait d'après la photo de profil, puis recollé dans le même
     * fichier. Rien n'attend : si la file est trop longue ou l'image supprimée entre-temps, l'image reste comme elle est.
     */
    private void faceLater(String key, String cover, String prompt2, String charId, String label, String hordeKey, boolean registered, double strength2, boolean xl) {
        GenService.begin(ctx, label);
        GEN_FACE.execute(() -> {
            String better = null;
            try {
                HORDE_UNTIL.set(System.currentTimeMillis() + 21 * 60 * 1000L);
                GenService.status(ctx, "Image prête · visage en cours d'affinage…");
                better = faceDetailPass(key, cover, prompt2, charId, hordeKey, registered, strength2, xl, (queue, wait) -> GenService.progress(ctx, queue, wait));
                File dst = galleryFile(key), src = galleryFile(better);
                if (src != null && src.isFile() && dst != null && dst.isFile() && src.renameTo(dst)) {
                    better = null;
                    synchronized (INBOX_LOCK) {
                        android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_bg", Context.MODE_PRIVATE);
                        sp.edit().putString("refined", new JSONArray(sp.getString("refined", "[]")).put(key).toString()).apply();
                    }
                    final MainActivity a = MainActivity.instance;
                    if (a != null) a.sendJs("window.leaOnImageRefined&&window.leaOnImageRefined()");
                }
            } catch (Throwable ignored) { /* l'image livrée reste telle quelle */ }
            finally {
                if (better != null) try { deleteGalleryImage(better); } catch (Throwable ignored) {}
                HORDE_UNTIL.remove();
                GenService.end(ctx);
            }
        });
    }

    /** Images dont le visage vient d'être affiné (clés gallery:…), rendues une seule fois. */
    @JavascriptInterface
    public String bgRefined() {
        synchronized (INBOX_LOCK) {
            android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_bg", Context.MODE_PRIVATE);
            String l = sp.getString("refined", "[]");
            if (l.length() > 2) sp.edit().remove("refined").apply();
            return l;
        }
    }

    /** Image Cloudflare complète (bloquante, depuis la file). Renvoie la clé gallery:… */
    /** Multi-clés : essaie chaque compte Cloudflare (quota du jour épuisé, clé invalide…) jusqu'à réussir. */
    private boolean isCloudflareCredentialRetryable(String message) {
        String low = String.valueOf(message == null ? "" : message).toLowerCase(java.util.Locale.ROOT);
        // Le refus de contenu dépend du prompt, pas du compte ; une erreur réseau / timeout
        // ne doit pas non plus déclencher une nouvelle génération sur chaque compte.
        if (low.contains("3030") || low.contains("flagged") || low.contains("choose another prompt")
                || low.contains("content policy") || low.contains("timeout") || low.contains("délai")
                || low.contains("unknownhost") || low.contains("socket") || low.contains("connectexception")
                || low.contains("http 5")) return false;
        return low.contains("http 401") || low.contains("http 403") || low.contains("10000")
                || low.contains("authentication") || low.contains("unauthorized") || low.contains("forbidden")
                || low.contains("http 429") || low.contains("4006") || low.contains("quota")
                || low.contains("daily") || low.contains("neurons") || low.contains("rate limit");
    }

    /** Modèle Cloudflare qui a répondu, gardé pour la fiche de l'image ; s'il s'agit d'un secours, avec la raison. */
    private static String cfNote(String key, String mdl, StringBuilder errs) {
        String m = mdl.substring(mdl.lastIndexOf('/') + 1), why = mdl.contains("flux-2") ? "" : errs.toString();
        if (why.length() > 160) why = why.substring(0, 160);
        MODEL_OF.put(key, m + (why.isEmpty() ? "" : " (FLUX.2 en échec : " + why + ")"));
        return why.isEmpty() ? "" : ",\"fluxError\":" + JSONObject.quote(why);
    }

    private String cloudflareBlocking(JSONObject cf, String charId) throws Exception {
        JSONArray creds = cf.optJSONArray("creds");
        if (creds == null || creds.length() == 0) return cloudflareBlockingOne(cf, charId, cf.optString("account"), cf.optString("token"));
        // Résultat de CHAQUE clé dans le message d'échec (avant : seule la dernière, illisible quand toutes sont refusées)
        StringBuilder sum = new StringBuilder();
        int refused = 0, tried = 0;
        for (int i = 0; i < creds.length(); i++) {
            JSONObject c = creds.optJSONObject(i);
            if (c == null) continue;
            tried++;
            try {
                if (i > 0) GenService.status(ctx, "Cloudflare : clé " + (i + 1) + "/" + creds.length() + "…");
                return cloudflareBlockingOne(cf, charId, c.optString("account"), c.optString("token"));
            } catch (Exception e) {
                String m = String.valueOf(e.getMessage()), low = m.toLowerCase();
                String why;
                if (low.contains("3030") || low.contains("flagged") || low.contains("choose another prompt")) why = "image refusée par le filtre";
                else if (low.contains("http 401") || low.contains("http 403") || low.contains("10000") || low.contains("authentication")) { why = "clé refusée"; refused++; }
                else if (low.contains("429") || low.contains("4006") || low.contains("daily") || low.contains("quota") || low.contains("neurons") || low.contains("rate limit")) why = "quota / limite Cloudflare";
                else if (low.contains("timeout") || low.contains("délai")) why = "délai dépassé";
                else why = m.length() > 60 ? m.substring(0, 60) : m;
                if (sum.length() > 0) sum.append(" · ");
                sum.append("clé ").append(i + 1).append(" : ").append(why);
                // Une autre clé ne corrige ni un prompt filtré, ni un timeout, ni une panne serveur.
                // On ne tourne entre comptes que pour une vraie erreur d'authentification ou de quota.
                if (!isCloudflareCredentialRetryable(m)) break;
            }
        }
        if (tried == 0) throw new java.io.IOException("aucune clé Cloudflare");
        throw new java.io.IOException((refused == tried
            ? "toutes les clés sont refusées (jeton invalide, expiré ou sans la permission « Workers AI ») — vérifie-les dans Réglages → Clés IA. "
            : "") + sum);
    }

    private String cloudflareBlockingOne(JSONObject cf, String charId, String account, String token) throws Exception {
        // 2 étapes : scène en texte seul, puis retouche de CETTE image avec son visage (input_image_1) — la toile grise
        // de mise en page était recopiée (lingerie grise sur fond gris, jambes coupées)
        String face0 = cf.optString("faceRef");
        if (cf.optBoolean("twoStep") && face0.length() > 500) {
            JSONObject c1 = new JSONObject(cf.toString());
            c1.put("faceRef", "");
            String k1 = cfSceneOnDecor(c1, charId, account, token);
            try {
                String scene = loadGalleryImage(k1);
                if (scene != null && scene.length() > 1000) {
                    JSONObject c2 = new JSONObject(cf.toString());
                    // Visage posé sur la scène, puis UNE image à harmoniser : avec 2 images, FLUX rendait parfois la photo du visage
                    String comp = composeFaceOnto(scene, "data:image/jpeg;base64," + face0.replaceFirst("^data:image/[^;]+;base64,", ""));
                    boolean one = comp != null && comp.length() > 1000;
                    // « keep » : cheveux, teint et silhouette de la fiche, jamais ceux de la photo de profil
                    c2.put("prompt", (one
                        ? "[[edit]] Edit image 0: keep it exactly as it is - same framing, pose, clothes, place, lighting, body and the same woman's face. Only blend the face naturally with the head, hair, neck and light of the photo, without visible edges. Photorealistic."
                        : "[[edit]] Edit image 0: keep image 0 exactly as it is - same framing, pose, clothes, place, lighting, body shape and bust size. Only give her the facial features of the woman of image 1 (same adult woman: same eyes, nose, lips and face shape). The hair is the one of image 0. Photorealistic, seamless.") + cf.optString("keep"));
                    if (one) c2.put("faceRef", "");
                    String k2 = cloudflareBlockingRef(c2, charId, account, token, one ? comp : scene);
                    if (k2 != null && !k2.isEmpty()) {
                        boolean same = sameComposition(k1, k2);
                        try { deleteGalleryImage(same ? k1 : k2); } catch (Exception ignored) {}
                        if (same) return k2;
                    }
                }
            } catch (Exception ignored) {}
            return k1;
        }
        String key = cf.optString("ref").length() > 500 ? cloudflareBlockingRef(cf, charId, account, token, cf.optString("ref")) : cfSceneOnDecor(cf, charId, account, token);
        // FLUX a parfois renvoyé la toile de référence telle quelle (ovale du visage + silhouette grise floue), enregistrée
        // comme récompense : on la jette et on refait une fois sans toile (le texte décrit la scène et le corps).
        String ref = cf.optString("ref");
        if (ref.length() > 500 && looksLikeReference(key, ref)) {
            try { deleteGalleryImage(key); } catch (Exception ignored) {}
            // Relance avec son visage seul (sans référence du tout : une inconnue mince en t-shirt) ; le texte précise
            // que cette image ne donne que le visage, pas le cadrage ni la tenue
            String face = cf.optString("faceRef");
            JSONObject cf2 = cf;
            if (face.length() > 500) {
                cf2 = new JSONObject(cf.toString());
                String p = "input_image_0 only shows her FACE: keep exactly this face, hair colour and skin tone, but do NOT copy its framing, clothes, pose or background. Full new scene: " + cf.optString("prompt");
                cf2.put("prompt", p.length() > 2048 ? p.substring(0, 2048) : p);
            }
            key = cloudflareBlockingRef(cf2, charId, account, token, face.length() > 500 ? face : "");
        }
        return key;
    }

    /** Visage de référence posé sur une scène de la galerie → base64 JPEG, ou "" (visage non détecté). */
    @JavascriptInterface
    public String cfFaceCompose(String sceneKey, String faceB64) {
        String f = faceB64 == null ? "" : faceB64.replaceFirst("^data:image/[^;]+;base64,", "");
        if (f.length() < 500) return "";
        String c = composeFaceOnto(loadGalleryImage(sceneKey), "data:image/jpeg;base64," + f);
        return c == null ? "" : c;
    }

    /** Scène en texte seul ; rendue sur un fond de studio uni alors qu'un décor était décrit, elle est refaite UNE fois,
     *  le décor en première phrase. Si la 2e est unie aussi (ou échoue), on garde la 1re. */
    private String cfSceneOnDecor(JSONObject cf, String charId, String account, String token) throws Exception {
        String k = cloudflareBlockingRef(cf, charId, account, token, "");
        java.util.regex.Matcher m = java.util.regex.Pattern.compile("The photo is taken [^.]+\\.").matcher(cf.optString("prompt"));
        if (!m.find() || !plainBackdrop(k)) return k;
        try {
            GenService.status(ctx, "Cloudflare : fond vide, je refais avec le décor…");
            JSONObject c = new JSONObject(cf.toString());
            c.put("prompt", m.group() + " " + cf.optString("prompt").replace(m.group() + " ", ""));
            String k2 = cloudflareBlockingRef(c, charId, account, token, "");
            boolean bad = plainBackdrop(k2);
            try { deleteGalleryImage(bad ? k2 : k); } catch (Exception ignored) {}
            return bad ? k : k2;
        } catch (Exception e) {
            return k;
        }
    }

    /** Fond de studio uni ? Deux des trois bords (gauche, droite, haut) sans presque aucun contour. Illisible → faux.
     *  Seuil réglé sur une photo à fond noir (0,04) et sur les 487 photos du catalogue (pièces réelles : 0,07 et plus). */
    @JavascriptInterface
    public boolean plainBackdrop(String key) {
        android.graphics.Bitmap b = null, s = null;
        try {
            b = decodeDataUrl(loadGalleryImage(key), false);
            if (b == null) return false;
            final int W = 96, H = 144, N = 4;
            s = android.graphics.Bitmap.createScaledBitmap(b, W * N, H * N, true);
            double[][] g = new double[H][W];
            for (int y = 0; y < H * N; y++) for (int x = 0; x < W * N; x++) {
                int p = s.getPixel(x, y);
                g[y / N][x / N] += (0.3 * ((p >> 16) & 255) + 0.59 * ((p >> 8) & 255) + 0.11 * (p & 255)) / (N * N);
            }
            double[] e = { edgeShare(g, 0, 14, 0, 86), edgeShare(g, W - 14, W, 0, 86), edgeShare(g, 0, W, 0, 8) };
            java.util.Arrays.sort(e);
            return e[1] < 0.06;
        } catch (Throwable t) {
            return false;
        } finally {
            if (s != null && s != b) s.recycle();
            if (b != null) b.recycle();
        }
    }

    private static double edgeShare(double[][] g, int x0, int x1, int y0, int y1) {
        int h = 0, hn = 0, v = 0, vn = 0;
        for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) {
            if (x + 1 < x1) { hn++; if (Math.abs(g[y][x + 1] - g[y][x]) > 9) h++; }
            if (y + 1 < y1) { vn++; if (Math.abs(g[y + 1][x] - g[y][x]) > 9) v++; }
        }
        return h / (double) hn + v / (double) vn;
    }

    /** Vrai si les deux images ont le même cadrage (corrélation de vignettes grises 24×36). Illisible → vrai. */
    @JavascriptInterface
    public boolean sameComposition(String k1, String k2) {
        android.graphics.Bitmap a = null, b = null;
        try {
            a = decodeDataUrl(loadGalleryImage(k1), false);
            b = decodeDataUrl(loadGalleryImage(k2), false);
            if (a == null || b == null) return true;
            double[] x = grayThumb(a), y = grayThumb(b);
            double mx = 0, my = 0, xy = 0, xx = 0, yy = 0;
            for (int i = 0; i < x.length; i++) { mx += x[i] / x.length; my += y[i] / x.length; }
            for (int i = 0; i < x.length; i++) { double p = x[i] - mx, q = y[i] - my; xy += p * q; xx += p * p; yy += q * q; }
            return xx < 1 || yy < 1 || xy / Math.sqrt(xx * yy) >= 0.7;
        } catch (Throwable t) {
            return true;
        } finally {
            if (a != null) a.recycle();
            if (b != null) b.recycle();
        }
    }

    private static double[] grayThumb(android.graphics.Bitmap src) {
        // Réduction en 2 temps : un seul createScaledBitmap ne lirait que quelques pixels
        android.graphics.Bitmap m = android.graphics.Bitmap.createScaledBitmap(src, 192, 288, true);
        double[] out = new double[24 * 36];
        for (int yy = 0; yy < 288; yy++) for (int xx = 0; xx < 192; xx++) {
            int p = m.getPixel(xx, yy);
            out[(yy / 8) * 24 + xx / 8] += (0.3 * ((p >> 16) & 255) + 0.59 * ((p >> 8) & 255) + 0.11 * (p & 255)) / 64;
        }
        if (m != src) m.recycle();
        return out;
    }

    /** Image rendue presque identique à la référence envoyée (écart moyen faible sur une vignette 24×36). */
    private boolean looksLikeReference(String key, String refB64) {
        try {
            String d = loadGalleryImage(key);
            if (d == null || d.length() < 100) return false;
            int c1 = d.indexOf(','); if (c1 > 0) d = d.substring(c1 + 1);
            String r = refB64; int c2 = r.indexOf(','); if (c2 > 0) r = r.substring(c2 + 1);
            byte[] a = android.util.Base64.decode(d, android.util.Base64.DEFAULT), b = android.util.Base64.decode(r, android.util.Base64.DEFAULT);
            android.graphics.Bitmap ba = android.graphics.BitmapFactory.decodeByteArray(a, 0, a.length);
            android.graphics.Bitmap bb = android.graphics.BitmapFactory.decodeByteArray(b, 0, b.length);
            if (ba == null || bb == null) return false;
            android.graphics.Bitmap sa = android.graphics.Bitmap.createScaledBitmap(ba, 24, 36, true);
            android.graphics.Bitmap sb = android.graphics.Bitmap.createScaledBitmap(bb, 24, 36, true);
            long sum = 0, edge = 0; int edgeN = 0;
            for (int y = 0; y < 36; y++) for (int x = 0; x < 24; x++) {
                int p = sa.getPixel(x, y), q = sb.getPixel(x, y);
                int dd = Math.abs(((p >> 16) & 255) - ((q >> 16) & 255)) + Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)) + Math.abs((p & 255) - (q & 255));
                sum += dd;
                // Bords (fond de la toile) : une vraie photo y montre la pièce ; une copie garde le dégradé uni de la toile
                if (x < 4 || x >= 20 || y < 3 || y >= 33) { edge += dd; edgeN++; }
            }
            double mean = sum / (24.0 * 36 * 3);
            double edgeMean = edge / (edgeN * 3.0);
            if (mean < 14 || edgeMean < 9) return true;
            // Fond de studio gris uni (toile recopiée avec un autre gris, femme debout au lieu de la scène) : bords
            // presque uniformes et sans couleur — une vraie pièce (cuisine, chambre) y montre des objets et des teintes
            double lSum = 0, lSq = 0, satSum = 0; int n = 0;
            for (int y = 0; y < 36; y++) for (int x = 0; x < 24; x++) {
                if (!(x < 3 || x >= 21 || y < 2 || y >= 34)) continue;
                int p = sa.getPixel(x, y);
                int r0 = (p >> 16) & 255, g0 = (p >> 8) & 255, b0 = p & 255;
                double l = 0.3 * r0 + 0.59 * g0 + 0.11 * b0;
                lSum += l; lSq += l * l; satSum += Math.max(r0, Math.max(g0, b0)) - Math.min(r0, Math.min(g0, b0)); n++;
            }
            double lm = lSum / n, std = Math.sqrt(Math.max(0, lSq / n - lm * lm)), sat = satSum / n;
            return std < 8 && sat < 18;
        } catch (Throwable t) {
            return false;
        }
    }

    private String cloudflareBlockingRef(JSONObject cf, String charId, String account, String token, String refB64) throws Exception {
        String face = cf.optString("faceRef");
        String jid = cloudflareImageStartX(account, token, cf.optString("model"),
            cf.optString("prompt"), charId, refB64, (refB64 != null && refB64.length() > 500 && !refB64.equals(face)) ? face : "");
        if (jid == null || jid.isEmpty()) throw new java.io.IOException("démarrage impossible");
        long deadline = System.currentTimeMillis() + 4 * 60 * 1000L;
        while (System.currentTimeMillis() < deadline) {
            Thread.sleep(1500);
            String v = httpPostJsonPoll(jid);
            if (v.equals("pending") || v.startsWith("pending:")) continue;
            if (v.equals("missing")) throw new java.io.IOException("travail perdu");
            if (v.startsWith("error:")) {
                String raw = v.substring(6);
                try { raw = new JSONObject(raw).optString("error", raw); } catch (Exception ignored) {}
                throw new java.io.IOException(raw.length() > 160 ? raw.substring(0, 160) : raw);
            }
            String raw = v.startsWith("done:") ? v.substring(5) : v;
            String key = "";
            try { key = new JSONObject(raw).optString("galleryKey", ""); } catch (Exception ignored) {
                if (raw.startsWith("gallery:")) key = raw;
            }
            if (key.startsWith("gallery:")) return key;
            throw new java.io.IOException("réponse sans image");
        }
        throw new java.io.IOException("délai dépassé");
    }

    /** Modèles notés 👎 pour ce personnage : retirés de la liste envoyée, sauf s'il ne reste rien. */
    private JSONArray withoutBadModels(String charId, JSONArray models) {
        String bad = "|" + ctx.getSharedPreferences("lea_models", Context.MODE_PRIVATE).getString("bad_" + charId, "") + "|";
        JSONArray ok = new JSONArray();
        for (int i = 0; i < models.length(); i++) if (!bad.contains("|" + models.optString(i) + "|")) ok.put(models.optString(i));
        return ok.length() > 0 ? ok : models;
    }

    /** Modèle standard fixé par l'utilisateur (👍) pour ce personnage, s'il est servi en ce moment. */
    private JSONArray lockedModel(String charId, JSONArray models) {
        android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_models", Context.MODE_PRIVATE);
        String m = sp.getLong("lock_" + charId, 0) > 0 ? sp.getString("m_" + charId, "") : "";
        for (int i = 0; i < models.length(); i++) if (!m.isEmpty() && m.equals(models.optString(i))) return new JSONArray().put(m);
        return models;
    }

    private File galleryFile(String key) {
        if (key == null || !key.startsWith("gallery:")) return null;
        return new File(ctx.getFilesDir(), "gallery/" + key.substring("gallery:".length()));
    }

    /** Résultats terminés, à rattacher aux profils si l'appli a été fermée entre-temps. */
    private void inboxAdd(String jobId, String charId, String kind, String key, boolean faceFixed, String meta) {
        synchronized (INBOX_LOCK) {
            try {
                android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_bg", Context.MODE_PRIVATE);
                JSONArray arr = new JSONArray(sp.getString("inbox", "[]"));
                JSONObject o = new JSONObject();
                o.put("jobId", jobId); o.put("charId", charId); o.put("kind", kind);
                o.put("galleryKey", key); o.put("faceFixed", faceFixed); o.put("ts", System.currentTimeMillis()); o.put("meta", meta);
                arr.put(o);
                // Garder au plus 300 entrées
                JSONArray trimmed = new JSONArray();
                for (int i = Math.max(0, arr.length() - 300); i < arr.length(); i++) trimmed.put(arr.get(i));
                sp.edit().putString("inbox", trimmed.toString()).apply();
            } catch (Exception ignored) {}
        }
    }

    @JavascriptInterface
    public String bgResults() {
        synchronized (INBOX_LOCK) {
            return ctx.getSharedPreferences("lea_bg", Context.MODE_PRIVATE).getString("inbox", "[]");
        }
    }

    @JavascriptInterface
    public void bgAck(String jobId) {
        if (jobId == null) return;
        synchronized (INBOX_LOCK) {
            try {
                android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_bg", Context.MODE_PRIVATE);
                JSONArray arr = new JSONArray(sp.getString("inbox", "[]"));
                JSONArray keep = new JSONArray();
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject o = arr.optJSONObject(i);
                    if (o != null && !jobId.equals(o.optString("jobId"))) keep.put(o);
                }
                sp.edit().putString("inbox", keep.toString()).apply();
            } catch (Exception ignored) {}
        }
    }

    /** Ouverture depuis une notification : {charId, kind}. */
    static void setPendingOpen(String charId, String kind) {
        try {
            JSONObject o = new JSONObject();
            o.put("charId", charId); o.put("kind", kind == null ? "" : kind);
            PENDING_OPEN = o.toString();
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public String consumeOpenRequest() {
        String v = PENDING_OPEN;
        PENDING_OPEN = "";
        return v == null ? "" : v;
    }

    /** L'appli est-elle exemptée de l'optimisation de batterie (génération fiable écran verrouillé) ? */
    @JavascriptInterface
    public boolean batteryUnrestricted() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return true;
            android.os.PowerManager pm = (android.os.PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Throwable e) { return true; }
    }

    /** Ouvre la demande Android « Ne pas optimiser la batterie » pour Léa Studio. */
    @JavascriptInterface
    public boolean requestBatteryUnrestricted() {
        try {
            if (android.os.Build.VERSION.SDK_INT < 23) return true;
            Intent i = new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:" + ctx.getPackageName()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            return true;
        } catch (Throwable e) {
            try {
                Intent i = new Intent(android.provider.Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(i);
                return true;
            } catch (Throwable e2) { return false; }
        }
    }

    @JavascriptInterface
    public boolean notificationsAllowed() {
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            return nm == null || nm.areNotificationsEnabled();
        } catch (Throwable e) { return true; }
    }

    // ---------- Visage fidèle (port Java de composeFaceOnto) ----------

    private static android.graphics.Bitmap decodeDataUrl(String dataUrl, boolean mutable) {
        if (dataUrl == null || dataUrl.length() < 100) return null;
        String b64 = dataUrl;
        int comma = b64.indexOf(',');
        if (b64.startsWith("data:") && comma >= 0) b64 = b64.substring(comma + 1);
        byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
        android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
        o.inMutable = mutable;
        o.inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888;
        return android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
    }

    /** Boîte du visage (coordonnées de l'image), un seul visage net, sinon null. */
    /**
     * Détection plus tenace pour les plein pied : si le visage (petit) n'est pas trouvé sur l'image
     * entière, on cherche dans la moitié haute agrandie. Sans ça la passe « visage net » était
     * sautée et le visage restait flou.
     */
    private static android.graphics.RectF detectFaceRectDeep(android.graphics.Bitmap src) {
        android.graphics.RectF r = detectFaceRect(src);
        if (r != null || src == null) return r;
        android.graphics.Bitmap top = null;
        try {
            int h = Math.round(src.getHeight() * 0.55f);
            top = android.graphics.Bitmap.createBitmap(src, 0, 0, src.getWidth(), h);
            return detectFaceRect(top); // mêmes coordonnées (crop en haut à gauche)
        } catch (Throwable e) {
            return null;
        } finally {
            if (top != null && top != src) top.recycle();
        }
    }

    /** Un visage (même petit) est-il dans l'image ? Image entière puis haut agrandi. Illisible → vrai (on ne refait rien). */
    private boolean hasFace(String key) {
        android.graphics.Bitmap b = null;
        try {
            b = decodeDataUrl(loadGalleryImage(key), false);
            if (b == null) return true;
            for (float part : new float[] { 1f, .6f, .36f }) {
                int sh = Math.round(b.getHeight() * part);
                double k = Math.min(4.0, 1280.0 / Math.max(b.getWidth(), sh));
                int w = ((int) Math.round(b.getWidth() * k)) & ~1, h = (int) Math.round(sh * k);
                android.graphics.Bitmap rgb = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.RGB_565);
                try {
                    new android.graphics.Canvas(rgb).drawBitmap(b, new android.graphics.Rect(0, 0, b.getWidth(), sh), new android.graphics.Rect(0, 0, w, h), new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
                    android.media.FaceDetector.Face[] f = new android.media.FaceDetector.Face[3];
                    int n = new android.media.FaceDetector(w, h, 3).findFaces(rgb, f);
                    for (int i = 0; i < n; i++) if (f[i] != null && f[i].confidence() >= .3f) return true;
                } finally { rgb.recycle(); }
            }
            return false;
        } catch (Throwable t) {
            return true;
        } finally {
            if (b != null) b.recycle();
        }
    }

    private static android.graphics.RectF detectFaceRect(android.graphics.Bitmap src) {
        android.graphics.Bitmap rgb = null;
        try {
            // Agrandit les petites images (visage minuscule dans un plein pied) : détection bien plus fiable
            double scale = Math.min(3.0, 1280.0 / Math.max(src.getWidth(), src.getHeight()));
            int w = ((int) Math.round(src.getWidth() * scale)) & ~1;
            int h = (int) Math.round(src.getHeight() * scale);
            if (w < 40 || h < 40) return null;
            rgb = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.RGB_565);
            new android.graphics.Canvas(rgb).drawBitmap(src, null, new android.graphics.Rect(0, 0, w, h), new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
            android.media.FaceDetector.Face[] faces = new android.media.FaceDetector.Face[2];
            int count = new android.media.FaceDetector(w, h, 2).findFaces(rgb, faces);
            if (count != 1 || faces[0] == null || faces[0].confidence() < .35f) return null;
            android.graphics.PointF eyes = new android.graphics.PointF();
            faces[0].getMidPoint(eyes);
            float d = faces[0].eyesDistance();
            double inv = 1.0 / scale;
            double x = Math.max(0, (eyes.x - d * 1.6) * inv);
            double y = Math.max(0, (eyes.y - d * 2.4) * inv);
            double fw = Math.min(d * 3.2 * inv, src.getWidth() - x);
            double fh = Math.min(d * 4.3 * inv, src.getHeight() - y);
            return new android.graphics.RectF((float) x, (float) y, (float) (x + fw), (float) (y + fh));
        } catch (Throwable e) {
            return null;
        } finally {
            if (rgb != null) rgb.recycle();
        }
    }

    private static final android.graphics.Paint FILTER = new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);



    // Moitiés d'une image paysage 1216×832 pour la retouche duo : bande gauche [0, 569] et droite [647, 1216],
    // au rapport 832×1216 (celui que dessine le modèle), pour ne pas déformer en agrandissant.
    private static final int HALF_W = 569, HALF_RX = 1216 - 569;

    /** Moitié gauche (side 0) ou droite (1), agrandie en 832×1216. Data URL JPEG, ou null. */
    private static String duoHalfCrop(String baseUrl, int side) {
        android.graphics.Bitmap b = null, out = null;
        try {
            b = decodeDataUrl(baseUrl, false);
            if (b == null) return null;
            float sx = b.getWidth() / 1216f, sy = b.getHeight() / 832f;
            int x0 = Math.round((side == 0 ? 0 : HALF_RX) * sx);
            android.graphics.Rect src = new android.graphics.Rect(x0, 0, Math.min(b.getWidth(), x0 + Math.round(HALF_W * sx)), Math.round(832 * sy));
            out = android.graphics.Bitmap.createBitmap(832, 1216, android.graphics.Bitmap.Config.ARGB_8888);
            new android.graphics.Canvas(out).drawBitmap(b, src, new android.graphics.Rect(0, 0, 832, 1216), new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
            return "data:image/jpeg;base64," + jpegB64(out, 94);
        } catch (Throwable t) { return null; }
        finally { if (b != null) b.recycle(); if (out != null) out.recycle(); }
    }

    /** Vrai si la moitié redessinée diffère trop de la même moitié de l'image de base (miniatures en gris, écart moyen). */
    private static boolean halfChangedTooMuch(android.graphics.Bitmap base, int side, android.graphics.Bitmap half) {
        try {
            // Corrélation des miniatures (12×18, gris) : insensible à un changement global de teinte ; une couleur
            // de cheveux ou de peau changée la baisse un peu, un personnage déplacé ou inventé la fait chuter.
            final int tw = 12, th = 18;
            android.graphics.Bitmap a = android.graphics.Bitmap.createBitmap(tw, th, android.graphics.Bitmap.Config.ARGB_8888);
            float sx = base.getWidth() / 1216f, sy = base.getHeight() / 832f;
            int x0 = Math.round((side == 0 ? 0 : HALF_RX) * sx);
            new android.graphics.Canvas(a).drawBitmap(base, new android.graphics.Rect(x0, 0, Math.min(base.getWidth(), x0 + Math.round(HALF_W * sx)), Math.round(832 * sy)),
                new android.graphics.Rect(0, 0, tw, th), new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG));
            android.graphics.Bitmap b = android.graphics.Bitmap.createScaledBitmap(half, tw, th, true);
            int n = tw * th;
            double[] ga = new double[n], gb = new double[n];
            double ma = 0, mb = 0;
            for (int i = 0; i < n; i++) {
                int p = a.getPixel(i % tw, i / tw), q = b.getPixel(i % tw, i / tw);
                ga[i] = ((p >> 16) & 255) * 0.3 + ((p >> 8) & 255) * 0.6 + (p & 255) * 0.1;
                gb[i] = ((q >> 16) & 255) * 0.3 + ((q >> 8) & 255) * 0.6 + (q & 255) * 0.1;
                ma += ga[i]; mb += gb[i];
            }
            a.recycle(); if (b != half) b.recycle();
            ma /= n; mb /= n;
            double num = 0, da = 0, db = 0;
            for (int i = 0; i < n; i++) { num += (ga[i] - ma) * (gb[i] - mb); da += (ga[i] - ma) * (ga[i] - ma); db += (gb[i] - mb) * (gb[i] - mb); }
            if (da < 1 || db < 1) return false;
            return num / Math.sqrt(da * db) < 0.35;
        } catch (Throwable t) { return false; }
    }

    /** Recolle les moitiés redessinées (l ou r peut être null) sur l'image de base, bords intérieurs fondus sur 90 px. */
    private static final int[] rejected = { 0 };
    private static String duoHalfPaste(String baseUrl, String l, String r) {
        android.graphics.Bitmap b = null, out = null;
        try {
            b = decodeDataUrl(baseUrl, false);
            if (b == null) return null;
            out = android.graphics.Bitmap.createBitmap(1216, 832, android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas cv = new android.graphics.Canvas(out);
            android.graphics.Paint pt = new android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG);
            cv.drawBitmap(b, null, new android.graphics.Rect(0, 0, 1216, 832), pt);
            String[] halves = { l, r };
            final int fade = 60;
            for (int side = 0; side < 2; side++) {
                if (halves[side] == null) continue;
                android.graphics.Bitmap h = decodeDataUrl(halves[side], false);
                if (h == null) continue;
                android.graphics.Bitmap hs = android.graphics.Bitmap.createScaledBitmap(h, HALF_W, 832, true);
                if (hs != h) h.recycle();
                // Contrôle : si la moitié redessinée a changé de composition (personnage déplacé ou inventé),
                // la recoller ferait apparaître un « fantôme » à la jonction → on garde la moitié d'origine.
                if (halfChangedTooMuch(b, side, hs)) { hs.recycle(); rejected[0]++; continue; }
                int[] px = new int[HALF_W * 832];
                hs.getPixels(px, 0, HALF_W, 0, 0, HALF_W, 832);
                hs.recycle();
                for (int y = 0; y < 832; y++) for (int x = 0; x < HALF_W; x++) {
                    int d = side == 0 ? HALF_W - 1 - x : x; // distance au bord intérieur
                    int a = d >= fade ? 255 : d * 255 / fade;
                    px[y * HALF_W + x] = (a << 24) | (px[y * HALF_W + x] & 0xFFFFFF);
                }
                android.graphics.Bitmap cut = android.graphics.Bitmap.createBitmap(px, HALF_W, 832, android.graphics.Bitmap.Config.ARGB_8888);
                cv.drawBitmap(cut, side == 0 ? 0 : HALF_RX, 0, pt);
                cut.recycle();
            }
            return "data:image/jpeg;base64," + jpegB64(out, 93);
        } catch (Throwable t) { return null; }
        finally { if (b != null) b.recycle(); if (out != null) out.recycle(); }
    }

    private static String jpegB64(android.graphics.Bitmap b, int q) {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        b.compress(android.graphics.Bitmap.CompressFormat.JPEG, q, out);
        return android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP);
    }

    /** Ajuste les couleurs du patch (moyenne / contraste par canal) sur la zone cible : raccord de teint invisible. */
    private static void colorMatch(android.graphics.Bitmap patch, android.graphics.Bitmap target, int tx, int ty) {
        int pw = patch.getWidth(), ph = patch.getHeight();
        int[] p = new int[pw * ph];
        patch.getPixels(p, 0, pw, 0, 0, pw, ph);
        int x0 = Math.max(0, tx), y0 = Math.max(0, ty);
        int x1 = Math.min(target.getWidth(), tx + pw), y1 = Math.min(target.getHeight(), ty + ph);
        if (x1 - x0 < 4 || y1 - y0 < 4) return;
        int[] t = new int[(x1 - x0) * (y1 - y0)];
        target.getPixels(t, 0, x1 - x0, x0, y0, x1 - x0, y1 - y0);
        double[] mp = new double[3], sp = new double[3], mt = new double[3], st = new double[3];
        int np = 0;
        // Centre seulement (le visage), pas les bords/fond
        for (int y = ph / 4; y < ph * 3 / 4; y++) for (int x = pw / 4; x < pw * 3 / 4; x++) {
            int c = p[y * pw + x];
            if ((c >>> 24) < 200) continue;
            np++;
            for (int k = 0; k < 3; k++) { int v = (c >> (16 - 8 * k)) & 255; mp[k] += v; sp[k] += v * v; }
        }
        int tw = x1 - x0, th = y1 - y0, nt = 0;
        for (int y = th / 4; y < th * 3 / 4; y++) for (int x = tw / 4; x < tw * 3 / 4; x++) {
            int c = t[y * tw + x];
            nt++;
            for (int k = 0; k < 3; k++) { int v = (c >> (16 - 8 * k)) & 255; mt[k] += v; st[k] += v * v; }
        }
        if (np < 16 || nt < 16) return;
        double[] gain = new double[3];
        for (int k = 0; k < 3; k++) {
            mp[k] /= np; mt[k] /= nt;
            double sdp = Math.sqrt(Math.max(1, sp[k] / np - mp[k] * mp[k]));
            double sdt = Math.sqrt(Math.max(1, st[k] / nt - mt[k] * mt[k]));
            gain[k] = Math.max(0.7, Math.min(1.4, sdt / sdp));
        }
        for (int i = 0; i < p.length; i++) {
            int c = p[i];
            int a = c >>> 24;
            if (a == 0) continue;
            int[] ch = new int[3];
            for (int k = 0; k < 3; k++) {
                int v = (c >> (16 - 8 * k)) & 255;
                double nv = (v - mp[k]) * gain[k] + mt[k];
                ch[k] = (int) Math.max(0, Math.min(255, Math.round(v * 0.25 + nv * 0.75)));
            }
            p[i] = (a << 24) | (ch[0] << 16) | (ch[1] << 8) | ch[2];
        }
        patch.setPixels(p, 0, pw, 0, 0, pw, ph);
    }

    /** Masque alpha elliptique : opaque jusqu'à `solid` (fraction du rayon), puis fondu doux jusqu'au bord de l'ovale. */
    private static void ovalMask(android.graphics.Bitmap b, float cxF, float cyF, float rxF, float ryF, float solid) {
        int w = b.getWidth(), h = b.getHeight();
        int[] px = new int[w * h];
        b.getPixels(px, 0, w, 0, 0, w, h);
        float cx = w * cxF, cy = h * cyF, rx = w * rxF, ry = h * ryF;
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            float dx = (x - cx) / rx, dy = (y - cy) / ry;
            float d = (float) Math.sqrt(dx * dx + dy * dy);
            float a = d <= solid ? 1f : d >= 1f ? 0f : 1f - (d - solid) / (1f - solid);
            a = a * a * (3f - 2f * a); // smoothstep
            int i = y * w + x;
            int alpha = Math.round(((px[i] >>> 24) & 255) * a);
            px[i] = (alpha << 24) | (px[i] & 0x00FFFFFF);
        }
        b.setPixels(px, 0, w, 0, 0, w, h);
    }

    /** Masque alpha d'un carré : bords fondus sur `band` (fraction du côté). */
    private static void squareFeather(android.graphics.Bitmap b, float band) {
        int w = b.getWidth(), h = b.getHeight();
        int[] px = new int[w * h];
        b.getPixels(px, 0, w, 0, 0, w, h);
        float bw = Math.max(2f, w * band), bh = Math.max(2f, h * band);
        for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
            float ax = Math.min(1f, Math.min(x, w - 1 - x) / bw);
            float ay = Math.min(1f, Math.min(y, h - 1 - y) / bh);
            float a = ax * ay;
            a = a * a * (3f - 2f * a);
            int i = y * w + x;
            px[i] = (Math.round(255 * a) << 24) | (px[i] & 0x00FFFFFF);
        }
        b.setPixels(px, 0, w, 0, 0, w, h);
    }

    /** Colle le visage de ref (rBox) sur target (tBox), mêmes proportions, teint raccordé, bords fondus. */
    private static boolean pasteFace(android.graphics.Bitmap target, android.graphics.RectF tBox,
                                     android.graphics.Bitmap ref, android.graphics.RectF rBox) {
        int W = target.getWidth(), H = target.getHeight();
        float gcx = tBox.centerX(), gcy = tBox.centerY();
        // Zone = boîte du visage seule (pas de marge) : on ne colle jamais les cheveux ni le fond de la photo,
        // sinon on obtient un effet « double exposition » (mèches fantômes, deux lignes de front).
        float gw = tBox.width(), gh = tBox.height();
        float gx = gcx - gw / 2, gy = gcy - gh / 2;
        if (gx < 0 || gy < 0 || gx + gw > W || gy + gh > H) return false; // visage coupé par le bord : on ne colle pas
        int pw = Math.max(8, Math.round(gw)), ph = Math.max(8, Math.round(gh));
        float rW = rBox.width(), rH = rW * (gh / gw);
        float rx = rBox.centerX() - rW / 2, ry = rBox.centerY() - rH / 2;
        float sx0 = Math.max(0, rx), sy0 = Math.max(0, ry);
        float sx1 = Math.min(ref.getWidth(), rx + rW), sy1 = Math.min(ref.getHeight(), ry + rH);
        if (sx1 - sx0 < 4 || sy1 - sy0 < 4) return false;
        android.graphics.Bitmap patch = android.graphics.Bitmap.createBitmap(pw, ph, android.graphics.Bitmap.Config.ARGB_8888);
        try {
            android.graphics.Canvas pc = new android.graphics.Canvas(patch);
            float kx = pw / rW, ky = ph / rH;
            pc.drawBitmap(ref, new android.graphics.Rect(Math.round(sx0), Math.round(sy0), Math.round(sx1), Math.round(sy1)),
                new android.graphics.RectF((sx0 - rx) * kx, (sy0 - ry) * ky, (sx1 - rx) * kx, (sy1 - ry) * ky), FILTER);
            colorMatch(patch, target, Math.round(gx), Math.round(gy));
            // Ovale des traits (sourcils → menton, joue à joue), bords très progressifs
            ovalMask(patch, 0.5f, 0.62f, 0.37f, 0.37f, 0.62f);
            new android.graphics.Canvas(target).drawBitmap(patch, gx, gy, null);
            return true;
        } finally {
            patch.recycle();
        }
    }

    /** Colle le visage de la photo de profil sur l'image générée (bords fondus) → base64 JPEG brut, ou null. */
    private static String composeFaceOnto(String generatedDataUrl, String coverDataUrl) {
        android.graphics.Bitmap gen = null, ref = null;
        try {
            gen = decodeDataUrl(generatedDataUrl, true);
            ref = decodeDataUrl(coverDataUrl, false);
            if (gen == null || ref == null) return null;
            android.graphics.RectF gBox = detectFaceRect(gen);
            android.graphics.RectF rBox = detectFaceRect(ref);
            if (gBox == null || rBox == null) return null;
            return pasteFace(gen, gBox, ref, rBox) ? jpegB64(gen, 92) : null;
        } catch (Throwable e) {
            return null;
        } finally {
            if (gen != null) gen.recycle();
            if (ref != null) ref.recycle();
        }
    }

    /**
     * « Visage fidèle » façon ADetailer : recadre le visage de l'image générée, l'agrandit en 512×512,
     * y colle le visage de la photo de profil, le fait retravailler par AI Horde (img2img léger),
     * puis le recolle en fondu. Le corps de la 1re passe reste intact ; le visage est net et ressemblant.
     */
    private String faceDetailPass(String genKey, String coverDataUrl, String prompt, String charId, String hordeKey,
                                  boolean registered, double strength, boolean xl, HordeProgress prog) throws Exception {
        // HD : gros plan de 832 px par les modèles SDXL (mêmes machines rapides que l'image) ; standard : 512 px en SD 1.5
        final int side0 = xl ? 832 : 512;
        android.graphics.Bitmap gen = null, ref = null, crop = null, res = null, patch = null;
        try {
            gen = decodeDataUrl(loadGalleryImage(genKey), true);
            ref = decodeDataUrl(coverDataUrl, false);
            if (gen == null || ref == null) return null;
            android.graphics.RectF g = detectFaceRectDeep(gen);
            android.graphics.RectF r = detectFaceRectDeep(ref);
            if (g == null || r == null) return null;
            int W = gen.getWidth(), H = gen.getHeight();
            int side = Math.round(Math.min(Math.max(g.width(), g.height()) * 2.2f, Math.min(W, H)));
            side = Math.max(48, side);
            int cx = Math.round(g.centerX() - side / 2f), cy = Math.round(g.centerY() - side / 2f);
            cx = Math.max(0, Math.min(W - side, cx));
            cy = Math.max(0, Math.min(H - side, cy));
            crop = android.graphics.Bitmap.createBitmap(side0, side0, android.graphics.Bitmap.Config.ARGB_8888);
            new android.graphics.Canvas(crop).drawBitmap(gen, new android.graphics.Rect(cx, cy, cx + side, cy + side),
                new android.graphics.RectF(0, 0, side0, side0), FILTER);
            float k = (float) side0 / side;
            android.graphics.RectF gIn = new android.graphics.RectF((g.left - cx) * k, (g.top - cy) * k, (g.right - cx) * k, (g.bottom - cy) * k);
            if (!pasteFace(crop, gIn, ref, r)) return null;
            String key2 = hordeGenerateBlocking("[[mode:face]] " + (xl ? "[[xl]] " : "") + prompt, charId, charId, jpegB64(crop, 92), hordeKey, registered,
                xl ? Math.min(strength, 0.38) : strength, prog); // en SDXL, 0,45 changeait déjà les traits
            res = decodeDataUrl(loadGalleryImage(key2), false);
            deleteGalleryImage(key2);
            if (res == null) return null;
            // Contrôle qualité : le gros plan doit contenir exactement un visage net, sinon on garde la 1re image
            if (detectFaceRect(res) == null) return null;
            patch = android.graphics.Bitmap.createBitmap(side, side, android.graphics.Bitmap.Config.ARGB_8888);
            android.graphics.Canvas pc = new android.graphics.Canvas(patch);
            pc.drawBitmap(res, null, new android.graphics.RectF(0, 0, side, side), FILTER);
            // Tout le carré retravaillé est cohérent : on le recolle entier, seuls ses bords sont fondus
            // (un fondu circulaire large superposait deux chevelures et créait des traces).
            squareFeather(patch, 0.14f);
            new android.graphics.Canvas(gen).drawBitmap(patch, cx, cy, null);
            if (detectFaceRectDeep(gen) == null) return null; // visage abîmé ou dédoublé : on garde la 1re image
            String key = saveGalleryImage(charId, "data:image/jpeg;base64," + jpegB64(gen, 92));
            return key != null && key.startsWith("gallery:") ? key : null;
        } finally {
            if (patch != null) patch.recycle();
            if (res != null) res.recycle();
            if (crop != null) crop.recycle();
            if (ref != null) ref.recycle();
            if (gen != null) gen.recycle();
        }
    }

    // ---------- Confidentialité, verrouillage, mise à jour ----------

    @JavascriptInterface
    public String appVersion() {
        try {
            android.content.pm.PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long code = android.os.Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
            return new JSONObject().put("name", pi.versionName).put("code", code).toString();
        } catch (Exception e) { return "{}"; }
    }

    /** Ouvre un lien dans le navigateur (téléchargement de la mise à jour, aide AI Horde…). */
    @JavascriptInterface
    public boolean openUrl(String url) {
        try {
            if (url == null || !url.startsWith("https://")) return false;
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            return true;
        } catch (Throwable e) { return false; }
    }

    /** Masque l'appli dans les « applis récentes » (bloque aussi les captures d'écran). */
    @JavascriptInterface
    public void setSecureWindow(final boolean on) {
        final MainActivity a = MainActivity.instance;
        if (a == null) return;
        a.runOnUiThread(() -> {
            if (on) a.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
            else a.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        });
        ctx.getSharedPreferences("lea_privacy", Context.MODE_PRIVATE).edit().putBoolean("secure", on).apply();
    }

    /** Notifications discrètes : pas d'aperçu (texte neutre, sans image), même téléphone déverrouillé. */
    @JavascriptInterface
    public void setNotifDiscreet(boolean on) {
        ctx.getSharedPreferences("lea_privacy", Context.MODE_PRIVATE).edit().putBoolean("discreet", on).apply();
    }

    @JavascriptInterface
    public boolean biometricAvailable() {
        if (android.os.Build.VERSION.SDK_INT < 28) return false;
        try {
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                android.hardware.biometrics.BiometricManager bm = ctx.getSystemService(android.hardware.biometrics.BiometricManager.class);
                return bm != null && bm.canAuthenticate() == android.hardware.biometrics.BiometricManager.BIOMETRIC_SUCCESS;
            }
            return ctx.getPackageManager().hasSystemFeature(android.content.pm.PackageManager.FEATURE_FINGERPRINT);
        } catch (Throwable e) { return false; }
    }

    /** Empreinte / visage : le résultat revient par window.leaOnBiometric(true|false). */
    @JavascriptInterface
    public boolean biometricAuth() {
        final MainActivity a = MainActivity.instance;
        if (a == null || android.os.Build.VERSION.SDK_INT < 28) return false;
        a.runOnUiThread(a::startBiometric);
        return true;
    }

    // ---------- Chat en arrière-plan ----------

    @JavascriptInterface
    public void bgTaskBegin(String title) { GenService.beginTask(ctx, title); }

    @JavascriptInterface
    public void bgTaskEnd() { GenService.endTask(ctx); }

    @JavascriptInterface
    public boolean appVisible() { return MainActivity.visible; }

    /** Notifie un message du personnage si l'appli n'est pas à l'écran. */
    @JavascriptInterface
    public boolean notifyChatMessage(String charId, String name, String text, String imageKey) {
        if (MainActivity.visible) return false;
        GenService.notifyMessage(ctx, charId, name, text, galleryFile(imageKey), "chat");
        return true;
    }

    // ---------- Messages spontanés ----------

    @JavascriptInterface
    public boolean spontSchedule(String entryJson) {
        try { Spont.schedule(ctx, new JSONObject(entryJson)); return true; } catch (Exception e) { return false; }
    }

    @JavascriptInterface
    public String spontCancel(String charId) { return Spont.cancel(ctx, charId); }

    @JavascriptInterface
    public String spontPending() { return Spont.pendingJson(ctx); }

    @JavascriptInterface
    public String spontDelivered() { return Spont.deliveredJson(ctx); }

    @JavascriptInterface
    public void spontAck(String id) { Spont.ack(ctx, id); }

    /** Test : livre tout de suite les messages prévus (si leur photo est prête). */
    @JavascriptInterface
    public void spontFireNow() {
        try {
            JSONArray a = new JSONArray(Spont.pendingJson(ctx));
            for (int i = 0; i < a.length(); i++) a.getJSONObject(i).put("fireAt", 0);
            for (int i = 0; i < a.length(); i++) Spont.schedule(ctx, a.getJSONObject(i));
        } catch (Exception ignored) {}
        Spont.fireDue(ctx);
    }

    // ---------- Voix : lecture (TextToSpeech) et dictée ----------

    private static android.speech.tts.TextToSpeech TTS;
    private static volatile boolean TTS_READY = false;
    private static volatile boolean TTS_SPEAKING = false;

    private void ensureTts() {
        if (TTS != null) return;
        TTS = new android.speech.tts.TextToSpeech(ctx, status -> {
            if (status == android.speech.tts.TextToSpeech.SUCCESS) {
                try { TTS.setLanguage(java.util.Locale.FRANCE); } catch (Throwable ignored) {}
                TTS.setOnUtteranceProgressListener(new android.speech.tts.UtteranceProgressListener() {
                    @Override public void onStart(String id) { TTS_SPEAKING = true; }
                    @Override public void onDone(String id) { TTS_SPEAKING = false; }
                    @Override public void onError(String id) { TTS_SPEAKING = false; }
                });
                TTS_READY = true;
            }
        });
    }

    @JavascriptInterface
    public boolean ttsAvailable() { ensureTts(); return true; }

    /** Lit un texte ; seed choisit une voix française installée, pitch/rate personnalisent le personnage. */
    @JavascriptInterface
    public boolean ttsSpeak(String text, int seed, float pitch, float rate) {
        ensureTts();
        if (!TTS_READY || text == null || text.trim().isEmpty()) return false;
        try {
            java.util.Set<android.speech.tts.Voice> voices = TTS.getVoices();
            java.util.List<android.speech.tts.Voice> fr = new java.util.ArrayList<>();
            if (voices != null) for (android.speech.tts.Voice v : voices) {
                if (v.getLocale() != null && "fr".equals(v.getLocale().getLanguage()) && !v.isNetworkConnectionRequired()
                    && (v.getFeatures() == null || !v.getFeatures().contains("notInstalled"))) fr.add(v);
            }
            java.util.Collections.sort(fr, (a, b) -> a.getName().compareTo(b.getName()));
            if (!fr.isEmpty()) TTS.setVoice(fr.get(Math.abs(seed) % fr.size()));
            else TTS.setLanguage(java.util.Locale.FRANCE);
        } catch (Throwable ignored) {}
        TTS.setPitch(Math.max(0.5f, Math.min(2f, pitch)));
        TTS.setSpeechRate(Math.max(0.5f, Math.min(2f, rate)));
        TTS_SPEAKING = true;
        TTS.speak(text, android.speech.tts.TextToSpeech.QUEUE_FLUSH, null, "lea" + System.currentTimeMillis());
        return true;
    }

    @JavascriptInterface
    public void ttsStop() { if (TTS != null) TTS.stop(); TTS_SPEAKING = false; }

    @JavascriptInterface
    public boolean ttsSpeaking() { return TTS_SPEAKING; }

    /** Dictée : ouvre la reconnaissance vocale d'Android ; le texte revient par window.leaOnDictation(text). */
    @JavascriptInterface
    public boolean startDictation() {
        MainActivity a = MainActivity.instance;
        if (a == null) return false;
        a.runOnUiThread(a::startDictation);
        return true;
    }

    // ---------- Sauvegarde automatique (données + images) ----------

    private static volatile String BACKUP_STATUS = "";
    /** Modèle AI Horde qui a produit chaque image (pour 👍/👎 et le modèle attitré). */
    private static final ConcurrentHashMap<String, String> MODEL_OF = new ConcurrentHashMap<>();
    private static final AtomicLong GAL_SEQ = new AtomicLong(0);
    private static volatile String RECOVER_STATUS = "";
    private static volatile String RESTORED_JSON = "";

    /** Écrit Téléchargements/LeaStudio/lea-studio-AAAA-MM-JJ-HHmm.zip (data.json + images), garde les 5 dernières. */
    @JavascriptInterface
    public String backupWrite(final String dataJson, final boolean withImages) {
        BACKUP_STATUS = "pending";
        GenService.beginTask(ctx, "💾 Sauvegarde en cours");
        HTTP_POOL.execute(() -> {
            try {
                String stamp = new java.text.SimpleDateFormat("yyyy-MM-dd-HHmm", java.util.Locale.ROOT).format(new java.util.Date());
                String name = "lea-studio-" + stamp + ".zip";
                OutputStream raw;
                android.net.Uri uri = null;
                File legacy = null;
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.content.ContentValues v = new android.content.ContentValues();
                    v.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, name);
                    v.put(android.provider.MediaStore.Downloads.MIME_TYPE, "application/zip");
                    v.put(android.provider.MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/LeaStudio");
                    v.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                    uri = ctx.getContentResolver().insert(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                    if (uri == null) throw new java.io.IOException("Téléchargements inaccessible");
                    raw = ctx.getContentResolver().openOutputStream(uri);
                } else {
                    File dir = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS), "LeaStudio");
                    dir.mkdirs();
                    legacy = new File(dir, name);
                    raw = new FileOutputStream(legacy);
                }
                int images = 0;
                try (java.util.zip.ZipOutputStream zip = new java.util.zip.ZipOutputStream(new java.io.BufferedOutputStream(raw))) {
                    zip.putNextEntry(new java.util.zip.ZipEntry("data.json"));
                    zip.write(dataJson.getBytes(StandardCharsets.UTF_8));
                    zip.closeEntry();
                    if (withImages) {
                        File root = new File(ctx.getFilesDir(), "gallery");
                        File[] chars = root.listFiles();
                        if (chars != null) for (File d : chars) {
                            File[] files = d.isDirectory() ? d.listFiles() : null;
                            if (files == null) continue;
                            for (File f : files) {
                                if (!f.isFile()) continue;
                                zip.putNextEntry(new java.util.zip.ZipEntry("gallery/" + d.getName() + "/" + f.getName()));
                                try (FileInputStream in = new FileInputStream(f)) {
                                    byte[] buf = new byte[65536];
                                    int n;
                                    while ((n = in.read(buf)) > 0) zip.write(buf, 0, n);
                                }
                                zip.closeEntry();
                                images++;
                            }
                        }
                    }
                }
                if (uri != null) {
                    android.content.ContentValues done = new android.content.ContentValues();
                    done.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                    ctx.getContentResolver().update(uri, done, null, null);
                    pruneBackups(5);
                }
                BACKUP_STATUS = "done:" + new JSONObject().put("name", name).put("images", images).toString();
            } catch (Exception e) {
                BACKUP_STATUS = "error:" + JSONObject.quote(String.valueOf(e.getMessage()));
            } finally {
                GenService.endTask(ctx);
            }
        });
        return "started";
    }

    private void pruneBackups(int keep) {
        try {
            android.net.Uri col = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
            String[] proj = { android.provider.MediaStore.Downloads._ID, android.provider.MediaStore.Downloads.DISPLAY_NAME };
            try (android.database.Cursor cur = ctx.getContentResolver().query(col, proj,
                    android.provider.MediaStore.Downloads.DISPLAY_NAME + " LIKE ?", new String[] { "lea-studio-%.zip" },
                    android.provider.MediaStore.Downloads.DISPLAY_NAME + " DESC")) {
                if (cur == null) return;
                int i = 0;
                while (cur.moveToNext()) {
                    if (i++ < keep) continue;
                    long id = cur.getLong(0);
                    try { ctx.getContentResolver().delete(android.content.ContentUris.withAppendedId(col, id), null, null); } catch (Exception ignored) {}
                }
            }
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public String backupStatus() { return BACKUP_STATUS; }

    /** Restauration : sélecteur de fichier Android ; le résultat revient par window.leaOnBackupRestored(). */
    @JavascriptInterface
    public boolean backupPickRestore() {
        MainActivity a = MainActivity.instance;
        if (a == null) return false;
        a.runOnUiThread(a::pickBackupFile);
        return true;
    }

    /** Appelé par MainActivity avec le fichier choisi (zip ou ancien .json). */
    static void restoreFromUri(final Context c, final android.net.Uri uri, final Runnable then) {
        HTTP_POOL.execute(() -> {
            try {
                byte[] head = new byte[2];
                try (InputStream in = c.getContentResolver().openInputStream(uri)) {
                    if (in == null || in.read(head) < 2) throw new java.io.IOException("fichier vide");
                }
                String json = null;
                int images = 0;
                if (head[0] == 'P' && head[1] == 'K') {
                    try (java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(c.getContentResolver().openInputStream(uri))) {
                        java.util.zip.ZipEntry e;
                        File galleryRoot = new File(c.getFilesDir(), "gallery");
                        String rootPath = galleryRoot.getCanonicalPath();
                        while ((e = zip.getNextEntry()) != null) {
                            String n = e.getName();
                            if (e.isDirectory()) continue;
                            if (n.equals("data.json")) {
                                ByteArrayOutputStream b = new ByteArrayOutputStream();
                                byte[] buf = new byte[65536]; int k;
                                while ((k = zip.read(buf)) > 0) b.write(buf, 0, k);
                                json = b.toString("UTF-8");
                            } else if (n.startsWith("gallery/")) {
                                File out = new File(galleryRoot, n.substring(8));
                                if (!out.getCanonicalPath().startsWith(rootPath + File.separator)) continue; // chemin piégé
                                out.getParentFile().mkdirs();
                                try (FileOutputStream fo = new FileOutputStream(out)) {
                                    byte[] buf = new byte[65536]; int k;
                                    while ((k = zip.read(buf)) > 0) fo.write(buf, 0, k);
                                }
                                images++;
                            }
                        }
                    }
                } else {
                    ByteArrayOutputStream b = new ByteArrayOutputStream();
                    try (InputStream in = c.getContentResolver().openInputStream(uri)) {
                        byte[] buf = new byte[65536]; int k;
                        while ((k = in.read(buf)) > 0) b.write(buf, 0, k);
                    }
                    json = b.toString("UTF-8");
                }
                if (json == null) throw new java.io.IOException("data.json absent de la sauvegarde");
                RESTORED_JSON = new JSONObject().put("ok", true).put("images", images).put("json", json).toString();
            } catch (Exception e) {
                try { RESTORED_JSON = new JSONObject().put("ok", false).put("error", String.valueOf(e.getMessage())).toString(); }
                catch (Exception ignored) {}
            }
            then.run();
        });
    }

    @JavascriptInterface
    public String consumeRestoredBackup() {
        String v = RESTORED_JSON;
        RESTORED_JSON = "";
        return v;
    }

    interface HordeProgress { void update(int queue, int wait); }

    /** Refus du filtre de sécurité d'AI Horde : on s'arrête là (chaque nouvel essai compte comme une infraction → IP en pause). */
    /** Refus qui arrête tout : jamais renvoyé à un autre modèle ni à Cloudflare. Image censurée « csam » ou sans motif
     *  compris ; seule la censure « nsfw » d'un serveur (liste de mots) laisse essayer le moteur suivant. */
    static boolean hordeStop(Exception e) {
        if (e instanceof HordePlanB) return true; // l'image est déjà là
        String m = String.valueOf(e.getMessage());
        return m.startsWith("Retirée") || m.startsWith(HORDE_REFUSED) || m.startsWith(HORDE_AGE_RULE)
            || (m.contains("(filtre de sécurité)") && !m.contains("censorship : nsfw"));
    }
    static final String HORDE_REFUSED = "AI Horde a refusé cette demande : son filtre de sécurité l’a jugée non conforme à ses règles. Aucune image n’a été générée.";
    static final String HORDE_AGE_RULE = "AI Horde ne permet pas la génération de personnages mineurs dans des scénarios sexuels ou suggestifs. Rien n’a été envoyé.";
    /** Refus avec le motif exact renvoyé par AI Horde (code rc et message), pour savoir ce qui bloque vraiment. */
    static String hordeRefusedWith(String raw) {
        String d = String.valueOf(raw == null ? "" : raw);
        try {
            int jb = d.indexOf('{');
            if (jb >= 0) {
                org.json.JSONObject ej = new org.json.JSONObject(d.substring(jb));
                String rc = ej.optString("rc", ""), m = ej.optString("message", "");
                if (m.length() > 0) d = (rc.length() > 0 ? rc + " : " : "") + m;
            }
        } catch (Exception ignored) {}
        d = d.replaceAll("\\s+", " ").trim();
        if (d.length() > 220) d = d.substring(0, 220) + "…";
        return HORDE_REFUSED + (d.isEmpty() ? "" : " Motif AI Horde : « " + d + " »");
    }
    static boolean hordeViolation(String low) {
        return low.contains("violat") || low.contains("terms of service") || low.contains("corruptprompt") || low.contains("corrupt prompt");
    }

    /** Une génération AI Horde complète (soumission, file, téléchargement) ; renvoie la clé gallery:… */
    /** Worker dont la liste de mots a censuré (« nsfw ») la dernière image manga ; vide pour toute autre raison (csam compris). */
    private static final ThreadLocal<String> LAST_NSFW_CENSOR_WORKER = new ThreadLocal<>();
    /** Résultat de la dernière balance des blancs (affiché dans la notification « Image prête »). */
    private static final ThreadLocal<String> LAST_WB = new ThreadLocal<>();
    private static final ThreadLocal<String> LAST_WORKER = new ThreadLocal<>();

    /**
     * Image manga fortement teintée (lumière verte/jaune, peau violette) : trop loin pour être corrigée proprement.
     * Mesure faite AVANT la correction : part de pixels à vert dominant parmi les zones colorées, et écart de la peau
     * à une teinte naturelle. Vrai = on refait l'image ailleurs.
     */
    private String colorCastProblem(String key) {
        try {
            File f = galleryFile(key);
            if (f == null || !f.exists()) return "";
            android.graphics.BitmapFactory.Options op = new android.graphics.BitmapFactory.Options();
            op.inSampleSize = 4;
            op.inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888;
            android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), op);
            if (bmp == null) return "";
            int w = bmp.getWidth(), h = bmp.getHeight();
            int[] px = new int[w * h];
            bmp.getPixels(px, 0, w, 0, 0, w, h);
            bmp.recycle();
            long colored = 0, green = 0, n = 0; double scb = 0, scr = 0;
            for (int c : px) {
                int r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                double y = 0.299 * r + 0.587 * g + 0.114 * b;
                if (y < 50 || y > 240) continue;
                double cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
                if (Math.hypot(cb - 128, cr - 128) <= 10) continue;
                colored++;
                if (g > r + 12 && g > b + 12) { green++; continue; }
                if (y > 95) { scb += cb; scr += cr; n++; }
            }
            if (colored < 2000) return "";
            double gf = green / (double) colored;
            double dist = n > 500 ? Math.hypot(scb / n - 117, scr / n - 144) : 0;
            if (gf > 0.25) return "teinte verte " + Math.round(gf * 100) + " %";
            if (dist > 26) return "peau teintée (écart " + Math.round(dist) + ")";
            return "";
        } catch (Throwable t) { return ""; }
    }

    /**
     * Manga : une censure « nsfw » vient de la liste de mots d'un worker précis (la demande est bien déclarée NSFW).
     * On redemande la même image en évitant ce worker, deux fois au plus, comme le conseille la FAQ d'AI Horde.
     * Le prompt n'est jamais modifié, et une censure « csam » (anti-mineurs) n'est jamais retentée.
     */
    /**
     * Balance des blancs automatique des illustrations manga : le modèle baignait souvent les scènes (surtout de nuit)
     * dans une teinte bleue, violette ou jaune-verte, malgré le prompt. Repère : la PEAU (zones claires), pas la moyenne
     * de l'image — un fond vert et une peau mauve s'équilibraient en moyenne et l'image passait pour neutre. Si la teinte
     * des zones claires (chrominance Cb/Cr) sort de la plage d'une peau naturelle, toute l'image est décalée juste assez
     * pour l'y ramener (40 au plus) ; une image très sombre est un peu éclaircie. Peau déjà naturelle : image inchangée.
     * Testé sur des scènes bleue, violette, jaune-verte, mauve et neutre. En cas d'erreur, l'image reste telle quelle.
     */
    private void neutralizeColorCast(String key) {
        // Version 3 (testée hors ligne sur 8 scènes réelles) : la peau (zones claires et colorées, sans blancs, gris ni
        // vert) est ramenée vers une teinte de peau manga rosée (Cb 117 / Cr 144) — l'ancienne plage acceptait une peau
        // gris lavande ; plus de réduction de saturation (elle grisait la peau) ; image sombre éclaircie.
        try {
            LAST_WB.set(null);
            File f = galleryFile(key);
            if (f == null || !f.exists()) { LAST_WB.set("🎨 fichier introuvable"); return; }
            android.graphics.BitmapFactory.Options op = new android.graphics.BitmapFactory.Options();
            op.inPreferredConfig = android.graphics.Bitmap.Config.ARGB_8888;
            android.graphics.Bitmap bmp = android.graphics.BitmapFactory.decodeFile(f.getAbsolutePath(), op);
            if (bmp == null) { LAST_WB.set("🎨 image illisible"); return; }
            int w = bmp.getWidth(), h = bmp.getHeight();
            int[] px = new int[w * h];
            bmp.getPixels(px, 0, w, 0, 0, w, h);
            bmp.recycle();
            double scb = 0, scr = 0, sl = 0; long n = 0, nl = 0;
            for (int i = 0; i < px.length; i += 2) {
                int c = px[i], r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                double y = 0.299 * r + 0.587 * g + 0.114 * b;
                sl += y; nl++;
                if (y <= 95 || y >= 235) continue;
                if (g > r + 8 && g > b + 8) continue; // vert dominant : jamais de la peau
                double cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b, cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
                if (Math.hypot(cb - 128, cr - 128) <= 6) continue; // blancs et gris (draps, murs, vêtements)
                scb += cb; scr += cr; n++;
            }
            double lum = sl / Math.max(1, nl);
            double dcb = 0, dcr = 0;
            if (n >= 1000) {
                double mcb = scb / n, mcr = scr / n;
                double k = lum < 100 ? 0.5 : 0.8;
                if (Math.hypot(mcb - 117, mcr - 144) >= 7) { dcb = clampD((mcb - 117) * k, -40, 40); dcr = clampD((mcr - 144) * k, -40, 40); }
            }
            boolean dark = lum < 100;
            if (dcb == 0 && dcr == 0 && !dark) { LAST_WB.set("🎨 couleurs déjà justes"); return; }
            double gamma = dark ? clampD(Math.log(110 / 255.0) / Math.log(Math.max(5, lum) / 255.0), 0.55, 1.0) : 1.0;
            int[] ylut = new int[256];
            for (int v = 0; v < 256; v++) ylut[v] = (int) Math.round(255 * Math.pow(v / 255.0, gamma));
            for (int i = 0; i < px.length; i++) {
                int c = px[i], r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
                double y = 0.299 * r + 0.587 * g + 0.114 * b;
                double cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b - dcb;
                double cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b - dcr;
                double yy = ylut[(int) Math.max(0, Math.min(255, Math.round(y)))];
                int R = (int) Math.round(yy + 1.402 * (cr - 128));
                int G = (int) Math.round(yy - 0.344136 * (cb - 128) - 0.714136 * (cr - 128));
                int B = (int) Math.round(yy + 1.772 * (cb - 128));
                px[i] = (c & 0xff000000) | (Math.max(0, Math.min(255, R)) << 16) | (Math.max(0, Math.min(255, G)) << 8) | Math.max(0, Math.min(255, B));
            }
            android.graphics.Bitmap outBmp = android.graphics.Bitmap.createBitmap(px, w, h, android.graphics.Bitmap.Config.ARGB_8888);
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            FileOutputStream fos = new FileOutputStream(tmp);
            outBmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 93, fos);
            fos.close();
            outBmp.recycle();
            boolean ok = false;
            if (tmp.length() > 1000) {
                ok = tmp.renameTo(f);
                if (!ok) {
                    try (FileInputStream in = new FileInputStream(tmp); FileOutputStream o2 = new FileOutputStream(f)) {
                        byte[] buf = new byte[65536]; int rd; while ((rd = in.read(buf)) > 0) o2.write(buf, 0, rd);
                        ok = true;
                    } catch (Exception copyErr) { ok = false; }
                    tmp.delete();
                }
            }
            LAST_WB.set(ok ? (dcb != 0 || dcr != 0 ? "🎨 couleurs corrigées" : "🎨 image éclaircie") : "🎨 correction non enregistrée");
        } catch (Throwable t) {
            LAST_WB.set("🎨 correction impossible : " + String.valueOf(t.getClass().getSimpleName()));
        }
    }
    private static double clampD(double v, double lo, double hi) { return v < lo ? lo : (v > hi ? hi : v); }

    private String hordeAnimeBlocking(String prompt, String charId, String cid, String ref, String hordeKey, boolean registered, double strength, HordeProgress prog) throws Exception {
        StringBuilder skip = new StringBuilder();
        boolean colorRetried = false, noWai = false;
        for (int attempt = 0; ; attempt++) {
            LAST_NSFW_CENSOR_WORKER.set("");
            LAST_WORKER.set("");
            try {
                String key = hordeGenerateBlocking((skip.length() > 0 ? "[[skipworker:" + skip + "]] " : "") + (noWai ? "[[nowai]] " : "") + prompt, charId, cid, ref, hordeKey, registered, strength, prog);
                // Teinte trop forte pour être corrigée : une seule nouvelle image, sur un autre serveur (et sans WAI si possible)
                // (une nouvelle image = une nouvelle attente : seulement s'il reste assez de temps, sinon les couleurs sont corrigées ici)
                String cast = colorRetried || hordeLeft() < 8 * 60 * 1000L ? "" : colorCastProblem(key);
                if (!cast.isEmpty()) {
                    colorRetried = true;
                    String w = LAST_WORKER.get();
                    if (w != null && w.matches("[A-Za-z0-9-]+")) { if (skip.length() > 0) skip.append(','); skip.append(w); }
                    if (MODEL_OF.getOrDefault(key, "").startsWith("WAI-")) noWai = true;
                    try { deleteGalleryImage(key); } catch (Throwable ignored) {}
                    GenService.status(ctx, "Image aux couleurs faussées (" + cast + "), nouvel essai sur un autre serveur…");
                    attempt--;
                    continue;
                }
                neutralizeColorCast(key);
                return key;
            } catch (Exception e) {
                String w = LAST_NSFW_CENSOR_WORKER.get();
                LAST_NSFW_CENSOR_WORKER.set("");
                if (attempt >= 2 || w == null || w.isEmpty() || !w.matches("[A-Za-z0-9-]+") || hordeLeft() < 4 * 60 * 1000L) throw e;
                if (skip.length() > 0) skip.append(',');
                skip.append(w);
                GenService.status(ctx, "Image censurée par un serveur AI Horde, nouvel essai sur un autre…");
            }
        }
    }

    private String hordeGenerateBlocking(final String promptSafe, final String charId, final String cid, final String reference,
                                         final String hordeKey, final boolean registered, final double strengthOverride,
                                         final HordeProgress progress) throws Exception {
            if (promptSafe.length() < 3) throw new IllegalArgumentException("Prompt invalide.");
            // Bloquer uniquement les âges explicitement mineurs (moins de 18 ans). Les personnages adultes de 18 à 22 ans
            // ne doivent pas être refusés par ce contrôle local ; les filtres anti-CSAM d’AI Horde restent actifs.
            {
                String positive = promptSafe.contains("###") ? promptSafe.substring(0, promptSafe.indexOf("###")) : promptSafe;
                java.util.regex.Matcher am = java.util.regex.Pattern.compile("\\b(0?[0-9]|1[0-7])(?![0-9]) *years? *old", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(positive);
                if (am.find()) throw new java.io.IOException(HORDE_AGE_RULE);
            }
            // Réduire la ref pour éviter "Input payload validation failed" (limite Horde ~source)
            String refForHorde = reference;
            if (refForHorde.length() > 900000) {
                throw new IllegalArgumentException("Photo de référence trop volumineuse pour AI Horde. Choisis une autre photo de profil.");
            }
            final boolean hasRef = refForHorde.length() >= 100;
            JSONObject params = new JSONObject();
            // Plein pied prioritaire: vertical en mode clé; anonyme sous 576×576.
            params.put("width", registered ? 512 : 512);
            params.put("height", registered ? 768 : 768);
            double denoise = 0.58;
            // Préfixe optionnel dans le prompt: [[denoise:0.48]]
            String promptWork = promptSafe;
            try {
                java.util.regex.Matcher dm = java.util.regex.Pattern
                    .compile("\\[\\[denoise:([0-9.]+)\\]\\]")
                    .matcher(promptWork);
                if (dm.find()) {
                    double d = Double.parseDouble(dm.group(1));
                    if (d > 0.15 && d <= 1.0) denoise = d;
                    promptWork = dm.replaceAll("").trim();
                }
            } catch (Exception ignored) {}
            // Variante de graine optionnelle : [[seed:N]] (propositions de visage différentes)
            int seedVariant = 0;
            try {
                java.util.regex.Matcher sm = java.util.regex.Pattern.compile("\\[\\[seed:([0-9]+)\\]\\]").matcher(promptWork);
                if (sm.find()) {
                    seedVariant = Integer.parseInt(sm.group(1));
                    promptWork = sm.replaceAll("").trim();
                }
            } catch (Exception ignored) {}
            // Gros plan visage (2e passe « visage fidèle ») : [[mode:face]] → 512×512, sans consignes « plein pied »
            final boolean faceMode = promptWork.contains("[[mode:face]]");
            promptWork = promptWork.replace("[[mode:face]]", "").trim();
            // Cadrage mi-cuisses (poses poitrine / fesses) : pas de consigne « plein pied »
            final boolean selfieFrame = promptWork.contains("[[frame:selfie]]");
            final boolean mediumFrame = selfieFrame || promptWork.contains("[[frame:medium]]");
            promptWork = promptWork.replace("[[frame:medium]]", "").replace("[[frame:selfie]]", "").trim();
            // Classification NSFW explicite transmise par le pipeline JS pour chaque scène photo.
            // Défaut false : une photo réaliste ordinaire reste SFW ; le manga conserve son propre mode.
            boolean animeNsfw = false;
            try {
                java.util.regex.Matcher nm = java.util.regex.Pattern.compile("\\[\\[nsfw:(true|false)\\]\\]").matcher(promptWork);
                if (nm.find()) {
                    animeNsfw = Boolean.parseBoolean(nm.group(1));
                    promptWork = nm.replaceAll("").trim();
                }
            } catch (Exception ignored) {}
            // Workers à éviter (leur liste de mots déclenche la censure « nsfw » d'une image adulte demandée en NSFW)
            JSONArray skipWorkers = new JSONArray();
            try {
                java.util.regex.Matcher wm = java.util.regex.Pattern.compile("\\[\\[skipworker:([A-Za-z0-9,-]+)\\]\\]").matcher(promptWork);
                if (wm.find()) {
                    for (String w : wm.group(1).split(",")) if (!w.isEmpty()) skipWorkers.put(w);
                    promptWork = wm.replaceAll("").trim();
                }
            } catch (Exception ignored) {}
            // HD (SDXL) : 832×1216, modèles XL, pas de ControlNet (réservé au SD 1.5 sur AI Horde)
            final boolean xlMode = promptWork.contains("[[xl]]");
            promptWork = promptWork.replace("[[xl]]", "").trim();
            final boolean animeMode = promptWork.contains("[[anime]]");
            promptWork = promptWork.replace("[[anime]]", "").trim();
            // Duo : image en paysage pour que les deux femmes tiennent côte à côte (en portrait, le modèle n'en dessinait qu'une)
            final boolean wideMode = promptWork.contains("[[wide]]");
            promptWork = promptWork.replace("[[wide]]", "").trim();
            final boolean upscaleMode = promptWork.contains("[[upscale]]");
            promptWork = promptWork.replace("[[upscale]]", "").trim();
            // Lus ici, avant la composition du prompt : ils partaient sinon tels quels dans le texte envoyé au modèle
            final boolean noWaiMode = promptWork.contains("[[nowai]]");
            promptWork = promptWork.replace("[[nowai]]", "").trim();
            // ControlNet OpenPose : l'image source est le squelette de la pose (pas une image de départ)
            final boolean controlMode = promptWork.contains("[[control:openpose]]");
            promptWork = promptWork.replace("[[control:openpose]]", "").trim();
            if (controlMode) {
                params.put("control_type", "openpose");
                params.put("image_is_control", true);
                params.put("return_control_map", false);
            }
            // Mode rapide (Réglages › Images) : moins de pas
            final boolean fastMode = promptWork.contains("[[fast]]");
            promptWork = promptWork.replace("[[fast]]", "").trim();
            if (faceMode) { params.put("width", 512); params.put("height", 512); }
            if (strengthOverride > 0.15 && strengthOverride <= 1.0) denoise = strengthOverride;
            else if (!hasRef) denoise = 1.0;
            // Denoise bas avec référence: meilleure fidélité visage, mais composition/tenue plus conservées.
            double cfg = hasRef ? 6.5 : 7.0;
            // dpmpp_2m karras converge vers 25 pas : plus rapide et moins cher en kudos, même qualité
            // ControlNet au-delà de 20 pas = kudos d'avance obligatoires : on reste à 20
            int steps = fastMode ? 18 : controlMode ? 20 : faceMode ? 24 : (registered ? 28 : 25);
            // ControlNet + CFG élevé = images surexposées / « cuites » : on baisse le CFG
            params.put("cfg_scale", controlMode ? 5.0 : cfg);
            params.put("steps", steps);
            params.put("sampler_name", "k_dpmpp_2m");
            params.put("karras", true);
            params.put("denoising_strength", denoise);
            // Graine stable par personnage : même visage / même corps d'une génération à l'autre
            int charSeed = (int) (((String.valueOf(charId).hashCode() & 0x7fffffffL) + seedVariant * 7919L) % 2000000000L);
            params.put("seed", String.valueOf(charSeed));
            params.put("n", 1);
            params.put("clip_skip", 1);
            // Restauration légère des visages (CodeFormer) sur l'image entière : visages nets, et la passe
            // « visage fidèle » détecte mieux le visage à remplacer. Retirée si la demande est refusée.
            if (upscaleMode && hasRef) {
                // Même image, très légèrement retravaillée, puis agrandie ×2 (RealESRGAN) : plus nette
                int[] wh = dataUrlSize(refForHorde);
                params.put("width", Math.max(256, Math.min(768, (wh[0] / 64) * 64)));
                params.put("height", Math.max(256, Math.min(1024, (wh[1] / 64) * 64)));
                params.put("steps", 14);
                params.put("denoising_strength", 0.2);
                params.put("post_processing", new JSONArray().put("RealESRGAN_x2plus"));
            } else if (!faceMode) {
                params.put("post_processing", new JSONArray().put("CodeFormers"));
                params.put("facefixer_strength", 0.45);
            }
            JSONObject payload = new JSONObject();
            // Négatifs fournis par le JS après « ### » (fiche physique) : fusionnés avec la base.
            String positivePart = promptWork;
            String extraNegative = "";
            int negIdx = promptWork.indexOf("###");
            if (negIdx >= 0) {
                positivePart = promptWork.substring(0, negIdx).trim();
                extraNegative = promptWork.substring(negIdx + 3).replace("###", " ").trim();
            }
            String baseNegative = "painting, digital painting, illustration, artstation, anime, manga, cartoon, comic, 3d render, cgi, video game character, fantasy costume, armor, surreal, doll, plastic skin, drawing, airbrushed, pregnant, pregnancy belly, baby bump, headshot, bust crop, cropped head, head out of frame, headless, blurry, deformed, extra limbs, nude, topless, nipples, genitals";
            if (faceMode) baseNegative = "painting, illustration, anime, cartoon, 3d render, cgi, doll, plastic skin, airbrushed, blurry, deformed, nude, nipples";
            if (selfieFrame) baseNegative = baseNegative.replace("headshot, bust crop, ", "");
            else if (mediumFrame) baseNegative = baseNegative.replace("headshot, bust crop, ", "headshot, ");
            // En scène adulte déclarée NSFW, ne pas réintroduire une interdiction de nudité dans les négatifs.
            final boolean requestNsfw = animeMode || animeNsfw;
            if (requestNsfw && !animeMode) {
                String adultTerms = "(?i)\\b(?:nudity|nude|naked|nipples?|areola|bare breasts?|exposed breasts?|see-through bra|topless|genitals|explicit sex)\\b";
                baseNegative = baseNegative.replaceAll(adultTerms, "").replaceAll(",\\s*,", ",").trim();
                extraNegative = extraNegative.replaceAll(adultTerms, "").replaceAll(",\\s*,", ",").trim();
            }
            // « extreme obese » contredirait les fiches très rondes : seulement sans fiche physique.
            if (extraNegative.isEmpty()) baseNegative = "extreme obese, " + baseNegative;
            if (animeMode) {
                // Manga : pas d'habillage « photo » (ses « full length head to feet, shoes visible » et son négatif
                // « anime, manga » donnaient des images de chaussures en paysage).
                payload.put("prompt", positivePart + ", " + (wideMode ? "wide shot, cowboy shot, both faces visible, " : "face visible, ")
                    + "detailed face ### " + (extraNegative.isEmpty() ? "" : extraNegative + ", ")
                    + "feet focus, foot focus, shoes focus, close-up, out of frame, head out of frame, cropped, lowres, bad anatomy");
            } else payload.put("prompt", faceMode
                ? "RAW photo, photorealistic close-up portrait photograph, " + positivePart + ", detailed eyes, natural skin texture, sharp focus ### "
                + (extraNegative.isEmpty() ? "" : extraNegative + ", ") + baseNegative
                : "RAW photo, photorealistic, 35mm DSLR photograph, " + positivePart + ", (face visible:1.2), "
                + (selfieFrame ? "waist-up selfie, whole head in frame, " : mediumFrame ? "medium shot, sensual framing, " : wideMode ? "wide shot, both women framed from head to knees, both faces visible, " : "full length head to feet, shoes visible, ")
                + "natural lighting, natural skin texture, film grain, sharp focus ### "
                + (extraNegative.isEmpty() ? "" : extraNegative + ", ") + baseNegative);
            payload.put("params", params);
            final String sourceB64;
            if (hasRef) {
                // source_image = base64 brut (sans préfixe data:)
                String src = refForHorde;
                int comma = src.indexOf(',');
                if (src.startsWith("data:") && comma >= 0) src = src.substring(comma + 1);
                sourceB64 = src;
                payload.put("source_image", sourceB64);
                payload.put("source_processing", "img2img");
            } else {
                sourceB64 = null;
            }
            // Le marqueur de scène pilote aussi les photos réalistes : une scène adulte explicitement décrite
            // est déclarée NSFW, une scène ordinaire reste SFW. Le filtre anti-mineurs d'AI Horde reste actif.
            payload.put("nsfw", requestNsfw);
            // La censure ne s'applique qu'aux scènes SFW ; elle reste active pour toute scène ordinaire.
            payload.put("censor_nsfw", !requestNsfw);
            payload.put("trusted_workers", false);
            // Toujours accepter les workers lents : sinon AI Horde exige des kudos d'avance pour CHAQUE image
            // (« Due to heavy demand… ») et refuse la demande dès que le compte n'en a pas assez.
            payload.put("slow_workers", true);
            payload.put("r2", true);
            payload.put("shared", false);
            // Option par défaut d'AI Horde, comme avant : une demande jugée suspecte est nettoyée par AI Horde
            // selon ses propres règles (mots remplacés par « adult », termes anti-mineurs ajoutés au négatif)
            // au lieu d'être refusée. L'appli ne modifie rien elle-même pour passer le filtre.
            payload.put("replacement_filter", true);
            if (skipWorkers.length() > 0) { payload.put("workers", skipWorkers); payload.put("worker_blacklist", true); }
            JSONArray pmAll = animeMode ? hordeKnownModels(HORDE_ANIME, hordeKey) : xlMode ? hordeKnownModels(HORDE_XL, hordeKey) : hordePhotoModels(hordeKey);
            pmAll = withoutBadModels(charId, pmAll);
            if (!xlMode && !faceMode) pmAll = lockedModel(charId, pmAll);
            if (noWaiMode && pmAll.length() > 1) {
                // Nouvel essai après des couleurs faussées : sans WAI, s'il reste un autre modèle
                JSONArray f2 = new JSONArray();
                for (int mi = 0; mi < pmAll.length(); mi++) if (!pmAll.optString(mi).startsWith("WAI-")) f2.put(pmAll.optString(mi));
                if (f2.length() > 0) pmAll = f2;
            }
            final JSONArray photoModels = pmAll;
            if (animeMode && photoModels.length() == 0) throw new java.io.IOException("Aucun modèle manga disponible sur AI Horde pour le moment.");
            if (xlMode && photoModels.length() == 0) throw new java.io.IOException("Aucun modèle HD (SDXL) disponible.");
            if (xlMode) {
                // Format portrait pour le téléphone : manga seul 9:16 (768×1344, pas de toile de pose) ; photos et duos 2:3
                // (832×1216 — la toile de pose des photos est dessinée en 2:3). Les duos ne sont plus en paysage.
                if (animeMode && !wideMode && refForHorde.length() < 100) { params.put("width", 768); params.put("height", 1344); }
                else { params.put("width", 832); params.put("height", 1216); }
                // 24 pas (dpmpp_2m karras converge avant) : travail plus court pour le worker, coût en kudos plus bas
                params.put("steps", fastMode ? 18 : 24); params.put("cfg_scale", animeMode ? 5.0 : 5.5); // manga : 6 « brûlait » les couleurs
                params.put("clip_skip", animeMode ? 2 : 1);
                // Jamais de retouche CodeFormers en HD : la machine la plus rapide du réseau (près de la moitié des images) refuse
                // toute demande avec retouche. Le visage est refait ensuite en gros plan.
                params.remove("post_processing"); params.remove("facefixer_strength");
                if (faceMode) { params.put("width", 832); params.put("height", 832); params.put("cfg_scale", 5.0); }
            }
            // Tous les modèles dans UNE seule demande, jamais annulée pour en changer : sur AI Horde la priorité d'une demande
            // monte de 50 toutes les 10 s d'attente ; l'annuler et la renvoyer (modèle attitré, puis tous, puis taille réduite…)
            // la remettait chaque fois au bout de la file.
            payload.put("models", photoModels);
            // AI Horde supprime une demande non prise au bout de 20 min (la réponse 404 arrête l'attente) : aux heures chargées,
            // elle est souvent prise entre 12 et 20 min, donc ne pas couper avant. La limite de l'image entière passe d'abord.
            final long started = System.currentTimeMillis();
            final long overallDeadline = started + Math.min(hordeLeft(), (controlMode ? 8 : 21) * 60 * 1000L);
            if (overallDeadline - started < 45 * 1000L) throw new java.io.IOException("AI Horde est saturé : plus assez de temps pour une nouvelle demande.");
            int lastQueue = -1;
            String requestId = null;
            boolean done = false;
            // Une nouvelle demande n'est envoyée que si la première est morte : aucune machine ne peut la faire (elle est
            // allégée, sans toucher au prompt ni au NSFW), ou le serveur l'a déclarée en échec.
            int relaxStep = 0, faults = 0, eligible = -1;
            while (!done) {
                boolean resend = false;
                String acceptedRaw = null;
                JSONObject accepted = null;
                Exception lastSubmit = null;
                for (int attemptSubmit = 0; attemptSubmit < 4; attemptSubmit++) {
                    // HD refusée (kudos d'avance) : un essai plus léger, puis le pipeline repasse en standard
                    final boolean netOnly = lastSubmit != null && !(lastSubmit instanceof HordeHttpException) && !String.valueOf(lastSubmit.getMessage()).startsWith("AI Horde");
                    if (xlMode && attemptSubmit >= 2 && !netOnly) throw new java.io.IOException("HD indisponible : " + (lastSubmit != null ? lastSubmit.getMessage() : "refus"));
                    try {
                        if (attemptSubmit >= 2 && !upscaleMode) { params.remove("post_processing"); params.remove("facefixer_strength"); }
                        if (netOnly) {
                            payload.put("params", params); // coupure réseau : même demande, pas de version réduite
                        } else if (xlMode && attemptSubmit >= 1) {
                            params.put("steps", 20);
                            if (!faceMode) { params.put("width", animeMode ? 640 : 704); params.put("height", animeMode ? 1088 : 1024); }
                            payload.put("params", params);
                            Thread.sleep(3000);
                        } else if (attemptSubmit == 1) {
                            params.put("steps", controlMode ? 18 : (registered ? 24 : 22));
                            // Plus petit : quand la file est longue, AI Horde exige des kudos d'avance au-delà
                            // d'environ 576×576 pixels. 448×640 reste proche du 2:3 (silhouette non écrasée).
                            params.put("width", faceMode ? 448 : 448);
                            params.put("height", faceMode ? 448 : 640);
                            params.put("denoising_strength", Math.min(denoise, 0.80));
                            params.put("sampler_name", "k_dpmpp_2m");
                            payload.put("params", params);
                            payload.put("shared", false);
                            Thread.sleep(3000);
                        } else if (attemptSubmit == 2) {
                            // On garde le modèle de la route (attitré = même corps) ; l'itinéraire suivant élargit si besoin
                            params.put("steps", registered ? 24 : 20);
                            // Pas en dessous de 448×640 : plus petit, le visage devenait flou et la silhouette approximative
                            params.put("width", faceMode ? 448 : 448);
                            params.put("height", faceMode ? 448 : 640);
                            payload.put("params", params);
                            Thread.sleep(4000);
                        } else if (attemptSubmit == 3) {
                            // Dernier essai: encore plus léger MAIS garde toujours img2img si on a une ref
                            params.put("steps", registered ? 22 : 18);
                            params.put("width", faceMode ? 448 : 448);
                            params.put("height", faceMode ? 448 : 640);
                            payload.put("params", params);
                            Thread.sleep(5000);
                        }
                        // Réinjecter la ref à chaque essai (au cas où)
                        if (sourceB64 != null && sourceB64.length() >= 100) {
                            payload.put("source_image", sourceB64);
                            payload.put("source_processing", "img2img");
                        }
                        acceptedRaw = hordeRequest("POST", "/api/v2/generate/async", payload.toString(), hordeKey);
                        accepted = new JSONObject(acceptedRaw);
                        if (accepted.has("id") && accepted.optString("id", "").length() > 0) break;
                        String hm = accepted.optString("message", "refus");
                        lastSubmit = new java.io.IOException("AI Horde: " + hm);
                        String hml = hm.toLowerCase();
                        if (hordeViolation(hml)) throw new java.io.IOException(hordeRefusedWith(acceptedRaw));
                        if (hml.contains("abuse") || hml.contains("timeout") || hml.contains("ip address")) {
                            throw new java.io.IOException(
                                "Horde IP en pause (trop de requêtes). Attends sans relancer, ou passe sur Cloudflare. " + hm
                            );
                        }
                        if (hml.contains("anonymous") && !registered) {
                            throw new java.io.IOException("AI Horde saturé sans clé. Ajoute une clé gratuite (aihorde.net) dans Réglages.");
                        }
                    } catch (HordeHttpException he) {
                        lastSubmit = he;
                        String msg = String.valueOf(he.getMessage()).toLowerCase();
                        if (hordeViolation(msg)) throw new java.io.IOException(hordeRefusedWith(String.valueOf(he.getMessage())));
                        // Ban IP / abuse : ne pas réessayer (aggrave le timeout)
                        if (msg.contains("abuse") || msg.contains("timeout") || msg.contains("ip address")) {
                            String em = String.valueOf(he.getMessage());
                            try {
                                int jb = em.indexOf("{");
                                if (jb >= 0) {
                                    org.json.JSONObject ej = new org.json.JSONObject(em.substring(jb));
                                    String mj = ej.optString("message", "");
                                    if (mj.length() > 0) em = mj;
                                }
                            } catch (Exception ignoredParse) {}
                            // Extraire secondes si présentes
                            String waitHint = "quelques minutes";
                            java.util.regex.Matcher wm = java.util.regex.Pattern
                                .compile("(\\d+)\\s*more\\s*seconds", java.util.regex.Pattern.CASE_INSENSITIVE)
                                .matcher(em);
                            if (wm.find()) {
                                int sec = Integer.parseInt(wm.group(1));
                                waitHint = (sec / 60 + 1) + " min";
                            }
                            throw new java.io.IOException(
                                "Horde a mis ton IP en pause (~" + waitHint + ") après trop de tentatives. " +
                                "Attends sans relancer, ou utilise Cloudflare en attendant. " +
                                em.substring(0, Math.min(120, em.length()))
                            );
                        }
                        boolean heavy = he.statusCode == 403 || he.statusCode == 429
                            || msg.contains("heavy demand") || msg.contains("1024")
                            || msg.contains("kudos") || msg.contains("too many");
                        if (!heavy && he.statusCode != 429) throw he;
                        continue;
                    } catch (java.io.IOException netSubmit) {
                        // Réseau indisponible au moment d'envoyer (écran verrouillé, Wi-Fi qui se reconnecte) : on patiente
                        String nm = String.valueOf(netSubmit.getMessage());
                        if (nm.startsWith("Horde") || nm.startsWith("AI Horde")) throw netSubmit;
                        lastSubmit = netSubmit;
                        Thread.sleep(15000);
                        continue;
                    }
                }
                if (accepted == null || !accepted.has("id") || accepted.optString("id", "").isEmpty()) {
                    String em = lastSubmit != null ? String.valueOf(lastSubmit.getMessage()) : "échec submit";
                    // Extraire message JSON si présent
                    try {
                        int jb = em.indexOf('{');
                        if (jb >= 0) {
                            org.json.JSONObject ej = new org.json.JSONObject(em.substring(jb));
                            String mj = ej.optString("message", "");
                            if (mj.length() > 0) em = mj;
                        }
                    } catch (Exception ignoredMsg) {}
                    String low = em.toLowerCase();
                    if (hordeViolation(low)) throw new java.io.IOException(hordeRefusedWith(em));
                    if (low.contains("upfront") || (low.contains("kudos") && low.contains("demand"))) {
                        throw new java.io.IOException(
                            "AI Horde est très chargé : il demande des kudos d’avance pour cette image et ton compte n’en a pas assez. " +
                            "Réessaie dans quelques minutes, ou gagne des kudos (aihorde.net). Message : " + em.substring(0, Math.min(140, em.length()))
                        );
                    }
                    if (low.contains("heavy") || low.contains("demand") || low.contains("403")) {
                        throw new java.io.IOException(
                            "AI Horde refuse la demande pour l’instant (serveurs saturés). Réessaie dans quelques minutes. Message : " + em.substring(0, Math.min(140, em.length()))
                        );
                    }
                    if (low.contains("kudos") || low.contains("anonymous")) {
                        throw new java.io.IOException(
                            "Horde: kudos insuffisants ou mode anonyme limité. Ajoute/vérifie ta clé gratuite sur aihorde.net dans Réglages. " + em.substring(0, Math.min(80, em.length()))
                        );
                    }
                    throw new java.io.IOException("AI Horde: " + em.substring(0, Math.min(160, em.length())));
                }
                requestId = accepted.optString("id", "");
                if (requestId.isEmpty()) throw new java.io.IOException("AI Horde n’a pas retourné d’identifiant: " + acceptedRaw.substring(0, Math.min(200, acceptedRaw.length())));
                long sentAt = System.currentTimeMillis();
                int firstQueue = -1, netFailures = 0, impossible = 0;
                boolean processing = false;
                // Prise en charge juste avant la limite : on lui laisse 3 min pour finir (une image prend 1 à 2 min)
                while (System.currentTimeMillis() < overallDeadline + (processing ? 3 * 60 * 1000L : 0)) {
                    Thread.sleep(processing ? 4000 : 8000);
                    JSONObject check;
                    try {
                        check = new JSONObject(hordeRequest("GET", "/api/v2/generate/check/" + requestId, null, hordeKey));
                        netFailures = 0;
                    } catch (HordeHttpException gone) {
                        // 404 : demande supprimée par AI Horde (20 min sans machine) ; avant, l'appli insistait encore 4 min
                        if (gone.statusCode == 404) { requestId = null; break; }
                        if (++netFailures >= 30) throw new java.io.IOException("Connexion perdue avec AI Horde pendant plus de 4 min.");
                        continue;
                    } catch (Exception netErr) {
                        // Réseau coupé un moment (écran verrouillé, changement Wi-Fi/4G) : on attend au lieu d'échouer
                        if (++netFailures >= 30) throw new java.io.IOException("Connexion perdue avec AI Horde pendant plus de 4 min.");
                        continue;
                    }
                    if (check.optBoolean("faulted", false)) {
                        // Panne : AI Horde a déjà essayé plusieurs machines. Même demande renvoyée une seule fois.
                        if (++faults < 2) { resend = true; break; }
                        throw new java.io.IOException("Le worker AI Horde a échoué.");
                    }
                    if (check.optBoolean("done", false) || check.optInt("finished", 0) > 0) { done = true; break; }
                    processing = check.optInt("processing", 0) > 0;
                    eligible = check.optInt("eligible_workers", eligible);
                    // Les machines entrent et sortent sans arrêt : « impossible » n'est cru qu'après 5 réponses de suite (40 s)
                    impossible = processing || check.optBoolean("is_possible", true) ? 0 : impossible + 1;
                    if (impossible >= 5) {
                        if (relaxStep < 2 && !upscaleMode) {
                            relaxStep = params.has("post_processing") ? 1 : 2;
                            if (relaxStep == 1) { params.remove("post_processing"); params.remove("facefixer_strength"); }
                            // Beaucoup de machines plafonnent la taille : format portrait plus petit
                            else if (faceMode) { params.put("width", xlMode ? 640 : 448); params.put("height", xlMode ? 640 : 448); }
                            else if (xlMode) { params.put("width", animeMode ? 640 : 704); params.put("height", animeMode ? 1088 : 1024); }
                            else { params.put("width", 448); params.put("height", 640); }
                            payload.put("params", params);
                            resend = true; break;
                        }
                        throw new java.io.IOException(requestNsfw
                            ? "Aucun worker AI Horde n’accepte cette image en ce moment (peu de workers photo acceptent le NSFW). Réessaie plus tard ou désactive la nudité réaliste."
                            : "Aucun worker AI Horde ne peut faire cette image pour l’instant (très peu de workers photo en ligne). Réessaie plus tard.");
                    }
                    int queue = check.optInt("queue_position", 0), wait = check.optInt("wait_time", 0);
                    if (firstQueue < 0 && queue > 0) firstQueue = queue;
                    // L'attente annoncée ignore la priorité qui monte (34 min annoncées, image reçue en 4) : on affiche celle
                    // que donne la vitesse réelle à laquelle la demande remonte, si elle est plus courte
                    long waited = (System.currentTimeMillis() - sentAt) / 1000;
                    if (!processing && waited > 60 && firstQueue - queue > 20) wait = (int) Math.min(wait, queue * waited / (firstQueue - queue));
                    lastQueue = queue;
                    java.util.concurrent.Callable<String> planB = HORDE_PLAN_B.get();
                    if (planB != null && !processing && System.currentTimeMillis() - started > 12 * 60 * 1000L) {
                        HORDE_PLAN_B.remove();
                        String k = planB.call();
                        if (k != null && k.startsWith("gallery:")) {
                            try { hordeRequest("DELETE", "/api/v2/generate/status/" + requestId, null, hordeKey); } catch (Exception ignoredCancel) {}
                            throw new HordePlanB(k);
                        }
                        if (progress != null) progress.update(queue, wait);
                    }
                    if (progress != null) progress.update(processing ? 0 : queue, processing ? 0 : (int) Math.min(wait, Math.max(60, (overallDeadline - System.currentTimeMillis()) / 1000)));
                }
                if (!resend) break;
                try { hordeRequest("DELETE", "/api/v2/generate/status/" + requestId, null, hordeKey); } catch (Exception ignoredCancel) {}
                if (overallDeadline - System.currentTimeMillis() < 60 * 1000L) break;
            }
            if (!done) {
                if (requestId != null) { try { hordeRequest("DELETE", "/api/v2/generate/status/" + requestId, null, hordeKey); } catch (Exception ignoredCancel) {} }
                // Combien de temps, et combien de machines pouvaient la prendre : dit si c'est la file ou le manque de machines
                String where = " Personne n'a pris la demande en " + Math.max(1, (System.currentTimeMillis() - started) / 60000) + " min"
                    + (eligible >= 0 ? " (" + eligible + (eligible > 1 ? " machines compatibles" : " machine compatible") + " sur le réseau" + (lastQueue > 0 ? ", place " + lastQueue : "") + ")" : "") + ".";
                throw new java.io.IOException("AI Horde est saturé en ce moment." + where + (registered
                    ? " Réessaie plus tard, ou choisis Cloudflare pour une photo habillée."
                    : " Une clé AI Horde gratuite (aihorde.net) passe avant les demandes anonymes."));
            }
            JSONObject status = new JSONObject(hordeRequest("GET", "/api/v2/generate/status/" + requestId, null, hordeKey));
            JSONArray generations = status.optJSONArray("generations");
            if (generations == null || generations.length() == 0) throw new java.io.IOException("AI Horde a terminé sans image.");
            JSONObject generation = generations.getJSONObject(0);
            if (generation.optBoolean("censored", false)) {
                // Pas de nouvelle tentative avec un prompt générique, photo de référence ou non
                // (elle produisait un personnage au hasard, sans rapport avec la scène).
                // Motif donné par AI Horde (gen_metadata « censorship ») : csam = classifieur anti-mineurs, nsfw = censure adulte
                String why = "";
                JSONArray gm = generation.optJSONArray("gen_metadata");
                if (gm != null) for (int g = 0; g < gm.length(); g++) {
                    JSONObject m = gm.optJSONObject(g);
                    if (m != null && "censorship".equals(m.optString("type"))) why = m.optString("value", "");
                }
                LAST_NSFW_CENSOR_WORKER.set("nsfw".equals(why) ? generation.optString("worker_id", "") : "");
                throw new java.io.IOException("AI Horde a refusé cette image (filtre de sécurité). Aucune image n'a été affichée."
                    + (why.isEmpty() ? "" : " Motif AI Horde : « censorship : " + why + " »"));
            }
            String image = generation.optString("img", "");
            byte[] imageBytes;
            if (image.startsWith("http://") || image.startsWith("https://")) imageBytes = hordeDownloadImage(image);
            else {
                int comma = image.indexOf(',');
                if (image.startsWith("data:") && comma >= 0) image = image.substring(comma + 1);
                imageBytes = android.util.Base64.decode(image, android.util.Base64.DEFAULT);
            }
            android.graphics.Bitmap bitmap = android.graphics.BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.length);
            if (bitmap == null) throw new java.io.IOException("Image AI Horde illisible.");
            java.io.ByteArrayOutputStream jpeg = new java.io.ByteArrayOutputStream();
            try { bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, jpeg); }
            finally { bitmap.recycle(); }
            String key = saveGalleryImage(cid, "data:image/jpeg;base64," + android.util.Base64.encodeToString(jpeg.toByteArray(), android.util.Base64.NO_WRAP));
            if (key == null || !key.startsWith("gallery:")) throw new java.io.IOException("Échec de l’enregistrement dans la galerie.");
            String gm = generation.optString("model", "");
            if (!gm.isEmpty()) MODEL_OF.put(key, gm);
            LAST_WORKER.set(generation.optString("worker_id", ""));
        return key;
    }

    /** Extrait le champ image base64 d'une réponse Workers AI. */
    private String extractImageB64(String resp) {
        if (resp == null) return null;
        String[] keys = new String[] { "\"image\"", "\"b64_json\"", "\"image_b64\"" };
        for (String key : keys) {
            int imgKey = resp.indexOf(key);
            if (imgKey < 0) continue;
            int colon = resp.indexOf(':', imgKey);
            if (colon < 0) continue;
            int q1 = resp.indexOf('"', colon + 1);
            if (q1 < 0) continue;
            StringBuilder sb = new StringBuilder();
            for (int pi = q1 + 1; pi < resp.length(); pi++) {
                char ch = resp.charAt(pi);
                if (ch == '"') break;
                if (ch == '\\' && pi + 1 < resp.length()) {
                    // ignorer échappements simples
                    pi++;
                    sb.append(resp.charAt(pi));
                    continue;
                }
                sb.append(ch);
            }
            String b64 = sb.toString().trim();
            if (b64.length() > 500) return b64;
        }
        return null;
    }


    /** GET binaire → data URL base64 (ex: carte PNG Chub). */
    @JavascriptInterface
    public String httpGetDataUrl(String url) {
        HttpURLConnection conn = null;
        try {
            if (url == null || url.isEmpty()) return "";
            URL u = new URL(url);
            conn = (HttpURLConnection) u.openConnection();
            boolean isPolli = url.contains("pollinations.ai");
            conn.setConnectTimeout(isPolli ? 45000 : 20000);
            conn.setReadTimeout(isPolli ? 180000 : 60000);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 LeaStudio/3.0");
            conn.setRequestProperty("Connection", "close");
            conn.setInstanceFollowRedirects(true);
            String referer = "https://chub.ai/";
            if (url.contains("botbooru.com")) referer = "https://botbooru.com/";
            else if (url.contains("pollinations.ai")) referer = "https://pollinations.ai/";
            conn.setRequestProperty("Referer", referer);
            conn.setRequestProperty("Accept", "image/*,*/*");
            int code = conn.getResponseCode();
            if (code >= 400) return "";
            InputStream in = conn.getInputStream();
            java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            int total = 0;
            while ((n = in.read(buf)) > 0) {
                bos.write(buf, 0, n);
                total += n;
                if (total > 12_000_000) break; // max ~12 Mo
            }
            in.close();
            byte[] bytes = bos.toByteArray();
            String mime = "image/png";
            String ct = conn.getContentType();
            if (ct != null && ct.startsWith("image/")) mime = ct.split(";")[0].trim();
            return "data:" + mime + ";base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
        } catch (Exception e) {
            return "";
        } finally {
            if (conn != null) try { conn.disconnect(); } catch (Exception ignored) {}
        }
    }


    /** Enregistre une image (data URL ou base64) sur disque. Retourne une clé gallery:… stable. */
    @JavascriptInterface
    public String saveGalleryImage(String charId, String dataUrl) {
        try {
            if (charId == null || charId.isEmpty()) charId = "lea";
            if (dataUrl == null || dataUrl.length() < 32) return "";
            String b64 = dataUrl;
            int comma = dataUrl.indexOf(',');
            if (dataUrl.startsWith("data:") && comma > 0) b64 = dataUrl.substring(comma + 1);
            byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
            if (bytes == null || bytes.length < 100) return "";
            File dir = new File(ctx.getFilesDir(), "gallery/" + charId);
            if (!dir.exists()) dir.mkdirs();
            // Nom unique : plusieurs images enregistrées dans la même milliseconde s'écrasaient
            String name = "g" + System.currentTimeMillis() + "_" + GAL_SEQ.incrementAndGet() + ".jpg";
            File out = new File(dir, name);
            while (out.exists()) { name = "g" + System.currentTimeMillis() + "_" + GAL_SEQ.incrementAndGet() + ".jpg"; out = new File(dir, name); }
            FileOutputStream fos = new FileOutputStream(out);
            fos.write(bytes);
            fos.close();
            return "gallery:" + charId + "/" + name;
        } catch (Exception e) {
            return "";
        }
    }

    /** Lit une clé gallery:… → data URL jpeg. */
    
    /** Enregistre une image (data URL) dans le dossier Téléchargements public. */
    @JavascriptInterface
    public boolean saveBase64ToDownloads(String dataUrl, String filename) {
        try {
            if (dataUrl == null || dataUrl.length() < 32) return false;
            String b64 = dataUrl;
            int comma = dataUrl.indexOf(',');
            if (dataUrl.startsWith("data:") && comma > 0) b64 = dataUrl.substring(comma + 1);
            byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
            if (bytes == null || bytes.length < 100) return false;
            if (filename == null || filename.isEmpty()) filename = "lea-" + System.currentTimeMillis() + ".jpg";
            filename = filename.replaceAll("[^a-zA-Z0-9._-]", "_");
            java.io.File downloads;
            if (android.os.Build.VERSION.SDK_INT >= 29) {
                // MediaStore
                android.content.ContentValues values = new android.content.ContentValues();
                values.put(android.provider.MediaStore.Downloads.DISPLAY_NAME, filename);
                String mime = "image/jpeg";
                if (dataUrl.startsWith("data:") && comma > 5) {
                    String declared = dataUrl.substring(5, comma).replace(";base64", "").trim();
                    if (declared.length() > 2) mime = declared;
                }
                values.put(android.provider.MediaStore.Downloads.MIME_TYPE, mime);
                values.put(android.provider.MediaStore.Downloads.IS_PENDING, 1);
                android.net.Uri uri = ctx.getContentResolver().insert(
                    android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) return false;
                try (java.io.OutputStream out = ctx.getContentResolver().openOutputStream(uri)) {
                    if (out == null) return false;
                    out.write(bytes);
                }
                values.clear();
                values.put(android.provider.MediaStore.Downloads.IS_PENDING, 0);
                ctx.getContentResolver().update(uri, values, null, null);
                return true;
            } else {
                downloads = android.os.Environment.getExternalStoragePublicDirectory(
                    android.os.Environment.DIRECTORY_DOWNLOADS);
                if (!downloads.exists()) downloads.mkdirs();
                java.io.File out = new java.io.File(downloads, filename);
                try (java.io.FileOutputStream fos = new java.io.FileOutputStream(out)) {
                    fos.write(bytes);
                }
                // Notifier le média scanner
                android.content.Intent scan = new android.content.Intent(
                    android.content.Intent.ACTION_MEDIA_SCANNER_SCAN_FILE);
                scan.setData(android.net.Uri.fromFile(out));
                ctx.sendBroadcast(scan);
                return true;
            }
        } catch (Exception e) {
            return false;
        }
    }

@JavascriptInterface
    public String loadGalleryImage(String key) {
        try {
            if (key == null || !key.startsWith("gallery:")) return "";
            String rel = key.substring("gallery:".length());
            File f = new File(ctx.getFilesDir(), "gallery/" + rel);
            if (!f.isFile() || f.length() < 100) return "";
            byte[] bytes = new byte[(int) f.length()];
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            int n = in.read(bytes);
            in.close();
            if (n <= 0) return "";
            String b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception e) {
            return "";
        }
    }

    /** Toutes les images enregistrées dans l'appli (privées, hors galerie du téléphone), de la plus ancienne à la plus récente. */
    @JavascriptInterface
    public String listGalleryFiles() {
        org.json.JSONArray out = new org.json.JSONArray();
        try {
            File root = new File(ctx.getFilesDir(), "gallery");
            File[] dirs = root.listFiles(File::isDirectory);
            java.util.List<File> all = new java.util.ArrayList<>();
            if (dirs != null) for (File d : dirs) {
                File[] fs = d.listFiles((dd, n) -> n.endsWith(".jpg") || n.endsWith(".png") || n.endsWith(".webp"));
                if (fs != null) for (File f : fs) if (f.length() >= 100) all.add(f);
            }
            java.util.Collections.sort(all, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            for (File f : all) {
                JSONObject o = new JSONObject();
                o.put("k", "gallery:" + f.getParentFile().getName() + "/" + f.getName());
                o.put("t", f.lastModified());
                out.put(o);
            }
        } catch (Exception ignored) {}
        return out.toString();
    }

    // ---------- Stockage illimité : les grosses données de l'appli vont dans des fichiers privés ----------
    private File kvFile(String key) {
        try {
            String name = java.net.URLEncoder.encode(key == null ? "" : key, "UTF-8").replace("*", "%2A");
            if (name.length() > 200) name = name.substring(0, 160) + "_" + Integer.toHexString(key.hashCode());
            return new File(new File(ctx.getFilesDir(), "kv"), name);
        } catch (Exception e) { return null; }
    }

    @JavascriptInterface
    public boolean kvWrite(String key, String value) {
        File f = kvFile(key);
        if (f == null) return false;
        File tmp = null;
        try {
            File dir = f.getParentFile();
            if (!dir.exists()) dir.mkdirs();
            tmp = new File(dir, f.getName() + ".tmp");
            try (FileOutputStream fos = new FileOutputStream(tmp)) {
                fos.write((value == null ? "" : value).getBytes(StandardCharsets.UTF_8));
                fos.getFD().sync();
            }
            // Conversation qui rétrécit d'un coup (souvent : relue vide à cause d'une lecture ratée, puis réécrite avec
            // un seul message) : la version longue est gardée à part (.keep) pour pouvoir la restaurer.
            final long newLen = (value == null ? 0 : value.getBytes(StandardCharsets.UTF_8).length);
            if (key != null && key.startsWith("lea.chat.") && f.isFile() && f.length() > 3000 && newLen < f.length() * 0.6) {
                File keep = new File(dir, f.getName() + ".keep");
                if (!keep.isFile() || keep.length() < f.length()) copyFile(f, keep);
            }
            // Jamais de fenêtre sans fichier : l'ancien devient .bak, le nouveau prend sa place,
            // et en cas d'échec on remet l'ancien (avant : supprimé d'abord → conversation perdue si le renommage échouait)
            File bak = new File(dir, f.getName() + ".bak");
            if (f.exists()) { if (bak.exists()) bak.delete(); if (!f.renameTo(bak)) { copyFile(f, bak); } }
            if (tmp.renameTo(f)) return true;
            copyFile(tmp, f);
            tmp.delete();
            if (f.isFile() && f.length() == (value == null ? 0 : value.getBytes(StandardCharsets.UTF_8).length)) return true;
            if (bak.isFile()) { f.delete(); bak.renameTo(f); }
            return false;
        } catch (Exception e) {
            if (tmp != null) try { tmp.delete(); } catch (Exception ignored) {}
            return false;
        }
    }

    /** Renvoie la valeur, ou la chaîne spéciale "\u0000none" si absente. */
    @JavascriptInterface
    public String kvRead(String key) {
        File f = kvFile(key);
        if (f == null) return "\u0000none";
        File bak = new File(f.getParentFile(), f.getName() + ".bak");
        // Fichier absent mais copie .bak présente (écriture interrompue) : on lit la copie
        if (!f.isFile()) { if (!bak.isFile()) return "\u0000none"; f = bak; }
        for (int attempt = 0; attempt < 2; attempt++) {
            try (java.io.FileInputStream in = new java.io.FileInputStream(f)) {
                byte[] bytes = new byte[(int) f.length()];
                int off = 0, n;
                while (off < bytes.length && (n = in.read(bytes, off, bytes.length - off)) > 0) off += n;
                return new String(bytes, 0, off, StandardCharsets.UTF_8);
            } catch (Throwable e) {
                // Lecture ratée (mémoire, fichier occupé) : ce n'est PAS « absent » — l'appli ne doit pas l'écraser
                if (attempt == 0 && bak.isFile() && f != bak) { f = bak; continue; }
            }
        }
        return "\u0000error";
    }

    /** Copie de secours d'une valeur : which = "bak" (avant-dernière écriture) ou "keep" (plus longue version gardée). */
    @JavascriptInterface
    public String kvReadAlt(String key, String which) {
        File f = kvFile(key);
        if (f == null || !("bak".equals(which) || "keep".equals(which))) return "\u0000none";
        File alt = new File(f.getParentFile(), f.getName() + "." + which);
        if (!alt.isFile() || alt.length() < 2) return "\u0000none";
        try (java.io.FileInputStream in = new java.io.FileInputStream(alt)) {
            byte[] bytes = new byte[(int) alt.length()];
            int off = 0, n;
            while (off < bytes.length && (n = in.read(bytes, off, bytes.length - off)) > 0) off += n;
            return new String(bytes, 0, off, StandardCharsets.UTF_8);
        } catch (Throwable e) { return "\u0000error"; }
    }

    /** Oublie la copie longue (.keep) : conversation restaurée ou effacée volontairement. */
    @JavascriptInterface
    public void kvDropKeep(String key) {
        File f = kvFile(key);
        if (f != null) { File keep = new File(f.getParentFile(), f.getName() + ".keep"); if (keep.isFile()) keep.delete(); }
    }

    private static void copyFile(File from, File to) {
        try (java.io.FileInputStream in = new java.io.FileInputStream(from); FileOutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.getFD().sync();
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void kvDelete(String key) {
        File f = kvFile(key);
        if (f != null && f.isFile()) f.delete();
        if (f != null) { File bak = new File(f.getParentFile(), f.getName() + ".bak"); if (bak.isFile()) bak.delete(); }
        if (f != null) { File keep = new File(f.getParentFile(), f.getName() + ".keep"); if (keep.isFile()) keep.delete(); }
    }

    /** Espace utilisé par l'appli (images + données) et libre sur le téléphone, en Mo. */
    @JavascriptInterface
    public String storageInfo() {
        try {
            long used = dirSize(new File(ctx.getFilesDir(), "gallery")) + dirSize(new File(ctx.getFilesDir(), "kv"));
            JSONObject o = new JSONObject();
            o.put("usedMb", used / (1024 * 1024));
            o.put("freeMb", ctx.getFilesDir().getUsableSpace() / (1024 * 1024));
            return o.toString();
        } catch (Exception e) { return "{}"; }
    }

    private long dirSize(File d) {
        long n = 0;
        File[] fs = d.listFiles();
        if (fs != null) for (File f : fs) n += f.isDirectory() ? dirSize(f) : f.length();
        return n;
    }

    /** Modèle attitré d'un personnage : 👍 le fixe, 👎 le retire (un autre sera choisi). */
    @JavascriptInterface
    public void setPinnedModel(String charId, String model) {
        android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_models", Context.MODE_PRIVATE);
        if (model == null || model.isEmpty()) sp.edit().remove("m_" + charId).apply();
        else sp.edit().putString("m_" + charId, model).putLong("lock_" + charId, System.currentTimeMillis()).apply();
    }

    @JavascriptInterface
    public void dislikeModel(String charId, String model) {
        android.content.SharedPreferences sp = ctx.getSharedPreferences("lea_models", Context.MODE_PRIVATE);
        String bad = sp.getString("bad_" + charId, "");
        if (model != null && !model.isEmpty() && !("|" + bad + "|").contains("|" + model + "|")) bad = bad.isEmpty() ? model : bad + "|" + model;
        android.content.SharedPreferences.Editor ed = sp.edit().putString("bad_" + charId, bad);
        if (model != null && model.equals(sp.getString("m_" + charId, ""))) ed.remove("m_" + charId);
        ed.apply();
    }

    @JavascriptInterface
    public String getPinnedModel(String charId) {
        return ctx.getSharedPreferences("lea_models", Context.MODE_PRIVATE).getString("m_" + charId, "");
    }

    private int[] dataUrlSize(String data) {
        try {
            String b = data;
            int comma = b.indexOf(',');
            if (b.startsWith("data:") && comma >= 0) b = b.substring(comma + 1);
            byte[] bytes = android.util.Base64.decode(b, android.util.Base64.DEFAULT);
            android.graphics.BitmapFactory.Options o = new android.graphics.BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, o);
            if (o.outWidth > 0) return new int[] { o.outWidth, o.outHeight };
        } catch (Exception ignored) {}
        return new int[] { 512, 768 };
    }

    // ---------- Récupération des images depuis les sauvegardes (Téléchargements/LeaStudio) ----------
    /** Lance la recherche ; résultat via recoverStatus() : "pending", "done:{...}" ou "error:…". */
    @JavascriptInterface
    public String recoverFromBackups() {
        if ("pending".equals(RECOVER_STATUS)) return "pending";
        RECOVER_STATUS = "pending";
        HTTP_POOL.execute(() -> {
            int backups = 0, found = 0, saved = 0;
            try {
                java.util.Set<String> have = new java.util.HashSet<>();
                File root = new File(ctx.getFilesDir(), "gallery");
                File[] dirs = root.listFiles(File::isDirectory);
                if (dirs != null) for (File d : dirs) { File[] fs = d.listFiles(); if (fs != null) for (File f : fs) { String h = md5File(f); if (h != null) have.add(h); } }
                java.util.List<android.net.Uri> uris = new java.util.ArrayList<>();
                java.util.List<String> names = new java.util.ArrayList<>();
                if (android.os.Build.VERSION.SDK_INT >= 29) {
                    android.net.Uri col = android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    String[] proj = { android.provider.MediaStore.Downloads._ID, android.provider.MediaStore.Downloads.DISPLAY_NAME };
                    try (android.database.Cursor cur = ctx.getContentResolver().query(col, proj,
                            android.provider.MediaStore.Downloads.DISPLAY_NAME + " LIKE 'lea-studio-%'", null,
                            android.provider.MediaStore.Downloads.DATE_ADDED + " DESC")) {
                        if (cur != null) while (cur.moveToNext()) {
                            uris.add(android.content.ContentUris.withAppendedId(col, cur.getLong(0)));
                            names.add(cur.getString(1));
                        }
                    }
                } else {
                    File dl = android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DOWNLOADS);
                    for (File dir : new File[] { dl, new File(dl, "LeaStudio") }) {
                        File[] fs = dir.listFiles((dd, n) -> n.startsWith("lea-studio-"));
                        if (fs != null) for (File f : fs) { uris.add(android.net.Uri.fromFile(f)); names.add(f.getName()); }
                    }
                }
                for (int i = 0; i < uris.size() && i < 12; i++) {
                    String json = null;
                    try (InputStream in = ctx.getContentResolver().openInputStream(uris.get(i))) {
                        if (in == null) continue;
                        if (names.get(i).endsWith(".zip")) {
                            java.util.zip.ZipInputStream zin = new java.util.zip.ZipInputStream(new java.io.BufferedInputStream(in));
                            java.util.zip.ZipEntry e;
                            while ((e = zin.getNextEntry()) != null) {
                                if ("data.json".equals(e.getName())) { json = readAllUtf8(zin); break; }
                            }
                        } else if (names.get(i).endsWith(".json")) json = readAllUtf8(in);
                    } catch (Throwable readErr) { continue; }
                    if (json == null || json.indexOf("data:image") < 0) { backups++; continue; }
                    backups++;
                    try {
                        JSONObject data = new JSONObject(json).optJSONObject("data");
                        json = null;
                        if (data == null) continue;
                        java.util.Iterator<String> it = data.keys();
                        while (it.hasNext()) {
                            String k = it.next();
                            String v = data.optString(k, "");
                            if (v.indexOf("data:image") < 0) continue;
                            java.util.List<String[]> imgs = new java.util.ArrayList<>();
                            try {
                                if (k.equals("lea.char.lea")) collectDataImages(new JSONObject(v), "lea", imgs);
                                else if (k.equals("lea.cast.overrides")) {
                                    JSONObject ov = new JSONObject(v);
                                    java.util.Iterator<String> ids = ov.keys();
                                    while (ids.hasNext()) { String id = ids.next(); collectDataImages(ov.opt(id), id, imgs); }
                                } else if (k.equals("lea.imported.characters")) {
                                    JSONArray arr = new JSONArray(v);
                                    for (int j = 0; j < arr.length(); j++) { JSONObject c = arr.optJSONObject(j); if (c != null) collectDataImages(c, c.optString("id", "misc"), imgs); }
                                } else if (k.startsWith("lea.chat.")) collectDataImages(new JSONObject(v), k.substring(9), imgs);
                            } catch (Throwable parseErr) { continue; }
                            for (String[] im : imgs) {
                                found++;
                                try {
                                    String b64 = im[1].substring(im[1].indexOf(',') + 1);
                                    byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                                    if (bytes.length < 1000) continue;
                                    String h = md5Bytes(bytes);
                                    if (h == null || have.contains(h)) continue;
                                    String cid = im[0].replaceAll("[^a-zA-Z0-9_-]", "_");
                                    if (cid.isEmpty()) cid = "misc";
                                    String key = saveGalleryImage(cid, "data:image/jpeg;base64," + b64);
                                    if (key != null && key.startsWith("gallery:")) { have.add(h); saved++; }
                                } catch (Throwable one) { /* image suivante */ }
                            }
                        }
                    } catch (Throwable big) { /* sauvegarde suivante */ }
                }
                RECOVER_STATUS = "done:" + new JSONObject().put("backups", backups).put("found", found).put("saved", saved).toString();
            } catch (Throwable e) {
                RECOVER_STATUS = "error:" + JSONObject.quote(String.valueOf(e.getMessage()));
            }
        });
        return "started";
    }

    @JavascriptInterface
    public String recoverStatus() { return RECOVER_STATUS; }

    private static void collectDataImages(Object v, String id, java.util.List<String[]> out) {
        if (v instanceof String) {
            String s = (String) v;
            if (s.startsWith("data:image") && s.length() > 2000) out.add(new String[] { id, s });
        } else if (v instanceof JSONObject) {
            JSONObject o = (JSONObject) v;
            String own = o.optString("id", "");
            java.util.Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next();
                if ("deletedGallery".equals(k)) continue; // images supprimées volontairement
                collectDataImages(o.opt(k), own.isEmpty() ? id : own, out);
            }
        } else if (v instanceof JSONArray) {
            JSONArray a = (JSONArray) v;
            for (int i = 0; i < a.length(); i++) collectDataImages(a.opt(i), id, out);
        }
    }

    private static String readAllUtf8(InputStream in) throws java.io.IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        return new String(bo.toByteArray(), StandardCharsets.UTF_8);
    }

    private static String md5Bytes(byte[] b) {
        try {
            byte[] d = java.security.MessageDigest.getInstance("MD5").digest(b);
            StringBuilder sb = new StringBuilder();
            for (byte x : d) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) { return null; }
    }

    private static String md5File(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            java.security.MessageDigest md = java.security.MessageDigest.getInstance("MD5");
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) md.update(buf, 0, n);
            StringBuilder sb = new StringBuilder();
            for (byte x : md.digest()) sb.append(String.format("%02x", x));
            return sb.toString();
        } catch (Exception e) { return null; }
    }

    @JavascriptInterface
    public void deleteGalleryImage(String key) {
        try {
            if (key == null || !key.startsWith("gallery:")) return;
            String rel = key.substring("gallery:".length());
            File f = new File(ctx.getFilesDir(), "gallery/" + rel);
            if (f.isFile()) f.delete();
        } catch (Exception ignored) {}
    }

    // —— MNN Stable Diffusion 1.5 : modèle autonome téléchargé à la demande ——
    private static final String MNN_MODEL_BASE =
        "https://huggingface.co/LlamaPal/Stable-Diffusion-1.5-MNN/resolve/22d593a4acba7c28f5c53783dbc064d09d89b44f/";
    private static final String[][] MNN_MODEL_FILES = {
        {"text_encoder.mnn", "100000"},
        {"text_encoder.mnn.weight", "200000000"},
        {"tokenizer.mtok", "1000000"},
        {"unet.mnn", "1000000"},
        {"unet.mnn.weight", "800000000"},
        {"vae_decoder.mnn", "100000"},
        {"vae_decoder.mnn.weight", "40000000"},
        {"vae_encoder.mnn", "30000000"}
    };
    private volatile boolean mnnDownloadBusy = false;
    private volatile boolean mnnBusy = false;
    private volatile String mnnNote = "Modèle MNN non téléchargé";
    private volatile String mnnResult = "{\"pending\":false}";
    private volatile int mnnProgress = 0;

    private File mnnModelDir() {
        return new File(ctx.getFilesDir(), "models/mnn-sd15");
    }

    private boolean mnnModelReady() {
        File dir = mnnModelDir();
        if (!dir.isDirectory()) return false;
        for (int i = 0; i < MNN_MODEL_FILES.length - 1; i++) {
            File f = new File(dir, MNN_MODEL_FILES[i][0]);
            if (!f.isFile() || f.length() < Long.parseLong(MNN_MODEL_FILES[i][1])) return false;
        }
        return true;
    }

    @JavascriptInterface
    public String mnnStatus() {
        try {
            JSONObject o = new JSONObject();
            File dir = mnnModelDir();
            long bytes = 0;
            File[] files = dir.listFiles();
            if (files != null) for (File f : files) if (f.isFile() && !f.getName().endsWith(".part")) bytes += f.length();
            o.put("ready", mnnModelReady());
            o.put("downloading", mnnDownloadBusy);
            o.put("pending", mnnBusy);
            o.put("progress", mnnProgress);
            o.put("note", mnnNote);
            o.put("modelMb", bytes / 1048576L);
            return o.toString();
        } catch (Exception e) {
            return "{\"ready\":false,\"error\":\"statut MNN indisponible\"}";
        }
    }

    @JavascriptInterface
    public String mnnPoll() {
        try {
            JSONObject result = new JSONObject(mnnResult == null ? "{\"pending\":false}" : mnnResult);
            if (result.optBoolean("pending", false)) {
                result.put("progress", Math.max(0, Math.min(100, mnnProgress)));
                result.put("note", mnnNote);
            }
            return result.toString();
        } catch (Exception e) {
            return mnnResult == null ? "{\"pending\":false}" : mnnResult;
        }
    }

    @JavascriptInterface
    public String mnnDownloadModel() {
        if (mnnDownloadBusy) return "{\"pending\":true,\"note\":\"Téléchargement déjà en cours\"}";
        if (mnnModelReady()) return "{\"ready\":true,\"note\":\"Modèle déjà présent\"}";
        mnnDownloadBusy = true;
        mnnProgress = 0;
        mnnNote = "Préparation du modèle Stable Diffusion 1.5…";
        new Thread(() -> {
            try {
                File dir = mnnModelDir();
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Impossible de créer le dossier du modèle");
                long required = 0;
                for (String[] spec : MNN_MODEL_FILES) {
                    File part = new File(dir, spec[0] + ".part");
                    File dest = new File(dir, spec[0]);
                    long min = Long.parseLong(spec[1]);
                    if (!dest.isFile() || dest.length() < min) required += Math.max(0, min - (part.isFile() ? part.length() : 0));
                }
                if (dir.getUsableSpace() < required + 150L * 1024L * 1024L) {
                    throw new Exception("Espace insuffisant : libère environ " + ((required + 150L * 1024L * 1024L) / 1048576L) + " Mo");
                }
                for (int i = 0; i < MNN_MODEL_FILES.length; i++) {
                    downloadMnnFile(dir, MNN_MODEL_FILES[i][0], Long.parseLong(MNN_MODEL_FILES[i][1]), i + 1, MNN_MODEL_FILES.length);
                }
                if (!mnnModelReady()) throw new Exception("Pack téléchargé mais incomplet");
                mnnProgress = 100;
                mnnNote = "Modèle Stable Diffusion 1.5 prêt (environ 1,2 Go)";
            } catch (Exception e) {
                mnnNote = "Téléchargement MNN : " + String.valueOf(e.getMessage());
            } finally {
                mnnDownloadBusy = false;
            }
        }, "lea-mnn-model-download").start();
        return "{\"pending\":true,\"note\":\"Téléchargement du modèle local lancé\"}";
    }

    private void downloadMnnFile(File dir, String name, long minimumBytes, int index, int totalFiles) throws Exception {
        File dest = new File(dir, name);
        if (dest.isFile() && dest.length() >= minimumBytes) return;
        File part = new File(dir, name + ".part");
        long offset = part.isFile() ? part.length() : 0L;
        HttpURLConnection c = (HttpURLConnection) new URL(MNN_MODEL_BASE + name).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(30000);
        c.setReadTimeout(600000);
        c.setRequestProperty("User-Agent", "LeaStudio/1.0");
        if (offset > 0) c.setRequestProperty("Range", "bytes=" + offset + "-");
        int code = c.getResponseCode();
        boolean append = offset > 0 && code == HttpURLConnection.HTTP_PARTIAL;
        if (code == 416 && part.isFile() && part.length() >= minimumBytes) {
            c.disconnect();
            if (dest.exists()) dest.delete();
            if (!part.renameTo(dest)) throw new Exception("Renommage impossible : " + name);
            return;
        }
        if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
            c.disconnect();
            throw new Exception("HTTP " + code + " pour " + name);
        }
        if (!append) offset = 0;
        long totalBytes = c.getContentLengthLong();
        if (totalBytes > 0 && append) totalBytes += offset;
        try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(part, append)) {
            byte[] buf = new byte[65536];
            long got = offset;
            int n;
            while ((n = in.read(buf)) > 0) {
                out.write(buf, 0, n);
                got += n;
                if (totalBytes > 0) {
                    mnnProgress = (int) Math.min(99, (got * 100L) / totalBytes);
                    mnnNote = "Modèle MNN · fichier " + index + "/" + totalFiles + " · " + (got / 1048576L) + "/" + (totalBytes / 1048576L) + " Mo";
                } else {
                    mnnNote = "Modèle MNN · fichier " + index + "/" + totalFiles + " · " + (got / 1048576L) + " Mo";
                }
            }
            out.flush();
        } finally {
            c.disconnect();
        }
        if (!part.isFile() || part.length() < minimumBytes) throw new Exception("Fichier incomplet : " + name);
        if (dest.exists()) dest.delete();
        if (!part.renameTo(dest)) throw new Exception("Renommage impossible : " + name);
    }

    @JavascriptInterface
    public String mnnGenerate(String raw) {
        if (mnnBusy) return "{\"pending\":true,\"note\":\"Génération locale déjà en cours\"}";
        if (!mnnModelReady()) return "{\"done\":true,\"pending\":false,\"needModel\":true,\"error\":\"Télécharge d’abord le modèle local MNN (environ 1,2 Go).\"}";
        final String prompt;
        final String charId;
        final String reference;
        final boolean faceFix;
        final int steps;
        final int seed;
        try {
            JSONObject request = new JSONObject(raw == null ? "{}" : raw);
            prompt = request.optString("prompt", "").trim();
            charId = request.optString("charId", "lea").trim();
            reference = request.optString("reference", "").trim();
            faceFix = request.optBoolean("faceFix", true);
            steps = Math.max(10, Math.min(25, request.optInt("steps", 20)));
            seed = request.has("seed") ? request.optInt("seed") : (int) (System.currentTimeMillis() & 0x7fffffff);
        } catch (Exception e) {
            return "{\"done\":true,\"pending\":false,\"error\":\"Paramètres MNN invalides\"}";
        }
        if (prompt.isEmpty()) return "{\"done\":true,\"pending\":false,\"error\":\"Prompt vide\"}";
        mnnBusy = true;
        mnnResult = "{\"pending\":true}";
        mnnProgress = 0;
        mnnNote = "Initialisation du moteur MNN…";
        new Thread(() -> {
            long handle = 0;
            try {
                if (!ensureNative()) throw new Exception("Bibliothèque native MNN indisponible");
                File outDir = new File(ctx.getFilesDir(), "mnn-output");
                if (!outDir.exists()) outDir.mkdirs();
                File out = new File(outDir, "image-" + System.currentTimeMillis() + ".png");
                mnnNote = "Chargement du modèle sur le GPU…";
                handle = nativeMnnCreate(mnnModelDir().getAbsolutePath(), 3, 0);
                String engine = "mnn_opencl";
                if (handle == 0) {
                    mnnNote = "OpenCL indisponible : essai sur CPU…";
                    handle = nativeMnnCreate(mnnModelDir().getAbsolutePath(), 0, 0);
                    engine = "mnn_cpu";
                }
                if (handle == 0) throw new Exception("MNN n’a pas réussi à charger le modèle (GPU et CPU).");
                String nativeResult = nativeMnnGenerate(handle, prompt, out.getAbsolutePath(), steps, seed);
                if (!"OK".equals(nativeResult)) throw new Exception(nativeResult);
                mnnProgress = Math.max(mnnProgress, 92);
                mnnNote = "Finition du rendu local…";
                if (!out.isFile() || out.length() < 1000) throw new Exception("MNN n’a pas produit d’image valide.");
                byte[] bytes;
                try (FileInputStream in = new FileInputStream(out); ByteArrayOutputStream buffer = new ByteArrayOutputStream()) {
                    byte[] chunk = new byte[65536];
                    int n;
                    while ((n = in.read(chunk)) > 0) buffer.write(chunk, 0, n);
                    bytes = buffer.toByteArray();
                }
                android.graphics.Bitmap decoded = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (decoded == null) throw new Exception("Image PNG MNN illisible.");
                ByteArrayOutputStream jpegBytes = new ByteArrayOutputStream();
                try { decoded.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, jpegBytes); }
                finally { decoded.recycle(); }
                String dataUrl = "data:image/jpeg;base64," + android.util.Base64.encodeToString(jpegBytes.toByteArray(), android.util.Base64.NO_WRAP);
                boolean faceFixed = false;
                if (faceFix && reference.length() > 100) {
                    mnnProgress = Math.max(mnnProgress, 96);
                    mnnNote = "Finition · alignement du visage de référence…";
                    String faceB64 = composeFaceOnto(dataUrl, reference);
                    if (faceB64 != null && faceB64.length() > 100) {
                        dataUrl = "data:image/jpeg;base64," + faceB64;
                        faceFixed = true;
                    }
                }
                mnnProgress = Math.max(mnnProgress, 98);
                mnnNote = "Enregistrement de l’image dans la galerie…";
                String key = null;
                try { key = saveGalleryImage(charId.isEmpty() ? "lea" : charId, dataUrl); } catch (Exception ignored) {}
                JSONObject result = new JSONObject();
                result.put("done", true);
                result.put("pending", false);
                result.put("engine", engine);
                result.put("url", key != null && key.startsWith("gallery:") ? key : dataUrl);
                result.put("width", 512);
                result.put("height", 512);
                result.put("steps", steps);
                result.put("seed", seed);
                result.put("faceFixed", faceFixed);
                mnnResult = result.toString();
                mnnProgress = 100;
                mnnNote = faceFixed
                    ? "Image prête · visage de référence appliqué · " + (engine.equals("mnn_opencl") ? "GPU OpenCL" : "CPU")
                    : "Image prête · " + (engine.equals("mnn_opencl") ? "GPU OpenCL" : "CPU");
                try { out.delete(); } catch (Exception ignored) {}
            } catch (Exception e) {
                try {
                    JSONObject result = new JSONObject();
                    result.put("done", true);
                    result.put("pending", false);
                    result.put("error", String.valueOf(e.getMessage()));
                    mnnResult = result.toString();
                } catch (Exception ignored) {
                    mnnResult = "{\"done\":true,\"pending\":false,\"error\":\"Échec MNN\"}";
                }
                mnnNote = "Échec de la génération locale : " + String.valueOf(e.getMessage());
            } finally {
                if (handle != 0) {
                    try { nativeMnnRelease(handle); } catch (Throwable ignored) {}
                }
                mnnBusy = false;
            }
        }, "lea-mnn-generation").start();
        return "{\"pending\":true,\"note\":\"Génération MNN lancée\"}";
    }

    public void onMnnProgress(int progress) {
        // Réserve les 10 derniers points à la finition faciale et à l'enregistrement.
        mnnProgress = Math.max(0, Math.min(90, Math.round(Math.max(0, Math.min(100, progress)) * 0.9f)));
        mnnNote = "Génération locale MNN · " + mnnProgress + "%";
    }

    @JavascriptInterface
    public String deviceInfo() {
        try {
            ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            if (am != null) am.getMemoryInfo(mi);
            JSONObject o = new JSONObject();
            o.put("ramMb", mi.totalMem / (1024 * 1024));
            o.put("availMb", mi.availMem / (1024 * 1024));
            o.put("lowRam", am != null && am.isLowRamDevice());
            o.put("modelReady", modelReady());
            o.put("nativeOk", nativeOk);
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
    }

    private volatile String dlStatus = "idle";

    @JavascriptInterface
    public String downloadStatus() {
        return dlStatus;
    }

    @JavascriptInterface
    public String downloadPack(String url) {
        dlStatus = "préparation…";
        new Thread(() -> {
            try {
                File dir = new File(ctx.getFilesDir(), "models/sd15");
                if (!dir.exists()) dir.mkdirs();
                String custom = url == null ? "" : url.trim();
                String[][] files;
                if (custom.startsWith("https://")) {
                    files = new String[][]{ { custom, "pack.bin" } };
                } else {
                    files = new String[][]{
                        { "https://github.com/wangzhaode/mnn-stable-diffusion/releases/download/v0.1/text_encoder.mnn", "clip.bin" },
                        { "https://github.com/wangzhaode/mnn-stable-diffusion/releases/download/v0.1/vae_decoder.mnn", "vae_decoder.bin" },
                        { "https://github.com/wangzhaode/mnn-stable-diffusion/releases/download/v0.1/unet.mnn", "unet.bin" }
                    };
                }
                for (int i = 0; i < files.length; i++) {
                    File dest = new File(dir, files[i][1]);
                    if (dest.isFile() && dest.length() > 1024L * 1024L) {
                        dlStatus = "déjà là : " + files[i][1];
                        continue;
                    }
                    downloadOne(files[i][0], dest, i + 1, files.length);
                }
                dlStatus = modelReady() ? "pack OK. Relance Générer en Local." : "téléchargé, fichiers incomplets";
            } catch (Exception e) {
                dlStatus = "échec: " + e.getMessage();
            }
        }).start();
        return "téléchargement lancé";
    }

    private void downloadOne(String src, File dest, int idx, int total) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(src).openConnection();
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(25000);
        c.setReadTimeout(120000);
        c.setRequestProperty("User-Agent", "lea-studio");
        int code = c.getResponseCode();
        if (code >= 300 && code < 400) {
            String loc = c.getHeaderField("Location");
            c.disconnect();
            c = (HttpURLConnection) new URL(loc).openConnection();
            c.setInstanceFollowRedirects(true);
            c.setRequestProperty("User-Agent", "lea-studio");
        }
        long totalBytes = c.getContentLength();
        InputStream in = c.getInputStream();
        File tmp = new File(dest.getAbsolutePath() + ".part");
        FileOutputStream out = new FileOutputStream(tmp);
        byte[] buf = new byte[65536];
        long n = 0;
        int r;
        while ((r = in.read(buf)) > 0) {
            out.write(buf, 0, r);
            n += r;
            String pct = totalBytes > 0 ? (n * 100 / totalBytes) + "%" : (n / 1024 / 1024) + " Mo";
            dlStatus = "fichier " + idx + "/" + total + " " + dest.getName() + " " + pct;
        }
        out.close();
        in.close();
        if (dest.exists()) dest.delete();
        tmp.renameTo(dest);
    }

    private volatile boolean localBusy = false;
    private volatile String localJson = "{\"pending\":true}";

    @JavascriptInterface
    public String localStatus() {
        return localJson;
    }

    private static final String LOCAL_DREAM_PKG = "io.github.xororz.localdream";

    @JavascriptInterface
    public String isLocalDreamInstalled() {
        try {
            ctx.getPackageManager().getPackageInfo(LOCAL_DREAM_PKG, 0);
            return "{\"installed\":true,\"package\":\"" + LOCAL_DREAM_PKG + "\"}";
        } catch (Exception e) {
            return "{\"installed\":false}";
        }
    }

    /** Ouvre Local Dream, ou le Play Store / GitHub si absent. */
    @JavascriptInterface
    public String openLocalDream() {
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent launch = pm.getLaunchIntentForPackage(LOCAL_DREAM_PKG);
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launch);
                return "{\"ok\":true,\"action\":\"launch\"}";
            }
            Intent market = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + LOCAL_DREAM_PKG));
            market.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                ctx.startActivity(market);
                return "{\"ok\":true,\"action\":\"playstore\"}";
            } catch (Exception e) {
                Intent web = new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + LOCAL_DREAM_PKG));
                web.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(web);
                return "{\"ok\":true,\"action\":\"web\"}";
            }
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
        }
    }

    /**
     * API officielle Local Dream : 127.0.0.1:8081 POST /generate (SSE).
     * Prérequis : Local Dream ouvert + modèle chargé (le backend démarre après).
     * complete.image = RGB brut base64 → JPEG.
     */
    private volatile boolean ldBusy = false;
    private volatile String ldJson = "{\"pending\":false}";

    @JavascriptInterface
    public String localDreamStatus() {
        return ldJson;
    }

    /** Probe rapide : le backend Local Dream écoute-t-il sur :8081 ? */
    @JavascriptInterface
    public String localDreamProbe() {
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:8081/tokenize").openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(2000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            byte[] b = "{\"prompt\":\"test\"}".getBytes(StandardCharsets.UTF_8);
            c.getOutputStream().write(b);
            int code = c.getResponseCode();
            c.disconnect();
            JSONObject o = new JSONObject();
            o.put("ok", code >= 200 && code < 500);
            o.put("code", code);
            o.put("port", 8081);
            return o.toString();
        } catch (Exception e) {
            try {
                JSONObject o = new JSONObject();
                o.put("ok", false);
                o.put("error", String.valueOf(e.getMessage()));
                boolean installed = false;
                try { ctx.getPackageManager().getPackageInfo(LOCAL_DREAM_PKG, 0); installed = true; } catch (Exception ignored) {}
                o.put("installed", installed);
                return o.toString();
            } catch (Exception e2) {
                return "{\"ok\":false}";
            }
        }
    }

    @JavascriptInterface
    public String copyText(String text) {
        try {
            android.content.ClipboardManager cm = (android.content.ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
            if (cm != null) {
                cm.setPrimaryClip(android.content.ClipData.newPlainText("prompt", text == null ? "" : text));
                return "{\"ok\":true}";
            }
        } catch (Exception ignored) {}
        return "{\"ok\":false}";
    }

    /**
     * Lance la génération Local Dream en arrière-plan (API 127.0.0.1:8081).
     * Prérequis : Local Dream au premier plan ou en arrière-plan AVEC modèle chargé
     * (le serveur :8081 ne démarre qu'après chargement du modèle).
     */
    @JavascriptInterface
    public String localDreamGenerate(String prompt) {
        final String p = prompt == null ? "a woman" : prompt;
        if (ldBusy) {
            return "{\"pending\":true,\"note\":\"déjà en cours\"}";
        }
        // Probe d'abord
        try {
            HttpURLConnection c = (HttpURLConnection) new URL("http://127.0.0.1:8081/tokenize").openConnection();
            c.setConnectTimeout(1500);
            c.setReadTimeout(2000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            c.getOutputStream().write("{\"prompt\":\"hi\"}".getBytes(StandardCharsets.UTF_8));
            int code = c.getResponseCode();
            c.disconnect();
            if (code < 200 || code >= 500) {
                return ldFail("Backend :8081 répond HTTP " + code + ". Recharge le modèle dans Local Dream.");
            }
        } catch (Exception e) {
            return ldFail("127.0.0.1:8081 inaccessible. Étapes : 1) Ouvre Local Dream 2) Choisis et CHARGE un modèle jusqu'à l'écran de génération 3) Reviens ici sans forcer l'arrêt de Local Dream 4) Génère. Prompt copié si possible.");
        }

        ldBusy = true;
        ldJson = "{\"pending\":true,\"note\":\"génération Local Dream…\"}";
        new Thread(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("prompt", p);
                body.put("negative_prompt", "child, teen, underage, cartoon, anime, deformed, blurry, low quality");
                // Qualité : 512 (pas 256). Sur NPU, la taille doit matcher le modèle chargé.
                body.put("steps", 28);
                body.put("cfg", 7.0);
                body.put("width", 512);
                body.put("height", 768);
                body.put("size", 512);
                body.put("scheduler", "dpm_karras");
                byte[] payload = body.toString().getBytes(StandardCharsets.UTF_8);

                HttpURLConnection post = (HttpURLConnection) new URL("http://127.0.0.1:8081/generate").openConnection();
                post.setConnectTimeout(5000);
                post.setReadTimeout(300000);
                post.setRequestMethod("POST");
                post.setDoOutput(true);
                post.setRequestProperty("Content-Type", "application/json");
                post.setRequestProperty("Accept", "text/event-stream");
                post.getOutputStream().write(payload);

                int pc = post.getResponseCode();
                InputStream in = (pc >= 200 && pc < 300) ? post.getInputStream() : post.getErrorStream();
                if (in == null) {
                    ldJson = ldFail("HTTP " + pc + " vide");
                    return;
                }

                BufferedReader br = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
                String line;
                String currentEvent = "";
                StringBuilder dataBuf = new StringBuilder();
                String completeJson = null;
                String errorMsg = null;
                int step = 0;

                while ((line = br.readLine()) != null) {
                    if (line.startsWith("event:")) {
                        currentEvent = line.substring(6).trim();
                        dataBuf.setLength(0);
                    } else if (line.startsWith("data:")) {
                        String d = line.substring(5).trim();
                        if (dataBuf.length() > 0) dataBuf.append('\n');
                        dataBuf.append(d);
                    } else if (line.isEmpty() && dataBuf.length() > 0) {
                        String data = dataBuf.toString();
                        dataBuf.setLength(0);
                        if (data.contains("\"type\":\"progress\"") || "progress".equals(currentEvent)) {
                            try {
                                JSONObject pr = new JSONObject(data);
                                step = pr.optInt("step", step);
                                int total = pr.optInt("total_steps", 20);
                                ldJson = "{\"pending\":true,\"note\":\"Local Dream step " + step + "/" + total + "\"}";
                            } catch (Exception ignored) {}
                        }
                        if ("complete".equals(currentEvent) || data.contains("\"type\":\"complete\"")) {
                            completeJson = data;
                            break;
                        }
                        if ("error".equals(currentEvent) || data.contains("\"type\":\"error\"")) {
                            try { errorMsg = new JSONObject(data).optString("message", data); }
                            catch (Exception e) { errorMsg = data; }
                            break;
                        }
                    }
                }
                br.close();
                post.disconnect();

                if (errorMsg != null) {
                    ldJson = ldFail("Local Dream: " + errorMsg);
                    return;
                }
                if (completeJson == null) {
                    ldJson = ldFail("Pas d'image complete. Garde Local Dream ouvert pendant la génération.");
                    return;
                }
                JSONObject done = new JSONObject(completeJson);
                String rgbB64 = done.optString("image", "");
                int w = done.optInt("width", 512);
                int h = done.optInt("height", 512);
                int ch = done.optInt("channels", 3);
                String dataUrl = rgbBase64ToJpegDataUrl(rgbB64, w, h, ch);
                if (dataUrl == null) {
                    ldJson = ldFail("Conversion RGB→JPEG échouée (données invalides)");
                    return;
                }
                // Éviter limite Binder (~1 Mo) : écrire sur disque, renvoyer gallery:
                String key = null;
                try {
                    key = saveGalleryImage("lea", dataUrl);
                } catch (Exception ignored) {}
                JSONObject o = new JSONObject();
                if (key != null && key.startsWith("gallery:")) {
                    o.put("url", key);
                } else {
                    // fallback compressé si petit
                    if (dataUrl.length() < 700000) o.put("url", dataUrl);
                    else {
                        ldJson = ldFail("Image trop grosse pour le pont JS et écriture disque échouée");
                        return;
                    }
                }
                o.put("engine", "local_dream");
                o.put("done", true);
                o.put("pending", false);
                ldJson = o.toString();
            } catch (Exception e) {
                ldJson = ldFail(String.valueOf(e.getMessage()));
            } finally {
                ldBusy = false;
            }
        }, "lea-localdream").start();

        try {
            JSONObject o = new JSONObject();
            o.put("pending", true);
            o.put("note", "Local Dream lancé (ne quitte pas Local Dream)");
            return o.toString();
        } catch (Exception e) {
            return "{\"pending\":true}";
        }
    }

    private String ldFail(String msg) {
        try {
            JSONObject o = new JSONObject();
            o.put("done", true);
            o.put("pending", false);
            o.put("error", msg);
            boolean installed = false;
            try { ctx.getPackageManager().getPackageInfo(LOCAL_DREAM_PKG, 0); installed = true; } catch (Exception ignored) {}
            o.put("installed", installed);
            o.put("hint", installed ? "open" : "install");
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + String.valueOf(msg).replace("\"", "'") + "\",\"done\":true}";
        }
    }

    /** Décode image Local Dream : PNG/JPEG base64 OU RGB brut. */
    private String rgbBase64ToJpegDataUrl(String b64, int w, int h, int channels) {
        try {
            if (b64 == null || b64.isEmpty()) return null;
            // Nettoyer espaces / retours ligne SSE
            b64 = b64.replace("\n", "").replace("\r", "").replace(" ", "");
            byte[] raw = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
            if (raw == null || raw.length < 100) return null;

            // PNG magic
            if (raw.length > 8 && (raw[0] & 0xff) == 0x89 && raw[1] == 0x50 && raw[2] == 0x4E && raw[3] == 0x47) {
                String out = android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
                return "data:image/png;base64," + out;
            }
            // JPEG magic
            if ((raw[0] & 0xff) == 0xFF && (raw[1] & 0xff) == 0xD8) {
                String out = android.util.Base64.encodeToString(raw, android.util.Base64.NO_WRAP);
                return "data:image/jpeg;base64," + out;
            }

            if (w <= 0) w = 512;
            if (h <= 0) h = 512;
            if (channels < 3) channels = 3;

            int need = w * h * channels;
            // Si taille incohérente, tenter d'inférer depuis la longueur (RGB)
            if (raw.length < need) {
                // essayer square
                int px = raw.length / 3;
                int side = (int) Math.sqrt(px);
                if (side * side * 3 == raw.length) {
                    w = h = side;
                    channels = 3;
                    need = raw.length;
                } else if (raw.length % 3 == 0) {
                    // garder w, recalculer h
                    h = (raw.length / 3) / Math.max(1, w);
                    if (h < 8) return null;
                    channels = 3;
                    need = w * h * 3;
                } else {
                    return null;
                }
            }

            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888);
            int[] pixels = new int[w * h];
            boolean allWhite = true;
            boolean allBlack = true;
            for (int i = 0; i < w * h; i++) {
                int o = i * channels;
                int R = raw[o] & 0xff;
                int G = raw[o + 1] & 0xff;
                int B = raw[o + 2] & 0xff;
                if (R < 250 || G < 250 || B < 250) allWhite = false;
                if (R > 5 || G > 5 || B > 5) allBlack = false;
                pixels[i] = 0xff000000 | (R << 16) | (G << 8) | B;
            }
            // Image toute blanche/noire = souvent mauvais décodage → essayer BitmapFactory
            if (allWhite || allBlack) {
                try {
                    android.graphics.Bitmap decoded = android.graphics.BitmapFactory.decodeByteArray(raw, 0, raw.length);
                    if (decoded != null) {
                        java.io.ByteArrayOutputStream baos2 = new java.io.ByteArrayOutputStream();
                        decoded.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos2);
                        decoded.recycle();
                        return "data:image/jpeg;base64," + android.util.Base64.encodeToString(baos2.toByteArray(), android.util.Base64.NO_WRAP);
                    }
                } catch (Exception ignored) {}
            }
            bmp.setPixels(pixels, 0, w, 0, 0, w, h);
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, baos);
            bmp.recycle();
            return "data:image/jpeg;base64," + android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP);
        } catch (Exception e) {
            return null;
        }
    }

    @JavascriptInterface
    public String bridgeInfo() {
        try {
            JSONObject o = new JSONObject();
            o.put("downloadSdCppModel", true);
            o.put("downloadStatus", true);
            o.put("sdCppGenerate", true);
            o.put("localDreamGenerate", true);
            o.put("openLocalDream", true);
            File dir = new File(ctx.getFilesDir(), "models/sdcpp");
            File model = findSdModel(dir);
            o.put("sdModel", model != null ? model.getName() : "");
            o.put("sdModelMb", model != null ? model.length() / 1048576 : 0);
            o.put("dlStatus", dlStatus);
            return o.toString();
        } catch (Exception e) {
            return "{}";
        }
    }


    // —— stable-diffusion.cpp (binaire CLI extrait des assets) ——
    private volatile boolean sdBusy = false;
    private volatile boolean sdPackDownloadBusy = false;
    private volatile String sdJson = "{\"pending\":false}";

    @JavascriptInterface
    public String sdCppStatus() {
        try {
            File bin = nativeSdBinary() != null ? nativeSdBinary() : new File(ctx.getFilesDir(), "bin/sd");
            File dir = new File(ctx.getFilesDir(), "models/sdcpp");
            File model = findSdModel(dir);
            boolean hasAsset = false;
            try {
                String[] list = ctx.getAssets().list("native");
                if (list != null) {
                    for (String s : list) {
                        if (s.startsWith("sd")) hasAsset = true;
                    }
                }
            } catch (Exception ignored) {}
            JSONObject o = new JSONObject();
            if (bin.isFile() && bin.length() > 50_000L) {
                makeExecutable(bin);
            }
            boolean hasBinFile = bin.isFile() && bin.length() > 50_000L;
            // canExecute() est peu fiable sur certains OEM : taille OK = on tente
            boolean hasBin = hasBinFile;
            o.put("native", hasBin || hasAsset);
            o.put("binary", hasBin);
            o.put("binaryFile", hasBinFile);
            o.put("binarySize", hasBinFile ? bin.length() : 0);
            // Prêt UNIQUEMENT si binaire exécutable + modèle
            o.put("ready", hasBin && model != null && model.length() > 30_000_000L);
            o.put("downloading", sdPackDownloadBusy);
            o.put("downloadStatus", dlStatus);
            o.put("model", model != null ? model.getName() : "");
            o.put("upgrade", model != null && isBaseSdModel(model));
            o.put("modelMb", model != null ? model.length() / (1024 * 1024) : 0);
            o.put("path", dir.getAbsolutePath());
            o.put("binPath", bin.getAbsolutePath());
            if (!hasBinFile && !hasAsset) {
                o.put("note", "Binaire sd.cpp absent. « Pack SD.cpp » télécharge binaire + modèle.");
                o.put("needBinary", true);
            } else if (hasBinFile && !hasBin) {
                o.put("note", "Fichier binaire présent mais non exécutable. Relance Pack SD.cpp.");
                o.put("needBinary", true);
            } else if (!hasBin && hasAsset) {
                o.put("note", "Binaire en assets — extraction au 1er lancement via Pack SD.cpp.");
                o.put("needBinary", true);
            } else if (model == null) {
                o.put("note", "Binaire OK (" + (bin.length()/1024) + " Ko). Manque le modèle GGUF → Pack SD.cpp.");
                o.put("needModel", true);
            } else {
                o.put("note", "Prêt : " + model.getName() + " + binaire " + (bin.length()/1024) + " Ko");
            }
            return o.toString();
        } catch (Exception e) {
            return "{\"ready\":false,\"native\":false,\"error\":\"" + String.valueOf(e.getMessage()).replace("\"", "'") + "\"}";
        }
    }

    @JavascriptInterface
    public String sdCppPoll() {
        return sdJson;
    }

    private File findSdModel(File dir) {
        if (dir == null || !dir.isDirectory()) return null;
        File[] files = dir.listFiles();
        if (files == null) return null;
        File best = null;
        for (File f : files) {
            if (!f.isFile()) continue;
            String n = f.getName().toLowerCase();
            if (!(n.endsWith(".gguf") || n.endsWith(".safetensors") || n.endsWith(".ckpt"))) continue;
            if (f.length() < 30_000_000L) continue;
            // Le modèle photoréaliste (Realistic Vision) passe devant le SD 1.5 de base, quelle que soit la taille
            if (best == null || (isBaseSdModel(best) && !isBaseSdModel(f)) || (isBaseSdModel(best) == isBaseSdModel(f) && f.length() > best.length())) best = f;
        }
        return best;
    }

    /** SD 1.5 « de base » (premier pack) : visages déformés, corps approximatifs, nudité fréquente. */
    private static boolean isBaseSdModel(File f) {
        String n = f == null ? "" : f.getName().toLowerCase();
        return n.contains("v1-5") || n.contains("v1_5") || n.contains("stable-diffusion-v1");
    }

    /** Modèle photo du pack : Realistic Vision 6 (SD 1.5 affiné pour les photos de personnes), GGUF Q4_0, 1,6 Go. */
    private static final String SD_REALISTIC_URL =
        "https://huggingface.co/second-state/Realistic_Vision_V6.0_B1-GGUF/resolve/main/realisticVisionV60B1_v51HyperVAE-Q4_0.gguf";

    /** Extrait assets/native/sd-arm64 → filesDir/bin/sd */
    /** Binaire livré dans l'APK comme bibliothèque native : seul emplacement exécutable sur Android 10+ (sinon error 13). */
    private File nativeSdBinary() {
        try {
            File f = new File(ctx.getApplicationInfo().nativeLibraryDir, "libsdcli.so");
            return f.isFile() && f.length() > 100_000 ? f : null;
        } catch (Exception e) {
            return null;
        }
    }

    private File ensureSdBinary() throws Exception {
        File nat = nativeSdBinary();
        if (nat != null) return nat;
        File dir = new File(ctx.getFilesDir(), "bin");
        if (!dir.exists()) dir.mkdirs();
        File out = new File(dir, "sd");
        if (out.isFile() && out.length() > 100_000) {
            if (makeExecutable(out)) return out;
            // Fichier corrompu / non exécutable → retélécharger
            out.delete();
        }

        // 1) Assets APK
        String[] candidates = { "native/sd-arm64", "native/sd", "bin/sd-arm64" };
        InputStream in = null;
        for (String c : candidates) {
            try {
                in = ctx.getAssets().open(c);
                break;
            } catch (Exception ignored) {}
        }
        if (in != null) {
            FileOutputStream fos = new FileOutputStream(out);
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) fos.write(buf, 0, n);
            fos.close();
            in.close();
            out.setExecutable(true, false);
            out.setReadable(true, false);
            try {
                Runtime.getRuntime().exec(new String[]{"chmod", "755", out.getAbsolutePath()}).waitFor();
            } catch (Exception ignored) {}
            if (out.isFile() && out.length() > 100_000) return out;
        }

        // 2) Téléchargement depuis releases lea-studio (binaire arm64 précompilé CI)
        String[] urls = new String[] {
            "https://github.com/davidc2115/lea-studio/releases/latest/download/sd-arm64",
            "https://github.com/davidc2115/lea-studio/releases/download/sd-bin/sd-arm64"
        };
        Exception last = null;
        for (String u : urls) {
            try {
                sdJson = "{\"pending\":true,\"note\":\"telechargement binaire sd.cpp...\"}";
                HttpURLConnection c = (HttpURLConnection) new URL(u).openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(300000);
                c.setInstanceFollowRedirects(true);
                c.setRequestProperty("User-Agent", "LeaStudio/1.0");
                c.connect();
                int code = c.getResponseCode();
                int redirects = 0;
                while (code >= 300 && code < 400 && redirects < 5) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    if (loc == null) break;
                    c = (HttpURLConnection) new URL(loc).openConnection();
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(300000);
                    c.setInstanceFollowRedirects(true);
                    c.setRequestProperty("User-Agent", "LeaStudio/1.0");
                    c.connect();
                    code = c.getResponseCode();
                    redirects++;
                }
                if (code != 200) {
                    c.disconnect();
                    last = new Exception("HTTP " + code + " " + u);
                    continue;
                }
                File tmp = new File(dir, "sd.part");
                FileOutputStream fos = new FileOutputStream(tmp);
                InputStream is = c.getInputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) fos.write(buf, 0, n);
                fos.close();
                is.close();
                c.disconnect();
                if (tmp.length() < 100_000) {
                    tmp.delete();
                    last = new Exception("binaire trop petit");
                    continue;
                }
                if (out.exists()) out.delete();
                if (!tmp.renameTo(out)) {
                    // copy fallback
                    FileInputStream fis = new FileInputStream(tmp);
                    FileOutputStream fos2 = new FileOutputStream(out);
                    while ((n = fis.read(buf)) > 0) fos2.write(buf, 0, n);
                    fos2.close();
                    fis.close();
                    tmp.delete();
                }
                makeExecutable(out);
                if (out.isFile() && out.length() > 100_000) return out;
            } catch (Exception e) {
                last = e;
            }
        }
        throw new Exception(
            "Binaire sd.cpp introuvable (release sd-bin). " +
            (last != null ? last.getMessage() : "404") +
            " Relance Pack SD.cpp après le prochain build CI, ou choisis Horde."
        );
    }

        @JavascriptInterface
    public String downloadSdModel(String url) {
        return downloadSdCppModel(url);
    }

    @JavascriptInterface
    public String downloadSdCppModel(String url) {
        if (sdPackDownloadBusy) return "Téléchargement du pack SD.cpp déjà en cours.";
        File existingDir = new File(ctx.getFilesDir(), "models/sdcpp");
        File existingModel = findSdModel(existingDir);
        File existingBinary = nativeSdBinary() != null ? nativeSdBinary() : new File(ctx.getFilesDir(), "bin/sd");
        if (existingBinary.isFile() && existingBinary.length() > 100_000 && existingModel != null && !isBaseSdModel(existingModel)) {
            dlStatus = "Pack SD.cpp déjà installé.";
            return dlStatus;
        }
        final String[] fallbacks = new String[] {
            (url != null && !url.isEmpty()) ? url : null,
            SD_REALISTIC_URL,
            "https://huggingface.co/second-state/Realistic_Vision_V6.0_B1-GGUF/resolve/main/realisticVisionV60B1_v51HyperVAE-Q4_1.gguf",
            "https://huggingface.co/second-state/stable-diffusion-v1-5-GGUF/resolve/main/stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf",
            "https://huggingface.co/kostakoff/stable-diffusion-v1-5-GGUF/resolve/main/v1-5-pruned_Q4_0.gguf",
            "https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5/resolve/main/v1-5-pruned-emaonly.safetensors"
        };
        sdPackDownloadBusy = true;
        dlStatus = "Préparation du pack SD.cpp…";
        new Thread(() -> {
            try {
                // Le binaire est obligatoire : ne pas télécharger plusieurs Go de modèle s'il est indisponible.
                dlStatus = "SD.cpp : installation du binaire Android arm64…";
                try {
                    ensureSdBinary();
                } catch (Exception e) {
                    throw new Exception("Binaire SD.cpp indisponible : " + String.valueOf(e.getMessage()));
                }
                File bin = nativeSdBinary() != null ? nativeSdBinary() : new File(ctx.getFilesDir(), "bin/sd");
                if (!bin.isFile() || bin.length() < 100_000) {
                    throw new Exception("Binaire SD.cpp absent après installation.");
                }
                File dir = new File(ctx.getFilesDir(), "models/sdcpp");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("Impossible de créer le dossier du modèle.");
                File current = findSdModel(dir);
                if (current != null && !isBaseSdModel(current)) {
                    dlStatus = "Pack SD.cpp prêt : " + current.getName() + " (" + (current.length() / 1048576) + " Mo).";
                    return;
                }
                Exception last = null;
                for (String u : fallbacks) {
                    if (u == null) continue;
                    HttpURLConnection conn = null;
                    try {
                        String name = u.substring(u.lastIndexOf('/') + 1);
                        if (name.isEmpty() || !name.contains(".")) name = "model.gguf";
                        int q = name.indexOf('?');
                        if (q > 0) name = name.substring(0, q);
                        dlStatus = "SD.cpp : téléchargement du modèle " + name + "…";
                        File out = new File(dir, name);
                        File tmp = new File(dir, name + ".part");
                        conn = (HttpURLConnection) new URL(u).openConnection();
                        conn.setConnectTimeout(30000);
                        conn.setReadTimeout(600000);
                        conn.setInstanceFollowRedirects(true);
                        conn.setRequestProperty("User-Agent", "LeaStudio/1.0");
                        conn.connect();
                        int code = conn.getResponseCode();
                        int redirects = 0;
                        while (code >= 300 && code < 400 && redirects < 5) {
                            String loc = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (loc == null) break;
                            conn = (HttpURLConnection) new URL(loc).openConnection();
                            conn.setConnectTimeout(30000);
                            conn.setReadTimeout(600000);
                            conn.setInstanceFollowRedirects(true);
                            conn.setRequestProperty("User-Agent", "LeaStudio/1.0");
                            conn.connect();
                            code = conn.getResponseCode();
                            redirects++;
                        }
                        if (code >= 400) {
                            last = new Exception("HTTP " + code + " pour " + name);
                            dlStatus = last.getMessage() + " — essai du miroir suivant…";
                            continue;
                        }
                        long total = conn.getContentLengthLong(), got = 0;
                        try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmp)) {
                            byte[] buffer = new byte[65536];
                            int n;
                            while ((n = in.read(buffer)) > 0) {
                                fos.write(buffer, 0, n);
                                got += n;
                                dlStatus = total > 0
                                    ? "Modèle SD.cpp " + (got * 100 / total) + "% · " + (got / 1048576) + " / " + (total / 1048576) + " Mo"
                                    : "Modèle SD.cpp · " + (got / 1048576) + " Mo téléchargés";
                            }
                        }
                        if (out.exists()) out.delete();
                        if (!tmp.renameTo(out)) {
                            java.nio.file.Files.move(tmp.toPath(), out.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                        }
                        if (out.length() < 30_000_000L) {
                            out.delete();
                            throw new Exception("Modèle téléchargé incomplet (" + out.length() + " octets).");
                        }
                        // Mise à niveau : l'ancien SD 1.5 de base est supprimé une fois le modèle photo installé (place libérée)
                        if (!isBaseSdModel(out)) {
                            File[] olds = dir.listFiles();
                            if (olds != null) for (File o : olds) if (o.isFile() && !o.equals(out) && isBaseSdModel(o)) o.delete();
                        }
                        dlStatus = "Pack SD.cpp prêt : " + out.getName() + " (" + (out.length() / 1048576) + " Mo).";
                        return;
                    } catch (Exception e) {
                        last = e;
                        dlStatus = "Miroir SD.cpp en échec : " + String.valueOf(e.getMessage()) + " — essai suivant…";
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
                throw new Exception("Téléchargement du modèle SD.cpp impossible. " + (last != null ? last.getMessage() : "Aucun miroir disponible."));
            } catch (Exception e) {
                dlStatus = "Échec installation SD.cpp : " + String.valueOf(e.getMessage());
            } finally {
                sdPackDownloadBusy = false;
            }
        }, "lea-sd-pack-download").start();
        return "Installation du pack SD.cpp lancée.";
    }

    @JavascriptInterface
    public String sdCppGenerate(String prompt) {
        // JSON {prompt, negative, source_image, strength, steps, width, height, cfg} ou texte simple
        String p = prompt == null ? "a woman" : prompt;
        String negative = "child, teen, underage, cartoon, deformed, blurry, low quality";
        String sourceB64 = null;
        float strength = 0.55f;
        int steps = 16;
        int width = 512;
        int height = 640;
        float cfg = 7f;
        String faceRefB64 = null;
        float ipStrength = 0.75f;
        try {
            if (p.trim().startsWith("{")) {
                JSONObject j = new JSONObject(p);
                p = j.optString("prompt", p);
                if (j.has("negative") && j.optString("negative").length() > 2)
                    negative = j.optString("negative");
                if (j.has("source_image"))
                    sourceB64 = j.optString("source_image", null);
                if (j.has("strength")) strength = (float) j.optDouble("strength", 0.55);
                if (j.has("steps")) steps = j.optInt("steps", 16);
                if (j.has("width")) width = j.optInt("width", 512);
                if (j.has("height")) height = j.optInt("height", 640);
                if (j.has("cfg")) cfg = (float) j.optDouble("cfg", 7);
                if (j.has("face_ref")) faceRefB64 = j.optString("face_ref", null);
                if (j.has("ip_strength")) ipStrength = (float) j.optDouble("ip_strength", 0.75);
            }
        } catch (Exception ignored) {}
        if (sdBusy) return "{\"pending\":true,\"note\":\"déjà en cours\"}";
        File modelDir = new File(ctx.getFilesDir(), "models/sdcpp");
        final File model = findSdModel(modelDir);
        // Realistic Vision « Hyper » (fichier …HyperVAE…) est fait pour 4 à 8 étapes avec un CFG ≈ 2 : à 22 étapes et
        // CFG 6, l'image « brûlait » (peau sale, contrastes durs, cheveux en pointes) et le calcul durait 3 à 4 fois plus
        final boolean hyper = model != null && model.getName().toLowerCase().contains("hyper");
        if (hyper) { steps = sourceB64 != null && sourceB64.length() > 500 ? 10 : 7; cfg = 2.5f; } // 2,5 : haut de la plage Hyper, le prompt (cheveux, âge) tient mieux
        final String fp = p;
        final String fNeg = negative;
        final String fSrc = sourceB64;
        final float fStr = strength;
        final int fSteps = steps;
        final int fW = width;
        final int fH = height;
        final float fCfg = cfg;
        final String fSampler = hyper ? "dpm++2m" : "euler_a";
        final String fFace = faceRefB64;
        final float fIp = ipStrength;
        if (model == null) {
            try {
                JSONObject o = new JSONObject();
                o.put("done", true);
                o.put("pending", false);
                o.put("error", "Aucun modèle GGUF/safetensors dans models/sdcpp/. Utilise « Télécharger pack SD.cpp ».");
                o.put("needModel", true);
                return o.toString();
            } catch (Exception e) {
                return "{\"error\":\"pas de modèle\",\"done\":true}";
            }
        }

        sdBusy = true;
        sdJson = fSrc != null && fSrc.length() > 500
            ? "{\"pending\":true,\"note\":\"sd.cpp img2img…\"}"
            : "{\"pending\":true,\"note\":\"préparation sd.cpp…\"}";
        new Thread(() -> {
            try {
                File binSrc = ensureSdBinary();
                File nat = nativeSdBinary();
                File bin = nat != null ? nat : materializeSdBinary(binSrc);
                if (nat == null) makeExecutable(bin);
                File outDir = new File(ctx.getFilesDir(), "sd_out");
                if (!outDir.exists()) outDir.mkdirs();
                File outPng = new File(outDir, "out_" + System.currentTimeMillis() + ".png");

                File initImg = null;
                if (fSrc != null && fSrc.length() > 500) {
                    try {
                        String b64 = fSrc;
                        int comma = b64.indexOf(',');
                        if (comma > 0) b64 = b64.substring(comma + 1);
                        byte[] bytes = android.util.Base64.decode(b64, android.util.Base64.DEFAULT);
                        initImg = new File(outDir, "init_" + System.currentTimeMillis() + ".jpg");
                        java.io.FileOutputStream fos = new java.io.FileOutputStream(initImg);
                        fos.write(bytes);
                        fos.close();
                    } catch (Exception e) {
                        initImg = null;
                    }
                }

                // Ressemblance : IP-Adapter Plus Face (pack optionnel) — le visage de référence guide le modèle au lieu d'être
                // collé. En cas d'échec, on retombe sur la génération habituelle sans rien perdre.
                if (fFace != null && fFace.length() > 500 && initImg != null && ipPackReady()) {
                    try {
                        if (runIpAdapterDgl(bin, model, initImg, fFace, fp, fNeg, fW, fH, fSteps, fStr, fCfg, fSampler, fIp, outPng)) {
                            byte[] bytes = readFileBytes(outPng);
                            JSONObject o = new JSONObject();
                            o.put("url", "data:image/png;base64," + android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP));
                            o.put("engine", "sd_cpp_ipadapter");
                            o.put("done", true);
                            o.put("pending", false);
                            sdJson = o.toString();
                            try { outPng.delete(); } catch (Exception ignored) {}
                            return;
                        }
                    } catch (Throwable ignored) {}
                    sdJson = "{\"pending\":true,\"note\":\"Ressemblance indisponible → génération habituelle…\"}";
                }

                java.util.ArrayList<String> args = new java.util.ArrayList<>();
                args.add(bin.getAbsolutePath());
                args.add("-m");
                args.add(model.getAbsolutePath());
                args.add("-p");
                args.add(fp);
                args.add("--negative-prompt");
                args.add(fNeg);
                args.add("-H");
                args.add(String.valueOf(fH));
                args.add("-W");
                args.add(String.valueOf(fW));
                args.add("--steps");
                args.add(String.valueOf(fSteps));
                args.add("--cfg-scale");
                args.add(String.valueOf(fCfg));
                args.add("--sampling-method");
                args.add(fSampler);
                if (hyper) { args.add("--scheduler"); args.add("karras"); }
                if (initImg != null && initImg.isFile()) {
                    args.add("--init-img");
                    args.add(initImg.getAbsolutePath());
                    args.add("--strength");
                    args.add(String.valueOf(fStr));
                }
                File taesd = ensureTaesd(model.getParentFile());
                if (taesd != null) {
                    sdJson = "{\"pending\":true,\"note\":\"décodeur rapide prêt\"}";
                    args.add("--taesd");
                    args.add(taesd.getAbsolutePath());
                }
                args.add("-o");
                args.add(outPng.getAbsolutePath());
                args.add("-v");
                // Threads limités (sd.cpp prend sinon tous les cœurs : téléphone et appli très lents pendant la génération)
                int cores = Math.max(1, Runtime.getRuntime().availableProcessors());
                args.add("-t");
                // cœurs - 2 (2 à 6) : la moitié rendait l'image deux fois plus lente (≈ 15 min) ; la priorité basse (nice)
                // garde l'appli réactive
                args.add(String.valueOf(Math.max(2, Math.min(6, cores - 2))));
                // Priorité basse (nice 10) : l'interface reste réactive pendant le calcul
                java.util.ArrayList<String> runArgs = new java.util.ArrayList<>(args);
                if (new File("/system/bin/nice").exists()) { runArgs.add(0, "10"); runArgs.add(0, "-n"); runArgs.add(0, "/system/bin/nice"); }
                ProcessBuilder pb = new ProcessBuilder(runArgs);
                // Exécuter depuis le dossier du binaire (codeCache) pour éviter error=13
                File workDir = bin.getParentFile() != null ? bin.getParentFile() : ctx.getCodeCacheDir();
                pb.directory(workDir);
                pb.redirectErrorStream(true);
                MapEnvFix(pb);
                Process proc;
                try {
                    proc = pb.start();
                } catch (Exception startEx) {
                    // Retry depuis filesDir/bin avec chmod Os
                    makeExecutable(binSrc);
                    args.set(0, binSrc.getAbsolutePath());
                    pb = new ProcessBuilder(args);
                    pb.directory(binSrc.getParentFile());
                    pb.redirectErrorStream(true);
                    MapEnvFix(pb);
                    try {
                        proc = pb.start();
                        bin = binSrc;
                    } catch (Exception e2) {
                        JSONObject err = new JSONObject();
                        err.put("done", true);
                        err.put("pending", false);
                        err.put("error", "Permission denied (error 13) : Android bloque l'exécution du binaire. " +
                            "Utilise Horde pour l'instant. Détail: " + e2.getMessage());
                        err.put("needBinary", true);
                        sdJson = err.toString();
                        return;
                    }
                }
                BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8));
                String line;
                StringBuilder log = new StringBuilder();
                while ((line = br.readLine()) != null) {
                    if (log.length() < 4000) log.append(line).append('\n');
                    // Barre de progression de sd.cpp : « |=====>   | 5/17 - 11.2s/it » (sans « % » : elle n'était jamais remontée)
                    if (line.contains("%") || line.toLowerCase().contains("step") || line.matches(".*\\b\\d+/\\d+\\b.*")) {
                        // JSON construit proprement : la barre de progression contient des codes ANSI / caractères de
                        // contrôle qui rendaient la réponse illisible (« SD.cpp a terminé sans renvoyer d'image »)
                        try {
                            String clean = line.replaceAll("\u001B\\[[0-9;]*[A-Za-z]", "").replaceAll("[\\p{Cntrl}]", " ").trim();
                            JSONObject pj = new JSONObject();
                            pj.put("pending", true);
                            pj.put("note", clean.length() > 200 ? clean.substring(clean.length() - 200) : clean);
                            sdJson = pj.toString();
                        } catch (Exception ignored) {}
                    }
                }
                int code = proc.waitFor();
                if (code != 0 || !outPng.isFile() || outPng.length() < 1000) {
                    JSONObject err = new JSONObject();
                    err.put("done", true);
                    err.put("pending", false);
                    err.put("error", "sd.cpp exit " + code + (log.length() > 0 ? " : " + log.toString().trim().replace("\"", "'") : ""));
                    sdJson = err.toString();
                    return;
                }
                // PNG → data URL
                byte[] bytes = new byte[(int) outPng.length()];
                java.io.FileInputStream fis = new java.io.FileInputStream(outPng);
                int off = 0;
                while (off < bytes.length) {
                    int r = fis.read(bytes, off, bytes.length - off);
                    if (r < 0) break;
                    off += r;
                }
                fis.close();
                String b64 = android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP);
                JSONObject o = new JSONObject();
                o.put("url", "data:image/png;base64," + b64);
                o.put("engine", "sd_cpp");
                o.put("done", true);
                o.put("pending", false);
                sdJson = o.toString();
                // nettoyer gros fichiers
                try { outPng.delete(); } catch (Exception ignored) {}
            } catch (Exception e) {
                try {
                    JSONObject err = new JSONObject();
                    err.put("done", true);
                    err.put("pending", false);
                    err.put("error", String.valueOf(e.getMessage()).replace("\"", "'"));
                    sdJson = err.toString();
                } catch (Exception e2) {
                    sdJson = "{\"error\":\"sd.cpp échec\",\"done\":true}";
                }
            } finally {
                sdBusy = false;
            }
        }, "lea-sdcpp").start();

        try {
            JSONObject o = new JSONObject();
            o.put("pending", true);
            o.put("note", "sd.cpp lancé…");
            return o.toString();
        } catch (Exception e) {
            return "{\"pending\":true}";
        }
    }


    // ——— Moteur de texte local (llama.cpp) ———
    private LocalLlm localLlm;
    private synchronized LocalLlm llm() { if (localLlm == null) localLlm = new LocalLlm(ctx); return localLlm; }
    @JavascriptInterface public String localLlmStatus() { try { return llm().status(); } catch (Throwable e) { return "{\"server\":\"error\"}"; } }
    @JavascriptInterface public String localLlmSelect(String id) { try { return llm().select(id); } catch (Throwable e) { return String.valueOf(e.getMessage()); } }
    @JavascriptInterface public String localLlmDownload(String id) { try { return llm().download(id); } catch (Throwable e) { return String.valueOf(e.getMessage()); } }
    @JavascriptInterface public String localLlmDelete(String id) { try { return llm().delete(id); } catch (Throwable e) { return String.valueOf(e.getMessage()); } }
    @JavascriptInterface public String localLlmEnsure() { try { return llm().ensure(); } catch (Throwable e) { return "{\"server\":\"error\"}"; } }

    // ——— Gemini Nano local (AICore) ———
    @JavascriptInterface public String nanoStatus() { try { return NanoBridge.status(ctx); } catch (Throwable e) { return "{\"status\":\"error\"}"; } }
    @JavascriptInterface public String nanoDownload() { try { return NanoBridge.download(); } catch (Throwable e) { return String.valueOf(e.getMessage()); } }
    @JavascriptInterface public String nanoStart(String prompt) { try { return NanoBridge.start(prompt); } catch (Throwable e) { return "{\"started\":false}"; } }
    @JavascriptInterface public String nanoPoll() { try { return NanoBridge.poll(); } catch (Throwable e) { return "{\"done\":true,\"error\":\"poll\"}"; } }

    // ——— Pack « Ressemblance » : IP-Adapter Plus Face SD 1.5 + encodeur CLIP Vision H (fp16) ———
    private static final String IP_VISION_URL =
        "https://huggingface.co/Comfy-Org/Wan_2.1_ComfyUI_repackaged/resolve/main/split_files/clip_vision/clip_vision_h.safetensors";
    private static final String IP_FACE_URL =
        "https://huggingface.co/h94/IP-Adapter/resolve/main/models/ip-adapter-plus-face_sd15.safetensors";
    private volatile boolean ipPackBusy = false;
    private volatile String ipPackStatus = "";

    private File ipDir() { return new File(ctx.getFilesDir(), "models/sdcpp/ipadapter"); }
    private File ipVisionFile() { return new File(ipDir(), "clip_vision_h.safetensors"); }
    private File ipFaceFile() { return new File(ipDir(), "ip-adapter-plus-face_sd15.safetensors"); }
    private boolean ipPackReady() {
        return ipVisionFile().isFile() && ipVisionFile().length() > 1_000_000_000L && ipFaceFile().isFile() && ipFaceFile().length() > 90_000_000L;
    }

    @JavascriptInterface
    public String sdCppIpStatus() {
        try {
            JSONObject o = new JSONObject();
            o.put("ready", ipPackReady());
            o.put("downloading", ipPackBusy);
            o.put("status", ipPackBusy ? dlStatus : ipPackStatus);
            return o.toString();
        } catch (Exception e) {
            return "{\"ready\":false}";
        }
    }

    @JavascriptInterface
    public String downloadSdCppIpPack() {
        if (ipPackBusy || sdPackDownloadBusy) return "Téléchargement déjà en cours.";
        if (ipPackReady()) { ipPackStatus = "Pack Ressemblance déjà installé."; return ipPackStatus; }
        ipPackBusy = true;
        ipPackStatus = "";
        new Thread(() -> {
            try {
                File dir = ipDir();
                if (!dir.exists()) dir.mkdirs();
                if (!(ipFaceFile().isFile() && ipFaceFile().length() > 90_000_000L)) downloadOne(IP_FACE_URL, ipFaceFile(), 1, 2);
                if (!(ipVisionFile().isFile() && ipVisionFile().length() > 1_000_000_000L)) downloadOne(IP_VISION_URL, ipVisionFile(), 2, 2);
                ipPackStatus = ipPackReady() ? "✓ Pack Ressemblance installé" : "Téléchargement incomplet : réessaie (Wi-Fi conseillé).";
            } catch (Exception e) {
                ipPackStatus = "Échec du téléchargement : " + e.getMessage();
            } finally {
                ipPackBusy = false;
            }
        }, "lea-ip-pack").start();
        return "Téléchargement du pack Ressemblance lancé.";
    }

    private static byte[] readFileBytes(File f) throws Exception {
        byte[] bytes = new byte[(int) f.length()];
        try (FileInputStream in = new FileInputStream(f)) {
            int off = 0, r;
            while (off < bytes.length && (r = in.read(bytes, off, bytes.length - off)) > 0) off += r;
        }
        return bytes;
    }
    private static void writeFileBytes(File f, byte[] data) throws Exception {
        try (java.io.FileOutputStream out = new java.io.FileOutputStream(f)) { out.write(data); }
    }
    private static String dglText(String v) {
        return String.valueOf(v == null ? "" : v).replace("\\", " ").replace("\"", "'").replaceAll("[\\r\\n\\t]+", " ").trim();
    }

    /** img2img guidé par IP-Adapter Plus Face, via un script DGL (seule voie de sd.cpp pour IP-Adapter). */
    private boolean runIpAdapterDgl(File bin, File model, File initImg, String faceB64, String prompt, String negative, int w, int h,
                                    int steps, float strength, float cfg, String sampler, float ipStrength, File outPng) throws Exception {
        File outDir = outPng.getParentFile();
        String b64 = faceB64;
        int comma = b64.indexOf(',');
        if (comma > 0) b64 = b64.substring(comma + 1);
        File faceFile = new File(outDir, "face_" + System.currentTimeMillis() + ".jpg");
        writeFileBytes(faceFile, android.util.Base64.decode(b64, android.util.Base64.DEFAULT));
        String tpl;
        try (InputStream in = ctx.getAssets().open("sdcpp/ip_face.dgl")) {
            java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192]; int r;
            while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
            tpl = new String(bo.toByteArray(), StandardCharsets.UTF_8);
        }
        int kept = Math.max(1, Math.min(steps, Math.round(steps * Math.max(0.05f, Math.min(1f, strength)))));
        File taesd = ensureTaesd(model.getParentFile());
        String vaeLoad = taesd != null ? "load_tae(\"" + taesd.getAbsolutePath() + "\", family = \"sd1\")" : "load_vae(weights)";
        String script = tpl.replace("@MODEL@", model.getAbsolutePath()).replace("@VISION@", ipVisionFile().getAbsolutePath())
            .replace("@IP@", ipFaceFile().getAbsolutePath()).replace("@FACE@", faceFile.getAbsolutePath())
            .replace("@INIT@", initImg.getAbsolutePath()).replace("@OUT@", outPng.getAbsolutePath())
            .replace("@PROMPT@", dglText(prompt)).replace("@NEG@", dglText(negative))
            .replace("@SEED@", String.valueOf((int) (Math.random() * 2_000_000_000)))
            .replace("@W@", String.valueOf(w)).replace("@H@", String.valueOf(h)).replace("@STEPS@", String.valueOf(steps))
            .replace("@START@", String.valueOf(steps - kept)).replace("@CFG@", String.format(java.util.Locale.US, "%.2f", cfg))
            .replace("@IPS@", String.format(java.util.Locale.US, "%.2f", ipStrength)).replace("@METHOD@", sampler)
            .replace("@VAELOAD@", vaeLoad);
        File scriptFile = new File(outDir, "ip_face_" + System.currentTimeMillis() + ".dgl");
        writeFileBytes(scriptFile, script.getBytes(StandardCharsets.UTF_8));
        java.util.ArrayList<String> args = new java.util.ArrayList<>();
        if (new File("/system/bin/nice").exists()) { args.add("/system/bin/nice"); args.add("-n"); args.add("10"); }
        args.add(bin.getAbsolutePath());
        args.add("-M"); args.add("dgl");
        args.add("--script"); args.add(scriptFile.getAbsolutePath());
        int cores = Math.max(1, Runtime.getRuntime().availableProcessors());
        args.add("-t"); args.add(String.valueOf(Math.max(2, Math.min(6, cores - 2))));
        ProcessBuilder pb = new ProcessBuilder(args);
        pb.directory(bin.getParentFile() != null ? bin.getParentFile() : ctx.getCodeCacheDir());
        pb.redirectErrorStream(true);
        MapEnvFix(pb);
        sdJson = "{\"pending\":true,\"note\":\"SD.cpp · ressemblance (visage de référence)…\"}";
        Process proc = pb.start();
        BufferedReader br = new BufferedReader(new InputStreamReader(proc.getInputStream(), StandardCharsets.UTF_8));
        String line;
        StringBuilder log = new StringBuilder();
        while ((line = br.readLine()) != null) {
            if (log.length() < 3000) log.append(line).append('\n');
            if (line.matches(".*\\b\\d+/\\d+\\b.*")) {
                try {
                    String clean = line.replaceAll("\u001B\\[[0-9;]*[A-Za-z]", "").replaceAll("[\\p{Cntrl}]", " ").trim();
                    JSONObject pj = new JSONObject();
                    pj.put("pending", true);
                    pj.put("note", "ressemblance · " + (clean.length() > 180 ? clean.substring(clean.length() - 180) : clean));
                    sdJson = pj.toString();
                } catch (Exception ignored) {}
            }
        }
        int code = proc.waitFor();
        try { faceFile.delete(); scriptFile.delete(); } catch (Exception ignored) {}
        if (code != 0 || !outPng.isFile() || outPng.length() < 1000) {
            ipPackStatus = "Dernier essai Ressemblance en échec (code " + code + ") : " + log.toString().replaceAll("\\s+", " ").trim();
            if (ipPackStatus.length() > 400) ipPackStatus = ipPackStatus.substring(0, 400);
            return false;
        }
        ipPackStatus = "✓ Pack Ressemblance installé · dernière image réussie";
        return true;
    }

    /**
     * TAESD : petit décodeur (10 Mo) qui remplace le VAE complet — le décodage par tuiles du VAE prenait plusieurs
     * minutes sur téléphone (« 108/108 ») et faisait dépasser les 45 min. Téléchargé une fois, à côté du modèle.
     */
    private File ensureTaesd(File modelDir) {
        File f = new File(modelDir, "taesd/diffusion_pytorch_model.safetensors");
        if (f.isFile() && f.length() > 5_000_000L) return f;
        try {
            f.getParentFile().mkdirs();
            File tmp = new File(f.getParentFile(), "taesd.part");
            HttpURLConnection conn = (HttpURLConnection) new URL("https://huggingface.co/madebyollin/taesd/resolve/main/diffusion_pytorch_model.safetensors").openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() != 200) return null;
            try (java.io.InputStream in = conn.getInputStream(); java.io.FileOutputStream out = new java.io.FileOutputStream(tmp)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            }
            if (tmp.length() > 5_000_000L && tmp.renameTo(f)) return f;
            tmp.delete();
        } catch (Exception ignored) {}
        return null;
    }

    /** Force +x sur un binaire (Android bloque souvent File.setExecutable seul). */
    private boolean makeExecutable(File f) {
        if (f == null || !f.isFile()) return false;
        try { f.setExecutable(true, false); } catch (Exception ignored) {}
        try { f.setReadable(true, false); } catch (Exception ignored) {}
        try {
            Os.chmod(f.getAbsolutePath(), 0755);
        } catch (Throwable t) {
            try {
                Process p = Runtime.getRuntime().exec(new String[]{"/system/bin/chmod", "755", f.getAbsolutePath()});
                p.waitFor();
            } catch (Exception ignored) {}
        }
        return f.canExecute() || f.length() > 50_000L; // certains OEM mentent sur canExecute
    }

    /** Place le binaire dans un dossier où l'exec est plus fiable (codeCache). */
    private File materializeSdBinary(File src) throws Exception {
        if (src == null || !src.isFile() || src.length() < 100_000) {
            throw new Exception("binaire source invalide");
        }
        makeExecutable(src);
        // codeCacheDir est souvent plus permissif pour l'exécution
        File cacheBinDir = new File(ctx.getCodeCacheDir(), "bin");
        if (!cacheBinDir.exists()) cacheBinDir.mkdirs();
        File dest = new File(cacheBinDir, "sd");
        if (!dest.isFile() || dest.length() != src.length() || dest.lastModified() < src.lastModified()) {
            FileInputStream in = new FileInputStream(src);
            FileOutputStream out = new FileOutputStream(dest);
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            out.close();
            in.close();
        }
        makeExecutable(dest);
        if (!dest.isFile() || dest.length() < 100_000) {
            throw new Exception("copie binaire échouée");
        }
        return dest;
    }

    private void MapEnvFix(ProcessBuilder pb) {
        try {
            java.util.Map<String, String> env = pb.environment();
            // éviter OpenMP excessif sur téléphone
            int cores = Math.max(1, Runtime.getRuntime().availableProcessors());
            String th = String.valueOf(Math.max(2, Math.min(6, cores - 2)));
            env.put("OMP_NUM_THREADS", th);
            env.put("GGML_NUM_THREADS", th);
            // libc++_shared.so du binaire livré en bibliothèque native
            String libDir = ctx.getApplicationInfo().nativeLibraryDir;
            String old = env.get("LD_LIBRARY_PATH");
            env.put("LD_LIBRARY_PATH", libDir + (old != null && !old.isEmpty() ? ":" + old : ""));
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public String localGenerate(String prompt) {
        // Ancien chemin MNN désactivé (crash). Redirige vers diagnostic.
        try {
            JSONObject o = new JSONObject();
            o.put("error", "Ancien MNN désactivé. Choisis « Local Dream » ou « Horde », ou installe un modèle pour sd.cpp.");
            o.put("modelReady", modelReady());
            o.put("nativeOk", false);
            o.put("done", true);
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":\"Local indisponible\",\"done\":true}";
        }
    }

    private String ppmToJpegDataUrl(File ppm) {
        try {
            java.io.BufferedInputStream in = new java.io.BufferedInputStream(new java.io.FileInputStream(ppm));
            // Skip P6 header
            StringBuilder hdr = new StringBuilder();
            int b;
            int newlines = 0;
            while ((b = in.read()) != -1) {
                hdr.append((char) b);
                if (b == '\n') {
                    newlines++;
                    // P6\nW H\n255\n → 3 lines after optional comments
                    String h = hdr.toString();
                    if (h.contains("255") && newlines >= 3) break;
                }
            }
            String[] parts = hdr.toString().trim().split("\\s+");
            int w = 0, h = 0;
            for (int i = 0; i < parts.length; i++) {
                if (parts[i].equals("P6") && i + 2 < parts.length) {
                    w = Integer.parseInt(parts[i + 1]);
                    h = Integer.parseInt(parts[i + 2]);
                    break;
                }
            }
            if (w <= 0 || h <= 0 || w > 2048 || h > 2048) {
                in.close();
                return null;
            }
            byte[] rgb = new byte[w * h * 3];
            int off = 0;
            while (off < rgb.length) {
                int r = in.read(rgb, off, rgb.length - off);
                if (r < 0) break;
                off += r;
            }
            in.close();
            android.graphics.Bitmap bmp = android.graphics.Bitmap.createBitmap(w, h, android.graphics.Bitmap.Config.ARGB_8888);
            int[] pixels = new int[w * h];
            for (int i = 0; i < w * h; i++) {
                int o = i * 3;
                int R = rgb[o] & 0xff, G = rgb[o + 1] & 0xff, B = rgb[o + 2] & 0xff;
                pixels[i] = 0xff000000 | (R << 16) | (G << 8) | B;
            }
            bmp.setPixels(pixels, 0, w, 0, 0, w, h);
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 85, baos);
            bmp.recycle();
            String b64 = android.util.Base64.encodeToString(baos.toByteArray(), android.util.Base64.NO_WRAP);
            return "data:image/jpeg;base64," + b64;
        } catch (Exception e) {
            return null;
        }
    }

    private boolean modelReady() {
        File dir = new File(ctx.getFilesDir(), "models/sd15");
        if (!dir.isDirectory()) return false;
        String[] need = {"unet.bin", "vae_decoder.bin", "clip.bin"};
        for (String n : need) {
            File f = new File(dir, n);
            if (!f.isFile() || f.length() < 1024 * 1024) return false;
        }
        return true;
    }

    private void ensureAliases(File dir) {
        alias(new File(dir, "clip.bin"), new File(dir, "text_encoder.mnn"));
        alias(new File(dir, "unet.bin"), new File(dir, "unet.mnn"));
        alias(new File(dir, "vae_decoder.bin"), new File(dir, "vae_decoder.mnn"));
        copyAsset("sd15res/alphas.txt", new File(dir, "alphas.txt"));
        copyAsset("sd15res/vocab.txt", new File(dir, "vocab.txt"));
    }

    private void alias(File src, File dst) {
        if (!src.isFile() || (dst.isFile() && dst.length() == src.length())) return;
        try {
            java.nio.file.Files.copy(src.toPath(), dst.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        } catch (Exception ignored) {}
    }

    private void copyAsset(String name, File dst) {
        if (dst.isFile() && dst.length() > 100) return;
        try (InputStream in = ctx.getAssets().open(name); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] b = new byte[8192];
            int n;
            while ((n = in.read(b)) > 0) out.write(b, 0, n);
        } catch (Exception ignored) {}
    }

    private long availableMb() {
        ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
        if (am != null) am.getMemoryInfo(mi);
        return mi.availMem / (1024 * 1024);
    }
}
