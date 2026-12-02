package com.app.rebeatmobile.ble

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class GripFrameParserTest {

    @Test
    fun parseValidFrame() {
        val n = 4
        val bodyLen = 9 + 22 * n
        val frame = ByteArray(bodyLen + 2)
        frame[0] = 0xA5.toByte()
        frame[1] = 0x01
        // seq = 60
        frame[2] = 60
        frame[3] = 0
        // t_ms = 0x00001F2C
        frame[4] = 0x2C
        frame[5] = 0x1F
        frame[6] = 0
        frame[7] = 0
        frame[8] = n.toByte()

        // sample0: f0(pinky)=500 → 0.5, others 0; az=9800 → 9.8
        writeU16(frame, 9, 500)
        writeI16(frame, 9 + 10 + 4, 9800)

        var sum = 0
        for (i in 0 until bodyLen) sum += frame[i].toInt() and 0xFF
        writeU16(frame, bodyLen, sum and 0xFFFF)

        val parsed = GripFrameParser.parse(frame)
        assertNotNull(parsed)
        assertEquals(60, parsed!!.seq)
        assertEquals(0x1F2CL, parsed.tMs)
        assertEquals(4, parsed.samples.size)
        assertEquals(500, parsed.samples[0].forceRaw[0])
        assertEquals(0.5f, parsed.samples[0].pinky, 0.0001f)
        assertEquals(9.8f, parsed.samples[0].az, 0.0001f)
    }

    @Test
    fun rejectBadMagic() {
        val bytes = ByteArray(99) { 0 }
        bytes[0] = 0x00
        assertNull(GripFrameParser.parse(bytes))
    }

    @Test
    fun parseStatus() {
        val b = byteArrayOf(
            0x01,
            0x03, // charging + streaming
            0xD0.toByte(), 0x0E, // 3792 mV
            85,
        )
        val st = GripFrameParser.parseStatus(b)
        assertNotNull(st)
        assertEquals(true, st!!.charging)
        assertEquals(true, st.streaming)
        assertEquals(3792, st.batteryMv)
        assertEquals(85, st.batteryPct)
    }

    private fun writeU16(b: ByteArray, o: Int, v: Int) {
        b[o] = (v and 0xFF).toByte()
        b[o + 1] = ((v shr 8) and 0xFF).toByte()
    }

    private fun writeI16(b: ByteArray, o: Int, v: Int) = writeU16(b, o, v and 0xFFFF)
}
