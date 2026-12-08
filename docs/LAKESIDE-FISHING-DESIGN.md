# Lakeside Fishing · 玩法 / 传感器 / 状态机设计

> 版本：**draft v2（已按你的回复冻结）** · 2026-11-18  
> 范围：仅 `lake` 可进入；其它游戏仍 `Not available yet.`

---

## 0. 已确认结论（变更相对 v1）

| 项 | 冻结结论 |
| --- | --- |
| 正确场景 | **FG+AG → `Center_Loop` 循环**；异常用过渡视频 + 末帧停住 + 1s 后半幅抖动 |
| 姿态传感 | **互补滤波 pitch/roll（重力锚定）**；yaw 不进居中；开局锁定投入基准 |
| 居中容差 | **二维 lean**（左右主、前后次）；外圈 Easy **±40°** / Medium **±30°** / Hard **±20°** + 滞回 |
| 暂停 Resume | **强制姿态复位**到开局 `*0` 基准，清滞回；不改进度/鱼数/tare |
| 满条时间 | 用力正常 **8.0s**（rate=1）；左右偏不动；过小 **−1/16**；无过大 |
| 屏幕 | 游戏内 **强制横屏** |
| 被动暂停 | **本版去掉**，不做 PassivePaused |
| 未完成退出 | **不写 `records`、不计入成绩** |
| 指头规则 | 五指里 **任意 Top-K**（不固定哪几根） |
| 结果页 | 用本局采集的指头+姿态数据 **映射** 到现有三个 Tab 指标；`records` 按结果页内容写入 |

---

## 1. 状态机（本版）

```
Prep（setup→load→difficulty→review）
  → Intro（全屏视频：01 Ready → 02 Cast → Hooked，连续播完）
  → Playing（Intro 结束瞬间校准；进度条淡入；无左右边缘 UI）
       ⇄ ActivePaused（仅主动：右上角暂停）
  → Catch（进度满 → 06 Catch_Rod_Lift）
       ↳ 未达目标：Lift 结束瞬间 **重新 lock 投入姿态**，再回 Playing
  → Result（最后一条 Lift 结束后出结算；背景循环 02 Cast_to_Waiting）
  → Exit
```

| 状态 | 操作 | 进度 | 传感器 |
| --- | --- | --- | --- |
| Intro | — | 隐藏 HUD | 融合但不计分；结束瞬间锁投入姿态 |
| Playing | 右上暂停 | 按 §4 增减 | 持续 BLE |
| ActivePaused | Resume / Confirm exit | 冻结 | 不计分 |
| Catch | — | 冻结 | 播抬竿视频；非末条结束时重锁 `pitch0/roll0/yaw0` |
| Result | 三页结果 / Done | — | 停止计分 |
| Confirm exit / 未完成离开 | — | — | **不写 record** |

已删除：`PassivePaused`；左右边缘提示条。

---

## 2. 传感器

沿用 `GripSample`（`docs/BLE-READING-NOTES.md`）：五指 `forces[]`、`gx,gy,gz`（rad/s）、`ax,ay,az`（辅助）。

### 2.1 开局：力度 Tare + 投入姿态锁定

Confirm and start 后、进入 Playing 前（约 1.5–2s）：

1. 文案提示：自然持杆、准备「投入」姿势，保持静止  
2. 发板端 **`0x04` Tare**  
3. **姿态基准**：校准窗内用互补滤波维护 `(pitch, roll)`（yaw 仅积分保留）  
   - 校准结束：`pitch0/roll0/yaw0 = 当前角`；之后只看相对角  
4. 加速度用于：pitch/roll 重力锚定、准静止检测；**居中主逻辑不再用三维陀螺合量**

### 2.2 姿态角（二维 lean + 互补滤波）

每样本 `dt`（由 `t_ms` 差分，钳位 5–50ms）：

