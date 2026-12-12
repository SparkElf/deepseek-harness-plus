# Agent Note: serial-heavy 聚合档位自动升档与自有子进程清理

Status: implemented

[English](2026-12-12-serial-heavy-aggregate-promotion-owned-teardown.md) | 中文

## 问题

2026-12-10/11 六次事故把 doc-sync 与 hygiene 聚合跑在 `--light` 或 `--medium` 档：run-gates worker 扇出后的合并工作集（约 4G）超过 light 2G 与 medium 3.5G 的 `memory.high` 上限，cgroup 回收循环吃掉 60–93% 的 CPU 而门禁近零进度（每次 kill/重跑前分别空转 42、12、31、34、25、3.6 分钟；累计浪费两小时以上机时，内存 PSI full 最高 75）。档位教训只存在会话上下文与 CI-CONTRACTS 文档里，两者都不在命令启动时拦截选档，重启后的 worker 一次次重选错档。被杀的 wrapper 还会遗留其 `systemd-run --scope` payload 继续运行：一个孤儿在 worker 会话死亡后以冻结的 epoll 空等占住 medium flock 槽 31 分钟。2026-12-12 ci-contracts 聚合在默认 3-worker 扇出下连 heavy 档也 thrash：三个 TS-program 扫描门各 2–3G 合计 8.7G 对 8G `memory.high`，99.7% CPU 耗在内核回收，十分钟仅 2/17 门通过。

## 决定

[serial-heavy.sh](../../../../scripts/deploy/serial-heavy.sh) 识别聚合命令并自动升档 heavy，同时拥有其子进程的清理责任：

- `is_aggregate_command` 匹配具名聚合包脚本（`doc-sync`、`hygiene`、`check:ci:contracts`、`build:artifacts`、`website:build`、`docs:build`、`docs:build:mpa`，容忍 `run` 前的 pnpm/npm 旗标与 pnpm 省略 run 的写法）、精确的根级 `pnpm/npm run build|typecheck` 聚合、聚合入口脚本路径（`run-gates.ts`、`scripts/build.ts`、`website/build.ts`），以及 `pnpm --filter @deepseek-ai/website run build`。单包 `--filter … run build|typecheck` 保持请求档位。
- `resolve_aggregate_tier` 把显式 `--light`/`--medium` 的聚合请求升为 heavy 并打印 stderr 提示；`--auto` 本就经 `classify_command` 把这些命令 fail-closed 到 heavy。heavy 档的单 `heavy.lock` 槽使聚合全宿主串行，因此不存在单独的聚合锁，medium 也不再承载聚合。
- ci-contracts 聚合在调用方未设置时把 `DSH_GATE_CONCURRENCY` 默认为 1（`is_ci_contracts_command`＋`effective_gate_concurrency`；显式调用方值永远优先）：单个 2–3G 门 worker 容于 heavy 档，默认 3-worker 扇出则否。
- wrapper 把子进程（`systemd-run --scope` payload 或直接命令）放到后台并 wait，经 fd 8 保留 stdin、经 `wait` 保留退出码。TERM/INT/HUP/EXIT trap 只杀 wrapper 自有的后代进程树（TERM、至多 5 秒宽限、再 KILL），清空 scope 并释放 flock 槽；绝不向其他会话的 scope 发信号。
- 三档资源数值、lint/编译器守卫、flock 档位秩与嵌套语义均不变。

## 曾考虑的替代方案

**拒绝 light 聚合并提示改档。** 拒绝：作业失败后 worker 重试；已采纳提案推荐升档 heavy，作业继续推进且提示本身教会档位。

**保持 medium 加 DSH_GATE_CONCURRENCY=1 与聚合锁。** 拒绝：并发 1 消除叶子重叠但不抬高上限——实测聚合工作集（约 4G）仍超 medium 3.5G `memory.high`，而 heavy 档约 9 分钟跑完同一 43 门 doc-sync。聚合全部持有 heavy 单槽后，单独聚合锁是冗余。

**为 contracts 扇出抬高 heavy `memory.high`。** 本批拒绝：三档资源数值保持不变；单门 worker 容于现有 heavy 上限，抬高上限属另批评审。

**解析 scope 单元名走 `systemctl kill`。** 拒绝：systemd 255 的 `systemd-run --scope` 在被启动的子进程 pid 内 exec 成 payload，payload 就是 wrapper 的直接子进程；后代树 kill 无需解析单元名即覆盖整个 scope，且构造上天然只及自有进程。

## 后果

显式 `--light`/`--medium` 的聚合运行占用 heavy 独占槽并排在其他 heavy 作业之后——fail-closed 方向。显式 `DSH_GATE_CONCURRENCY` 永远优先，调用方仍可选择更宽扇出。被 SIGKILL 的 wrapper 仍会遗留 scope（该信号不可捕获）；不新增外部收割器。宿主副本 `/root/.dsh/serial-heavy.sh` 先行落地本改动，仓库副本经 [install-deploy-tools.sh](../../../../scripts/deploy/install-deploy-tools.sh) 跟进；合入安装前 `--check` 会报 serial-heavy.sh 漂移（与 [dsh-plus-build 自闸](2026-12-11-dsh-plus-build-self-gates-heavy.zh.md) 相同的宿主先行窗口）。分类器与守卫沿用 [lint 与编译器资源闸覆盖](2026-12-07-lint-tsc-resource-gate-coverage.zh.md) 和 [多代理构建/测试治理](2026-12-07-multi-agent-build-test-governance.zh.md) 的决定。

## 验证

`bash -n` 通过。宿主证据在 `/root/.dsh/evidence/tier-hardening/`（宿主本地，不公开）：选档矩阵把 19 个聚合命令从各请求档升为 heavy、11 个非聚合命令保持原档，新旧 `classify_command`、守卫退出码、三档资源数值逐条比对一致；并发矩阵在 env 未设时把 ci-contracts 解析为 1 worker、其他命令留 run-gates 默认、显式值 1/2/3 受尊重；孤儿实证起两个真实 cgroup scope，只 TERM 其中一个 wrapper（exit 143、payload 死、scope cgroup 消失、自有 flock 槽释放）而第二个 wrapper 毫发无损，随后第二个同样自清；一个改动前启动的 worker scope 全程按原档位继续运行。[serial-heavy.spec.ts](../../../../scripts/deploy/serial-heavy.spec.ts) 覆盖升档矩阵、ci-contracts 并发解析、升档提示与自动并发执行（假 tsx）、TERM 清理与槽释放、退出码透传；聚焦 spec 在 `--light` 下全绿，真实 `check:ci:contracts` 聚合以 `--light` 请求在升档后的 heavy 档＋自动单门 worker 跑绿。
