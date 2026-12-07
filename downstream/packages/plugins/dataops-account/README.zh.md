# @sparkelf/dsh-dataops-account

[English](README.md) | 中文

DSH 账户启动器的 DataOps 身份。

DataOps 工作区中的 DSH 没有 DeepSeek 账户：门户已认证操作者，工作台 iframe 把该身份作为展示数据接收。本插件遮蔽官方 `settings.launcher` 插槽条目，使侧栏底部显示 DataOps 角色徽章与标签，账户菜单只提供 Settings 与 Feedback——不可用的 DeepSeek 登录行从构造上消失，而非渲染后从 DOM 删除。

## 身份握手

门户在每次 iframe 加载时 post，重复 post 直到 frame 确认，并应答插件在安装 `message` 监听器后发送的一次请求。payload 只携带展示数据：

```json
{
  "type": "dataops:user",
  "version": 1,
  "user": {
    "id": "260afb31-f8d9-44ba-b161-2a9bfe283a79",
    "username": "admin",
    "displayName": "超级管理员",
    "avatarUrl": "data:image/svg+xml;base64,..."
  }
}
```

DataOps 拥有标签与徽章：今天 `displayName` 是用户的主角色名，`avatarUrl` 是后端生成的内联 SVG 徽章。插件显示这两个字段；不从 `roles[]` 推导角色，也不加载远程照片。只接受 `data:image/` 与 `blob:` URL，因此不可达的外部 URL 无法把徽章替换为空白方块。缺失或损坏的徽章回退到标签的首个字素，置于 DataOps 蓝盘上（超级管理员取 `超`）。

插件只接受来自 `window.parent` 的记录，绝不将其视为授权。最后一条记录缓存在 iframe origin 的 `localStorage`，使刷新或第二个标签立即绘出最后已知角色，状态镜像到 `document.documentElement.dataset` 加 `window.__DATAOPS_USER__` 供诊断。

store 本身住在 `window.__DATAOPS_ACCOUNT_STORE__`，使客户端 bundle 的二次求值（HMR）观测同一记录，而非启动第二个永久 pending 的 store。
## 反馈对话框

账户菜单的 Feedback 行在 DSH frame 内打开对话框，而非导航到外部表单。对话框提供类别（feature / problem / other）、必填详情（trim，至多 2000 字符）与可选联系行（至多 200 字符）。提交经与身份相同的 parent/child 通道：

```text
DSH  -> parent  { type: 'dataops:feedback-submit', requestId, payload: { category, content, contact, pageUrl, user } }
portal -> DSH   { type: 'dataops:feedback-result', requestId, ok: true, id }
                { type: 'dataops:feedback-result', requestId, ok: false, error }
```

门户持有唯一的 DataOps 凭据：它用当前 bearer token 调 `POST /api/feedback`，后端从该 token 推导作者，而非信任 `user`。插件每次提交等待 15 秒，把 `timeout` / `429` / 无效输入映射为本地化文案，其他失败显示后端消息。成功提交关闭对话框并显示 toast；不涉及弹窗或外部导航。
