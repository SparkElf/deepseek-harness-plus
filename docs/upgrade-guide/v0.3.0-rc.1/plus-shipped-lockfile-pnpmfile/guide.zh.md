---
kind: upgrade-guide
description: "Plus 随 tarball 的 profile lockfile 变为可 frozen 安装：CLI 单一 pnpmfile 模板＋单一 official roster 源；截至 0.2.9-alpha.280 的各发布随带的 lockfile 不可被 frozen 消费端使用。"
---

# Plus 随 tarball 的 profile lockfile：单一 pnpmfile 源

[English](guide.md) | 中文

## 变更

`@sparkelf/dsh-plus` 在 tarball 内随带各 edition 的 `profile-lockfile`，供消费端 `--frozen-lockfile --offline` 安装。截至 0.2.9-alpha.280 的各发布，该 lockfile 按生成器自有的一套 `.pnpmfile.cjs` 模板与主仓工作树的 workspace roster 生成；而 `dsh-plus apply` 写的是 CLI 模板，roster 取自官方 checkout，vendor xlsx 路径在写入时解析。两套字节永不相等，pnpm 对随带 lockfile 的一切 frozen 安装都以 `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH`（点名 `pnpmfileChecksum`）拒绝。缺陷在已发布 tarball 的 lockfile 内，无法撤回。

下一发布（0.2.9-alpha.281）以单一 pnpmfile 源重新生成 lockfile：`writeProfilePnpmfile` 写出在 official roster 下确定的字节，vendor xlsx 路径在 pnpm 运行时于 hook 内解析，`dsh-plus manifest --official-roster-from <checkout>` 按 checkout 的 official roster 写 pnpmfile，生成器传入钉住 `sourceBase` revision 的裸 `git archive`。`dsh-plus install --dry-run --dsh-root <checkout>` 让骨架 pnpmfile 带上活 roster，使 apply 前的 `pnpm fetch` 看到一致字节。`manifest --check` 拒绝 `--official-roster-from`。`writeProfilePnpmfile(profileDirectory, vendoredXlsxPath, omittedOfficialPackages)` 签名去掉中间参数；它是内部部署面，不是发布导出。

## 迁移

1. 从随带 lockfile 做 frozen 安装的消费者必须使用 `@sparkelf/dsh-plus@0.2.9-alpha.281` 或更新；不要对 280 及更早的 lockfile 做 frozen 安装。任何发布的 online 安装（`--no-frozen-lockfile`）不受影响。
2. 经 `build-personal-release.sh --dist-source registry` 的宿主发布构建无需手工步骤：骨架 install 传 `--dsh-root`，apply 前的 fetch 与 apply 的 frozen 安装看到的都是生成期 pnpmfile 字节。
3. 曾调用 `writeProfilePnpmfile(dir, xlsxPath, roster)` 的自定义流程改调 `writeProfilePnpmfile(dir, roster)`；在安装环境设 `DSH_PLUS_VENDORED_XLSX` 以覆盖 vendor tarball 路径。
4. lockfile 生成要求主仓持有官方 `sourceBase` revision（先 `git fetch` 官方 tag）；未声明 `dshPlus.sourceBase.revision` 的发行版被拒绝。
