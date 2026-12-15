---
kind: upgrade-guide
description: "publish-plus 真发布要求 frozen-apply 证据；release:rehearse 只跑 frozen-apply 这一道安装和启动检查。"
---

# Plus 发布：frozen-apply 证据要求

[English](guide.md) | 中文

## 变更

`publish-plus.mjs` 真发布以前只要求 `--boot-smoke-evidence`，而它的在线 npm 安装会当场重新解析依赖，从不使用 tarball 里随包携带的 per-edition profile 锁文件。随包锁文件的缺陷（pnpmfile 校验和不匹配、patchedDependencies 没有实际写盘、fetch 顺序不对、carrier 留在 `.ignored`）要等一轮轮生产发布后才逐个被使用者遇到。

`publish-plus.mjs` 现在要求 `--frozen-apply-evidence`，指向对同一个 tarball 运行通过 `registry-frozen-apply.mjs` 得到的记录：在隔离的 DSH_HOME mirror 里用完整的 `dsh-plus apply` 流程安装随包冻结锁文件，并检查安装结果、deploy pin 以及 boot/turn/recovery。原来的 `--boot-smoke-evidence` 要求已去掉，因为这项检查本来就走同一套启动、问答和恢复。`release:rehearse` 先跑一次缺陷汇总清单里的测试，再逐个 edition 跑这项检查作为唯一的安装和启动检查，失败会阻止 publish-plan。`--dry-run` 不需要提供证据。

## 迁移

1. 从仓库同步部署工具（`install-deploy-tools.sh --mode copy`），使构建主机上有 `registry-frozen-apply.mjs`。
2. 打包候选（`publish-plus.mjs --dry-run --pack-out <tgz>`），然后运行 `pnpm run release:frozen-apply -- --tarball <tgz> --edition <name> --evidence-out <json>`；大陆主机传 `--registry https://registry.npmmirror.com`。每个 edition 的 pin 必须已经发布。这项检查自己会按 heavy 档申请资源并加锁，不要把外层再套一层 `serial-heavy.sh --heavy`。
3. 发布时提供 frozen-apply 证据：`--frozen-apply-evidence <frozen.json>`（或 `release-wave.mjs --frozen-apply-evidence <frozen.json>`）。它绑定 tarball SHA-256；摘要不符或检查失败就拒绝发布。
4. 或者运行一次 `pnpm run release:rehearse -- --editions <list>`：它逐个 edition 跑 frozen-apply、写出证据文件，并校验真发布所要求的摘要对应关系。
