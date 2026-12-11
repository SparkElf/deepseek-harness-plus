# 3.3.x API 体系（主路径）

核实依据：apache/dolphinscheduler **3.3.1 tag 官方源码**（api/controller 层逐端点核对）
+ 3.3.1 standalone 实机全链验证。官方未发布 3.3.0 final 镜像/tag（Docker Hub 与
GitHub tags 均只有 3.3.0-alpha→3.3.1），3.3.x 内 API 命名与参数一致；用户生产
3.3.0 适用本文件。下文 `API=${DS_BASE_URL}/dolphinscheduler`。

## 通用约定

- **鉴权**：字面请求头 `token: ${DS_TOKEN}`（LoginHandlerInterceptor 读
  `request.getHeader("token")`）。**不认** `Authorization: Bearer`；sessionId
  Cookie 是 UI 会话方式（见 auth-token.md）。
- **响应包络**：`{"code":0,"msg":"success","data":…}`。`code==0` 才是成功；
  业务错误（项目不存在、未上线、参数错）通常仍返回 **HTTP 200**，必须断言包络
  `code`，不能只看 HTTP 状态。
- **HTTP 状态例外**：创建工作流定义、创建定时、创建 access-token 为 **201 Created**
  （源码 `@ResponseStatus(CREATED)`）；其余多为 200；鉴权失败 401；路由不存在 404。
  业务异常（ApiException/ServiceException）经 ApiExceptionHandler 仍回 HTTP 200 +
  错误包络——探测「路由存在但项目不存在」正是利用这一点。
- **参数形态**：query/form 参数（`@RequestParam`），POST 用
  `application/x-www-form-urlencoded`（`-d` / `--data-urlencode`），**不是 JSON body**；
  `taskDefinitionJson`、`taskRelationJson`、`locations`、`schedule`、`startParams`
  等是「值为 JSON 字符串的表单参数」，用 `--data-urlencode` 传。
- **分页**：请求 `pageNo`（从 1 起）+ `pageSize` 必填；列表响应
  `data = PageInfo {totalList:[…], total, totalPage, pageSize, currentPage, pageNo}`。
- **code 体系**：`projectCode` / `workflowDefinitionCode` / `taskCode` 为 long
  （雪花 id，创建响应返回）；`workflowInstanceId` / `taskInstanceId` / `scheduleId` /
  `userId` 为 int（自增）。**定义用 code，实例用 id**，两套体系不要混。
- **命名注意**：`workflow-definition` 是**单数**，`workflow-instances` /
  `task-instances` 是**复数**（源码 RequestMapping 原文）。

## 端点总表

| 用途 | 方法 路径 | 关键参数 |
|---|---|---|
| 登录 | POST `/login` | userName, userPassword |
| 建 token | POST `/access-tokens` | userId, expireTime[, token] |
| 项目列表 | GET `/projects` | pageNo, pageSize[, searchVal] |
| 建项目 | POST `/projects` | projectName[, description] |
| 项目详情 | GET `/projects/{code}` | — |
| 删项目 | DELETE `/projects/{code}` | 项目内定义需先清理 |
| 定义列表 | GET `/projects/{pc}/workflow-definition` | pageNo, pageSize[, searchVal] |
| 建定义 | POST `/projects/{pc}/workflow-definition` | name, taskDefinitionJson, taskRelationJson[, locations, globalParams, timeout, executionType, description] →201 |
| 定义详情 | GET `/projects/{pc}/workflow-definition/{code}` | data={workflowDefinition, taskDefinitionList, workflowTaskRelationList}（releaseState 在 `.data.workflowDefinition.releaseState`） |
| 改定义 | PUT `/projects/{pc}/workflow-definition/{code}` | 同建定义（需先下线） |
| 上线/下线 | POST `/projects/{pc}/workflow-definition/{code}/release` | releaseState=ONLINE\|OFFLINE |
| 删定义 | DELETE `/projects/{pc}/workflow-definition/{code}` | 必须先 OFFLINE |
| 建定时 | POST `/projects/{pc}/schedules` | workflowDefinitionCode, schedule(JSON串)[, warningType, warningGroupId, failureStrategy, workerGroup, tenantCode, environmentCode, workflowInstancePriority] →201 |
| 定时上/下线 | POST `/projects/{pc}/schedules/{id}/online` 或 `/offline` | — |
| 定时列表 | GET `/projects/{pc}/schedules` | pageNo, pageSize[, workflowDefinitionCode, searchVal] |
| 定时预览 | POST `/projects/{pc}/schedules/preview` | schedule(JSON串)；返回未来触发时间 |
| 删定时 | DELETE `/projects/{pc}/schedules/{id}` | 先下线 |
| 启动/补数 | POST `/projects/{pc}/executors/start-workflow-instance` | 见下节 |
| 实例操作 | POST `/projects/{pc}/executors/execute` | workflowInstanceId, executeType |
| 实例列表 | GET `/projects/{pc}/workflow-instances` | pageNo, pageSize[, workflowDefinitionCode, searchVal, executorName, stateType, host, startDate, endDate] |
| 实例详情 | GET `/projects/{pc}/workflow-instances/{id}` | — |
| 实例的任务 | GET `/projects/{pc}/workflow-instances/{id}/tasks` | — |
| 删实例 | DELETE `/projects/{pc}/workflow-instances/{id}` | 运行中先停止 |
| 任务实例列表 | GET `/projects/{pc}/task-instances` | pageNo, pageSize[, workflowInstanceId, taskName, stateType, startDate, endDate] |
| 任务日志 | GET `/log/detail` | taskInstanceId, skipLineNum, limit（三者必填） |
| 日志下载 | GET `/log/download-log` | taskInstanceId |

