# 手动 patch：npm 安装的宽松 `image/offload` 回放

[English](README.md) | 中文

本目录持有一个 release 路径**不**应用的 patch。它存在，是因为使会话可读的两个修复之一没有进入 npm 安装的路径。

## 为什么是手动

`@sparkelf/dsh-patch-image-offload-hoist-replay` 是 `dsh-source` patch：它编辑 `packages/compaction/compaction-image-offload/src/`，只落在检出并重建官方源码之处。npm 安装交付 `lib/` 而无 `src/`，因此该 patch 无法在那里应用。

本 patch 针对已发布的 `lib/` 文件交付同一行为。它被刻意排除在 `patches/npm/` 与 `dshPlus.patchPackages` 之外：`patches/npm` 条目被每个 profile 安装应用，而从官方源码构建的 profile 的 `lib/` 已含修复，在那里应用会因文件已修复而失败并中止构建。

## 目标

来自 registry 的 `@deepseek-ai/dsh-compaction-image-offload`，版本 `0.2.1-rc.2`。patch 是精确内容的，因此只适用于该已发布构建。

## 应用

从被预览 profile 内的包目录：

```sh
cd <profile>/node_modules/@deepseek-ai/dsh-compaction-image-offload
git apply /path/to/image-offload-lenient-replay.patch
```

之后重启服务；模块在启动时加载。

## 它改变什么

`offloadMessageImages` 获得 `positionsAreAuthoritative`（默认 `true`），投影从 fold 窗口推导它：含 `image/hoist` 行的窗口具有依赖投影的图片位置，因此不再解析的已记录选择被跳过而非致命。不含该行的窗口保持严格行为，因此真正的写入方 bug 仍响亮失败。

## 何时退役

会话可读性修复经支持的路径到达 npm 安装时——要么官方包交付它，要么 `dsh-plus` 学会把 `dsh-source` patch 应用于已发布构建。届时删除此文件及其目录。
