---
kind: upgrade-guide
description: "publish-plus 真发布要求 frozen-apply 证据与 boot-smoke 证据并列；release:rehearse 增 frozen-apply phase。"
---

# Plus 发布：frozen-apply 证据门

[English](guide.md) | 中文

## 变更

`publish-plus.mjs` 真发布此前只要求 `--boot-smoke-evidence`，其 online npm 安装现解析依赖，从不消费 tarball 随包的 per-edition profile 锁文件。随包锁文件缺陷（pnpmfile 校验和不匹配、patchedDependencies 未物化、fetch 时序、carrier 留在 .ignored）逐生产波才到达消费者。

`publish-plus.mjs` 现还要求 `--frozen-apply-evidence`，指名同一 tarball 的 `registry-frozen-apply.mjs` 绿跑：在隔离 DSH_HOME mirror 中以完整 `dsh-plus apply` 链消费随包 frozen 锁文件，含消费断言、deploy pin 校验与 boot/recovery。`release:rehearse` 以 `frozen-apply` phase 运行它（先统一跑一次缺陷汇总清单 specs，再逐 edition 跑门），失败 blocked boot-smoke 与 publish-plan。`--dry-run` 豁免两道证据门。

## 迁移

1. 从仓库同步部署工具（`install-deploy-tools.sh --mode copy`），使构建宿主具备 `registry-frozen-apply.mjs`。
2. 打包候选（`publish-plus.mjs --dry-run --pack-out <tgz>`），然后跑 `pnpm run release:frozen-apply -- --tarball <tgz> --edition <name> --evidence-out <json>`；大陆宿主传 `--registry https://registry.npmmirror.com`。每个 edition pin 必须已发布。门自带 heavy 步资源闸，不要在外层再套 `serial-heavy.sh --heavy`。
3. 发布带双证据：`--boot-smoke-evidence <boot.json> --frozen-apply-evidence <frozen.json>`。两者都绑 tarball SHA-256；摘要不符或断言红即拒发。
4. 或跑一次 `pnpm run release:rehearse -- --editions <list>`：它逐 edition 产出两份证据并校验真发布所强制的摘要联结。
