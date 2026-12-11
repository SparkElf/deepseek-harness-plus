# 2.x / 3.2 回退路径（简）

适用：版本探测输出 `v2`（`workflow-*` 404 而 `process-*` 200）。
覆盖 3.2.x / 3.1.x / 2.x。以下命名差异已对照 3.2.2 官方源码核实；
更老版本细节以目标实例 swagger 为准：`${DS_BASE_URL}/dolphinscheduler/swagger-ui/index.html`。

## 命名对照（3.3 → 3.2/2.x）

| 3.3 主路径 | 旧路径 |
|---|---|
| `/projects/{pc}/workflow-definition` | `/projects/{pc}/process-definition` |
| `/projects/{pc}/workflow-instances` | `/projects/{pc}/process-instances` |
| `executors/start-workflow-instance` | `executors/start-process-instance` |
| `executors/batch-start-workflow-instance` | `executors/batch-start-process-instance` |
| 参数 `workflowDefinitionCode` | 参数 `processDefinitionCode` |
| 参数 `workflowInstanceId`（execute） | 参数 `processInstanceId` |
| 实例列表过滤 `workflowDefinitionCode` | 过滤 `processDefinitionCode` |

`schedules`、`task-instances`、`log/detail`、`login`、`access-tokens`、`projects`
路径与参数**不变**；token 字面头、响应包络 `{code,msg,data}`、PageInfo 分页、
executeType 枚举均一致。补数 `scheduleTime` 的 JSON 格式（complementStartDate/
complementEndDate/complementScheduleDateList）在 3.2.2 源码 javadoc 中已存在，
与 3.3 相同；`expectedParallelismNumber` 同样建议显式传。

## 模板改写规则

把 api-v33.md / workflow-ops.md / instance-ops.md 模板中的路径与参数按上表
机械替换即可；其余断言纪律、审批矩阵、凭据纪律不变。示例：

```bash
# 旧版实例列表
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/process-instances?pageNo=1&pageSize=10&processDefinitionCode=${WORKFLOW_DEFINITION_CODE}"
# 旧版手动运行
NOW=$(date '+%Y-%m-%d %H:%M:%S')
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "processDefinitionCode=${WORKFLOW_DEFINITION_CODE}" \
  --data-urlencode "scheduleTime=${NOW},${NOW}" \
  -d "failureStrategy=CONTINUE" -d "warningType=NONE" \
  "${API}/projects/${PROJECT_CODE}/executors/start-process-instance"
```

## 注意

- 3.2 与 2.x 的 `taskDefinitionJson` 字段集有差异（如 3.x 新增 `environmentCode`、
  缓存字段）；建定义前先用 GET 详情端点看一个现有定义的 JSON 结构再仿写。
- 探测为 `unknown` 时不要套用本文件，先走 troubleshooting.md。