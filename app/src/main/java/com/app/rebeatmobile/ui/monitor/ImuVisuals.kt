package com.app.rebeatmobile.ui.monitor

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.app.rebeatmobile.ble.GripSample
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

/** 互补滤波姿态：accel 提供俯仰/横滚，gyro 积分偏航并辅助动态。 */
class AttitudeEstimator {
    var pitch = 0f
        private set
    var roll = 0f
        private set
    var yaw = 0f
        private set

    private var lastTMs = -1L
    private val alpha = 0.92f

    fun reset() {
        pitch = 0f
        roll = 0f
        yaw = 0f
        lastTMs = -1L
    }

    fun update(sample: GripSample, tMs: Long) {
        val dt = when {
            lastTMs < 0L -> 0.02f
            else -> ((tMs - lastTMs).coerceIn(1L, 100L)) / 1000f
        }
        lastTMs = tMs

        val ax = sample.ax
        val ay = sample.ay
        val az = sample.az
        val norm = sqrt(ax * ax + ay * ay + az * az).coerceAtLeast(1e-3f)

        // 重力方向估计姿态（板子坐标系）
        val pitchAcc = atan2(-ax / norm, sqrt((ay * ay + az * az) / (norm * norm)))
        val rollAcc = atan2(ay / norm, az / norm)

        pitch = alpha * (pitch + sample.gx * dt) + (1f - alpha) * pitchAcc
        roll = alpha * (roll + sample.gy * dt) + (1f - alpha) * rollAcc
        yaw += sample.gz * dt
        // 防止 yaw 无限增长影响显示观感
        if (yaw > Math.PI) yaw -= (2 * Math.PI).toFloat()
        if (yaw < -Math.PI) yaw += (2 * Math.PI).toFloat()
    }
}

@Composable
fun ImuAttitudeCube(
    sample: GripSample?,
    tMs: Long,
    modifier: Modifier = Modifier,
) {
    val estimator = remember { AttitudeEstimator() }
    var pitch by remember { mutableFloatStateOf(0f) }
    var roll by remember { mutableFloatStateOf(0f) }
    var yaw by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(tMs, sample) {
        if (sample != null) {
            estimator.update(sample, tMs)
            pitch = estimator.pitch
            roll = estimator.roll
            yaw = estimator.yaw
        }
    }

    val edgeColor = MaterialTheme.colorScheme.onSurface
    val faceTint = MaterialTheme.colorScheme.primary.copy(alpha = 0.22f)

    Column(modifier) {
        Text(
            "姿态立方体（pitch/roll/yaw）",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(200.dp),
        ) {
            drawAttitudeCube(
                pitch = pitch,
                roll = roll,
                yaw = yaw,
                edgeColor = edgeColor,
                faceColor = faceTint,
            )
        }
        Text(
            text = "pitch=${deg(pitch)}°  roll=${deg(roll)}°  yaw=${deg(yaw)}°",
            fontFamily = FontFamily.Monospace,
            fontSize = 12.sp,
        )
        TextButton(onClick = {
            estimator.reset()
            pitch = 0f
            roll = 0f
            yaw = 0f
        }) {
            Text("重置姿态角")
        }
    }
}

@Composable
fun AccelAxesView(
    sample: GripSample?,
    modifier: Modifier = Modifier,
) {
    val axisLabel = MaterialTheme.colorScheme.onSurface
    Column(modifier) {
        Text(
            "加速度坐标系（矢量箭头 = 当前 a）",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(200.dp),
        ) {
            drawAccelAxes(
                ax = sample?.ax ?: 0f,
                ay = sample?.ay ?: 0f,
                az = sample?.az ?: 9.8f,
                labelColor = axisLabel,
            )
        }
        if (sample != null) {
            val mag = sqrt(sample.ax * sample.ax + sample.ay * sample.ay + sample.az * sample.az)
            Text(
                text = "|a|=${"%.2f".format(mag)} m/s²   (静止约 9.8)",
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
            )
        }
        Spacer(Modifier.height(4.dp))
        Text(
            "红=X  绿=Y  蓝=Z",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(bottom = 2.dp),
        )
    }
}

private fun deg(rad: Float): String = "%.1f".format(Math.toDegrees(rad.toDouble()))

private data class Vec3(val x: Float, val y: Float, val z: Float)

private fun rotateYpr(v: Vec3, yaw: Float, pitch: Float, roll: Float): Vec3 {
    // ZYX：先 roll(X)，再 pitch(Y)，再 yaw(Z)
    val cr = cos(roll)
    val sr = sin(roll)
    val cp = cos(pitch)
    val sp = sin(pitch)
    val cy = cos(yaw)
    val sy = sin(yaw)

    val x1 = v.x
    val y1 = cr * v.y - sr * v.z
    val z1 = sr * v.y + cr * v.z

    val x2 = cp * x1 + sp * z1
    val y2 = y1
    val z2 = -sp * x1 + cp * z1

    val x3 = cy * x2 - sy * y2
    val y3 = sy * x2 + cy * y2
    val z3 = z2
    return Vec3(x3, y3, z3)
}

/** 固定观察角：绕 X -25°、绕 Y 35°，便于看出三维。 */
private fun viewRotate(v: Vec3): Vec3 {
    val ax = Math.toRadians(-25.0).toFloat()
    val ay = Math.toRadians(35.0).toFloat()
    val c1 = cos(ax)
    val s1 = sin(ax)
    val y1 = c1 * v.y - s1 * v.z
    val z1 = s1 * v.y + c1 * v.z
    val c2 = cos(ay)
    val s2 = sin(ay)
    val x2 = c2 * v.x + s2 * z1
    val z2 = -s2 * v.x + c2 * z1
    return Vec3(x2, y1, z2)
}

