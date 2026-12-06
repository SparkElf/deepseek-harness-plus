# Agent Note: Workspace image pin batch and file-reference symlink patch re-anchor

Status: implemented

[English](2026-12-07-workspace-image-pin-batch-and-reference-patch-reanchor.md) | 中文

## 问题

工作区镜像 pin 覆盖表（`images/workspace/context/profile-defaults/plugin-pins.json`）落后于已发布的插件修复：plugins #77 重发八包（per-tab baseURI 修复与 task-bus 401/403 本地化——api-client 0.5.4、credential-manager 0.1.4、dataops-im 0.1.3、group-chat 0.5.13、kb-citation 0.1.7、office-viewer-fonts 0.1.10、ssh-manager 0.7.6、task-bus 0.2.2），#76 发布 knowledge-base 0.6.44，而覆盖表仍压着旧版本，并在 dataops-im/group-chat 已可 registry 解析后继续保留 vendored tarball 形态。

`host-panel-patches.sh` 里 `dsh-file-reference-local` 的符号链接补丁把分类器插入锚定在 JSDoc 行 `/** Default maximum file and directory candidates rendered for one query. */`。base 0.2.3-alpha.4 把该注释改名为 `/** Default maximum entries retained in one workspace search index. */`。补丁是可选的，于是静默跳过：`scanWorkspace` 用 `isDirectory()`/`isFile()` 分类 `Dirent`，`resolveDisplayDirectory` 拒绝 `isSymbolicLink()`，`@` 选择器因此丢掉工作区里符号链接的 `kb` 与 `group-shared` 目录。`workspace-dev.sh check` 对 `classifyEntry` 的断言正确报出了补丁缺失。

## 决定

pin 覆盖表携带八个已评审版本，外加 knowledge-base 0.6.44 与 office-viewer-fonts 0.1.10。dataops-im 与 group-chat 改为 registry pin，二者的 `vendorTarballs` 行退出 `inputs.lock.json`：vendored 形态只保留给 registry 尚未提供的包。

`host-panel-patches.sh` 的 edit 1 重锚到当前 base 注释；`classifyEntry` 注入与 walk/drill 编辑不变，check 断言保持原样。

`workspace-dev.sh check` 的口径（DataOps 仓库）：sidebar 目录按 alias 或 scoped 两种拼写中实际存在者解析；genui 期望版本改从已安装发行版的 `profile.dependencies` pin 读取，不再取落后于发布版本的兄弟源码 checkout。

## 考虑过的替代方案

- **为 dataops-im/group-chat 保留 vendored tarball。** pin 文件的契约把该形态保留给 registry 尚未发布的包；二者现已发布，registry pin 让 tarball、投影与安装树保持同一个已评审版本。
- **放宽 file-reference check 以接受未打补丁的 base。** base 确实丢弃符号链接目录；放宽守卫只会掩盖选择器回归，而不是修复它。
- **把符号链接补丁当作 base 原生行为退役。** 0.2.3-alpha.4 的 `scanWorkspace` 与 `resolveDisplayDirectory` 仍拒绝符号链接 `Dirent`，补丁仍是该行为的载体。

## 后果

下一张镜像带上 #77/#76 修复，选择器重新跟随符号链接的共享目录，check 在两棵被打补丁的树上仍是真守卫。genui 口径把暂存版本与镜像实际安装的发行版 pin 比较，滞后的源码 checkout 不再造成假失败。

## 测试

重锚后全部七条 `REFERENCE_EDITS` 锚点与已安装的 0.2.3-alpha.4 `dsh-file-reference-local` lib 逐字节匹配（对安装产物的静态验证）。容器侧 `workspace-dev.sh check` 与选择器行为在 adopt 时对构建出的镜像复证。