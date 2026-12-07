# Agent Note: 超级会话在稳定的部署 workspace 中创建并保留

Status: implemented

[English](2026-12-07-bot-super-stable-workspace-cwd.md) | 中文

## 问题

创建 cwd 取的是 workspace 注册表显示顺序的首位（`list()[0]`）。新建 workspace 前插到该顺序，而群聊插件为每个房间创建一个 workspace（`<home>/group-chat/rooms/<id>`，标题 `群聊·<name>`）。因此 super-reinit——或重试落在加入房间之后的 boot setup——会把超级会话建进房间目录；schedule 服务把会话归入该 cwd 上注册的 workspace，而 ui-workspace 浏览器整体隐藏房间分组、同时其会话仍被 accounted，置顶的超级行于是从侧栏顶层消失。workspace 成员归属按会话不可变的创建 cwd 校验，登记错误的会话无法就地迁移。

## 决定

**稳定创建 cwd。**`selectSuperSessionCwd` 依次解析：注册表持久的 `defaultWorkspace`（首次使用 `defaultWorkspaceId` 之上新增的公开 getter）、`process.cwd()` 上注册的 workspace（与 `session-controller` 无 workspace 新建会话同一锚点）、注册序中首个非房间 workspace，最后 `process.cwd()` 本身。房间识别与 ui-workspace 浏览器规则一致：路径含 `/group-chat/rooms/` 或标题前缀 `群聊·`。

**房间登记标记的 boot 迁移。**setup 检测到房间 workspace 拥有标记会话时，以 `stopActivity` 归档（内容保留在归档中），再按稳定 cwd 重建，附带新的问候与标记。顺序写者（`runSuper`）许可超级会话自身的受准归档——重新初始化与本迁移——而每种外部归档路径仍被 `workspace/session-archive-admission` 守护拒绝。

## 曾考虑的替代

**经 `workspace-root/change` 事件迁移既有会话。**否决：workspace 成员归属校验不可变的存储 header cwd，而非 working-directory 投影；会话仍会被目标 workspace 的成员列表过滤掉。

**只移动成员登记记录（reconcile 式登记编辑）。**同一原因否决：实体的 `sessionIds` 投影按 header cwd 过滤成员，移过去的登记会被过滤并告警。

**改在客户端隐藏或重排房间 workspace。**否决：会话仍会建在房间目录、对 workspace 浏览器不可见；根因是创建 cwd，不是渲染。

## 影响

- 未初始化默认 workspace 的部署，在顺序首位是普通 workspace 时保持原创建目录；启动目录锚点在其已注册处增加稳定性。
- 迁移后的部署为新化身再问候一次；原对话仍可经归档过滤器阅读。
- `defaultWorkspace` getter 在首次使用初始化前与默认 workspace 删除后为 undefined，而持久初始化标记保留。