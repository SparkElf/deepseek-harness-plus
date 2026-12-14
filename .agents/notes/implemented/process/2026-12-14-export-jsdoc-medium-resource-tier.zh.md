# Agent Note: verify-export-jsdoc 走 medium 资源档

Status: implemented

[English](2026-12-14-export-jsdoc-medium-resource-tier.md) | 中文

## 问题

本门经单个全仓 `ts.Program`（3424 个源文件）遍历每个非 vendored 包导出。在 serial-heavy `--light` 档（1536M 堆帽、2G/3G cgroup）下 program OOM 中止 exit 134，红掉本地 doc-sync。实测剖面：整仓 program 约 1519MB 堆 / ~1.94GB RSS，在宽裕档约 9s 完成——light 帽恰好压在活类型图之下。

## 决定

CLI 入口经 [resource-gate.ts](../../../../scripts/resource-gate.ts) 的 `gatedInvocation` 以 **medium** 档（3500M 堆、2 槽）解析自身调用。本地 Linux 宿主上，门以 `DSH_EXPORT_JSDOC_GATED=1` 递归守卫在 `serial-heavy --medium` 下重启自身；CI、非 Linux、禁用资源门、已 gated 的子进程直接进程内运行。遍历保持单个全仓 program，检测语义不变。medium 是实证支持的最小档：活图以约 2 倍余量容纳。

## 备选与否决

**把遍历分块为有界 program。** 实测否决：100 文件的块仍拉入 1689 文件 / ~2G 堆，因为 tsconfig `paths` 把每个 import 解析进共享全仓图；400 文件的块达 ~2.5G。分块倍增墙钟时间却不约束峰值内存。

**受限包公开名经每包入口 program 解析。** 实测否决：最大入口图（`packages/plus/bot-agent`）单独即占 ~1848MB 堆 / 1577 文件——本身已超 light 帽。

**不用类型检查器只做语法解析。** 否决：heritage 豁免与 import-equals 别名归类需要类型解析；纯语法遍历会漏放或误报。

**抬高 light 档堆帽。** 否决：light 预算保护并发 doc 门群；资源门的存在正是让按规模定档的工作有自己的档，而非给每个 light 子进程充气。

## 后果

本地 doc-sync 的 export-jsdoc 叶在 medium（自有 cgroup 与槽）运行，聚合其余部分仍走 light；任何档下单独 `pnpm run verify-export-jsdoc` 自升档并完成。CI 行为不变（直接进程内运行）。[verify-export-jsdoc.spec.ts](../../../../packages/core/agent/tests/verify-export-jsdoc.spec.ts) 以 CI、禁用门、非 Linux、递归守卫的负对照钉住档位决策。`materializeOfficialPackageScope` 文档化其 `omittedNames` 参数，门在全仓为绿。
