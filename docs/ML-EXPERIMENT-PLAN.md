# ReBeat 健康人能力谱 · 实验计划（4 人简化版）

> 状态：**现行版**（4 被试 × 每人约 30 分钟 × 每段 30 秒）  
> Colab：[`notebooks/rebeat_collect_train_v2.ipynb`](../notebooks/rebeat_collect_train_v2.ipynb)  
> 设计背景：[`ML-SCORING-DESIGN.md`](./ML-SCORING-DESIGN.md)  
> 采集实现：[`ML-DATA-COLLECTION-PLAN.md`](./ML-DATA-COLLECTION-PLAN.md)

---

## 1. 资源约束与结论

| 约束 | 取值 |
| --- | --- |
| 可采被试 | **4 人** |
| 每人总时长 | **约 30 分钟**（含疲劳动作与间隙） |
| 单段录音 | **30 秒** |
| 方法 | **精简特征 + Ridge / 浅模型**；**Leave-One-Subject-Out（LOSO）** |

**结论**：继续用「特征工程 + 浅回归」，**不要**上 1D CNN / 深模型。  
实验只保留 **3 个 protocol**（baseline / fatigue_mid / exhaustion），暂不做 recovery 主流程。

理论录音上限：1800÷30 = 60 段/人；含疲劳与操作后，目标 **每人约 30 段有效**，四人合计 **~120 段**。

---

## 2. 实验目标（本阶段）

用完整 **50Hz** 的 FSR（五指含拇指 f4）+ IMU，回归 **`labelScore`（0–100）**。

必须回答：

1. Gate A：三档疲劳下特征是否可分  
2. Gate B：LOSO 下 MAE 是否稳定 **低于「永远猜均值」**  
3. 五指 + IMU 是否比旧「忽略 f4」设定更稳（拇指电路已修复）  

**不做**：病人数据、替换游戏九指标、CNN 主模型。

---

## 3. 硬件约定

| 通道 | 手指 | 训练 |
| --- | --- | --- |
| f0–f3 | 小指→无名→中→食 | 使用 |
| f4 | 拇指 | 使用（电路已修复；旧数据若 `channelsUnreliable` 含 f4 仍可掩码） |
| IMU | 6 轴 | 使用 |

每次：**连接 → Tare → Start**。App Duration 选 **30**。

---

## 4. 样本量目标（4 人）

| 项目 | 目标 |
| --- | --- |
| 被试 | **A01–A04（恰好 4）** |
| 每人有效段 | **≈ 30**（baseline / mid / exhaustion 各 ≈ 10） |
| 总会话 | **≈ 120** |
| 验证 | **LOSO：每次留 1 人，共 4 折** |

不足 2 个被试：Notebook 只做诊断，不报正式 LOSO。  
仅 1 人冒烟：只检查流水线与标签，**不宣称为模型成功**。

---

## 5. 单段动作（30 秒，口令固定）

```
0–2 s    放松、准备
2–6 s    发力到目标（约主观 40–60% 最大，或按 MVC 约定）
6–22 s   尽量维持
22–30 s  放松至结束
```

三段 protocol **动作完全相同**，只改变疲劳状态与 `labelScore`。

### Protocol 与 labelScore

| protocol | 含义 | labelScore | 禁止 |
| --- | --- | --- | --- |
| `baseline` | 未疲劳 | **80–100** | 低分 |
| `fatigue_mid` | 中疲劳后立刻测 | **45–70** | 标 100 |
| `exhaustion` | 力竭后立刻测 | **15–40** | 标 ≥80 |
| `free` | 调试 | 训练丢弃 | 当正式样本 |

同档内可微调分数（如 85/90/95），体现试次差异；**档间不要交叉**。

---

## 6. 每人 30 分钟日程（贴采集台）

