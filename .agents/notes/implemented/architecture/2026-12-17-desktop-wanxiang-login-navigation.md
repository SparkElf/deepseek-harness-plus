# Agent Note: Desktop Wanxiang login stays in the main window

Status: implemented

English | [中文](2026-12-17-desktop-wanxiang-login-navigation.zh.md)

## Problem

The desktop team edition runs without the DataOps gateway, so no request carries the managed bearer and the existing DeepSeek sign-in or API-key welcome gate does not connect a 万相 account. Page transitions for 万相 login and portal pages also cannot open a second window: the user enters from the desktop shell and must return to the same DSH workspace without losing the session. The design is documented in [desktop Wanxiang login](../../../../docs/design/desktop-wanxiang-login.md).

## Decision

The installer builder bakes the optional 万相 address into the packaged manifest as `dshDesktopWanxiang: { baseUrl, webBaseUrl }` (from `DSH_DESKTOP_WANXIANG_URL` and optional `DSH_DESKTOP_WANXIANG_WEB_URL`); an omitted or empty value packages and starts normally with later configuration from Settings, and `DSH_DESKTOP_EDITION=team` writes `dshDesktopEdition: team` so the onboarding choice still appears. The desktop shell validates both origins as HTTP(S) origins without path, query, credentials, or fragment. Development builds may read the same URL from the environment.

Desktop startup reads `GET /integrations/dataops/connection` through the Host cookie. A connected credential whose state is not `expired` enters the DSH workspace directly; a missing or expired credential, or a Wanxiang team edition without a baked address, shows the Wanxiang onboarding welcome window with **Sign in to Wanxiang** and **Skip and enter the workspace**. Skipping opens the DSH workspace without blocking; the Settings General Wanxiang row (and the Connections page when `dataops-managed` is mounted) shows **Not connected to Wanxiang** and lets the user save an address and sign in later. Signing in calls `POST /integrations/dataops/oauth/start` and navigates the main window in place to the returned authorization page. The saved user address lives in `<userData>/desktop/wanxiang.json`; saving it writes `<userData>/desktop/wanxiang.patch.yml`, passed to the desktop Host as `--patch`, so Host HMR reloads `dataops-managed` with the new origins. When the window lands on the Host loopback callback, the shell polls `/integrations/dataops/connection` until the exchange reports connected and then navigates the same window back to `dsh-app://app/`. If the Host handshake is absent (connection route 404 or start route fails), the shell falls back to the presence of the shared `DATAOPS_ACCESS_TOKEN` credential and opens the portal home in the same window; that fallback is removed when standalone `dataops-managed` is present in every team build.

The shell allows only configured 万相 origins and the Host callback path to navigate in place; all other HTTP(S) navigation keeps the existing external-browser behavior. The expanded sidebar brand/logo calls the desktop `wanxiang.openPortal` action to navigate the same window to `webBaseUrl`; the collapsed rail logo remains the sidebar expand toggle. While on a 万相 origin or the callback, the mouse back button, Alt+Left on Windows/Linux, and Cmd+[ or Cmd+Left on macOS return through the window history.

## Alternatives considered

**Open the system browser for login and portal pages.** Rejected by the user: it leaves the desktop shell on a hidden waiting screen and loses the single-window return path; the user confirmed in-place navigation in the same Electron window.

**Keep a separate `dataops-integration` plugin for desktop OAuth.** Rejected: the standalone connector is retired and archived; `dataops-managed` auto-detects managed versus standalone deployment and owns the single credential and MCP mount.

**Let the renderer navigate to the portal on its own.** Rejected: the renderer does not own the validated origin policy or the Host callback state; the shell keeps navigation checks, history, and IPC sender validation in one place.

## Consequences

Desktop team builds get one sign-in gate and one in-window return path, and the packaged manifest is the single builder input for the 万相 address. The cost is a temporary portal-home fallback until the Host handshake route is guaranteed, a desktop overlay file when the user overrides the address, and the in-session `ReloginPrompt` action still needing to call the desktop in-window login flow rather than reloading the page. Startup checks and navigation policy are covered by `apps/desktop/tests/desktop-wanxiang.spec.ts`, `apps/desktop/tests/welcome-host.spec.ts`, `apps/desktop/tests/desktop-brand.spec.ts`, and the sidebar brand test.
