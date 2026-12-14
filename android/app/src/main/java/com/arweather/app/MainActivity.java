package com.arweather.app;

import android.Manifest;
import android.app.Activity;
import android.app.WallpaperManager;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private static final int LOCATION_REQUEST = 41;
    private static final String APP_HOST = "abdulrafe89.github.io";
    private static final String REMOTE_URL = "https://abdulrafe89.github.io/ar-weather/";
    private static final String LOCAL_URL = "https://appassets.androidplatform.net/assets/index.html";

    private WebView webView;
    private String pendingOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private boolean showingLocalFallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView = new WebView(this);
        webView.setLongClickable(false);
        webView.setOnLongClickListener(view -> true);
        webView.addJavascriptInterface(new WallpaperBridge(), "ArWeatherWallpaper");
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isAppUrl(uri)) return false;
                if ("https".equalsIgnoreCase(uri.getScheme())
                        || "http".equalsIgnoreCase(uri.getScheme())) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (RuntimeException ignored) {
                        Toast.makeText(MainActivity.this, "Could not open this link.", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame() && isRemoteAppUrl(request.getUrl()) && !showingLocalFallback) {
                    showingLocalFallback = true;
                    view.loadUrl(LOCAL_URL);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
                grantLocationIfAllowed(origin, callback);
            }
        });

        setContentView(webView);
        if (savedInstanceState == null) {
            webView.loadUrl(REMOTE_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    private boolean isAppUrl(Uri uri) {
        if (isRemoteAppUrl(uri)) return true;
        return "https".equalsIgnoreCase(uri.getScheme())
                && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())
                && uri.getPath() != null && uri.getPath().startsWith("/assets/");
    }

    private boolean isRemoteAppUrl(Uri uri) {
        String path = uri.getPath();
        return "https".equalsIgnoreCase(uri.getScheme())
                && APP_HOST.equalsIgnoreCase(uri.getHost())
                && (path == null || path.equals("/") || path.startsWith("/ar-weather/"));
    }

    private boolean isTrustedOrigin(String origin) {
        Uri uri = Uri.parse(origin);
        return "https".equalsIgnoreCase(uri.getScheme())
                && ("appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())
                || APP_HOST.equalsIgnoreCase(uri.getHost()));
    }

    private final class WallpaperBridge {
        @JavascriptInterface
        public void updateLocation(double latitude, double longitude, String timezone) {
            if (Double.isNaN(latitude) || Double.isInfinite(latitude)
                    || Double.isNaN(longitude) || Double.isInfinite(longitude)
                    || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return;
            getSharedPreferences(WeatherWallpaperService.PREFERENCES, MODE_PRIVATE).edit()
                    .putString("latitude", Double.toString(latitude))
                    .putString("longitude", Double.toString(longitude))
                    .putString("timezone", timezone == null ? "" : timezone)
                    .apply();
        }

        @JavascriptInterface
        public void updateWeather(String timezone, String sunrise, String sunset) {
            if (timezone == null || timezone.length() > 80) timezone = "";
            if (sunrise == null || sunrise.length() > 40) sunrise = "";
            if (sunset == null || sunset.length() > 40) sunset = "";
            getSharedPreferences(WeatherWallpaperService.PREFERENCES, MODE_PRIVATE).edit()
                    .putString("timezone", timezone)
                    .putString("sunrise", sunrise)
                    .putString("sunset", sunset)
                    .apply();
        }

        @JavascriptInterface
        public void openLiveWallpaper() {
            runOnUiThread(() -> {
                Intent intent = new Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER);
                intent.putExtra(WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
                        new ComponentName(MainActivity.this, VideoWallpaperService.class));
                try {
                    startActivity(intent);
                } catch (RuntimeException error) {
                    Toast.makeText(MainActivity.this, "Live wallpaper preview is not available on this device.", Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    private void grantLocationIfAllowed(String origin, GeolocationPermissions.Callback callback) {
        if (!isTrustedOrigin(origin)) {
            callback.invoke(origin, false, false);
            return;
        }
        boolean fine = checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        boolean coarse = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
        if (fine || coarse) {
            callback.invoke(origin, true, false);
            return;
        }

        pendingOrigin = origin;
        pendingGeoCallback = callback;
        requestPermissions(new String[] {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
        }, LOCATION_REQUEST);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != LOCATION_REQUEST || pendingGeoCallback == null) return;

        boolean granted = false;
        for (int result : results) {
            if (result == PackageManager.PERMISSION_GRANTED) {
                granted = true;
                break;
            }
        }
        pendingGeoCallback.invoke(pendingOrigin, granted, false);
        pendingGeoCallback = null;
        pendingOrigin = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.stopLoading();
            webView.setWebChromeClient(null);
            webView.setWebViewClient(null);
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
