# GripRehab 读数与联调细节（保留文档）

> 本文记录 2026-11 期间原生监视器阶段已验证的 BLE 读数实现与踩坑，供后续正式 UI / 训练游戏接入时参考。  
> 当前 App 主界面已改为 WebView 承载正式 HTML 交案，**设备连接走真实 BLE**；五指力度条、IMU 立方体等监视 UI 暂不展示，但解析代码仍保留在 `ble/` 包中。

---

## 1. 协议要点（板端 ↔ 手机）

| 项 | 值 |
| --- | --- |
| 广播名 | `GripRehab` |
| 服务 UUID | `47524950-0001-4b1e-9c3a-7f2d1e5a9b60` |
| 数据流 | `…-0002-…` Notify，99 字节/帧 |
| 控制 | `…-0003-…` Write No Response |
| 状态 | `…-0004-…` Read + Notify，5 字节 |
| 采样 | 50 Hz，每帧 4 样本 → 12.5 帧/秒 |

**连接顺序（不可乱）**

1. 扫描并连接  
2. `requestMtu(247)`（最小可用 102；默认 MTU=23 时 **收不到整帧**）  
3. `discoverServices`  
4. 给数据流 / 状态特征写 CCCD 开 Notify  

代码入口：`GripBleManager`、`GripBleUuids`、`GripFrameParser`。

---

## 2. 五指力度映射

协议单样本前 10 字节为五路力度，小端 `u16`，**已经过板端标定与 EMA**：

| 通道 | 字段 | 手指（**当前实物焊接**，2026-03 校正） |
| --- | --- | --- |
| D0 | `f0` | 小指 |
| D1 | `f1` | 无名指 |
| D2 | `f2` | 中指 |
| D3 | `f3` | 食指 |
| D4 | `f4` | 拇指（**电路已修复，五指均可采集**；旧版曾因焊接异常标为不可靠） |

> 旧文档曾写「拇指→小指」，与实物相反。采集 `meta.json` 的 `fingerMap` / `channelsUnreliable` 以代码为准。

换算（手机端不再滤波）：

```
force01 = raw_u16 / 1000.0          // 0.0 ~ 1.0
percent = force01 * 100             // 0% ~ 100%
```

`GripSample.forceRaw[i]` 保留原始 u16；`forces[i]` 为 ÷1000 后的浮点。

> 若以后调换 FSR 接线，必须同步改手机端手指标签、`fingerMap` 与训练侧掩码，否则会指错手指。

---

## 3. 联调中的单路异常（历史 + 现状）

| 观察 | 结论 |
| --- | --- |
| 早期「小指」条不动 | 当时标签按旧映射；且存在板端接线问题 |
| **历史：拇指 `f4` 无有效读数** | 曾为焊接问题；App 曾标 `dead` / `channelsUnreliable:["f4"]` |
| **现状（电路修复后）** | `f4` 与其余四路一并实时显示与写入 CSV；`channelsUnreliable` 为空 |
| 其余四路 | 按上表小指→食指使用 |

因此：**不要在 App 里给某一指单独加偏移或阈值**；异常时应先看对应 `forceRaw[i]` 与板端串口/接线。

训练前建议发控制命令 `0x04`（归零 / Tare）：空手、五路不受力时执行一次。

---

## 4. IMU

样本后 12 字节：

- `ax,ay,az`：`i16 / 1000` → m/s²（静止平放时 `az ≈ 9.8`）  
- `gx,gy,gz`：`i16 / 1000` → rad/s  

曾用互补滤波做姿态立方体、等轴测坐标轴画加速度矢量（`ImuVisuals.kt`）。正式交案阶段暂不挂 UI，算法可复用。

---

## 5. 扫描踩坑（已修）

- **不要用硬件 `ScanFilter`（服务 UUID / 名字）**：CircuitPython 广播常常不带完整 128-bit UUID，名字也可能只在 scan response → 过滤器会让「系统蓝牙能看见、App 扫不到」。  
- 现策略：无过滤 `startScan`，回调里软件匹配名字含 `GripRehab`（忽略大小写）或服务 UUID，再自动连接。

---

## 6. 状态与控制命令

状态 5 字节：`version | flags(bit0 充电, bit1 推流) | battery_mv(u16) | battery_pct`。

> 若 App 显示 0% / 无效电压：先查板端。常见原因是 `READ_BATT_ENABLE` 一直为关导致 `VBATT`≈0，或 `BATT_DIV` 未校准；App 在 `battery_mv < 2500` 时按无效读数处理，不把假 0% 当成真实电量。

| 命令 | 字节 |
| --- | --- |
| 开始推流 | `01` |
| 停止推流 | `02` |
| 归零 | `04` |
| 马达测试 | `05` + 占空比 0~100 |
| 请求状态 | `06` |
| 停马达 | `07` |

连接 Ready 后管理器会自动发 `01` + `06`。

---

## 7. 丢帧与校验

- 校验：`sum(frame[0 : 9+22n]) & 0xFFFF` 对不上则丢弃（`checksumFailures++`）。  
- 丢帧：`seq` 不连续则累计 `droppedFrames`。  
- `t_ms` 为板子开机毫秒，约 49.7 天回绕。

---

## 8. 相关源码路径

| 路径 | 说明 |
| --- | --- |
| `ble/GripBleManager.kt` | 扫描 / GATT / MTU / Notify / 命令 |
| `ble/GripFrameParser.kt` | 帧与状态解析 |
| `ble/GripModels.kt` | `GripSample`（含 `forceRaw`）等 |
| `ui/monitor/*` | 旧监视器 UI（当前未作为主界面） |
| `assets/www/` | 正式 HTML 交案（WebView） |
