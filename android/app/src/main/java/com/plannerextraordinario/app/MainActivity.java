package com.plannerextraordinario.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(FullscreenPlugin.class);
        super.onCreate(savedInstanceState);
        FullscreenPlugin.applyIfAutoEnabled(this);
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
