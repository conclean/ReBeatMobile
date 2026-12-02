# 数据收集页开发计划

> 状态：**Phase 1–3 已落地（可内测）**；Phase 4 游戏旁路录制仍可选后置。  
> 算法背景见 [`ML-SCORING-DESIGN.md`](./ML-SCORING-DESIGN.md)。  
> 入口：`#device` Battery 卡片内 **Data collect** → `#collect`。

---

## 1. 目标与范围

### 1.1 要做

- 在设备相关页的 **Battery 电量卡片/电量区块** 增加入口，进入临时数据收集流程
- 新增隐藏/研究用路由 `#collect`（及必要的子状态页）
- Native 侧完整 **50Hz 录制**（保留 BLE 帧内 4 个 sample），导出可训练文件
- 采集页支持：被试/协议/标签 meta + 开始/停止 + 列表与导出

### 1.2 明确不做（本期）

- 不替换 `lake.js` 正式九指标评分
- 不上 TFLite / 不在 App 内训练模型
- 不做云端上传（先本地文件分享/导出）
- 不把采集入口放进训练游戏主路径或底栏常驻 Tab

---

## 2. 入口 UI 方案

### 2.1 放置位置（与现网结构对齐）

当前电量相关 UI：

| 路由 | 实现 | 电量 UI |
| --- | --- | --- |
| `#device` | `device()` → `batteryCard()` | Device 主页左侧 Battery 卡片（`device-grid`） |
| `#connected` | `connection('connected')` | 连接成功页 `connection-batt` 电量块 |

**建议主入口：**`#device` **的 Battery 卡片。**

用户描述「设备连接页的电量 UI 块」与 `#device` 上 `batteryCard()` 最吻合；该页是设备常驻入口，连接后也会回来看电量。

可选增强（评审可勾选）：

- [x] 仅 `#device` Battery 卡片内加按钮（**默认推荐**）
- [ ] `#connected` 电量块下方再加一个同样入口（连上后少点一次返回）

### 2.2 按钮行为

- 文案建议：`Data collect` / `采集`（中英跟现网语气统一，评审定）
- **已连接**：`navigate('collect')`
- **未连接**：toast「先连接握力器」并保持在 device / 或引导 Connect（与开训前检查一致）
- 样式：放在 Battery 卡片内部底部或卡片下方紧贴，避免打乱现有 `device-grid` 两列大按钮布局；不要做成第三块等高大按钮抢主操作

线框意图：

```
┌─────────────┐  ┌──────────────────┐
│ Battery     │  │ Connect /        │
│ 87%         │  │ Disconnect       │
│ ████░░      │  │                  │
│ 4120 mV     │  │                  │
│ [Collect]   │  │                  │
└─────────────┘  └──────────────────┘
```

### 2.3 可见性

本期按「研发采集」处理，二选一（评审拍板）：

| 方案 | 说明 |
| --- | --- |
| A. 始终显示 | 实现最快；正式用户也能进（需接受） |
| B. 仅 Native Debug / 开关 | 如 `BuildConfig.DEBUG` 注入 JS，或长按电量卡片 5 次解锁 |

推荐评审默认：**先 A 便于你们内测采集，上架前再改为 B。**

---

## 3. 页面与路由

### 3.1 新增路由

| Hash | 页面 | 说明 |
| --- | --- | --- |
| `#collect` | 采集首页 | 填 meta、Tare、开始/停止、最近会话列表 |
| `#collect-run`（可选） | 录制中 | 大倒计时/时长、实时力条；也可用 `#collect` 内状态机省掉 |

更新文档：`assets/www/ROUTES.md`。

返回：回 `#device`。中途断连：停止录制并提示，回 device 流程。

### 3.2 采集页最小信息架构

1. **Meta**
   - `subjectId`（必填）
   - `hand`：L / R
   - `protocol`：`baseline` | `fatigue_mid` | `exhaustion` | `recovery` | `free`
   - `labelScore`：0–100 滑条（能力谱位置，可选但强烈建议）
   - `notes`：短文本
   - `mvcRef`（可选）：该被试 MVC，用于后续相对力特征
2. **设备动作**
   - Tare（调现有 `RebeatNative.tare`）
   - 显示连接/电量摘要（只读）
3. **录制**
   - Start / Stop；可选固定时长（如 5s / 10s）或手动停
   - 录制中展示简易 5 指力条 + 时长（确认信号在流）
4. **会话列表**
   - 本机已保存条目：时间、protocol、时长、标签
   - 单条分享/导出；删除坏样本

---

## 4. 数据与 Native 录制

### 4.1 关键缺口（必须先修或并行做）

现状：`GripBleManager` 对每帧 `samples` 只用 `lastOrNull()`，且推 JS 约 20Hz。  
**采集落盘必须在 Native 吃满帧内 4 sample @ 板端 50Hz**，不能复用 WebView 节流后的 `sample` 事件当训练集。

### 4.2 建议新增组件

| 组件 | 职责 |
| --- | --- |
| `SessionRecorder`（Kotlin） | 开/停录；缓冲 `tMs, seq, forces[5], imu[6]`；写文件 |
| Bridge API 扩展 | `startRecording(metaJson)` / `stopRecording()` / `listRecordings()` / `shareRecording(id)` / `deleteRecording(id)` |
| 存储 | App 私有目录如 `files/collect/`；每会话一目录或一对文件 |

