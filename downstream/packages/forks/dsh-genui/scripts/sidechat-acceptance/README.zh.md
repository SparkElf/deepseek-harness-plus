# 双插件 sidechat 验收

[English](README.md) | 中文

这个仅测试的门禁经真实 DSH host 与浏览器演练打包的 GenUI 与 Better Sidebar。它使用全新合成工作区与 HOME、回环 host 认证，以及有界确定性回放。不使用 provider key、客户数据、共享 DSH profile 或替代渲染器。

## 既有 CI smoke 集成

既有 `check` job 运行纯契约，然后在 smoke 成功与浏览器关闭之前从 `scripts/e2e.mjs --smoke --sidechat --install tarball` 调用本门禁。没有显式 `--sidechat` 选项时，所有既有 smoke/link/npm 模式不变，不构建或获取 companion。`--sidechat` 在运行时设置前要求 `--smoke --install tarball`。门禁复用该调用方拥有的浏览器，但创建并关闭自己的隔离上下文。没有额外 workflow、job、runner 或 release。

- 精确官方源 host `0.2.1-rc.3`：双插件验收在当前 Node 22 与 Node 24 两条 lane 都强制。缺失/不完整浏览器结果、包安装失败或清理失败使 smoke job 失败。
- 官方 `0.2.0-rc.1`：既有最小 host GenUI smoke 仍运行。双插件判定显式为 `not-applicable`，绝非双插件 PASS。
- 任何其他 host 版本 fail closed，直到其覆盖被刻意评审。

GenUI tarball 与 digest 来自既有正常验证/pack 步骤。companion 从公开 [`sunxiuguo/DSH-better-sidebar` fork](https://github.com/sunxiuguo/DSH-better-sidebar) 的不可变 commit `cd1251be2d61a75aac0fa2054fc09cdee8f62f08`（[draft companion PR](https://github.com/omdsh-dev/DSH-better-sidebar/pull/1033)）获取。全新自有 checkout 验证该精确 detached 对象，遵守钉住仓库的 `pnpm@11.8.0`，并运行正常 frozen install、typecheck、build 与 pack。恰好接受一个预期 pack；其 manifest 与 SHA-256 在 host 正常 plugin-add 路径安装前被检查。不应用 script-skip、build 审批、peer-policy、dependency-age 或 package-manager override。

## 门禁证明什么

host runner 验证精确源布局 host 图、两个打包插件名/digest 及其安装文件字节、两个真实浏览器 boot 入口、持久化合成 parent/child 历史，以及独立进程 resume。强制浏览器 helper 检查真实 main/sidebar 渲染、跨 child 切换与离开/返回的状态隔离，以及四个 owning-child 动作。每个动作要求正面 transport 响应与新鲜 durable replay 收据；parent/away 动作、重复、外来路由与缺失完成轮次失败。PASS 要求最终 durable quiet 重读与自有清理。

seed 含 parent、A、B 与一个未触碰的空 root。官方 rc.3 隐藏非当前空白行，并从原生工作区 header **New session** 控件复用既有空白。helper 观测关联请求与成功响应，要求二者都命名该精确空 root，验证它可见选中，并把它一次性绑定到 durable oracle。所有后续读取要求同样四个会话、零新 root、复用空白中零相关消息、模型调用、动作或轮次。Root/cwd/workspace 所有权独立检查。不使用后端选择或额外模型动作，原始四个 child 动作不变。

纯 Node 契约覆盖这些守卫与负控制。它们不证明真实浏览器或 host 调用通过。每次实际 CI 运行必须确立自己的浏览器判定；仅上传证据绝不算验收。

## 本地命令与证据

无 Git 下载、包安装、host 或浏览器运行契约：

```sh
node --test scripts/sidechat-acceptance/tests/*.test.mjs
```

要演练真实验收，先准备精确官方源 host 与正常 GenUI pack，然后用既有 smoke 命令带 `DSH_ROOT`、`DSH_BIN`、`--sidechat --install tarball`、`--tarball` 与 `--tarball-sha256`。当前 host 门禁也执行上述普通 companion 构建；它没有回退到仅后端或仅产物的成功。

同一 CI job 在 Node/角色专属 artifact 中仅保留这些有界合成文件七天：

- `.e2e-artifacts/sidechat/dsh354-thread-A-block2-fence1.png`
- `.e2e-artifacts/sidechat/dsh354-thread-B-block0-fence1.png`
- `.e2e-artifacts/sidechat/dsh354-main-unchanged.png`
- `.e2e-artifacts/sidechat/dsh354-thread-B-after-actions.png`
- `.e2e-artifacts/sidechat/dsh354-host-verdict.json`
- `.e2e-artifacts/sidechat/dsh354-browser-report.json`

此新 artifact 步骤不包含运行时 HOME、会话/配置目录、原始 host 日志、token 或构建输出。既有无关失败 artifact 步骤不变。自有临时 checkout/profile/进程资源在成功与失败时清理；wrapper 绝不自己关闭调用方的浏览器。
