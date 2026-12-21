package com.leastudio.app;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * Moteur de texte local (llama.cpp « llama-server », livré comme libllamaserver.so) avec des modèles GGUF sans censure
 * pour les scènes intimes, sans quota ni réseau. Le serveur garde le modèle en mémoire : réponses fluides, et le début
 * commun des requêtes (fiche, règles, historique) n'est pas recalculé d'un message à l'autre.
 */
final class LocalLlm {
    static final int PORT = 8089;
    /** id, nom affiché, description, URL, taille en Mo. */
    static final String[][] MODELS = {
        {"gemma4-e2b-rp", "Gemma 4 E2B · jeu de rôle", "Le plus fluide, affiné pour le jeu de rôle, sans censure",
            "https://huggingface.co/mradermacher/Gemma-4-E2B-RP-Uncensored-Abliterated-GGUF/resolve/main/Gemma-4-E2B-RP-Uncensored-Abliterated.Q4_K_M.gguf", "3400"},
        {"gemma4-e2b", "Gemma 4 E2B", "Fluide, bon français, sans censure",
            "https://huggingface.co/mradermacher/Huihui-gemma-4-E2B-it-abliterated-GGUF/resolve/main/Huihui-gemma-4-E2B-it-abliterated.Q4_K_M.gguf", "3400"},
        {"ministral-3b", "Ministral 3B (Mistral)", "Le plus léger, entraîné en français, sans censure",
            "https://huggingface.co/Abiray/Huihui-Ministral-3B-Instruct-2512-abliterated-GGUF/resolve/main/Huihui-Ministral-3B-Abliterated-Q4_K_M.gguf", "2100"},
        {"qwen35-4b", "Qwen 3.5 4B", "Très bon suivi et bon français, sans censure",
            "https://huggingface.co/mradermacher/Huihui-Qwen3.5-4B-abliterated-GGUF/resolve/main/Huihui-Qwen3.5-4B-abliterated.Q4_K_M.gguf", "2700"},
        {"gemma4-e4b", "Gemma 4 E4B", "Meilleure compréhension, plus lent et lourd (5,3 Go)",
            "https://huggingface.co/mradermacher/Huihui-gemma-4-E4B-it-abliterated-GGUF/resolve/main/Huihui-gemma-4-E4B-it-abliterated.Q4_K_M.gguf", "5300"},
    };

    private final Context ctx;
    private Process server;
    private String serverModel = "";
    private volatile String state = "off";
    private volatile String detail = "";
    private volatile String dlId = "";
    private volatile String dlStatus = "";

    LocalLlm(Context ctx) { this.ctx = ctx; }

    private SharedPreferences prefs() { return ctx.getSharedPreferences("lea.localllm", Context.MODE_PRIVATE); }
    private File dir() { File d = new File(ctx.getFilesDir(), "models/llm"); if (!d.exists()) d.mkdirs(); return d; }
    private static String[] find(String id) { for (String[] m : MODELS) if (m[0].equals(id)) return m; return null; }
    private File fileOf(String[] m) { return new File(dir(), m[0] + ".gguf"); }
    private boolean installed(String[] m) { File f = fileOf(m); return f.isFile() && f.length() > Long.parseLong(m[4]) * 1_000_000L * 9 / 10; }
    File binary() {
        File f = new File(ctx.getApplicationInfo().nativeLibraryDir, "libllamaserver.so");
        return f.isFile() && f.length() > 100_000 ? f : null;
    }

    synchronized String status() {
        try {
            JSONObject o = new JSONObject();
            JSONArray arr = new JSONArray();
            for (String[] m : MODELS) {
                JSONObject j = new JSONObject();
                j.put("id", m[0]); j.put("label", m[1]); j.put("desc", m[2]); j.put("mb", Integer.parseInt(m[4]));
                j.put("installed", installed(m));
                j.put("downloading", m[0].equals(dlId));
                arr.put(j);
            }
            o.put("models", arr);
            o.put("selected", prefs().getString("selected", ""));
            o.put("binary", binary() != null);
            boolean alive = server != null && isAlive(server);
            if (!alive && ("ready".equals(state) || "starting".equals(state))) state = "off";
            o.put("server", state);
            o.put("serverModel", serverModel);
            o.put("detail", detail);
            o.put("download", dlStatus);
            return o.toString();
        } catch (Exception e) {
            return "{\"server\":\"error\"}";
        }
    }

    private static boolean isAlive(Process p) { try { p.exitValue(); return false; } catch (IllegalThreadStateException e) { return true; } }

    synchronized String select(String id) {
        if (id == null || id.isEmpty()) { prefs().edit().remove("selected").apply(); stop(); return "ok"; }
        if (find(id) == null) return "inconnu";
        prefs().edit().putString("selected", id).apply();
        if (!id.equals(serverModel)) stop();
        return "ok";
    }

