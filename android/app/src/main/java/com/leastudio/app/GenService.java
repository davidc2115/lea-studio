package com.leastudio.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.io.File;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Service au premier plan pendant les générations d'images : le téléphone peut être verrouillé
 * ou l'appli en arrière-plan, la génération continue (CPU + Wi-Fi maintenus) et une notification
 * suit la progression, puis annonce l'image terminée.
 */
public class GenService extends Service {
    static final String CH_RUN = "lea_gen_run";
    static final String CH_DONE = "lea_gen_done";
    static final String ACTION_CANCEL = "com.leastudio.app.GEN_CANCEL";
    static final String EXTRA_CHAR = "lea_open_char";
    static final String EXTRA_KIND = "lea_open_kind";
    private static final int NOTIF_RUN = 4100;

    private static final AtomicInteger ACTIVE = new AtomicInteger();
    /** Tâches non-image (réponse du chat, préparation d'un message spontané, sauvegarde). */
    private static final AtomicInteger TASKS = new AtomicInteger();
    private static volatile String taskTitle = "";
    private static volatile boolean running = false;
    private static volatile String label = "";
    private static volatile String detail = "En attente d’AI Horde…";
    private static volatile int doneCount = 0;

    // Le service reste ~30 s après la dernière tâche : une nouvelle génération lancée appli
    // en arrière-plan n'a pas besoin de redémarrer le service (Android l'interdirait).
    private static final android.os.Handler MAIN = new android.os.Handler(android.os.Looper.getMainLooper());
    private static Runnable pendingStop;

    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    // ---------- API statique (appelée depuis LeaBridge) ----------

    /** Une génération entre dans la file : démarre le service si besoin. */
    static void begin(Context c, String lbl) {
        Context app = c.getApplicationContext();
        if (lbl != null && !lbl.isEmpty() && ACTIVE.get() == 0) label = lbl;
        if (ACTIVE.incrementAndGet() == 1) doneCount = 0;
        if (pendingStop != null) { MAIN.removeCallbacks(pendingStop); pendingStop = null; }
        if (!running) {
            try {
                Intent i = new Intent(app, GenService.class);
                if (Build.VERSION.SDK_INT >= 26) app.startForegroundService(i);
                else app.startService(i);
            } catch (Throwable ignored) {
                // Démarrage refusé (appli déjà en arrière-plan) : la génération continue sans service.
            }
        } else {
            refresh(app);
        }
    }

    /** Une génération sort de la file (réussie, échouée ou annulée). */
    static void end(Context c) {
        Context app = c.getApplicationContext();
        doneCount++;
        if (ACTIVE.decrementAndGet() <= 0) {
            ACTIVE.set(0);
            detail = "Terminé";
            refresh(app);
            if (pendingStop != null) MAIN.removeCallbacks(pendingStop);
            pendingStop = () -> {
                pendingStop = null;
                if (ACTIVE.get() <= 0) {
                    try { app.stopService(new Intent(app, GenService.class)); } catch (Throwable ignored) {}
                }
            };
            MAIN.postDelayed(pendingStop, 30000);
        } else {
            refresh(app);
        }
    }

    /** Tâche courte (réponse de chat…) : garde l'appli active écran verrouillé. */
    static void beginTask(Context c, String title) {
        taskTitle = title == null ? "" : title;
        TASKS.incrementAndGet();
        begin(c, "");
    }

    static void endTask(Context c) {
        if (TASKS.decrementAndGet() < 0) TASKS.set(0);
        end(c);
    }

    /** Génération en cours : nom du personnage. */
    static void current(Context c, String lbl) {
        label = lbl == null ? "" : lbl;
        detail = "Envoi à AI Horde…";
        refresh(c.getApplicationContext());
    }

    static void status(Context c, String text) {
        detail = text == null ? "" : text;
        refresh(c.getApplicationContext());
    }

    static void progress(Context c, int queue, int wait) {
        StringBuilder sb = new StringBuilder();
        if (queue > 0) sb.append("File n°").append(queue);
        else sb.append("Création en cours");
        if (wait > 0) sb.append(" · ~").append(formatWait(wait));
        detail = sb.toString();
        refresh(c.getApplicationContext());
    }

    static int active() { return ACTIVE.get(); }

    private static String formatWait(int s) {
        if (s < 60) return s + " s";
        int m = (s + 30) / 60;
        return m + " min";
    }

