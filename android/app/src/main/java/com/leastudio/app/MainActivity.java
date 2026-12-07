package com.leastudio.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.Manifest;

public class MainActivity extends Activity {
    private static final int FILE_CHOOSER_REQUEST = 1001;
    private static final int PERMISSION_REQUEST = 1002;
    private static final int NOTIF_REQUEST = 1003;
    private static final int DICTATION_REQUEST = 1004;
    private static final int RESTORE_REQUEST = 1005;
    static volatile MainActivity instance;
    static volatile boolean visible = false;
    private WebView web;
    private ValueCallback<Uri[]> filePathCallback;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = this;
        if (getSharedPreferences("lea_privacy", MODE_PRIVATE).getBoolean("secure", false)) {
            getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        }
        web = new WebView(this);
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        try { s.setAllowFileAccessFromFileURLs(true); } catch (Throwable ignored) {}
        try { s.setAllowUniversalAccessFromFileURLs(true); } catch (Throwable ignored) {}
        web.addJavascriptInterface(new LeaBridge(this), "LeaAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                // Ne pas ouvrir Import au démarrage — uniquement Découvrir
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> filePathCallback,
                    FileChooserParams fileChooserParams) {
                if (MainActivity.this.filePathCallback != null) {
                    MainActivity.this.filePathCallback.onReceiveValue(null);
                }
                MainActivity.this.filePathCallback = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    startActivityForResult(Intent.createChooser(intent, "Choisir une image"), FILE_CHOOSER_REQUEST);
                } catch (Exception e) {
                    MainActivity.this.filePathCallback = null;
                    filePathCallback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });
        web.loadUrl("file:///android_asset/www/index.html");
        handleOpenIntent(getIntent());
        askNotificationPermission();
    }

    /** Android 13+ : autorisation d'afficher la notification de génération / d'image prête. */
    private void askNotificationPermission() {
        if (Build.VERSION.SDK_INT < 33) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        if (getSharedPreferences("lea_bg", MODE_PRIVATE).getBoolean("notifAsked", false)) return;
        getSharedPreferences("lea_bg", MODE_PRIVATE).edit().putBoolean("notifAsked", true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIF_REQUEST);
    }

    /** Ouverture depuis la notification « image prête » : le JS ouvre le bon personnage. */
    private void handleOpenIntent(Intent intent) {
        if (intent == null) return;
        String charId = intent.getStringExtra(GenService.EXTRA_CHAR);
        if (charId == null || charId.isEmpty()) return;
        LeaBridge.setPendingOpen(charId, intent.getStringExtra(GenService.EXTRA_KIND));
        intent.removeExtra(GenService.EXTRA_CHAR);
        if (web != null) web.postDelayed(this::notifyJsOpen, 300);
    }

    private void notifyJsOpen() {
        if (web == null) return;
        web.evaluateJavascript("(function(){try{if(window.leaOnAppResume)window.leaOnAppResume();}catch(e){}})();", null);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOpenIntent(intent);
    }

    @Override
    protected void onPause() {
        super.onPause();
        visible = false;
    }

    @Override
    protected void onDestroy() {
        if (instance == this) instance = null;
        visible = false;
        super.onDestroy();
    }

    /** Dictée : reconnaissance vocale d'Android (Google), texte renvoyé au JS. */
    void startDictation() {
        try {
            Intent i = new Intent(android.speech.RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE_MODEL, android.speech.RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            i.putExtra(android.speech.RecognizerIntent.EXTRA_LANGUAGE, "fr-FR");
            i.putExtra(android.speech.RecognizerIntent.EXTRA_PROMPT, "Parle, je t’écoute…");
            startActivityForResult(i, DICTATION_REQUEST);
        } catch (Exception e) {
            sendJs("window.leaOnDictation&&window.leaOnDictation(null,'Reconnaissance vocale indisponible sur ce téléphone.')");
        }
    }

    /** Déverrouillage par empreinte / visage (Android 9+). */
    void startBiometric() {
        if (Build.VERSION.SDK_INT < 28) { sendJs("window.leaOnBiometric&&window.leaOnBiometric(false)"); return; }
        try {
            android.hardware.biometrics.BiometricPrompt prompt = new android.hardware.biometrics.BiometricPrompt.Builder(this)
                .setTitle("Léa Studio")
                .setSubtitle("Déverrouille pour continuer")
                .setNegativeButton("Code", getMainExecutor(), (d, w) -> sendJs("window.leaOnBiometric&&window.leaOnBiometric(false)"))
                .build();
            prompt.authenticate(new android.os.CancellationSignal(), getMainExecutor(),
                new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult r) {
                        sendJs("window.leaOnBiometric&&window.leaOnBiometric(true)");
                    }
                    @Override public void onAuthenticationError(int code, CharSequence msg) {
                        sendJs("window.leaOnBiometric&&window.leaOnBiometric(false)");
                    }
                });
        } catch (Throwable e) {
            sendJs("window.leaOnBiometric&&window.leaOnBiometric(false)");
        }
    }

    /** Restauration : choisir une sauvegarde (.zip ou ancien .json). */
    void pickBackupFile() {
        try {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/zip", "application/json", "application/octet-stream", "text/plain"});
            startActivityForResult(i, RESTORE_REQUEST);
        } catch (Exception e) {
            sendJs("window.leaOnBackupRestored&&window.leaOnBackupRestored()");
        }
    }

    private void sendJs(String js) {
        if (web == null) return;
        web.post(() -> web.evaluateJavascript("(function(){try{" + js + "}catch(e){}})();", null));
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        // Import auto uniquement si une carte FRAÎCHE est en attente (JS décide)
        if (web != null) web.postDelayed(this::checkPendingChubImport, 900);
        // Rattache les images terminées pendant que l'appli était en arrière-plan
        if (web != null) web.postDelayed(this::notifyJsOpen, 400);
    }

    private void checkPendingChubImport() {
        if (web == null) return;
        web.evaluateJavascript(
                "(function(){try{"
                + "if(window.LeaImporter&&window.LeaImporter.resumePendingImportsIfFresh)"
                + "{window.LeaImporter.resumePendingImportsIfFresh();}"
                + "}catch(e){}})();",
                null);
    }

    private boolean ensureMediaPermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.READ_MEDIA_IMAGES}, PERMISSION_REQUEST);
                return false;
            }
        } else if (Build.VERSION.SDK_INT >= 23) {
            if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.READ_EXTERNAL_STORAGE}, PERMISSION_REQUEST);
                return false;
            }
        }
        return true;
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == DICTATION_REQUEST) {
            String text = null;
            if (resultCode == Activity.RESULT_OK && data != null) {
                java.util.ArrayList<String> r = data.getStringArrayListExtra(android.speech.RecognizerIntent.EXTRA_RESULTS);
                if (r != null && !r.isEmpty()) text = r.get(0);
            }
            sendJs("window.leaOnDictation&&window.leaOnDictation(" + (text == null ? "null" : org.json.JSONObject.quote(text)) + ")");
            return;
        }
        if (requestCode == RESTORE_REQUEST) {
            if (resultCode == Activity.RESULT_OK && data != null && data.getData() != null) {
                LeaBridge.restoreFromUri(this, data.getData(),
                    () -> sendJs("window.leaOnBackupRestored&&window.leaOnBackupRestored()"));
            }
            return;
        }
        if (requestCode != FILE_CHOOSER_REQUEST || filePathCallback == null) {
            return;
        }
        Uri[] results = null;
        if (resultCode == Activity.RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                results = new Uri[n];
                for (int i = 0; i < n; i++) {
                    results[i] = data.getClipData().getItemAt(i).getUri();
                }
            } else if (data.getData() != null) {
                results = new Uri[]{data.getData()};
            }
        }
        filePathCallback.onReceiveValue(results);
        filePathCallback = null;
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        // L'utilisateur peut retaper « Choisir image » après autorisation
    }
}
