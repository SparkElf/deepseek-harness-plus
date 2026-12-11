# Agent Note: 技能广场公开市场聚合

Status: implemented

[English](2026-12-08-skill-plaza-public-market-aggregation.md) | 中文

## Problem

技能中心的广场标签页此前只通过 `skill-center.section` 槽位渲染 DataOps 内部共享区。个人版不挂载 `dataops-managed`（其 edition 组合仅在 team 与 intranet-team 列出该包），槽位为空，整个标签页落到「服务未就绪」提示：个人版用户既不能浏览也不能安装任何公开技能。任务同时要求保证官方 `anthropics/skills` 目录经聚合索引完整可达。

## Decision

`ui-skill-center` 拥有公开市场聚合，因为它在每个 edition 都拥有广场标签页与本地安装机制。host 半边（`src/market.ts`）把默认的 ClawHub 与 LobeHub 源及可选的 skills.sh 适配器聚合成一份 `MarketListing`；client 半边（`src/client/MarketSection.tsx`）把它渲染在内部槽位区之上，`dataops-managed` 挂载时内部区照常出现。内部 DataOps 链路不变。

- **ClawHub（`https://clawhub.ai`）是开箱即用的源。** 搜索同时提供原生 `owner/slug` 条目与 `skills-sh:owner/repo/slug` 索引条目；空查询浏览按下载量排序的目录。slug 查询必须带 `owner` 参数，因为裸 slug 有歧义（HTTP 409 `AMBIGUOUS_SKILL_SLUG`）。
- **LobeHub（`https://market.lobehub.com`）是第二个开箱即用的源。** 其 GitHub 索引（362,036 条，2026-12-09 实测）以匿名注册的设备客户端与 HS256 客户端断言 M2M bearer 鉴权 list/search；detail 与 download 公开。[换源笔记](2026-12-09-plaza-lobehub-source-swap.zh.md) 拥有该链路与核证证据。
- **skills.sh 是可选遗留源。** 其每个 `skills.sh/api/v1` 端点都要求 Vercel OIDC token（实测全部 401），因此在 `skillsShTokenRef` 指向持有该 token 的 DSH 凭据之前，该源缺席列表；已配置但被拒的 token 应答 `needs-auth`。其徽章为只读：该注册表没有发布 API。
- **逐源独立。** 每次激活一个 `SkillMarket` 实例，持有列表缓存（TTL 经 `marketCacheTtlMs`、ETag 复验、容量有界）与 429 `Retry-After` 退避。失败、退避或缺 token 的源报告自身状态，有缓存时提供陈旧行；绝不清空其他源的行。合并行按 name+source 去重。
- **安装须确认且由源解析。** `POST /api/dsh-skill-center/market/install` 要求 `confirmed=true`，从源重新解析条目文件而不信任客户端引用，并拒绝 ClawHub `malicious` 审核判定。ClawHub 原生条目从其扁平 ZIP 包安装（fflate），LobeHub 条目从其公开 detail+download ZIP 安装，skills.sh 索引条目经可注入克隆运行器走其源 GitHub 仓库，skills.sh API 条目从其文件快照安装。四者都经 `copyScannedSkills`（从 `handleInstallGithub` 提取的写入器）落入用户技能根目录；确认弹窗说明来源徽章、出处、第三方风险提示与同名覆盖。
- **anthropics 覆盖无需专源。** 官方仓 19 个技能（GitHub trees API，`main`，2026-12-08）全部存在于 skills.sh 索引（21 条）、ClawHub 搜索（19/19 精确 `skills-sh:anthropics/skills/{name}` 引用）与 LobeHub（19/19，2026-12-09 实测）。focused 覆盖测试把 19 名清单钉在聚合索引上。
- **发布延期。** 徽章标明 ClawHub 可发布、LobeHub 与 skills.sh 只读；本轮不提供发布路由。

## Alternatives considered

- **在 `dataops-managed` 内聚合。** 落选：个人版从不挂载该插件，聚合到不了任务目标用户；挂载它会把 DataOps 信任域机制带进个人版，违背「个人版不接内部源」的要求。
- **专用只读 anthropics GitHub 源。** 落选：实况对照在两个索引中都无缺口，第三个源只会重复条目并空耗匿名 GitHub 限流。重新引入条件：ClawHub 或 skills.sh 下架 anthropics 条目，或官方仓新增两个索引都不承载的技能。
- **匿名浏览 skills.sh。** 不可行：实况 API 每个端点都 401，文档强制 Vercel OIDC；token 门控的可选源是诚实形态。
- **新建独立市场插件。** 落选：广场标签页、槽位契约与 install-github 写入器已在 `ui-skill-center`；新包需要在每个 edition 改组合才能到达同一表面。

## Consequences

个人版广场开箱即可浏览与安装公开技能；skills.sh 在配置 token 前显示 `needs-auth` 提示。市场安装共享 install-github 的覆盖契约，弹窗在请求前说明。包新增 `fflate` 与 `credentials` 注入。覆盖测试的 19 名清单是官方仓 2026-12-08 状态的固定 fixture，官方仓变化时须重新枚举。

## Testing

`tests/market.host.spec.ts` 覆盖行映射、覆盖契约、token 门、LobeHub 注册/断言/bearer 链（含凭据缓存与匿名安装）、单源宕机 fallback、失败供陈旧、429 退避、缓存/ETag、去重，以及每种安装类型与其拒绝路径。`tests/SkillCenterPage.market-section.client.spec.tsx` 覆盖徽章、needs-auth 提示与先确认后请求流。既有 `host-routes.spec.ts` 的 install-github 测试对提取后的写入器原样通过。

## Related

- [技能中心市场 UI](2026-12-04-skill-center-market-ui.zh.md) 拥有本区旁边的本地行视觉设计。
- [广场 LobeHub 换源](2026-12-09-plaza-lobehub-source-swap.zh.md) 拥有默认源变更及其活体核证。
