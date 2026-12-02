package com.app.rebeatmobile

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import com.app.rebeatmobile.ble.BleConnectionState
import com.app.rebeatmobile.ble.GripBleManager
import com.app.rebeatmobile.bridge.RebeatJsBridge
import com.app.rebeatmobile.collect.SessionRecorder
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {

    private lateinit var webView: WebView
    private lateinit var ble: GripBleManager
    private lateinit var recorder: SessionRecorder

    private var awaitingConnect = false
    private var wasReady = false
    private var pageReady = false
    private var lastBatteryPct: Int? = null
    private var lastCharging: Boolean? = null
    private var lastConnection: BleConnectionState? = null
    @Volatile private var sampleStreaming = false
    @Volatile private var lastSampleEmitMs = 0L
    private var sampleJob: Job? = null

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
        if (result.values.all { it }) {
            beginBleConnect()
        } else {
            awaitingConnect = false
            emitJs("permission")
        }
    }

    private val enableBtLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult(),
    ) {
        if (ble.isBluetoothEnabled()) {
            ble.startScan()
        } else {
            awaitingConnect = false
            emitJs("bt_off")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes = window.attributes.apply {
                layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            }
        }
        setContentView(R.layout.activity_main)

        ble = GripBleManager(applicationContext)
        recorder = SessionRecorder(applicationContext)
        ble.frameListener = { frame ->
            recorder.appendFrame(frame)
            // 预览与 StateFlow 解耦：采集页开流时直接按 ~20Hz 推最新 sample
            if (sampleStreaming) {
                val sample = frame.samples.lastOrNull()
                if (sample != null) {
                    val now = SystemClock.elapsedRealtime()
                    if (now - lastSampleEmitMs >= 50L) {
                        lastSampleEmitMs = now
                        runOnUiThread { emitSampleToJs(sample, frame.tMs) }
                    }
                }
            }
        }
        webView = findViewById(R.id.webview)
        // 游戏外浅色 UI：深色状态栏图标；钓鱼全屏时再切回浅色图标
        applySystemBarAppearance(lightChrome = true)
        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val d = resources.displayMetrics.density
            pushSafeAreaCss(
                topPx = bars.top / d,
                rightPx = bars.right / d,
                bottomPx = bars.bottom / d,
                leftPx = bars.left / d,
            )
            insets
        }
        ViewCompat.requestApplyInsets(webView)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = true
            cacheMode = WebSettings.LOAD_DEFAULT
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            // 允许静音视频自动播放，避免切源时弹出系统灰色播放键
            mediaPlaybackRequiresUserGesture = false
        }
        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                pageReady = true
                webView.evaluateJavascript(
                    "document.documentElement.classList.add('embedded');" +
                        "document.body&&document.body.classList.add('embedded');",
                    null,
                )
                // 页面就绪后再推一次 inset，避免首屏 CSS 变量未写入
                ViewCompat.requestApplyInsets(webView)
            }
        }
        webView.addJavascriptInterface(
            RebeatJsBridge(
                onStartConnect = { runOnUiThread { requestConnect() } },
                onCancelConnect = { runOnUiThread { cancelConnect() } },
                onDisconnect = { runOnUiThread { disconnectDevice() } },
                onTare = { runOnUiThread { ble.sendTare() } },
                onRequestStatus = { runOnUiThread { ble.sendRequestStatus() } },
                onSampleStreaming = { enabled ->
                    runOnUiThread { sampleStreaming = enabled }
                },
                onLandscape = { enabled ->
                    runOnUiThread {
                        // Manifest 已声明 configChanges=orientation|screenSize，避免重建 Activity/WebView
                        val next = if (enabled) {
                            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                        } else {
                            ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                        }
                        if (requestedOrientation != next) {
                            requestedOrientation = next
                        }
                        // 全屏游戏：浅色图标；退出后恢复深色图标
                        applySystemBarAppearance(lightChrome = !enabled)
                    }
                },
                onStartRecording = { meta ->
                    if (ble.state.value.connection != BleConnectionState.Ready) {
                        return@RebeatJsBridge JSONObject()
                            .put("ok", false)
                            .put("error", "Device not connected")
                            .toString()
                    }
                    recorder.start(meta, appVersionName()).toString()
                },
                onStopRecording = { recorder.stop().toString() },
                onListRecordings = { recorder.listSessions().toString() },
                onShareRecording = { id ->
                    val result = JSONObject()
                    val zip = recorder.zipSession(id)
                    if (zip == null || !zip.isFile) {
                        result.put("ok", false).put("error", "Session not found").toString()
                    } else {
                        runOnUiThread { shareCollectZip(zip, id) }
                        result.put("ok", true).put("sessionId", id).toString()
                    }
                },
                onShareAllRecordings = {
                    val packed = recorder.zipAllSessions()
                    if (!packed.optBoolean("ok", false)) {
                        packed.toString()
                    } else {
                        val name = packed.optString("fileName")
                        val zip = recorder.allSessionsZipFile(name)
                        if (zip == null || !zip.isFile) {
                            JSONObject().put("ok", false).put("error", "Zip missing").toString()
                        } else {
                            val count = packed.optInt("sessionCount", 0)
                            runOnUiThread {
                                shareCollectZip(zip, "all_$count")
                            }
                            packed.toString()
                        }
                    }
                },
                onDeleteRecording = { id -> recorder.deleteSession(id).toString() },
                onRecordingState = { recorder.recordingSnapshot().toString() },
            ),
            "RebeatNative",
        )
        webView.loadUrl("file:///android_asset/www/index.html")

        observeBle()
    }

    private fun applySystemBarAppearance(lightChrome: Boolean) {
        WindowInsetsControllerCompat(window, webView).apply {
            isAppearanceLightStatusBars = lightChrome
            isAppearanceLightNavigationBars = lightChrome
        }
    }

    /** 把系统栏/挖孔 inset 写成 CSS 变量，供游戏外 UI 顶底留白（同色，非白条）。 */
    private fun pushSafeAreaCss(topPx: Float, rightPx: Float, bottomPx: Float, leftPx: Float) {
        if (!::webView.isInitialized) return
        val js =
            """
            (function(){
              var r=document.documentElement.style;
              r.setProperty('--safe-top','${"%.1f".format(topPx)}px');
              r.setProperty('--safe-right','${"%.1f".format(rightPx)}px');
              r.setProperty('--safe-bottom','${"%.1f".format(bottomPx)}px');
              r.setProperty('--safe-left','${"%.1f".format(leftPx)}px');
            })();
            """.trimIndent()
        webView.evaluateJavascript(js, null)
    }

    private fun observeBle() {
        lifecycleScope.launch {
            ble.state.collect { st ->
                val prev = lastConnection
                val cur = st.connection
                if (cur != prev) {
                    lastConnection = cur
                    when (cur) {
                        BleConnectionState.Ready -> {
                            wasReady = true
                            awaitingConnect = false
                            // 电量等真实 status notify（version≥1）后再推，避免默认 0% 误报
                            lastBatteryPct = null
                            lastCharging = null
                            emitJs(
                                "ready",
                                JSONObject().apply {
                                    put("deviceName", st.deviceName ?: "GripRehab")
                                    maybePutBattery(this, st.deviceStatus)
                                },
                            )
                        }
                        BleConnectionState.Idle -> {
                            if (awaitingConnect && st.statusText.contains("未发现")) {
                                awaitingConnect = false
                                emitJs("not_found")
                            }
                        }
                        BleConnectionState.Error -> {
                            if (recorder.isRecording) {
                                val stopped = recorder.stop()
                                emitJs("recording_stopped", stopped.put("reason", "error"))
                            }
                            val msg = st.lastError ?: st.statusText
                            if (msg.contains("蓝牙") || msg.contains("打开")) {
                                awaitingConnect = false
                                emitJs("bt_off")
                            } else if (awaitingConnect) {
                                awaitingConnect = false
                                emitJs("error", JSONObject().put("message", msg))
                            }
                        }
                        BleConnectionState.Disconnected -> {
                            if (recorder.isRecording) {
                                val stopped = recorder.stop()
                                emitJs("recording_stopped", stopped.put("reason", "disconnected"))
                            }
                            if (wasReady || awaitingConnect) {
                                wasReady = false
                                awaitingConnect = false
                                lastBatteryPct = null
                                lastCharging = null
                                emitJs("interrupted")
                            }
                        }
                        else -> Unit
                    }
                }

                // sample 预览改由 frameListener 推送（采集页 + lake），避免 StateFlow 合并导致条不动
            }
        }

        lifecycleScope.launch {
            ble.state
                .map { it.deviceStatus }
                .distinctUntilChanged()
                .collect { ds ->
                    if (!wasReady || ds.version < 1) return@collect
                    val pct = ds.batteryPct.coerceIn(0, 100)
                    if (pct == lastBatteryPct && ds.charging == lastCharging) return@collect
                    lastBatteryPct = pct
                    lastCharging = ds.charging
                    emitJs(
                        "status",
                        JSONObject()
                            .put("batteryPct", pct)
                            .put("charging", ds.charging)
                            .put("batteryMv", ds.batteryMv),
                    )
                }
        }
    }

    /** 仅在板端已推送过 status（version≥1）时写入电量字段。 */
    private fun maybePutBattery(json: JSONObject, ds: com.app.rebeatmobile.ble.DeviceStatus) {
        if (ds.version < 1) return
        val pct = ds.batteryPct.coerceIn(0, 100)
        lastBatteryPct = pct
        lastCharging = ds.charging
        json.put("batteryPct", pct)
        json.put("charging", ds.charging)
        json.put("batteryMv", ds.batteryMv)
    }

    private fun requestConnect() {
        awaitingConnect = true
        wasReady = false
        lastConnection = null
        val needed = requiredPermissions().filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (needed.isNotEmpty()) {
            permissionLauncher.launch(needed.toTypedArray())
            return
        }
        beginBleConnect()
    }

    private fun beginBleConnect() {
        if (!ble.isBluetoothEnabled()) {
            enableBtLauncher.launch(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE))
            return
        }
        ble.startScan()
    }

    private fun cancelConnect() {
        awaitingConnect = false
        ble.stopScan()
        ble.disconnect()
    }

    private fun disconnectDevice() {
        wasReady = false
        awaitingConnect = false
        if (recorder.isRecording) {
            val stopped = recorder.stop()
            emitJs("recording_stopped", stopped.put("reason", "disconnect"))
        }
        ble.disconnect()
    }

    private fun appVersionName(): String {
        return try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "1.0"
        } catch (_: Exception) {
            "1.0"
        }
    }

    private fun shareCollectZip(zip: java.io.File, sessionId: String) {
        val uri = FileProvider.getUriForFile(
            this,
            "$packageName.fileprovider",
            zip,
        )
        val intent = Intent(Intent.ACTION_SEND).apply {
            type = "application/zip"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, "ReBeat collect $sessionId")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(intent, "Export recording"))
    }

    private fun emitSampleToJs(sample: com.app.rebeatmobile.ble.GripSample, tMs: Long) {
        val forces = JSONArray()
        sample.forces.forEach { forces.put(it.toDouble()) }
        emitJs(
            "sample",
            JSONObject()
                .put("forces", forces)
                .put("ax", sample.ax.toDouble())
                .put("ay", sample.ay.toDouble())
                .put("az", sample.az.toDouble())
                .put("gx", sample.gx.toDouble())
                .put("gy", sample.gy.toDouble())
                .put("gz", sample.gz.toDouble())
                .put("tMs", tMs),
        )
    }

    private fun emitJs(type: String, extra: JSONObject = JSONObject()) {
        if (!pageReady) return
        val payload = extra.put("type", type).toString()
        val script =
            "window.RebeatOnNative&&window.RebeatOnNative(${JSONObject.quote(payload)});"
        webView.evaluateJavascript(script, null)
    }

    private fun requiredPermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT,
            )
        } else {
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.BLUETOOTH,
                Manifest.permission.BLUETOOTH_ADMIN,
            )
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (this::webView.isInitialized && webView.canGoBack()) {
            webView.goBack()
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onDestroy() {
        sampleStreaming = false
        sampleJob?.cancel()
        if (this::recorder.isInitialized && recorder.isRecording) {
            recorder.stop()
        }
        if (this::ble.isInitialized) {
            ble.frameListener = null
        }
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        if (this::ble.isInitialized) ble.close()
        if (this::webView.isInitialized) webView.destroy()
        super.onDestroy()
    }
}
