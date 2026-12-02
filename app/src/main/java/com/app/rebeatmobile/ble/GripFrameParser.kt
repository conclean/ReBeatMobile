package com.app.rebeatmobile.ble

/**
 * 解析板端 99 字节数据帧（小端序）。
 * magic=0xA5, version=0x01, n=4 → 9 + 88 + 2 = 99。
 */
object GripFrameParser {

    fun parse(bytes: ByteArray): GripFrame? {
        if (bytes.size < 11) return null
        if ((bytes[0].toInt() and 0xFF) != 0xA5) return null

        val version = bytes[1].toInt() and 0xFF
        val seq = u16(bytes, 2)
        val tMs = u32(bytes, 4)
        val n = bytes[8].toInt() and 0xFF
        if (n <= 0 || n > 16) return null

        val bodyLen = 9 + 22 * n
        if (bytes.size < bodyLen + 2) return null

        var sum = 0
        for (i in 0 until bodyLen) {
            sum += bytes[i].toInt() and 0xFF
        }
        if ((sum and 0xFFFF) != u16(bytes, bodyLen)) return null

        val samples = ArrayList<GripSample>(n)
        for (i in 0 until n) {
            var p = 9 + i * 22
            val forceRaw = IntArray(5) { j -> u16(bytes, p + j * 2) }
            val forces = FloatArray(5) { j -> forceRaw[j] / 1000f }
            p += 10
            val ax = i16(bytes, p) / 1000f; p += 2
            val ay = i16(bytes, p) / 1000f; p += 2
            val az = i16(bytes, p) / 1000f; p += 2
            val gx = i16(bytes, p) / 1000f; p += 2
            val gy = i16(bytes, p) / 1000f; p += 2
            val gz = i16(bytes, p) / 1000f
            samples.add(GripSample(forceRaw, forces, ax, ay, az, gx, gy, gz))
        }

        return GripFrame(version, seq, tMs, samples)
    }

    fun parseStatus(bytes: ByteArray): DeviceStatus? {
        if (bytes.size < 5) return null
        val flags = bytes[1].toInt() and 0xFF
        return DeviceStatus(
            version = bytes[0].toInt() and 0xFF,
            charging = flags and 0x01 != 0,
            streaming = flags and 0x02 != 0,
            batteryMv = u16(bytes, 2),
            batteryPct = bytes[4].toInt() and 0xFF,
        )
    }

    fun toHex(bytes: ByteArray, max: Int = 32): String {
        val n = minOf(bytes.size, max)
        val sb = StringBuilder(n * 3)
        for (i in 0 until n) {
            if (i > 0) sb.append(' ')
            sb.append("%02X".format(bytes[i].toInt() and 0xFF))
        }
        if (bytes.size > max) sb.append(" …(+${bytes.size - max})")
        return sb.toString()
    }

    private fun u16(b: ByteArray, o: Int): Int =
        (b[o].toInt() and 0xFF) or ((b[o + 1].toInt() and 0xFF) shl 8)

    private fun i16(b: ByteArray, o: Int): Int = u16(b, o).toShort().toInt()

    private fun u32(b: ByteArray, o: Int): Long =
        (b[o].toLong() and 0xFF) or
            ((b[o + 1].toLong() and 0xFF) shl 8) or
            ((b[o + 2].toLong() and 0xFF) shl 16) or
            ((b[o + 3].toLong() and 0xFF) shl 24)
}
