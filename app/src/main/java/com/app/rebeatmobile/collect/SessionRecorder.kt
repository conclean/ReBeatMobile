package com.app.rebeatmobile.collect

import android.content.Context
import android.util.Log
import com.app.rebeatmobile.ble.GripFrame
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedWriter
import java.io.File
import java.io.FileOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * 采集会话落盘：完整 50Hz（帧内全部 sample）→ samples.csv + meta.json。
 * 线程安全：BLE 回调与 UI 停录可能并发。
 */
class SessionRecorder(private val appContext: Context) {

    private val tag = "SessionRecorder"
    private val rootDir: File = File(appContext.filesDir, "collect").also { it.mkdirs() }
    private val lock = Any()

    @Volatile
    private var active: ActiveSession? = null

    val isRecording: Boolean get() = active != null

    fun recordingSnapshot(): JSONObject {
        val a = active
        return JSONObject().apply {
            put("recording", a != null)
            if (a != null) {
                put("sessionId", a.sessionId)
                put("sampleCount", a.sampleCount)
                put("startedAt", a.startedAtIso)
            }
        }
    }

    /**
     * @param metaJson 来自采集页的标注字段（subjectId / protocol 等）
     * @return 成功时含 sessionId；失败含 error
     */
    fun start(metaJson: String, appVersion: String): JSONObject {
        synchronized(lock) {
            if (active != null) {
                return JSONObject().put("ok", false).put("error", "Already recording")
            }
            val incoming = try {
                JSONObject(metaJson.ifBlank { "{}" })
            } catch (_: Exception) {
                return JSONObject().put("ok", false).put("error", "Invalid meta JSON")
            }
            val subject = incoming.optString("subjectId", "").trim()
            if (subject.isEmpty()) {
                return JSONObject().put("ok", false).put("error", "subjectId required")
            }

            val stamp = fileStamp()
            val protocol = incoming.optString("protocol", "free").ifBlank { "free" }
            val safeSubject = subject.replace(Regex("[^A-Za-z0-9_-]"), "_")
            val sessionId = "${stamp}_${safeSubject}_$protocol"
            val dir = File(rootDir, sessionId)
            if (!dir.mkdirs()) {
                return JSONObject().put("ok", false).put("error", "Cannot create session dir")
            }

            val csv = File(dir, "samples.csv")
            val writer = csv.bufferedWriter()
            writer.appendLine(CSV_HEADER)

            val startedAt = isoNow()
            val meta = JSONObject().apply {
                put("schemaVersion", 1)
                put("sessionId", sessionId)
                put("subjectId", subject)
                put("hand", incoming.optString("hand", "R"))
                put("protocol", protocol)
                if (incoming.has("labelScore") && !incoming.isNull("labelScore")) {
                    put("labelScore", incoming.optInt("labelScore"))
                }
                if (incoming.has("mvcRef") && !incoming.isNull("mvcRef") &&
                    incoming.optString("mvcRef").isNotBlank()
                ) {
                    put("mvcRef", incoming.optDouble("mvcRef"))
                }
                put("notes", incoming.optString("notes", ""))
                put("fsHz", 50)
                put("sampleDtMs", 20)
                put(
                    "channels",
                    JSONArray(
                        listOf(
                            "f0", "f1", "f2", "f3", "f4",
                            "ax", "ay", "az", "gx", "gy", "gz",
                        ),
                    ),
                )
                // 当前硬件：f0=小指 … f4=拇指；拇指焊接无可靠信号，仍写入 CSV
                put(
                    "fingerMap",
                    JSONArray(listOf("pinky", "ring", "middle", "index", "thumb")),
                )
                put(
                    "channelsUnreliable",
                    JSONArray(listOf("f4")),
                )
                put(
                    "hardwareNotes",
                    "thumb(f4) no reliable signal (soldering); still recorded for training masks",
                )
                put("startedAt", startedAt)
                put("device", "GripRehab")
                put("appVersion", appVersion)
            }
            File(dir, "meta.json").writeText(meta.toString(2))

            active = ActiveSession(
                sessionId = sessionId,
                dir = dir,
                writer = writer,
                meta = meta,
                startedAtIso = startedAt,
            )
            Log.i(tag, "start $sessionId")
            return JSONObject()
                .put("ok", true)
                .put("sessionId", sessionId)
                .put("startedAt", startedAt)
        }
    }

