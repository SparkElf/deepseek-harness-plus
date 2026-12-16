# 为什么需要资源围栏？

Agent Test Kit 有意提供强默认的本地运行策略：参考配置通过 `serial-heavy.sh` 把重任务包进 cgroup v2 资源预算，并用 `NODE_OPTIONS` 限制 JavaScript 堆上限。

## 工具级限制覆盖什么

| 控制项 | 作用范围 | 实际限制 |
|---|---|---|
| Vitest `maxWorkers` | Vitest worker 进程 | 测试 worker 数量 |
| `NODE_OPTIONS=--max-old-space-size=N` | V8 old-space 堆 | JavaScript 堆，不是总 RSS |
| `tsc` / `tsrs` 参数 | 编译器进程 JS 堆 | TypeScript 进程堆 |

这些都是工具层、合作式的设置。它们管不住打包器/原生 addon 的 native 内存、全部子进程、CPU 占用，也管不住多个并发 Agent 会话加在一起的总资源。

## cgroup 围栏补充什么

在支持 cgroup v2 与 `systemd-run` 的 Linux 宿主上，每个重任务都在一个临时 scope 里执行：

- `MemoryHigh` / `MemoryMax` —— 对整个进程树做内存回收和硬上限；
- `MemorySwapMax` —— 限制 swap 增长；
- `CPUQuota` —— 限制 CPU 占用，保证宿主和正在运行的服务仍有响应；
- `OOMPolicy=kill` —— 只杀当前 scope，不让内核挑一个无关进程；
- wrapper/scope 结束时整体清理进程树。

本机 wrapper 还叠加了 `flock` 槽位和 `MemAvailable` 准入检查，防止多个任务各自不超限、加起来把宿主拖垮。

## 参考分档

| 档位 | 用途 | 内存软限/硬限 | swap | CPU | Node 堆 | 槽位 |
|---|---|---|---|---|---|---|
| `--light` | focused 单测、单包 typecheck、文档校验 | 2G / 3G | 256M | 200% | 1536M | 最多 3 |
| `--medium` | 单包 bundle/build-web、多文件 spec | 3.5G / 4.5G | 512M | 300% | 3072M | 最多 2 |
| `--heavy` | 全仓 build/typecheck、镜像、重闭环 | 6G / 8G | 1G | 400% | 4096M | 独占 1 |

在不支持 cgroup v2 或 `systemd-run` 的宿主上，可以设置 `DSH_DISABLE_CGROUP=1`，仅带 Node 堆上限直接运行。Windows 侧的 ego-lite 浏览器不在 WSL cgroup 账本内，它的生命周期由载体 runner 管理。