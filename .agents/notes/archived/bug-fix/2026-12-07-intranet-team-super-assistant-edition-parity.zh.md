# Agent Note: intranet-team edition installs the super-assistant pair

Status: implemented
Archived: 2026-12-17

[English](2026-12-07-intranet-team-super-assistant-edition-parity.md) | 中文

## 问题

plus bundle 的 `cordis.patch.yml` 在每个版本里挂载 `plus-bot-agent`（`@sparkelf/dsh-bot-agent`）与 `plus-skill-center`（`@sparkelf/dsh-client-ui-skill-center`），但 `editions.intranet-team.packages` 两个载体都没有声明，而 `personal` 与 `team` 都声明了。edition 决定部署安装的包集合，版本取自 `profile.dependencies`；挂载行对应的包缺失时，启动即报 `Cannot find package`，该行保持未激活，超级助手永远不会初始化。因此即使发行版已 pin 该包，`dsh-plus install --edition intranet-team` 物化出的 profile 仍没有超级助手。

工作区镜像 pin 覆盖表（`images/workspace/context/profile-defaults/plugin-pins.json`）还把 `@sparkelf/dsh-knowledge-base` 压在 0.6.41、`@sparkelf/dsh-data-insight` 压在 0.1.0，低于发行版 pin（0.6.43 / 0.1.1），使镜像落后于它安装的已评审发行版。

## 决定

`editions.intranet-team.packages` 声明 `@sparkelf/dsh-client-ui-skill-center` 与 `@sparkelf/dsh-bot-agent`，与 team 版一致紧邻 `dsh-sql-workbench`。版本仍由 `profile.dependencies` 承载（bot-agent 0.2.9-alpha.150、skill-center 0.2.9-alpha.137）。这对包在任何版本里都没有 bundle 行：挂载归 plus patch 层所有，与 `brand-official` 同一安排。

镜像 pin 覆盖表把 `@sparkelf/dsh-knowledge-base` 提到 0.6.44、`@sparkelf/dsh-data-insight` 提到 0.1.1，使 tarball 重写、profile 投影与安装树解析同一个已评审版本。

## 考虑过的替代方案

- **在 intranet-team 里给这对包加 bundle 行。** bundle 行会在 plus patch 行之外给这对包第二个挂载所有者；personal 与 team 都把挂载留在 patch 层，intranet-team 跟随同一所有者而不是分叉。
- **继续用部署侧 tarball 桥接注入包。** 桥接只改安装树、不带发行 pin：模板树可能声明了 `node_modules` 里并不存在的依赖，marker 相同时 `prepare_profile()` 跳过卷刷新，启动时挂载失败。正式发行 pin 让 tarball、投影与运行树保持同一个已评审版本。
- **为内网部署删掉 plus patch 的挂载行。** 那是把超级助手从团队版移除，而不是补齐 parity 缺口。

## 后果

`install --edition intranet-team` 现在物化超级助手这对包，edition 声明与工作区镜像实际安装一致（镜像构建安装完整发行集并恢复 intranet-team 的 bundle 行）。pin 提升使下一张镜像带上 knowledge-base 0.6.44 与 data-insight 0.1.1。edition 包列表仍是唯一的安装集权威；未来由 plus patch 挂载的载体必须声明进每个版本的 packages。

## 测试

`packages/bundle/plus/tests/super-assistant-editions.spec.ts` 对真实清单投影三个版本：每个包列表都含这对包、没有 bundle 行指向它们、物化依赖携带 pin 住的规格、plus patch 保留两条挂载行。
