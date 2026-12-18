# Agent Note: 移动桥接服务选择、配对码登录与会话读取条件校验

Status: implemented

[English](2026-12-18-mobile-bridge-service-select-pair-code-cache.md) | 中文

## Problem

手机 `/bridge/` 登录页在有已存配对前只显示扫码入口，新手机无法选择其他中继，也无法用桌面显示的 6 位配对码配对；桌面端只在二维码载荷里携带 E2EE 配对密钥，配对码输入框必须依赖先扫码。另一方面，冷启动会拉取完整会话列表，经中继的会话读取即使桌面端内容未变化也会重复传完整响应；历史本身已由 `session/follow` 快照和 `session/page` 的 `beforeSeq` 向后游标限制。

## Decision

**桥接服务选择。** 登录页首屏提供桥接服务选择，默认 `tokensfree（https://www.tokensfree.eu.cc）`，并支持输入自定义 `http(s)` origin。客户端只接受 `http`/`https` 协议、非空主机名、不带凭据、路径不超出 `/bridge`；归一化为 origin 后跳转到 `<origin>/bridge/`。展示文案全部用 `textContent`，不注入 HTML。选择结果保存在页面自身的 localStorage `dshmb-bridge-url` 中。

**配对码登录。** 桌面端用配对码派生密钥（PBKDF2-SHA256，100,000 次迭代，固定盐，配对码作为 AES-GCM AAD），把与二维码相同的手机侧载荷（`s`、`u`、`c`/`b`、可选空口令标记 `k`、缓存/心跳字段、`exp`）用 AES-256-GCM 封存，再以桌面 bridge 凭据通过 `POST /bridge/api/bridge/secret` 上传到中继票据。中继只在存活、未使用的票据上保存密文；`POST /bridge/api/pair/code` 仅在 `liveTicket(code)` 通过（桌面在线、未使用、未过期）时返回密文，手机本地解密后继续走原有 `registerSw` → `/api/login/bridge` 流程（保留邮箱二因子挑战）。轮换会签发新票据并丢弃旧密文；票据消费后标记已使用。原二维码载荷保持不变，旧中继/旧桌面自动退化为仅二维码配对（错误 `pairing code requires QR scan`）。

**如实说明的安全限制。** 中继负责签发并校验配对码，因此恶意或被攻陷的中继知道配对码，能在票据有效期内解开 `sealedSecret`。6 位配对码（24 位、约 1677 万种）和 5 分钟有效期也限制抵抗离线猜测的强度；PBKDF2 只能减缓、不能消除该攻击。高安全场景仍应使用二维码，若要消除此信任假设需要交互式 PAKE/ECDH 交换（本批未做）。

**会话读取缓存/增量。** Service Worker 继续在 per-pair 加密桶保存 `session/list`、`session/page`、`session/events` 快照，并发送 `x-dsh-rpc-etag: 1`。Connection RPC Host 只对 handler 结果（不含 `rpcId`）计算按需启用的 ETag，`If-None-Match` 命中时返回 304，桌面中继转发响应 ETag 头。SW 在快照旁保存 ETag 与请求语义指纹（去掉 `rpcId` 的载荷）；只有指纹匹配当前请求才带 `If-None-Match`，收到 304 时复用已解密响应并改写当前 `rpcId`。内容变化会得到新 ETag 并刷新快照。配对轮换切换 per-pair 桶并删除旧桶，设备撤销（4003）清空全部 `dshmb-*` 桶，TTL 过期后快照失效。历史原本已是增量的：`session/follow` 流式返回有界开场快照与实时事件，`session/page` 按 `beforeSeq` 向后分页；没有扩大成全量历史拉取。

**壳侧说明。** Android 壳的原生端口 origin 门仍固定为启动时配置的 relay/direct origin：在页面内切换中继后网页 UI 可用，但原生推送/生物锁端口需以对应 `relayUrl` 启动壳后才会开启。

## Alternatives considered

**中继侧 ECDH/PAKE 交换。** 它能在恶意中继面前保持盲性，但需要交互式协议、桌面密钥端点和状态变更，超出本次改动；封存密文方案更简单，并已如实记录取舍。

**SW 不做校验直接缓存完整会话。** 在线返回陈旧列表/页面会隐藏会话新增、删除或更新；按需 ETag 条件校验既保持新鲜度，又避免重复传输完整内容。

**在 web 客户端内部持久化会话列表。** 这会在客户端新增第二套持久化层，与 SW 的 per-pair 加密缓存及撤销清理职责重复；SW + RPC ETag 的组合仍收敛在隧道侧。