    fun appendFrame(frame: GripFrame) {
        val a = active ?: return
        synchronized(lock) {
            val cur = active ?: return
            if (cur !== a) return
            val n = frame.samples.size
            try {
                for (i in 0 until n) {
                    val s = frame.samples[i]
                    // 帧头 tMs 视为本批第 0 个样本时刻；批内按 20ms（50Hz）递推
                    val t = frame.tMs + i * 20L
                    val f = s.forces
                    cur.writer.append(
                        "$t,${frame.seq},$i," +
                            "${f.getOrElse(0) { 0f }},${f.getOrElse(1) { 0f }}," +
                            "${f.getOrElse(2) { 0f }},${f.getOrElse(3) { 0f }}," +
                            "${f.getOrElse(4) { 0f }}," +
                            "${s.ax},${s.ay},${s.az},${s.gx},${s.gy},${s.gz}\n",
                    )
                    cur.sampleCount++
                }
                cur.framesWritten++
            } catch (e: Exception) {
                Log.e(tag, "append failed: ${e.message}")
            }
        }
    }

    fun stop(): JSONObject {
        synchronized(lock) {
            val cur = active ?: return JSONObject()
                .put("ok", false)
                .put("error", "Not recording")
            return try {
                cur.writer.flush()
                cur.writer.close()
                val endedAt = isoNow()
                cur.meta.put("endedAt", endedAt)
                cur.meta.put("sampleCount", cur.sampleCount)
                cur.meta.put("framesWritten", cur.framesWritten)
                File(cur.dir, "meta.json").writeText(cur.meta.toString(2))
                active = null
                Log.i(tag, "stop ${cur.sessionId} samples=${cur.sampleCount}")
                JSONObject()
                    .put("ok", true)
                    .put("sessionId", cur.sessionId)
                    .put("sampleCount", cur.sampleCount)
                    .put("endedAt", endedAt)
                    .put("dir", cur.dir.absolutePath)
            } catch (e: Exception) {
                active = null
                JSONObject().put("ok", false).put("error", e.message ?: "stop failed")
            }
        }
    }

    fun listSessions(): JSONArray {
        val arr = JSONArray()
        val dirs = rootDir.listFiles()?.filter { it.isDirectory }?.sortedByDescending { it.name }
            ?: return arr
        for (dir in dirs) {
            val metaFile = File(dir, "meta.json")
            val obj = JSONObject().put("sessionId", dir.name)
            if (metaFile.isFile) {
                try {
                    val meta = JSONObject(metaFile.readText())
                    obj.put("subjectId", meta.optString("subjectId"))
                        .put("protocol", meta.optString("protocol"))
                        .put("labelScore", meta.opt("labelScore"))
                        .put("startedAt", meta.optString("startedAt"))
                        .put("endedAt", meta.optString("endedAt"))
                        .put("sampleCount", meta.optInt("sampleCount", 0))
                        .put("hand", meta.optString("hand"))
                } catch (_: Exception) {
                    obj.put("error", "bad meta")
                }
            }
            arr.put(obj)
        }
        return arr
    }

    fun deleteSession(sessionId: String): JSONObject {
        synchronized(lock) {
            if (active?.sessionId == sessionId) {
                return JSONObject().put("ok", false).put("error", "Cannot delete active session")
            }
        }
        val dir = sessionDir(sessionId) ?: return JSONObject()
            .put("ok", false)
            .put("error", "Invalid sessionId")
        if (!dir.exists()) {
            return JSONObject().put("ok", false).put("error", "Not found")
        }
        return if (dir.deleteRecursively()) {
            JSONObject().put("ok", true).put("sessionId", sessionId)
        } else {
            JSONObject().put("ok", false).put("error", "Delete failed")
        }
    }

