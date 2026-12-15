# 部署脚本

[English](README.md) | 中文

这些脚本针对 DSH home 下的运行中部署执行。它们存放在此处作为流程的记录；部署 home 中保存的是实际执行的副本。

| 脚本 | 用途 |
|---|---|
| `dsh-plus-switch <mirror>` | 把服务的 release 切换到另一个 mirror。在触碰服务之前先校验目标，把每一步记录进 phase 文件，失败时回滚。 |
| `fix-nested-links.mjs --release <dir>` | 恢复 release 内的 `pnpm install` 重写掉的逐包依赖链接。它读取 scope 检查器自己的报告，因此两者不可能对「缺什么」产生分歧。 |
| `repair-release-links.mjs --release <dir> [--check] [--json]` | 恢复 release 内每个 workspace 副本声明的依赖链接，包括已发布包的嵌套安装副本。当某个硬依赖在任何位置都无来源时拒绝。在 `preflight-start.mjs` 与 `dsh-plus-build` 中运行。 |
| `migrate-session-v3.mjs [--dry-run]` | 当 v4 日志已覆盖全部事件时，归档该会话被取代的 `session.v3.jsonl.zstd`。 |
| `serial-heavy.sh [--light\|--medium\|--heavy] <cmd...>` | 用内核级 `flock` 槽位锁、`MemAvailable` 水位闸门、`NODE_OPTIONS` 堆上限、`systemd-run --scope` 内存/Swap/CPU cgroup 上限以及宿主机 `tsrs` 编译器默认值，护栏并发构建、测试与类型检查。本地拒绝 lint 与 `typescript6`/`typescript7` 回退（CI 豁免）；`--auto` 将单工程编译分入 light、多工程 medium、根聚合程序 heavy。聚合门禁（`doc-sync`/`hygiene`/`check:ci:contracts`/`build:artifacts`/website build 及 `run-gates.ts`/`scripts/build.ts`/`website/build.ts` 入口）会把显式 `--light`/`--medium` 自动升为 heavy；`heavy.lock` 单槽使其全宿主串行。ci-contracts 聚合还在调用方未设置时把 `DSH_GATE_CONCURRENCY` 默认为 1。TERM/INT/HUP/EXIT trap 只清理 wrapper 自有子进程树并释放其 flock 槽。source 该文件仅定义函数，供单测调用。`dsh-plus-build` 会以 `--heavy` 重新执行自身（`DSH_HEAVY_GATED` 防递归；CI 豁免）。 |
| `dsh-lefthook-wrapper` | 宿主机 `lefthook` 包装（`/usr/local/bin/lefthook`）：强制注入 `DSH_TYPESCRIPT_COMPILER=tsrs`、限制 Rust 线程并把 DSH 的 `pre-push` 类型检查串行纳入 `serial-heavy.sh --heavy`。 |
| `dsh-wt-setup [<worktree>] [--repo <worktree>]` | 为 git worktree 初始化隔离的 `--offline --ignore-scripts` `node_modules`，并按依赖清单哈希复用到位的 `native/system` 预编译产物。 |
| `dsh-plus-mirror build --tag <tag> --into <mirror> [--reuse-from <prev>]` | 构建可部署的 Plus release 树（支持通过 `.dsh-mirror-base.json` 校验后，用 `--reuse-from` 复用同一底座），应用源码补丁、创建并重链 `profiles/plus`、迁移补丁状态，并在 carry 后重新生成 profile、检查 scope。 |
| `registry-frozen-apply.mjs --tarball <plus.tgz> [--edition <name>] [--evidence-out <json>]` | 在隔离的 DSH_HOME mirror 中用完整的 `dsh-plus apply` 流程安装随包 per-edition profile 锁文件，做一次完整试装：克隆 official sourceBase、暂存 carrier、isolated fetch、冻结离线安装，检查安装结果和 deploy pins，再通过与 boot-smoke 共用的实现完成 boot/turn/recovery。真发布前 `publish-plus.mjs` 要求它产生通过记录（`--frozen-apply-evidence`），不再另外要求 boot-smoke 证据；`rehearse-release.mjs` 把它作为 `frozen-apply` 阶段运行，不再另跑 boot-smoke。 |
| `registry-flow-inventory.json`（＋ `registry-flow-inventory.spec.ts`） | 六类 registry-flow 缺陷的汇总清单：修复提交、对应的测试位置、反例测试和源码标记。`frozen-apply` 阶段统一运行清单里的所有测试；守护这项清单的测试在标记、反例用例或检查的调用关系丢失时失败。 |
| `dsh-verify-3091 <worktree> -- <cmd...>` | 持有 `/root/.dsh/locks/verify-3091.lock`，重置隔离运行态并在 `:3091` 干净重启单 worktree 靶机以完成 UI 截图验收，导出已鉴权的 `VERIFY_*` 环境变量并在退出时清理。 |
| `dsh-upload-screenshot --repo <remote> --branch <name> --file <path>` | 通过临时 bare git 对象索引直接把验收截图推送到远程非主干分支（`LEFTHOOK=0`），避免全仓克隆并拒绝主干/保护分支。 |
| `verify-kit/` | 共享 UI 验收 harness（`@sparkelf/dsh-verify-kit`，private 仓级工具包）：ego-browser 之上的 Playwright 式 fixtures，登录/boot/截图/断言/流的单一逻辑源；ops 侧 `/root/.dsh/verify-lib/` shim 转调此处。`verify-verify-kit-usage` 门禁拒绝新增自写验收代码。见 [verify-kit/README.zh.md](verify-kit/README.zh.md)。 |

