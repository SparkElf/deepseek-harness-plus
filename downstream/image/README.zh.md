# DataOps web 镜像

[English](README.md) | 中文

构建器组合三个输入：

1. 生成的 `dataops-web` profile 产物（`downstream profile`）；
2. 本地 `@sparkelf/dsh-plus` 包 tarball；
3. 钉住的 DSH CLI（`@deepseek-ai/dsh@0.2.3-alpha.2`）。

镜像从 `/opt/dataops-web/profile` 运行 `dsh --profile dataops-web --no-open`。它是可冒烟的 DSH 安装，不是已发布的生产镜像：部署相关的网络、卷、密钥与 DataOps 工作区网关仍在外部。
