# Agent Note: Plaza LobeHub source swap

Status: implemented

[English](2026-12-09-plaza-lobehub-source-swap.md) | 中文

## Problem

广场公开市场出厂只有 ClawHub 开箱可用，skills.sh 是 token 门控的可选源：skills.sh 每个端点都要 Vercel OIDC token，个人版用户看到的是 needs-auth 提示而非第二个索引。作者问 LobeHub 技能市场（宣称 33 万技能）能否替代 skills.sh，并要求换源前先活体核证。

## Decision

默认源为 **ClawHub + LobeHub**；skills.sh 保留为可选遗留适配器，仅当 `skillsShTokenRef` 指向持有 Vercel OIDC token 的凭据时才加入列表。活体核证（2026-12-09，证据本地归档）发现 LobeHub 索引 362,036 个 GitHub 技能，含 anthropics 19/19 与 openclaw/skills 仓库，但 ClawHub 社区原作抽样 0/5——LobeHub 索引的是 GitHub 而非 ClawHub 注册表，故替代 skills.sh 而不能替代 ClawHub。

- **list/search 走匿名机器鉴权。** `POST /api/v1/clients/register` 凭 `clientName`/`clientType`/`deviceId` 返回设备客户端，无需人类账号；HS256 客户端断言（`iss`/`sub` = clientId，`aud` = token 端点，5 分钟过期，以设备密钥签名）在 `POST /oauth/token` 换取 M2M bearer。注册凭据缓存于 `$DSH_HOME/skill-center-lobehub-client.json`（mode 0600，不在任何仓库内），因为该端点限流 5 次/30 分钟/IP；交换被拒时重注册一次。
- **detail/download 公开。** `GET /api/v1/skills/{identifier}` 与 `/download` 不带 Authorization 头即应答，且拒绝 M2M bearer；安装路径（`lobehub-zip`）从公开 detail 解析技能名，下载 ZIP，按该名包裹扁平归档，经 `copyScannedSkills` 落地。
- **边缘与限流。** 每个 LobeHub 请求带浏览器 user agent（边缘以 Cloudflare 1010 拒绝非浏览器签名）；list/search 限流 60 请求/60 秒，复用共享的 429 `Retry-After` 退避。读取中途 401 丢弃缓存 bearer，下次读取重新走链。
- **badge 与门。** LobeHub 在 badge 中只读：上游存在发布但需浏览器 OIDC 登录加 GitHub 所有权证明。安装确认门、风险提示、行列表渲染不变；客户端接受 `lobehub` 源 id 并经同一记录渲染其 badge。

## Alternatives considered

- **LobeHub 单源替代 ClawHub 与 skills.sh。** 败因：ClawHub 社区原作 0/5 被索引（pskoett/self-improving-agent、spclaudehome/skill-vetter、ivangdavila/self-improving、steipete/github、oswalpalash/ontology）；LobeHub 每条条目带 `github.url` 引用，无一条带 ClawHub 注册表源。
- **三源默认全开。** 败因：skills.sh 是 token 门控的 GitHub 索引，LobeHub 匿名 36 万索引已覆盖其价值；适配器与 token 配置入口为已配置部署保留。
- **skills.sh 保留为默认 needs-auth 行。** 败因：关闭的可选源应当缺席而非常驻提示；needs-auth 状态保留给已配置但被拒的 token，明示状态行仍渲染任何受阻源。

## Consequences

个人版用户开箱即可从两个匿名源浏览安装。设备注册持久化在运行态 home，重复读取不碰限流的注册端点。discovery 文档的 `authentication.enabled=false` 声明对 list/search 不实（需 bearer），OpenAPI 端点应答 500；适配器跟随实测行为而非文档。

## Testing

`tests/market.host.spec.ts` 覆盖注册 → 断言 → bearer 链（断言 JWT 头/声明）、跨读取凭据缓存、独立于 ClawHub 的 lobehub 429 退避、注册被拒回退、匿名 detail+download 安装（两路由均不带 bearer）。skills.sh 门测试断言无 token 时源缺席、有 token 时在场；发布门钉住三源键集。包级套件 172/172 通过。

## Related

- [Skill plaza public-market aggregation](2026-12-08-skill-plaza-public-market-aggregation.zh.md) 拥有本次换源扩展的聚合、缓存与安装门。
- [Plaza public-market row list](2026-12-09-plaza-market-row-list.zh.md) 拥有新源流经的行渲染。