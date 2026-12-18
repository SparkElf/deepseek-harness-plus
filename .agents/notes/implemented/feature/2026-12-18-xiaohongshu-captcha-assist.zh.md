# Agent Note: 小红书旋转人机验证辅助

Status: implemented

[English](2026-12-18-xiaohongshu-captcha-assist.md) | 中文

## 问题

小红书连接器（[小红书连接器：扫码登录与模型工具](2026-12-18-xiaohongshu-connector.zh.md)）目前把所有 HTTP 461/471 响应都直接抛成 `XhsVerifyError`。小红书在这些响应里通过 `verifytype`/`verifyuuid` 响应头要求客户端完成 redcaptcha v2 旋转验证码：先调用 `POST /api/redcaptcha/v2/captcha/register`，再调用 `POST /api/redcaptcha/v2/captcha/check`。没有解法时，挑战期间所有工具调用都会失败，包括重新登录后的扫码轮询（`qrcode/status`），用户只能等待。旋转验证码需要视觉判断：注册响应把两张图片 URL 藏在 DES 加密的 `captchaInfo` 字符串里，答案则是旋转角度加一段加密的鼠标轨迹。

## 决定

`src/captcha.ts` 负责纯协议辅助函数。它定义 redcaptcha v2 常量（`captchaVersion` `2.0.0`、`secretId` `000`、`verifyBiz` 跟随捕获到的 HTTP 状态 `461`/`471`、固定 `checkCount` `2`、`captchaInfo` 密钥 `76a2171c`、字段密钥 `mouseEnd` `WquqhEkd`、`time` `vPMvCY4K`、`track` `PYrm8rMk`，以及 286 单位刻度下预计算的固定 `width` 值 `Yv/ZbBx9c9k=`）。它用 TypeScript 实现带 PKCS#5 填充的 DES-ECB，因为本机 Node/OpenSSL 构建在未启用 legacy provider 时拒绝 `des-ecb`，同时避免引入加密或图片依赖。`time` 的字段密钥是 `vPMvCY4K`：公开 issue 文本写的是 `vPMpCY4K`，但录得样本只能用 `vPMvCY4K` 解密（在 DES 奇偶校验位上与 `vPMwCY4K` 等价）；width、`mouseEnd`、`time`、`track` 与 `captchaInfo` 样本都在测试中固定。模块把顺时针角度换算为 `mouseEnd = round(angle / 360 * 286)`，合成单调鼠标轨迹，加密 check 的 `captchaInfo` JSON 字符串，并解码 8 位非隔行 PNG 图片；对整度旋转做圆边颜色连续性搜索，给出可选的 `suggestedAngle`。

`src/captcha-tools.ts` 负责有状态的 `XhsCaptchaAssistant` 与 `xhs_captcha_solve` 工具定义。不带角度调用时，它读取 `XhsClient` 记录的最新挑战，提交 register 请求，解密 `captchaInfo`，把 334x222 背景图和 222x222 中心图下载到 `<会话文件目录>/captcha/`（目录 0700、文件 0600），并返回 `{ rid, backgroundPath, captchaPath, suggestedAngle?, instructions }`。带 `angle` 调用时，它把角度换算为 `mouseEnd`，用已过毫秒数作为 `time`，生成轨迹与加密字段并提交 check。`result.success === true` 时清除客户端保存的挑战、删除待处理图片，并提示模型重试原请求；失败时报告服务端 code 与 message 并要求重新获取验证码。该工具只要求 `enabled=true`，不要求已登录，所以扫码登录轮询遇到的挑战也能处理。

`src/protocol.ts` 在 `XhsClient` 收到 HTTP 461/471 时记录最新的 `verifytype`/`verifyuuid`/`status`，提供 `lastVerifyChallenge()`、`clearVerifyChallenge()`，并新增复用同一签名、Cookie 容器、限流和响应信封处理的签名 POST 方法 `redCaptchaRegister`、`redCaptchaCheck`。`XhsVerifyError` 现在会提示模型调用 `xhs_captcha_solve`。`src/index.ts` 创建一个 assistant，把 `xhs_captcha_solve` 注册到由 `skill:xiaohongshu` 解锁的隐藏 `xiaohongshu` 工具组，并在退出登录时清理待处理的验证码文件。随包技能与 `references/tools.md` 记录流程：不带角度获取，用 `read_image` 查看两张图片（或参考 `suggestedAngle`），提交顺时针角度，然后重试刚才失败的请求一次。

## 曾考虑的替代

**在 `XhsClient` 抛出错误前自动解验证码并重试。** 否决：包内没有旋转验证码模型，单一边缘颜色启发式可能选错角度；模型可以直接查看两张图片并覆盖启发式结果。把解法放在工具里也便于模型在图片不可读时说明情况或询问用户。

**以子进程调用 Python OpenCV/Pillow/PyCryptodome。** 否决：这些库碰巧存在于当前宿主机，但为单一流程引入 Python 运行时或子进程依赖违背包的自包含 Node 设计。纯 TypeScript 的 DES 与 PNG 解码器无需新增依赖即可覆盖协议与角度提示。

**引入 sharp/jimp/pngjs 或 crypto-js/des.js。** 否决：本机 Node 的 OpenSSL 拒绝 DES-ECB，原生图片库又会为一项尽力而为的估算增加安装体积与平台摩擦；纯实现体量小且用样本固定行为。

**check 成功后自动重试原请求。** 否决：解法需要在 461/471 错误与 check 之间进行一轮模型交互，`XhsClient` 在失败调用内没有可等待的求解器。工具返回结果并明确要求重试，可以利用服务端已清除验证状态的下一次请求，同时不把原工具的返回结果藏进验证码工具里。

**使用第三方验证码打码服务或浏览器自动化。** 否决：连接器按设计不依赖浏览器且自包含；把验证码图片发送到外部服务会增加隐私、可用性与凭据风险。

## 后果

连接器在九个登录/读取工具与十三个写操作/管理工具之外新增隐藏工具 `xhs_captcha_solve`，把原先终止流程的 461/471 失败变成有引导的恢复路径。对非官方 redcaptcha v2 接口、DES 密钥与 286 单位旋转刻度的依赖集中在 `src/captcha.ts`，常量命名清晰；小红书修改协议后，工具会如实报解密或 HTTP 错误直到更新适配。`suggestedAngle` 是尽力而为的能力，仅支持 8 位非隔行 PNG；其他图片需要模型或用户给出顺时针角度，角度错误会被校验接口拒绝且不会自动盲猜。固定 `checkCount`（`2`）沿用公开 2.0.0 示例，保留为命名常量便于调整。验证码图片保留在会话文件旁的 `captcha/` 目录，直到 check 成功、下次注册或退出登录。

验证覆盖包内单元测试：width/`mouseEnd`/`time`/`track`/`captchaInfo` 的 DES 样本、角度到 `mouseEnd` 的换算、register/check 请求体、PNG 解码与合成已知角度估算、协议挑战捕获与签名 redcaptcha POST、插件从 471 到下载图片和提交角度再到重试请求的完整流程，以及缺失/失败/停用错误状态。当前环境没有可用的实时 461/471 挑战；实时验证需要触发挑战（例如重新登录后的扫码轮询），然后不带角度调用 `xhs_captcha_solve`，查看返回图片并提交角度。
