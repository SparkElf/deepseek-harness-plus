# Agent Note：发布前用随包锁文件完整试装一遍的检查

Status: implemented

[English](2026-12-15-registry-frozen-apply-gate.md) | 中文

## Problem

发布流程原有的三项检查——CI 的两个快速 job、在线 registry boot-smoke、打包试运行——都没有使用发行版随包携带、通过 `dsh-plus apply` 安装的 per-edition profile 锁文件。boot-smoke 用 npm 现场解析依赖安装；打包试运行只打包并启动。2026-12-14 personal-next-batch 这一轮在这个盲区里暴露了六个缺陷（pnpmfile 校验和两套模板、残留 tsbuildinfo 导致跳过 emit、thirdPartyPatches 在生成时没有实际写盘、fetch 早于补丁写盘、hoisted fetch ENOENT 加 carrier 进 `.ignored`、projectBundleVersions 找不到 carrier），每个缺陷都要等下一次生产发布使用上一项修复时才暴露：五轮发布（281→285）前后约九小时串行等待。

## Decision

**真正发布前，必须先用同一个 tarball 在冻结安装模式下完整试装一遍并通过；六类缺陷汇总在一份防止修复丢失的清单里。** `registry-frozen-apply.mjs` 按 registry 构建器的方式把 official sourceBase 克隆到隔离的 DSH_HOME mirror，暂存候选 carrier，拷贝随包锁文件，在 `serial-heavy --heavy` 下运行完整的 apply，并验证这些结果（apply 后随包锁文件逐字节不变、pnpmfileChecksum 与使用方的 pnpmfile 一致、patchedDependencies 存在且补丁内容已写到磁盘、carrier 以 tarball 版本恢复、bundle lock 中 carrier 行已解析、check-deploy-pins 通过），再通过 boot-smoke 共享的 `bootTurnRecovery` 完成 boot/turn/recovery。`publish-plus.mjs` 真发布要求 `--frozen-apply-evidence` 与 `--boot-smoke-evidence` 并列，两者都绑定 tarball SHA-256；`--dry-run` 豁免。`rehearse-release.mjs` 以 `frozen-apply` 阶段先跑一次清单里的测试，再逐个 edition 跑这项检查，失败会阻止 boot-smoke 和 publish-plan。`registry-flow-inventory.json` 汇总六类缺陷的修复提交、对应的测试位置、反例测试和源码标记；`registry-flow-inventory.spec.ts` 在其中任一项或检查的执行链路丢失时会失败——这正是把 patch-drop 事故里「修复被悄悄删掉却没人发现」的情况应用到安装流程。这项检查本身不包含任何修复逻辑：apply 的 fetch、补丁写盘与恢复流程仍由 install-merge 系列决策负责。

## Alternatives considered

**每个 PR 在 hosted CI 上跑一次 mirror 任务。** 否决：CI 刻意只有两个快速 job、15 分钟上限；每个 PR 都做一次完整 official build 太重。这项试装检查在发布前本机的 `serial-heavy` 下运行，清单里的测试走正常单测流程。

**把在线 boot-smoke 扩展成使用随包锁文件。** 否决：它的 npm 安装路径按设计当场解析依赖，这正是它证明 registry 可安装性的方式。改掉它会替换掉这项证明，而不是补上缺少的冻结安装证明；现在两项检查分别覆盖两种安装方式。

**把六类缺陷的测试重写成一个测试套件。** 否决：每个修复 PR 拥有自己的测试和反例用例。汇总清单只引用它们，测试归属和防止丢失的检查分开。

## Consequences

- 随包锁文件的缺陷会在发布前的试装中失败，而不是晚一轮生产发布才被发现。
- 发布操作者为同一个 tarball 生成两份证据；`release:rehearse` 一次运行产出并关联两者。
- re-fork 或清理导致修复标记、反例测试或检查的调用关系丢失时，汇总清单的测试会失败。
- 这项检查的 heavy 步骤占用独占的 heavy 名额；生产构建优先，lead 协调排队。
- F5 清单标记按现状写的是两个构建器恢复副本：[carrier staged-dep 所有权决策](2026-12-15-carrier-staged-dep-ownership.zh.md) 已把它们改为标注了「重复实现」的额外保险副本，删除它们的去重批次必须同时把 F5 标记改为指向 apply 内唯一的恢复位置。

## Testing

`registry-frozen-apply.spec.mjs` 用反例测试证明每条校验都会拦截失败情况，以及每种证据不齐都会被拒绝；`registry-flow-inventory.spec.ts` 固定了清单内容、测试位置、源码标记和检查的调用关系。变异验证：删掉 tsbuildinfo 清理（F2）、把 fetch 改成 hoisted linker（F5）、删掉 `restoreStagedCarrier` 调用（F6），各自所属的测试和清单标记都会失败；恢复后全部通过。完整的 `release:rehearse --editions personal` 证据运行归档在 `/root/.dsh/evidence/gov-ad-frozen-gate/`。

## Related

- [install-merge 回归 apply](2026-12-14-plus-install-merge-return-apply.zh.md) 说明了本检查所试装的 apply 单一路径。
- [install-merge 波锁文件 ABI 门](2026-12-14-install-merge-wave-lockfile-abi-gate.zh.md) 说明了随包锁文件的生成规则。
- [carrier staged-dep 所有权](2026-12-15-carrier-staged-dep-ownership.zh.md) 说明了本检查要求的暂存 carrier 保证（只有 apply 负责恢复；构建器副本是已标注的重复实现，等待去重）。
- upgrade guides：[pnpmfile 单一来源](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-pnpmfile/guide.zh.md)、[npm 补丁写入磁盘](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-shipped-lockfile-npm-patches/guide.zh.md)、[补丁写盘后 fetch](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-fetch-after-materialization/guide.zh.md)、[isolated fetch 与 carrier 恢复](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-frozen-fetch-isolated-carrier-restore/guide.zh.md)、[暂存 carrier 解析](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-apply-staged-carrier-resolution/guide.zh.md)、[发布 frozen-apply 证据](../../../../docs/upgrade-guide/v0.3.0-rc.1/plus-publish-frozen-apply-evidence/guide.zh.md)。
