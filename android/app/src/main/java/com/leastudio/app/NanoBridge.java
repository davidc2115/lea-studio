package com.leastudio.app;

import android.content.Context;
import android.os.Build;

import com.google.mlkit.genai.common.DownloadCallback;
import com.google.mlkit.genai.common.FeatureStatus;
import com.google.mlkit.genai.common.GenAiException;
import com.google.mlkit.genai.prompt.Candidate;
import com.google.mlkit.genai.prompt.GenerateContentResponse;
import com.google.mlkit.genai.prompt.Generation;
import com.google.mlkit.genai.prompt.java.GenerativeModelFutures;

import org.json.JSONObject;

import java.util.List;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

/**
 * Gemini Nano en local (AICore, ML Kit GenAI Prompt API) : réponses instantanées et gratuites pour les scènes SFW.
 * Les scènes intimes ne passent jamais ici (filtres de sécurité d'AICore) : elles restent sur Groq / Gemini.
 */
final class NanoBridge {
    private static GenerativeModelFutures model;
    private static volatile String job = "{\"idle\":true}";
    private static volatile boolean busy = false;
    private static volatile String dl = "";

    private NanoBridge() {}

    private static synchronized GenerativeModelFutures model() {
        if (model == null) model = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        return model;
    }

    private static String esc(String s) {
        try { return JSONObject.quote(s == null ? "" : s); } catch (Exception e) { return "\"\""; }
    }

    static String status(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return "{\"status\":\"unavailable\",\"detail\":\"Android trop ancien\"}";
        try {
            Future<Integer> f = model().checkStatus();
            int st = f.get(8, TimeUnit.SECONDS);
            String s = st == FeatureStatus.AVAILABLE ? "available" : st == FeatureStatus.DOWNLOADABLE ? "downloadable"
                : st == FeatureStatus.DOWNLOADING ? "downloading" : "unavailable";
            return "{\"status\":\"" + s + "\",\"detail\":" + esc(dl) + "}";
        } catch (Throwable e) {
            return "{\"status\":\"error\",\"detail\":" + esc(String.valueOf(e.getMessage())) + "}";
        }
    }

    static String download() {
        if (Build.VERSION.SDK_INT < 26) return "Android trop ancien";
        try {
            dl = "Téléchargement de Gemini Nano…";
            model().download(new DownloadCallback() {
                @Override public void onDownloadStarted(long bytesToDownload) { dl = "Téléchargement : " + (bytesToDownload / 1048576) + " Mo"; }
                @Override public void onDownloadProgress(long totalBytesDownloaded) { dl = "Téléchargé : " + (totalBytesDownloaded / 1048576) + " Mo"; }
                @Override public void onDownloadCompleted() { dl = "✓ Gemini Nano prêt"; }
                @Override public void onDownloadFailed(GenAiException e) { dl = "Échec : " + e.getMessage(); }
            });
            return "ok";
        } catch (Throwable e) {
            dl = "Échec : " + e.getMessage();
            return dl;
        }
    }

    /** Lance une génération (une seule à la fois) ; le résultat se lit avec poll(). */
    static String start(final String prompt) {
        if (busy) return "{\"started\":false,\"error\":\"déjà en cours\"}";
        if (Build.VERSION.SDK_INT < 26) return "{\"started\":false,\"error\":\"Android trop ancien\"}";
        busy = true;
        job = "{\"pending\":true}";
        new Thread(() -> {
            long t0 = System.currentTimeMillis();
            try {
                Future<GenerateContentResponse> f = model().generateContent(prompt);
                GenerateContentResponse r = f.get(45, TimeUnit.SECONDS);
                List<Candidate> c = r.getCandidates();
                String text = c != null && !c.isEmpty() ? c.get(0).getText() : "";
                job = "{\"done\":true,\"text\":" + esc(text) + ",\"ms\":" + (System.currentTimeMillis() - t0) + "}";
            } catch (Throwable e) {
                Throwable root = e.getCause() != null ? e.getCause() : e;
                job = "{\"done\":true,\"error\":" + esc(root.getClass().getSimpleName() + ": " + root.getMessage()) + "}";
            } finally {
                busy = false;
            }
        }, "lea-nano").start();
        return "{\"started\":true}";
    }

    static String poll() { return job; }
}
