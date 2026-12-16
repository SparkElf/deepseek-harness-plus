# dsh-plus 插件版本归属：profile 拥有插件 specifier

[English](dsh-plus-plugin-fusion.md) | 中文

- 日期：2026-12-16（Asia/Shanghai）。
- 状态：**最终版** — profile 拥有插件 specifier；`dsh-plus plugin update`；patch 治理分层。
- 背景：在运行中的 Plus 部署里把一个插件（`@sparkelf/dsh-wechat` 0.1.0 → 0.1.1）升级，需要走完整 Plus 发布：bump 插件、发布、bump 发行版 pin、bump Plus、跑 `release:rehearse`、`publish-plus`、重建 release 镜像、再 switch。

## 问题

Plus 部署的插件集合被写了两遍。

- DSH 原生的拥有者是 **profile**：`profiles/<name>/package.json` 列插件依赖，`dsh.profile.bundles` 列 bundle 层，`dsh plugin --profile <name> add <pkg>`（或插件管理器）用 pnpm 同时改这两处。
- Plus 层又加了 `@sparkelf/dsh-plus` 里的 `dshPlus.editions.<edition>.{bundles,packages}` 与顶层 `dependencies` 精确 pin，并随包附上 `profile-lockfile/<edition>/pnpm-lock.yaml`。`dsh-plus manifest` / `apply` 把 edition 投影成 profile，`writeProfileComposition` 会用投影重写 profile 的依赖 specifier。

因为随包的 lockfile 把每个插件都精确钉死，一个插件版本改动就要重跑整条发行链。`release:rehearse` 还会打包全部 plus-line 成员并构建整个发行版，因此会在与本次改插件无关的地方失败（例如未构建的 checkout、缺失的兄弟 `file:` 源）。

## 融合设计

profile 创建之后，插件 specifier 归 profile 拥有；edition 只是基线，不是锁。

1. **只在缺失时写基线。** edition 投影只在 profile 尚未声明该包时写入依赖 specifier；profile 里已有的显式 specifier 跨 `manifest` / `apply` 保留；`writeProfileComposition` 不得覆盖与 edition pin 不同的 profile 依赖。
2. **一条命令改一个插件。** `dsh-plus plugin update <name>[@<specifier>]` 只改 profile 自己的依赖 specifier、刷新 profile lockfile、安装、不碰别的东西，并告知需要重启的步骤；不需要重新发布 `@sparkelf/dsh-plus`。
3. **发布流程仍管基线。** 新 profile 仍拿到 edition 的 bundles、packages、补丁与 lockfile；下一次发行版发布刷新基线，已经带显式 specifier 的 profile 继续保留它。

### 命令契约

`dsh-plus plugin update <name>[@<specifier>] [--profile <name>] [--dsh-root <dir>]`

- 解析 profile（默认 `plus`），读它的 `package.json`，要求 `<name>` 已是依赖；新增插件仍由 `dsh plugin --profile <name> add` 负责。
- 把依赖 specifier 设为指定值；不带 `@<specifier>` 时取比已装版本更新的最新 registry 版本。
- 在 profile 目录里先 `pnpm install --lockfile-only` 刷新 `pnpm-lock.yaml`，再 `pnpm install --frozen-lockfile` 安装，profile 的 pnpm workspace 与 `.pnpmfile.cjs` 官方 roster 原样生效。
- 失败时把 `package.json` 与 `pnpm-lock.yaml` 恢复为原样，再以非零退出。
- 只打印重启步骤，命令本身从不重启服务。

### 不变量

- profile manifest 始终是 DSH 原生 profile：`dependencies` 加 `dsh.profile.bundles`。
- profile 拥有的 specifier 在 `dsh-plus manifest` / `dsh-plus apply` 后仍保留。
- `plugin update` 失败时 profile 与执行前逐字节一致。

## 非目标

- 官方包 patchSet、sourceBase 对齐与 omission 规则仍归 `apply`。
- 全新安装的基线 lockfile 生成仍随发行版发布。

## 验证

- 单测覆盖 specifier 改写、非依赖拒绝、lockfile pnpm 参数构造、安装失败时两个文件的回滚。
- 端到端验收在 release profile 的副本上跑 `dsh-plus plugin update @sparkelf/dsh-wechat@0.1.1`，再 `dsh-plus manifest` 证明 specifier 存活，并用 `check-profile-scope` 证明 profile 树仍健康。

## Patch 治理

对官方基座源码的增强不属于 profile 模型，按四层依次判断：

1. **官方扩展点** — bundle 的 `cordis.patch.yml` 配置层，或独立插件包，不改官方源码就表达增强；任何新增强先看这一层。
2. **上游** — 通用增强提给官方仓库（issue / PR）；被接受后 patch 消失。
3. **fork patchSet** — 上游不接受时才留。每条保持小、能对官方源码 `git apply --check`、绑定 `sourceBase`、每次基座升级复查。
4. **pnpm `patchedDependencies`** — 第三方 npm 包的小修复，按版本 pin；止血手段，不是终点。

`dshPlus.patchSet` 仍归 `apply` 所有，只在基座安装与升级时运行，`dsh-plus plugin update` 永不触碰。

## 分阶段

1. `dsh-plus plugin update` + `writeProfileComposition` 保留 profile 自有 specifier（本次改动）。
2. patch 分类审计：配置层补丁挪到 `cordis.patch.yml`，能独立插件化的做成独立包，其余补上游链接。
