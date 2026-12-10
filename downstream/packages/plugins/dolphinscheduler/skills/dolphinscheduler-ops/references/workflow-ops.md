# 工作流全链操作（3.3 主路径）

前置：版本探测=v33；`API`/`DS_TOKEN` 已就绪；审批级别见 safety-approval.md
（测试项目 W1 需用户圈定范围；生产逐次批准）。每步断言包络 `code==0` 再继续。
模板提取值用 `jq`（无 jq 时用 `python3 -c 'import json,sys;…'` 等价替换）。

## 1. 建测试项目

```bash
curl -s -X POST -H "token: ${DS_TOKEN}" \
  --data-urlencode "projectName=ds-skill-test" \
  --data-urlencode "description=DolphinScheduler skill live test" \
  "${API}/projects"
PROJECT_CODE=$(curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects?pageNo=1&pageSize=10&searchVal=ds-skill-test" \
  | jq -r '.data.totalList[0].code')
echo "PROJECT_CODE=${PROJECT_CODE}"
```

## 2. 建 SHELL 工作流定义

taskCode 由调用方生成（long，唯一即可，模板用毫秒时间戳）；三个 JSON 串参数
用 `--data-urlencode` 整体传。`rawScript` 是任意 SHELL 脚本；需要观察
RUNNING/STOP 过程时加长脚本（如 `echo hello-from-ds-skill; sleep 20; date`）。

```bash
TASK_CODE=$(date +%s%3N)
TASK_DEF=$(jq -nc --argjson code "$TASK_CODE" '[{code:$code,name:"hello-shell",version:1,description:"",delayTime:0,taskType:"SHELL",taskParams:{localParams:[],rawScript:"echo hello-from-ds-skill; date",resourceList:[]},flag:"YES",taskPriority:"MEDIUM",workerGroup:"default",environmentCode:-1,failRetryTimes:0,failRetryInterval:1,timeoutFlag:"CLOSE",timeoutNotifyStrategy:"WARN",timeout:0,isCache:"NO"}]')
TASK_REL=$(jq -nc --argjson code "$TASK_CODE" '[{name:"",preTaskCode:0,preTaskVersion:0,postTaskCode:$code,postTaskVersion:1,conditionType:"NONE",conditionParams:{}}]')
LOCATIONS=$(jq -nc --argjson code "$TASK_CODE" '[{taskCode:$code,x:100,y:100}]')
curl -s -X POST -H "token: ${DS_TOKEN}" \
  --data-urlencode "name=hello-workflow" \
  --data-urlencode "taskDefinitionJson=${TASK_DEF}" \
  --data-urlencode "taskRelationJson=${TASK_REL}" \
  --data-urlencode "locations=${LOCATIONS}" \
  --data-urlencode "executionType=PARALLEL" \
  --data-urlencode "description=skill live test" \
  "${API}/projects/${PROJECT_CODE}/workflow-definition"
WORKFLOW_DEFINITION_CODE=$(curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-definition?pageNo=1&pageSize=10&searchVal=hello-workflow" \
  | jq -r '.data.totalList[0].code')
echo "WORKFLOW_DEFINITION_CODE=${WORKFLOW_DEFINITION_CODE}"
```

## 3. 上线（release ONLINE）

```bash
curl -s -X POST -H "token: ${DS_TOKEN}" -d "releaseState=ONLINE" \
  "${API}/projects/${PROJECT_CODE}/workflow-definition/${WORKFLOW_DEFINITION_CODE}/release"
```

## 4. cron 定时：创建 → 上线 → 预览

crontab 为 **7 段 Quartz**（秒 分 时 日 月 周 年），`timezoneId` 用 IANA 时区。
下例每天 03:00。定时上线要求定义已 ONLINE。

