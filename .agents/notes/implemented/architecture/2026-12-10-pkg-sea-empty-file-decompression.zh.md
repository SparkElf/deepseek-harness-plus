# Agent Note: 为 pkg SEA 空文件解压钳制输出长度下限

Status: implemented

[English](2026-12-10-pkg-sea-empty-file-decompression.md) | 中文

## Problem

`python runtime / release-shaped matrix` CI 检查在 `scripts/smoke-python-runtime.py` 的 `smoke_sdk_authoring` 失败：`result.final_response` 为空字符串，`final_response == EXPECTED_TEXT` 断言以空消息抛错。该 turn 以 `finish_reason="error"` 结束且没有任何模型请求；持久化的 `turn/end` 原因是 `The value of "options.maxOutputLength" is out of range. It must be >= 1 and <= 9007199254740991. Received 0`。

打包可执行文件由 `@yao-pkg/pkg --sea` 构建。其 SEA 引导（`prelude/sea-bootstrap.bundle.js` 的 `SEAProvider.readFileSync`）用清单声明的未压缩大小 `meta.size` 作为 `maxOutputLength` 解压每个归档文件。闭包中存在合法的空 JavaScript 文件——纯类型包，例如 `zod` 导入的 `@standard-schema/spec/dist/index.js`，以及若干 `hono` 类型模块。空文件的 `meta.size` 为 `0`，而 Node 的 `zlib` 拒绝 `maxOutputLength: 0`（要求 `>= 1`）。因此加载任何空文件都会抛错，agent turn 在首次模型请求前就出错，SDK 投影出空的 `final_response`。

该失败仅出现在压缩构建。`--compress None` 以未压缩形式存储文件，`SEAProvider` 跳过解压，空文件正常加载；`Brotli`、`GZip`、`Zstd` 都会解压，也都失败。构建脚本默认 `Brotli`，这正是 CI 失败而未压缩本地构建通过的原因。node 模式载体（同一闭包上的纯 Node）也通过，因为它从不进入 SEA 解压路径。

## Decision

`@yao-pkg/pkg@6.21.0` 补丁把解压上限钳制到至少一字节：`meta.size >= 0 ? Math.max(meta.size, 1) : null`，同时作用于活的 `SEAProvider.readFileSync` 代码与 SEA 注入的内嵌引导字符串。空文件的压缩帧解压为零字节，可容纳在一字节上限内，于是文件作为空缓冲区加载。非空文件仍按其声明大小精确封顶，保留上游注释所述的清单有界分配守卫。

修复落在既有的 `patches/@yao-pkg__pkg@6.21.0.patch`（用 `pnpm patch-commit` 重新生成），与已经承载 `patchChildProcess` 移除的是同一机制。不改任何 smoke 断言、快照基线或 SDK 投影：authoring 场景语义保持完整，空 `final_response` 是真实的打包运行时回归，而非快照漂移。

## Alternatives considered

把构建默认改为 `--compress None` 可完全绕开解压路径，但可执行文件体积约翻倍，且放弃了发行版依赖的压缩；这是掩盖缺陷而非修复。从 pkg 资产 glob 中排除空文件会破坏导入这些文件的纯类型包的模块解析。把 smoke 断言改为容忍空 `final_response` 会削弱测试并掩盖真实的运行时失败。钳制上限对每种压缩编解码器都修复了实际缺陷，同时保留分配守卫与测试语义。

## Consequences

- 压缩（`Brotli`/`GZip`/`Zstd`）单文件构建能正确加载闭包中的空文件；`smoke_sdk_authoring` 在 Brotli 可执行文件上三种技能模式（default、replacement、disabled）全部通过，`sdk-default` 通过。
- 清单有界的 `maxOutputLength` 守卫仍把非空文件封顶在其声明大小；只有零大小情形放宽到一字节。
- 任何 pkg 版本升级都必须把补丁同时重新应用到活代码与内嵌引导字符串，因为 SEA 注入的是内嵌副本。

## Verification

- 在未打补丁闭包构建的 Brotli 可执行文件上复现空 `final_response`（`finish_reason="error"`、`maxOutputLength … Received 0`）；同一闭包的 node 模式载体与未压缩可执行文件通过。
- 打补丁后，Brotli 可执行文件在三种 authoring 模式均返回 `final_response == "runtime smoke ok"`、`finish_reason="completed"` 与两次模型请求；`--scenario sdk-default` 通过。
- 完整 `--scenario all` 运行与 arm64 矩阵由 CI 覆盖；本地全套执行受 office/primary 资源下载限制。

## Related

- [单文件可执行 SDK 运行时发行](2026-07-10-single-file-executable-sdk-runtime-distribution.zh.md)
