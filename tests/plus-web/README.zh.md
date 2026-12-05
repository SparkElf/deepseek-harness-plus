# Plus Web Playwright系统验收

[English](README.md) | 中文

本runner通过真实Plus Web UI验证npm/profile/apply distribution。它启动standalone Supervisor但不启动Desktop或tray，绝不复用production port 3080，不修改显式提供的model seed home，不mock browser requests，也不通过API calls完成business setup或assertions。它structured读取`settings.yaml`，只写入与`DSH_PLUS_TEST_MODEL_LABEL`匹配的provider、model、safe protocol、Responses compatibility及default-model fields；`.credentials.yaml`保持opaque copy。它不打印任一文件，teardown会删除两份isolated seed files。

## 前置条件

standard command先build candidate，使每个local npm tarball都包含published Host与Client artifacts。runner需要`DSH_PLUS_TEST_MODEL_SEED_HOME`、以`DSH_PLUS_TEST_MODEL_LABEL`提供的当前GPT可见名称、`DSH_MINERU_ENDPOINT`（MinerU的parse route本身，例如`http://127.0.0.1:8000/file_parse`，而不是它的origin）、`DSH_DATAOPS_BASE_URL`，以及`DSH_PLUS_TEST_MOBILE_BRIDGE_ARCHIVE`、`DSH_PLUS_TEST_SUPERVISOR_ARCHIVE`、`DSH_PLUS_TEST_SQL_WORKBENCH_ARCHIVE`、`DSH_PLUS_TEST_WORKBENCH_VAULT_ARCHIVE`、`DSH_PLUS_TEST_SSH_MANAGER_ARCHIVE`、`DSH_PLUS_TEST_API_CLIENT_ARCHIVE`、`DSH_PLUS_TEST_MINERU_ARCHIVE`及`DSH_PLUS_TEST_OFFICECLI_ARCHIVE`中的local archives。当real DataOps Web要求account login时，`DSH_PLUS_TEST_DATAOPS_USERNAME`与`DSH_PLUS_TEST_DATAOPS_PASSWORD`只由visible browser form消费；其值不写入runtime metadata或repository files。提供password variable时会禁用Playwright tracing，因为action trace会保留form-fill arguments；page、console及network diagnostics仍保持强制。

```bash
pnpm run test:plus-web
```

Global setup创建ignored `.cache/plus-web-system` tree，只把当前GPT settings与credentials seed到isolated home，checkout exact official revision `fb2c4b9e698e30edb738bca4cf0618587db7d203`，pack local Plus capability与patch packages，安装external MinerU与Office archives，执行`dsh-plus apply`，build patched official source，通过official browser picker选择isolated Workspace directory，并通过packaged Supervisor在`http://127.0.0.1:3081`启动resulting profile，其progress page位于`http://127.0.0.1:3083`。每个browser context通过无process token或browser cookie的clean root URL进入，因此每条UI workflow都会经过Plus-selected disabled policy及保留的Host/Origin trust fence。runtime只拥有自身记录的process group，并在global teardown停止它。isolated home、deployment lock、Web log、traces、screenshots、videos及HTML report保留在该cache中用于diagnosis，并由下一次run替换。

DataOps case保留current visible GPT model，并通过browser为bounded SQL/dsh-genui-chart workflow选择provider公布的**Low** reasoning effort。它证明bundled `genui` skill出现在slash catalog中，并通过compact line-chart contract渲染真实查询结果。Desktop cases还通过Supervisor progress UI覆盖受控重启Session恢复、Trajectory toolbar Session export、Responses gateway setting、三个独立Backup scope及其visible restore isolation、official file upload与durable cards、从official read-only path执行MinerU parsing、OfficeCLI原件生成与official Sidebar file/text preview、DataOps authorization与expired-grant recovery、dshmarket及official Turn folding。Mobile cases在390x844 viewport覆盖installed Mobile Bridge path、official center column内的permission与model popover bounds及保留的Session Header导出操作。每个case记录带stack的page errors、console errors、包括CORS failures的failed requests及HTTP failures；failure保留screenshot/video evidence；未提供form password时还保留trace evidence用于stalls。

Agent Teams在该official revision既不是inherited release capability，也不属于tracked accepted composition：其service、tools、Client UI及Web profile packages均是release families排除且shipped profiles默认disabled的private experimental packages。本suite不声明该surface。

## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
