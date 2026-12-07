# seed/ — 构建输入的跟踪副本

[English](README.md) | 中文

工作区构建上下文把大产物排除在版本控制外。`xlsx-0.20.3.tgz` 是唯一例外：公开路径曾依赖 `cdn.sheetjs.com` 获取上游 tarball 再重新打包，而该 CDN 可能截断或停滞。提交已重新打包的产物使公开路径在此输入上不依赖网络。

| 文件 | 字节 | SHA-256 | MD5 |
| --- | --- | --- | --- |
| `xlsx-0.20.3.tgz` | 2412635 | `275220ad69ba7721886e274d3a635ef5b04a9404cf0019f631bc19b8faa05c2a` | `5ab9436a1aabeae822c3ed26dd1465d9` |

`scripts/prepare-inputs.sh --public` 在对照 `../inputs.lock.json` 的 `vendorTarballs` 行校验后，把此文件复制到 `context/vendor/xlsx-0.20.3.tgz`，并把来源报告为 `repo-seed`。当 seed 缺失或不匹配时，脚本回退到 SheetJS CDN 与记录的 `source.fallback.recipe`。

此文件与 `../inputs.lock.json` 中 `source.commit` 处的 `dataops/infra/docker-workspace/vendor/xlsx-0.20.3.tgz` 逐字节一致。钉住的 SheetJS 版本变更时，同时刷新文件与行摘要；`seed/` 在 Docker 构建上下文之外，因此是复制进去而非发送给 daemon。
