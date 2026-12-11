# Bot scope Playwright system acceptance

English | [中文](README.zh.md)

This runner verifies the bot scope editor and its save → bot entity → new-session enforcement chain through the real Plus Web UI. It drives an isolated dev instance of the deployed Plus release (the release's own CLI against a fresh `DSH_HOME` whose profile symlinks the deployed packages and whose knowledge root is a private fixture tree); production port 3080 is never reused, restarted, or stopped. Every business step and assertion goes through the page — no `page.route`, mock, direct API/SQL, or backend SDK.

## Prerequisites

The deployed release must already carry the bot-agent build under test (the targeted client deploy). The runner reads the release path from `DSH_BOT_SCOPE_RELEASE` (default `/root/.dsh/releases/plus/plus-128`) and the production home it copies credentials and model configuration from via `DSH_BOT_SCOPE_PROD_HOME` (default `/root/.dsh`). The stale-host variant reads the pre-deploy host bundle from `DSH_BOT_SCOPE_STALE_LIB` (default the `bot-btn-bg-20261204-235838` deploy backup), reproducing the host/client skew that showed "加载失败" before the unified restart.

```bash
pnpm run test:bot-scope-web
```

Global setup adopts a recorded running instance or launches a fresh one at `http://127.0.0.1:3085` (`DSH_BOT_SCOPE_PORT`), seeds the fixture knowledge tree, and creates an isolated workspace directory. The stale-host case launches its own instance at `http://127.0.0.1:3086` (`DSH_BOT_SCOPE_STALE_PORT`) and stops it in its fixture teardown. The runtime owns only its recorded process group; teardown stops an instance it launched and leaves an adopted one. Evidence screenshots, traces, videos, and the HTML report stay under `.cache/bot-scope-web`.

## Cases

- **Scope card load**: the tool/skill universes render as searchable checked lists and the knowledge scope renders the personal-edition file tree (owner children flush at the top, internal graph folder hidden).
- **Knowledge tree interaction**: folder selection covers descendants (covered rows read checked and disabled), chips remove and clear, search keeps matches and their ancestor chain.
- **Persistence**: a saved whitelist/blacklist/knowledge scope survives reopening and a full page reload, then deletes cleanly.
- **Skill enforcement**: a denied skill disappears from the new session's slash catalog while an allowed one remains.
- **Tool + knowledge enforcement**: a new session runs an in-scope knowledge write, denies an out-of-scope write through the knowledge guard, masks a non-allowlisted tool from the model surface, and cleans up through an allowed delete tool.
- **Stale-host error recovery**: the narrowed policy block shows the load failure and a retry control under the pre-deploy host bundle.

Each case records page errors with stacks, console errors, failed requests, and HTTP failures through the shared Plus Web diagnostics; failures retain screenshot/video/trace evidence.
## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
