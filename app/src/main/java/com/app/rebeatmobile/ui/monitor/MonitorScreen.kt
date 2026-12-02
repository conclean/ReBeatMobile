package com.app.rebeatmobile.ui.monitor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.app.rebeatmobile.ble.BleConnectionState
import com.app.rebeatmobile.ble.BleUiState
import com.app.rebeatmobile.ble.GripSample

@Composable
fun MonitorScreen(
    state: BleUiState,
    onScan: () -> Unit,
    onStopScan: () -> Unit,
    onConnect: (String) -> Unit,
    onDisconnect: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val ready = state.connection == BleConnectionState.Ready
    val scanning = state.connection == BleConnectionState.Scanning

    Column(
        modifier = modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text = "GripRehab 监视器",
            style = MaterialTheme.typography.headlineSmall,
            fontWeight = FontWeight.Bold,
        )
        Text(
            text = state.statusText,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (scanning) {
                OutlinedButton(onClick = onStopScan) { Text("停止扫描") }
            } else {
                Button(onClick = onScan) { Text("扫描并连接") }
            }
            if (state.connection != BleConnectionState.Idle &&
                state.connection != BleConnectionState.Scanning
            ) {
                OutlinedButton(onClick = onDisconnect) { Text("断开") }
            }
        }

        InfoCard(title = "连接") {
            MetaLine("状态", state.connection.name)
            MetaLine("设备", state.deviceName ?: "—")
            MetaLine("MTU", "${state.mtu}${if (state.mtu < 102) " ⚠ 过小" else ""}")
            MetaLine("帧/丢帧", "${state.framesReceived} / ${state.droppedFrames}")
            val ds = state.deviceStatus
            MetaLine("电量", "${ds.batteryPct}%  (${ds.batteryMv} mV)")
        }

        if (state.scanned.isNotEmpty() && !ready) {
            InfoCard(title = "扫描结果") {
                state.scanned.forEach { d ->
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(d.name ?: "(无名)")
                            Text(
                                "${d.address}  RSSI ${d.rssi}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        TextButton(onClick = { onConnect(d.address) }) { Text("连接") }
                    }
                }
            }
        }

        InfoCard(title = "五指力度（0–100%）") {
            ForceBars(state.latestSample)
        }

        InfoCard(title = "力度原始值（板端 u16，÷1000=进度条）") {
            ForceRawPanel(state.latestSample)
        }

        InfoCard(title = "IMU") {
            val s = state.latestSample
            if (s == null) {
                Text("暂无数据", color = MaterialTheme.colorScheme.onSurfaceVariant)
            } else {
                MetaLine("加速度 m/s²", "x=${fmt(s.ax)}  y=${fmt(s.ay)}  z=${fmt(s.az)}")
                MetaLine("陀螺仪 rad/s", "x=${fmt(s.gx)}  y=${fmt(s.gy)}  z=${fmt(s.gz)}")
            }
            Spacer(Modifier.height(8.dp))
            ImuAttitudeCube(sample = state.latestSample, tMs = state.latestTMs)
            Spacer(Modifier.height(12.dp))
            AccelAxesView(sample = state.latestSample)
        }

        state.lastError?.let {
            Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
        }
    }
}

@Composable
private fun InfoCard(title: String, content: @Composable () -> Unit) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        tonalElevation = 2.dp,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, fontWeight = FontWeight.SemiBold)
            content()
        }
    }
}

@Composable
private fun MetaLine(label: String, value: String) {
    Row(Modifier.fillMaxWidth()) {
        Text(
            label,
            modifier = Modifier.width(88.dp),
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            style = MaterialTheme.typography.bodySmall,
        )
        Text(value, style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun ForceBars(sample: GripSample?) {
    val labels = listOf("小指", "无名", "中指", "食指", "拇指")
    val values = sample?.forces ?: FloatArray(5)
    labels.forEachIndexed { i, name ->
        val v = values.getOrElse(i) { 0f }.coerceIn(0f, 1f)
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 2.dp),
        ) {
            Text(name, modifier = Modifier.width(56.dp), style = MaterialTheme.typography.bodySmall)
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(14.dp)
                    .clip(RoundedCornerShape(7.dp))
                    .background(MaterialTheme.colorScheme.surfaceVariant),
            ) {
                LinearProgressIndicator(
                    progress = { v },
                    modifier = Modifier.fillMaxSize(),
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                "${"%.1f".format(v * 100)}%",
                modifier = Modifier.width(52.dp),
                style = MaterialTheme.typography.bodySmall,
                fontFamily = FontFamily.Monospace,
            )
        }
    }
}

@Composable
private fun ForceRawPanel(sample: GripSample?) {
    val labels = listOf("小指 f0", "无名 f1", "中指 f2", "食指 f3", "拇指 f4")
    if (sample == null) {
        Text("暂无数据", color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    labels.forEachIndexed { i, name ->
        val raw = sample.forceRaw.getOrElse(i) { 0 }
        val pct = sample.forces.getOrElse(i) { 0f } * 100f
        Text(
            text = "%-8s  raw=%4d  →  %5.1f%%".format(name, raw, pct),
            fontFamily = FontFamily.Monospace,
            fontSize = 12.sp,
        )
    }
}

private fun fmt(v: Float): String = "%.2f".format(v)
