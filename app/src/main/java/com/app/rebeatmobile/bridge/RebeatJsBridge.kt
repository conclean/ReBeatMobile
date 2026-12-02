package com.app.rebeatmobile.bridge

import android.webkit.JavascriptInterface

/**
 * HTML ↔ Android 桥。
 * JS 侧对象名：window.RebeatNative
 */
class RebeatJsBridge(
    private val onStartConnect: () -> Unit,
    private val onCancelConnect: () -> Unit,
    private val onDisconnect: () -> Unit,
    private val onTare: () -> Unit,
    private val onRequestStatus: () -> Unit,
    private val onSampleStreaming: (Boolean) -> Unit,
    private val onLandscape: (Boolean) -> Unit,
    private val onStartRecording: (String) -> String,
    private val onStopRecording: () -> String,
    private val onListRecordings: () -> String,
    private val onShareRecording: (String) -> String,
    private val onShareAllRecordings: () -> String,
    private val onDeleteRecording: (String) -> String,
    private val onRecordingState: () -> String,
) {
    @JavascriptInterface
    fun startConnect() {
        onStartConnect()
    }

    @JavascriptInterface
    fun cancelConnect() {
        onCancelConnect()
    }

    @JavascriptInterface
    fun disconnect() {
        onDisconnect()
    }

    @JavascriptInterface
    fun tare() {
        onTare()
    }

    /** 请求板端推送一次状态（电量/充电 flags）。 */
    @JavascriptInterface
    fun requestStatus() {
        onRequestStatus()
    }

    @JavascriptInterface
    fun setSampleStreaming(enabled: Boolean) {
        onSampleStreaming(enabled)
    }

    @JavascriptInterface
    fun setLandscape(enabled: Boolean) {
        onLandscape(enabled)
    }

    /** 开始 50Hz 全采样录制；[metaJson] 为采集页标注。返回 JSON 字符串。 */
    @JavascriptInterface
    fun startRecording(metaJson: String): String = onStartRecording(metaJson)

    @JavascriptInterface
    fun stopRecording(): String = onStopRecording()

    @JavascriptInterface
    fun listRecordings(): String = onListRecordings()

    @JavascriptInterface
    fun shareRecording(sessionId: String): String = onShareRecording(sessionId)

    /** 把全部采集会话打成一个 zip 并调起系统分享。 */
    @JavascriptInterface
    fun shareAllRecordings(): String = onShareAllRecordings()

    @JavascriptInterface
    fun deleteRecording(sessionId: String): String = onDeleteRecording(sessionId)

    @JavascriptInterface
    fun recordingState(): String = onRecordingState()
}
