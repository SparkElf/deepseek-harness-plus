# @sparkelf/dsh-api-client

[English](README.md) | 中文

受 Apifox 启发的官方右侧栏 API 工作台，面向 DeepSeek Harness 0.1.5，采用与 SQL-Workbench 对齐的紧凑排版、视口安全的 portal 菜单、自定义可搜索选择器、请求标签页、聚焦式请求编辑，以及随所在面板宽度自适应的请求/响应分栏。

## 当前能力

- 持久工作区、嵌套集合契约、环境、请求与有界响应历史。
- 方法、URL、查询参数、 header、授权、body、环境、响应与历史视图。
- Basic、Bearer、API-key 与 OAuth-token 授权只在 Host 内经共享加密 Workbench vault 解析。
- 显式浏览器 Send 动作，30 秒超时、仅 HTTP(S) URL、重定向处理与 2 MiB 响应体上限。
- 级联删除工作区、集合、环境、请求、历史与 secret。
- 脱敏的 Send to conversation 动作，以及非 secret 的 api_list_requests、api_get_request、api_prepare_request 模型工具。

模型工具不能执行请求或读取 secret 环境/授权值。请求 body 支持 JSON、text、XML、form 编码、GraphQL、结构化 multipart 部分与 Base64 二进制数据。Host 侧 cookie jar 回放匹配的响应 cookie。工作区可导入 Postman Collection v2 或 OpenAPI 3 JSON 并导出任一格式。本版本不含脚本钩子与 AWS SigV4。
