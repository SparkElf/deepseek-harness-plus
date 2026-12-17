# hook4 模式（微信 4.2.1.53）运行手册

> 实验性。当前验证状态：接收（读 SQLCipher 库）+ 群列表 + 登录状态 + 发送（改会话目标 + 后台 UI 投递）均已在本机实测通过；最小化/托盘状态下同样可用（发送用 PostMessage，不抢前台）。**尚未在真实群做端到端 @ 往返验证。**

## 组成

| 部件 | 作用 |
|---|---|
| `wechat_bridge_service.py --mode hook4 --key-file <64位hex>` | HTTP 桥（/status /health /groups /contacts /events /send /kill），读库收消息 + UI 投递发消息 |
| `thisprobe*.dll`（注入 Weixin 主进程，hook `0x1b56b80`） | 记录 `this` 指针到 `this.txt`（`<pid> <thishex>`）；`/send` 要用它 |
| `wx_key.dll` + 登录期 watcher | 抓 SQLCipher 密钥（只在登录瞬间吐；退出→重新登录一次触发）→ 写 `key.txt` |
| Python 3.13 runtime（WeChatAgent 打包版，含 sqlcipher3 + zstandard） | 读库用（系统 Python 3.12 没有 sqlcipher3 轮子） |

`--key-file` 与 `this.txt` 路径可用环境变量覆盖：`WECHAT_HOOK4_DB_ROOT`、`WECHAT_HOOK4_THIS_FILE`（默认 `D:\tmp\wxbridge\this.txt`）。

## 启动步骤（当前手工版）

1. 起 Python 3.13 runtime 的 `python.exe wechat_bridge_service.py --host 127.0.0.1 --port 8765 --mode hook4 --key-file <key.txt>`。
   首次启动会生成并打印 `bridge-token.txt`。
2. 起微信（登录后）→ 注入 `thisprobe.dll` 到主进程（`inject.py <pid> <dll>`）。
   在微信里随便发一条消息（或等一次发送），`this.txt` 才会被写出（hook 命中 0x1b56b80）。
3. 连接器页填 endpoint + token，开总闸、配白名单群。

## /send 的实现要点（4.2.1.53 逆向结论）

- UI 发送时 `this+0x270` 的 std::string = 当前会话 wxid → 被拷进 `msg+0xb0`（发送目标）。
- `/send` 的做法：临时把 `this+0x270` 写成目标 room wxid → PostMessage `WM_CHAR` 打字 + `VK_RETURN` → 睡 0.5s → 恢复原目标 → 按分片 local_id 快照查库确认落库。
- `atWxids` 以 `@昵称\u2005` 文本前缀形式拼进正文（不是真正的微信 mention token）。
- `atWxids` 支持多个 wxid 与 `@all`（`@all` 在 UI 过滤框按「所有人」查找）；群昵称优先取 `chat_room.ext_buffer`（兼容顶层 field 1/2 两种布局），缺失时回落到群成员列表的联系人名字。
- 能力限制：目标 wxid 长度 ≤ 该 string 的 cap（通常 31）；超过会报错。当前依赖微信窗口存在并保持「输入框有焦点」（上一次切过会话/发过消息即可）。
- 引用回复：`/send` 可带 `quote: {svrid?, text?}`（或仅 `text` 防误配）。仅支持当前已打开会话里最新的一条消息，且只会定位登录账号自己的绿色气泡；目标会先与分片库里最新一行（`server_id` / 文本）核对，再用右键菜单（第 9 项「引用」，键盘 ↓×9 + 回车）进入引用态，`WM_CHAR` 输入正文并回车，最后按新行的 `local_type=49`、`<type>57</type>` 与 `refermsg/svrid` 校验落库。限制：不能和 `atWxids`/`atNames` 同时使用；依赖 4.2.1.53 中文右键菜单布局；引用他人消息未支持；发送时目标会话必须处于打开状态。

## 已知要注意的坑

- 单步追踪（TF+VEH）曾把微信搞崩两次——不要对在用微信跑。
- 改 `this+0x270` 后一定要恢复原值（发送代码里 finally 恢复）；之前手工改错值/忘恢复导致过误发。
- 2026-12-16 上午发生过的误发：`ctxprobe1` → 劳清 7.18 私聊；`X9` → 橘子开发组群（当时判定与改 ctx+0x2f8 有关，后用户澄清当时会话被切到了群）。测试请务必在「文件传输助手」或明确许可的测试群做。
- `session.db` 可能残留 `wxid_nonexistent0001` 幽灵会话（测试中产生的，无 UI 显示）。
