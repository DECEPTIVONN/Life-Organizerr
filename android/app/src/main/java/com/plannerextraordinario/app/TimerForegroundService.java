package com.plannerextraordinario.app;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Foreground service that powers live timer notifications on Android.
 *
 * Keeps an ongoing notification updated every second for quick timers,
 * scheduled alerts and Pomodoro sessions, exposes Pause/Resume, +5 min and
 * Complete actions, vibrates when time is over and mirrors state changes back
 * to the JavaScript layer through events.
 */
public class TimerForegroundService extends Service {

    public static final String ACTION_SYNC = "com.plannerextraordinario.app.action.LIVE_TIMER_SYNC";
    public static final String ACTION_WAKE = "com.plannerextraordinario.app.action.LIVE_TIMER_WAKE";
    public static final String ACTION_CONTROL = "com.plannerextraordinario.app.action.LIVE_TIMER_CONTROL";
    public static final String ACTION_EVENT = "com.plannerextraordinario.app.action.LIVE_TIMER_EVENT";

    public static final String EXTRA_SPECS = "specs";
    public static final String EXTRA_TIMER_ID = "timerId";
    public static final String EXTRA_CONTROL = "control";
    public static final String EXTRA_EVENT = "event";

    private static final String PREFS = "planner_live_timers_prefs";
    private static final String KEY_TIMERS = "timers";
    private static final String KEY_EVENTS = "pending_events";
    private static final String KEY_TOMBSTONES = "tombstones";

    private static final String CHANNEL_LIVE = "planner-timer-live";
    private static final String CHANNEL_ALERTS = "planner-timer-alerts";

    private static final int MAX_TIMERS = 8;
    private static final int LIVE_NOTIF_BASE = 31000;
    private static final int ALERT_NOTIF_BASE = 48000;
    private static final int WAKE_REQUEST_CODE = 9001;

    private final List<TimerItem> timers = new ArrayList<>();
    private JSONObject tombstones = new JSONObject();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private Runnable tickRunnable;
    private String foregroundId = null;
    private boolean foregroundActive = false;

    private static class TimerItem {
        String id = "";
        String mode = "timer";
        String title = "Timer";
        String body = "";
        String category = "";
        String phase = "focus";
        String scheduledTime = "";
        String scheduledDate = "";
        long targetAt = 0L;
        long pausedRemainMs = 0L;
        long durationMs = 0L;
        long phaseEndAt = 0L;
        long phasePausedRemainMs = 0L;
        long sessionKey = 0L;
        boolean paused = false;
        int cycle = 1;
        int totalCycles = 1;
        int focusMinutes = 25;
        int breakMinutes = 5;

