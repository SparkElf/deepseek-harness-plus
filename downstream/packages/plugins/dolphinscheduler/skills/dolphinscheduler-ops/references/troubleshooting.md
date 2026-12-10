# 排查手册

## 版本探测 unknown

| 两路探测结果 | 根因 | 处置 |
|---|---|---|
| 都 401 | token 无效/过期/被删 | 重新登录建 token（auth-token.md），更新凭据文件 |
| 都 404 | base 路径错：`DS_BASE_URL` 多带了 `/dolphinscheduler`，或部署上下文路径不同 | 用浏览器打开 UI 确认前缀；standalone 默认 `http://host:12345/dolphinscheduler` |
| 都 000/超时 | 地址/端口/防火墙错 | `curl -sI ${DS_BASE_URL}` 先证连通 |
| workflow 404、process 200 | 旧版本 | 走 api-v2-fallback.md |
| 都 200 | 3.3 兼容层或代理改写 | 以 workflow-* 主路径为准，抽查一个端点响应结构确认 |

## 401（已确认路由正确）

1. token 值错/过期：`GET /access-tokens/user/{userId}` 查有效期（需会话）。
2. **头名错位**：DS 只认字面 `token` 头。经 API 连接器 bearer 认证会把值放进
   `Authorization: Bearer`，DS 不读 → 401。改 api-key（name=`token`，
   location=header）或直连 curl。
3. Cookie 方式：登录 200 但后续 401 = 没带 `sessionId` Cookie。

## 包络 code≠0（HTTP 200 的业务错误）

按 `msg` 定位，常见类：

| msg 特征 | 根因 | 处置 |
|---|---|---|
| project not found / 项目不存在 | projectCode 错或已删 | 重查项目列表取 code |
| workflow definition not online | 定义未上线就启动/定时上线 | 先 release ONLINE |
| release state / 已上线无法删除 | 在线定义直接删 | 先 OFFLINE 再 DELETE |
| process definition name exist | 重名 | 换名或先删旧定义 |
| tenant not found / 租户不存在 | `tenantCode=default` 在目标实例不存在 | `GET /tenants` 查现有租户；用存在的 tenantCode，或经批准建租户 |
| schedule time / cron 解析错 | crontab 非 7 段 Quartz 或时区 id 非法 | 用 preview 端点先验证 |
| Parse backfillTime … error（10000） | 补数 scheduleTime 用了逗号区间裸串 | 3.3 要 JSON：complementStartDate/EndDate 或 complementScheduleDateList |
| start workflow instance error:null（50014） | 补数缺 expectedParallelismNumber（服务端 NPE） | 显式传（串行=1） |
| 参数缺失（400/500 或 msg 提示） | 必填参数漏传（pageNo/pageSize/scheduleTime/failureStrategy/warningType 等） | 对照 api-v33.md 参数表补齐 |

**不要猜错误码数字**；以 `msg` + 端点参数表为准。失败即停，不盲目重试。

## 3.3.x 任务插件缺失（建定义报 10001 / Cannot find TaskChannel）

**自 3.3.0 起二进制包/standalone 镜像不再内置 task 插件**（官方 discussion
#17784）。创建 SHELL 等定义报 `code=10001 request parameter not valid`，
api 日志实为 `Cannot find TaskChannel for : SHELL`。处置：从 Maven Central 下载
对应 `dolphinscheduler-task-<type>-<版本>.jar` 放入 classpath（standalone 放
`worker-server/libs/`，集群放 worker 的 libs）后重启。standalone 镜像另缺
`pstree`（psmisc）：STOP 杀进程树报 `Cannot run program "pstree"`，任务会跑完；
补装 psmisc 或与宿主同发行版时直接拷 `/usr/bin/pstree` 进容器。

## standalone 容器重启丢数据

standalone 用 H2 内存库：`docker restart` 后项目/定义/token 全丢（admin 账号
重新种子化）。重启后必须重新登录建 token、重建测试数据；补装的 jar/二进制在
容器文件系统里保留。

## 启动/补数后查不到实例

- 启动响应 `data` 是 id 列表，但实例落库有延迟：稍候用实例列表按
  `workflowDefinitionCode` 过滤取最新。
- 补数按天生成实例，`commandType=COMPLEMENT_DATA`；串行模式后续日期排队
  （SERIAL_WAIT），不是失败。
- 实例一直 SUBMITTED_SUCCESS：worker 未消费——standalone 查容器日志
  `docker logs <容器>`；集群查 worker 组/租户/环境配置。

## 日志为空

- `taskInstanceId` 用错（拿了 taskCode）：从 `…/workflow-instances/{id}/tasks`
  的 `id` 字段取。
- 任务尚未派发：先看任务实例状态。
- 翻页：返回行数==limit 时递增 skipLineNum 继续。

## UI 与 API 不一致

- 确认 UI 与 API 指向**同一实例/同一项目**（projectCode、实例 id 对齐）。
- UI 有缓存：刷新页面再对照；以 API 包络为准报告差异。
- 截图对照只截状态/日志区域，凭据页（安全中心 token 明文）不入镜。

## 实机验证记录

本技能模板已在 3.3.1 standalone（Docker，all-in-one）按
login→建项目→SHELL 定义→上线→cron→手动运行→日志→补数→重跑→停止→下线→删除
全链实操断言；官方未发布 3.3.0 final 镜像，3.3.x 内 API 一致。
实操发现的偏差回修本 references 并复跑包内 mock 契约测试。