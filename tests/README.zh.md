# 受治理测试布局

[English](README.md) | 中文

本目录承载仓库受治理的验收测试：闭环 UI 链路、其可复用语义交互流、DSH 载体适配，以及选择一次变更须运行哪些测试的单一事实源增量路由。测试策略见 [docs/testing.md](../docs/testing.zh.md)；工作流权威为 [test-governance](../.agents/skills/test-governance/SKILL.md)；框架设计见 [RFC v3.1](../docs/design/dsh-unified-test-framework-rfc.zh.md)。

## 布局

- `test-kit.config.ts` —— DSH 项目适配配置：载体 URL 与端口均为参数（`DSH_PORT`/`VERIFY_PORT`、`DSH_BASE_URL`/`VERIFY_URL`），证据归档于 `/root/.dsh/evidence/journeys/`，`unit` / `replay` / `journeys` 分层执行器委托 `serial-heavy.sh`。
- `adapters/dsh.adapter.ts` —— DSH 专属载体管线的唯一落点：launch-token 鉴权、只读后端探针（Typert Gateway RPC＋JSONL/runtime 磁盘回退）与重启。journeys 与 flows 绝不导入 DSH client 或 Cordis 类型。
- `flows/*.flow.ts` —— 以 `data-testid` 为键的可复用语义交互；`gen-catalog` 将其投影为 `FLOWS-CATALOG.md`。写 journey 前先读目录；缺失交互先下沉到此。
- `journeys/*.journey.ts` —— `defineJourney()` 五步闭环（`setup` → `act(ui)` → `assertLive` → `persistenceCheck` → `negativeOrRecovery` + `cleanup`）。用 `pnpm run test:new-journey` 生成骨架；绝不手写样板。
- `impact-domains.yaml` —— 把源码路径映射到域、分层、回放 spec 与 journey 的单一事实源，含 `escalation`、`staticLeafPatterns` 与子标签。`pnpm run test:affected --plan` 打印选择；`test:lint` 对未映射模块或 journey 报错。
- `fixtures/`、`dataops-preview/` —— 既有验收 fixture 与预览辅助。

## 根脚本政策

`verify-verify-kit-usage` 在 pre-commit 与 PR CI 拒绝新增一次性根脚本（`tests/run-*.mjs`、`tests/*-3091-verify.mjs`、`tests/*-3080-verify.mjs`、`tests/*.sh`）、受治理文件中的硬编码 `/root/projects/` 路径与硬编码载体端口。新验收代码经 `tools/agent-test-kit` 与 `scripts/deploy/verify-kit`，绝不写裸根脚本。

五个存活 legacy 根脚本作为受治理库存保留，被 verify-kit 文档与 Agent Note 引用：`box-retry.mjs`、`box-verify.mjs`、`dev3000-verify.mjs`、`env-ssh-acceptance-run.mjs`、`env-ssh-acceptance.mjs`。它们通过语法感知门禁（端口为数值常量而非字符串字面量），是面向 verify-kit 的迁移债，而非过期死脚本。

## CI-only 豁免

`plus-web/`、`bot-scope-web/`、`bot-self-profile-web/` 为冻结的远程 CI Playwright 基线，只读且本地禁跑。它们是唯一的 Playwright 豁免；全部新增或迁移 UI/E2E 与闭环测试强制 ego-lite。

## 命令

```sh
pnpm run test:affected --plan        # print the impacted selection
pnpm run test:affected               # run the impacted tiers
pnpm run test:lint                   # AST, catalog freshness, and impact-domain drift gates
pnpm run test:gen-catalog            # regenerate FLOWS-CATALOG.md
pnpm run test:new-journey -- --domain <d> --id <name>
```