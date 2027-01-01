package com.plannerextraordinario.app;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Native Android immersive fullscreen helper.
 * Hides both the status bar and the system navigation bar without requiring
 * a user gesture, matching the PWA fullscreen experience.
 */
@CapacitorPlugin(name = "NativeFullscreen")
public class FullscreenPlugin extends Plugin {

    private static final String PREFS_NAME = "planner_fullscreen_prefs";
    private static final String KEY_AUTO_FULLSCREEN = "auto_fullscreen";

    private static volatile boolean currentFullscreen = false;
    private static volatile boolean manualExitThisSession = false;

    private static SharedPreferences getPrefs(Context context) {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static boolean isAutoFullscreenEnabled(Context context) {
        return getPrefs(context).getBoolean(KEY_AUTO_FULLSCREEN, true);
    }

    public static void setAutoFullscreenEnabled(Context context, boolean enabled) {
        getPrefs(context).edit().putBoolean(KEY_AUTO_FULLSCREEN, enabled).apply();
        if (enabled) {
            manualExitThisSession = false;
        }
    }

    public static void applyIfAutoEnabled(Activity activity) {
        if (activity == null) return;
        if (isAutoFullscreenEnabled(activity) && !manualExitThisSession) {
            applyImmersive(activity, true);
        }
    }

    public static void applyImmersive(Activity activity, boolean enabled) {
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            if (window == null) return;

            View decorView = window.getDecorView();

            // Allow content to extend edge-to-edge behind system bars and cutouts
            WindowCompat.setDecorFitsSystemWindows(window, false);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                int targetMode = enabled
                    ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                if (lp.layoutInDisplayCutoutMode != targetMode) {
                    lp.layoutInDisplayCutoutMode = targetMode;
                    window.setAttributes(lp);
                }
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                if (enabled) {
                    window.setStatusBarColor(Color.TRANSPARENT);
                    window.setNavigationBarColor(Color.TRANSPARENT);
                } else {
                    window.setStatusBarColor(Color.parseColor("#040405"));
                    window.setNavigationBarColor(Color.parseColor("#040405"));
                }
            }

            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
            if (controller != null) {
                controller.setSystemBarsBehavior(
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
                if (enabled) {
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                } else {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
            }

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
                if (enabled) {
                    decorView.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                    );
                } else {
                    decorView.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    );
                }
            }

            boolean changed = currentFullscreen != enabled;
            currentFullscreen = enabled;
            if (changed) {
                ViewCompat.requestApplyInsets(decorView);
            }
        });
    }

    @PluginMethod
    public void setFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        manualExitThisSession = !enabled;
        applyImmersive(getActivity(), enabled);

        JSObject ret = new JSObject();
        ret.put("isFullscreen", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void setAutoFullscreen(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", true));
        setAutoFullscreenEnabled(getContext(), enabled);
        applyImmersive(getActivity(), enabled);

        JSObject ret = new JSObject();
        ret.put("autoFullscreen", enabled);
        ret.put("isFullscreen", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void toggleFullscreen(PluginCall call) {
        boolean next = !currentFullscreen;
        manualExitThisSession = !next;
        applyImmersive(getActivity(), next);

        JSObject ret = new JSObject();
        ret.put("isFullscreen", next);
        call.resolve(ret);
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("autoFullscreen", isAutoFullscreenEnabled(getContext()));
        ret.put("isFullscreen", currentFullscreen);
        call.resolve(ret);
    }
}