| 时间 | 内容 | 录音 |
| --- | --- | --- |
| 0–2 min | 说明 + 连接 + Tare；可选全力 2–3 s 估 **MVC ref**（同人同手固定） | 可选 free |
| 2–8 min | **baseline × 10**（段间休息 10–15 s） | 10 × 30 s |
| 8–14 min | 疲劳动作（重复握放/持续握，不强调保存）至自觉「明显变沉」 | 少录或不录 |
| 14–20 min | **fatigue_mid × 10**（保持疲劳，段间短休） | 10 × 30 s |
| 20–24 min | 继续至力竭（峰值掉很多 / 维持失败） | 不录或极少 |
| 24–30 min | **exhaustion × 10**（**立刻**录，勿久歇） | 10 × 30 s |

一手做完即可；若做双手：各用约 30 分钟或缩段数，`hand` / MVC 分开。

**口令摘要**

```
ID → 手 → protocol → Ability 分拖对 → MVC(可选) → Tare → Duration=30 → Start
30s：准备→发力→维持→放松
baseline 高 / mid 中 / exhaustion 低
结束 Share all → Colab train_v2
```

---

## 7. App 检查清单

- [ ] Subject `A01`…`A04` 前后一致  
- [ ] Duration = **30**  
- [ ] Protocol 与 Ability 区间一致（勿默认 80 糊弄）  
- [ ] 力竭段开录前不要休息太久  
- [ ] 当天 **Share all** → `rebeat_collect_all_*.zip`  

补标：改各段 `meta.json` 的 `labelScore` 即可，波形不用重录。

---

## 8. 分析（Colab v2）

Notebook：[`rebeat_collect_train_v2.ipynb`](../notebooks/rebeat_collect_train_v2.ipynb)

| 项 | 设定 |
| --- | --- |
| 特征 | **约 12 维核心特征**（见下） |
| 主模型（正式 CV） | **StandardScaler + Ridge**（4 人小样本优先） |
| 对照 | 浅 HistGradientBoosting / RF（可选） |
| 验证 | **LOSO**（`GroupKFold(n_splits=n_subjects)`） |
| 门槛 | 被试 ≥ 2 且有效段 ≥ 40 → 跑 LOSO；否则 diagnose_only |

### 核心特征

- Grip：`grip_peak`, `grip_peak_rel_mvc`, `grip_mean_rel_mvc`, `grip_hold_cv`, `grip_hold_slope`, `grip_hold_frac`, `t_peak_s`, `share_entropy`, `share_max`  
- Arm/Coord：`gyro_energy_mean`, `stable_frac`, `gyro_during_rise`, `both_ok_proxy`  

拇指 f4 已纳入；不做「每指 peak/mean/cv 全展开」（仍用汇总 grip 特征为主）。

---

## 9. 成功门控

### Gate A（传感 + 标签）

- 同人 `grip_peak`：baseline 中位数 **>** exhaustion  
- exhaustion 上抖动/不稳变差（`gyro_energy_mean`↑ 或 `stable_frac`↓）方向合理  
- 无大量 `WARN`（如 exhaustion∧label≥80）  

### Gate B（4 人可学习）

- **LOSO MAE < 均值基线 MAE**（明显一截，不是小数点误差）  
- 预测非常数；重要性不全 0；Top 特征在 Grip/Coord  

### Gate C（更后）

- 病人校准、App 内推理、替换正式分 —— 本资源阶段不承诺  

---

## 10. 日程（示例）

| 时间 | 任务 |
| --- | --- |
| Day 1 | 修历史标签；A01 按本表采满 ~30 段；跑 Gate A |
| Day 2–3 | A02、A03 同流程 |
| Day 4 | A04；四人 **Share all** 合并；跑 v2 **LOSO** |
| Day 5 | 修标签/坏段；重跑；写一页结果（箱线图 + LOSO 表） |

---

## 11. 交付物

- 四人原始总包（或分人 zip）  
- `rebeat_feature_table_v2.csv`、`rebeat_ability_model_v2.joblib`（Gate B 后）  
- 简报：Gate A 图 + LOSO MAE vs 均值基线 + Top 特征 + 五指（含拇指）可用性说明  