### 4.3 导出格式（草案）

每会话：

```
collect/
  2026-03-25T12-01-03_subjectA_exhaustion/
    meta.json
    samples.csv
```

`meta.json` 示例字段：

```json
{
  "schemaVersion": 1,
  "subjectId": "A01",
  "hand": "R",
  "protocol": "exhaustion",
  "labelScore": 25,
  "mvcRef": 0.82,
  "notes": "",
  "fsHz": 50,
  "channels": ["f0","f1","f2","f3","f4","ax","ay","az","gx","gy","gz"],
  "startedAt": "ISO-8601",
  "endedAt": "ISO-8601",
  "sampleCount": 500,
  "device": "GripRehab",
  "appVersion": "…"
}
```

`samples.csv`：`tMs,seq,f0,f1,f2,f3,f4,ax,ay,az,gx,gy,gz`

导出方式：Android `FileProvider` + 系统分享（邮件/网盘/到电脑），本期不上传服务器。

---

## 5. 分阶段开发计划

### Phase 0 — 评审锁定（无代码）

- [ ] 确认入口只做 `#device` Battery，还是连 `#connected` 一起做
- [ ] 确认入口可见性 A/B
- [ ] 确认 meta 字段与 protocol 枚举
- [ ] 确认导出 CSV+JSON 方案

### Phase 1 — 入口 + 空壳页（前端）

- [ ] `batteryCard()`（及可选 connected 页）增加 Collect 按钮
- [ ] 新增 `#collect` 路由与 `collect()` 视图：表单 + 未接录制的占位
- [ ] 更新 `ROUTES.md`
- [ ] 未连接拦截与返回 `#device`

**验收**：点电量区按钮能进收集页；未连接有提示；不影响原 Connect/Disconnect。

### Phase 2 — Native 完整采样录制

- [ ] 录制路径消费全部 `GripFrame.samples`（不改游戏逻辑也可：录制旁路单独写）
- [ ] `SessionRecorder` 落盘 CSV + meta
- [ ] Bridge：start/stop/list/share/delete
- [ ] 采集页 Start/Stop 接真实录制；断连自动 stop

**验收**：录 10s 文件约 ~500 行（50Hz）；抽查四指/IMU 非常量；分享能发到电脑。

### Phase 3 — 采集体验打磨

- [ ] 固定时长模式、倒计时、Tare 引导
- [ ] 录制中 5 路力简易可视化（可用现有 JS sample 流，仅预览）
- [ ] 会话列表、删除、坏样本标记
- [ ] 模拟器/非 Native：可 mock 写空文件或禁用 Start 并说明

**验收**：按 `ML-SCORING-DESIGN.md` 协议能独立完成一人「基线→疲劳→力竭」全套导出。

### Phase 4 —（可选，本期可后置）游戏旁路录制

- [ ] lake 会话进行时可选旁路写同一 `SessionRecorder`
- [ ] 结束时把规则九指标写入 meta 作弱标签

**验收**：正常玩一局多一份时序文件，不影响游戏帧率可感体验。

### Phase 5 —（后续文档范围，不在本次 UI 任务）

- 离线特征提取脚本 + Boosting 训练
- App 内推理与「模型分 vs 规则分」对比页

---

## 6. 主要改动文件（预估）

| 区域 | 文件 |
| --- | --- |
| 入口 / 路由 / 页 | `assets/www/src/app.js`, `styles.css`, `ROUTES.md` |
| Bridge | `bridge/RebeatJsBridge.kt`, `MainActivity.kt` |
| BLE / 录制 | `ble/GripBleManager.kt`（旁路钩子）, 新建 `collect/SessionRecorder.kt` 等 |
| 文档 | 本文件、`ML-SCORING-DESIGN.md`；必要时补 `DATA-MODEL.md` 一节 |

---

## 7. 风险与依赖

| 风险 | 缓解 |
| --- | --- |
| 仍用 20Hz JS 流当训练集 | Phase 2 强制 Native 全采样落盘 |
| 录制拖垮 BLE 回调 | 异步写盘 / 先内存环形缓冲再 flush |
| 正式包误暴露采集入口 | 上架前改可见性方案 B |
| meta 与后期特征对不齐 | protocol / labelScore / mvcRef 评审时锁死 schemaVersion |

---

## 8. 建议实施顺序（评审通过后）

1. Phase 1 入口 + 空壳（你可先看交互）
2. Phase 2 录制与导出（算法可用数据的前提）
3. Phase 3 打磨
4. Phase 4 按需

---

## 9. 待你检查的决策清单

- [ ] 入口：仅 `#device` Battery 卡片 / 同时 `#connected`
- [ ] 按钮文案与是否 Debug 隐藏
- [ ] `#collect` 单页状态机 vs 独立 `#collect-run`
- [ ] protocol 枚举是否够用
- [ ] 导出目录与分享方式是否接受「仅本地分享」
- [ ] Phase 4 旁路录制是否纳入同一迭代

确认后按 Phase 1 → 2 开工即可。
