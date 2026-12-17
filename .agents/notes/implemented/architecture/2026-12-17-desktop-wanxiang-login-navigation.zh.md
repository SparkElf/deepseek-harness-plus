# Agent Note: 桌面端万相登录保持在主窗口内导航

Status: implemented

[English](2026-12-17-desktop-wanxiang-login-navigation.md) | 中文

## 问题

桌面团队版前面没有 DataOps 网关，请求不会携带受管 bearer，现有 DeepSeek 登录或 API Key 欢迎门槛也连接不了万相账号。万相登录和门户页面的切换也不能另开窗口：用户从桌面壳进入，必须回到同一个 DSH 工作区且会话不丢。设计见 [桌面端万相登录](../../../../docs/design/desktop-wanxiang-login.zh.md)。

## 决定

安装包 builder 把可选的万相地址写入打包 manifest 的 `dshDesktopWanxiang: { baseUrl, webBaseUrl }`（来自 `DSH_DESKTOP_WANXIANG_URL` 和可选的 `DSH_DESKTOP_WANXIANG_WEB_URL`）；不填或留空时安装包仍可正常打包和启动，之后可在设置中配置，`DSH_DESKTOP_EDITION=team` 写入 `dshDesktopEdition: team` 使引导选项仍然出现。桌面壳校验两者为不带路径、查询串、凭据或片段的 HTTP(S) origin。开发构建可从环境变量读取同一地址。

桌面启动通过 Host cookie 读取 `GET /integrations/dataops/connection`。凭据已连接且状态不是 `expired` 时直接进入 DSH 工作区；没有凭据、已过期，或团队版尚未内置万相地址时，显示万相引导欢迎页，提供「登录万相」与「跳过，先进入工作区」两个选项。跳过会不阻塞地打开 DSH 工作区；设置通用页的万相行（以及已挂载 `dataops-managed` 时的连接器页）显示「未连接万相」，允许稍后保存地址并登录。登录会调用 `POST /integrations/dataops/oauth/start`，把主窗口原地导航到返回的授权页。用户保存的地址位于 `<userData>/desktop/wanxiang.json`；保存时写入 `<userData>/desktop/wanxiang.patch.yml`，以 `--patch` 传给桌面 Host，使 Host HMR 用新 origin 重新加载 `dataops-managed`。窗口到达 Host 回环回调后，桌面壳轮询 `/integrations/dataops/connection` 直到交换完成并报告已连接，再把同一窗口导航回 `dsh-app://app/`。如果 Host 握手不存在（连接路由 404 或启动路由失败），桌面壳退回检查共享凭据 `DATAOPS_ACCESS_TOKEN` 是否存在，并在同一窗口打开门户首页作为回退；当独立模式的 `dataops-managed` 进入所有团队版安装包后移除该回退。

桌面壳只允许已配置的万相 origin 和 Host 回调路径原地导航；其他 HTTP(S) 导航保持现有外部浏览器行为。展开侧栏的品牌 logo 调用桌面端 `wanxiang.openPortal` 动作，在同一窗口导航到 `webBaseUrl`；折叠侧栏的 logo 保留展开侧栏开关作用。窗口处在万相 origin 或回调页时，鼠标后退键、Windows/Linux 的 Alt+Left 以及 macOS 的 Cmd+[ 或 Cmd+Left 通过窗口历史返回。

## 曾考虑的替代

**登录和门户页面改用系统浏览器打开。** 用户否决：这会让桌面壳停在隐藏的等待界面并丢失单窗口返回路径；用户明确要求在同一 Electron 窗口内原地跳转。

**为桌面 OAuth 保留独立的 `dataops-integration` 插件。** 否决：独立连接器已退役归档；`dataops-managed` 自动识别受管与独立部署，并统一拥有凭据与 MCP 挂载。

**让渲染进程自己导航到门户。** 否决：渲染进程不拥有已校验的 origin 策略或 Host 回调状态；桌面壳把导航检查、历史和 IPC 发送方校验放在一处。

## 后果

桌面团队版获得统一的登录门槛和窗口内返回路径，打包 manifest 成为 builder 提供万相地址的唯一入口。代价是在 Host 握手路由保证存在前保留门户首页回退、用户覆盖地址时多一个桌面 overlay 文件，并且会话内的 `ReloginPrompt` 动作仍需改为调用桌面窗口内登录流程而不是刷新页面。启动检查与导航策略由 `apps/desktop/tests/desktop-wanxiang.spec.ts`、`apps/desktop/tests/welcome-host.spec.ts`、`apps/desktop/tests/desktop-brand.spec.ts` 以及侧栏品牌测试覆盖。
