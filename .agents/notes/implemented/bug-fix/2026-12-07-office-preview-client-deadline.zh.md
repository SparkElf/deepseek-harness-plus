# Agent Note: Office 预览读取带客户端截止时间

Status: implemented

[English](2026-12-07-office-preview-client-deadline.md) | 中文

## Problem

右栏 Office 预览通过 Host `officeKit.render` Remote 把 Word/PowerPoint 文件转换为 PDF，在转换字节到达前显示本地化的「文档渲染中...」指示。用户报障：一次 release 重启（plus-134 → plus-136）后该指示永不结束，而同一文件在新打开的浏览器里渲染正常。

一元 Remote 调用由其挂载令牌和调用方信号取消。Office 读取方的调用方信号是预览缓存生命周期，`connection/reset` 在重建缓存时中止它。`connection/reset` 在重连时触发，而非连接丢失时：从 Host 重启断开连接到客户端重连之间，在途的 `officeKit.render` fetch 可能在没有截止时间的情况下一直悬停，于是只要连接持续丢失，预览就一直转圈。Host 转换超时只约束 Host 实际运行的转换；它无法让一个 Host 从未收到或从未应答的 RPC 落定。

## Decision

`OfficeLimits` 新增 `timeoutMs`（默认 90000），像其他 Office 限额一样同步到浏览器。Office `read` 闭包用 `AbortSignal.any([callerSignal, deadline.signal])` 派生信号，让 `cache.read` 与一个截止时间竞争。截止时间胜出时，中止派生信号——取消 Host RPC——并抛出本地化的 `timeout` 失败，Office face 将其渲染为可重试的超时文案。调用方取消若先胜出则原样重抛，因此标签页关闭与替换保持其取消语义。计时器在 `finally` 中清除。

截止时间是客户端的落定保证，而非替代 Host 转换超时：默认值高于 Host 的 60 秒转换超时，因此 Host 侧失败通常先以其具体原因浮现。

## Alternatives considered

- **在网关处于连接丢失时中止在途一元 RPC。** 把每个一元调用绑定到连接代次能更早中止 RPC，但会改变所有 Remote 的取消契约，而不只是 Office 预览；预览本地的截止时间在不波及全局的前提下约束该症状。
- **仅依赖 Host 转换超时。** 它只约束 Host 运行的转换；跨重启丢失的 RPC 永远到不了那个超时，客户端仍会转圈。
- **在 `connection/reset` 时自动重载预览。** reset 已取消待完成读取，标签框架在源变化时重试；截止时间保证即使没有 reset 到达也能落定，而这正是报障的失败模式。

## Consequences

Host RPC 永不落定的 Office 预览会在 `office.timeoutMs` 内落到可重试超时，而不是无尽指示。正常转换不受影响：截止时间远高于正常转换延迟。配置目录与 README 记录 `office.timeoutMs`；配置目录生成器当前在基线上就因无关的 `dsh-skill` 内联配置类型而抛错，故生成目录区域待该基线失败修复后再刷新。

## Testing

`office-registration.client.spec.ts` 新增两例：一个永不返回的 Host 转换（建模为在中止时拒绝的 fetch）落定到本地化超时并中止 RPC 信号；截止时间前的调用方取消被报告为取消而非超时。`config.host.spec.ts` 覆盖新默认值及其边界。整个 `ui-sidebar-documentpreview` 套件通过，仅剩既有的 `loading-indicator` 转圈尺寸基线失败，该失败在未修改的 master 上同样存在。