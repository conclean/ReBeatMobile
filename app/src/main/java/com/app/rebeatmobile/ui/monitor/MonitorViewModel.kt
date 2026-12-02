package com.app.rebeatmobile.ui.monitor

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.app.rebeatmobile.ble.BleUiState
import com.app.rebeatmobile.ble.GripBleManager
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn

class MonitorViewModel(app: Application) : AndroidViewModel(app) {

    private val ble = GripBleManager(app.applicationContext)

    val state: StateFlow<BleUiState> = ble.state
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), BleUiState())

    fun isBluetoothEnabled(): Boolean = ble.isBluetoothEnabled()

    fun startScan() = ble.startScan()
    fun stopScan() = ble.stopScan()
    fun connect(address: String) = ble.connect(address)
    fun disconnect() = ble.disconnect()

    fun startStream() = ble.sendStartStream()
    fun stopStream() = ble.sendStopStream()
    fun tare() = ble.sendTare()
    fun motorTest(duty: Int = 50) = ble.sendMotorTest(duty)
    fun stopMotor() = ble.sendStopMotor()
    fun requestStatus() = ble.sendRequestStatus()

    override fun onCleared() {
        ble.close()
        super.onCleared()
    }
}
