# Agent Note: Proactive resident session is resumed by id, named, and grouped — never re-created per restart

Status: implemented

[English](2026-12-10-proactive-resident-session-identity.md) | 中文

## 问题

个人主动助手每次重启、每次换 release 都泄漏一个常驻心跳会话，且每个泄漏会话都显示为「未命名」、落在「未分组」。三个原因叠加。其一，`ensureSession` 经 `sessionController.create({ sessionId })` 认领预留 id：宿主只在命名会话仍为空白时复用它，已开过轮次的 resident 保持不变、create 另铸新 id——于是每次启动都铸一个新会话并把整个 `proactive:` 集重指向它（生产一天内一条 heartbeat 任务的 `involvedSessionIds` 积累了九个 id）。其二，认领 cwd 是 `process.cwd()`，即 release 镜像路径；切换后持久化预留归属旧镜像 cwd，create 以 `session/conflict` 拒绝，插件便有意弃旧 id、另认新 resident。其三，`sessionController.create` 不带标题也不挂工作区，而 schedule runtime 的 `nameSession`/`joinWorkspace` 只在 `new_once` 首投路径执行，提前认领+重定向绕过了它，于是没有任何环节给 resident 命名或入组。

同症状集还暴露两个相邻缺陷。schedule runtime 的崩溃恢复（`recoverOutstandingExecution`）在任务已被重定向后仍按 `lastDelivery.targetSessionId` 复活并重排上一次投递的会话，让被弃用的 resident 继续存活。而心跳模型的 NO_ACTION/SLEEP 早退跳过轮次 summary，`summary/` 里只剩 resident 替换审计。

## 决策

resident 遵循守护会话先例（`knowledge-base` guardianSession/guardianSchedule）。`ensureSession` 先按 id 解析：活体 agent 直接复用；持久化会话经 `sessionController.resolveAgent` 按 id 复活，不看其记录 cwd 与已开轮次；仅 `session/not-found` 才按预留 id 创建。存在但忙、写者被占或复活失败的答案推迟到后续 pass，绝不另铸。cwd 冲突替换机制（`isSessionCwdConflict`）移除。

认领 cwd 是每次 reconcile pass 惰性解析的稳定工作区锚：显式 `config.cwd` 覆盖优先，否则 `defaultWorkspace.path`、否则登记在启动目录的工作区、否则首个非群聊工作区、否则启动目录——即守护的 `resolveGuardianCwd` 链。release 镜像路径永不作锚。已归档目标（`workspaceRegistry.archivedSessionIds`，清理裁量杆）视为缺失：在稳定 cwd 下新建唯一 resident，替换映射供重试 pass 复用，`summary/` 审计记录旧 id 已归档/新 id 为权威（留档不删）。create 若答回不同 id——并发首投在 resolve 与 create 之间开掉了预留轮次——保留预留 id，并把铸出的空白会话审计待清理。

每次成功解析后，`dressSession` 经 `sessionTitle` 将会话命名为「超级助手后台」（用户来源标题钉住名字、永不覆盖），将其挂入稳定 cwd 对应工作区，并按守护的有界重试置顶；每一步都只影响展示、尽力而为。

宿主 schedule runtime 中，当任务当前目标不再指向回执会话时 `recoverOutstandingExecution` 返回 false：重定向废弃旧目标的未消费副本，下一次投递解析当前目标。`involvedSessionIds` 本就经编辑路径的 `involved()` 随重定向同步，现由测试钉住。

插件跟踪 resident 的开放轮次（`turn/start` → `user/message` 来源类别 → `assistant/message` 用量与文本 → `turn/end`）。schedule/webhook 驱动的轮次若模型未经 `proactive_ledger` 写 summary，由代码兜底落一份：outcome 按 NO_ACTION/SLEEP/error 标记推导、累计 tokens、末条输出摘录。总开关关闭、compaction 与用户访问轮次、崩溃孤儿 `interrupted` 收尾均不写。

## 曾考虑的替代方案

- **保留 create 优先、冲突即替换（0.1.6–0.1.8 已发布行为）。** 否决：即使不换 release，每次重启也泄漏一个会话，因为命名会话一旦开轮 create 就另铸；冲突路径在切换时再泄一次。
- **把遗留 resident 的 cwd 迁到稳定工作区。** 否决：会话头 cwd 不可变且 `attachSession` 校验它；宿主没有任何面能迁移持久化会话的 cwd。归档遗留 resident、在稳定 cwd 下新建一个是受支持的清理方式，历史保留。
- **去掉提前认领，让 `new_once` 首投去命名和入组。** 否决：任务 schedule 必须在 reconcile 时指向已存在的会话；把全部布防推迟到首次心跳投递会让集合缺位最长 30 分钟，且启动认领路径依旧泄漏。
- **依赖模型每轮自觉写 summary。** 否决：NO_ACTION/SLEEP 早退实证会跳过（生产 `summary/` 只有 resident 替换审计）；该义务必须由代码强制。

## 后果

唯一 resident 跨重启与 release 切换存活；侧栏显示单个命名的「超级助手后台」，置顶于默认工作区。记录在 release 镜像 cwd 下的遗留 resident 按 id 复用并命名，但归档前无法加入稳定工作区——该清理是操作者裁量（归档、绝不删除），随泄漏 id 清单一并上报。每个心跳轮次即使静默退出也留下 summary。恢复守卫使被重定向的任务永不唤醒其弃用目标；弃用收件箱里的未消费提醒留在那里，直到该会话被打开或归档。

## 测试

插件 focused 覆盖（`plugin.spec.ts`）：resident 身份与复用（重启与跨 release cwd 的按 id 复活、仅真缺失才在稳定 cwd 下创建、归档替换仅一次且重试复用并审计、忙时推迟、用户标题钉住、稳定 cwd 链回退、铸出空白审计）与代码兜底轮次 summary（NO_ACTION/SLEEP/error 结果、tokens、ledger 写入抑制、compaction/用户/关闭/interrupted 排除）。宿主 schedule 覆盖：`execution.spec.ts` 重定向恢复（弃用收件箱原样不动、投递解析当前目标）与 `management.spec.ts` `involvedSessionIds` 重定向同步。两个包套件在 `serial-heavy.sh --light` 下全绿。

## 相关

- [Proactive master toggle](../feature/2026-12-09-proactive-master-toggle.zh.md) —— 本 resident 布线在其下 reconcile 的启用开关联动。