```bash
SCHEDULE_JSON='{"startTime":"2026-12-08 00:00:00","endTime":"2027-12-08 00:00:00","crontab":"0 0 3 * * ? *","timezoneId":"Asia/Shanghai"}'
curl -s -X POST -H "token: ${DS_TOKEN}" \
  --data-urlencode "workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}" \
  --data-urlencode "schedule=${SCHEDULE_JSON}" \
  -d "warningType=NONE" -d "failureStrategy=CONTINUE" -d "workflowInstancePriority=MEDIUM" \
  "${API}/projects/${PROJECT_CODE}/schedules"
SCHEDULE_ID=$(curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/schedules?pageNo=1&pageSize=10&workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}" \
  | jq -r '.data.totalList[0].id')
curl -s -X POST -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/schedules/${SCHEDULE_ID}/online"
# 预览未来触发时间：验证 cron 合法，不必等真实触发
curl -s -X POST -H "token: ${DS_TOKEN}" \
  --data-urlencode "schedule=${SCHEDULE_JSON}" \
  "${API}/projects/${PROJECT_CODE}/schedules/preview"
```

## 5. 手动运行（W2 逐次批准）

```bash
NOW=$(date '+%Y-%m-%d %H:%M:%S')
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}" \
  --data-urlencode "scheduleTime=${NOW},${NOW}" \
  -d "failureStrategy=CONTINUE" -d "warningType=NONE" \
  -d "workflowInstancePriority=MEDIUM" -d "workerGroup=default" \
  -d "tenantCode=default" -d "environmentCode=-1" -d "dryRun=0" \
  "${API}/projects/${PROJECT_CODE}/executors/start-workflow-instance"
```

响应 `data` 为 id 列表；**实例 id 以实例列表查询为准**（见 instance-ops.md），
随后轮询状态至终态。

## 6. 补数（COMPLEMENT_DATA，W2 逐次批准）

**3.3 实机核实**：`scheduleTime` 是 **JSON 串**（BackfillTime），两种写法：
日期区间 `{"complementStartDate":"…","complementEndDate":"…"}` 或指定日期
`{"complementScheduleDateList":"日期1,日期2,…"}`（逗号分隔）。
`expectedParallelismNumber` **必传**（缺省触发服务端 NPE→50014）；串行填 1。
区间语义实测为 **end 排除**：start=12-01 00:00、end=12-03 00:00 只生成
12-01/12-02 两个业务日；要含 12-03 须 end=12-04 00:00。

```bash
curl -s -X POST -H "token: ${DS_TOKEN}" \
  -d "workflowDefinitionCode=${WORKFLOW_DEFINITION_CODE}" \
  -d "execType=COMPLEMENT_DATA" \
  --data-urlencode 'scheduleTime={"complementStartDate":"2026-12-01 00:00:00","complementEndDate":"2026-12-04 00:00:00"}' \
  -d "runMode=RUN_MODE_SERIAL" -d "expectedParallelismNumber=1" \
  -d "failureStrategy=CONTINUE" -d "warningType=NONE" \
  -d "workflowInstancePriority=MEDIUM" \
  -d "complementDependentMode=OFF_MODE" -d "executionOrder=ASC_ORDER" \
  "${API}/projects/${PROJECT_CODE}/executors/start-workflow-instance"
```

响应 `data` 为命令 id 列表（串行/并行各一条命令）；实例按业务日逐个落库，
`commandType=COMPLEMENT_DATA`，`scheduleTime`=业务日+cron 时刻，名称带时间戳。
并行补数改 `runMode=RUN_MODE_PARALLEL` + `expectedParallelismNumber=N`。

## 7. 下线与删除清理（W3 逐次批准，顺序不可乱）

先停运行中实例（instance-ops.md）→ 定时下线+删 → 定义下线+删 → 删项目。

```bash
curl -s -X POST -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/schedules/${SCHEDULE_ID}/offline"
curl -s -X DELETE -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/schedules/${SCHEDULE_ID}"
curl -s -X POST -H "token: ${DS_TOKEN}" -d "releaseState=OFFLINE" \
  "${API}/projects/${PROJECT_CODE}/workflow-definition/${WORKFLOW_DEFINITION_CODE}/release"
curl -s -X DELETE -H "token: ${DS_TOKEN}" \
  "${API}/projects/${PROJECT_CODE}/workflow-definition/${WORKFLOW_DEFINITION_CODE}"
curl -s -X DELETE -H "token: ${DS_TOKEN}" "${API}/projects/${PROJECT_CODE}"
```

## UI 对照（ego-browser）

关键节点（定义上线、实例运行/成功、补数多实例、定时上线）截 DS UI 对照：
项目 → 工作流定义/工作流实例页，状态列与 API `stateType`/`releaseState` 一致；
截图不得含 token/凭据明文（安全中心页只截打码态）。