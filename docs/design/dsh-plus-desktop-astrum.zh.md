# DSH Plus 桌面版依赖供给：安装包 builder + 内网 Astrum

[English](dsh-plus-desktop-astrum.md) | 中文

- 日期：2026-12-17。状态：设计。

## 目标

桌面版 DSH Plus 缺少万相 AI 容器里预装的执行依赖。给桌面用户一个内网自建的 Astrum Repository（Rust，npm + PyPI 代理/私有仓库），以及一个安装后在后台下载/安装依赖的安装包；侧边栏显示进度与步骤。

## 已定

- 包仓库：**Astrum Repository**（Rust，MIT），部署在内网主机；**只用 HTTP**。
- 数据库：**复用现有 PostgreSQL**（16+），不单独新起 PG。
- 二进制来源：Astrum 镜像与所需二进制**从外网拷到内网**，安装时不联网拉取。
- 离线灌包：Astrum 的 npm/PyPI 代理由固定版本/哈希的**依赖清单**驱动；tarball/wheel 在外网导出后灌入 Astrum 的 hosted 仓库。
- 桌面目标：**Windows**，Node 24，Python 3.x（尽量新）。
- 限速/并发：Astrum 前挂 nginx（或它自带的限速能力）：按 IP/用户限速、带宽上限、上传/缓存配额。

## 组件

1. **安装包 builder**（内网，运营方）：输入 Astrum 地址 + 凭据（只存凭据引用，不明文）、依赖清单、运行时版本；输出可分发的安装包；可重复构建并记录清单版本/哈希。
2. **部署压缩包**（脚本 + 依赖）：运营方跑脚本 SSH 到目标主机部署 Astrum（配置、`astrum` schema、`pg_trgm`、初始 admin 密码一次性打印），可重入；内含离线 docker 镜像/归档与种子清单。
3. **安装包（Windows）**：安装完成后异步执行依赖下载/安装（npm/PyPI/运行时 + ripgrep、ffmpeg 等二进制），支持断点续传、重试、跳过、校验；侧边栏左下角显示当前步骤/进度，点击打开详情日志。
4. **Astrum 灌包**：外网导出 npm tarball / PyPI wheel（win_amd64、匹配 Python 版本）以及 Node 24 / Python 安装器，导入 Astrum hosted 仓库；Windows 客户端把 npm/pip 指向 Astrum 的 HTTP 地址。

## 待定

- Astrum 每个桌面用户一个账号还是共享只读 token；凭据存 Windows 凭据管理器。
- 限速配置（先确认 Astrum 原生能力，不行用 nginx）。
- 依赖清单的维护方与更新流程；缓存清理/配额。
- Astrum 主机不可达时的离线/降级模式。
- Astrum 升级/备份（PG dump + blob）与回滚。