```
pitchAcc = atan2(-ax/|a|, sqrt(ay²+az²)/|a|)
rollAcc  = atan2(ay/|a|, az/|a|)
β = 0.98（动） / 0.92（初静） / 0.85（准静止 ≥0.35s）
pitch = β·(pitch + gx·dt) + (1-β)·pitchAcc   # 前后次轴 = X / gx
roll  = β·(roll  + gy·dt) + (1-β)·rollAcc     # 左右主轴 = Y / gy
yaw   = wrap(yaw + gz·dt)   # 不进 lean
```

相对投入姿态：

```
dPitch = wrap(pitch - pitch0)
dRoll  = wrap(roll  - roll0)   # 左右看 dRoll（由 gy 驱动）
lean   = sqrt( (0.45·dPitch)² + (1.0·dRoll)² )   # 不含 yaw
```

**居中（滞回）**：

| 难度 | 进入 AG `θ_in` | 离开 AG `θ_out` |
| --- | --- | --- |
| Easy | 32° | **40°** |
| Medium | 24° | **30°** |
| Hard | 16° | **20°** |

- 已在 AG：`lean > θ_out` → 离中  
- 已离中：`lean < θ_in` → 回 AG  
- 离中时 `AL`/`AR` **只看 `sign(dRoll)`**（可 `SWAP_LR`）；边缘条仅当 `lean > θ_in·0.5` 点亮  

**Resume 强制复位**：`pitch/roll/yaw ← *0`，`arm=AG`，清滞回；**不改** `P` / 鱼数 / tare。不做单独 Recenter 按钮。

### 2.3 握力（任意 Top-K 指）

对 `forces[0..4]` 降序，看最大的 K 个是否都 ≥ `F_min`。

| 难度 | K | `F_min` |
| --- | --- | --- |
| Easy | 1 | 0.10 |
| Medium | 2 | 0.30 |
| Hard | 3 | 0.50 |

| Force | 条件 |
| --- | --- |
| `FG` | 至少 K 指 ≥ `F_min` |
| `FS` | 否则 |

（已取消 `F_max` / `FB` 过大判定与状态。）

---

## 3. 难度容差（姿态）

| 难度 | 握力 | lean 外圈 `θ_out` |
| --- | --- | --- |
| Easy | 1 指 ≥ 10% | **±40°**（入 32°） |
| Medium | 2 指 ≥ 30% | **±30°**（入 24°） |
| Hard | 3 指 ≥ 50% | **±20°**（入 16°） |

Load 只影响目标鱼数（4/8/12），不改阈值。  
满速填满：**一律 8.0s/条** → `V = 0.125 s⁻¹`（各难度相同）。

---

## 4. 捕捞进度

`forceOk = (Force==FG)`，`armOk = (Arm==AG)`，仅 Playing 更新 `P∈[0,1]`；`V = 0.125/s`（rate=1 时 **8.0s** 填满）。无「用力过大」。

判定优先级：

| 条件 | 速率 |
| --- | --- |
| 左右偏（非 AG） | **0**（不加不减） |
| 居中且用力正常 FG | **+1 × V** |
| 居中且用力过小 FS | **−1/16 × V** |

`P→1` → CatchFlash → `caught++` → 若 `caught >= fishTarget` → Result，否则 `P=0`。

---

## 5. UI / 表现层

> **2026-04 更新**：Playing 默认改为**第一人称实时 Canvas2D**（`USE_CANVAS2D`）；Intro / Catch / Result 仍用视频。传感规则与进度不变。旧视频 Playing FSM 仍保留，可将 `USE_CANVAS2D` 设为 `false` 回退。

### 5.1 开场

全屏进入后连续播放（各播一遍至 `ended`）：`01_Ready_Idle_Loop` → `02_Cast_to_Waiting` → `Hooked`。  
播完才进入 Playing：锁校准、**淡入**进度条/HUD，并切换到 2D 场景。

### 5.2 Playing · 第一人称 Canvas2D（当前默认）

构图：朝湖面正视（杆近景、水面中景），与原视频第一人称一致。

