package com.app.rebeatmobile.ble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

/**
 * GripRehab BLE 主机端：扫描 → 连接 → MTU → 发现服务 → 开 Notify → 解析帧。
 * 操作顺序严格按协议文档，GATT 写操作串行化。
 */
@SuppressLint("MissingPermission")
class GripBleManager(private val appContext: Context) {

    private val tag = "GripBle"
    private val mainHandler = Handler(Looper.getMainLooper())

    private val bluetoothManager =
        appContext.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager
    private val adapter: BluetoothAdapter? get() = bluetoothManager.adapter
    private val scanner get() = adapter?.bluetoothLeScanner

    private var gatt: BluetoothGatt? = null
    private var scanning = false
    private var lastSeq = -1
    private var enablingStatusNotify = false

    private val pendingWrites = ArrayDeque<ByteArray>()
    private var writeInFlight = false

    private val _state = MutableStateFlow(BleUiState())
    val state: StateFlow<BleUiState> = _state.asStateFlow()

    /**
     * 完整帧回调（含帧内全部 sample）。采集录制走此旁路；
     * UI / 游戏仍只用 [BleUiState.latestSample]。
     */
    @Volatile
    var frameListener: ((GripFrame) -> Unit)? = null

    fun isBluetoothEnabled(): Boolean = adapter?.isEnabled == true

    fun startScan() {
        val sc = scanner ?: run {
            fail("系统蓝牙不可用")
            return
        }
        if (!isBluetoothEnabled()) {
            fail("请先打开蓝牙")
            return
        }
        stopScanInternal()
        disconnectInternal(updateState = false)

        _state.value = BleUiState(
            connection = BleConnectionState.Scanning,
            statusText = "扫描 GripRehab…",
        )
        lastSeq = -1
        scanning = true

        // 不用硬件 ScanFilter：CircuitPython 广播里经常不带 128-bit 服务 UUID，
        // 名字也可能只在 scan response，硬件过滤会把设备直接丢掉。
        // 改为无过滤扫描，在回调里做软件匹配。
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()

        try {
            sc.startScan(emptyList(), settings, scanCallback)
            // 超时自动停扫
            mainHandler.postDelayed({
                if (scanning && _state.value.connection == BleConnectionState.Scanning) {
                    stopScanInternal()
                    _state.update {
                        it.copy(
                            connection = BleConnectionState.Idle,
                            statusText = if (it.scanned.isEmpty()) "未发现设备" else "扫描结束，请选择设备",
                        )
                    }
                }
            }, 12_000L)
        } catch (e: Exception) {
            scanning = false
            fail("扫描失败：${e.message}")
        }
    }

    fun stopScan() {
        stopScanInternal()
        if (_state.value.connection == BleConnectionState.Scanning) {
            _state.update {
                it.copy(
                    connection = BleConnectionState.Idle,
                    statusText = if (it.scanned.isEmpty()) "已停止扫描" else "扫描已停止",
                )
            }
        }
    }

    fun connect(address: String) {
        val device = adapter?.getRemoteDevice(address) ?: run {
            fail("无效设备地址")
            return
        }
        stopScanInternal()
        disconnectInternal(updateState = false)
        lastSeq = -1
        enablingStatusNotify = false
        pendingWrites.clear()
        writeInFlight = false

        _state.update {
            it.copy(
                connection = BleConnectionState.Connecting,
                statusText = "正在连接…",
                deviceName = it.scanned.find { d -> d.address == address }?.name
                    ?: GripBleUuids.DEVICE_NAME,
                deviceAddress = address,
                lastError = null,
                framesReceived = 0,
                samplesReceived = 0,
                droppedFrames = 0,
                checksumFailures = 0,
                latestSample = null,
                latestSeq = -1,
            )
        }

        gatt = device.connectGatt(
            appContext,
            false,
            gattCallback,
            BluetoothDevice.TRANSPORT_LE,
        )
    }

    fun disconnect() {
        stopScanInternal()
        disconnectInternal(updateState = true)
    }

    fun sendStartStream() = enqueueCmd(byteArrayOf(0x01))
    fun sendStopStream() = enqueueCmd(byteArrayOf(0x02))
    fun sendTare() = enqueueCmd(byteArrayOf(0x04))
    fun sendMotorTest(duty: Int = 50) =
        enqueueCmd(byteArrayOf(0x05, duty.coerceIn(0, 100).toByte()))
    fun sendRequestStatus() = enqueueCmd(byteArrayOf(0x06))
    fun sendStopMotor() = enqueueCmd(byteArrayOf(0x07))

    fun close() {
        mainHandler.removeCallbacksAndMessages(null)
        stopScanInternal()
        disconnectInternal(updateState = false)
    }

    private fun stopScanInternal() {
        if (!scanning) return
        scanning = false
        try {
            scanner?.stopScan(scanCallback)
        } catch (_: Exception) {
        }
    }

