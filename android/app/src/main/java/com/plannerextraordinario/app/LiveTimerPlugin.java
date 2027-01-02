package com.plannerextraordinario.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.util.Iterator;

/**
 * Capacitor bridge for the live timer notifications (quick timer, scheduled
 * alert and Pomodoro). JS sends the active reminders and receives state events
 * produced by notification actions and timer completions.
 */
@CapacitorPlugin(name = "LiveTimer")
public class LiveTimerPlugin extends Plugin {

    private BroadcastReceiver timerEventReceiver;
    private boolean receiverRegistered = false;

    @Override
    public void load() {
        try {
            timerEventReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (intent == null || !TimerForegroundService.ACTION_EVENT.equals(intent.getAction())) return;
                    String eventJson = intent.getStringExtra(TimerForegroundService.EXTRA_EVENT);
                    if (eventJson == null || eventJson.isEmpty()) return;
                    TimerForegroundService.removePendingEvent(context, eventJson);
                    try {
                        JSONObject parsed = new JSONObject(eventJson);
                        JSObject payload = new JSObject();
                        Iterator<String> keys = parsed.keys();
                        while (keys.hasNext()) {
                            String key = keys.next();
                            payload.put(key, parsed.opt(key));
                        }
                        notifyListeners("timerEvent", payload);
                    } catch (Exception ignored) {
                    }
                }
            };
            ContextCompat.registerReceiver(
                getContext(),
                timerEventReceiver,
                new IntentFilter(TimerForegroundService.ACTION_EVENT),
                ContextCompat.RECEIVER_NOT_EXPORTED
            );
            receiverRegistered = true;
        } catch (Throwable ignored) {
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (receiverRegistered && timerEventReceiver != null) {
            try {
                getContext().unregisterReceiver(timerEventReceiver);
            } catch (Exception ignored) {
            }
        }
        receiverRegistered = false;
        super.handleOnDestroy();
    }

    @PluginMethod
    public void syncTimers(PluginCall call) {
        Context ctx = getContext();
        JSObject ret = new JSObject();
        boolean notificationsEnabled = false;
        try {
            notificationsEnabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        } catch (Exception ignored) {
        }
        ret.put("available", notificationsEnabled);

        JSArray timers = call.getArray("timers");
        String specs = timers != null ? timers.toString() : "[]";
        if (!notificationsEnabled) specs = "[]";
        ret.put("active", !"[]".equals(specs));

        try {
            Intent intent = new Intent(ctx, TimerForegroundService.class);
            intent.setAction(TimerForegroundService.ACTION_SYNC);
            intent.putExtra(TimerForegroundService.EXTRA_SPECS, specs);
            if ("[]".equals(specs)) {
                // No active timers: never start the service just to stop it.
                ctx.stopService(intent);
            } else {
                ContextCompat.startForegroundService(ctx, intent);
            }
        } catch (Exception err) {
            ret.put("available", false);
            ret.put("active", false);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingActions(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            ret.put("actions", TimerForegroundService.drainPendingEvents(getContext()));
        } catch (Throwable err) {
            ret.put("actions", new JSArray());
        }
        call.resolve(ret);
    }
}