## 为什么步骤顺序重要

运行中的 supervisor 会在每个进度阶段重写它的 manifest：不只是 `stop()`,`announce()` 也会调用 `writeStatus()`。因此在耗时数秒的 acceptance 步骤之前写入的 manifest，等到有东西读取它时已经是 supervisor 自己那份更旧的副本。实测：manifest 写明了新 mirror，`profile-guard accept` 运行了数秒，随后 reload 采纳的却是前一个 mirror —— 一次报告成功、实际仍在服务旧 release 的升级。

成立的顺序是 `link → accept → manifest → reload → verify`。

切换脚本在触碰单元之前还会通过 `systemd-run` 把自己重新执行一遍：若从运行时单元内的会话启动，它的 `systemctl stop` 会杀掉发起它的那个进程。

## 为什么需要链接修复器

release 会安装自己的依赖图，而那次安装会重写哪些包从 profile 解析。scope 检查会报告每个依赖不再可解析的包；修复器精确恢复这些链接。跳过它会让部署能够启动，然后每个工具调用都以 `reading 'prepare'` 失败，因为重复的模块实例给出了两个 scheduler Symbol。

## 为什么需要 release 链接闸门

profile 里的 `pnpm install` 会把 profile 的 hoisted 依赖图与指向 release 源码的 union 链接做调和。当 profile 清单自上次安装以来发生变化时，这次调和会用 registry 副本替换 union 符号链接，并删掉被链接的 release 目录自己的 `node_modules`。2026-12-07 在最小夹具上实测：profile 清单新增一个依赖后，重装直接删掉了 `packages/util/values/node_modules`；plus-134 靠手工补回 1321 个 workspace 链接和 17 个嵌套副本链接才能启动。

`fix-nested-links.mjs` 只恢复 profile-scope 检查器点名的链接，而检查器遍历的是 workspace 源码，不是 `node_modules` 下的安装副本。`repair-release-links.mjs` 两者都遍历：每个 workspace 包，以及已发布包的每个嵌套实体目录副本。它按 pnpm 拓扑（workspace 源码、release 根、profile、virtual store）恢复每条缺失或断裂的链接，并在某个平台受支持包的硬依赖在任何位置都无来源时拒绝。peer 与 optional 依赖在有来源时恢复，但永不拒绝，因为 `autoInstallPeers: false` 与平台可选包会让它们合法地缺席。

闸门在两条必经路径上运行：`preflight-start.mjs` 在每次启动前，`dsh-plus-build` 在根 install 之后、且先证明 mirror 未被运行中部署使用。它取代已退役的 `scripts/release/repair-release-links.py`——后者跳过嵌套副本，也从不拒绝。

## 为什么 registry 导出带两种拼写

`dsh-plus-build`、`build-personal-release.sh` 与 `dsh-plus-mirror` 把 `DSH_PLUS_REGISTRY` 同时导出为 `npm_config_registry` 与 `PNPM_CONFIG_REGISTRY`。pnpm 11 从 `PNPM_CONFIG_*` 环境变量读取设置，忽略 npm 的 `npm_config_*` 拼写；pnpm 10 恰好相反。只导出 npm 拼写时，钉住的 pnpm 11.28.5 会按用户 `~/.npmrc` 的 registry 解析而不是按覆盖值，在大陆宿主机上安装就停摆在 `registry.npmjs.org`。plus CLI 的 [`registryOrder`](../../packages/bundle/plus/src/profile.ts) 从 `process.env` 读 `npm_config_registry`，因此 npm 拼写保留导出。实测版本矩阵与被否掉的替代方案记录在 [registry-env Agent Note](../../.agents/notes/implemented/process/2026-12-11-plus-build-registry-env-spelling.zh.md)。

## 为什么要归档 v3 日志

早于 v3→v4 格式迁移的会话，会在同一目录里保留两代文件。持久化层解析现存最高的一代，因此它读 v4 而永不重跑迁移 —— v3 文件被留了下来，带着 v4 拒绝的语法（`source.kind: "plugin"`、缺少 tool-role 消息的 tool result）。一旦某次读取碰到那些行，就会以「format v4 message requires a producer-owned source kind」失败，而该会话本身是健康的 —— 表现为一次运行失败，而不是一个陈旧文件。

`migrate-session-v3.mjs` 把这个孤儿移到一边。它是移动而非删除，并且拒绝任何「v4 日志未完整包含」的文件，因此归档里只可能出现活动日志已经复现的数据。
