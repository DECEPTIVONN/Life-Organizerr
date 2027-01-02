package com.plannerextraordinario.app;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(FullscreenPlugin.class);
        try {
            registerPlugin(LiveTimerPlugin.class);
        } catch (Throwable ignored) {
        }
        super.onCreate(savedInstanceState);
        configureWebViewPerformance();
        FullscreenPlugin.applyIfAutoEnabled(this);
    }

    private void configureWebViewPerformance() {
        try {
            if (getBridge() != null && getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                // Matches the app background so the first paint never flashes white.
                webView.setBackgroundColor(Color.parseColor("#040405"));
                webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
                webView.setVerticalScrollBarEnabled(false);
                webView.setHorizontalScrollBarEnabled(false);
                webView.setScrollbarFadingEnabled(true);
                WebSettings settings = webView.getSettings();
                settings.setCacheMode(WebSettings.LOAD_DEFAULT);
                settings.setDomStorageEnabled(true);
                settings.setDatabaseEnabled(true);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        FullscreenPlugin.applyIfAutoEnabled(this);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            FullscreenPlugin.applyIfAutoEnabled(this);
        }
    }
}