    /** 打包 meta.json + samples.csv 为 zip，供 FileProvider 分享。 */
    fun zipSession(sessionId: String): File? {
        val dir = sessionDir(sessionId) ?: return null
        if (!dir.isDirectory) return null
        val zip = File(rootDir, "$sessionId.zip")
        if (zip.exists()) zip.delete()
        ZipOutputStream(FileOutputStream(zip)).use { zos ->
            listOf("meta.json", "samples.csv").forEach { name ->
                val f = File(dir, name)
                if (!f.isFile) return@forEach
                zos.putNextEntry(ZipEntry(name))
                f.inputStream().use { it.copyTo(zos) }
                zos.closeEntry()
            }
        }
        return zip
    }

    /**
     * 把全部会话打成一个总包：
     * `rebeat_collect_all_*.zip` → 每个会话一个子目录（meta.json + samples.csv）。
     * 便于一次分享到电脑 / Colab。
     */
    fun zipAllSessions(): JSONObject {
        synchronized(lock) {
            if (active != null) {
                return JSONObject().put("ok", false).put("error", "Stop recording first")
            }
        }
        val dirs = rootDir.listFiles()
            ?.filter { it.isDirectory && File(it, "samples.csv").isFile }
            ?.sortedBy { it.name }
            .orEmpty()
        if (dirs.isEmpty()) {
            return JSONObject().put("ok", false).put("error", "No recordings")
        }
        val stamp = fileStamp()
        val zip = File(rootDir, "rebeat_collect_all_$stamp.zip")
        if (zip.exists()) zip.delete()
        return try {
            ZipOutputStream(FileOutputStream(zip)).use { zos ->
                for (dir in dirs) {
                    listOf("meta.json", "samples.csv").forEach { name ->
                        val f = File(dir, name)
                        if (!f.isFile) return@forEach
                        zos.putNextEntry(ZipEntry("${dir.name}/$name"))
                        f.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                    }
                }
            }
            JSONObject()
                .put("ok", true)
                .put("path", zip.absolutePath)
                .put("fileName", zip.name)
                .put("sessionCount", dirs.size)
        } catch (e: Exception) {
            JSONObject().put("ok", false).put("error", e.message ?: "zip all failed")
        }
    }

    fun allSessionsZipFile(fileName: String): File? {
        if (fileName.isBlank() || fileName.contains("..") || fileName.contains('/') ||
            fileName.contains('\\') || !fileName.endsWith(".zip")
        ) {
            return null
        }
        val f = File(rootDir, fileName)
        return f.takeIf { it.isFile }
    }

    private fun sessionDir(sessionId: String): File? {
        if (sessionId.isBlank() || sessionId.contains("..") || sessionId.contains('/') ||
            sessionId.contains('\\')
        ) {
            return null
        }
        return File(rootDir, sessionId)
    }

    private data class ActiveSession(
        val sessionId: String,
        val dir: File,
        val writer: BufferedWriter,
        val meta: JSONObject,
        val startedAtIso: String,
        var sampleCount: Int = 0,
        var framesWritten: Int = 0,
    )

    companion object {
        private const val CSV_HEADER =
            "tMs,seq,sampleIndex,f0,f1,f2,f3,f4,ax,ay,az,gx,gy,gz"

        private fun isoNow(): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
            fmt.timeZone = TimeZone.getTimeZone("UTC")
            return fmt.format(Date())
        }

        private fun fileStamp(): String {
            val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH-mm-ss", Locale.US)
            fmt.timeZone = TimeZone.getDefault()
            return fmt.format(Date())
        }
    }
}
