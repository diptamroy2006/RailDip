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
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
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

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.chaquo.python.PyObject;
import com.chaquo.python.Python;
import com.chaquo.python.android.AndroidPlatform;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {
    private static final int REQ_LOCATION = 1001;
    private static final int DEFAULT_PORT = 18765;

    private WebView webView;
    private LinearLayout loadingLayout;
    private TextView statusText;
    private ProgressBar spinner;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private String pendingGeoOrigin;
    private GeolocationPermissions.Callback pendingGeoCallback;

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#F5F0EB"));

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
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        webView.addJavascriptInterface(new NativeBridge(), "RailDipNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if ("127.0.0.1".equals(host) || "localhost".equals(host)) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                loadingLayout.setVisibility(View.GONE);
                webView.setVisibility(View.VISIBLE);
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onGeolocationPermissionsShowPrompt(
                    String origin, GeolocationPermissions.Callback callback) {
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
        });

        contentColumn.addView(webView, new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        // Branded cold-start splash screen
        loadingLayout = new LinearLayout(this);
        loadingLayout.setOrientation(LinearLayout.VERTICAL);
        loadingLayout.setGravity(Gravity.CENTER);
        loadingLayout.setBackgroundColor(Color.parseColor("#5C1222"));
        loadingLayout.setPadding(dp(32), dp(32), dp(32), dp(32));

        ImageView splashLogo = new ImageView(this);
        splashLogo.setImageResource(R.drawable.splash_logo);
        splashLogo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        LinearLayout.LayoutParams logoLp = new LinearLayout.LayoutParams(dp(116), dp(116));
        logoLp.bottomMargin = dp(18);
        loadingLayout.addView(splashLogo, logoLp);

        TextView titleText = new TextView(this);
        titleText.setText("RailDip");
        titleText.setTextColor(Color.WHITE);
        titleText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26f);
        titleText.setTypeface(Typeface.DEFAULT_BOLD);
        titleText.setGravity(Gravity.CENTER);
        loadingLayout.addView(titleText);

        TextView subText = new TextView(this);
        subText.setText("Indian Railways Companion");
        subText.setTextColor(Color.parseColor("#EED6C4"));
        subText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        subText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(4);
        subLp.bottomMargin = dp(28);
        loadingLayout.addView(subText, subLp);

        spinner = new ProgressBar(this);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(Color.parseColor("#E5A93C")));
        LinearLayout.LayoutParams spinLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        loadingLayout.addView(spinner, spinLp);

        statusText = new TextView(this);
        statusText.setText("Starting RailDip...");
        statusText.setTextColor(Color.parseColor("#CCFFFFFF"));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        statusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusLp = new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        statusLp.topMargin = dp(14);
        loadingLayout.addView(statusText, statusLp);

        root.addView(contentColumn, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(loadingLayout, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        setContentView(root);

        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setAppearanceLightStatusBars(false);
        controller.setAppearanceLightNavigationBars(true);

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
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });

        bootServer();
    }

    private void bootServer() {
        executor.execute(() -> {
            try {
                File dataDir = prepareDataDir();

                runOnUiThread(() -> statusText.setText("Loading rail engine..."));
                if (!Python.isStarted()) {
                    Python.start(new AndroidPlatform(getApplicationContext()));
                }

                Python py = Python.getInstance();
                PyObject serverMod = py.getModule("android_server");
                int port;
                try {
                    port = serverMod.callAttr("start_server", dataDir.getAbsolutePath(), DEFAULT_PORT).toInt();
                } catch (Exception ignored) {
                    port = serverMod.callAttr("start_server", dataDir.getAbsolutePath(), 0).toInt();
                }

                String url = "http://127.0.0.1:" + port + "/";
                runOnUiThread(() -> webView.loadUrl(url));
            } catch (Exception e) {
                String msg = "Failed to start RailDip:\n" + e.getMessage();
                runOnUiThread(() -> {
                    spinner.setVisibility(View.GONE);
                    statusText.setText(msg);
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
            runOnUiThread(() -> statusText.setText("Setting up railway database (first launch)..."));
            File frontendDir = new File(dataDir, "frontend_dist");
            deleteRecursive(frontendDir);
            if (!dataDir.exists() && !dataDir.mkdirs()) {
                throw new IOException("Could not create data directory.");
            }
            copyAssetTree(getAssets(), "raildip_data", dataDir);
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
        try (InputStream in = new java.io.FileInputStream(file)) {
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
        private static final String PREFS_NAME = "raildip_prefs";

        @JavascriptInterface
        public String getItem(String key) {
            if (key == null) return null;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            return prefs.getString(key, null);
        }

        @JavascriptInterface
        public void setItem(String key, String value) {
            if (key == null) return;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(key, value).commit();
        }

        @JavascriptInterface
        public void removeItem(String key) {
            if (key == null) return;
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().remove(key).commit();
        }

        @JavascriptInterface
        public String getClipboardText() {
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
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