        JSONObject toJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("id", id);
                o.put("mode", mode);
                o.put("title", title);
                o.put("body", body);
                o.put("category", category);
                o.put("phase", phase);
                o.put("scheduledTime", scheduledTime);
                o.put("scheduledDate", scheduledDate);
                o.put("targetAt", targetAt);
                o.put("paused", paused);
                o.put("pausedRemainMs", pausedRemainMs);
                o.put("durationMs", durationMs);
                o.put("phaseEndAt", phaseEndAt);
                o.put("phasePausedRemainMs", phasePausedRemainMs);
                o.put("sessionKey", sessionKey);
                o.put("cycle", cycle);
                o.put("totalCycles", totalCycles);
                o.put("focusMinutes", focusMinutes);
                o.put("breakMinutes", breakMinutes);
            } catch (Exception ignored) {
            }
            return o;
        }

        static TimerItem fromJson(@Nullable JSONObject o) {
            if (o == null) return null;
            TimerItem t = new TimerItem();
            t.id = o.optString("id", "");
            if (t.id.isEmpty()) return null;
            t.mode = o.optString("mode", "timer");
            if (!"timer".equals(t.mode) && !"pomodoro".equals(t.mode) && !"cronometer".equals(t.mode)) {
                t.mode = "timer";
            }
            t.title = o.optString("title", "Timer");
            if (t.title.isEmpty()) t.title = "Timer";
            t.body = o.optString("body", "");
            t.category = o.optString("category", "");
            t.phase = "break".equals(o.optString("phase", "focus")) ? "break" : "focus";
            t.scheduledTime = o.optString("scheduledTime", "");
            t.scheduledDate = o.optString("scheduledDate", "");
            t.targetAt = o.optLong("targetAt", 0L);
            t.paused = o.optBoolean("paused", false);
            t.pausedRemainMs = o.optLong("pausedRemainMs", 0L);
            t.durationMs = o.optLong("durationMs", 0L);
            t.phaseEndAt = o.optLong("phaseEndAt", 0L);
            t.phasePausedRemainMs = o.optLong("phasePausedRemainMs", 0L);
            t.sessionKey = o.optLong("sessionKey", t.targetAt);
            t.cycle = Math.max(1, o.optInt("cycle", 1));
            t.totalCycles = Math.max(1, o.optInt("totalCycles", 1));
            t.focusMinutes = Math.max(1, o.optInt("focusMinutes", 25));
            t.breakMinutes = Math.max(1, o.optInt("breakMinutes", 5));

            if (t.paused && t.pausedRemainMs <= 0) {
                if (t.targetAt > System.currentTimeMillis()) {
                    t.pausedRemainMs = t.targetAt - System.currentTimeMillis();
                } else if (t.targetAt <= 0) {
                    return null;
                }
            }
            if (t.targetAt <= 0 && t.pausedRemainMs > 0) {
                t.targetAt = System.currentTimeMillis() + t.pausedRemainMs;
                if (t.sessionKey <= 0) t.sessionKey = t.targetAt;
            }
            if (t.targetAt <= 0 && !t.paused) return null;
            if ("pomodoro".equals(t.mode)) {
                if (t.phaseEndAt <= 0 && t.targetAt > 0) {
                    long duration = ("break".equals(t.phase) ? t.breakMinutes : t.focusMinutes) * 60000L;
                    t.phaseEndAt = Math.min(t.targetAt, System.currentTimeMillis() + Math.max(60000L, duration));
                }
            } else {
                t.phaseEndAt = 0L;
            }
            return t;
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        try {
            ensureChannels();
            loadState();
        } catch (Throwable ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            String action = intent != null ? intent.getAction() : null;

            if (ACTION_SYNC.equals(action)) {
                String specs = intent != null ? intent.getStringExtra(EXTRA_SPECS) : null;
                reconcile(parseSpecs(specs));
                if (timers.isEmpty()) {
                    shutdown();
                    return START_NOT_STICKY;
                }
                enterForegroundAndTick();
                return START_STICKY;
            }

            if (ACTION_CONTROL.equals(action)) {
                String timerId = intent != null ? intent.getStringExtra(EXTRA_TIMER_ID) : null;
                String control = intent != null ? intent.getStringExtra(EXTRA_CONTROL) : null;
                handleControl(timerId, control);
                if (timers.isEmpty()) {
                    shutdown();
                    return START_NOT_STICKY;
                }
                enterForegroundAndTick();
                return START_STICKY;
            }

            // ACTION_WAKE, START_STICKY restart (null intent) or unknown action.
            if (timers.isEmpty()) {
                loadState();
            }
            if (!timers.isEmpty()) {
                if (processDue(System.currentTimeMillis())) {
                    persist();
                }
            }
            if (timers.isEmpty()) {
                shutdown();
                return START_NOT_STICKY;
            }
            enterForegroundAndTick();
            return START_STICKY;
        } catch (Throwable err) {
            // Never let a timer/service error crash the app process.
            shutdown();
            return START_NOT_STICKY;
        }
    }

    @Override
    public void onDestroy() {
        stopTicker();
        cancelWake();
        for (TimerItem t : timers) {
            try {
                NotificationManagerCompat.from(this).cancel(liveNotifId(t.id));
            } catch (Exception ignored) {
            }
        }
        foregroundId = null;
        persist();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    // ---------------------------------------------------------------------
    // Channels, foreground and notifications
    // ---------------------------------------------------------------------

    private void ensureChannels() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            if (nm.getNotificationChannel(CHANNEL_LIVE) == null) {
                NotificationChannel live = new NotificationChannel(
                    CHANNEL_LIVE,
                    "Timers em andamento",
                    NotificationManager.IMPORTANCE_LOW
                );
                live.setDescription("Acompanhamento em tempo real de timers, alertas agendados e Pomodoro.");
                live.setShowBadge(false);
                live.setSound(null, null);
                live.enableVibration(false);
                live.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(live);
            }

            if (nm.getNotificationChannel(CHANNEL_ALERTS) == null) {
                NotificationChannel alerts = new NotificationChannel(
                    CHANNEL_ALERTS,
                    "Conclusão de timers",
                    NotificationManager.IMPORTANCE_HIGH
                );
                alerts.setDescription("Avisos de conclusão de timer, mudança de fase do Pomodoro e alertas agendados.");
                alerts.enableVibration(true);
                alerts.setVibrationPattern(new long[]{0, 600, 250, 600, 250, 1000});
                alerts.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(alerts);
            }
        } catch (Exception ignored) {
        }
    }

    private void enterForegroundAndTick() {
        ensureChannels();
        renderAll();
        scheduleWake();
        if (hasRunningTimer()) {
            scheduleNextTick();
        } else {
            stopTicker();
        }
    }

    private boolean hasRunningTimer() {
        for (TimerItem t : timers) {
            if (!t.paused) return true;
        }
        return false;
    }

    private void startTicker() {
        if (tickRunnable == null) {
            tickRunnable = new Runnable() {
                @Override
                public void run() {
                    onTick();
                }
            };
        }
    }

    private void scheduleNextTick() {
        if (timers.isEmpty()) return;
        startTicker();
        handler.removeCallbacks(tickRunnable);
        long now = System.currentTimeMillis();
        long rem = now % 1000L;
        long delay = 1000L - rem;
        if (delay < 150L) delay += 1000L;
        handler.postDelayed(tickRunnable, delay);
    }

    private void stopTicker() {
        if (tickRunnable != null) {
            handler.removeCallbacks(tickRunnable);
        }
    }

    private void onTick() {
        try {
            if (timers.isEmpty()) {
                shutdown();
                return;
            }
            long now = System.currentTimeMillis();
            boolean changed = processDue(now);
            if (timers.isEmpty()) {
                persist();
                shutdown();
                return;
            }
            boolean anyRunning = hasRunningTimer();
            if (anyRunning || changed) {
                renderAll();
            }
            if (changed) {
                persist();
                scheduleWake();
            }
            if (anyRunning) {
                scheduleNextTick();
            } else {
                stopTicker();
            }
        } catch (Throwable err) {
            stopTicker();
            stopSelf();
        }
    }

    private void renderAll() {
        if (timers.isEmpty()) return;
        ensureChannels();
        NotificationManagerCompat nm = NotificationManagerCompat.from(this);
        TimerItem primary = timers.get(0);
        int primaryNotifId = liveNotifId(primary.id);
        Notification primaryNotification = buildLiveNotification(primary);

        if (!primary.id.equals(foregroundId)) {
            if (!startForegroundSafely(primaryNotifId, primaryNotification)) {
                // Without a valid foreground notification Android would crash the
                // app after startForegroundService(); stop cleanly instead.
                stopSelf();
                return;
            }
            if (foregroundId != null && !foregroundId.equals(primary.id)) {
                try {
                    nm.cancel(liveNotifId(foregroundId));
                } catch (Exception ignored) {
                }
            }
            foregroundId = primary.id;
        } else {
            try {
                nm.notify(primaryNotifId, primaryNotification);
            } catch (Exception ignored) {
            }
        }

        for (int i = 1; i < timers.size(); i++) {
            TimerItem t = timers.get(i);
            try {
                nm.notify(liveNotifId(t.id), buildLiveNotification(t));
            } catch (Exception ignored) {
            }
        }
    }

    private boolean startForegroundSafely(int notificationId, Notification notification) {
        try {
            int type = Build.VERSION.SDK_INT >= 34
                ? ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                : 0;
            ServiceCompat.startForeground(this, notificationId, notification, type);
            foregroundActive = true;
            return true;
        } catch (Throwable firstErr) {
            try {
                startForeground(notificationId, notification);
                foregroundActive = true;
                return true;
            } catch (Throwable ignored) {
                foregroundActive = false;
                return false;
            }
        }
    }

    private Notification buildPlaceholderNotification() {
        return new NotificationCompat.Builder(this, CHANNEL_LIVE)
            .setSmallIcon(R.drawable.ic_stat_planner)
            .setContentTitle("Life Organizer")
            .setContentText("Atualizando timers...")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .build();
    }

    private void ensureForegroundForStop() {
        if (foregroundActive) return;
        try {
            startForegroundSafely(LIVE_NOTIF_BASE, buildPlaceholderNotification());
        } catch (Throwable ignored) {
        }
    }

    private long remainingMs(TimerItem t, long now) {
        if (t.paused) return Math.max(0L, t.pausedRemainMs);
        return Math.max(0L, t.targetAt - now);
    }

    private long phaseRemainingMs(TimerItem t, long now) {
        if (t.paused) {
            if (t.phasePausedRemainMs > 0) return Math.max(0L, t.phasePausedRemainMs);
            return Math.max(0L, t.pausedRemainMs);
        }
        long end = t.phaseEndAt > 0 ? t.phaseEndAt : t.targetAt;
        return Math.max(0L, end - now);
    }

    private int computeProgress(TimerItem t, long now) {
        long total;
        long remaining;
        if ("pomodoro".equals(t.mode)) {
            boolean breakPhase = "break".equals(t.phase);
            total = Math.max(1L, (breakPhase ? t.breakMinutes : t.focusMinutes) * 60000L);
            remaining = phaseRemainingMs(t, now);
        } else {
            if (t.durationMs <= 0) return 0;
            total = t.durationMs;
            remaining = remainingMs(t, now);
        }
        long elapsed = Math.max(0L, total - remaining);
        return (int) Math.min(100L, Math.max(0L, Math.round((elapsed * 100.0) / total)));
    }

    private static String formatDuration(long ms) {
        long secs = Math.max(0L, (ms + 999L) / 1000L);
        long h = secs / 3600L;
        long m = (secs % 3600L) / 60L;
        long s = secs % 60L;
        if (h > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%02d:%02d", m, s);
    }

    private Notification buildLiveNotification(TimerItem t) {
        long now = System.currentTimeMillis();
        long remaining = remainingMs(t, now);
        boolean paused = t.paused;
        boolean pomo = "pomodoro".equals(t.mode);
        boolean cron = "cronometer".equals(t.mode);

        String title;
        String text;
        if (pomo) {
            boolean breakPhase = "break".equals(t.phase);
            long phaseRem = phaseRemainingMs(t, now);
            title = (breakPhase ? "☕ Pausa" : "🍅 Foco") + " • " + t.title;
            StringBuilder sb = new StringBuilder();
            if (paused) sb.append("Pausado • ");
            sb.append(formatDuration(phaseRem)).append(breakPhase ? " de pausa" : " de foco");
            if (t.totalCycles > 1) {
                sb.append(" • Ciclo ").append(Math.max(1, t.cycle)).append("/").append(t.totalCycles);
            }
            sb.append(" • Sessão: ").append(formatDuration(remaining));
            text = sb.toString();
        } else if (cron) {
            title = "⏰ " + t.title;
            String when = (t.scheduledTime != null && !t.scheduledTime.isEmpty()) ? " (" + t.scheduledTime + ")" : "";
            text = (paused ? "Pausado • " : "Agendado" + when + " • ") + formatDuration(remaining) + " restantes";
        } else {
            title = "⏱ " + t.title;
            text = (paused ? "Pausado • " : "") + formatDuration(remaining) + " restantes";
        }

        NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_LIVE)
            .setSmallIcon(R.drawable.ic_stat_planner)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setColor(0xFFF97316)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openAppIntent(t.id));

        if (!paused) {
            long chronoBase = (pomo && t.phaseEndAt > 0) ? t.phaseEndAt : t.targetAt;
            b.setWhen(chronoBase);
            b.setUsesChronometer(true);
            b.setChronometerCountDown(true);
        } else {
            b.setShowWhen(false);
        }

        if (!cron) {
            b.setProgress(100, computeProgress(t, now), false);
        }

        if ("timer".equals(t.mode) || pomo) {
            b.addAction(0, paused ? "Continuar" : "Pausar",
                controlIntent(t.id, paused ? "resume" : "pause"));
            b.addAction(0, "+5 min", controlIntent(t.id, "add5"));
        }
        b.addAction(0, cron ? "Cancelar" : "Concluir", controlIntent(t.id, "complete"));

        return b.build();
    }

    private int liveNotifId(String timerId) {
        return LIVE_NOTIF_BASE + (Math.abs(timerId.hashCode()) % 15000);
    }

    private int alertNotifId(String key) {
        return ALERT_NOTIF_BASE + (Math.abs(key.hashCode()) % 15000);
    }

    private PendingIntent openAppIntent(String timerId) {
        Intent i = new Intent(this, MainActivity.class);
        i.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra("liveTimerId", timerId);
        int req = 7000 + (Math.abs(timerId.hashCode()) % 500);
        return PendingIntent.getActivity(
            this,
            req,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private PendingIntent controlIntent(String timerId, String control) {
        Intent i = new Intent(this, TimerForegroundService.class);
        i.setAction(ACTION_CONTROL);
        i.putExtra(EXTRA_TIMER_ID, timerId);
        i.putExtra(EXTRA_CONTROL, control);
        int req = 1000 + (Math.abs((timerId + ":" + control).hashCode()) % 9000);
        return PendingIntent.getService(
            this,
            req,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private PendingIntent wakeIntent() {
        Intent i = new Intent(this, TimerForegroundService.class);
        i.setAction(ACTION_WAKE);
        return PendingIntent.getService(
            this,
            WAKE_REQUEST_CODE,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    // ---------------------------------------------------------------------
    // Timer lifecycle
    // ---------------------------------------------------------------------

    private boolean processDue(long now) {
        boolean changed = false;
        Iterator<TimerItem> it = timers.iterator();
        while (it.hasNext()) {
            TimerItem t = it.next();
            if (t.paused) continue;

            if (now >= t.targetAt) {
                it.remove();
                finishSession(t, now, true);
                changed = true;
                continue;
            }

            if ("pomodoro".equals(t.mode)) {
                if (t.phaseEndAt <= 0) {
                    long duration = ("break".equals(t.phase) ? t.breakMinutes : t.focusMinutes) * 60000L;
                    t.phaseEndAt = Math.min(t.targetAt, now + Math.max(60000L, duration));
                    changed = true;
                }
                if (t.phaseEndAt > 0 && now >= t.phaseEndAt) {
                    boolean toBreak = "focus".equals(t.phase);
                    String nextPhase = toBreak ? "break" : "focus";
                    int nextCycle = toBreak ? Math.max(1, t.cycle) : Math.max(1, t.cycle) + 1;
                    long duration = (toBreak ? t.breakMinutes : t.focusMinutes) * 60000L;
                    long nextEnd = Math.min(t.targetAt, now + Math.max(60000L, duration));
                    if (nextEnd <= now) {
                        it.remove();
                        finishSession(t, now, true);
                        changed = true;
                        continue;
                    }
                    t.phase = nextPhase;
                    t.cycle = nextCycle;
                    t.phaseEndAt = nextEnd;
                    changed = true;
                    notifyPhaseTransition(t, nextPhase, nextCycle);
                }
            }
        }
        return changed;
    }

    private void finishSession(TimerItem t, long now, boolean timeReached) {
        long key = t.sessionKey != 0 ? t.sessionKey : t.targetAt;
        setTombstone(t.id, key);
        try {
            NotificationManagerCompat.from(this).cancel(liveNotifId(t.id));
        } catch (Exception ignored) {
        }
        if (timeReached) {
            postCompletionAlert(t);
            vibrate(new long[]{0L, 600L, 250L, 600L, 250L, 1000L});
            queueEvent(event("finished", t));
        } else {
            queueEvent(event("complete", t));
        }
        if (t.id.equals(foregroundId)) {
            foregroundId = null;
        }
    }

    private void notifyPhaseTransition(TimerItem t, String nextPhase, int cycle) {
        boolean toBreak = "break".equals(nextPhase);
        String title = toBreak
            ? "☕ Hora da Pausa! • " + t.title
            : "⚡ Fim da Pausa! Volte ao Foco • " + t.title;
        String text = toBreak
            ? "Bloco de foco concluído. Descanse por " + t.breakMinutes + " min."
            : "Descanso finalizado. Próximo ciclo de foco" + (t.totalCycles > 1 ? " (" + cycle + "/" + t.totalCycles + ")" : "") + ".";
        postAlert(alertNotifId(t.id + "-phase-" + cycle), title, text, t);
        vibrate(new long[]{0L, 350L, 150L, 350L});

        JSONObject ev = event("phase", t);
        try {
            ev.put("phase", nextPhase);
            ev.put("cycle", cycle);
            ev.put("phaseEndAt", t.phaseEndAt);
            ev.put("targetAt", t.targetAt);
        } catch (Exception ignored) {
        }
        queueEvent(ev);
    }

    private void postCompletionAlert(TimerItem t) {
        String title;
        String text;
        if ("pomodoro".equals(t.mode)) {
            title = "🍅 Sessão Pomodoro concluída! • " + t.title;
            text = "Sessão concluída. Bom trabalho!";
        } else if ("cronometer".equals(t.mode)) {
            title = "⏰ " + t.title + (t.scheduledTime != null && !t.scheduledTime.isEmpty() ? " (" + t.scheduledTime + ")" : "");
            text = "Horário atingido!";
        } else {
            title = "⏱ Tempo concluído! • " + t.title;
            text = "O timer terminou.";
        }
        postAlert(alertNotifId(t.id + "-done"), title, text, t);
    }

    private void postAlert(int notificationId, String title, String text, TimerItem t) {
        try {
            NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ALERTS)
                .setSmallIcon(R.drawable.ic_stat_planner)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setAutoCancel(true)
                .setColor(0xFFF97316)
                .setContentIntent(openAppIntent(t.id));
            NotificationManagerCompat.from(this).notify(notificationId, b.build());
        } catch (Exception ignored) {
        }
    }

    private void handleControl(String timerId, String control) {
        if (timerId == null || control == null) return;
        TimerItem t = null;
        for (TimerItem item : timers) {
            if (timerId.equals(item.id)) {
                t = item;
                break;
            }
        }
        if (t == null) return;
        long now = System.currentTimeMillis();

        if ("pause".equals(control)) {
            if (t.paused) return;
            t.paused = true;
            t.pausedRemainMs = Math.max(0L, t.targetAt - now);
            if ("pomodoro".equals(t.mode)) {
                long end = t.phaseEndAt > 0 ? t.phaseEndAt : t.targetAt;
                t.phasePausedRemainMs = Math.max(0L, end - now);
            }
            JSONObject ev = event("pause", t);
            try {
                ev.put("remainingMs", t.pausedRemainMs);
                if ("pomodoro".equals(t.mode)) ev.put("phaseRemainingMs", t.phasePausedRemainMs);
            } catch (Exception ignored) {
            }
            queueEvent(ev);
            persist();
            return;
        }

        if ("resume".equals(control)) {
            if (!t.paused) return;
            long totalRemain = t.pausedRemainMs > 0 ? t.pausedRemainMs : Math.max(0L, t.targetAt - now);
            long newTarget = now + totalRemain;
            t.targetAt = newTarget;
            if ("pomodoro".equals(t.mode)) {
                long phaseRemain = t.phasePausedRemainMs > 0 ? t.phasePausedRemainMs : totalRemain;
                long phaseEnd = now + phaseRemain;
                if (t.phaseEndAt <= 0 || phaseEnd > newTarget) phaseEnd = newTarget;
                t.phaseEndAt = Math.max(now + 1000L, phaseEnd);
                if (t.phaseEndAt > newTarget) t.phaseEndAt = newTarget;
            }
            t.paused = false;
            t.pausedRemainMs = 0L;
            t.phasePausedRemainMs = 0L;
            t.sessionKey = t.targetAt;
            JSONObject ev = event("resume", t);
            try {
                ev.put("targetAt", t.targetAt);
                if ("pomodoro".equals(t.mode)) ev.put("phaseEndAt", t.phaseEndAt);
            } catch (Exception ignored) {
            }
            queueEvent(ev);
            persist();
            return;
        }

        if ("add5".equals(control)) {
            if (!"timer".equals(t.mode) && !"pomodoro".equals(t.mode)) return;
            if (t.paused) {
                t.pausedRemainMs += 300000L;
                if ("pomodoro".equals(t.mode)) t.phasePausedRemainMs += 300000L;
            } else {
                t.targetAt += 300000L;
                t.sessionKey = t.targetAt;
                if ("pomodoro".equals(t.mode) && t.phaseEndAt > 0) t.phaseEndAt += 300000L;
            }
            JSONObject ev = event("add5", t);
            try {
                ev.put("targetAt", t.targetAt);
                if ("pomodoro".equals(t.mode)) ev.put("phaseEndAt", t.phaseEndAt);
                ev.put("pendingPausedRemainMs", t.pausedRemainMs);
            } catch (Exception ignored) {
            }
            queueEvent(ev);
            persist();
            return;
        }

        if ("complete".equals(control)) {
            timers.remove(t);
            finishSession(t, now, false);
            persist();
        }
    }

    private void shutdown() {
        // If the service was started with startForegroundService(), Android requires
        // startForeground() before stopping; otherwise it kills the app process.
        ensureForegroundForStop();
        stopTicker();
        cancelWake();
        NotificationManagerCompat nm = NotificationManagerCompat.from(this);
        for (TimerItem t : timers) {
            try {
                nm.cancel(liveNotifId(t.id));
            } catch (Exception ignored) {
            }
        }
        if (foregroundId != null) {
            try {
                nm.cancel(liveNotifId(foregroundId));
            } catch (Exception ignored) {
            }
            foregroundId = null;
        }
        try {
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        } catch (Throwable ignored) {
        }
        foregroundActive = false;
        stopSelf();
    }

    private void vibrate(long[] pattern) {
        try {
            Vibrator vibrator;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager manager = (VibratorManager) getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                vibrator = manager != null ? manager.getDefaultVibrator() : null;
            } else {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
        }
    }

    // ---------------------------------------------------------------------
    // Wake-up alarms (keeps completion exact while the device sleeps)
    // ---------------------------------------------------------------------

    private void scheduleWake() {
        try {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            long now = System.currentTimeMillis();
            long next = Long.MAX_VALUE;
            for (TimerItem t : timers) {
                if (t.paused) continue;
                if (t.targetAt > now && t.targetAt < next) next = t.targetAt;
                if ("pomodoro".equals(t.mode) && t.phaseEndAt > now && t.phaseEndAt < next) {
                    next = t.phaseEndAt;
                }
            }
            PendingIntent pi = wakeIntent();
            if (next == Long.MAX_VALUE) {
                am.cancel(pi);
                return;
            }
            boolean exactAllowed = true;
            if (Build.VERSION.SDK_INT >= 31) {
                exactAllowed = am.canScheduleExactAlarms();
            }
            if (exactAllowed) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, pi);
            }
        } catch (Exception err) {
            try {
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + 1000L, wakeIntent());
            } catch (Exception ignored) {
            }
        }
    }

    private void cancelWake() {
        try {
            AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
            if (am != null) am.cancel(wakeIntent());
        } catch (Exception ignored) {
        }
    }

    // ---------------------------------------------------------------------
    // State, reconciliation and events
    // ---------------------------------------------------------------------

    private SharedPreferences prefs() {
        return getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void loadState() {
        timers.clear();
        try {
            JSONArray arr = new JSONArray(prefs().getString(KEY_TIMERS, "[]"));
            for (int i = 0; i < arr.length() && timers.size() < MAX_TIMERS; i++) {
                TimerItem t = TimerItem.fromJson(arr.optJSONObject(i));
                if (t != null) timers.add(t);
            }
        } catch (Exception ignored) {
        }
        try {
            tombstones = new JSONObject(prefs().getString(KEY_TOMBSTONES, "{}"));
        } catch (Exception ignored) {
            tombstones = new JSONObject();
        }
    }

    private void persist() {
        try {
            JSONArray arr = new JSONArray();
            for (TimerItem t : timers) arr.put(t.toJson());
            prefs().edit().putString(KEY_TIMERS, arr.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private void setTombstone(String id, long key) {
        try {
            tombstones.put(id, key);
            if (tombstones.length() > 80) {
                Iterator<String> keys = tombstones.keys();
                if (keys.hasNext()) tombstones.remove(keys.next());
            }
            prefs().edit().putString(KEY_TOMBSTONES, tombstones.toString()).apply();
        } catch (Exception ignored) {
        }
    }

    private List<TimerItem> parseSpecs(String raw) {
        List<TimerItem> list = new ArrayList<>();
        if (raw == null || raw.isEmpty()) return list;
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length() && list.size() < MAX_TIMERS; i++) {
                TimerItem t = TimerItem.fromJson(arr.optJSONObject(i));
                if (t != null) list.add(t);
            }
        } catch (Exception ignored) {
        }
        return list;
    }

    private void reconcile(List<TimerItem> incoming) {
        Set<String> previousIds = new HashSet<>();
        for (TimerItem t : timers) previousIds.add(t.id);

        List<TimerItem> next = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        long now = System.currentTimeMillis();
        boolean tombstonesChanged = false;

        for (TimerItem in : incoming) {
            if (seen.contains(in.id)) continue;

            long tomb = tombstones.optLong(in.id, Long.MIN_VALUE);
            long key = in.sessionKey != 0 ? in.sessionKey : in.targetAt;
            if (tomb != Long.MIN_VALUE && key > 0 && key <= tomb) {
                // This session already finished natively; ignore a stale sync.
                continue;
            }
            if (tomb != Long.MIN_VALUE && key > tomb) {
                tombstones.remove(in.id);
                tombstonesChanged = true;
            }

            TimerItem current = null;
            for (TimerItem cur : timers) {
                if (cur.id.equals(in.id)) {
                    current = cur;
                    break;
                }
            }

            if (current != null) {
                // The service paused from the notification, but JavaScript still
                // sends the pre-pause running state with the same target.
                if (current.paused && !in.paused) {
                    long currentKey = current.sessionKey != 0 ? current.sessionKey : current.targetAt;
                    long incomingKey = in.sessionKey != 0 ? in.sessionKey : in.targetAt;
                    if (incomingKey == currentKey && in.targetAt == current.targetAt) {
                        in.paused = true;
                        in.pausedRemainMs = current.pausedRemainMs;
                        in.phasePausedRemainMs = current.phasePausedRemainMs;
                        in.targetAt = current.targetAt;
                    }
                }

                // The service resumed from the notification, but JavaScript still
                // sends a stale paused state pointing at the old target.
                if (!current.paused && in.paused) {
                    if (in.targetAt > 0 && current.targetAt > 0 && in.targetAt + 1500L < current.targetAt) {
                        in.paused = false;
                        in.pausedRemainMs = 0L;
                        in.phasePausedRemainMs = 0L;
                        in.targetAt = current.targetAt;
                        if ("pomodoro".equals(in.mode) && current.phaseEndAt > 0) {
                            in.phase = current.phase;
                            in.phaseEndAt = current.phaseEndAt;
                            in.cycle = current.cycle;
                        }
                    }
                }

                if ("pomodoro".equals(in.mode) && "pomodoro".equals(current.mode)) {
                    // Preserve a phase transition already applied by the service when
                    // JavaScript sends a stale phaseEndAt that is already in the past.
                    if (in.phaseEndAt > 0 && in.phaseEndAt <= now && current.phaseEndAt > now) {
                        in.phase = current.phase;
                        in.phaseEndAt = current.phaseEndAt;
                        in.cycle = current.cycle;
                    }
                }
            }

            next.add(in);
            seen.add(in.id);
        }

        timers.clear();
        timers.addAll(next);
        persist();
        if (tombstonesChanged) {
            try {
                prefs().edit().putString(KEY_TOMBSTONES, tombstones.toString()).apply();
            } catch (Exception ignored) {
            }
        }

        NotificationManagerCompat nm = NotificationManagerCompat.from(this);
        for (String oldId : previousIds) {
            if (!seen.contains(oldId)) {
                try {
                    nm.cancel(liveNotifId(oldId));
                } catch (Exception ignored) {
                }
                if (oldId.equals(foregroundId)) foregroundId = null;
            }
        }
    }

    private JSONObject event(String type, TimerItem t) {
        JSONObject ev = new JSONObject();
        try {
            ev.put("eid", UUID.randomUUID().toString());
            ev.put("type", type);
            ev.put("id", t.id);
            ev.put("mode", t.mode);
        } catch (Exception ignored) {
        }
        return ev;
    }

    private void queueEvent(JSONObject event) {
        String eventJson = "";
        try {
            if (!event.has("eid")) event.put("eid", UUID.randomUUID().toString());
            eventJson = event.toString();
            synchronized (TimerForegroundService.class) {
                JSONArray queue = readEventQueue(this);
                queue.put(event);
                while (queue.length() > 50) queue.remove(0);
                prefs().edit().putString(KEY_EVENTS, queue.toString()).apply();
            }
        } catch (Exception ignored) {
        }

        if (!eventJson.isEmpty()) {
            try {
                Intent broadcast = new Intent(ACTION_EVENT);
                broadcast.setPackage(getPackageName());
                broadcast.putExtra(EXTRA_EVENT, eventJson);
                sendBroadcast(broadcast);
            } catch (Exception ignored) {
            }
        }
    }

    private static JSONArray readEventQueue(Context ctx) {
        try {
            String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_EVENTS, "[]");
            return new JSONArray(raw);
        } catch (Exception ignored) {
            return new JSONArray();
        }
    }

    /** Removes one pending event after the plugin delivered it live to JavaScript. */
    public static void removePendingEvent(Context ctx, String eventJson) {
        if (ctx == null || eventJson == null || eventJson.isEmpty()) return;
        try {
            JSONObject event = new JSONObject(eventJson);
            String eid = event.optString("eid", "");
            if (eid.isEmpty()) return;
            synchronized (TimerForegroundService.class) {
                JSONArray queue = readEventQueue(ctx);
                JSONArray next = new JSONArray();
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject item = queue.optJSONObject(i);
                    if (item != null && !eid.equals(item.optString("eid", ""))) {
                        next.put(item);
                    }
                }
                ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                    .edit().putString(KEY_EVENTS, next.toString()).apply();
            }
        } catch (Exception ignored) {
        }
    }

    /** Drains all pending events (used when the app opens after being closed). */
    public static JSArray drainPendingEvents(Context ctx) {
        JSArray result = new JSArray();
        if (ctx == null) return result;
        synchronized (TimerForegroundService.class) {
            JSONArray queue = readEventQueue(ctx);
            for (int i = 0; i < queue.length(); i++) {
                result.put(queue.opt(i));
            }
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit().putString(KEY_EVENTS, "[]").apply();
        }
        return result;
    }
}
