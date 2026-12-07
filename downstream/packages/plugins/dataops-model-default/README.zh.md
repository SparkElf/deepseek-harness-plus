# @sparkelf/dsh-dataops-model-default

[English](README.md) | 中文

把顶层 Session 的模型选择保持为组合默认，使下一个新 Session 打开在用户上次挑选的模型上。

## 它闭合的缺口

Session 的模型是 durable event：`model/selection`。新会话面上的选择器不读该事件——它读 `agentDefaultModel.currentSelection()`，即 `agent-default-model` profile 条目（`provider` / `model` / `reasoningEffort`）。两份文档只在有东西写入该条目时才相遇。

交付的 `session-controller` 确实把显式 `selectModel` 调用转发给 `agentDefaultModel.saveSelection()`，该写入经 `configEditor` 进入 profile patch。这条路径在两种情况下静默失效，且对用户看起来一样（「选择器不生效」）：

- 组合未挂载 `configEditor`（无 `profileContext` 时 base bundle 同时禁用 `config-editor` 与 `settings`），于是 `saveSelection()` 不写就返回；或
- `agent-default-model` 的组合值被另一 patch 层遮蔽，于是 `configEditor.edit()` 拒绝写入。

本插件监听 durable event，而非某个 RPC 入口。**顶层** Session 上每次 `model/selection` 追加都调度一次同三元组的 profile 写入；header 携带 `parentSession` 的 Session（subagent 或 fork 子）被忽略，因此委托工作绝不改写用户默认。

## 行为

| 情况 | 结果 |
|---|---|
| 用户在任意顶层 Session 挑选模型 | 1 秒静默窗后，`provider` / `model` / `reasoningEffort` 写入 `agent-default-model` |
| 连续挑选（先模型后 effort，或快速切换） | 一次写入，最后选择胜出 |
| 选择已等于当前默认 | 不写（controller 自己的 save 通常已先到） |
| Subagent / fork 子会话 | 忽略 |
| `agentDefaultModel.saveSelection()` 未改变默认 | 回退到 `settings.update('agent-default-model', …)`，同一另一条被接受路径 |
| 完全没有配置编辑器 | 每个不同选择一条警告；Session 继续工作 |
| 插件 disposal | 移除监听器与待定计时器 |

写入落在活动 profile 的 `cordis.patch.yml` 的 `agent-default-model` 行：

```yaml
- id: agent-default-model
  config:
    provider: dashscope
    model: deepseek-v4.1-flash-1017
    reasoningEffort: max
```

因为该文件是 profile 自己的 patch（不是命令行 overlay），后续启动保留它：DataOps profile seed 只填补缺失默认，不动既有值。

## 挂载

本包是自挂载 bundle：`dsh.bundle.patch` 指向 `cordis.patch.yml`，后者插入条目。

```yaml
- insert:
    - id: dataops-model-default
      name: '@sparkelf/dsh-dataops-model-default'
```

在 DataOps 工作区镜像中，经构建的 extra-plugins 通道交付 tarball：

```bash
node dataops/infra/docker-workspace/build-and-verify.mjs \
  --extra-plugins /root/projects/extra-plugins-out/model-default
```

`assemble-registry-profile.mjs` 把包加入 profile `dependencies` 与 `dsh.profile.bundles`；上面的 bundle patch 完成挂载，因此无需手写 profile 行。

## 手工验证

1. 重启受管 DSH（`dataops-dsh-service stop`，然后 `ensure`）使插件挂载。
2. 检查组合条目（`--dump-config | grep -A2 'id: dataops-model-default'`），并在一次挑选后检查 DSH 日志行 `dataops-model-default: default model is now …`。
3. 在新 Session 挑选另一模型并发送一条消息。
4. 读 profile patch 的 `agent-default-model` 行——它必须命名挑选的三元组。
5. 打开第二个新 Session：选择器必须显示挑选的模型；刷新页面再检查。
6. 确认 subagent 轮次不改变该行。

## 失败容纳

所有写入从事件监听器fire-and-forget（监听器本身只调度，绝不写：`session/event` 运行在追加 Session 的发布窗内，嵌套追加会抛错）。失败写入每个不同选择记录一次，绝不阻塞下一次。
