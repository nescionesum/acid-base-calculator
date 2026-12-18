# The page calls these methods by name through window.Android; keep them and their names.
-keepattributes JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class org.nescionesum.acidbase.MainActivity$Bridge { *; }
