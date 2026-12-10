# @sparkelf/dsh-system-patrol

[English](README.md) | 中文

系统巡检：让**记忆守护会话**始终用着可用模型。当守护会话的模型不可用或请求持续失败时，巡检故障切换到可用模型，让个人记忆处理无需人工重开会话即可恢复。

## 使用本包

把 bundle patch（`cordis.patch.yml`）挂进同时挂载 `@sparkelf/dsh-knowledge-base`（守护会话的 owner）的 profile。巡检经 knowledge-base 公开 seam `memoryGuardianSessions` 读取守护身份；绝不读守护私有状态文件。

```yaml
- id: system-patrol
  name: '@sparkelf/dsh-system-patrol'
  config:
    enabled: true
    intervalMs: 60000
    failureThreshold: 3
    fallbackModels: []
```

| 字段 | 默认 | 含义 |
|---|---|---|
| `enabled` | `true` | 巡检是否运行。 |
| `intervalMs` | `60000` | 目录周期复查间隔。 |
| `failureThreshold` | `3` | 触发事件驱动故障切换前的连续守护请求失败次数。 |
| `fallbackModels` | `[]` | 优先故障切换路由 `{provider, model}`，按序尝试，先于目录扫描。 |

## 理解实现

两个触发器共用一条故障切换路径：

- **事件**：守护会话的 `assistant/attempt` 会话事件记录失败的模型请求（成功则落定 `assistant/message`）。连续失败达 `failureThreshold` 次后巡检切换模型；一次成功重置计数。`model/selection` 事件让巡检持续掌握守护会话当前模型。
- **周期**：定时器用 `llm.isModelInCatalog` 复查每个守护会话的模型，捕捉守护空闲期间消失的模型。

切换走 `sessionController.selectModel`，与模型选择器同一条持久路径。与其他 `session/event` 监听器一样，巡检只在发布窗口内调度；探测与切换在窗口外的定时器上运行。

服务按可选查找（`memoryGuardianSessions`、`sessionController`、`llm`、`agentDefaultModel`）；守护 seam、控制器或 LLM registry 缺席时，巡检记录一次日志并保持不活跃。

## 模型体验

巡检不新增任何面向模型的工具、提示词或会话事件。它唯一的模型可见效果是故障切换时 `selectModel` 记录的 `model/selection`，与模型选择器写的是同一事件。

## 已知限制与后续工作

- 故障切换目标是**目录中可用**的模型；已列出但运行时持续报错的提供方由重复失败触发器处理，不做实时提供方健康探测。
- 守护会话的初始参考模型是 `agentDefaultModel.currentSelection()`，直到观察到 `model/selection` 事件；在不同模型上创建的守护会话，只有在其首次记录选择后才被准确跟踪。
- 一个部署级巡检看守所有用户的守护会话；按守护会话的策略留待后续。
