# Agent Note: 基线 seat 与 session-panel 测试跟随已发布的持久化与全局面板语义

Status: implemented

[English](2026-12-14-baseline-specs-follow-shipped-semantics.md) | 中文

## Problem

master 上有九个测试跨版本持续红灯：`packages/client/ui-sidebar-right/tests/seat.client.spec.tsx` 四个、`packages/client/ui-session-panel/tests/visibility.client.spec.ts` 一个、`packages/client/ui-session-panel/tests/section-order.client.spec.ts` 一个、`packages/client/ui-sidebar-right/tests/apply.client.spec.ts` 三个。它们断言的是产品早已有意改掉的行为：store 每次变更同步写 localStorage，全局面板激活时右栏隐藏其 Session 内容并撤销其在屏命名，以及一套已被 dockkit tab 菜单取代的插件自有 `sidebar.close` 右键菜单注册。这组红灯掩盖了这些文件里真正的回归，迫使每个批次都携带基线失败集 diff 来证明零回归。

## Decision

九条断言跟随已发布语义；不改产品代码。

两个持久化 spec 在读存储前先推进 store 引擎已文档化的尾随防抖：move 或 toggle 之后 `vi.useFakeTimers()` 并 `vi.advanceTimersByTime(300)`，再断言 localStorage 与 rehydrate，`afterEach` 以 `vi.useRealTimers()` 兜底恢复。防抖契约本身——一串变更一次尾随写入、`pagehide` 与标签页隐藏 flush、`flush()`/`cancel()`——由 [GenUI 按键卡顿修复](../bug-fix/2026-12-07-genui-question-input-keystroke-lag.zh.md) 拥有，并由 `packages/client/store/tests/store.client.spec.ts` 覆盖；消费方 spec 观察的是落盘值，不是窗口内部。

四个 seat spec 跟随右栏已发布的全局面板行为：`RightbarRoot` 不再以 `activePanelId === null` 门控 Session 内容，插件只要有 Session 被选中就命名其为在屏，因此右栏在全局面板旁保持可用、可寻址（[窄帧让位 Note](../bug-fix/2026-12-09-mobile-panel-routing-yield.zh.md) 记录了桌面几何不变）。重对齐后的测试断言：全局面板旁 Session 内容保持展示、记录的 layout 原样保留；`mounted` 持续命名该 Session，Conversation opener 随 Conversation 退场、返回时开入同一 Session 的 store；opening 标记在全局面板往返后持续到其 transition 结束，而随 Session 离屏会取消 slide、返回时条目原位呈现；reveal glow 在全局面板旁继续播放，隐藏的 Session 结束其 glow、不复播、丢弃同 commit 内隐藏的请求、后装的挂载不补播。

会话切换场景以 `keepMounted: true` 挂载 seat。资源 tab 不是 content tab（`isContentTab` 匹配 `openContent` 地址），无保留时切换会话会修剪该 Session 的 view、面板直接卸载而非隐藏；保留使 view 保持挂载，断言观察的是隐藏但保留的路径——opening 标记经渲染期 active 检查清除，glow 经其 effect cleanup 结束。

`apply.client.spec.ts` 的三条接线红灯跟随同一在屏语义与 kit 拥有的 close 手势。在屏命名测试断言选中的 Session 在全局面板旁保持命名，仅在无 Session 选中时撤销命名。seat 接线测试断言全局面板旁被命名 Session 的 surface 仍响应 `toggleExpanded()`，而 `no session surface is mounted` 守卫仅在无 Session 选中时触发。tab 菜单测试断言插件当前的右键菜单面：tab 目标只解析出 embedder 注册——插件注册 `sidebar.close` 图标与 `tab` 内容 seat，但不注册任何自有 close 动作，因为 close 手势由 dockkit tab 菜单拥有（[停靠基础设施 Note](../../archived/feature/2026-09-04-right-sidebar-docking-infrastructure.md) 记录右键菜单携带 close 加 embedder 项）。旧 `sidebar.close/others|right` 动作所检验的可关闭集合与失效锚点逻辑仍由其当前拥有者覆盖：`service.client.spec.ts` 断言 `menuTabs`/`closeIn`（含移动后的锚点解析为空），seat 与 dockkit spec 断言 kit 菜单的 close 与 dismiss。

## Alternatives considered

**为停靠偏好与 section 顺序恢复同步写入。** 否决：防抖是所有持久化 store 的引擎级有意契约，其 `pagehide`/标签页隐藏 flush 已覆盖刷新与关闭；给两个 store 开豁免会重新引入逐变更序列化写入，并割裂持久化语义。

**在 `RightbarRoot` 恢复全局面板隐藏。** 否决：右栏在全局面板旁保持可用是已发布的决策——以 `activePanelId === null` 门控只会让栏内渲染为空，窄帧让位已拥有小视口场景。恢复隐藏会让桌面端知识库旁的右栏变空。

**删除这九个测试。** 否决：各自拥有别处没有的覆盖——经第二个插件实例的持久化往返、opener 开入被命名 Session 的 store、opening 标记的完整生命周期、glow 的一次性与仅在屏保证、在屏命名与 toggle 守卫、以及仅 embedder 的 tab 菜单面。重对齐把这些覆盖保留在当前行为上。

**恢复插件自有的 `sidebar.close` 右键菜单注册。** 否决：close 手势已按设计移到 dockkit tab 菜单，服务层保留可关闭集合逻辑；复活第二套 close 动作注册会与 kit 菜单重复，并重新割裂停靠基础设施决策已统一的 close 面。

## Consequences

九个基线红灯消失，spec 断言产品实际发布的行为；会话切换的命名时序危险仍有其独立且未改动的守卫（`names the arriving Session before a Conversation opener acts in the commit that switches Sessions`）。本次仅改测试：无包源码、产物或版本变化。这些 spec 现在以断言记录：右栏的全局面板行为是纯展示推导而非记录的收起，tab 右键菜单携带 embedder 项而 close 由 kit 拥有。

## Testing

三个原红文件 `vitest run --maxWorkers=1` 82/82 通过；`apply.client.spec.ts` 11/11 通过；`ui-sidebar-right` 与 `ui-session-panel` 两包全套 485/485 无失败通过。对 master 基线的失败集 diff 在 only-in-mine 侧为空（九条基线红全消、零新增）。隔离 `:3091` 载体上经共享 verify-kit 的 ego-browser 实机验收以归档截图证明了核心行为变更：插件全局面板占据中栏时，右栏在其旁保持展示且开放（`sidebar-beside-plugins-panel-desktop.png`，`sessionHidden:false panelOpen:true`）。停靠偏好、section 顺序、reveal glow 的实机走查未完成：多次运行中隔离载体不稳定——verify-kit page fixture 的 `taskSpace()` 调用间歇失败（而独立创建 space 仍可用），且载体的工作区/会话选择在面板 toggle 渲染前超时。这三项行为仍由重对齐单测覆盖，其行使真实 store 引擎（防抖推进与 rehydrate）及真实生产组件与服务。证据归档于 `/root/.dsh/evidence/baseline-reds-fix/` 与 `/root/.dsh/evidence/baseline-reds-accept/`。

## Related

- [全局面板接管窄壳视口](../bug-fix/2026-12-09-mobile-panel-routing-yield.zh.md)
- [GenUI 提问输入按键卡顿](../bug-fix/2026-12-07-genui-question-input-keystroke-lag.zh.md)
- [右栏停靠基础设施](../../archived/feature/2026-09-04-right-sidebar-docking-infrastructure.md)
- [Session 面板让位](../../archived/feature/2026-11-16-session-panel-makes-room.md)