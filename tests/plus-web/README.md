# Plus Web Playwright system acceptance

English | [中文](README.zh.md)

This runner verifies the npm/profile/apply distribution through the real Plus Web UI. It launches the standalone Supervisor but not Desktop or the tray, never reuses production port 3080, mutate the supplied model seed home, mock browser requests, or use API calls for business setup and assertions. It reads `settings.yaml` as structured data and writes only the provider, model, safe protocol, Responses compatibility, and default-model fields matching `DSH_PLUS_TEST_MODEL_LABEL`; it copies `.credentials.yaml` opaquely. It prints neither file, and teardown deletes both isolated seed files.

## Prerequisites

The standard command builds the candidate first so every local npm tarball contains its published Host and Client artifacts. The runner requires `DSH_PLUS_TEST_MODEL_SEED_HOME`, the visible current GPT name in `DSH_PLUS_TEST_MODEL_LABEL`, `DSH_MINERU_ENDPOINT` (the MinerU parse route itself, for example `http://127.0.0.1:8000/file_parse`, not its origin), `DSH_DATAOPS_BASE_URL`, and local archives in `DSH_PLUS_TEST_MOBILE_BRIDGE_ARCHIVE`, `DSH_PLUS_TEST_SUPERVISOR_ARCHIVE`, `DSH_PLUS_TEST_SQL_WORKBENCH_ARCHIVE`, `DSH_PLUS_TEST_WORKBENCH_VAULT_ARCHIVE`, `DSH_PLUS_TEST_SSH_MANAGER_ARCHIVE`, `DSH_PLUS_TEST_API_CLIENT_ARCHIVE`, `DSH_PLUS_TEST_MINERU_ARCHIVE`, and `DSH_PLUS_TEST_OFFICECLI_ARCHIVE`. When the real DataOps Web requires account login, `DSH_PLUS_TEST_DATAOPS_USERNAME` and `DSH_PLUS_TEST_DATAOPS_PASSWORD` are consumed only by the visible browser form; their values are not written to runtime metadata or repository files. Playwright tracing is disabled when the password variable is present because action traces retain form-fill arguments; page, console, and network diagnostics remain enforced.

```bash
pnpm run test:plus-web
```

Global setup creates an ignored `.cache/plus-web-system` tree, seeds only the current GPT settings and credentials into its isolated home, checks out exact official revision `fb2c4b9e698e30edb738bca4cf0618587db7d203`, packs the local Plus capability and patch packages, installs the external MinerU and Office archives, executes `dsh-plus apply`, builds the patched official source, creates an isolated Workspace directory selected through the official browser picker, and launches the resulting profile through the packaged Supervisor at `http://127.0.0.1:3081`, with its progress page at `http://127.0.0.1:3083`. Each browser context enters through the clean root URL without a process token or browser cookie; every UI workflow therefore crosses the Plus-selected disabled policy and the retained Host/Origin trust fence. The runtime owns only its recorded process group and stops it in global teardown. The isolated home, deployment lock, Web log, traces, screenshots, videos, and HTML report remain under that cache for diagnosis and are replaced by the next run.

The DataOps case keeps the current visible GPT model and selects its provider-published **Low** reasoning effort through the browser for the bounded SQL/dsh-genui-chart workflow. It proves the bundled `genui` skill appears in the slash catalog and renders the real query result through the compact line-chart contract. The desktop cases also cover controlled-restart Session recovery through the Supervisor progress UI, Trajectory-toolbar Session export, the Responses gateway setting, three independent Backup scopes and their visible restore isolation, official file upload and durable cards, MinerU parsing from the official read-only path, OfficeCLI original-file production and official Sidebar file/text preview, DataOps authorization and expired-grant recovery, dshmarket, and official Turn folding. Mobile cases cover the installed Mobile Bridge path, permission and model popover bounds inside the official center column, and the retained Session Header export action at a 390x844 viewport. Every case records page errors with stacks, console errors, failed requests including CORS failures, and HTTP failures; failures retain screenshot/video evidence and, when no form password is supplied, trace evidence for stalls.

Agent Teams is not an inherited release capability or part of the tracked accepted composition at this official revision: its service, tools, Client UI, and Web profile packages are private experimental packages excluded from release families and disabled by shipped profiles. This suite does not claim that surface.

## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