| 输入 | 画面反馈 |
| --- | --- |
| `dRoll` / `lean`（连续） | 竿梢、钓线、浮漂左右平滑偏移 |
| `AL` / `AR`（出容差） | 左右边缘暖色洗光；浮漂/竿微抖；进度仍按 §4 冻结 |
| `AG` 中央带 | 画面中央半透明安全区参考线 |
| 握力连续 / `FG` | 线变粗、浮漂下沉、涟漪增强；FG+AG 时咬钩呼吸 |
| 进度满 | 切回视频 `06_Catch_Rod_Lift`；未达目标再回 2D Playing |
| Resume | 姿态复位到投入基准；2D `leanX` 清零后继续 |

实现：`assets/www/src/lake-view-2d.js` + `lake.js`（`enterCanvasPlaying`）。

### 5.3 Playing 视频（回退模式 / 历史）

| 条件 | 视频行为 |
| --- | --- |
| 开局 Playing | 默认未握：停在 Low 帧 |
| 握力过小→正常 | 正放 `Grip_Low_to_Good`（同 Left↔Center 队列逻辑）→ `Grip_Good_Loop` |
| 握力正常（居中） | `Grip_Good_Loop` 循环 |
| 握力正常→过小（松开） | 正放 `Grip_Good_to_Low` → 停 Low 帧 → **满 1s** → 半幅抖动（**不倒放**） |
| 偏左 | 完整播 `Center_to_Left`；仍偏则停末帧；≥1s 仍偏 → **半幅抖动**；回中播完整 `Left_to_Center` |
| 偏右 | 对称：`Center_to_Right` / `Right_to_Center` |
| 快切中↔左/右（短于单片时长） | **队列播完**过渡片，不中途截断 |
| 握力 vs 方向 | **角度（方向）视频优先**；握力过小+偏角时先播方向，回中后再处理握力 |
| 进度满 | `06_Catch_Rod_Lift`；未达目标鱼数则回 2D / Good_Loop |
| 最后一条 Lift 结束 | 结算 UI；背景循环 `02_Cast_to_Waiting` |

素材目录：`assets/www/assets/lake/video/`。

### 5.4 HUD

- Intro 隐藏；Playing 淡入  
- 底中：捕捞进度条；训练时间；暂停  
- 握力二态点（FG/FS）；**无左右边缘条**（偏角提示改由 2D 边缘洗光承担）  


---

## 6. 暂停与退出

### 6.1 仅主动暂停

- 右上 Pause → 右侧抽屉 UI（Resume training / Confirm exit）  
- Resume → **姿态强制复位到开局投入基准**（见 §2.2）后回 Playing  
- **Confirm exit → 不写 `records`、不增加 `today.setsDone`、不更新成绩向统计**（`playStats` 也不加）

### 6.2 被动暂停

**本版不做。**

---

## 7. 本局采集 → 结果页指标映射

结果页三 Tab 共 9 个％（与现有 `metrics` / `values[3][3]` 对齐）。  
本局在 Playing（含 CatchFlash）以固定速率（如 10–20Hz）累加统计量，结束时归一成 0–100 整数。

### 7.1 原始累计量（会话内存，不落库细节也可）

| 累计量 | 含义 |
| --- | --- |
| `frames` | 有效计分帧数 |
| `armOkFrames` | `Arm==AG` 帧数 |
| `forceOkFrames` | `Force==FG` 帧数 |
| `bothOkFrames` | FG 且 AG |
| `gyroEnergy` | Σ `(|gx|+|gy|+|gz|)·dt` 或 Σ ω²·dt |
| `stableFrames` | `|ω| < ω_stable` 的帧（建议 `ω_stable ≈ 0.35 rad/s`） |
| `pitchBandFrames` | `|dPitch|` 在抬臂合理带内的帧（建议 **8°–50°**，老人抬臂） |
| `fingerPeak[5]` | 各指本局最大 `forces[i]` |
| `fingerAboveMinFrames[5]` | 各指 ≥ 当前难度 `F_min` 的帧数 |
| `caught` / `fishTarget` / `durationSec` | 玩法结果 |

