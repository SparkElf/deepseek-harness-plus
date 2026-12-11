# dsh-sql-workbench

[English](README.md) | 中文

面向 DeepSeek Harness 的 Navicat 风格 SQL 工作台。它作为独立 npm 插件运行，向官方 DSH 右侧栏贡献一种 Database 页类型。

## 功能

- 右侧 Navicat 布局：连接选择器、对象树、查询标签页、SQL 编辑器与结果网格。
- SQLite 3.x、PostgreSQL 12-18、MySQL 5.7/8.0/8.4、MariaDB 10.6/10.11/11.x、Apache Doris 2.x/3.x 与 Oracle 12c-23ai 连接。
- 最新 pg 8.23 与 mysql2 3.24 驱动；Oracle 用 oracledb 7 Thin 模式，无需 Oracle Client。
- 数据库、schema、表、视图与列发现。
- 单击数据库/对象详情，双击服务端分页数据预览。
- 可点击列排序、逐列参数化过滤、总行数、翻页与页大小控制。
- 查询草稿按每个 DSH 会话隔离。
- 每会话一个默认当前查询。
- 保存查询库与可编辑工作副本。
- 上下文菜单把数据库、表、视图、保存查询与草稿加入会话。
- AI 工具创建草稿、默认继续编辑当前草稿、检查 catalog 与执行 SQL。
- 官方右侧栏 push、全屏、分栏与浮动标签呈现。
- 中英文 UI 跟随当前 DSH locale。

## 安装

需要 DSH 0.2.1-alpha.2 或更新。DSH peer 是范围而非精确 pin，因此更新的 runtime 无需重新发布本插件即可满足。

    dsh plugin --profile web add @sparkelf/dsh-sql-workbench@0.6.0

重启 dsh web，刷新浏览器，展开右侧栏，从其 Guide 选择 Database。

### 从本 checkout 安装

    pnpm install
    pnpm run build
    dsh plugin --profile web add file:/absolute/path/to/dsh-sql-workbench

## 用户工作流

1. 打开 Database 标签并添加连接。
2. 浏览对象树，或右键表/视图创建查询。
3. 运行 SQL 并检查结果网格。
4. 当草稿应成为保存查询时保存它。
5. 右键数据库、表、视图、草稿或保存查询，选择 Add to conversation。
6. 让模型为某连接生成 SQL。模型创建未保存草稿并置为当前。
7. 后续请求修改同一当前草稿，除非用户显式要求新查询。

打开保存查询会创建工作副本。模型编辑改动工作副本。只有 UI Save 命令更新保存查询。

## AI 工具

- sql_list_connections
- sql_list_catalog
- sql_get_current_query
- sql_create_query
- sql_update_current_query
- sql_run_query

sql_update_current_query 始终寻址调用会话的当前查询。sql_create_query 仅在显式创建新草稿时替换该默认。

## 持久化

插件把非 secret 连接元数据、保存查询、草稿与会话到当前查询的绑定存于：

    ~/.dsh/sql-workbench.json

密码以 AES-256-GCM 加密存于 `~/.dsh/sql-workbench-secrets.json`。独立密钥存于 `~/.dsh/sql-workbench-secrets.key`；两个文件都以 `0600` 模式创建。密码绝不经常浏览器状态或模型工具返回。既有明文密码在首次加载时自动迁移。

最近查询结果、对象详情与预览页住在运行中的 DSH 进程，按会话隔离。

## 开发

    pnpm install
    pnpm run typecheck
    pnpm run build

浏览器 bundle 遵循 DSH 模块加载器契约，内联 CodeMirror、Zustand 与工作台 UI。React 与 Cordis 从 DSH 客户端模块表解析。host 半侧暴露 /dsh-sql-workbench/api/* 与 /dsh-sql-workbench/ws。

## 许可证

MIT
