package com.rosi.voiceassistant;

import android.os.Bundle;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        registerPlugin(RosiNativePlugin.class);

        if (getBridge() != null && getBridge().getWebView() != null) {
            final BridgeWebChromeClient bridgeChromeClient = getBridge().getWebChromeClient();
            getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        try {
                            request.grant(request.getResources());
                        } catch (Exception e) {
                            request.deny();
                        }
                    });
                }

                @Override
                public boolean onConsoleMessage(android.webkit.ConsoleMessage consoleMessage) {
                    return bridgeChromeClient != null
                            ? bridgeChromeClient.onConsoleMessage(consoleMessage)
                            : super.onConsoleMessage(consoleMessage);
                }
            });
        }
    }
}
