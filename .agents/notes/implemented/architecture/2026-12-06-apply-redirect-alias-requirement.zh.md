# Agent Note：apply 接受 profile 依赖需求的 redirect alias 拼写

Status: implemented

[English](2026-12-06-apply-redirect-alias-requirement.md) | 中文

## 问题

`ensureProfile` 把重定向官方包物化为 `npm:@sparkelf/<pkg>@<version>`，而 plus manifest 的 edition 需求表携带 plain 版本。`writeProfileRequirements` 对 alias 拼写抛错，由 edition 忠实 profile 构建的 mirror 因此无法 apply。

## 决策

`writeProfileRequirements` 经 `isRedirectAlias` 接受 alias 形式：两种拼写安装同一补丁分布，需求检查放行任一拼写。由 edition 忠实 profile 构建的 mirror 可干净 apply。

## 考虑过的替代方案

**继续拒绝 alias 拼写。** 此前行为对 `npm:@sparkelf/<pkg>@<version>` 形式抛错。否决：alias 与 plain 版本指名同一补丁分布，拒绝只会挡住 edition 忠实的 mirror，并不保护安装。

## 后果

需求检查感知拼写：只要 edition 需求表仍携带 plain 版本，后续收紧 `writeProfileRequirements` 就必须继续放行 redirect alias。
