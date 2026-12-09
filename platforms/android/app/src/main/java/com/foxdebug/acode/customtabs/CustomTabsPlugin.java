package com.foxdebug.acode.customtabs;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.graphics.Color;

import androidx.browser.customtabs.CustomTabsIntent;

import com.foxdebug.acode.runtime.Callback;
import com.foxdebug.acode.runtime.Service;
import org.json.JSONArray;
import org.json.JSONObject;

public class CustomTabsPlugin extends Service {

    @Override
    public boolean execute(
            String action,
            JSONArray args,
            Callback callbackContext
    ) {

        if ("open".equals(action)) {
            try {
                final String url = args.getString(0);
                final JSONObject options = args.optJSONObject(1) != null
                        ? args.optJSONObject(1)
                        : new JSONObject();

                host.getActivity().runOnUiThread(() -> {
                    try {
                        openCustomTab(url, options);
                        callbackContext.success();
                    } catch (Exception e) {
                        callbackContext.error(e.getMessage());
                    }
                });

                return true;

            } catch (Exception e) {
                callbackContext.error(e.getMessage());
                return true;
            }
        }

        return false;
    }

    private void openCustomTab(String url, JSONObject options) {
        CustomTabsIntent.Builder builder = new CustomTabsIntent.Builder();

        String toolbarColor = options.optString("toolbarColor", null);
        if (toolbarColor != null && !toolbarColor.isEmpty()) {
            builder.setToolbarColor(Color.parseColor(toolbarColor));
        }

        Uri uri = Uri.parse(url);
        CustomTabsIntent customTabsIntent = builder.build();
        BrowserIntent.withBrowserSelector(customTabsIntent.intent, uri);

        if (options.optBoolean("showTitle", true)) {
            customTabsIntent.intent.putExtra(CustomTabsIntent.EXTRA_TITLE_VISIBILITY_STATE, CustomTabsIntent.SHOW_PAGE_TITLE);
        }
        
        try {
            customTabsIntent.launchUrl(host.getActivity(), uri);
        } catch (ActivityNotFoundException e) {
            host.getActivity().startActivity(BrowserIntent.fallback(host.getActivity(), uri));
        }
    }
}
