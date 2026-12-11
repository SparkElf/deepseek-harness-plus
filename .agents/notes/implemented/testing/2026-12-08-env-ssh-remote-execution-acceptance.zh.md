# Agent Note: Environment SSH 远程执行验收

Status: implemented

[English](2026-12-08-env-ssh-remote-execution-acceptance.md) | 中文

## Problem

environment 族的默认挂载随投影与 boot spec 交付（[Plus 默认启用 auto-review 与执行环境选项](../process/2026-12-07-plus-default-review-environment.zh.md)），但没有任何在运行部署上的证据证明：新建会话选项列出已注册的 SSH 主机、选择其一能经远程目录浏览器提交、bash 与 read 调用真的在所选环境上执行。右栏的文件树与终端在会话运行于 SSH 主机时仍显示本机工作区，这个消费侧缺口也没有文档归属。

## Decision

[tests/env-ssh-acceptance-run.mjs](../../../../tests/env-ssh-acceptance-run.mjs) 经共享 verify kit 在隔离 :3091 靶机启动已构建的 personal edition mirror：mirror 的已安装 profile 符号链接进全新 runtime home，部署的凭据与模型配置被拷贝（从不打印），种子标记文件就位。overlay 关闭 system-patrol，并向休眠的 pi-ai adapter 供给 dashscope provider profile——base bundle 以零路由挂载它，直到 provider profile 注册路由，这正是 web 模型页的写入机制——再把该路由的 `qwen4-max` 设为默认模型，密钥经拷贝的凭据解析。环境路由与模型无关。跑完后 runner 断言 boot 就绪、日志干净、经 boot-smoke 扫描器零 skip/waiting bundle 行。

[tests/env-ssh-acceptance.mjs](../../../../tests/env-ssh-acceptance.mjs) 经 kit fixtures 走页面。先选 harness 工作区：草稿会话没有工作目录时选项隐藏，即官方「读取失败时隐藏选项」行为。然后打开环境菜单、选择 `verify-local` Host 别名（本机 sshd、密钥鉴权、主机密钥已在 known_hosts），经目录浏览器采纳 `/root`——其首次列表就是第一次远程调用，会自举 SSH daemon。一次 bash 调用报告 `SSH_CONNECTION`：只有经 SSH 到达的会话才携带它，因此在同文件系统的 localhost 靶上判别远程执行；一次 read 调用报告种子标记内容。最后一个测试记录会话运行于 SSH 主机时右栏的文件与终端表面：只观察，因为让这些表面跟随会话环境是另立的延期工作，披露于 [client-ui-environment README](../../../../packages/experimental/client-ui-environment/README.zh.md#known-limitations-and-deferred-work)。

## Alternatives considered

**用真实远程盒子做 SSH 靶。** 验收拒绝：提供方会在目的地安装 daemon 与 ripgrep，那会写入生产 VPS。专用 Host 别名下的本机 sshd 是已批准的安全靶，`SSH_CONNECTION` 是共享文件系统无法伪造的执行路径判据。

**断言右栏跟随环境。** 拒绝：跟随行为是有独立任务的增强；本改动记录并披露现状，不断言修复。

**用 deepseek 模型回合。** 拒绝：拷贝的 deepseek-account 凭据没有余额（`ACCOUNT_QUOTA`），api-key adapter 的列表回答 401。经 pi-ai provider-profile 机制的 dashscope 路由是部署自身的模型路径，供给方式与模型页相同。

## Consequences

验收机需要本机 sshd、`~/.ssh/config` 中带密钥鉴权的 `verify-local` Host 别名且主机密钥在 known_hosts、远程非交互 PATH 上有受支持的 Node、模型回合有可解析的 `DASHSCOPE_API_KEY` 凭据；runner 拒绝 personal profile 未挂载 environment bundle 的 mirror。environment loader-composition spec 的 confined-command 用例在本 WSL 主机上失败，因为 bwrap 在此不约束；它在未改动的 master 上同样失败，因此是环境性基线红灯，不是挂载的回归。截图经 kit 的资产分支路径上传；boot 零 skip 断言复用 boot-smoke 扫描器，不造第二份 skip 定义。

## Rollback

删除两个验收文件。README 限制条目与本 note 保留：它们记录已交付行为，不是验收 harness。
