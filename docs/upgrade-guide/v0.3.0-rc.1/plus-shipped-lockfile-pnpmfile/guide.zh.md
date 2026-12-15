---
kind: upgrade-guide
description: "Plus 随 tarball 的 profile 锁文件变为可用于冻结安装：CLI 只有一份 pnpmfile 模板，official roster 只有一个来源；截至 0.2.9-alpha.280 的各发布随包锁文件不能被冻结安装方使用。"
---

# Plus 随 tarball 的 profile 锁文件：单一 pnpmfile 来源

[English](guide.md) | 中文

## 变更

`@sparkelf/dsh-plus` 在 tarball 内随带各 edition 的 `profile-lockfile`，供使用方以 `--frozen-lockfile --offline` 安装。截至 0.2.9-alpha.280 的各发布，该锁文件按生成器自有的一套 `.pnpmfile.cjs` 模板与主仓工作树的 workspace roster 生成；而 `dsh-plus apply` 写的是 CLI 模板，roster 取自官方 checkout，vendor xlsx 路径在写入时解析。两边的字节永远不相等，pnpm 对随包锁文件的任何冻结安装都会以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `pnpmfileChecksum`）拒绝。缺陷位于已发布 tarball 的锁文件中，无法撤回。

下一发布（0.2.9-alpha.281）以单一 pnpmfile 来源重新生成锁文件：`writeProfilePnpmfile` 写出的字节只取决于 official roster，vendor xlsx 路径在 pnpm 运行时的 hook 内解析，`dsh-plus manifest --official-roster-from <checkout>` 按 checkout 的 official roster 写 pnpmfile，生成器对固定到 `sourceBase` revision 的 checkout 直接运行 `git archive`。`dsh-plus install --dry-run --dsh-root <checkout>` 让骨架 pnpmfile 带上当前 roster，使 apply 前的 `pnpm fetch` 看到一致字节。`manifest --check` 拒绝 `--official-roster-from`。`writeProfilePnpmfile(profileDirectory, vendoredXlsxPath, omittedOfficialPackages)` 的签名去掉了中间那个参数；它是内部部署接口，不是对外发布的导出。

## 迁移

1. 从随包锁文件做冻结安装的使用方必须使用 `@sparkelf/dsh-plus@0.2.9-alpha.281` 或更新；不要对 280 及更早的锁文件做冻结安装。任何发布的在线安装（`--no-frozen-lockfile`）不受影响。
2. 经 `build-personal-release.sh --dist-source registry` 的宿主发布构建无需手工步骤：骨架 install 会传 `--dsh-root`，apply 前的 fetch 与 apply 的冻结安装看到的都是生成时写出的 pnpmfile 字节。
3. 曾调用 `writeProfilePnpmfile(dir, xlsxPath, roster)` 的自定义流程改调 `writeProfilePnpmfile(dir, roster)`；在安装环境设 `DSH_PLUS_VENDORED_XLSX` 以覆盖 vendor tarball 路径。
4. 锁文件生成要求主仓有官方 `sourceBase` revision（先 `git fetch` 官方 tag）；未声明 `dshPlus.sourceBase.revision` 的发行版会被拒绝。
