package com.sunsetspeaks.educonnect

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentSender
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.DownloadListener
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.view.WindowInsets
import android.widget.FrameLayout
import android.widget.Toast
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.api.Scope
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private lateinit var bridge: EduConnectAndroidBridge
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingGoogleDriveTokenRequestId: String? = null
    // Latest system-bar insets in CSS px, pushed into the page as --safe-top /
    // --safe-bottom (WebView always reports env(safe-area-inset-*) as 0).
    private var safeTopCss = 0f
    private var safeBottomCss = 0f

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false)
            window.statusBarColor = Color.TRANSPARENT
            window.navigationBarColor = Color.TRANSPARENT
        }

        val container = FrameLayout(this)
        webView = WebView(this)
        container.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )

        // Don't pad the native view (the page draws edge-to-edge); instead feed
        // the real inset sizes to the page's --safe-top/--safe-bottom CSS vars.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            container.setOnApplyWindowInsetsListener { _, insets ->
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
                val density = resources.displayMetrics.density
                safeTopCss = bars.top / density
                safeBottomCss = bars.bottom / density
                applySafeAreaInsets()
                insets
            }
            container.requestApplyInsets()
        }

        setContentView(
            container,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
            ),
        )

        configureWebView()
        webView.loadUrl(APP_URL)
    }

    private fun configureWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = true
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mediaPlaybackRequiresUserGesture = false
            builtInZoomControls = false
            displayZoomControls = false
        }

        bridge = EduConnectAndroidBridge(this)
        webView.addJavascriptInterface(bridge, "EduConnectAndroid")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url ?: return false
                if (url.scheme == "http" || url.scheme == "https") return false
                return openExternal(url)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                injectPageGlue()
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = filePathCallback
                return try {
                    startActivityForResult(fileChooserParams.createIntent(), FILE_CHOOSER_REQUEST)
                    true
                } catch (e: ActivityNotFoundException) {
                    fileChooserCallback = null
                    Toast.makeText(this@MainActivity, "No file picker available.", Toast.LENGTH_SHORT).show()
                    false
                }
            }
        }
        // Blob/data URLs come from in-page exports (XLSX files, receipt snapshots,
        // zips). DownloadManager only accepts http/https and throws on anything
        // else, so route those through the JS bridge instead of crashing.
        webView.setDownloadListener(DownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            when {
                url.startsWith("blob:") -> downloadBlobUrl(url, contentDisposition, mimeType)
                url.startsWith("data:") -> downloadDataUrl(url, contentDisposition, mimeType)
                else -> enqueueDownload(url, userAgent, contentDisposition, mimeType)
            }
        })
    }

    // Runs after every page load: pushes the system-bar insets into the page's
    // --safe-top/--safe-bottom CSS vars and installs the Google sign-in shim.
    private fun injectPageGlue() {
        webView.evaluateJavascript(GSI_SHIM_JS, null)
        applySafeAreaInsets()
    }

    private fun applySafeAreaInsets() {
        if (!::webView.isInitialized) return
        val script = """
            (function () {
                var s = document.documentElement.style;
                s.setProperty('--safe-top', '${safeTopCss}px');
                s.setProperty('--safe-bottom', '${safeBottomCss}px');
            })();
        """.trimIndent()
        runOnUiThread { webView.evaluateJavascript(script, null) }
    }

    private fun enqueueDownload(url: String, userAgent: String, contentDisposition: String, mimeType: String) {
        try {
            val filename = guessDownloadFilename(url, contentDisposition, mimeType)
            val request = DownloadManager.Request(Uri.parse(url))
                .setMimeType(mimeType)
                .addRequestHeader("User-Agent", userAgent)
                .setTitle(filename)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
            val manager = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
            manager.enqueue(request)
            Toast.makeText(this, "Download started.", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Download failed: ${e.message ?: e.javaClass.simpleName}", Toast.LENGTH_LONG).show()
        }
    }

    // Fetch the blob inside the page (only the page context can resolve its own
    // blob: URLs), then stream it out base64-chunked through the bridge.
    private fun downloadBlobUrl(url: String, contentDisposition: String?, mimeType: String?) {
        val filename = guessDownloadFilename(url, contentDisposition, mimeType)
        val fallbackMime = mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream"
        val script = """
            (function () {
                fetch(${jsonString(url)})
                    .then(function (r) { return r.blob(); })
                    .then(function (blob) {
                        var token = EduConnectAndroid.beginFileSave(${jsonString(filename)}, blob.type || ${jsonString(fallbackMime)});
                        var reader = new FileReader();
                        reader.onload = function () {
                            try {
                                var base64 = reader.result.substring(reader.result.indexOf(',') + 1);
                                var CHUNK = 262144;
                                for (var i = 0; i < base64.length; i += CHUNK) {
                                    var res = JSON.parse(EduConnectAndroid.appendFileSaveChunk(token, base64.substring(i, i + CHUNK)));
                                    if (!res.ok) { throw new Error(res.error || 'Could not write file.'); }
                                }
                                var fin = JSON.parse(EduConnectAndroid.finishFileSave(token));
                                if (!fin.ok) { throw new Error(fin.error || 'Could not save file.'); }
                            } catch (e) {
                                EduConnectAndroid.cancelFileSave(token);
                                EduConnectAndroid.notifyFileSaveFailed(String((e && e.message) || e));
                            }
                        };
                        reader.onerror = function () {
                            EduConnectAndroid.cancelFileSave(token);
                            EduConnectAndroid.notifyFileSaveFailed('Could not read file data.');
                        };
                        reader.readAsDataURL(blob);
                    })
                    .catch(function (e) {
                        EduConnectAndroid.notifyFileSaveFailed(String((e && e.message) || e));
                    });
            })();
        """.trimIndent()
        runOnUiThread { webView.evaluateJavascript(script, null) }
    }

    private fun downloadDataUrl(url: String, contentDisposition: String?, mimeType: String?) {
        try {
            val comma = url.indexOf(',')
            if (comma < 0) throw IllegalArgumentException("Malformed data URL.")
            val meta = url.substring("data:".length, comma)
            val mime = meta.substringBefore(';').trim()
                .ifBlank { mimeType?.takeIf { it.isNotBlank() } ?: "application/octet-stream" }
            val body = url.substring(comma + 1)
            val bytes = if (meta.contains("base64")) {
                Base64.decode(body, Base64.DEFAULT)
            } else {
                Uri.decode(body).toByteArray()
            }
            val filename = guessDownloadFilename(url, contentDisposition, mime)
            Thread {
                try {
                    bridge.saveBytesToDownloads(bytes, filename, mime)
                } catch (e: Exception) {
                    runOnUiThread {
                        Toast.makeText(this, "Download failed: ${e.message ?: e.javaClass.simpleName}", Toast.LENGTH_LONG).show()
                    }
                }
            }.start()
        } catch (e: Exception) {
            Toast.makeText(this, "Download failed: ${e.message ?: e.javaClass.simpleName}", Toast.LENGTH_LONG).show()
        }
    }

    // Blob URLs carry no path, so guessFileName often lands on downloadfile.bin;
    // patch the extension back on from the MIME type when that happens.
    private fun guessDownloadFilename(url: String, contentDisposition: String?, mimeType: String?): String {
        val guessed = URLUtil.guessFileName(url, contentDisposition, mimeType)
        if (!guessed.endsWith(".bin")) return guessed
        val ext = when (mimeType?.substringBefore(';')?.trim()?.lowercase()) {
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" -> "xlsx"
            "application/vnd.ms-excel" -> "xls"
            "application/zip" -> "zip"
            "image/png" -> "png"
            "image/jpeg" -> "jpg"
            "application/pdf" -> "pdf"
            "text/csv" -> "csv"
            "application/sql" -> "sql"
            "text/plain" -> "txt"
            else -> return guessed
        }
        return guessed.removeSuffix(".bin") + "." + ext
    }

    private fun openExternal(uri: Uri): Boolean {
        return try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
            true
        } catch (e: ActivityNotFoundException) {
            false
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == GOOGLE_AUTH_REQUEST) {
            handleGoogleDriveAuthResult(data)
            return
        }
        if (requestCode != FILE_CHOOSER_REQUEST) return
        val result = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
        fileChooserCallback?.onReceiveValue(result)
        fileChooserCallback = null
    }

    fun requestGoogleDriveAccessToken(requestId: String, scopes: String) {
        runOnUiThread {
            val playServices = GoogleApiAvailability.getInstance()
            val status = playServices.isGooglePlayServicesAvailable(this)
            if (status != ConnectionResult.SUCCESS) {
                openGooglePlayServicesPage()
                sendGoogleDriveTokenResult(
                    requestId,
                    errorJson("Google Play Services is required for Google Drive sign-in."),
                )
                return@runOnUiThread
            }

            val requestedScopes = scopes
                .split(Regex("\\s+"))
                .filter { it.isNotBlank() }
                .map { Scope(it) }
            if (requestedScopes.isEmpty()) {
                sendGoogleDriveTokenResult(requestId, errorJson("No Google scopes requested."))
                return@runOnUiThread
            }

            val request = AuthorizationRequest.builder()
                .setRequestedScopes(requestedScopes)
                .build()
            Identity.getAuthorizationClient(this)
                .authorize(request)
                .addOnSuccessListener { result ->
                    if (result.hasResolution()) {
                        pendingGoogleDriveTokenRequestId = requestId
                        try {
                            startIntentSenderForResult(
                                result.pendingIntent!!.intentSender,
                                GOOGLE_AUTH_REQUEST,
                                null,
                                0,
                                0,
                                0,
                            )
                        } catch (e: IntentSender.SendIntentException) {
                            pendingGoogleDriveTokenRequestId = null
                            sendGoogleDriveTokenResult(requestId, errorJson(e.message ?: "Google sign-in failed."))
                        }
                    } else {
                        sendGoogleDriveTokenResult(requestId, authorizationResultJson(result))
                    }
                }
                .addOnFailureListener { e ->
                    sendGoogleDriveTokenResult(requestId, errorJson(e.message ?: "Google sign-in failed."))
                }
        }
    }

    private fun handleGoogleDriveAuthResult(data: Intent?) {
        val requestId = pendingGoogleDriveTokenRequestId ?: return
        pendingGoogleDriveTokenRequestId = null
        try {
            val result = Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data)
            sendGoogleDriveTokenResult(requestId, authorizationResultJson(result))
        } catch (e: Exception) {
            sendGoogleDriveTokenResult(requestId, errorJson(e.message ?: "Google sign-in was cancelled."))
        }
    }

    private fun sendGoogleDriveTokenResult(requestId: String, resultJson: String) {
        val script = "window.handleAndroidGoogleDriveAccessToken(${jsonString(requestId)}, $resultJson);"
        runOnUiThread { webView.evaluateJavascript(script, null) }
    }

    private fun authorizationResultJson(result: AuthorizationResult): String {
        val token = result.accessToken
        return if (token.isNullOrBlank()) {
            errorJson("No Google access token returned.")
        } else {
            "{\"ok\":true,\"accessToken\":${jsonString(token)}}"
        }
    }

    private fun openGooglePlayServicesPage() {
        val marketUri = Uri.parse("market://details?id=com.google.android.gms")
        if (!openExternal(marketUri)) {
            openExternal(Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.gms"))
        }
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private companion object {
        const val APP_URL = "https://cn.educonnect.workers.dev/"
        const val FILE_CHOOSER_REQUEST = 1001
        const val GOOGLE_AUTH_REQUEST = 1002

        // The real GSI library (accounts.google.com/gsi/client) refuses to run
        // inside a WebView, so the site's "Save to Google Drive" dies with
        // "Google sign-in library did not load". This shim implements the tiny
        // slice of the GSI oauth2 API the site uses and routes it through the
        // EduConnectAndroid bridge (Google Play Services Authorization), which
        // reports back via window.handleAndroidGoogleDriveAccessToken.
        val GSI_SHIM_JS = """
            (function () {
                if (window.__eduConnectGsiShim) return;
                if (!window.EduConnectAndroid || !window.EduConnectAndroid.requestGoogleDriveAccessToken) return;
                window.__eduConnectGsiShim = true;
                var pending = {};
                window.handleAndroidGoogleDriveAccessToken = function (requestId, result) {
                    var req = pending[requestId];
                    if (!req) return;
                    delete pending[requestId];
                    if (result && result.ok && result.accessToken) {
                        if (req.callback) req.callback({
                            access_token: result.accessToken,
                            token_type: 'Bearer',
                            expires_in: 3600,
                            scope: req.scope
                        });
                    } else {
                        var message = (result && result.error) || 'Google sign-in failed.';
                        if (req.callback) req.callback({ error: 'access_denied', error_description: message });
                    }
                };
                var oauth2 = {
                    initTokenClient: function (config) {
                        config = config || {};
                        return {
                            requestAccessToken: function (opts) {
                                var requestId = 'gdrive-' + Date.now() + '-' + Math.random().toString(36).slice(2);
                                pending[requestId] = { callback: config.callback, scope: config.scope || '' };
                                try {
                                    window.EduConnectAndroid.requestGoogleDriveAccessToken(
                                        requestId,
                                        config.scope || '',
                                        !!(opts && opts.prompt)
                                    );
                                } catch (e) {
                                    delete pending[requestId];
                                    var err = { error: 'access_denied', error_description: String((e && e.message) || e) };
                                    if (config.error_callback) config.error_callback({ type: 'bridge_error', message: err.error_description });
                                    else if (config.callback) config.callback(err);
                                }
                            }
                        };
                    },
                    hasGrantedAllScopes: function () { return true; },
                    revoke: function (token, done) { if (typeof done === 'function') done(); }
                };
                Object.freeze(oauth2);
                var accounts = { oauth2: oauth2 };
                Object.freeze(accounts);
                var googleObj = { accounts: accounts };
                Object.freeze(googleObj);
                try {
                    Object.defineProperty(window, 'google', {
                        value: googleObj,
                        writable: false,
                        configurable: false
                    });
                } catch (e) {
                    window.google = googleObj;
                }
            })();
        """.trimIndent()
    }
}

class EduConnectAndroidBridge(private val activity: MainActivity) {
    private val context: Context = activity
    private val pendingFiles = mutableMapOf<String, PendingFile>()
    private val pendingDir = File(context.cacheDir, "bridge-file-saves")

    @JavascriptInterface
    fun getBridgeVersion(): Int = 2

    @JavascriptInterface
    fun requestGoogleDriveAccessToken(requestId: String, scopes: String, forceAccountSelection: Boolean): String =
        jsonResult {
            activity.requestGoogleDriveAccessToken(requestId, scopes)
        }

    @JavascriptInterface
    fun beginFileSave(filename: String?, mimeType: String?): String {
        pendingDir.mkdirs()
        val token = UUID.randomUUID().toString()
        val safeFilename = sanitizeFilename(filename ?: "download")
        val tempFile = File(pendingDir, "$token.tmp")
        pendingFiles[token] = PendingFile(tempFile, safeFilename, mimeType ?: "application/octet-stream")
        return token
    }

    @JavascriptInterface
    fun appendFileSaveChunk(token: String, base64Chunk: String): String = jsonResult {
        val pending = requirePending(token)
        val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
        FileOutputStream(pending.tempFile, true).use { it.write(bytes) }
    }

    @JavascriptInterface
    fun finishFileSave(token: String): String = jsonResult {
        val pending = requirePending(token)
        saveToDownloads(pending)
        pending.tempFile.delete()
        pendingFiles.remove(token)
        showToast("Saved to Downloads: ${pending.filename}")
    }

    @JavascriptInterface
    fun cancelFileSave(token: String): String = jsonResult {
        pendingFiles.remove(token)?.tempFile?.delete()
    }

    @JavascriptInterface
    fun notifyFileSaveFailed(message: String?) {
        showToast("Download failed: ${message?.takeIf { it.isNotBlank() } ?: "unknown error"}")
    }

    fun saveBytesToDownloads(bytes: ByteArray, filename: String, mimeType: String) {
        pendingDir.mkdirs()
        val tempFile = File(pendingDir, UUID.randomUUID().toString() + ".tmp")
        val pending = PendingFile(tempFile, sanitizeFilename(filename), mimeType)
        try {
            tempFile.writeBytes(bytes)
            saveToDownloads(pending)
            showToast("Saved to Downloads: ${pending.filename}")
        } finally {
            tempFile.delete()
        }
    }

    private fun requirePending(token: String): PendingFile =
        pendingFiles[token] ?: throw IllegalArgumentException("Unknown file save token.")

    private fun saveToDownloads(pending: PendingFile) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, pending.filename)
                put(MediaStore.Downloads.MIME_TYPE, pending.mimeType)
                put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val resolver = context.contentResolver
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Could not create Downloads file.")
            try {
                resolver.openOutputStream(uri)?.use { output ->
                    pending.tempFile.inputStream().use { input -> input.copyTo(output) }
                } ?: throw IllegalStateException("Could not open Downloads file.")
                values.clear()
                values.put(MediaStore.Downloads.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        } else {
            if (context.checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                throw SecurityException("Storage permission is required to save this file.")
            }
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            downloads.mkdirs()
            FileOutputStream(File(downloads, pending.filename)).use { output ->
                pending.tempFile.inputStream().use { input -> input.copyTo(output) }
            }
        }
    }

    private fun sanitizeFilename(value: String): String =
        value.replace(Regex("[\\\\/:*?\"<>|]"), "_").trim().ifEmpty { "download" }

    private fun jsonResult(block: () -> Unit): String {
        return try {
            block()
            "{\"ok\":true}"
        } catch (e: Exception) {
            val message = (e.message ?: e.javaClass.simpleName).replace("\\", "\\\\").replace("\"", "\\\"")
            "{\"ok\":false,\"error\":\"$message\"}"
        }
    }

    private fun showToast(message: String) {
        (context as? Activity)?.runOnUiThread {
            Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
        }
    }

    private data class PendingFile(
        val tempFile: File,
        val filename: String,
        val mimeType: String,
    )
}

private fun jsonString(value: String): String {
    val escaped = value
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "\\n")
        .replace("\r", "\\r")
    return "\"$escaped\""
}

private fun errorJson(message: String): String =
    "{\"ok\":false,\"error\":${jsonString(message)}}"
