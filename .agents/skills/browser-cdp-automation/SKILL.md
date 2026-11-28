---
name: browser-cdp-automation
description: Use when driving a real, already-logged-in browser to automate a web UI — attach via Chrome DevTools Protocol or Playwright, especially on WSL/Windows where the debug port is unreachable, when connectOverCDP hangs after "ws connected", or when a script reports success but the page/app state never changed. Covers Chrome 136+ debug-port limits, the WSL→Windows relay, real-vs-synthetic input, and verifying actions against application state instead of DOM assumptions.
---

# 浏览器自动化（CDP / Playwright）

这份技能解决的不是"怎么写选择器"，而是**怎么让自动化真的生效**。

一句话贯穿全文：**动作成功 ≠ 状态改变。** 判断标准永远是应用自己的状态（计数器、列表、接口返回），不是你点完之后自己读回来的那个 DOM 属性。

## 0. 先选路线

| 场景 | 路线 |
| --- | --- |
| 需要复用**已登录**的浏览器（登录要扫码/短信，无法自动） | 接管（attach） |
| 需要页面级细粒度操作（真实鼠标、截图、网络拦截） | Playwright |
| Playwright 连不上，但端口是通的 | 裸 CDP（`Runtime.evaluate` + `Input`） |

接管真实浏览器是这里最常见的需求，因为登录态通常拿不到。

## 1. 接管已登录的 Chrome

浏览器必须带调试端口启动。两个硬限制：

- **Chrome 136+ 拒绝对默认 user-data-dir 开放 `--remote-debugging-port`。** 日常在用的 Chrome 基本都因此不可用，无论启动参数怎么加。
- **`--remote-debugging-address=0.0.0.0` 在现代 Chrome 上已被忽略**，它仍然只绑 `127.0.0.1`。别指望靠这个参数跨机器访问。

所以正确做法是**独立 profile**：

```bash
chrome.exe --user-data-dir='C:\Users\<user>\auto-profile' \
           --remote-debugging-port=9333 --no-first-run --no-default-browser-check
```

在这个 profile 里登录一次，之后长期复用。验证端口：

```bash
curl -s http://127.0.0.1:9333/json/version
```

从 WSL 启动 Windows Chrome 时，**不要**用 `cmd.exe /c start ...`（会阻塞在工具调用里）；直接执行 `.exe` 并 detach：

```bash
setsid nohup "/mnt/c/.../chrome.exe" --user-data-dir='C:\...' --remote-debugging-port=9333 \
  > /tmp/chrome.log 2>&1 < /dev/null &
disown
```

## 2. WSL 连不上 Windows 的调试端口

典型现象：Windows 侧 `IWR http://127.0.0.1:9333/json/version` 正常，WSL 侧 `curl 127.0.0.1:9333` 和 `curl <WindowsIP>:9333` 都空。WSL 日志可能伴随：

```
WSL (pid - ) ERROR: UtilAcceptVsock:273: accept4 failed 110
```

这说明 WSL2 的 localhost 转发坏了，而不是 Chrome 的问题。先确认基础连通性（`ping <网关>`、连一个 Windows 上监听 0.0.0.0 的端口如 445），能通就说明是**端口绑定**问题：Chrome 只绑 loopback，WSL 从另一个地址来，连不上。

三条路，按可行性排：

1. **`netsh interface portproxy`**：最干净，但**需要管理员**。受限环境里通常做不到。
   ```bash
   netsh interface portproxy add v4tov4 listenaddress=0.0.0.0 listenport=9334 \
          connectaddress=127.0.0.1 connectport=9333
   ```
2. **PowerShell TCP 中继**（无需管理员，推荐）。在 Windows 侧跑一个监听 `0.0.0.0:9334`、转发到 `127.0.0.1:9333` 的 TCP 中继，见 `scripts/win-relay.ps1`。
3. 把自动化脚本放到 Windows 侧跑（多数环境没有 node，通常不可行）。

中继起来后，WSL 侧用**主机 IP + 中继端口**访问：

```bash
WINIP=$(ip route | awk '/^default/ {print $3; exit}')
export CDP_BASE="http://$WINIP:9334"
```

`scripts/cdp-lite.mjs` 读 `CDP_BASE`，所以后续脚本不用改。

> 中继是单连接串行处理。CDP 客户端若每条命令都新建 WebSocket 并关闭（`cdp-lite` 就是这么做的），串行完全够用。长连接复用场景才需要考虑并发。

## 3. `connectOverCDP` 卡死

现象：日志停在

```
- <ws preparing> retrieving websocket url from http://127.0.0.1:9333
- <ws connecting> ws://.../devtools/browser/<id>
- <ws connected>
```

然后一路超时，把 timeout 从 30s 调到 90s 也没用。与此同时**页面级 CDP 完全正常**。

浏览器进程多（几十个 chrome.exe）时容易触发。不要在这上面反复调参，直接降到页面级裸 CDP：

```js
const targets = await (await fetch(`${CDP_BASE}/json/list`)).json();
const page = targets.find(t => t.type === 'page' && t.url.includes(host));
const ws = new WebSocket(page.webSocketDebuggerUrl);
// Runtime.evaluate / Input.dispatchMouseEvent
```

`scripts/cdp-lite.mjs` 就是这个最小客户端：`listPages` / `findPage` / `evalInPage` / `clickAt` / `run`。它只做求值与真实鼠标，没有 Playwright 的浏览器级握手，所以不会卡在第 3 步。

