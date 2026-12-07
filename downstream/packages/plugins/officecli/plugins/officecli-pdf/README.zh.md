# officecli-pdf

[English](README.md) | 中文

`@sparkelf/dsh-officecli` 的 OfficeCLI exporter 插件（`kind: exporter`，扩展名 `.pdf`）。它经 DSH officeKit 服务把 `.docx`、`.xlsx`、`.pptx` 转为 PDF，绝不经过第二个渲染引擎。

```text
officecli view report.docx pdf --out report.pdf
  → officecli-pdf export /workspace/report.docx --out /workspace/report.pdf
  → POST http://127.0.0.1:<port>/internal/office-kit/convert
  → ctx.officeKit.convert() (LibreOffice Kit)
  → report.pdf
```

## 协议面

| 调用 | 行为 |
|---|---|
| `officecli-pdf --info` | 打印 `plugin.json` 的 manifest 并退出 0。 |
| `officecli-pdf export <source> --out <target> [--options <json>] [--force] [--quiet]` | 转换一个文件。诊断走 stderr；每 10 秒心跳 `{"heartbeat":true}`。 |

退出码遵循插件协议：`0` 成功、`2` 输入损坏、`3` 不支持的格式、`65` 无效数据、`66` 缺输入、`69` 桥不可用、`70` 内部、`73` 无法创建目标、`75` 临时失败、`77` 权限。OfficeCLI host 把最后一行 stderr（前缀 `officecli-pdf:`）呈现为 `Exporter plugin 'officecli-pdf' failed (exit N)`。

除非传 `--force`（或 `--options` 里的 `{"force":true}`），否则拒绝既有目标。这与 OfficeCLI host 自身契约一致：仅 `--out` 绝不覆盖。

## 桥配置

sidecar 按序读取：

1. `OFFICE_KIT_BRIDGE_CONFIG`（显式路径）
2. `$DSH_HOME/office-kit-bridge.json`
3. `/workspace/.dataops/dsh/office-kit-bridge.json`
4. `$HOME/.dsh/office-kit-bridge.json`

`OFFICE_KIT_BRIDGE_URL` + `OFFICE_KIT_BRIDGE_TOKEN` 覆盖文件（仅测试）。URL 必须是回环；token 以 `X-DataOps-Internal-Token` 发送。

DSH 插件以 `0600` 模式写该文件。它含静态内部 token、回环端口、工作区根与转换限制。token 无过期：轮换意味着替换文件并重启 sidecar 的下一次调用。

## 安装

```sh
./install.sh                       # /opt/officecli/plugins + standard discovery links
./install.sh --prefix /opt/officecli/plugins --bin-dir /usr/local/bin
./install.sh --user                # ~/.officecli/plugins only (no root)
```

`install.sh` 幂等。它把可执行文件与 manifest 放到 `<prefix>/officecli-pdf/`，然后链接标准发现路径 `<officecli-exe-dir>/plugins/exporter/pdf/plugin`（回退到 `~/.officecli/plugins/exporter/pdf/plugin`）与 `<bin-dir>/officecli-pdf`。验证：

```sh
officecli plugins list | grep officecli-pdf
officecli plugins info officecli-pdf
```

## 失败语义

每个失败都显式；绝不回退到 python-docx、LibreOffice 直连或任何其他转换器：

| 桥错误 | Sidecar 退出 | Host `--json` 码 |
|---|---|---|
| 桥配置缺失 / 未监听 | 69 | `plugin_failed` (`office_kit_bridge_unavailable`) |
| 源在工作区外 | 77 | `plugin_failed` (`path_outside_workspace`) |
| 不支持的扩展名 | 3 | `unsupported_feature` |
| 目标已存在 | 73 | `plugin_failed` (`target_exists`) |
| officeKit `timeout` | 75 | `plugin_failed` (`timeout`) |
| officeKit `invalid-document` | 2 | `corrupt_input` |
| exporter 完全未安装 | — | `exporter_not_found`（来自 OfficeCLI core） |

## 许可证

MIT。`@sparkelf/dsh-officecli` 的一部分。
