package com.app.rebeatmobile.ble

import java.util.UUID

/**
 * GripRehab BLE GATT UUID（协议 v1）。
 * 前缀 47524950 = ASCII "GRIP"。
 */
object GripBleUuids {
    const val DEVICE_NAME = "GripRehab"

    val SERVICE: UUID = UUID.fromString("47524950-0001-4b1e-9c3a-7f2d1e5a9b60")
    val DATA: UUID = UUID.fromString("47524950-0002-4b1e-9c3a-7f2d1e5a9b60")
    val CTRL: UUID = UUID.fromString("47524950-0003-4b1e-9c3a-7f2d1e5a9b60")
    val STATUS: UUID = UUID.fromString("47524950-0004-4b1e-9c3a-7f2d1e5a9b60")
    val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

    /** 推荐 MTU；帧 99 字节，最小可用 102。 */
    const val PREFERRED_MTU = 247
}
