# `@sparkelf/dsh-dataops-im`

English | [中文](README.zh.md)

DSH integration for the DataOps IM bot. One package, two modes, split by file:

| mode | Role | Files |
|---|---|---|
| `admin` | only registers the DSH settings page "IM bot" and the same-origin proxy; loads no IM channel and registers no tools/skills/context | `src/admin/**`, `src/client/**` |
| `connector` | loads `@xmanrui/dsh-im` and gates its tools and `/api/dsh-im/*` management routes | `src/auth.ts`, `src/gating.ts`, `src/connector/**` |

The entry `src/index.ts` is maintained by the connector side: every mode first `await registerAdminProxy(ctx, { baseUrl })`, then `mode === 'connector'` assembles the channel and gating.

## Data and authorization

- The settings page data comes from DataOps `GET/POST/PATCH/DELETE /api/im/bots`, `POST /api/im/bots/:id/test`;
- The host proxy forwards the gateway's `Authorization: Bearer <jwt>` to DataOps unchanged; the plugin **does not decide permissions**;
- Visibility is decided by `{allowed}` from `GET /api/im/capability`: non-admins register no section;
- Write interfaces require `system:im:manage`; Secrets are stored only in the DataOps secret store (`im-bot/<uuid>`), responses return only `secretConfigured`, and Bot IDs are always masked.

## Build

```bash
pnpm --filter @sparkelf/dsh-dataops-im build   # tsc 声明 + tsdown 双产物（lib/index.js、lib/client.js）
```

For client-only changes you can run `./node_modules/.bin/tsdown` (skipping dts); `lib/client.js` is the artifact the DSH module loader reads.

## Install (workspace hot patch)

The package must appear in all three trees; missing one breaks after a container rebuild/machine change:

```text
/opt/dsh-plus/node_modules/@sparkelf/dsh-dataops-im
/opt/dataops-dsh-profile-template/node_modules/@sparkelf/dsh-dataops-im
/workspace/.dataops/dsh/profiles/<profile>/node_modules/@sparkelf/dsh-dataops-im
```

Also sync the profile/template `package.json` (dependency line + `dsh.profile.bundles` line) and `cordis.patch.yml` (the `dataops-im` config block), then `dataops-dsh-service stop/start`.
## connector: WeCom sender identity mapping

`mode=connector` additionally loads `src/connector/identity.ts`:

- Subscribes to dsh-im's `dsh-im/session-pre-bind` and calls DataOps `POST /api/im/identity/resolve` by `botId + senderId`;
- On event arrival it first places a placeholder actor without a scope field on the Session; after successful resolution it writes `DATAOPS_ACCESS_TOKEN_S_<SID>` and replaces the real actor; on resolution failure it keeps the placeholder actor, and MCP credential resolution errors when it cannot find the slot — it **never** falls back to the workspace service-account token;
- `dsh-im/session-unbind` deletes the session's scoped slot; `session/created` supplements identity once for sessions that already exist after a restart via `dshIm.describeConversation(sessionId)`;
- Admins can view resolution status via `GET /api/dsh-dataops-im/identity/status?sessionId=` (no token returned).

Dependency: `@sparkelf/dsh-plugin-mcp-credentials >= 0.2.9-alpha.91` (supports `_S_` session slots); the profile must remove the standalone `@xmanrui/dsh-im` bundle to avoid mounting the same channel twice.

## connector: WeCom group history sync

`src/connector/history-sync.ts` pulls the last 7 days of group messages every 5 minutes via `@wecom/cli@1.3.4`'s `chat groups list` / `chat messages list`, normalizes them, and writes rooms via `POST /api/ai/chat/external/ingest` (`agentTrigger=never`, `authorKind=external`); on @ it splices the last N group-history messages into the prompt. There is no `msgid`; the dedup key:

```text
sha256(chatId \0 send_time \0 userid \0 msg_type \0 text_hash \0 same_second_ordinal)
```

Environment variables: `WECOM_HISTORY_SYNC` (default on), `WECOM_HISTORY_SYNC_INTERVAL_MS` (default 300000), `WECOM_HISTORY_CONTEXT_LIMIT` (default 50), `WECOM_HISTORY_FIRST_RUN_ROOM_LIMIT` (default 50), `WECOM_HISTORY_OVERLAP_MINUTES` (default 10), `WECOM_HISTORY_CLI_PATH`, `WECOM_HISTORY_CLI_HOME`, `WECOM_HISTORY_STATE_DIR`, `WECOM_HISTORY_BRIDGE_URL` (default `http://127.0.0.1:3199`; DSH has no capabilities, so `scripts/wecom-history-bridge.mjs` must run the CLI as `nobody`). Files/images/voice/video are only counted in v1; TODO goes through `message files get` → KB.
