package com.raildip.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.animation.ValueAnimator;
import android.graphics.Bitmap;
import android.graphics.drawable.GradientDrawable;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.res.ResourcesCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class MainActivity extends AppCompatActivity {
    private static final int REQ_LOCATION = 1001;
    private static final int DEFAULT_PORT = 18765;
    private static final int MAX_PREF_VALUE_LEN = 262144;
    private static final String KEYSTORE_ALIAS = "raildip_pnr_aes_key";
    private static final String PREFS_NAME = "raildip_prefs";
    private static final String ENC_PREFIX = "enc_v1:";

    private static final Set<String> ALLOWED_PREF_KEYS = new HashSet<>(Arrays.asList(
            "raildip_theme",
            "raildip_lang",
            "raildip_font_scale",
            "raildip_recent_journey",
            "raildip_recent_search",
            "raildip_recent_pnr",
            "raildip_recent_track"
    ));

    private WebView webView;
    private FrameLayout rootLayout;
    private LinearLayout loadingLayout;
    private TextView statusText;
    private FrameLayout splashTrack;
    private AnimatorSet splashAnimator;
    private WindowInsetsControllerCompat insetsController;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final String apiToken = generateApiToken();

    private volatile String localOrigin = "";
    private volatile String currentLoadedUrl = "";
    private long lastBackPressMs = 0L;

    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;
    private ValueCallback<Uri[]> filePathCallback;

    private final ActivityResultLauncher<Intent> fileChooserLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] results = null;
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Intent data = result.getData();
                    if (data.getClipData() != null) {
                        ClipData clip = data.getClipData();
                        int count = Math.min(clip.getItemCount(), 5);
                        List<Uri> list = new ArrayList<>();
                        for (int i = 0; i < count; i++) {
                            Uri u = clip.getItemAt(i).getUri();
                            if (u != null) list.add(u);
                        }
                        results = list.toArray(new Uri[0]);
                    } else if (data.getData() != null) {
                        results = new Uri[]{data.getData()};
                    }
                }
                filePathCallback.onReceiveValue(results);
                filePathCallback = null;
            });

    private static String generateApiToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        StringBuilder sb = new StringBuilder(64);
        for (byte b : bytes) {
            sb.append(String.format("%02x", b));
        }
        return sb.toString();
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    private boolean isTrustedOrigin() {
        String origin = localOrigin;
        String url = currentLoadedUrl;
        if (origin == null || origin.isEmpty() || url == null || url.isEmpty()) {
            return false;
        }
        return url.equals(origin) || url.startsWith(origin + "/");
    }

    private boolean isAllowedExternalUri(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        return "https".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme);
    }

    @SuppressLint("SetJavaScriptEnabled")
    @SuppressWarnings("deprecation")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WebView.setWebContentsDebuggingEnabled(false);

        FrameLayout root = new FrameLayout(this);
        rootLayout = root;
        root.setBackgroundColor(Color.parseColor("#5C1222"));
        root.setFilterTouchesWhenObscured(true);

        LinearLayout contentColumn = new LinearLayout(this);
        contentColumn.setOrientation(LinearLayout.VERTICAL);

        View statusBarSpacer = new View(this);
        statusBarSpacer.setBackgroundColor(Color.parseColor("#5C1222"));
        contentColumn.addView(statusBarSpacer, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0));

        webView = new WebView(this);
        webView.setVisibility(View.GONE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setGeolocationEnabled(true);
        settings.setDatabaseEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSaveFormData(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        webView.addJavascriptInterface(new NativeBridge(), "RailDipNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                currentLoadedUrl = url != null ? url : "";
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                if (url != null) {
                    currentLoadedUrl = url;
                }
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String urlStr = uri != null ? uri.toString() : "";
                if (!localOrigin.isEmpty()
                        && (urlStr.equals(localOrigin) || urlStr.startsWith(localOrigin + "/"))) {
                    return false;
                }
                if (isAllowedExternalUri(uri)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                }
                return true;
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (url != null) {
                    currentLoadedUrl = url;
                }
                webView.setVisibility(View.VISIBLE);
                if (loadingLayout.getVisibility() == View.VISIBLE) {
                    loadingLayout.animate()
                            .alpha(0f)
                            .setDuration(220L)
                            .withEndAction(() -> {
                                stopSplashAnimation();
                                loadingLayout.setVisibility(View.GONE);
                            })
                            .start();
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
                String cleanOrigin = origin != null ? origin.replaceAll("/+$", "") : "";
                if (localOrigin.isEmpty() || !cleanOrigin.equals(localOrigin)) {
                    callback.invoke(origin, false, false);
                    return;
                }
                boolean hasFine = ContextCompat.checkSelfPermission(
                        MainActivity.this, Manifest.permission.ACCESS_FINE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                boolean hasCoarse = ContextCompat.checkSelfPermission(
                        MainActivity.this, Manifest.permission.ACCESS_COARSE_LOCATION)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasFine || hasCoarse) {
                    callback.invoke(origin, true, false);
                } else {
                    pendingGeoOrigin = origin;
                    pendingGeoCallback = callback;
                    ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[]{
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION
                            },
                            REQ_LOCATION
                    );
                }
            }

            @Override
            public boolean onShowFileChooser(
                    WebView webView,
                    ValueCallback<Uri[]> callback,
                    FileChooserParams fileChooserParams) {
                if (!isTrustedOrigin()) {
                    callback.onReceiveValue(null);
                    return true;
                }
                if (filePathCallback != null) {
                    filePathCallback.onReceiveValue(null);
                }
                filePathCallback = callback;

                String[] acceptTypes = fileChooserParams != null
                        ? fileChooserParams.getAcceptTypes()
                        : null;
                boolean imagesOnly = true;
                if (acceptTypes != null) {
                    for (String mime : acceptTypes) {
                        if (mime != null && (mime.contains("pdf")
                                || mime.contains("*/*")
                                || mime.contains("text/")
                                || mime.contains("application/"))) {
                            imagesOnly = false;
                            break;
                        }
                    }
                }

                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                if (imagesOnly) {
                    intent.setType("image/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "image/png", "image/jpeg", "image/webp"
                    });
                } else {
                    intent.setType("*/*");
                    intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                            "image/png",
                            "image/jpeg",
                            "image/webp",
                            "application/pdf",
                            "text/plain",
                            "text/csv",
                            "application/msword",
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    });
                }
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                try {
                    fileChooserLauncher.launch(Intent.createChooser(
                            intent, imagesOnly ? "Select Screenshots" : "Select Files"));
                } catch (Exception e) {
                    filePathCallback = null;
                    callback.onReceiveValue(null);
                    return false;
                }
                return true;
            }
        });

        contentColumn.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // Branded animated cold-start splash screen (diagonal corner-to-corner sheen, zero loading copy)
        loadingLayout = new LinearLayout(this);
        loadingLayout.setOrientation(LinearLayout.VERTICAL);
        loadingLayout.setGravity(Gravity.CENTER);
        GradientDrawable splashBg = new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{
                        Color.parseColor("#881D34"),
                        Color.parseColor("#5C1222"),
                        Color.parseColor("#2B0710")
                }
        );
        loadingLayout.setBackground(splashBg);
        loadingLayout.setPadding(dp(32), dp(32), dp(32), dp(32));

        FrameLayout logoStage = new FrameLayout(this);
        LinearLayout.LayoutParams stageLp = new LinearLayout.LayoutParams(dp(156), dp(156));
        stageLp.bottomMargin = dp(14);

        View pulseRing = new View(this);
        GradientDrawable ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(Color.parseColor("#1EF2C15A"));
        ringBg.setStroke(dp(1), Color.parseColor("#4DF2C15A"));
        pulseRing.setBackground(ringBg);
        logoStage.addView(pulseRing, new FrameLayout.LayoutParams(dp(144), dp(144), Gravity.CENTER));

        int cardSize = dp(112);
        int cornerPx = dp(26);
        FrameLayout logoCard = new FrameLayout(this);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(cornerPx);
        cardBg.setColor(Color.parseColor("#6E1427"));
        logoCard.setBackground(cardBg);
        logoCard.setElevation(dp(8));
        logoCard.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), cornerPx);
            }
        });
        logoCard.setClipToOutline(true);

        ImageView splashLogo = new ImageView(this);
        splashLogo.setImageResource(R.drawable.splash_logo);
        splashLogo.setScaleType(ImageView.ScaleType.CENTER_CROP);
        logoCard.addView(splashLogo, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        View shineBeam = new View(this);
        GradientDrawable shineBg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{
                        Color.TRANSPARENT,
                        Color.parseColor("#70FFF5D6"),
                        Color.TRANSPARENT
                }
        );
        shineBeam.setBackground(shineBg);
        shineBeam.setRotation(-32f);
        logoCard.addView(shineBeam, new FrameLayout.LayoutParams(dp(44), dp(190), Gravity.CENTER));

        logoStage.addView(logoCard, new FrameLayout.LayoutParams(cardSize, cardSize, Gravity.CENTER));
        loadingLayout.addView(logoStage, stageLp);

        Typeface jerseyFont = ResourcesCompat.getFont(this, R.font.jersey_15);

        TextView titleText = new TextView(this);
        titleText.setText("RailDip");
        if (jerseyFont != null) titleText.setTypeface(jerseyFont);
        titleText.setTextColor(Color.parseColor("#FFFAF4"));
        titleText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 29f);
        if (jerseyFont == null) titleText.setTypeface(Typeface.DEFAULT_BOLD);
        titleText.setLetterSpacing(0.025f);
        titleText.setGravity(Gravity.CENTER);
        loadingLayout.addView(titleText);

        TextView subText = new TextView(this);
        subText.setText("Indian Railways Companion");
        if (jerseyFont != null) subText.setTypeface(jerseyFont);
        subText.setTextColor(Color.parseColor("#F0D3B8"));
        subText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        subText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(4);
        subLp.bottomMargin = dp(28);
        loadingLayout.addView(subText, subLp);

        int trackWidth = dp(176);
        int runnerWidth = dp(72);
        int trackHeight = dp(3);

        splashTrack = new FrameLayout(this);
        GradientDrawable trackBg = new GradientDrawable();
        trackBg.setCornerRadius(dp(99));
        trackBg.setColor(Color.parseColor("#24FFFFFF"));
        splashTrack.setBackground(trackBg);
        splashTrack.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                outline.setRoundRect(0, 0, view.getWidth(), view.getHeight(), dp(99));
            }
        });
        splashTrack.setClipToOutline(true);
        LinearLayout.LayoutParams trackLp = new LinearLayout.LayoutParams(trackWidth, trackHeight);
        loadingLayout.addView(splashTrack, trackLp);

        View goldRunner = new View(this);
        GradientDrawable runnerBg = new GradientDrawable(
                GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{
                        Color.TRANSPARENT,
                        Color.parseColor("#F5C869"),
                        Color.parseColor("#FFF4CC"),
                        Color.parseColor("#F5C869"),
                        Color.TRANSPARENT
                }
        );
        goldRunner.setBackground(runnerBg);
        splashTrack.addView(goldRunner, new FrameLayout.LayoutParams(runnerWidth, trackHeight));

        statusText = new TextView(this);
        statusText.setText("");
        if (jerseyFont != null) statusText.setTypeface(jerseyFont);
        statusText.setVisibility(View.GONE);
        statusText.setTextColor(Color.parseColor("#EED6C4"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        statusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusLp.topMargin = dp(16);
        loadingLayout.addView(statusText, statusLp);

        logoCard.setAlpha(0f);
        logoCard.setScaleX(0.92f);
        logoCard.setScaleY(0.92f);
        logoCard.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(280L).start();

        startSplashAnimation(pulseRing, shineBeam, goldRunner, trackWidth, runnerWidth);

        root.addView(contentColumn, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(loadingLayout, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);

        insetsController =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        SharedPreferences initPrefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean savedDark = "dark".equals(initPrefs.getString("raildip_theme", "light"));
        applyNativeTheme(savedDark);

        ViewCompat.setOnApplyWindowInsetsListener(root, (v, windowInsets) -> {
            Insets sys = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int bottom = Math.max(sys.bottom, ime.bottom);

            ViewGroup.LayoutParams lp = statusBarSpacer.getLayoutParams();
            if (lp.height != sys.top) {
                lp.height = sys.top;
                statusBarSpacer.setLayoutParams(lp);
            }
            contentColumn.setPadding(sys.left, 0, sys.right, bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.getVisibility() == View.VISIBLE) {
                    webView.evaluateJavascript(
                            "(function(){ return (window.__raildipCloseOverlay && window.__raildipCloseOverlay()) ? '1' : '0'; })()",
                            value -> {
                                if ("\"1\"".equals(value) || "1".equals(value)) {
                                    return;
                                }
                                if (webView.canGoBack()) {
                                    webView.goBack();
                                } else {
                                    long now = System.currentTimeMillis();
                                    if (now - lastBackPressMs < 2000L) {
                                        finish();
                                    } else {
                                        lastBackPressMs = now;
                                        Toast.makeText(
                                                MainActivity.this,
                                                "Press back again to exit",
                                                Toast.LENGTH_SHORT
                                        ).show();
                                    }
                                }
                            }
                    );
                } else {
                    finish();
                }
            }
        });

        bootServer();
    }

    private SecretKey getOrCreateAesKey() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEYSTORE_ALIAS)) {
            return (SecretKey) ks.getKey(KEYSTORE_ALIAS, null);
        }
        KeyGenerator kg = KeyGenerator.getInstance(
                KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        KeyGenParameterSpec spec = new KeyGenParameterSpec.Builder(
                KEYSTORE_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build();
        kg.init(spec);
        return kg.generateKey();
    }

    private String encryptSecretValue(String plaintext) {
        if (plaintext == null) return null;
        try {
            SecretKey key = getOrCreateAesKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key);
            byte[] iv = cipher.getIV();
            byte[] ct = cipher.doFinal(plaintext.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(ct, 0, combined, iv.length, ct.length);
            return ENC_PREFIX + Base64.encodeToString(combined, Base64.NO_WRAP);
        } catch (Exception e) {
            return plaintext;
        }
    }

    private String decryptSecretValue(String stored) {
        if (stored == null || !stored.startsWith(ENC_PREFIX)) {
            return stored;
        }
        try {
            byte[] combined = Base64.decode(stored.substring(ENC_PREFIX.length()), Base64.NO_WRAP);
            if (combined.length <= 12) return null;
            byte[] iv = new byte[12];
            byte[] ct = new byte[combined.length - 12];
            System.arraycopy(combined, 0, iv, 0, 12);
            System.arraycopy(combined, 12, ct, 0, ct.length);
            SecretKey key = getOrCreateAesKey();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(ct), StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private boolean verifyLocalServer(int port) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://127.0.0.1:" + port + "/api/health");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
            conn.setRequestProperty("X-RailDip-Token", apiToken);
            return conn.getResponseCode() == 200;
        } catch (Exception e) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @SuppressWarnings("deprecation")
    private void applyNativeTheme(boolean isDark) {
        int bgColor = Color.parseColor(isDark ? "#120C0E" : "#FAF5EE");
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setNavigationBarContrastEnforced(false);
        }
        getWindow().getDecorView().setBackgroundColor(bgColor);
        if (rootLayout != null) {
            rootLayout.setBackgroundColor(bgColor);
        }
        if (webView != null) {
            webView.setBackgroundColor(bgColor);
        }
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private void startSplashAnimation(View pulseRing, View shineBeam, View runner, int trackWidth, int runnerWidth) {
        ObjectAnimator ringScaleX = ObjectAnimator.ofFloat(pulseRing, View.SCALE_X, 0.94f, 1.14f);
        ringScaleX.setDuration(1150L);
        ringScaleX.setRepeatCount(ValueAnimator.INFINITE);
        ringScaleX.setRepeatMode(ValueAnimator.REVERSE);

        ObjectAnimator ringScaleY = ObjectAnimator.ofFloat(pulseRing, View.SCALE_Y, 0.94f, 1.14f);
        ringScaleY.setDuration(1150L);
        ringScaleY.setRepeatCount(ValueAnimator.INFINITE);
        ringScaleY.setRepeatMode(ValueAnimator.REVERSE);

        ObjectAnimator ringAlpha = ObjectAnimator.ofFloat(pulseRing, View.ALPHA, 0.65f, 0.14f);
        ringAlpha.setDuration(1150L);
        ringAlpha.setRepeatCount(ValueAnimator.INFINITE);
        ringAlpha.setRepeatMode(ValueAnimator.REVERSE);

        float sweepSpan = dp(128);
        ObjectAnimator shineX = ObjectAnimator.ofFloat(shineBeam, View.TRANSLATION_X, -sweepSpan, sweepSpan);
        shineX.setDuration(1250L);
        shineX.setRepeatCount(ValueAnimator.INFINITE);
        shineX.setRepeatMode(ValueAnimator.RESTART);

        ObjectAnimator shineY = ObjectAnimator.ofFloat(shineBeam, View.TRANSLATION_Y, -sweepSpan * 0.55f, sweepSpan * 0.55f);
        shineY.setDuration(1250L);
        shineY.setRepeatCount(ValueAnimator.INFINITE);
        shineY.setRepeatMode(ValueAnimator.RESTART);

        ObjectAnimator runnerGlide = ObjectAnimator.ofFloat(
                runner, View.TRANSLATION_X, (float) -runnerWidth, (float) trackWidth);
        runnerGlide.setDuration(1050L);
        runnerGlide.setRepeatCount(ValueAnimator.INFINITE);
        runnerGlide.setRepeatMode(ValueAnimator.RESTART);

        splashAnimator = new AnimatorSet();
        splashAnimator.setInterpolator(new AccelerateDecelerateInterpolator());
        splashAnimator.playTogether(ringScaleX, ringScaleY, ringAlpha, shineX, shineY, runnerGlide);
        splashAnimator.start();
    }

    private void stopSplashAnimation() {
        if (splashAnimator != null) {
            splashAnimator.cancel();
            splashAnimator = null;
        }
    }

    private void bootServer() {
        executor.execute(() -> {
            try {
                File dataDir = prepareDataDir();

                if (!Python.isStarted()) {
                    Python.start(new AndroidPlatform(getApplicationContext()));
                }

                Python py = Python.getInstance();
                PyObject serverMod = py.getModule("android_server");
                int port;
                try {
                    port = serverMod.callAttr("start_server", dataDir.getAbsolutePath(), DEFAULT_PORT, apiToken).toInt();
                } catch (Exception ignored) {
                    port = serverMod.callAttr("start_server", dataDir.getAbsolutePath(), 0, apiToken).toInt();
                }

                if (!verifyLocalServer(port)) {
                    throw new IOException("Local server security handshake failed.");
                }

                localOrigin = "http://127.0.0.1:" + port;
                String url = localOrigin + "/";
                currentLoadedUrl = url;
                runOnUiThread(() -> webView.loadUrl(url));
            } catch (Exception e) {
                runOnUiThread(() -> {
                    stopSplashAnimation();
                    if (splashTrack != null) splashTrack.setVisibility(View.GONE);
                    statusText.setVisibility(View.VISIBLE);
                    statusText.setText("Unable to start RailDip. Please reopen the app.");
                });
            }
        });
    }

    private File prepareDataDir() throws Exception {
        File dataDir = new File(getFilesDir(), "raildip_data");
        File marker = new File(dataDir, ".apk_stamp");
        File dbFile = new File(dataDir, "raildip.db");

        PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
        String expectedStamp = pkg.lastUpdateTime + "-" + pkg.versionCode;
        String currentStamp = readTextFile(marker);

        if (!expectedStamp.equals(currentStamp) || !dbFile.exists()) {
            // Keep splash clean without technical setup text
            File stagingDir = new File(getFilesDir(), "raildip_data_staging");
            deleteRecursive(stagingDir);
            if (!stagingDir.mkdirs()) {
                throw new IOException("Could not create staging directory.");
            }
            copyAssetTree(getAssets(), "raildip_data", stagingDir);
            File stagedDb = new File(stagingDir, "raildip.db");
            if (!stagedDb.exists()) {
                throw new IOException("Database asset missing.");
            }
            deleteRecursive(dataDir);
            if (!stagingDir.renameTo(dataDir)) {
                if (!dataDir.exists() && !dataDir.mkdirs()) {
                    throw new IOException("Could not create data directory.");
                }
                copyAssetTree(getAssets(), "raildip_data", dataDir);
                deleteRecursive(stagingDir);
            }
            try (FileOutputStream out = new FileOutputStream(marker)) {
                out.write(expectedStamp.getBytes(StandardCharsets.UTF_8));
            }
        }
        return dataDir;
    }

    private void copyAssetTree(AssetManager assets, String assetPath, File outDir) throws IOException {
        String[] children = assets.list(assetPath);
        if (children != null && children.length > 0) {
            if (!outDir.exists() && !outDir.mkdirs()) {
                throw new IOException("Could not create directory: " + outDir);
            }
            for (String child : children) {
                copyAssetTree(assets, assetPath + "/" + child, new File(outDir, child));
            }
        } else {
            File parent = outDir.getParentFile();
            if (parent != null && !parent.exists()) {
                parent.mkdirs();
            }
            try (InputStream in = assets.open(assetPath);
                 FileOutputStream out = new FileOutputStream(outDir)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
            }
        }
    }

    private String readTextFile(File file) {
        if (!file.exists()) return "";
        try (InputStream in = new FileInputStream(file)) {
            byte[] data = new byte[(int) file.length()];
            int read = in.read(data);
            return read > 0 ? new String(data, 0, read, StandardCharsets.UTF_8).trim() : "";
        } catch (IOException e) {
            return "";
        }
    }

    private void deleteRecursive(File target) {
        if (!target.exists()) return;
        if (target.isDirectory()) {
            File[] files = target.listFiles();
            if (files != null) {
                for (File f : files) {
                    deleteRecursive(f);
                }
            }
        }
        target.delete();
    }

    @Override
    public void onRequestPermissionsResult(
            int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_LOCATION && pendingGeoCallback != null) {
            boolean granted = false;
            for (int r : grantResults) {
                if (r == PackageManager.PERMISSION_GRANTED) {
                    granted = true;
                    break;
                }
            }
            pendingGeoCallback.invoke(pendingGeoOrigin, granted, false);
            pendingGeoCallback = null;
            pendingGeoOrigin = null;
        }
    }

    private class NativeBridge {

        @JavascriptInterface
        public String getApiToken() {
            if (!isTrustedOrigin()) return "";
            return apiToken;
        }

        @JavascriptInterface
        public String getAppVersion() {
            if (!isTrustedOrigin()) return "1.0.0";
            try {
                PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pkg.versionName != null ? pkg.versionName : "1.0.0";
            } catch (Exception e) {
                return "1.0.0";
            }
        }

        @JavascriptInterface
        public int getAppVersionCode() {
            if (!isTrustedOrigin()) return 1;
            try {
                PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
                return pkg.versionCode;
            } catch (Exception e) {
                return 1;
            }
        }

        @JavascriptInterface
        public String getItem(String key) {
            if (!isTrustedOrigin() || key == null || !ALLOWED_PREF_KEYS.contains(key)) {
                return null;
            }
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String val = prefs.getString(key, null);
            if ("raildip_recent_pnr".equals(key)) {
                return decryptSecretValue(val);
            }
            return val;
        }

        @JavascriptInterface
        public void setItem(String key, String value) {
            if (!isTrustedOrigin() || key == null || !ALLOWED_PREF_KEYS.contains(key)) {
                return;
            }
            if (value == null || value.length() > MAX_PREF_VALUE_LEN) {
                return;
            }
            String toStore = "raildip_recent_pnr".equals(key)
                    ? encryptSecretValue(value)
                    : value;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(key, toStore).commit();
        }

        @JavascriptInterface
        public void removeItem(String key) {
            if (!isTrustedOrigin() || key == null || !ALLOWED_PREF_KEYS.contains(key)) {
                return;
            }
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().remove(key).commit();
        }

        @JavascriptInterface
        public String getClipboardText() {
            if (!isTrustedOrigin()) return "";
            try {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm == null || !cm.hasPrimaryClip()) return "";
                ClipData clip = cm.getPrimaryClip();
                if (clip == null || clip.getItemCount() == 0) return "";
                CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
                return text != null ? text.toString() : "";
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void setDarkMode(boolean isDark) {
            if (!isTrustedOrigin()) return;
            runOnUiThread(() -> applyNativeTheme(isDark));
        }

        @JavascriptInterface
        public boolean openExternalUrl(String url) {
            if (!isTrustedOrigin() || url == null) return false;
            try {
                Uri uri = Uri.parse(url.trim());
                if (!isAllowedExternalUri(uri)) return false;
                runOnUiThread(() -> {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean shareApk() {
            if (!isTrustedOrigin()) return false;
            executor.execute(() -> {
                try {
                    File srcApk = new File(getApplicationInfo().sourceDir);
                    File shareDir = new File(getCacheDir(), "share");
                    if (!shareDir.exists() && !shareDir.mkdirs()) {
                        return;
                    }
                    File[] oldFiles = shareDir.listFiles();
                    if (oldFiles != null) {
                        for (File f : oldFiles) f.delete();
                    }

                    String ver = "latest";
                    try {
                        PackageInfo pkg = getPackageManager().getPackageInfo(getPackageName(), 0);
                        if (pkg.versionName != null) ver = pkg.versionName.replaceAll("[^0-9A-Za-z._-]", "");
                    } catch (Exception ignored) {
                    }

                    File outApk = new File(shareDir, "RailDip-v" + ver + ".apk");
                    try (InputStream in = new FileInputStream(srcApk);
                         FileOutputStream out = new FileOutputStream(outApk)) {
                        byte[] buf = new byte[32768];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                        }
                    }

                    Uri apkUri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + ".fileprovider",
                            outApk
                    );

                    Intent shareIntent = new Intent(Intent.ACTION_SEND);
                    shareIntent.setType("application/vnd.android.package-archive");
                    shareIntent.putExtra(Intent.EXTRA_STREAM, apkUri);
                    shareIntent.putExtra(Intent.EXTRA_SUBJECT, "RailDip Indian Railways App");
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                    runOnUiThread(() -> startActivity(
                            Intent.createChooser(shareIntent, "Share RailDip APK")));
                } catch (Exception e) {
                    runOnUiThread(() -> Toast.makeText(
                            MainActivity.this,
                            "Unable to share APK on this device.",
                            Toast.LENGTH_SHORT
                    ).show());
                }
            });
            return true;
        }
    }

    @Override
    protected void onDestroy() {
        stopSplashAnimation();
        if (isFinishing()) {
            new Thread(() -> {
                try {
                    if (Python.isStarted()) {
                        Python.getInstance().getModule("android_server").callAttr("stop_server");
                    }
                } catch (Exception ignored) {
                }
            }).start();
        }
        executor.shutdownNow();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
