# verify-kit — 共享 UI 验收 harness

[English](README.md) | 中文

`@sparkelf/dsh-verify-kit` 是 UI 验收的单一逻辑源：ego-browser 之上的 Playwright 式 fixtures、
每轮一次登录、一个 boot 封装、一条截图/上传链路、一套断言库、所有重复 UI 流的唯一归宿。
它是仓级工具包（`private: true`，不在 pnpm workspace 内）：不发布、不是 runtime 能力。
ops 侧 `/root/.dsh/verify-lib/` 是一行 re-export 转调 shim，指向本目录；禁止把逻辑复制成第二份。

## worker 必复用令

验收脚本必须使用本 kit。`tests/` 与 `scripts/` 下自写登录、launch-token 交换、浏览器 boot、
截图上传一律被 `verify-verify-kit-usage` 门禁拒绝（基线：`scripts/verify-kit-usage.baseline.json`，
清单：[MIGRATION.md](MIGRATION.md)）。载体 URL/端口一律参数化，禁硬编码。
截图证据默认本地归档；GitHub 上传为显式 opt-in（`--public-ok`）且仅私有仓。

## 模块

| 模块 | 运行侧 | 职责 |
|---|---|---|
| `fixtures.mjs` | ego | `test.extend` 运行器：worker/test 双 scope、auto `auth`（登录一次+storageState 复用）、串行、逆序 teardown |
| `ego-space.mjs` | ego | task-space 解析：按名复用已有 space（依 ownership resume/claim/takeOver）、无则创建、对 ego 瞬时注册表失败做有界重试 |
| `ego-login.mjs` | ego | DSH 登录（storageState→cookie jar 注入→一次性 launch-token commit goto→开放靶机）与门户凭据文件登录；凭据禁打印 |
| `ego-page.mjs` | ego | 稳定 goto（commit/domcontentloaded，重试≤1）、onboarding/预览弹窗 acknowledge、backdrop/inert 清理、后台程序化点击兜底 |
| `flows.mjs` | ego | 全部重复流：open-dsh、open-ai-workspace、nav-knowledge/skills/plugins/agents、open-super-assistant、open-share-panel、open-cockpit-share、read-model-selector、open-memory-settings（账号菜单→设置→通用设置，主动型开关所在）、read-schedule-row（只匹配任务列表 `ul` 内的行，侧栏同名会话不参与）、dismiss-toast、clear-overlays、wait-app-ready、open-session-chat、reveal-session-chrome、open-right-sidebar、reset-carrier-storage、expand-sidebar-group、read-session-rows、run-schedule-now、read-skill-icon-state、open-skills-bundled、set-theme-preference |
| `shot.mjs` | ego+WSL | desktop 1440×900 + mobile 390×844 + full_page 截图；WSL 绝对目录在 Windows 运行侧映射为 UNC，截图落盘 WSL 侧可见；默认本地归档到 `/root/.dsh/evidence/`；opt-in（`--public-ok`、仅私有仓）经 dsh-upload-screenshot 资产分支上传；sha256 回读（HTTPS raw，git 对象兜底） |
| `assert.mjs` | ego+WSL | 选择器唯一、列表加载、无红 banner、文本在场；runtime.log ready/clean、零 skip、HTTP 200 |
| `boot-target.mjs` | WSL | dsh-verify-3091 封装（repo/profile/overlay/mock-port/keep-home）、VERIFY_* 导出、harness 自有 teardown trap |
| `run-ego.mjs` | WSL | 编排器：target.json+生成 ego entry、PowerShell 通道、`--prepare-only`/`--wait-external`/`--collect` 支持已批准的 cua launch_app 备用通道（生成 run-ego.cmd 保引号）、`--upload --public-ok` |
| `install-ops-lib.mjs` | WSL | 从本 kit 安装 ops `/root/.dsh/verify-lib/` 转调 shim（覆盖前备份）；shim 源也归仓内 |
| `paths.mjs` | 双侧 | WSL↔Windows↔UNC 转换；ego nodejs 经 `file://wsl.localhost/...` 直接 import 仓内模块（已实测） |

## 快速上手

隔离 :3091 靶机（boot+登录+任务+teardown 一条命令）：

```js
import { runEgoTask } from './scripts/deploy/verify-kit/boot-target.mjs'
const { code } = await runEgoTask({
  repo: '/root/projects/<worktree-with-built-artifacts>',
  profile: 'web',            // or 'plus' with a preset isolated home
  mockPort: 3999,            // keyless LLM mock endpoint
  task: 'tests/<task>.mjs',
  extra: ['--upload', '--public-ok', '--shot-branch', '<feature>-assets'],
})
```

已在跑的载体（3080 直连、门户 3000/8080/19999）：

```bash
node scripts/deploy/verify-kit/run-ego.mjs --task tests/dev3000-verify.mjs \
  --portal-url http://127.0.0.1:3000 --upload --public-ok --shot-branch dev3000-verify-assets
```

任务文件使用生成 entry 注入的 kit 全局：

```js
const { test } = globalThis.__VERIFY_KIT__
test('home renders', async ({ page, flows, shot, assert }) => {
  await flows.navKnowledge(page)
  await assert.assertNoRedBanner(page)
  await shot.set({ name: 'home' })
})
```

WSL interop 故障（UtilAcceptVsock）时：`--prepare-only` 打印 cua launch_app 精确参数，
Windows 侧起 ego-browser 后 `--collect --run-dir <dir> [--upload --public-ok]`。浏览器载体仍是 ego-browser，cua 只当进程启动器。

## 登录语义

:3091 harness 实测：launch token 在 ready 探针之后仍可用并完成浏览器鉴权（`launch-token` 模式，
`waitUntil: 'commit'`）；cookie jar 注入保留为兜底，但对 IP 主机导航无法建立鉴权。每个模式都以
已鉴权根路径探针（HTTP 200）验证；登录墙答 401。策略按序各试一次：storageState 复用→launch-token→
cookie-jar→开放。直连 3080 用未消费 token + 同一 commit 策略。门户登录读两行式凭据文件（docs/.local），
经页面填充，凭据绝不打印。storageState 按运行目录保存；ego 隐私守卫禁 CDP cookie 读取，
会话复用依托浏览器 profile 持久化（`profilePersisted: true`）。

## 载体稳定性

`page` fixture 经 `ego-space.mjs` 解析 ego task space：同名 space 已存在则按数字 id 依 ownership 复用，不存在则创建；有界三次尝试每次重新列表，与其他进程竞态的创建收敛为复用；持续性失败仍抛出。fresh blank session 隐藏头部 chrome：`flows.openSessionChat` 等待会话行与右栏两种状态之一（收起时的 expand 按钮或已展开的面板——展开状态跨运行持久化在浏览器 profile），`flows.openRightSidebar` 展开收起的右栏并等待面板打开，`flows.revealSessionChrome` 仅在面板 toggle 缺席时发一条 composer 消息、然后等待 toggle。`shotSet` 接受 WSL 绝对证据目录：Windows ego 运行侧映射为 UNC，字节落在 WSL 文件系统原路径，回执保留调用方的目录形态。ego 浏览器 profile 跨运行持久化 DSH 布局与偏好键，故 `flows.resetCarrierStorage` 每轮经 CDP 清空载体 origin 的 localStorage（应用内 removeItem 会被 store 的 pagehide flush 覆盖而失效）；验收走查由此从出厂默认开始。

## 自测

```bash
node scripts/deploy/verify-kit/self-test.mjs   # boot :3091 + login + flows + shot local archive + opt-in upload readback
```
