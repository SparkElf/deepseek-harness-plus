# 认证与 token 凭据纪律

适用：DolphinScheduler 3.3.x（3.2/2.x 登录与 token 端点同名，见 api-v2-fallback.md）。
以下端点均已对照 3.3.1 官方源码（LoginController / AccessTokenController）并在
3.3.0 standalone 实机跑通。Base 记法：`API=${DS_BASE_URL}/dolphinscheduler`。

## 两种鉴权方式

1. **token 请求头（推荐，脚本/Agent 用）**：每个请求带字面头 `token: <值>`。
   DS 不读 `Authorization: Bearer`——把 token 配成连接器 bearer 认证会 401。
2. **sessionId Cookie（UI 用）**：`POST /login` 成功后 `Set-Cookie: sessionId=…`，
   后续请求带 Cookie。curl 用 `-b "sessionId=${DS_SESSION_ID}"`。

## 登录（账号密码 → sessionId）

```bash
curl -s -X POST "${API}/login" \
  -d "userName=${DS_USER}" -d "userPassword=${DS_PASSWORD}"
```

- 表单参数：`userName`、`userPassword`（不是 JSON body）。
- 成功包络：`{"code":0,"msg":"login success","data":{"sessionId":"…","securityConfigType":"…"}}`，
  同时响应头 `Set-Cookie: sessionId=…; HttpOnly`。
- standalone 镜像默认管理员：`admin` / `dolphinscheduler123`（仅限本地测试容器；
  生产凭据向用户索取，不得猜测）。

## 创建 API token（需管理员会话）

```bash
# userId=1 通常是 admin；expireTime 格式 yyyy-MM-dd HH:mm:ss
curl -s -X POST "${API}/access-tokens" \
  -b "sessionId=${DS_SESSION_ID}" \
  -d "userId=1" -d "expireTime=2027-12-31 23:59:59"
```

- 参数：`userId`（int，必填）、`expireTime`（必填）、`token`（可选，自定义值；
  缺省服务端生成 32 位随机串）。
- 成功 `data` 即 AccessToken 对象，其中 `token` 字段是凭据值。
- 只生成不落库：`POST /access-tokens/generate`（同 userId/expireTime，返回字符串）。
- 查询：`GET /access-tokens/user/{userId}?pageNo=1&pageSize=10`；
  删除：`DELETE /access-tokens/{id}`；更新：`PUT /access-tokens/{id}`。

## 凭据文件纪律（铁律）

- 凭据只写 **gitignored** 文件。本仓约定 `.secrets/`（根 .gitignore 已含）：
  `.secrets/ds-<环境名>.env`，内容形如：

  ```bash
  DS_BASE_URL=http://127.0.0.1:12345
  DS_TOKEN=<token 值>
  # 可选：DS_SESSION_ID / DS_USER / DS_PASSWORD（登录链用）
  ```

- 写入前确认 `git check-ignore .secrets/ds-<环境名>.env` 命中；未命中先修
  .gitignore，再写凭据。
- 加载：`set -a; source .secrets/ds-<环境名>.env; set +a`。
- **禁打印**（不 `cat`/`echo` 凭据文件、不把 token 值写进回复/日志/commit）、
  **禁截图**（UI 截图前确认页面不含 token 明文；安全中心 token 列表页只截打码态）、
  **禁提交**（提交前 `git status` 核对无 `.secrets/` 路径）。
- 模板与示例永远用 `${DS_TOKEN}` 占位，不内联真实值。

## 401 快速定位

| 现象 | 根因 | 处置 |
|---|---|---|
| 所有请求 401 | token 过期/被删/值错 | 重新登录创建 token，更新凭据文件 |
| 只有连接器调用 401，curl 正常 | token 被放进 `Authorization` 头 | 改 api-key 认证（name=`token`，location=header）或直连 curl |
| 登录 200 但后续 401 | Cookie 未带上 | curl 加 `-b "sessionId=…"` 或改用 token 头 |