    synchronized String delete(String id) {
        String[] m = find(id);
        if (m == null) return "inconnu";
        if (id.equals(serverModel)) stop();
        boolean ok = fileOf(m).delete();
        return ok ? "ok" : "absent";
    }

    String download(final String id) {
        final String[] m = find(id);
        if (m == null) return "inconnu";
        if (!dlId.isEmpty()) return "Un téléchargement est déjà en cours.";
        if (installed(m)) return "Déjà installé.";
        dlId = id;
        dlStatus = "Préparation…";
        new Thread(() -> {
            File tmp = new File(dir(), m[0] + ".gguf.part");
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(m[3]).openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(25000);
                c.setReadTimeout(120000);
                c.setRequestProperty("User-Agent", "lea-studio");
                long done = tmp.isFile() ? tmp.length() : 0;
                if (done > 0) c.setRequestProperty("Range", "bytes=" + done + "-");
                int code = c.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = c.getHeaderField("Location");
                    c.disconnect();
                    c = (HttpURLConnection) new URL(loc).openConnection();
                    c.setRequestProperty("User-Agent", "lea-studio");
                    if (done > 0) c.setRequestProperty("Range", "bytes=" + done + "-");
                    code = c.getResponseCode();
                }
                boolean append = code == 206 && done > 0;
                if (!append) done = 0;
                long total = c.getContentLengthLong() + done;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp, append)) {
                    byte[] buf = new byte[1 << 16];
                    int r;
                    long n = done;
                    while ((r = in.read(buf)) > 0) {
                        out.write(buf, 0, r);
                        n += r;
                        dlStatus = m[1] + " : " + (total > 0 ? (n * 100 / total) + " %" : (n >> 20) + " Mo") + " (" + (n >> 20) + " / " + (total >> 20) + " Mo)";
                    }
                }
                File dst = fileOf(m);
                if (dst.exists()) dst.delete();
                if (!tmp.renameTo(dst)) throw new Exception("renommage impossible");
                dlStatus = "✓ " + m[1] + " installé";
                if (prefs().getString("selected", "").isEmpty()) prefs().edit().putString("selected", m[0]).apply();
            } catch (Exception e) {
                dlStatus = "Échec (" + e.getMessage() + ") — relance pour reprendre où ça s'est arrêté.";
            } finally {
                dlId = "";
            }
        }, "lea-llm-dl").start();
        return "ok";
    }

    synchronized void stop() {
        if (server != null) { try { server.destroy(); } catch (Exception ignored) {} }
        server = null;
        serverModel = "";
        state = "off";
    }

    /** Démarre (ou garde) le serveur avec le modèle choisi ; non bloquant. */
    synchronized String ensure() {
        String id = prefs().getString("selected", "");
        String[] m = find(id);
        if (m == null) { state = "off"; detail = "aucun modèle choisi"; return status(); }
        if (!installed(m)) { state = "off"; detail = "modèle non téléchargé"; return status(); }
        if (server != null && isAlive(server) && id.equals(serverModel)) return status();
        stop();
        File bin = binary();
        if (bin == null) { state = "error"; detail = "moteur llama.cpp absent de cet APK"; return status(); }
        try {
            int cores = Math.max(2, Runtime.getRuntime().availableProcessors());
            java.util.ArrayList<String> args = new java.util.ArrayList<>();
            args.add(bin.getAbsolutePath());
            args.add("-m"); args.add(fileOf(m).getAbsolutePath());
            args.add("--host"); args.add("127.0.0.1");
            args.add("--port"); args.add(String.valueOf(PORT));
            args.add("-c"); args.add("6144");
            args.add("-t"); args.add(String.valueOf(Math.max(2, Math.min(6, cores - 2))));
            args.add("--jinja");
            ProcessBuilder pb = new ProcessBuilder(args);
            pb.directory(dir());
            pb.redirectErrorStream(true);
            pb.environment().put("LD_LIBRARY_PATH", ctx.getApplicationInfo().nativeLibraryDir);
            server = pb.start();
            serverModel = id;
            state = "starting";
            detail = "chargement de " + m[1] + "…";
            final Process p = server;
            new Thread(() -> {
                StringBuilder tail = new StringBuilder();
                try (BufferedReader br = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) {
                        tail.append(line).append('\n');
                        if (tail.length() > 4000) tail.delete(0, tail.length() - 3000);
                        if (line.contains("server is listening") || line.contains("listening on")) { state = "ready"; detail = m[1] + " prêt"; }
                    }
                } catch (Exception ignored) {}
                if (server == p) { state = "error"; detail = "arrêt du moteur : " + tail.toString().replaceAll("\\s+", " ").trim(); if (detail.length() > 300) detail = detail.substring(detail.length() - 300); }
            }, "lea-llm-log").start();
        } catch (Exception e) {
            state = "error";
            detail = String.valueOf(e.getMessage());
        }
        return status();
    }
}
