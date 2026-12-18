package org.nescionesum.acidbase

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.HapticFeedbackConstants
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.webkit.WebViewAssetLoader
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.PrintWriter
import java.io.StringWriter
import kotlin.math.atan2

private const val IDLE = "idle"

class MainActivity : ComponentActivity() {

    private lateinit var web: WebView
    private var pendingPath: String? = null
    private val secrets by lazy { Secrets(this) }
    private val recognizer by lazy { TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS) }

    private val takePicture = registerForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        crumb("camera returned ok=$ok")
        val path = pendingPath
        pendingPath = null
        val file = path?.let { File(it) }
        if (ok && file != null && file.exists() && file.length() > 0) {
            runOcr(listOf(providerUri(file))) { file.delete() }
        } else {
            file?.delete()
            crumb(IDLE)
            js("AbgBridge.onCancel()")
        }
    }

    private val pickImages = registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        crumb("gallery returned ${uris?.size ?: 0}")
        if (uris.isNullOrEmpty()) { crumb(IDLE); js("AbgBridge.onCancel()") } else runOcr(uris) {}
    }

    // ---- diagnostics: Java crashes are saved; a breadcrumb records the step in progress
    // so a native crash (which cannot be caught) still shows where it happened. ----
    private fun crumb(step: String) {
        try { File(filesDir, "breadcrumb.txt").writeText(step) } catch (_: Throwable) {}
    }

    private fun installCrashHandler() {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try {
                val sw = StringWriter(); e.printStackTrace(PrintWriter(sw))
                File(filesDir, "crash.txt").writeText("Thread ${t.name}\n$sw")
            } catch (_: Throwable) {}
            prev?.uncaughtException(t, e)
        }
    }

    private fun collectLastCrash(restored: Boolean): String {
        val sb = StringBuilder()
        try {
            val c = File(filesDir, "crash.txt")
            if (c.exists()) { sb.append(c.readText()); c.delete() }
            val b = File(filesDir, "breadcrumb.txt")
            if (b.exists()) {
                val step = b.readText()
                if (!restored && step.isNotBlank() && step != IDLE) {
                    if (sb.isNotEmpty()) sb.append("\n")
                    sb.append("Last step before the app closed: ").append(step)
                }
            }
        } catch (_: Throwable) {}
        if (sb.isNotEmpty()) {
            sb.insert(0, "Acid-Base ${packageManager.getPackageInfo(packageName, 0).versionName}, Android ${android.os.Build.VERSION.RELEASE}, ${android.os.Build.MODEL}\n")
        }
        if (!restored) crumb(IDLE)
        return sb.toString()
    }
    private var lastCrash: String = ""

    private fun providerUri(f: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", f)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        installCrashHandler()
        lastCrash = collectLastCrash(restored = savedInstanceState != null)
        pendingPath = savedInstanceState?.getString("pendingPath")
        clearOldPhotos()

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        web.setBackgroundColor(ContextCompat.getColor(this, R.color.bg))
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val u = request.url
                if (u.host == "appassets.androidplatform.net") return false
                startActivity(Intent(Intent.ACTION_VIEW, u))
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                loaded = true
                val q = queued.toList(); queued.clear()
                q.forEach { web.evaluateJavascript("window.AbgBridge && $it", null) }
            }
        }
        web.addJavascriptInterface(Bridge(), "Android")
        setContentView(web)
        web.loadUrl("https://appassets.androidplatform.net/assets/index.html")
        if (savedInstanceState == null) handleShare(intent)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleShare(intent)
    }

    /** Images shared into the app from the share sheet (Haiku screenshot, gallery) go straight to OCR. */
    private fun handleShare(intent: Intent?) {
        if (intent == null) return
        val uris: List<Uri> = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) ?: emptyList()
            else -> emptyList()
        }
        if (uris.isEmpty()) return
        crumb("shared ${uris.size} image(s)")
        intent.action = Intent.ACTION_MAIN // do not re-run on rotation or recreation
        runOcr(uris) {}
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        pendingPath?.let { outState.putString("pendingPath", it) }
    }

    private fun photoDir(): File = File(cacheDir, "photos").apply { mkdirs() }

    private fun clearOldPhotos() {
        val keep = pendingPath
        photoDir().listFiles()?.forEach { if (it.absolutePath != keep) it.delete() }
    }

    // Calls made before the page has loaded (e.g. an OCR result after Android recreated the
    // activity while the camera was open) are queued and sent once it has.
    private var loaded = false
    private val queued = mutableListOf<String>()
    private fun js(code: String) {
        runOnUiThread { if (loaded) web.evaluateJavascript("window.AbgBridge && $code", null) else queued.add(code) }
    }

    /** OCR each image in turn; send lines with boxes to the page. Photos are never kept. */
    private fun runOcr(uris: List<Uri>, done: () -> Unit) {
        if (uris.isEmpty()) { crumb(IDLE); done(); return }
        val uri = uris.first()
        crumb("decoding image")
        val image = try {
            loadImage(uri)
        } catch (e: Throwable) {
            js("AbgBridge.onError(${JSONObject.quote("Image failed: " + (e.message ?: e.javaClass.simpleName))})")
            runOcr(uris.drop(1), done)
            return
        }
        crumb("running OCR (ML Kit)")
        recognizer.process(image)
            .addOnSuccessListener { text ->
                js("AbgBridge.onOcr(${toJson(text)})")
            }
            .addOnFailureListener { e ->
                js("AbgBridge.onError(${JSONObject.quote(e.message ?: "OCR failed")})")
            }
            .addOnCompleteListener {
                crumb(IDLE)
                runOcr(uris.drop(1), done)
            }
    }

    /** Decode at up to ~4096 px on the long side (full resolution for most phone cameras:
        decimal points on a photographed monitor are only a few pixels) and apply EXIF rotation. */
    private fun loadImage(uri: Uri): InputImage {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        // decodeStream returns null when inJustDecodeBounds is set, so check the stream, not the result.
        val stream = contentResolver.openInputStream(uri) ?: throw IOException("cannot open image")
        stream.use { BitmapFactory.decodeStream(it, null, bounds) }
        val maxDim = maxOf(bounds.outWidth, bounds.outHeight)
        if (maxDim <= 0) throw IOException("not an image")
        var sample = 1
        while (maxDim / sample > 4096) sample *= 2
        val opts = BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.ARGB_8888 }
        val bmp = contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
            ?: throw IOException("cannot decode image")
        val rotation = try {
            contentResolver.openInputStream(uri)?.use {
                when (ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                    ExifInterface.ORIENTATION_ROTATE_90 -> 90
                    ExifInterface.ORIENTATION_ROTATE_180 -> 180
                    ExifInterface.ORIENTATION_ROTATE_270 -> 270
                    else -> 0
                }
            } ?: 0
        } catch (_: Throwable) { 0 }
        return InputImage.fromBitmap(bmp, rotation)
    }

    private fun toJson(text: Text): String {
        val lines = JSONArray()
        for (block in text.textBlocks) {
            for (line in block.lines) {
                val b = line.boundingBox ?: continue
                val cp = line.cornerPoints
                val angle = if (cp != null && cp.size >= 2) {
                    Math.toDegrees(atan2((cp[1].y - cp[0].y).toDouble(), (cp[1].x - cp[0].x).toDouble()))
                } else 0.0
                lines.put(JSONObject().apply {
                    put("t", line.text)
                    put("x", b.left); put("y", b.top)
                    put("w", b.width()); put("h", b.height())
                    put("a", angle)
                    put("c", line.confidence.toDouble())
                })
            }
        }
        return JSONObject().put("lines", lines).toString()
    }

    inner class Bridge {
        @JavascriptInterface
        fun ready() { }

        @JavascriptInterface
        fun haptic() {
            runOnUiThread {
                val c = if (Build.VERSION.SDK_INT >= 30) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.KEYBOARD_TAP
                web.performHapticFeedback(c)
            }
        }

        @JavascriptInterface
        fun capture() {
            runOnUiThread {
                var f: File? = null
                try {
                    crumb("opening camera app")
                    f = File.createTempFile("abg_", ".jpg", photoDir())
                    pendingPath = f.absolutePath
                    takePicture.launch(providerUri(f))
                } catch (e: Throwable) {
                    f?.delete(); pendingPath = null; crumb(IDLE)
                    js("AbgBridge.onError(${JSONObject.quote("Camera failed: " + (e.message ?: e.javaClass.simpleName))})")
                }
            }
        }

        @JavascriptInterface
        fun pick() {
            runOnUiThread {
                try { crumb("opening gallery"); pickImages.launch("image/*") }
                catch (e: Throwable) { crumb(IDLE); js("AbgBridge.onError(${JSONObject.quote("Gallery failed: " + (e.message ?: e.javaClass.simpleName))})") }
            }
        }

        @JavascriptInterface
        fun getSecret(name: String): String = secrets.get(name)

        @JavascriptInterface
        fun setSecret(name: String, value: String) { secrets.set(name, value) }

        @JavascriptInterface
        fun lastCrash(): String { val s = lastCrash; lastCrash = ""; return s }

        @JavascriptInterface
        fun copy(text: String) {
            runOnUiThread {
                val cm = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("Acid-base note", text))
            }
        }
    }
}
