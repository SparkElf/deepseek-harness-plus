# Agent Note：生成的 peer override 只指名 registry 已发布的版本

Status: implemented

[English](2026-10-06-generated-peer-overrides-name-published-versions.md) | 中文

## 问题

`resolvePeerOverrides` 把运行时家族发布的包 pin 到运行时版本，因为官方包是一同发布的。有一个不是。`@deepseek-ai/dsh-invariants` 停在 `0.2.0-rc.2`，而家族移到了 `0.2.1-alpha.1`，生成的 override 因此指名了一个 registry 不提供的版本。

manifest 照样生成、安装照样成功，因为 npm 只在有东西请求该包时才动用 override。`@sparkelf/dsh-plugin-supervisor` 把它声明为 peer，不安装 peer 的 profile 从未请求它，也就从未触到坏的 override。在工作区 profile 启用 peer 安装让请求成为现实，镜像构建随即以 `ERR_PNPM_NO_MATCHING_VERSION` 失败。

## 决策

override 生成 pass 询问 registry 哪些版本存在，并回退到插件自身范围放行的最新版本。确实发布了运行时版本的包仍取该版本，因此「一同发布」假设在成立处继续成立，不再是硬性要求。

该 pass 导出 `isPublishedVersion`，让 spec 对它产出的每个 override 断言该性质，而不是 pin 住今天已知的例外。该断言在生成时而非镜像构建时抓住问题。

## 考虑过的替代方案

**pin 住今天已知的例外。** 否决：硬编码滞后的 `@deepseek-ai/dsh-invariants` 版本只修一次观察到的滞后；导出的 `isPublishedVersion` 让 spec 对 pass 产出的每个 override 断言已发布版本性质。

**把「一同发布」假设保留为硬性要求。** 否决：落后于家族的包让生成的 override 指名 registry 不提供的版本，且直到 profile 真正请求该包安装才失败。该假设在成立处继续成立，不再是要求。

## 后果

override 生成 pass 每次生成都查询 registry，并回退到插件自身范围放行的最新版本。安装 peer 的 profile 只会触到 registry 提供的 override；滞后的包在生成时由 spec 断言抓住，而不是在镜像构建时以 `ERR_PNPM_NO_MATCHING_VERSION` 失败。
