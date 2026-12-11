# 手动 patch：自动化任务页的「工作流广场」tab

[English](README.md) | 中文

## 它增加什么

在既有自动化任务页（`ui-schedule` 的 `TaskManagerPage`）内增加第四个 tab `工作流广场` / *Workflow plaza*。该 tab 是**模板架**：列出内建工作流定义，把一次点击变成普通 DSH Schedule。标签跟随客户端语言，因此同一 tab 在 `en` 下读作 `Workflow plaza`。

席位声明为页面的子插槽：

```
schedule.manager.tabs   kind: single   scope: root
```

贡献插件注册进去；页面把该贡献渲染为第四个 tab 的主体。两个属性重要且被刻意保留：

1. **向后兼容。** tab 按钮只在 `props.plazaAvailable?.() === true` 时追加，而该探针读取实时插槽表（`ctx.slots.entriesOfSlot("schedule.manager.tabs")`）。无人贡献时按钮绝不渲染：三个 tab，同顺序、同样式、同行为。
2. **最小。** 三个状态 tab 的 `map(...)` 不动；plaza 按钮用 `.concat(...)` *追加*到该 children 数组，搜索/列表块只包一层条件以便选中 plaza tab 时跳过。页面其他行不变。

## 为什么是手动

`ui-schedule` 作为内建 bundle 随部署所服务的运行时树交付。profile 的 patch set 够不到源码构建，且包只交付 `lib/`（无 `src/`），因此——与 `patches/manual/` 下其他条目一样——本 patch 编辑已构建的 `lib/client.js`。

## 基版本

已对照确认：

- `@deepseek-ai/dsh-client-ui-schedule@0.2.1-rc.2`（工作区镜像现交付的 rc.2 线）。锚点按内容定位而非行号，且本 patch 最初derive 自的 0.2.1-alpha.2 构建中存在同样三个锚点。

## 应用

```sh
patches/manual/apply-manual-patches.sh <profile-or-release-root>
```

或手工，从包目录：

```sh
cd <root>/node_modules/@deepseek-ai/dsh-client-ui-schedule
patch -p1 --fuzz=0 < /path/to/workflow-plaza-tab.patch
```

`apply.py` 是同一变换的脚本表达，用于 bundle 漂移到文本 patch 不再适用的情形；它按内容锚定且幂等（标记：`task-manager-plaza-body`）。两者在 rc.2 bundle 上产生逐字节一致输出。

## 镜像集成

工作区镜像在构建时、profile 标记计算之前，对**两个**被服务树应用本 patch（标记的 digest 正是使运行时重新复制模板的东西）：

```
dataops/infra/docker-workspace/workflow-plaza-patches.py
  /opt/dataops-dsh-install            -> copied to /opt/dsh-plus in the final stage
  /opt/dataops-dsh-profile-template   -> what the browser loads
```

镜像副本携带同一变换；编辑时保持它与 `apply.py` 一致。

对磁盘副本打 patch 后需重启 DSH 服务：`/plugins/??…` 聚合在启动时从 profile 树组装，因此运行中服务器下编辑的文件不是浏览器收到的（实测：打 patch 副本 + 重启 → 被服务聚合携带 `statusFilter.plaza`；不重启则继续服务旧字节）。

## 门禁

```sh
python3 gate.py <stock-client.js> <patched-client.js>
```

检查浏览器依赖的属性：原生三 tab 条原样且按序存活，追加按钮有守卫（无守卫的 `.concat([button])` 门禁失败），席位及其 `renderSlot` 主体存在，两个 locale 字典都携带标签，空态 / `CatalogFeedback` 块在 plaza 下被门控关闭。Exit 0 打印一行；任何失败打印 `FAIL <check>: <detail>`。

## 升级 `ui-schedule` 时

本 patch 触及三处，每处在下一版本可识别：

1. `main` 插槽注册的 `children:` 表——再次加入 `schedule.manager.tabs` 条目；
2. 该注册的 `inject`——在既有 props 旁传 `plazaAvailable: () => ctx.slots.entriesOfSlot(...)`；
3. `TaskManagerPage`——tab 联合增加 `'plaza'`，条增加一个条件追加按钮，主体增加一个条件。若页面重写，移植这三处编辑而非 diff。

也重新检查 `task-manager-locales.ts`（或下一版本存放 task-manager 文案之处）两个字典中存在 `statusFilter.plaza` 键。`/sidebar/html` 样式类名与此无关；本 patch 无依赖 hash 的锚点。
