# Agent Note: 移动 P1 推送全链、生物锁、离线缓存、自适应心跳

Status: implemented

[English](2026-12-11-mobile-p1-bridge-experience.md) | 中文

## 问题

P0 落地了桥契约与三端壳骨架，推送/生物槽为空。推送契约侧已就绪（平台闭集、注册路由常量、注册体校验、投递接口），但无任何实现：中继没有注册路由、没有 token 存储、没有发送器；桌面不订阅任何事件；壳没有 provider。手机没有本地访问锁、没有离线视图，固定心跳与蜂窝 NAT 超时相冲。

## 决策

**事件源。** 桌面插件以 `{ prepend: true, global: true }` 观察 `approval/request` 瀑布并原样调用 `next()`。SDK 应答者会 claim 请求（返回裁决而不调 `next()`），普通注册的观察员排在其后会被短路收不到；prepend+global 保证通知先于 claim 发出。审批服务在瀑布分发前裁决 `allow`/`never` 策略，自动批准的请求不产生通知；只有真正进入应答链的请求才通知。turn 结束映射 `completed → turn-done`、`error → turn-failed`，其余结束原因静默。header origin 为 `subagent` 的会话不通知，一次用户任务不会扇出成委派轮次刷屏。

**notify 帧。** 每个已配对设备一帧：外层 `{id: deviceId:nN, push: {kind}, blob}`，blob 是 E2EE 完整事件。中继校验闭集 hint、触发平台投递、用 `omitPushHint` 剥离 `push`、其余盲转发。手机 SW 把 id 无 pending 入口的帧当 notify 候选：解密后把携带 `notify` 标记的 payload 投给窗口客户端；无标记的过期响应照旧丢弃。除契约的 `push` 外不引入新的外层字段。

**投递 provider。** FCM HTTP v1（service-account JWT → OAuth → messages:send）、APNs p8（ES256 provider JWT，复用一条 HTTP/2 会话）、Push Kit REST（AGC client_credentials → messages:send）。payload 只含种类级文案加一个 `kind` data 字段供点按回壳；会话 id、标题、内容绝不进入网关 payload。`invalid-token` 结果经 `UserStore.clearPushToken` 清除存储 token；设备撤销连记录带 token 一并删除——唯一 owner，无第二撤销路径。provider 由部署环境启用（SMTP/WeChat 模式）；缺省组保持禁用并公告。

**心跳。** 手机 SW 按档发送应用层 `{heartbeat: true}` 帧（默认 Wi-Fi 30s、蜂窝 50s+抖动；值由桌面 Config 随配对 QR 下发）。中继确认但不路由，超过 `idleTimeoutMs`（默认 150s ≥ 2×最大档+余量）无活跃即以 4002 关闭；协议 ping 计为活跃。连续两个周期无 ack 即蜂窝静默死亡：SW 主动关闭重连。guard 的 `page-visible` 触发急切重连，不等档位。桌面 ping 间隔是 Config（`heartbeatMs`+抖动），每拍现读。

**离线缓存。** 第二个 per-pair CacheStorage 桶存 `session/list`、`session/page`、`session/events` 响应的加密快照，键为路径+会话 id，密钥由配对材料经 HKDF 不同 label 派生。快照按配置裁剪消息数、按配置会话数剪枝；TTL 默认 7 天。中继不可达时，缓存读回放并改写为当前请求的 `rpcId`（RPC 客户端校验关联 id），其余 API 一律 503 只读错误，应用 WS 建连失败同样置离线态。撤销（4003）删除全部 `dshmb-*` 桶。桌面 Config `offlineCache` 默认开并随 QR 下发；警官 profile 置关，会话文本不落手机。配对预取 HTML 壳与其声明资产；资产计划另对 `/plugins/` 路由 cache-first（modules 启动束走 `??` combo URL，路径不以 `.js` 结尾，单靠扩展名探测会漏），SW 并按 pair 缓存中继直服的静态桥脚本（guard/socket-client/pwa-install/client），离线重载仍能启动 guard。离线横幅为尽力而为：应用连接可能跑在绕过页面 SW 的 worker 里，SW 侧离线标志未必置位，但缓存壳仍会启动。

