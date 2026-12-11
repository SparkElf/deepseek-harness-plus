# Agent Note：Plus 构建 registry 覆盖同时导出两种 pnpm 环境变量拼写

Status: implemented

[English](2026-12-11-plus-build-registry-env-spelling.md) | 中文

## Problem

`dsh-plus-build`、`build-personal-release.sh` 与 `dsh-plus-mirror` 把 `DSH_PLUS_REGISTRY`（默认 `https://registry.npmmirror.com`）导出为 `npm_config_registry`，并依赖这次导出引导 release 构建里的每次 `pnpm install`。仓库钉住 pnpm 11.28.5，它从 `PNPM_CONFIG_*` 环境变量读取设置，忽略 `npm_config_registry`。用一个记录请求并回 404 的本地 registry 实测：只设 `npm_config_registry` 时，`pnpm config get registry` 返回用户 `~/.npmrc` 的值，安装也从那里解析，完全不请求覆盖的 registry。大陆促成宿主机的 `~/.npmrc` 指向 `registry.npmjs.org`，间歇停摆；plus-177 促成正是这样失败的，当时靠 host 专用脚本写项目 `.npmrc` 救回，仓库脚本则一直带病。

## Decision

三个部署脚本在 `npm_config_registry` 之外同时导出 `PNPM_CONFIG_REGISTRY="$DSH_PLUS_REGISTRY"`。两种拼写都保留：pnpm 10.32.1 读 `npm_config_registry`、忽略 `PNPM_CONFIG_REGISTRY`，pnpm 11.28.5 与 12.21.0 恰好相反；plus CLI 的 [`registryOrder`](../../../../packages/bundle/plus/src/profile.ts) 从 `process.env` 读 `npm_config_registry`，为 `install` 与 `apply` 选择 registry。CLI 自身的 profile 安装已显式传 `--registry`，无需改动。环境变量向子进程传播，因此覆盖值也能到达构建脚本内部嵌套的 pnpm 调用。

实测机制矩阵（本地 404 探针 registry，以其请求日志为准）：

| 机制 | pnpm 10.32.1 | pnpm 11.28.5 | pnpm 12.21.0 |
|---|---|---|---|
| `npm_config_registry` env | 认 | 忽略 | 忽略 |
| `PNPM_CONFIG_REGISTRY` env | 忽略 | 认 | 认 |
| 项目 `.npmrc` `registry=` | 认 | 认 | 认 |
| `--registry` CLI 旗标 | 认 | 认 | 认 |

pnpm 12 还会从配置的 registry 解析自己的 `packageManager` 钉版：配置指向探针时，它以 `ERR_PNPM_BAD_CONFIG_DEP` 失败并点名探针对 `pnpm` 的 404。`serial-heavy.sh` 包裹构建用的 `systemd-run --scope` 原样传递环境变量；丢失发生在 pnpm 配置加载内部，不在资源闸。

## Alternatives considered

**写项目 `.npmrc` 文件，即 plus-177 的 host 绕过法。** 拒绝：它往 mirror 与 profile 检出里写未跟踪文件；profile 是自己的项目根，每个安装目录都要单独写一次；这些根之外的 pnpm 调用仍然拿不到覆盖值。环境变量不碰检出就能到达每个子进程。

**给每次 install 调用传 `--registry`。** 拒绝：三个脚本共六个调用点，且只有直接调用拿得到旗标；构建脚本内部派生的 pnpm 仍回落到 `~/.npmrc`。需要逐安装回退顺序的地方，旗标仍是 CLI 自己的机制。

**用 `PNPM_CONFIG_REGISTRY` 替换 `npm_config_registry`。** 拒绝：pnpm 10 只认 npm 拼写，`registryOrder` 与 npm 消费者也读 `npm_config_registry`；删掉它会让这些路径回归。

## Consequences

- `DSH_PLUS_REGISTRY` 在钉住的 pnpm 11 与 pnpm 12 上真正引导 mirror 根与 profile 安装；pnpm 10 行为不变。
- 显式 `DSH_PLUS_REGISTRY` 覆盖从此生效而不是静默无效；默认 mirror 的促成不再依赖构建时 `registry.npmjs.org` 恰好可达。
- `/root/.dsh/` 下的 host 副本在合并后经 `install-deploy-tools.sh` 获得本修。

## Verification

探针矩阵与修前/修后负对照记录在 `/root/.dsh/evidence/backlog-registry-env/`（宿主机本地，不公开）。负对照把 `DSH_PLUS_REGISTRY` 指向本地 404 探针，用真实 `dsh-plus-build` 跑临时 mirror：修前两次安装都绕过探针按 `~/.npmrc` 解析（探针零请求）；修后第一次安装即请求探针并以其 404 失败，证明覆盖值到达 pnpm。

修后脚本在一次性 `plus-registry-verify` mirror（tag `plus258-source-base`，heavy 档）跑通完整 `build-personal-release.sh` 促成构建：run-gates 10/10、453 个官方品牌 client artifacts、release 链接完整性 healthy、`check-target` 25 bundles、pin 守卫 37 包 PASS。profile 安装 12 秒解析 921 包，安装窗口写入 420 个 npmmirror 键元数据、0 个 npmjs 键；早前一次运行的安装日志另有显式 `https://registry.npmmirror.com/...` 请求行。修后 `dsh-plus-build` 对建成 mirror 复跑，安装、链接完整性、构建与品牌检查再次全绿。
