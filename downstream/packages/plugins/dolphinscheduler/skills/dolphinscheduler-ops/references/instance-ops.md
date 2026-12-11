# 实例查询、日志与操作（3.3 主路径）

前置：探测=v33；`API`/`DS_TOKEN`/`PROJECT_CODE` 就绪。查询只读免批；
重跑/停止/暂停/删除属 W2/W3，**逐次批准**（safety-approval.md）。

## 实例列表与详情

```bash
# 按定义过滤实例（pageNo/pageSize 必填）
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-instances?pageNo=1&pageSize=10&workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}"
# 实例详情（stateType 即实例状态）
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-instances/${WORKFLOW_INSTANCE_ID}"
```

列表 `data.totalList[]` 关键字段：`id`（实例 id，int）、`name`、`state`（状态名）、
`workflowDefinitionCode`、`startTime`/`endTime`、`runTimes`、`commandType`
（START_PROCESS/COMPLEMENT_DATA/SCHEDULER…）、`scheduleTime`。
手动运行后取最新实例：`jq -r '.data.totalList[0].id'`（列表默认按时间倒序，
以实机响应为准）。补数实例 `commandType=COMPLEMENT_DATA`，名称含日期。

## 状态轮询（启动/补数/重跑后）

```bash
for i in $(seq 1 30); do
  STATE=$(curl -s -H "token: ${DS_TOKEN}" \
    "${API}/projects/${PROJECT_CODE}/workflow-instances/${WORKFLOW_INSTANCE_ID}" \
    | jq -r '.data.state')
  echo "state=${STATE}"
  case "$STATE" in SUCCESS|FAILURE|STOP|KILL) break;; esac
  sleep 5
done
```

终态：SUCCESS / FAILURE / STOP（及 KILL 类）；RUNNING_EXECUTION、
SUBMITTED_SUCCESS、READY_STOP、READY_PAUSE、PAUSE、SERIAL_WAIT 为过渡态。
超过轮询预算仍非终态：报告现状，不擅自停止（停止是 W2）。

## 任务实例与日志

```bash
# 实例下的任务实例（data={taskList,workflowInstanceState}；取 taskList[].id，int，不是 taskCode）
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-instances/${WORKFLOW_INSTANCE_ID}/tasks"
# 任务实例分页（等价入口，可按状态/时间过滤）
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/task-instances?pageNo=1&pageSize=10&workflowInstanceId=${WORKFLOW_INSTANCE_ID}"
# 任务日志：三参必填；skipLineNum 从 0 起，返回行数==limit 时继续翻页
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/log/detail?taskInstanceId=${TASK_INSTANCE_ID}&skipLineNum=0&limit=1000"
# 整文件下载
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/log/download-log?taskInstanceId=${TASK_INSTANCE_ID}"
```

日志 `data` 为按行文本（ResponseTaskLog）。任务未派发时日志可能为空——先确认
任务实例状态，再查日志；SHELL 任务成功日志应含脚本 stdout（如
`hello-from-ds-skill`）。

## 实例操作（/executors/execute，W2 逐次批准）

```bash
# 重跑整个实例
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowInstanceId=${WORKFLOW_INSTANCE_ID}" -d "executeType=REPEAT_RUNNING" \
  "${API}/projects/${PROJECT_CODE}/executors/execute"
# 停止（运行中实例；随后轮询至 STOP 终态）
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowInstanceId=${WORKFLOW_INSTANCE_ID}" -d "executeType=STOP" \
  "${API}/projects/${PROJECT_CODE}/executors/execute"
# 暂停 / 从暂停恢复
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowInstanceId=${WORKFLOW_INSTANCE_ID}" -d "executeType=PAUSE" \
  "${API}/projects/${PROJECT_CODE}/executors/execute"
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowInstanceId=${WORKFLOW_INSTANCE_ID}" -d "executeType=RECOVER_SUSPENDED_PROCESS" \
  "${API}/projects/${PROJECT_CODE}/executors/execute"
# 从失败节点重跑（失败实例）
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowInstanceId=${WORKFLOW_INSTANCE_ID}" -d "executeType=START_FAILURE_TASK_PROCESS" \
  "${API}/projects/${PROJECT_CODE}/executors/execute"
```

executeType 全值见 api-v33.md。重跑会新增运行次数（`runTimes`），实例 id 不变。

**STOP 终态语义（3.3.1 实机实测）**：STOP 生效 = API `code==0` 且实例进入
`READY_STOP`；master 用 SIGINT 杀任务进程树，最终态按任务退出分类——SHELL 任务
被杀后可能判 **FAILURE** 而非 STOP（工作流 READY_STOP→FAILURE）。断言停止生效
以 READY_STOP 出现 + 进程树被杀为准，终态接受 STOP 或 FAILURE；不要假设必为 STOP。

## 删除实例（W3 逐次批准）

```bash
curl -s -X DELETE -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-instances/${WORKFLOW_INSTANCE_ID}"
```

运行中实例先 STOP 并等终态再删；批量删除用 POST `…/workflow-instances/batch-delete`
（ids 逗号分隔），同样逐次批准。删项目前须清空实例与定义。

## UI 对照（ego-browser）

实例状态/日志与 API 一致性对照：DS UI → 项目 → 工作流实例 → 状态列、双击实例
看任务日志，与 `state` 字段和 `/log/detail` 文本一致；截图存 gitignored 证据目录
（如 `docs/evidence/.local/`），不得含凭据明文。