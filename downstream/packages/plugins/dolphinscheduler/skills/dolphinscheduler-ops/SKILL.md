---
name: dolphinscheduler-ops
description: DolphinScheduler 运维技能：版本探测先行，按版本路由 REST API 模板（3.3.0 主路径 workflow-*，2.x/3.2 回退 process-*），覆盖项目、工作流定义、上线下线、cron 定时、手动运行、实例查询、任务日志、补数、重跑、停止与删除清理。触发：用户提到 DolphinScheduler / DS 调度平台、工作流上线下线、定时调度、实例重跑/停止、补数（backfill/complement）、任务日志排查，或给出 DS 地址与 token 要求查询/操作。安全铁律：生产环境启动/停止/重跑/删除/补数必须逐次用户批准；token 凭据只放 gitignored 文件，禁打印禁截图。Use when the user asks to query or operate an Apache DolphinScheduler cluster (projects, workflow definitions, schedules, workflow instances, task logs, complement/backfill) through its REST API. Do NOT trigger for other schedulers (Airflow, Azkaban, XXL-JOB) unless the user names DolphinScheduler.
summary: DolphinScheduler 运维：版本探测 + REST 模板 + 逐次审批（3.3.0 实机验证）
---

# DolphinScheduler 运维

薄主文件：只放触发、铁律、版本探测与路由表。API 细节、curl 模板、审批矩阵全部在
`references/`，**按需加载对应文件，不要一次性全读**。

## 触发

用户提到 DolphinScheduler / DS 调度、工作流上线下线、cron 定时、实例重跑/停止、
补数（backfill/complement）、任务日志排查，或给出 DS 地址 + token 要求查询/操作。
其他调度器（Airflow/Azkaban/XXL-JOB）不触发，除非用户点名 DolphinScheduler。

## 安全铁律（先读，违反=事故）

1. **生产环境写操作逐次批准**：启动/停止/重跑/删除/补数/上线下线/定时变更，每一次
   单独向用户报批（对象+动作+影响面），批准只对当次当对象有效，不得批量预批。
   矩阵见 [references/safety-approval.md](references/safety-approval.md)。
2. **token 凭据纪律**：凭据只写 gitignored 文件（如仓库 `.secrets/` 下），禁打印、
   禁写日志、禁入截图、禁提交。模板一律引用 `${DS_TOKEN}` 环境变量，不内联明文。
3. **只读先行**：未获写批准前只做 GET 查询；写操作仅限用户明确指定的项目/工作流。
4. **每步断言**：每个 API 调用后断言响应包络 `code == 0`（失败即停，报 msg，不盲目
   重试）；关键状态变化用 DS UI 截图对照（ego-browser，凭据不入镜）。
5. **不新造工具面**：一切调用走现有 shell 工具跑 curl 模板；不经 API 连接器
   （连接器 bearer 认证会把 token 放进 `Authorization` 头，DS 只认字面 `token` 头）。

## 第 0 步：地址与凭据

向用户要 `DS_BASE_URL`（形如 `http://host:12345`，不含 `/dolphinscheduler`）与
token。缺 token 时按 [references/auth-token.md](references/auth-token.md) 用账号
登录创建（凭据落 gitignored 文件）。两者就绪后 `source` 进环境，全程引用变量。

## 第 1 步：版本探测（必做，路由依据）

DS 3.3 起 API 改名 `workflow-*`；3.2 及以前是 `process-*`。用同一 token 探测：

```bash
probe=$(curl -s -o /dev/null -w '%{http_code}' -H "token: ${DS_TOKEN}" \
  "${DS_BASE_URL}/dolphinscheduler/projects/0/workflow-instances?pageNo=1&pageSize=1")
if [ "$probe" = "200" ]; then echo v33; else
  probe2=$(curl -s -o /dev/null -w '%{http_code}' -H "token: ${DS_TOKEN}" \
    "${DS_BASE_URL}/dolphinscheduler/projects/0/process-instances?pageNo=1&pageSize=1")
  if [ "$probe2" = "200" ]; then echo v2; else echo unknown; fi
fi
```

- `v33`（HTTP 200，哪怕包络 code≠0，如项目不存在）→ 走 3.3 主路径。
- `v2`（workflow-* 404 而 process-* 200）→ 走回退路径。
- `unknown`（两路都非 200：401=token 无效；404=地址/上下文路径错）→ 先排查，
  见 [references/troubleshooting.md](references/troubleshooting.md)，不得猜版本硬跑。

## 路由表（按需加载）

| 场景 | 加载 |
|---|---|
| 登录、创建/管理 token、凭据文件纪律 | [references/auth-token.md](references/auth-token.md) |
| 3.3 API 体系：token 头、code 体系、分页、响应包络、补数参数 | [references/api-v33.md](references/api-v33.md) |
| 2.x/3.2 旧命名回退（process-*） | [references/api-v2-fallback.md](references/api-v2-fallback.md) |
| 工作流定义 CRUD、上线下线、cron 定时、手动运行、补数 | [references/workflow-ops.md](references/workflow-ops.md) |
| 实例查询、任务日志、重跑/停止、实例删除 | [references/instance-ops.md](references/instance-ops.md) |
| 401/404/包络错误码、探测 unknown 排查 | [references/troubleshooting.md](references/troubleshooting.md) |
| 写操作审批矩阵与批准话术 | [references/safety-approval.md](references/safety-approval.md) |

## 执行纪律

- 模板中 `${DS_BASE_URL}`/`${DS_TOKEN}`/`${PROJECT_CODE}` 等占位符先替换再执行；
  响应包络与分页字段含义见 api-v33.md，断言 `code==0` 后才消费 `data`。
- 删除类操作先下线再删（定义），先停实例再删（实例）；清理顺序见 workflow-ops.md。
- 实机验证记录（3.3.0 standalone 全链）随包发布说明存档；模板若与实机响应不符，
  以实机为准回修 references 并复跑 mock 契约测试。