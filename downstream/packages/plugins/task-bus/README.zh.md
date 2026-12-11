# @sparkelf/dsh-task-bus

[English](README.md) | 中文

DSH Web shell 的 DataOps 任务中心。

第一个来源是 DataOps 审批工作：

- `asset-access-approval`
- `application-request-approval`
- `application-resource-request-approval`

审批任务的权威始终在 DataOps。本插件把它们投影为一张稳定的 `approval:<taskId>` 卡片，并把「办理」链回既有 DataOps 审批详情。它绝不创建第二个审批任务，也不重新实现 BPMN。

通用 group/session/manual 任务使用独立的 `task:<uuid>` Task Bus 记录。MVP 不包含连接器市场、连接器上传、版本管理、OAuth、证书或本地凭据管理器。

## 开发

```sh
pnpm --filter @sparkelf/dsh-task-bus typecheck
pnpm --filter @sparkelf/dsh-task-bus build
```

Host 桥经 `ctx.credentials` 使用受管工作区的 `DATAOPS_ACCESS_TOKEN` 凭据与配置的 DataOps 后端：

- `DATAOPS_AI_WORKSPACE_BACKEND_BASE_URL`
- `DATAOPS_PUBLIC_APP_ORIGIN`（仅用于把审批深链变为绝对地址）

浏览器只与 `/dsh-task-bus/api` 通信；永远拿不到 token 或 DataOps API origin。
