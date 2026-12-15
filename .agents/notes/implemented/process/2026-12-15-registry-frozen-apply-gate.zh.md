# Agent Note：发布链端到端预演随包 frozen 锁文件

Status: implemented

[English](2026-12-15-registry-frozen-apply-gate.md) | 中文

## Problem

发布链的三道门——CI 两个快 job、online registry boot-smoke、pack 预演——都不消费发行版随包、经 `dsh-plus apply` 链安装的 per-edition profile 锁文件。boot-smoke 用 npm 现解析安装；预演只打包＋启动。2026-12-14 personal-next-batch 波在这个盲区暴露六个缺陷（pnpmfile 校验和双模板、tsbuildinfo 残留跳 emit、thirdPartyPatches 生成期不物化、fetch 先于物化、hoisted fetch ENOENT＋carrier .ignored、projectBundleVersions carrier 解析），每个都只能等下一次生产发布消费上一个修复才暴露：五波（281→285）约九小时串行。

## Decision

**真发布必须等同一 tarball 的 frozen 消费预演绿，六缺陷族汇总在一张防丢清单里。**`registry-frozen-apply.mjs` 以 registry 构建器语义把 official sourceBase 克隆进隔离 DSH_HOME mirror，暂存候选 carrier，拷入随包锁文件，在 `serial-heavy --heavy` 下跑完整 apply，断言消费事实（apply 后随包锁文件逐字节不变、pnpmfileChecksum 与消费者 pnpmfile 一致、patchedDependencies 在场且 payload 已物化、carrier 以 tarball 版本恢复在场、bundle lock carrier 行已解析、check-deploy-pins PASS），并经 boot-smoke 共享的 `bootTurnRecovery` 完成 boot/turn/recovery。`publish-plus.mjs` 真发布要求 `--frozen-apply-evidence` 与 `--boot-smoke-evidence` 并列，两者都绑 tarball SHA-256；`--dry-run` 豁免。`rehearse-release.mjs` 以 `frozen-apply` phase 先跑一次清单 specs 再逐 edition 跑门，失败 blocked boot-smoke 与 publish-plan。`registry-flow-inventory.json` 汇总六族的修复提交、spec 锚点、负对照与源 marker；`registry-flow-inventory.spec.ts` 在任一者或门接线丢失时红——patch-drop 事故的丢失模式应用到安装链。门不拥有任何修复逻辑：apply 的 fetch/物化/恢复链仍归 install-merge 各决策所有。

## Alternatives considered

**每 PR hosted CI 镜像 job。**否决：CI 刻意两个快 job、15 分钟帽；每 PR 一次完整 official build 太重。预演在发布前本机 serial-heavy 下跑，清单 specs 走正常 unit 车道。

**把 online boot-smoke 扩成消费随包锁文件。**否决：它的 npm 安装路径按设计现解析，这正是它证明 registry 可安装性的方式。改造它会替换该证明而非补上缺失的 frozen 证明；两道门现在覆盖两种消费模式。

**把六族 spec 重写成一个套件。**否决：每个修复 PR 拥有自己的 spec 与负对照。汇总只在 manifest 里锚定它们，spec 所有权与防丢守护分离。

## Consequences

- 随包锁文件缺陷在发布前预演红，而非晚一个生产波。
- 发布操作者为同一 tarball 产两份证据；`release:rehearse` 一趟产出并联结两者。
- re-fork 或清理丢修复 marker、负对照测试或门接线，inventory spec 红。
- 门的 heavy 步占独占 heavy 槽；生产构建链优先，lead 协调排队。
- F5 inventory marker 按现状命名两构建器恢复副本：[carrier staged-dep 所有权决策](2026-12-15-carrier-staged-dep-ownership.zh.md) 已把它们降为标注重复所有权债的 belt-and-braces 副本，去重批删除它们时须同批把 F5 marker 改指 apply 单一恢复点。

## Testing

`registry-frozen-apply.spec.mjs` 以负对照证明每条消费断言与每种证据拒绝；`registry-flow-inventory.spec.ts` 钉 manifest、spec 锚点、marker 与门接线。mutation 实证：删 tsbuildinfo clean（F2）、fetch 改 hoisted linker（F5）、删 `restoreStagedCarrier` 调用（F6），各使所属族 spec 与 inventory marker 红；恢复后全绿。完整 `release:rehearse --editions personal` 证据跑归档 `/root/.dsh/evidence/gov-ad-frozen-gate/`。

## Related

- [install-merge 回归 apply](2026-12-14-plus-install-merge-return-apply.zh.md) 拥有本门预演的 apply 单链。
- [install-merge 波锁文件 ABI 门](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 拥有随包锁文件生成契约。
- [carrier staged-dep 所有权](2026-12-15-carrier-staged-dep-ownership.zh.md) 拥有本门断言的暂存 carrier 保证（apply 单一拥有恢复；构建器副本为标注重复、待去重）。
- upgrade guides：[pnpmfile 单一源](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-pnpmfile/guide.zh.md)、[npm 补丁物化](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-npm-patches/guide.zh.md)、[物化后 fetch](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-fetch-after-materialization/guide.zh.md)、[isolated fetch 与 carrier 恢复](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.zh.md)、[暂存 carrier 解析](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-staged-carrier-resolution/guide.zh.md)、[发布 frozen-apply 证据](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-publish-frozen-apply-evidence/guide.zh.md)。
