# 页面路由

入口 `index.html` 后加下列 hash。页面切换无需服务器重写。

| Hash | 页面 |
|---|---|
| `#home` | Training 首页 |
| `#plan` / `#plan-edit` | 计划查看 / 编辑（含日历弹层） |
| `#goals` / `#goals-edit` | 阶段目标查看 / 编辑 |
| `#reminder` | 提醒设置 |
| `#library` | 游戏库 |
| `#game/lake` | Lakeside Fishing |
| `#game/kitchen` | Rhythm Kitchen |
| `#game/garden` | Garden Moments |
| `#game/space` | Star Collector |
| `#setup` | 休息与震动设置 |
| `#load` | 训练量 |
| `#difficulty` | 难度 |
| `#review` | 目标确认 |
| `#training` / `#paused` | 模拟训练 / 暂停 |
| `#results` | 结果、月历、错误和空状态 |
| `#ai` | AI 建议示例 |
| `#device` | 设备主页 |
| `#collect` | 数据收集（研发：完整 50Hz FSR+IMU 落盘/导出） |
| `#search` / `#connected` | 搜索 / 连接完成 |
| `#device-error` | 未找到设备 |
| `#device-permission` | 权限提示 |
| `#device-interrupted` | 连接中断 |
| `#comments` / `#played` | 评论占位 / 游玩历史示例 |

训练配置属于本次访问状态；刷新配置页恢复默认游戏和参数。持久设置包括计划、目标、提醒、收藏、点赞和模拟连接状态。