## 启动与补数参数（executors/start-workflow-instance）

必填：`workflowDefinitionCode`(long)、`scheduleTime`(string)、
`failureStrategy`(END|CONTINUE)、`warningType`(NONE|SUCCESS|FAILURE|ALL)。

可选（源码默认值）：`startNodeList`、`taskDependType`(TASK_POST)、
`execType`(**START_PROCESS** 默认 | **COMPLEMENT_DATA**)、`warningGroupId`、
`runMode`(RUN_MODE_SERIAL|RUN_MODE_PARALLEL)、`workflowInstancePriority`
(HIGHEST|HIGH|MEDIUM|LOW|LOWEST)、`workerGroup`(default)、`tenantCode`(default)、
`environmentCode`(-1)、`startParams`(JSON串，全局参数覆盖)、
`expectedParallelismNumber`、`dryRun`(0)、`complementDependentMode`
(OFF_MODE|ALL_DEPENDENT)、`allLevelDependent`(false)、`executionOrder`
(DESC_ORDER|ASC_ORDER)。

- **手动运行**：`execType` 缺省（START_PROCESS）；`scheduleTime` 格式
  `"yyyy-MM-dd HH:mm:ss,yyyy-MM-dd HH:mm:ss"`（逗号分隔起止，手动运行填同一时刻）。
- **补数（complement/backfill）**：`execType=COMPLEMENT_DATA`；`scheduleTime`
  为 **JSON 串**（BackfillTime，3.3.1 实机+源码核实）：
  `{"complementStartDate":"2026-12-01 00:00:00","complementEndDate":"2026-12-04 00:00:00"}`
  （区间 **end 排除**）或 `{"complementScheduleDateList":"日期1,日期2"}`。
  **`expectedParallelismNumber` 必传**（缺省 NPE→50014）；串行填 1，
  `runMode=RUN_MODE_PARALLEL` 时填并行度；`executionOrder` 控制日期升/降序；
  `complementDependentMode=ALL_DEPENDENT` 连同下游依赖一起补。
- 响应 `data` 为 `List<Integer>`：手动运行=实例 id；补数=命令 id（实例按业务日
  异步落库，用实例列表按 `commandType=COMPLEMENT_DATA` 过滤查询）。
- 定义必须已 **ONLINE** 才能启动/补数。

## executeType 枚举（实例操作 /executors/execute）

源码 `api/enums/ExecuteType`：`NONE`、`REPEAT_RUNNING`（重跑）、
`RECOVER_SUSPENDED_PROCESS`（从暂停恢复）、`START_FAILURE_TASK_PROCESS`
（从失败节点重跑）、`STOP`（停止）、`PAUSE`（暂停）、`EXECUTE_TASK`。
停止/重跑/暂停属高危写，逐次批准（safety-approval.md）。

## 实例状态（WorkflowExecutionStatus）

`SUBMITTED_SUCCESS`(0 已提交)、`RUNNING_EXECUTION`(1 运行中)、`READY_PAUSE`(2)、
`PAUSE`(3)、`READY_STOP`(4)、`STOP`(5)、`FAILURE`(6)、`SUCCESS`(7)、
`SERIAL_WAIT`(14)、`FAILOVER`(18)。终态：SUCCESS/FAILURE/STOP/KILL 类。

## curl 断言约定

```bash
# GET 模板（所有查询同构）
curl -s -H "token: ${DS_TOKEN}" \
  "${API}/projects?pageNo=1&pageSize=10"
# POST 表单模板
curl -s -X POST -H "token: ${DS_TOKEN}" \
  --data-urlencode "projectName=ds-skill-test" \
  "${API}/projects"
```

每次调用后：解析 JSON → 断言 `code==0` → 才消费 `data`；失败即停并报 `msg`。
创建类（201）同样以包络 `code==0` 为准。