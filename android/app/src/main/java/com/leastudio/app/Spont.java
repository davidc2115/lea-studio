package com.leastudio.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;

/**
 * Messages spontanés : le texte (et la photo) sont préparés quand tu quittes l'appli,
 * puis livrés plus tard par une alarme, en notification, même appli fermée.
 * Les messages livrés attendent dans une boîte que l'appli rattache à la conversation.
 */
public class Spont extends BroadcastReceiver {
    private static final String PREFS = "lea_spont";
    private static final Object LOCK = new Object();
    private static final long WAIT_IMAGE_MAX = 60 * 60 * 1000L; // on attend la photo au plus 1 h
    private static final long RETRY = 5 * 60 * 1000L;

    private static SharedPreferences sp(Context c) {
        return c.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context c, String key) {
        try { return new JSONArray(sp(c).getString(key, "[]")); } catch (Exception e) { return new JSONArray(); }
    }

    private static void write(Context c, String key, JSONArray a) {
        sp(c).edit().putString(key, a.toString()).apply();
    }

    /** Ajoute ou remplace le message prévu pour ce personnage. */
    static void schedule(Context c, JSONObject entry) {
        synchronized (LOCK) {
            String charId = entry.optString("charId");
            JSONArray pending = read(c, "pending");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject o = pending.optJSONObject(i);
                if (o == null) continue;
                if (!charId.equals(o.optString("charId"))) { keep.put(o); continue; }
                // Nouveau texte, même photo : elle a pu être finie entre-temps
                String job = entry.optString("imageJobId");
                if (!job.isEmpty() && job.equals(o.optString("imageJobId")) && entry.optString("imageKey").isEmpty()) {
                    try {
                        entry.put("imageKey", o.optString("imageKey"));
                        if (o.optBoolean("imageFailed", false)) entry.put("imageFailed", true);
                    } catch (Exception ignored) {}
                }
            }
            keep.put(entry);
            write(c, "pending", keep);
        }
        scheduleNext(c);
    }

    /** Annule le message prévu (pas encore livré) ; renvoie la clé de sa photo pour la supprimer. */
    static String cancel(Context c, String charId) {
        String image = "";
        synchronized (LOCK) {
            JSONArray pending = read(c, "pending");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject o = pending.optJSONObject(i);
                if (o == null) continue;
                if (charId == null || charId.isEmpty() || charId.equals(o.optString("charId"))) image = o.optString("imageKey", image);
                else keep.put(o);
            }
            write(c, "pending", keep);
        }
        scheduleNext(c);
        return image;
    }

    static String pendingJson(Context c) { synchronized (LOCK) { return read(c, "pending").toString(); } }
    static String deliveredJson(Context c) { synchronized (LOCK) { return read(c, "delivered").toString(); } }

    static void ack(Context c, String id) {
        synchronized (LOCK) {
            JSONArray d = read(c, "delivered");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < d.length(); i++) {
                JSONObject o = d.optJSONObject(i);
                if (o != null && !String.valueOf(id).equals(o.optString("id"))) keep.put(o);
            }
            write(c, "delivered", keep);
        }
    }

    /** Fin de génération de la photo d'un message prévu, ou déjà livré sans elle. Faux : plus aucun message ne l'attend. */
    static boolean onImageDone(Context c, String jobId, String key, boolean refused) {
        boolean found = false;
        synchronized (LOCK) {
            for (String list : new String[] { "pending", "delivered" }) {
                JSONArray a = read(c, list);
                boolean here = false;
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    if (o == null || !jobId.equals(o.optString("imageJobId"))) continue;
                    here = true;
                    try {
                        if (key != null && key.startsWith("gallery:")) o.put("imageKey", key);
                        else { o.put("imageFailed", true); if (refused) o.put("imageRefused", true); }
                    } catch (Exception ignored) {}
                }
                if (here) { write(c, list, a); found = true; }
            }
        }
        return found;
    }

    /** Un message prévu ou livré attend-il encore cette photo ? */
    static boolean waitsFor(Context c, String jobId) {
        synchronized (LOCK) {
            for (String list : new String[] { "pending", "delivered" }) {
                JSONArray a = read(c, list);
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    if (o != null && jobId.equals(o.optString("imageJobId"))) return true;
                }
            }
        }
        return false;
    }

    /** Photo retentée : le message attend désormais ce nouveau travail. */
    static void moveJob(Context c, String from, String to) {
        synchronized (LOCK) {
            for (String list : new String[] { "pending", "delivered" }) {
                JSONArray a = read(c, list);
                boolean here = false;
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.optJSONObject(i);
                    if (o == null || !from.equals(o.optString("imageJobId"))) continue;
                    try { o.put("imageJobId", to); here = true; } catch (Exception ignored) {}
                }
                if (here) write(c, list, a);
            }
        }
    }

    /** Livre les messages arrivés à échéance, puis programme la prochaine alarme. */
    static void fireDue(Context c) {
        long now = System.currentTimeMillis();
        synchronized (LOCK) {
            JSONArray pending = read(c, "pending");
            JSONArray delivered = read(c, "delivered");
            JSONArray keep = new JSONArray();
            for (int i = 0; i < pending.length(); i++) {
                JSONObject o = pending.optJSONObject(i);
                if (o == null) continue;
                long at = o.optLong("fireAt", 0);
                boolean waitingImage = o.optString("imageJobId").length() > 0 && o.optString("imageKey").isEmpty()
                    && !o.optBoolean("imageFailed", false);
                if (at > now || (waitingImage && now - at < WAIT_IMAGE_MAX)) { keep.put(o); continue; }
                String key = o.optString("imageKey", "");
                File img = key.startsWith("gallery:") ? new File(c.getFilesDir(), "gallery/" + key.substring(8)) : null;
                GenService.notifyMessage(c, o.optString("charId"), o.optString("name"), o.optString("text"), img, "spont");
                try { o.put("firedAt", now); } catch (Exception ignored) {}
                delivered.put(o);
            }
            write(c, "pending", keep);
            write(c, "delivered", delivered);
        }
        scheduleNext(c);
    }

    private static PendingIntent alarmIntent(Context c) {
        Intent i = new Intent(c.getApplicationContext(), Spont.class).setAction("com.leastudio.app.SPONT_FIRE");
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c.getApplicationContext(), 31, i, flags);
    }

    static void scheduleNext(Context c) {
        long next = Long.MAX_VALUE;
        long now = System.currentTimeMillis();
        synchronized (LOCK) {
            JSONArray pending = read(c, "pending");
            for (int i = 0; i < pending.length(); i++) {
                JSONObject o = pending.optJSONObject(i);
                if (o == null) continue;
                long at = o.optLong("fireAt", 0);
                if (at <= now) at = now + RETRY; // en attente de sa photo
                next = Math.min(next, at);
            }
        }
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = alarmIntent(c);
        am.cancel(pi);
        if (next == Long.MAX_VALUE) return;
        try {
            if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
            else am.set(AlarmManager.RTC_WAKEUP, next, pi);
        } catch (Throwable ignored) {}
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? "" : String.valueOf(intent.getAction());
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || "android.intent.action.MY_PACKAGE_REPLACED".equals(action)) {
            scheduleNext(context);
            return;
        }
        fireDue(context);
    }
}
