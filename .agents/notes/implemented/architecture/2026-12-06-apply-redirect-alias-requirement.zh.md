---
kind: architecture
status: implemented
date: 2026-12-06
---
# apply 接受 profile 依赖需求的 redirect alias 拼写

`ensureProfile` 将重定向官方包物化为 `npm:@sparkelf/<pkg>@<version>`，而 plus manifest 的 edition 需求表携带 plain 版本。两种拼写安装同一补丁分布，故 `writeProfileRequirements` 经 `isRedirectAlias` 接受 alias 形式而非抛错。由 edition 忠实 profile 构建的 mirror 因此可干净 apply。
