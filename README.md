# ReBeatMobile

基于 **GripRehab 握力康复球** 的 Android 康复训练原型：WebView 承载正式 UI，真实 BLE 连接设备；当前可玩的主游戏是 **Lakeside Fishing（湖边钓鱼）**——握力 + IMU 扭转驱动第一人称实时 2D 画面。

仓库：<https://github.com/conclean/ReBeatMobile>

---

## 项目简介

| 模块 | 说明 |
| --- | --- |
| 训练 App | 计划 / 提醒 / 游戏库 / 结果页等康复流程 UI（`assets/www`） |
| Lakeside Fishing | Intro/Catch 仍用视频；**Playing** 为实时 Canvas2D；左右 lean 看 IMU（默认 **Y 轴 `gy`**），握力 Top-K 判 FG/FS |
| 设备连接 | 扫描并连接广播名 `GripRehab` 的 BLE 设备 |
| Data collect | 50Hz 五指力度 + IMU 落盘（`meta.json` + `samples.csv`），可分享到 Colab |

设计与联调文档见 [`docs/`](docs/)：

- [`docs/LAKESIDE-FISHING-DESIGN.md`](docs/LAKESIDE-FISHING-DESIGN.md) — 玩法 / 状态机 / 姿态容差  
- [`docs/BLE-READING-NOTES.md`](docs/BLE-READING-NOTES.md) — BLE 协议与指序  
- [`docs/DATA-MODEL.md`](docs/DATA-MODEL.md) — 前端数据模型  
- [`docs/ML-SCORING-DESIGN.md`](docs/ML-SCORING-DESIGN.md) 等 — 采集与评分实验（旁路，不替换游戏九指标）

---

## 环境要求

- **Android Studio**（建议较新稳定版，带 JDK 11+）
- **真机** Android **API 29+**，支持 **Bluetooth LE**
- GripRehab 握力球（正式训练 / 实时钓鱼 / 采集需要）
- 可选：浏览器打开 `app/src/main/assets/www/index.html` 仅预览 UI（无真实 BLE）

---

## 安装与编译

1. 克隆仓库：

```bash
git clone https://github.com/conclean/ReBeatMobile.git
cd ReBeatMobile
```

2. 用 Android Studio 打开工程根目录（含 `settings.gradle.kts`）。
3. 等待 Gradle 同步完成。
4. 用 USB 连接真机，开启开发者选项与 USB 调试；允许蓝牙相关权限。
5. Run → 安装到设备（`applicationId`：`com.app.rebeatmobile`）。

命令行（可选）：

```bash
./gradlew :app:assembleDebug
# Windows: gradlew.bat :app:assembleDebug
```

APK 一般在 `app/build/outputs/apk/debug/`。

---

## 使用说明

### 1. 连接设备

1. 打开 App → **Device**。
2. 点连接 / 搜索，选择附近的 **GripRehab**。
3. Android 12+ 需授权蓝牙；更旧系统可能还需位置权限（扫描 BLE）。
4. 连接成功后可在 Device 页查看电量等状态。

### 2. Lakeside Fishing

1. **Game library** → Lakeside Fishing → 按流程设置休息、负荷、难度。
2. **Confirm and start** 进入横屏训练：
   - Intro 三段视频结束后锁定「投入」姿态为 0°；
   - Playing：居中 + 握力达标进度上涨；偏出容差进度冻结；
   - 钓到一条后播抬竿视频，**未达目标时会按当前姿态重新校准 0°**；
   - 完成目标后出结算并写入当日 `records`。
3. 难度 lean 外圈（约）：Easy ±40° / Medium ±30° / Hard ±20°（见设计文档）。
4. 暂停在左上角；右上角为抓鱼进度（彩鱼 / 白鱼图标）。

> 无设备时浏览器可浏览流程页面；真机实时传感需已连接 GripRehab。

### 3. Data collect（数据采集）

1. 先连接设备 → 进入 **Data collect**。
2. 预览五指力度条（小指→无名→中指→食指→拇指）。
3. 可选 **Tare** 归零后 **Start** 录制；Stop 后会话保存在手机，可 Share / Share all。

---

## 目录速览

```
ReBeatMobile/
├── app/src/main/
│   ├── java/.../          # BLE、JS Bridge、MainActivity、采集落盘
│   └── assets/www/        # 正式 HTML/CSS/JS（含 lake.js / lake-view-2d.js）
├── docs/                  # 设计与联调文档
├── notebooks/             # 采集数据训练 notebook（可选）
└── README.md
```

---

## 许可与说明

本仓库为康复训练 **原型 / 研究用途**。演示数据与临床结论无关；正式医疗用途请另行合规评估。
