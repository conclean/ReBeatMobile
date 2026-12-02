package com.app.rebeatmobile.ble

/** 单次采样：五指力度 + IMU（板端已换算好）。 */
data class GripSample(
    /** 板端原始 u16，0~1000。通道顺序见 [fingerNames]。 */
    val forceRaw: IntArray,
    /** forceRaw / 1000，0..1。 */
    val forces: FloatArray,
    val ax: Float,
    val ay: Float,
    val az: Float,
    val gx: Float,
    val gy: Float,
    val gz: Float,
) {
    /** 当前硬件接线：f0=小指 … f4=拇指。 */
    val pinky get() = forces.getOrElse(0) { 0f }
    val ring get() = forces.getOrElse(1) { 0f }
    val middle get() = forces.getOrElse(2) { 0f }
    val index get() = forces.getOrElse(3) { 0f }
    val thumb get() = forces.getOrElse(4) { 0f }

    val pinkyRaw get() = forceRaw.getOrElse(0) { 0 }
    val thumbRaw get() = forceRaw.getOrElse(4) { 0 }

    override fun equals(other: Any?): Boolean {
        if (this === other) return true
        if (other !is GripSample) return false
        return forceRaw.contentEquals(other.forceRaw) &&
            forces.contentEquals(other.forces) &&
            ax == other.ax && ay == other.ay && az == other.az &&
            gx == other.gx && gy == other.gy && gz == other.gz
    }

    override fun hashCode(): Int {
        var result = forceRaw.contentHashCode()
        result = 31 * result + forces.contentHashCode()
        result = 31 * result + ax.hashCode()
        result = 31 * result + ay.hashCode()
        result = 31 * result + az.hashCode()
        result = 31 * result + gx.hashCode()
        result = 31 * result + gy.hashCode()
        result = 31 * result + gz.hashCode()
        return result
    }

    companion object {
        /** 与 forces[i] / CSV 列 f{i} 对齐的手指名（当前焊接）。 */
        val fingerNames: List<String> =
            listOf("pinky", "ring", "middle", "index", "thumb")
    }
}

/** 解析后的完整数据帧。 */
data class GripFrame(
    val version: Int,
    val seq: Int,
    val tMs: Long,
    val samples: List<GripSample>,
)

/** 状态特征值（5 字节）。 */
data class DeviceStatus(
    val version: Int = 0,
    val charging: Boolean = false,
    val streaming: Boolean = false,
    val batteryMv: Int = 0,
    val batteryPct: Int = 0,
)

enum class BleConnectionState {
    Idle,
    Scanning,
    Connecting,
    RequestingMtu,
    Discovering,
    Ready,
    Disconnected,
    Error,
}

data class ScannedDevice(
    val address: String,
    val name: String?,
    val rssi: Int,
)

data class BleUiState(
    val connection: BleConnectionState = BleConnectionState.Idle,
    val statusText: String = "未连接",
    val mtu: Int = 23,
    val deviceName: String? = null,
    val deviceAddress: String? = null,
    val scanned: List<ScannedDevice> = emptyList(),
    val deviceStatus: DeviceStatus = DeviceStatus(),
    val latestSample: GripSample? = null,
    val latestSeq: Int = -1,
    val latestTMs: Long = 0,
    val framesReceived: Long = 0,
    val samplesReceived: Long = 0,
    val droppedFrames: Long = 0,
    val checksumFailures: Long = 0,
    val lastError: String? = null,
    val lastRawHex: String = "",
)