### 7.2 映射到结果页九宫格

**Tab0 Arm control**

| UI 文案 | 计算公式（％） |
| --- | --- |
| Direction accuracy | `100 * armOkFrames / frames` |
| Arm lift target rate | `100 * pitchBandFrames / frames` |
| Movement stability rate | `100 * stableFrames / frames` |

**Tab1 Grip control**

| UI 文案 | 计算公式（％） |
| --- | --- |
| Grip force target rate | `100 * forceOkFrames / frames` |
| Grip force stability | 取消过大后首版与 target rate 同口径：`100 * forceOkFrames / frames` |
| Timely release rate | 首版暂用 `100 * bothOkFrames / frames` 占位，标注 *proxy* |

**Tab2 Coordination**

| UI 文案 | 计算公式（％） |
| --- | --- |
| On-time movement rate | `100 * bothOkFrames / frames`（双手眼协调：力+向同时对） |
| Correct sequence rate | `100 * caught / fishTarget`（本局目标完成度） |
| Grip force target rate | 同 Tab1 的 Grip force target rate（与现有文案重复，数值可相同） |

Analysis / Next focus：规则模板，例如：

- Direction < 60 → “Watch the rod angle; keep within the center zone.”  
- Grip target < 60 → “Squeeze a bit firmer with more fingers.”  
- Stability < 60 → “Hold steadier; reduce shaking.”  

### 7.3 写入 `state.records`

仅在 **正常进入 Result 并点 Done（或结果页自动确认）** 时写入：

```ts
records[todayIso] = {
  status: "complete",
  values: [
    [dirAcc, armLift, moveStab],      // Arm
    [gripTarget, gripStab, timelyRel], // Grip
    [onTime, correctSeq, gripTarget], // Coordination
  ],
  progress: Math.round(100 * caught / fishTarget),
  gameId: "lake",
  load, difficulty,
  completedAt: ISO,
  // 可选扩展（便于以后曲线）：caught, durationSec, fingerPeak
}
```

同时：`today.setsDone++`（封顶 plan.sets）、`playStats.lake` 累加 minutes/sessions。

**Confirm exit / 中途杀死进程：不写上述任何项。**

首页 Today’s results：有 complete 且 `values` 非空时展示 `metricCards(values)`。

---

## 8. 数据流

```
GripBleManager → JS Bridge（建议 20Hz 推 forces + gyro + tMs）
  → Lakeside runtime：姿态积分 / Top-K 握力 / P / UI
  → Result 映射 → records
```

未连接设备：禁止进入 Playing，引导 Device 页。

---

## 9. 仍不清楚 / 实现时可调（不挡开工）

这些**不必再开会**也能先做，联调时改常量即可：

1. **左右轴符号**：实机偏左到底是 `+dRoll` 还是 `-` → 加「Swap left/right」开关。  
2. **积分用哪根陀螺轴当「左右」**：当前 **`gy→roll`（Y 轴）**；持杆/安装不同可改成 `gx/gz`。  
3. **Timely release**：首版用 proxy；若你要「松手瞬间」判定，需再定松手阈值与时间窗。  
4. **呼吸缩放**：FG+AG 时做不做 → 默认做、幅度很小，可关。  
5. **演示模式**：无 BLE 时是否允许滑条假数据 → 默认不允许。

若你对以上 1–5 没有强偏好，**按本文默认实现**。

---

## 10. 下一步实现顺序

1. 素材入库 + FG/FS/AL/AG/AR/GE 映射  
2. Bridge 推送五指+陀螺  
3. Playing：进度 8s、抖动/呼吸、主动暂停  
4. Result 映射九指标 + 写入 `records`  

本文 **v2 视为可开工冻结稿**；若还要改数字，直接改 §3 / §7 表格即可。