## 4. 输入：合成事件经常无效，且**无效得很隐蔽**

这是最贵的一课。三种做法效果完全不同：

| 做法 | 可能的结果 |
| --- | --- |
| `el.dispatchEvent(new MouseEvent('click'))` | Vue/React 处理器常收不到，无反应 |
| `el.click()` | 部分框架有效，多数无效 |
| CDP `Input.dispatchMouseEvent`（真实鼠标） | 最接近用户，通常有效 |

**但真正的陷阱是：合成事件可能让 `input.checked === true`，而应用状态没更新。**

真实案例：对一个单选选项派发 `mousedown/mouseup/click` 后，`checked` 变 `true`，脚本判定"成功"；而页面答题卡仍显示 **0 已答**——应用根本没记录。若按 DOM 回读，整卷会"全部成功、实际全空"。

所以：

- **判据用应用状态**：计数器、已答数、列表项、接口返回。DOM 属性只能当辅助。
- **先测再批量**：拿一道题/一个条目实测每种机制，每试一种就回读**应用状态**，只有状态真的变了才算 WORK。
- **可点目标未必是你以为的元素**：常见 `<input type=radio>` 是 `0x0`、`<label for>` 是空白小方块，真正可点的是整行 `<dd>` / `<li>`。先打印祖先链的尺寸和坐标，挑一个 `width>0` 的可见容器去点。

`Input.dispatchMouseEvent` 的最小实现（`clickAt`）：

```js
await send('Input.dispatchMouseEvent', { type:'mouseMoved',    x, y });
await send('Input.dispatchMouseEvent', { type:'mousePressed',  x, y, button:'left', clickCount:1 });
await send('Input.dispatchMouseEvent', { type:'mouseReleased', x, y, button:'left', clickCount:1 });
```

## 5. 环境漂移：Playwright 突然 `ERR_MODULE_NOT_FOUND`

在宿主/发行版升级后，项目里 `node_modules/playwright` 往往是指向旧版本目录的**符号链接**，旧目录被删就成了断链——`import 'playwright'` 报 `Cannot find package`，但 `ls node_modules/` 看着一切正常。

```bash
readlink -f node_modules/playwright     # 空 = 断链
```

还有第二种同症状但**完全不同**的原因：链接完好，仍然 `ERR_MODULE_NOT_FOUND`。因为 bare `import('playwright')` 是按**脚本文件自身所在目录**向上解析的，不是按 cwd。把诊断/自动化脚本放在技能目录里、项目在别处时，就会"假性失败"——项目里明明能用。

所以判断"项目能不能用 Playwright"必须用 cwd 作基准：

```js
import { createRequire } from 'node:module';
createRequire(join(cwd, 'probe.js')).resolve('playwright');   // 正确
import('playwright');                                          // 按脚本位置，容易误判
```

`scripts/playwright-doctor.mjs` 同时处理这两种情况：用 `createRequire(cwd)` 判定，再按需重链。

## 6. 别用 `pkill -f <脚本名>`

`bash -c "pkill -f foo-driver"` 中，**wrapper 自己的命令行也含 `foo-driver`**，于是把自己杀了，表现为工具调用被 `SIGKILL`、输出截断。同理，`case "$cmd" in *node*foo-driver*)` 的内联写法也会自杀。

两条稳妥做法：

- 用 PID 文件（`run.sh start/stop`）。
- 或把模式写进**脚本文件**里遍历 `/proc/*/cmdline`，并显式跳过 `$$`。

注意：即使写在脚本里，**调用该脚本的那条命令也不要同时出现脚本模式的文本**（例如同一条命令里既有 `kill-x.sh` 又有 `node x-driver.mjs`），否则 wrapper 仍会命中。分开执行。

## 7. 每次动作后怎么确认

按成本从低到高：

1. **应用状态**（最可靠）：计数、列表长度、接口结果。
2. **接口复核**：动作后直接调后端接口，看服务端是否记下。
3. **截图**：给人和自己看，但不要用它当唯一判据。

**不要**把"我点了且没报错"当成成功。这轮里我两次因为这一点误判：一次是 45 题全空转、一次是日志全是 `no-video` 但实际一直在正常播放——两次都是"日志显示失败 ≠ 真的失败"，反之亦然。

## 脚本

| 脚本 | 用途 |
| --- | --- |
| `scripts/cdp-lite.mjs` | 最小 CDP 客户端：列页、求值、真实鼠标点击 |
| `scripts/win-relay.ps1` | Windows 侧 TCP 中继（无需管理员），打通 WSL → Chrome |
| `scripts/playwright-doctor.mjs` | 诊断并修复 playwright 断链 |

```bash
# 1) 起浏览器（独立 profile + 调试端口）
# 2) WSL 连不上就先起中继
powershell.exe -NoProfile -WindowStyle Hidden -File C:\path\win-relay.ps1
export CDP_BASE="http://$(ip route | awk '/^default/ {print $3; exit}'):9334"
# 3) 验证
node scripts/cdp-lite.mjs "example.com" "({url: location.href})"
```

## 边界

调试端口等于把浏览器控制权交出去。**只在自己可控的机器和 profile 上开**，用完关掉；不要把 `--remote-debugging-port` 绑到公网地址，也不要在共享机器上长期留着。

自动化可以替人完成机械操作，但**任何不可撤销的提交（考试交卷、下单、删除、对外发布）都要先拿到人明确同意**。