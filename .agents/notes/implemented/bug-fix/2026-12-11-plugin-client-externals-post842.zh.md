# Agent Note：#842 之后插件 client 白名单补齐 /client 面

Status: implemented

[English](2026-12-11-plugin-client-externals-post842.md) | 中文

## 问题

[#842](https://github.com/SparkElf/deepseek-harness-plus/pull/842) 把 downstream forks/plugins 的 89 处包根引用机械迁到 `/client` 子入口，但插件手写的 `tsdown` 白名单没有跟上：九个插件包的 `CLIENT_EXTERNALS` 只列 `@deepseek-ai/dsh-client-ui-primitives` 包根，而其 `src/client` 值导入 `@deepseek-ai/dsh-client-ui-primitives/client`，插件 purity 门按指定符精确匹配，client 面构建即以 `client bundle cannot import non-platform package` 失败。发布批 prepack 构建全部包，缺口阻塞发布。dataops-im 没有 purity 门，在未构建的工作树里实测假绿：rolldown 报 `UNRESOLVED_IMPORT` 并把解析不到的 `/client` 导入当外置；在依赖 `lib/` 已构建的 prepack 环境里，同一导入会解析成功并把 primitives 行内联成私有副本，重复模块身份。fork 镜像已由 [task-bus React 19 单副本与 fork /client 模块表条目](2026-12-11-taskbus-react19-and-fork-client-face-externals.zh.md) 补齐；插件面仍缺。

## 决策

九个白名单（chart、dataops-account、dataops-im、dataops-managed、group-chat、knowledge-base、ocr、officecli、task-bus）各在包根条目旁补 `'@deepseek-ai/dsh-client-ui-primitives/client'`，判定与 fork 笔记相同：`/client` 与包根命名同一模块表行（loader 剥后缀），故补白名单条目而非把导入面改回包根拼写、偏离仓内惯例，purity 门保持精确匹配语义。只补实际被值导入的子入口：这些包里的 `@deepseek-ai/dsh-client-ui-slots/client` 引用均为 type-only 导入与 `declare module` 增广，构建期擦除，故不加 slots 条目。mobile-bridge 存在同一缺口，由在途 bridge-fix 改动修复，不在本笔记范围。knowledge-base 白名单 doc 注释补同一行事实，使其「PLATFORM_MODULES 子集」断言对 `/client` 拼写保持准确。

## 曾考虑的替代方案

**把插件导入改回包根拼写。** 拒绝，理由与 fork 笔记一致：仓内代码经 `/client` 称呼手写包根；包根拼写是仓外代码的兼容面。

**给每个插件门加后缀覆盖谓词。** 本轮拒绝：这要改九个包的门逻辑并配各自的拒绝测试；显式条目让手写门保持精确匹配、失败即关，diff 最小，未来其他子路径的值导入会在门处响亮失败并获得自己的条目。

**为与 bridge 修法对称而同时补 `slots/client`。** 拒绝：type-only 引用不会到达打包器，该条目会是死白名单行；bridge 改动多补的条目无害，不回退。

## 后果

除 mobile-bridge 外全部 downstream client 面构建绿；mobile-bridge 在其自身修复合入前保持 master 红态。发布批 prepack 不再在九个包上撞 purity 拒绝。构建产物 `require("@deepseek-ai/dsh-client-ui-primitives/client")`，loader 以与包根拼写相同的 primitives 行应答。dataops-im 的外置变为声明式：无 `UNRESOLVED_IMPORT` 警告，也不再随环境误内联。白名单保持精确匹配，下一个无条目行的 `/client` 值导入会在构建门失败，而非运行时。

## 验证

工作树 `dsh-plus-client-externals-post842`，基线为 [#866](https://github.com/SparkElf/deepseek-harness-plus/pull/866) 合入后的 origin/master。20 包 client 面矩阵在 `--medium` 资源闸下串行，每包只构建其 browser 配置：修前九包红于同一 purity 错误（chart、dataops-account、dataops-managed、group-chat、knowledge-base、mobile-bridge、ocr、officecli、task-bus），dataops-im 绿但带 `UNRESOLVED_IMPORT` 警告；修后 19/20 绿且全部产物 `node --check` 通过（含 better-sidebar 六个 bundle），mobile-bridge 红为未修 master 态、由 bridge 修复覆盖。better-sidebar 须先跑其 build 脚本的 mermaid 帧资产生成再 tsdown；其首轮矩阵红是缺生成物，非白名单。focused spec：根 lane 7 文件 / 66 测试过，包 lane 4 文件 / 28 测试过，覆盖涉改包；7 个 spec 文件在新工作树带存量加载失败（vendored cordis 与安装 pin 的 primitives 解析），stash 掉本改动后失败完全一致，证零回归。
