# Bot self-profile Playwright system acceptance

English | [中文](README.zh.md)

This runner verifies the super assistant's self-profile through the real Plus Web UI: the detail card's edit/save/persistence chain, the session tools' read/write chain, and the profile's injection into a new session's real model reply. It drives an isolated dev instance of the deployed Plus release whose profile materializes the repo-built bot-agent lib (`packages/plus/bot-agent/lib`) over the deployed packages; production port 3080 is never reused, restarted, or stopped. Every business step and assertion goes through the page — no `page.route`, mock, direct API/SQL, or backend SDK.

## Prerequisites

Build the package first (`npx tsc -b packages/plus/bot-agent && npx tsdown` inside `packages/plus/bot-agent`); global setup fingerprints `lib/index.js` and relaunches the instance whenever the build changes. The runner reads the release path from `DSH_BOT_SCOPE_RELEASE` (default `/root/.dsh/releases/plus/plus-128`) and the production home it copies credentials and model configuration from via `DSH_BOT_SCOPE_PROD_HOME` (default `/root/.dsh`), so the session cases run real model turns.

```bash
pnpm run test:bot-self-profile-web
```

Global setup adopts a recorded running instance only while the built lib is unchanged, otherwise launches a fresh one at `http://127.0.0.1:3087` (`DSH_BOT_SELF_PROFILE_PORT`). Evidence screenshots, traces, videos, and the HTML report stay under `.cache/bot-self-profile-web`.

## Cases

- **Card edit and persistence**: the built-in detail shows the self-profile card; editing address and verbosity through the toggle saves through the form, and the values survive a full page reload; the case clears the profile afterwards.
- **Session read/write and injection**: a super-assistant session writes the profile through `bot_self_profile_update` (structured fields plus reason), reads it back through `bot_self_profile_get`, the detail card shows the tool-written value, and a NEW session answers the address question from the injected profile without the user repeating the setting; the case clears the profile afterwards.

Each case records page errors with stacks, console errors, failed requests, and HTTP failures through the shared Plus Web diagnostics; failures retain screenshot/video/trace evidence.

## 运行范围（CI-only）

本套件为 Playwright 载体，**仅远端 CI 门禁运行**；本地浏览器/UI 验收一律 ego-browser（ego-lite），禁本地跑本套件（AGENTS 最小测试范围+ego 强制）。
