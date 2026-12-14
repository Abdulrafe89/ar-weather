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
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.view.Gravity;
import android.view.View;

import com.google.android.gms.ads.AdListener;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.AdSize;
import com.google.android.gms.ads.AdView;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

import androidx.webkit.WebViewAssetLoader;
import android.webkit.WebViewClient;

public final class MainActivity extends Activity {
    private static final int LOCATION_REQUEST = 41;
    private static final String APP_HOST = "abdulrafe89.github.io";
    private static final String REMOTE_URL = "https://abdulrafe89.github.io/ar-weather/";
    private static final String LOCAL_URL = "https://appassets.androidplatform.net/assets/index.html";

    private WebView webView;
    private AdView adView;
    private LinearLayout adBar;
    private FrameLayout adContainer;
    private Button privacyOptionsButton;
    private ConsentInformation consentInformation;
    private boolean adsInitialized;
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

        LinearLayout appLayout = new LinearLayout(this);
        appLayout.setOrientation(LinearLayout.VERTICAL);
        appLayout.addView(webView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));

        adBar = new LinearLayout(this);
        adBar.setOrientation(LinearLayout.HORIZONTAL);
        adBar.setGravity(Gravity.CENTER_VERTICAL);
        adBar.setPadding(0, 0, 4, 0);
        adBar.setBackgroundColor(0xFF0B1424);
        adContainer = new FrameLayout(this);
        adBar.addView(adContainer, new LinearLayout.LayoutParams(0,
                LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        privacyOptionsButton = new Button(this);
        privacyOptionsButton.setText("Privacy options");
        privacyOptionsButton.setTextSize(10);
        privacyOptionsButton.setAllCaps(false);
        privacyOptionsButton.setVisibility(View.GONE);
        privacyOptionsButton.setOnClickListener(view -> showPrivacyOptions());
        adBar.addView(privacyOptionsButton, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        adBar.setVisibility(View.GONE);
        appLayout.addView(adBar, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(appLayout);
        initializeAdsWithConsent();

        if (savedInstanceState == null) {
            webView.loadUrl(REMOTE_URL);
        } else {
            webView.restoreState(savedInstanceState);
        }
    }


    private void initializeAdsWithConsent() {
        consentInformation = UserMessagingPlatform.getConsentInformation(this);
        ConsentRequestParameters parameters = new ConsentRequestParameters.Builder().build();
        consentInformation.requestConsentInfoUpdate(
                this,
                parameters,
                () -> UserMessagingPlatform.loadAndShowConsentFormIfRequired(
                        this,
                        formError -> {
                            updatePrivacyOptionsButton();
                            if (consentInformation.canRequestAds()) initializeMobileAds();
                        }),
                requestError -> {
                    updatePrivacyOptionsButton();
                    if (consentInformation.canRequestAds()) initializeMobileAds();
                });
        if (consentInformation.canRequestAds()) initializeMobileAds();
    }

    private void updatePrivacyOptionsButton() {
        runOnUiThread(() -> {
            boolean required = consentInformation != null
                    && consentInformation.getPrivacyOptionsRequirementStatus()
                    == ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED;
            privacyOptionsButton.setVisibility(required ? View.VISIBLE : View.GONE);
            updateAdBarVisibility();
        });
    }

    private void showPrivacyOptions() {
        UserMessagingPlatform.showPrivacyOptionsForm(this, formError -> {
            updatePrivacyOptionsButton();
            if (consentInformation.canRequestAds()) initializeMobileAds();
        });
    }

    private void updateAdBarVisibility() {
        boolean hasBanner = adContainer != null && adContainer.getChildCount() > 0
                && adContainer.getChildAt(0).getVisibility() == View.VISIBLE;
        boolean hasPrivacyOptions = privacyOptionsButton != null
                && privacyOptionsButton.getVisibility() == View.VISIBLE;
        if (adBar != null) adBar.setVisibility(hasBanner || hasPrivacyOptions ? View.VISIBLE : View.GONE);
    }

    private void initializeMobileAds() {
        if (adsInitialized) return;
        if (!BuildConfig.DEBUG && !BuildConfig.LIVE_ADS_ENABLED) return;
        adsInitialized = true;
        MobileAds.initialize(this, initializationStatus -> runOnUiThread(this::loadBannerAd));
    }

    private void loadBannerAd() {
        if (isFinishing() || adContainer == null || adView != null) return;
        adView = new AdView(this);
        adView.setAdUnitId(BuildConfig.BANNER_AD_UNIT_ID);
        float density = getResources().getDisplayMetrics().density;
        int widthDp = (int) (getResources().getDisplayMetrics().widthPixels / density);
        adView.setAdSize(AdSize.getCurrentOrientationAnchoredAdaptiveBannerAdSize(this, widthDp));
        adView.setAdListener(new AdListener() {
            @Override
            public void onAdLoaded() {
                adView.setVisibility(View.VISIBLE);
                updateAdBarVisibility();
            }

            @Override
            public void onAdFailedToLoad(LoadAdError error) {
                adView.setVisibility(View.GONE);
                updateAdBarVisibility();
            }
        });
        adView.setVisibility(View.GONE);
        adContainer.addView(adView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        adView.loadAd(new AdRequest.Builder().build());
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
    protected void onPause() {
        if (adView != null) adView.pause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (adView != null) adView.resume();
    }

    @Override
    protected void onDestroy() {
        if (adView != null) {
            adView.destroy();
            adView = null;
        }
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
