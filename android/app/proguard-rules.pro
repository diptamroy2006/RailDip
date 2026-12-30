# Chaquopy Python runtime
-keep class com.chaquo.python.** { *; }
-dontwarn com.chaquo.python.**
-dontwarn org.jetbrains.annotations.**

# Keep WebView JavaScript Interface methods
-keepattributes *Annotation*
-keepclassmembers class com.raildip.app.MainActivity$NativeBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# Keep FileProvider
-keep class androidx.core.content.FileProvider { *; }
