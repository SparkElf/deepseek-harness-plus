# Agent Note: verify-kit 载体挺过 ego space 竞态、blank session chrome 隐藏与 WSL 截图目录

Status: implemented

[English](2026-12-14-verify-kit-carrier-stability.md) | 中文

## Problem

baseline-reds 验收（PR #935）在隔离 `:3091` 载体上有三项实机走查跑不完。page fixture 的 `taskSpace(name)` 间歇性报 `Task space does not exist`，而独立建 space 仍正常；fresh blank session 会隐藏头部 chrome，工作区/会话选择在面板 toggle 渲染前就超时。修复载体后的复跑又暴露出两个被不稳定掩盖的确定性根因：已提交任务把 ego 异步 `page.url()` 的 Promise 直接传给 `goto`；选择流无条件等待右栏 expand 按钮，而右栏展开/收起状态跨运行持久化在浏览器 profile——已展开的右栏永不渲染该按钮。另一处，deploy-reconcile 批实证了 `shotSet` 的路径缺陷：任务传 WSL 绝对证据目录，但跑在 Windows ego 侧，`/root/...` 在那里是驱动器相对路径，截图落进 `C:\root\.dsh\evidence\...`，WSL 证据目录为空（eight-facet 帧只能手工拷回；两份拷贝 sha256 完全一致）。

## Decision

三处载体修复，都在 `scripts/deploy/verify-kit/`，不改产品代码。

`ego-space.mjs` 拥有 task-space 解析。`resolveTaskSpace(name)` 先复用后创建：列出 spaces、按名匹配、按数字 id 依 ownership 恢复（`user` → `claimTaskSpace`、`agentDelegatedToUser` → `takeOverTaskSpace`、agent 持有 → `taskSpace(id)`），即 ego 官方指南的恢复顺序。已结束的 space 可能短暂仍以 agent 持有出现在列表里；当 `taskSpace(id)` 报 ego 的「task has ended」硬停错误时，解析器按该错误自身给出的处方 claim 该 space。无匹配才经 `taskSpace(name)` 创建。有界的三次尝试每次都重新列表，与其他进程竞态的创建会在下一轮收敛为复用；持续性失败仍携最后一个错误抛出。重试只放在观测到瞬时注册表失败的 ego 外部供应商边界，不包确定性本地测试。`page` fixture 经它解析 space。

`flows.mjs` 拥有会话选择与 chrome 就绪。`openSessionChat` 等待会话行与右栏两种状态之一——收起时的 expand 按钮或已展开的面板（展开/收起状态跨运行持久化在浏览器 profile）——不用固定 sleep。`openRightSidebar` 仅在右栏收起时按 expand 按钮并等待面板打开。`revealSessionChrome` 仅在面板 toggle 缺席时经 ego `keyboard.insertText` 发一条 composer 消息，然后等待 toggle 渲染；chrome 已可见则原样保留、不发消息。`tests/baseline-reds-accept.mjs` 组合这些流，替换手写选择与 `execCommand` reveal，并把 ego 异步 `page.url()` await 后再交给 `goto`。

`shot.mjs` 在 Windows 运行侧把 WSL 绝对 `dir` 经 `paths.mjs` `readablePath` 映射为 UNC，字节落在 WSL 文件系统、从 WSL 侧原路径可见；UNC 目录无论宿主运行侧一律按 Windows 风格拼接。回执保留调用方的 `dir` 形态，WSL 侧消费方（`archiveShots`、证据记录）在 WSL 路径读到同一份字节。Windows 目录与 UNC 目录原样通过，WSL 运行侧从不转换。

`flows.resetCarrierStorage` 每轮经 CDP `Storage.clearDataForOrigin` 清空载体 origin 的 localStorage。ego 浏览器 profile 跨运行持久化 DSH 布局与偏好键（右栏 tab、面板模式、停靠偏好），"fresh" session 否则会继承先前布局、走查读到陈旧状态；应用内 `localStorage.removeItem` 会被 store 在 reload 时的 pagehide flush 覆盖而失效，而在尚未发生改动的登录页上做 CDP origin 清空能挺过下一次 reload。验收任务还把会话面板经 toggle 归一到可见态（面板仅在布局有余量时停靠、右栏展开时改 overlay，两种模式都渲染 roster），并把 ego 异步 `page.url()` await 后再交 `goto`。

## Alternatives considered

**只重试 `taskSpace(name)` 不复用。** 否决：space 名唯一，崩溃残留的 space 会永久挡住创建；先复用也避免同一任务多轮运行累积 space。

**`shotSet` 对 WSL 目录直接报错、让调用方自己转换。** 否决：任务合法地命名 WSL 证据目录，且 kit 已在 `paths.mjs` 拥有双运行侧路径转换；在截图边界转换保持唯一转换归宿，不把 UNC 民间知识推给每个任务。

**先落 Windows 临时目录再拷回 WSL。** 否决：UNC 写入在 kit 内已有实证（storageState 文件、模块 import），中转目录平添生命周期而无收益；探针证实 ego screenshot 直接写 UNC 路径。

**选择前固定 sleep 等 chrome。** 否决：toggle 选择器本身就是就绪信号；sleep 让负载决定竞态结果，正是原超时的出现方式。

## Consequences

验收运行挺过 ego 瞬时 space 注册表失败与 blank session chrome 隐藏；WSL 目录截图从 WSL 侧直接可见，无需手工拷回。spec 拥有负对照：重试收敛与有界持续失败、按 ownership 分支的复用、chrome 等待（toggle 永不渲染仍 fail）、以及拒绝 Windows 侧驱动器相对截图路径的映射守卫。WSL 目录的 `shotSet` 回执现在命名 WSL 路径；曾假设回执路径总在 Windows 侧的消费方须按回执的 `dir` 形态读取。

## Testing

kit spec 套件在 `serial-heavy.sh --light` 下以 `--maxWorkers=1` 跑 8 文件 93/93 全绿，含新增 `shot.spec.mjs`、`ego-space.spec.mjs`、`flows-session-chrome.spec.mjs`。映射守卫在修复前先证负对照：同一 spec 对未修复 `shot.mjs` 跑，四条路径映射测试红（观测到驱动器相对截图路径）。经修复后 kit 在隔离 `:3091` 载体的实机证据（r10 轮，四走查全绿）：全局面板旁右栏、停靠偏好跨刷新（`off:false → on:true` 挺过 reload）、section 顺序 rehydrate 三走查通过并归档截图；专用 WSL 目录探针的 ego 侧截图回执与 WSL 侧文件 sha256 一致。两条半链如实披露不假证：reveal glow 走查实机证明首次 reveal（文件行打开预览 tab），但重复 reveal 发光需被 reveal 的 tab 已是活动 tab——`flashShowing` 仅在此时发光，从收起树点行必然切 tab、按设计不发光；保持树可见的手势（浮动/分屏 files pane）需要 dockkit tab 上下文菜单，该菜单在本载体程序化派发下打不开；flash 契约仍由 `seat.client.spec.tsx` 对真实组件与服务覆盖。section 顺序走查披露 fresh web profile 新会话仅 Environment 一节（`orderChangeObservable:false`），多 section 拖拽半链归 `section-order.client.spec.ts`。证据归档 `/root/.dsh/evidence/verify-kit-stability/` 与 `/root/.dsh/evidence/baseline-reds-accept/`。

## Related

- [Shared verify-kit owns UI acceptance](../process/2026-12-07-verify-kit-shared-acceptance.zh.md)
- [Baseline seat and session-panel specs follow the shipped persistence and global-panel semantics](../testing/2026-12-14-baseline-specs-follow-shipped-semantics.zh.md)