private fun DrawScope.project(v: Vec3, scale: Float): Offset {
    val viewed = viewRotate(v)
    val perspective = 3.2f / (3.2f + viewed.z)
    val cx = size.width / 2f
    val cy = size.height / 2f
    return Offset(cx + viewed.x * scale * perspective, cy - viewed.y * scale * perspective)
}

private fun DrawScope.drawAttitudeCube(
    pitch: Float,
    roll: Float,
    yaw: Float,
    edgeColor: Color,
    faceColor: Color,
) {
    val s = 0.55f
    val corners = listOf(
        Vec3(-s, -s, -s), Vec3(s, -s, -s), Vec3(s, s, -s), Vec3(-s, s, -s),
        Vec3(-s, -s, s), Vec3(s, -s, s), Vec3(s, s, s), Vec3(-s, s, s),
    ).map { rotateYpr(it, yaw, pitch, roll) }

    val scale = minOf(size.width, size.height) * 0.38f
    val pts = corners.map { project(it, scale) }

    val faces = listOf(
        intArrayOf(0, 1, 2, 3),
        intArrayOf(4, 5, 6, 7),
        intArrayOf(0, 1, 5, 4),
        intArrayOf(2, 3, 7, 6),
        intArrayOf(1, 2, 6, 5),
        intArrayOf(0, 3, 7, 4),
    )
    // 粗略按面中心深度排序（远→近）
    val ordered = faces.sortedBy { face ->
        face.map { corners[it].let { c -> viewRotate(c).z } }.average()
    }
    for (face in ordered) {
        val path = Path().apply {
            moveTo(pts[face[0]].x, pts[face[0]].y)
            for (i in 1 until face.size) lineTo(pts[face[i]].x, pts[face[i]].y)
            close()
        }
        drawPath(path, faceColor)
        drawPath(path, edgeColor, style = Stroke(width = 2.5f))
    }

    // 立方体局部坐标轴（短）
    val origin = project(rotateYpr(Vec3(0f, 0f, 0f), yaw, pitch, roll), scale)
    fun axis(end: Vec3, color: Color) {
        val p = project(rotateYpr(end, yaw, pitch, roll), scale)
        drawLine(color, origin, p, strokeWidth = 4f)
    }
    axis(Vec3(0.85f, 0f, 0f), Color(0xFFE53935))
    axis(Vec3(0f, 0.85f, 0f), Color(0xFF43A047))
    axis(Vec3(0f, 0f, 0.85f), Color(0xFF1E88E5))
}

private fun DrawScope.drawAccelAxes(
    ax: Float,
    ay: Float,
    az: Float,
    labelColor: Color,
) {
    val scale = minOf(size.width, size.height) * 0.42f
    val axisLen = 0.9f
    val o = project(Vec3(0f, 0f, 0f), scale)

    fun axis(end: Vec3, color: Color, label: String) {
        val p = project(end, scale)
        drawLine(color, o, p, strokeWidth = 5f)
        drawCircle(color, radius = 6f, center = p)
        drawContext.canvas.nativeCanvas.drawText(
            label,
            p.x + 8f,
            p.y - 8f,
            android.graphics.Paint().apply {
                this.color = android.graphics.Color.argb(
                    (labelColor.alpha * 255).toInt(),
                    (labelColor.red * 255).toInt(),
                    (labelColor.green * 255).toInt(),
                    (labelColor.blue * 255).toInt(),
                )
                textSize = 28f
                isFakeBoldText = true
            },
        )
    }

    // 虚线负半轴，帮助看出三维框架
    val dashEffect = PathEffect.dashPathEffect(floatArrayOf(10f, 10f))
    fun neg(end: Vec3, color: Color) {
        drawLine(
            color = color.copy(alpha = 0.35f),
            start = o,
            end = project(end, scale),
            strokeWidth = 2f,
            pathEffect = dashEffect,
        )
    }

    axis(Vec3(axisLen, 0f, 0f), Color(0xFFE53935), "X")
    axis(Vec3(0f, axisLen, 0f), Color(0xFF43A047), "Y")
    axis(Vec3(0f, 0f, axisLen), Color(0xFF1E88E5), "Z")
    neg(Vec3(-axisLen, 0f, 0f), Color(0xFFE53935))
    neg(Vec3(0f, -axisLen, 0f), Color(0xFF43A047))
    neg(Vec3(0f, 0f, -axisLen), Color(0xFF1E88E5))

    // 加速度矢量：按 |a|/g 缩放到轴长附近
    val mag = sqrt(ax * ax + ay * ay + az * az).coerceAtLeast(1e-3f)
    val g = 9.80665f
    val len = (mag / g).coerceIn(0.05f, 1.35f) * 0.85f
    val dir = Vec3(ax / mag * len, ay / mag * len, az / mag * len)
    val tip = project(dir, scale)
    drawLine(Color(0xFFFF8F00), o, tip, strokeWidth = 7f)
    // 箭头头部（屏幕空间近似）
    val vx = tip.x - o.x
    val vy = tip.y - o.y
    val vlen = sqrt(vx * vx + vy * vy).coerceAtLeast(1f)
    val ux = vx / vlen
    val uy = vy / vlen
    val arrow = 18f
    val left = Offset(tip.x - ux * arrow - uy * arrow * 0.55f, tip.y - uy * arrow + ux * arrow * 0.55f)
    val right = Offset(tip.x - ux * arrow + uy * arrow * 0.55f, tip.y - uy * arrow - ux * arrow * 0.55f)
    drawLine(Color(0xFFFF8F00), tip, left, strokeWidth = 6f)
    drawLine(Color(0xFFFF8F00), tip, right, strokeWidth = 6f)
    drawCircle(Color(0xFFFF8F00), radius = 7f, center = tip)
}
