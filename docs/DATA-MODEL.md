# Rebeat 前端数据模型（空初始态）

> 对应 `assets/www/src/data.js` + `app.js` 持久化 `state`。  
> 版本：`rebeat-app-v2`（清空旧演示假数据）。

---

## 1. 总览

| 层级 | 存放 | 持久化 |
| --- | --- | --- |
| 用户设置 | `state.plan / goals / reminder` | localStorage |
| 社交轻状态 | `state.likes / saved` | localStorage |
| 训练结果 | `state.records` | localStorage |
| 今日组数 | `state.today` | localStorage |
| 游戏游玩统计 | `state.playStats` | localStorage |
| 设备连接 | `state.connected` + 原生电量 | connected 持久化；电量由 BLE 推送 |
| 目录型常量 | `Rebeat.games / metrics` | 不持久化（写在 data.js） |
| 本次训练配置 | `config`（rest/vibration/load/difficulty） | 仅内存，刷新回默认 |

---

## 2. 结构定义

### 2.1 `state`（可持久化）

```ts
type AppState = {
  version: 2;

  plan: {
    start: string;       // YYYY-MM-DD
    end: string;
    days: number[];      // 0=Mon … 6=Sun
    sessions: number;    // 1–5，每日场次
    sets: number;        // 每场组数，1–8（下拉）
  };

  goals: {
    volume: number;      // 阶段目标组数，1–8（下拉）
    difficulty: "Easy" | "Moderate" | "Hard";
  };

  reminder: {
    on: boolean;
    time: string;        // HH:MM
  };

  likes: Record<GameId, boolean>;
  saved: Record<GameId, boolean>;

  connected: boolean;    // 握力器是否已连接（原生 BLE 为准）

  /** 按日训练结果；初始 {} */
  records: Record<ISODate, TrainingRecord>;

  /** 今日进度（相对 plan.sets） */
  today: {
    setsDone: number;    // 初始 0
  };

  /** 各游戏累计；初始 {} */
  playStats: Record<GameId, {
    minutes: number;
    sessions: number;
  }>;
};
```

### 2.2 `TrainingRecord`

```ts
type TrainingRecord = {
  status: "complete" | "error" | "empty"; // empty 不落库，仅查询缺省
  /** 3 组 × 3 指标；尚未有分析时可为 null */
  values: number[][] | null;
  /** 0–100，当日/当次概览进度 */
  progress: number;
  gameId?: GameId;
  load?: "Light" | "Moderate" | "Extra";
  difficulty?: "Easy" | "Medium" | "Hard";
  completedAt?: string;  // ISO datetime
  completed?: boolean;   // 兼容「有完成标记但详情加载失败」
};
```

指标维度固定为 `Rebeat.metrics`（顺序与 `values[i]` 对齐）：

| i | 分组 | 三个 label |
| --- | --- | --- |
| 0 | Arm control | Direction accuracy, Arm lift target rate, Movement stability rate |
| 1 | Grip control | Grip force target rate, Grip force stability, Timely release rate |
| 2 | Coordination | On-time movement rate, Correct sequence rate, Grip force target rate |

### 2.3 `Game`（目录常量）

```ts
type Game = {
  id: "lake" | "kitchen" | "garden" | "space";
  name: string;
  minutes: number;       // 标称时长（展示用）
  rating: string;
  category: string[];
  cover: string;
  hero: string;
  enabled: boolean;      // 仅 lake=true 可进训练流
};
```

### 2.4 本次训练 `config`（会话内存）

```ts
type SessionConfig = {
  rest: "30 sec" | "60 sec" | "90 sec";
  vibration: "Off" | "Gentle" | "Standard";
  load: "Light" | "Moderate" | "Extra";   // → fish/actions: 4/8/12
  difficulty: "Easy" | "Medium" | "Hard";
};
```

---

## 3. 初始状态（空）

| 字段 | 初值 | 说明 |
| --- | --- | --- |
| `records` | `{}` | 无任何历史 |
| `today.setsDone` | `0` | 首页组数 0 / plan.sets |
| `playStats` | `{}` | Recently played 为空 |
| `likes` / `saved` | `{}` | |
| `connected` | `false` | 需用户去 Device 连接 |
| `reminder.on` | `false` | 不默认打扰 |
| `plan` / `goals` | 有默认骨架 | 可编辑；不是临床处方 |

`plan.start/end` 默认落在「今天起约一个月」，避免演示里写死的 2026-10 假区间。

---

## 4. 空状态 UI 规则

| 界面 | 无数据时 |
| --- | --- |
| Home · Today’s results | **不展示**指标卡 / See all / AI；仅一句空提示 |
| Home · Today’s plan | 显示 `0 / sets`，Continue training 仍可用 |
| Results | 月进度 `—`；日历无实心点；选中日 “No training data” |
| Results · AI 入口 | 无任何 complete 记录时 **隐藏** |
| Library · Recently played | 无游玩统计时显示空提示，不列假分钟数 |
| Game detail · Start training | `enabled=false` → 英文 toast：`Not available yet.` |
| 训练路由 `#setup`…`#training` | 非 `lake` 强制拦回详情页 |

有至少一条 `status==='complete'` 的 `records` 后：首页恢复 Today’s results 的 See all；若今日有 complete 则展示指标（`values` 非空）或「Session completed」摘要。

---

## 5. 游戏启用策略（当前）

| id | 名称 | Start training |
| --- | --- | --- |
| `lake` | Lakeside Fishing | ✅ Enter 进详情，可 Start training |
| `kitchen` | Rhythm Kitchen | ❌ Enter / 详情均拦截，toast `Not available yet.` |
| `garden` | Garden Moments | ❌ 同上 |
| `space` | Star Collector | ❌ 同上 |

未启用游戏不进入详情页；封面仍展示在 Library / Recently played。

---

## 6. 辅助函数（`data.js`）

| 函数 | 作用 |
| --- | --- |
| `todayIso()` | 本地今天 YYYY-MM-DD |
| `result(records, date)` | 取日记录，缺省 `{status:'empty'}` |
| `monthProgress(records, y, m)` | 当月 complete 的 progress 均值；无则 `null` |
| `hasAnyComplete(records)` | 是否已有任意完成记录 |
| `isGameEnabled(id)` | 是否允许开训 |
| `targets(load)` | Light/Moderate/Extra → `{fish, stages}` |
| `validPlan(plan)` | 计划校验，返回错误文案或 `''` |

---

## 7. 与 BLE / 原生的边界

- 本模型**不存**五指 raw / IMU 帧；那部分见 `docs/BLE-READING-NOTES.md`。  
- `connected` 与电量由 WebView Bridge 同步；训练游戏日后可将一局结束后的分析结果写入 `state.records[date]`。