**生物锁。** 锁在页侧（SW 注入每个中继页的 guard 脚本，landing 页同样 served），驱动原生 `biometric.*` 端口：Android 仅 BiometricPrompt BIOMETRIC_STRONG，iOS 仅 LAContext 生物识别，鸿蒙 userAuth ATL3。冷启动（sessionStorage 判定）在有生物能力且已录入时必锁；后台返回超过 `biometricIdleLockSeconds`（壳 Config，经 `app.getInfo` 额外字段暴露）重新上锁。拒绝映射契约 `denied` 码并提供重试。锁只门本地访问——绝不替代或销毁 E2EE 配对。无生物能力设备降级为现状无锁。

**契约加法。** `network.state {type}` 是版本 1 的加法事件：无检测器的壳不发，页面默认 Wi-Fi 档。适配层缓冲最近 payload 并在订阅时回放；壳在每次 `app.getInfo` 握手后重发当前状态。三端 wire 镜像与一致性测试携带新闭集词汇。

**打包。** 壳契约包保持 private；中继将其 bundle（`noExternal`），发布产物自包含；中继 bin 由 `src/index.ts` 改为构建产物 `lib/index.js`（仓库 built-lib bin 约定）。源码仓部署不受影响。

## 曾考虑的替代方案

**普通注册的审批观察员。** 在 `approval/request` 瀑布中排在 SDK 应答者之后的观察员会被短路——应答者 claim 请求（返回裁决而不调 `next()`），`approval-needed` 永不发出；只有 `{ prepend: true, global: true }` 保证通知先于 claim 发出。

**Web Push 作为投递通道。** GeckoView 与壳内 WKWebView 不支持 Web Push（P0 设计稿风险清单已记录），三事件改走 FCM/APNs/Push Kit 原生通道；降级功能矩阵声明不使用 Web Push。

**网关推送 payload 携带会话内容。** 标题或消息文本经 FCM/APNs/Push Kit 发送会暴露给中继与平台网关。闭集 `{kind}` hint 加 E2EE blob 把内容挡在外面；契约校验函数拒绝任何额外外层字段，因此没有任何会话内容能搭乘推送通道。

**WebAuthn 平台认证器做本地锁。** 平台认证器在壳内不可用（P0 设计稿风险清单已记录），锁改驱动原生 `biometric.*` 端口。

**固定心跳间隔。** 单一间隔面对所有网络与蜂窝 NAT 超时相冲；分级 Wi-Fi/蜂窝档位+抖动与两周期无 ack 重连改为据此判定蜂窝静默死亡。

**离线接受写入。** 已批设计决策点是离线只读：缓存读以当前 `rpcId` 回放，其余 API 一律 503 只读错误。

## 后果

推送经原生通道到达锁屏或已杀进程的壳，网关 payload 只含平台、设备 token 与事件种类。离线冷启动从加密缓存启动应用（组合态验收记录 `offlineBooted: true`），撤销删除全部 per-pair 桶。审批通知先于 SDK 应答者 claim 发出。

平台生物/推送 API 与 Push Kit 网关仍待真机实测；验收证据覆盖中继/SW/桌面全链，生物锁为 mock 门闩。离线横幅尽力而为：应用连接可能跑在绕过页面 SW 的 worker 里。离线只读，警官 profile 保持缓存关闭使会话文本不落手机，无生物能力设备降级无锁。投递 provider 需部署环境组；缺省组保持禁用并公告。

## 验证

中继 wire spec（注册闭集+鉴权、hint 投递/剥离/拒绝、invalid-token 与撤销清 token、心跳 ack、idle 4002+保活）、SW vm spec（快照/回放/rpcId 改写/写拒绝/撤销即清/警官关、notify 消费、分级心跳+离线暂停）、契约 spec 与三端一致性测试、真实组合桌面全链 spec（cordis+真实中继+已配对手机）。平台生物/推送 API 与 Push Kit 网关按设计证据局限仍待真机实测。