    private fun disconnectInternal(updateState: Boolean) {
        try {
            gatt?.disconnect()
            gatt?.close()
        } catch (_: Exception) {
        }
        gatt = null
        pendingWrites.clear()
        writeInFlight = false
        if (updateState) {
            _state.update {
                it.copy(
                    connection = BleConnectionState.Disconnected,
                    statusText = "已断开",
                    mtu = 23,
                    deviceStatus = DeviceStatus(),
                )
            }
        }
    }

    private fun fail(msg: String) {
        Log.e(tag, msg)
        _state.update {
            it.copy(
                connection = BleConnectionState.Error,
                statusText = msg,
                lastError = msg,
            )
        }
    }

    private fun enqueueCmd(bytes: ByteArray) {
        if (_state.value.connection != BleConnectionState.Ready) {
            Log.w(tag, "未就绪，忽略命令")
            return
        }
        pendingWrites.addLast(bytes)
        flushWrites()
    }

    private fun flushWrites() {
        if (writeInFlight) return
        val g = gatt ?: return
        val payload = pendingWrites.removeFirstOrNull() ?: return
        val ch = g.getService(GripBleUuids.SERVICE)
            ?.getCharacteristic(GripBleUuids.CTRL) ?: return

        writeInFlight = true
        val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeCharacteristic(
                ch,
                payload,
                BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE,
            ) == BluetoothGatt.GATT_SUCCESS
        } else {
            @Suppress("DEPRECATION")
            ch.writeType = BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
            @Suppress("DEPRECATION")
            ch.value = payload
            @Suppress("DEPRECATION")
            g.writeCharacteristic(ch)
        }
        if (!ok) {
            writeInFlight = false
            Log.w(tag, "写控制特征失败")
        } else {
            // WRITE_NO_RESPONSE 可能不回调，短暂后继续队列
            mainHandler.postDelayed({
                writeInFlight = false
                flushWrites()
            }, 40L)
        }
    }

    private fun resolveScanName(result: ScanResult): String? {
        val fromRecord = result.scanRecord?.deviceName?.trim()?.takeIf { it.isNotEmpty() }
        if (fromRecord != null) return fromRecord
        @Suppress("MissingPermission")
        return result.device.name?.trim()?.takeIf { it.isNotEmpty() }
    }

    private fun isGripCandidate(result: ScanResult, name: String?): Boolean {
        if (!name.isNullOrBlank() &&
            name.contains(GripBleUuids.DEVICE_NAME, ignoreCase = true)
        ) {
            return true
        }
        val uuids = result.scanRecord?.serviceUuids.orEmpty()
        return uuids.any { it.uuid == GripBleUuids.SERVICE }
    }

    private val scanCallback = object : ScanCallback() {
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val device = result.device ?: return
            val name = resolveScanName(result)
            if (!isGripCandidate(result, name)) return

            val entry = ScannedDevice(device.address, name, result.rssi)
            _state.update { st ->
                val others = st.scanned.filterNot { it.address == entry.address }
                st.copy(
                    scanned = (others + entry).sortedByDescending { it.rssi },
                    statusText = "发现 ${name ?: device.address}，正在连接…",
                )
            }
            // 匹配到 GripRehab 则自动连接
            if (_state.value.connection == BleConnectionState.Scanning) {
                connect(device.address)
            }
        }

        override fun onScanFailed(errorCode: Int) {
            scanning = false
            fail("扫描失败 code=$errorCode")
        }
    }

    private val gattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            mainHandler.post {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    fail("连接状态错误 status=$status")
                    g.close()
                    if (gatt === g) gatt = null
                    return@post
                }
                when (newState) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        _state.update {
                            it.copy(
                                connection = BleConnectionState.RequestingMtu,
                                statusText = "已连接，请求 MTU ${GripBleUuids.PREFERRED_MTU}…",
                            )
                        }
                        // 必须先 requestMtu，再 discoverServices
                        if (!g.requestMtu(GripBleUuids.PREFERRED_MTU)) {
                            fail("requestMtu 调用失败")
                        }
                    }
                    BluetoothProfile.STATE_DISCONNECTED -> {
                        g.close()
                        if (gatt === g) gatt = null
                        _state.update {
                            it.copy(
                                connection = BleConnectionState.Disconnected,
                                statusText = "连接已断开",
                                mtu = 23,
                            )
                        }
                    }
                }
            }
        }

        override fun onMtuChanged(g: BluetoothGatt, mtu: Int, status: Int) {
            mainHandler.post {
                Log.d(tag, "MTU=$mtu status=$status")
                _state.update {
                    it.copy(
                        mtu = mtu,
                        connection = BleConnectionState.Discovering,
                        statusText = if (mtu >= 102) {
                            "MTU=$mtu，发现服务…"
                        } else {
                            "MTU=$mtu（过小！需≥102），仍尝试发现服务…"
                        },
                    )
                }
                g.discoverServices()
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            mainHandler.post {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    fail("发现服务失败 status=$status")
                    return@post
                }
                val svc = g.getService(GripBleUuids.SERVICE)
                if (svc == null) {
                    fail("未找到 Grip 服务 UUID")
                    return@post
                }
                val data = svc.getCharacteristic(GripBleUuids.DATA)
                if (data == null) {
                    fail("未找到数据流特征")
                    return@post
                }
                enablingStatusNotify = false
                enableNotify(g, data)
                _state.update {
                    it.copy(statusText = "开启数据流 Notify…")
                }
            }
        }

        override fun onDescriptorWrite(
            g: BluetoothGatt,
            descriptor: BluetoothGattDescriptor,
            status: Int,
        ) {
            mainHandler.post {
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    fail("写 CCCD 失败 status=$status")
                    return@post
                }
                if (!enablingStatusNotify) {
                    // 数据流 Notify 已开，继续开状态 Notify
                    enablingStatusNotify = true
                    val statusCh = g.getService(GripBleUuids.SERVICE)
                        ?.getCharacteristic(GripBleUuids.STATUS)
                    if (statusCh != null) {
                        enableNotify(g, statusCh)
                        _state.update { it.copy(statusText = "开启状态 Notify…") }
                    } else {
                        markReady()
                    }
                } else {
                    markReady()
                }
            }
        }

        @Deprecated("Deprecated in Java")
        override fun onCharacteristicChanged(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
        ) {
            @Suppress("DEPRECATION")
            val value = characteristic.value ?: return
            onNotify(characteristic.uuid, value)
        }

        override fun onCharacteristicChanged(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
        ) {
            onNotify(characteristic.uuid, value)
        }

        override fun onCharacteristicRead(
            g: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray,
            status: Int,
        ) {
            if (status == BluetoothGatt.GATT_SUCCESS &&
                characteristic.uuid == GripBleUuids.STATUS
            ) {
                onNotify(characteristic.uuid, value)
            }
        }
    }

    private fun enableNotify(g: BluetoothGatt, ch: BluetoothGattCharacteristic) {
        g.setCharacteristicNotification(ch, true)
        val cccd = ch.getDescriptor(GripBleUuids.CCCD) ?: run {
            fail("缺少 CCCD 描述符")
            return
        }
        val enabled = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
        val ok = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            g.writeDescriptor(cccd, enabled) == BluetoothGatt.GATT_SUCCESS
        } else {
            @Suppress("DEPRECATION")
            cccd.value = enabled
            @Suppress("DEPRECATION")
            g.writeDescriptor(cccd)
        }
        if (!ok) fail("writeDescriptor 失败")
    }

    private fun markReady() {
        _state.update {
            it.copy(
                connection = BleConnectionState.Ready,
                statusText = "已就绪，等待数据…",
            )
        }
        // 重连后确保推流 + 拉一次状态
        enqueueCmd(byteArrayOf(0x01))
        enqueueCmd(byteArrayOf(0x06))
    }

    private fun onNotify(uuid: java.util.UUID, value: ByteArray) {
        mainHandler.post {
            when (uuid) {
                GripBleUuids.DATA -> handleData(value)
                GripBleUuids.STATUS -> handleStatus(value)
            }
        }
    }

    private fun handleData(value: ByteArray) {
        val hex = GripFrameParser.toHex(value, 24)
        val frame = GripFrameParser.parse(value)
        if (frame == null) {
            _state.update {
                it.copy(
                    checksumFailures = it.checksumFailures + 1,
                    lastRawHex = hex,
                    lastError = "帧解析/校验失败 len=${value.size}",
                )
            }
            return
        }

        var dropped = 0L
        if (lastSeq >= 0) {
            val expected = (lastSeq + 1) and 0xFFFF
            if (frame.seq != expected) {
                dropped = ((frame.seq - lastSeq - 1) and 0xFFFF).toLong()
                Log.w(tag, "丢帧 $dropped (last=$lastSeq seq=${frame.seq})")
            }
        }
        lastSeq = frame.seq
        val latest = frame.samples.lastOrNull()

        _state.update {
            it.copy(
                latestSample = latest,
                latestSeq = frame.seq,
                latestTMs = frame.tMs,
                framesReceived = it.framesReceived + 1,
                samplesReceived = it.samplesReceived + frame.samples.size,
                droppedFrames = it.droppedFrames + dropped,
                lastRawHex = hex,
                lastError = null,
                statusText = "接收中 · seq=${frame.seq}",
            )
        }

        // 旁路：完整 50Hz 样本给采集录制（不经 UI 节流）
        try {
            frameListener?.invoke(frame)
        } catch (e: Exception) {
            Log.e(tag, "frameListener: ${e.message}")
        }
    }

    private fun handleStatus(value: ByteArray) {
        val st = GripFrameParser.parseStatus(value) ?: return
        _state.update {
            it.copy(deviceStatus = st)
        }
    }
}