    private static void refresh(Context c) {
        if (!running) return;
        try {
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_RUN, buildRunning(c));
        } catch (Throwable ignored) {}
    }

    private static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CH_RUN) == null) {
            NotificationChannel run = new NotificationChannel(CH_RUN, "Génération en cours", NotificationManager.IMPORTANCE_LOW);
            run.setDescription("Progression des images en cours de création");
            run.setShowBadge(false);
            nm.createNotificationChannel(run);
        }
        if (nm.getNotificationChannel(CH_DONE) == null) {
            NotificationChannel done = new NotificationChannel(CH_DONE, "Images terminées", NotificationManager.IMPORTANCE_DEFAULT);
            done.setDescription("Prévient quand une image est prête");
            nm.createNotificationChannel(done);
        }
    }

    private static Notification.Builder builder(Context c, String channel) {
        if (Build.VERSION.SDK_INT >= 26) return new Notification.Builder(c, channel);
        return new Notification.Builder(c);
    }

    private static PendingIntent openAppIntent(Context c, String charId, String kind, int requestCode) {
        Intent open = new Intent(c, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (charId != null && !charId.isEmpty()) {
            open.putExtra(EXTRA_CHAR, charId);
            open.putExtra(EXTRA_KIND, kind == null ? "" : kind);
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getActivity(c, requestCode, open, flags);
    }

    private static Notification buildRunning(Context c) {
        int tasks = Math.max(0, TASKS.get());
        int total = Math.max(0, ACTIVE.get() - tasks); // images
        String title;
        String text;
        if (total == 0 && tasks == 0) {
            title = "Léa Studio";
            text = "Génération terminée";
        } else if (total == 0) {
            title = taskTitle.isEmpty() ? "💬 Léa Studio travaille…" : taskTitle;
            text = "Continue même écran verrouillé.";
        } else {
            title = "🎨 Création d’image" + (label.isEmpty() ? "" : " · " + label);
            text = detail;
            if (total > 1) text += " · " + (total - 1) + " en attente";
        }
        if (discreet(c)) { title = "Léa Studio"; text = "Travail en cours…"; }
        Notification.Builder b = builder(c, CH_RUN)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle(title)
            .setContentText(text)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setPublicVersion(publicVersion(c, CH_RUN, "Travail en cours…"))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(false)
            .setProgress(0, 0, true)
            .setContentIntent(openAppIntent(c, "", "", 1));
        if (total > 1) {
            Intent cancel = new Intent(c, GenService.class).setAction(ACTION_CANCEL);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
            PendingIntent pi = PendingIntent.getService(c, 2, cancel, flags);
            b.addAction(new Notification.Action.Builder(null, "Arrêter la file", pi).build());
        }
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return b.build();
    }

    /** Notification de fin : image prête (aperçu) ou échec. */
    static void notifyFinished(Context ctx, String jobId, String charId, String lbl, String kind, File image, String error) {
        Context c = ctx.getApplicationContext();
        try {
            ensureChannels(c);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            boolean ok = error == null;
            String who = (lbl == null || lbl.isEmpty()) ? "ton personnage" : lbl;
            String title = ok ? "✓ Image prête · " + who : "✗ Image non créée · " + who;
            String text;
            if (!ok) text = error.length() > 160 ? error.substring(0, 160) + "…" : error;
            else if ("scene".equals(kind)) text = "La scène a été ajoutée à la conversation.";
            else if ("spont".equals(kind)) text = "Photo prête pour un message.";
            else if ("portrait".equals(kind)) text = "Proposition de visage prête : ouvre l’appli pour choisir.";
            else text = "Ajoutée à la galerie du profil.";
            int nid = 5000 + ((jobId == null ? 0 : jobId.hashCode()) & 0x3fff);
            final boolean hide = discreet(c);
            if (hide) { title = ok ? "Léa Studio" : "Léa Studio · échec"; text = ok ? "Image prête" : "Une image n’a pas pu être créée"; image = null; }
            Notification.Builder b = builder(c, CH_DONE)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(title)
                .setContentText(text)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion(c, CH_DONE, ok ? "Image prête" : "Image non créée"))
                .setAutoCancel(true)
                .setGroup("lea_gen_done")
                .setContentIntent(openAppIntent(c, charId, kind, nid));
            if (ok && image != null && image.isFile()) {
                Bitmap thumb = decodeThumb(image, 720);
                if (thumb != null) {
                    b.setLargeIcon(thumb);
                    b.setStyle(new Notification.BigPictureStyle().bigPicture(thumb).bigLargeIcon((Bitmap) null).setSummaryText(text));
                }
            }
            // Dans une série, seules la dernière image et les erreurs sonnent.
            if (ACTIVE.get() > 1 && ok) b.setOnlyAlertOnce(true).setPriority(Notification.PRIORITY_LOW);
            nm.notify(nid, b.build());
        } catch (Throwable ignored) {}
    }

    /** Message d'un personnage (réponse arrivée appli en arrière-plan, ou message spontané). */
    static void notifyMessage(Context ctx, String charId, String name, String text, File image, String kind) {
        Context c = ctx.getApplicationContext();
        try {
            ensureChannels(c);
            NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            String who = (name == null || name.isEmpty()) ? "Ton personnage" : name;
            String body = text == null ? "" : text.trim();
            if (body.isEmpty()) body = image != null ? "📷 Photo" : "Nouveau message";
            if (discreet(c)) { who = "Léa Studio"; body = "Nouveau message"; image = null; }
            int nid = 7000 + ((charId == null ? 0 : charId.hashCode()) & 0x3fff);
            Notification.Builder b = builder(c, CH_DONE)
                .setSmallIcon(R.drawable.ic_notif)
                .setContentTitle(("spont".equals(kind) ? "💌 " : "💬 ") + who)
                .setContentText(body)
                .setAutoCancel(true)
                .setCategory(Notification.CATEGORY_MESSAGE)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(publicVersion(c, CH_DONE, "Nouveau message"))
                .setContentIntent(openAppIntent(c, charId, "spont".equals(kind) ? "spont" : "chat", nid));
            Bitmap thumb = (image != null && image.isFile()) ? decodeThumb(image, 720) : null;
            if (thumb != null) {
                b.setLargeIcon(thumb);
                b.setStyle(new Notification.BigPictureStyle().bigPicture(thumb).bigLargeIcon((Bitmap) null).setSummaryText(body));
            } else {
                b.setStyle(new Notification.BigTextStyle().bigText(body));
            }
            nm.notify(nid, b.build());
        } catch (Throwable ignored) {}
    }

    private static boolean discreet(Context c) {
        return c.getSharedPreferences("lea_privacy", Context.MODE_PRIVATE).getBoolean("discreet", false);
    }

    /** Version affichée sur l'écran verrouillé : toujours neutre (pas de nom, pas de texte, pas d'image). */
    private static Notification publicVersion(Context c, String channel, String text) {
        return builder(c, channel).setSmallIcon(R.drawable.ic_notif).setContentTitle("Léa Studio").setContentText(text).build();
    }

    private static Bitmap decodeThumb(File f, int max) {
        try {
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(f.getAbsolutePath(), o);
            o.inSampleSize = 1;
            while (Math.max(o.outWidth, o.outHeight) / o.inSampleSize > max) o.inSampleSize *= 2;
            o.inJustDecodeBounds = false;
            return BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        } catch (Throwable e) {
            return null;
        }
    }

    // ---------- Cycle de vie du service ----------

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        ensureChannels(this);
        running = true;
        Notification n = buildRunning(this);
        try {
            if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_RUN, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            else startForeground(NOTIF_RUN, n);
        } catch (Throwable e) {
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        if (intent != null && ACTION_CANCEL.equals(intent.getAction())) {
            int n2 = LeaBridge.cancelQueuedJobs();
            detail = n2 > 0 ? n2 + " image(s) retirée(s) de la file" : detail;
            refresh(this);
        }
        acquireLocks();
        if (ACTIVE.get() <= 0) stopSelf();
        return START_NOT_STICKY;
    }

    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "LeaStudio:generation");
                wakeLock.setReferenceCounted(false);
            }
            // Filet de sécurité : jamais plus de 2 h d'affilée
            wakeLock.acquire(2 * 60 * 60 * 1000L);
        } catch (Throwable ignored) {}
        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                int mode = Build.VERSION.SDK_INT >= 29 ? WifiManager.WIFI_MODE_FULL_HIGH_PERF : WifiManager.WIFI_MODE_FULL;
                wifiLock = wm.createWifiLock(mode, "LeaStudio:generation");
                wifiLock.setReferenceCounted(false);
            }
            if (!wifiLock.isHeld()) wifiLock.acquire();
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        running = false;
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Throwable ignored) {}
        try { if (wifiLock != null && wifiLock.isHeld()) wifiLock.release(); } catch (Throwable ignored) {}
        try {
            if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE);
            else stopForeground(true);
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
