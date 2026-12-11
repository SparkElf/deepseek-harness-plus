# @sparkelf/dsh-credential-manager

English | [中文](README.zh.md)

A third-party-system credential inventory in the DSH right sidebar. It provides unified metadata CRUD, encrypted key storage, approval-guarded AI tools, and a connection-test entry that **only validates locally and makes no network request** for Prefect, DataOps, databases, HTTP APIs, SSH, and custom systems. It also provides a Host-only credential match/read seam for in-process plugins (used by the external cockpit login broker).

> Status: MVP (0.1.0). Code, tests, and build artifacts are all in `/root/projects/dsh-credential-manager`; **it is not installed into any running profile, and the DSH service was not restarted**.

---

## 1. What it solves

More and more DSH plugins connect to third-party systems, and each solves "where the address lives, where the key lives, how AI safely creates and maintains it" on its own. This plugin collapses that into one layer:

- A new "Credentials" page in the right sidebar manages all third-party system credentials by type;
- Non-sensitive metadata (name, type, address, port, tags, enabled state) is strictly separated from encrypted secrets;
- Secrets are write-only: list, detail, HTTP API, and AI tools never return values;
- AI creates/reads/updates/deletes through 7 tools, **each going through approval**; deletion also requires `confirm=true` + the exact name;
- Interfaces and security requirements are reserved for future `credential_request` / `credential_db_query`, but the MVP implements no arbitrary network/database proxy, avoiding SSRF.

---

## 2. Features

### Right sidebar

- List, search (name/description/type/tags), type filter;
- Create / edit / delete;
- Enable / disable;
- Connection-test entry (MVP is local config validation, no network);
- The detail page shows connection info, "configured/not configured" for key fields, and the itemized result of the last validation;
- The delete dialog requires **manually typing the full credential name** to confirm;
- All key inputs are `type=password`; component state clears immediately after a successful save, with no refill and no cache.

### Type templates

| type | Default auth | Non-sensitive config | Key fields |
|---|---|---|---|
| `prefect` | API Key / Basic | `apiUrl`, `workspace` | `apiKey`, `password` |
| `dataops` | Bearer Token | `baseUrl`, `tenant` | `token` |
| `database` | username/password | `engine`, `host`, `port`, `database`, `username`, `ssl` | `password` |
| `http` | none / Bearer / Basic / Header | `baseUrl`, `username`, `headerName`, `timeoutMs` | `token`, `password`, `headerValue` |
| `ssh` | password / private key | `host`, `port`, `username` | `password`, `privateKey`, `passphrase` |
| `custom` | custom key | `endpoint`, `secretLabel` | `secret`, `secondary` |

Templates are defined in `src/templates.ts`; adding a type only needs one data row, no storage or tool code change.

---

## 3. Security model

### 3.1 Metadata/secret separation

| Data | Storage | Encrypted | Who reads it |
|---|---|---|---|
| name, type, description, tags, address, port, username, enabled state, `configuredSecretFields` (field names) | `~/.dsh/credential-manager.json` | no (not sensitive by nature) | Host, UI, AI tools |
| secret values | `~/.dsh/workbench-vault.json`: namespace `credential-manager`, id is the credential UUID | yes (AES-256-GCM, key `~/.dsh/workbench-vault.key`, `0600`) | Host only (`readSecret`) |
| `secretRef` (env var name) | metadata JSON | no (just a reference name) | Host, UI, AI tools |

Principles:

- **The metadata JSON never writes secret values**; file mode `0600`;
- **List/detail/tool output never contains secret values**;
- **Logs record field names only, never values**; audit events look like `{ action, credentialId, name, type, detail: { secretFields: ['apiKey'] } }`;
- `readSecret(id)` is a Host-only method, **not** registered to the HTTP API and **not** registered as a model tool; in-process plugins call it through the `ctx.credentialManager` seam below;
- Sensitive key names in config (`password`, `token`, `apiKey`, `privateKey`…) are rejected, preventing keys from being miswritten into metadata;
- `-----BEGIN` appearing in a config value is rejected;
- Reading old on-disk metadata applies output redaction again (preventing manual file edits from bypassing validation).

### 3.2 Encryption backend

The production path uses **@sparkelf/dsh-workbench-vault**:

- Shared file `~/.dsh/workbench-vault.json`, each value encrypted with AES-256-GCM;
- A 32-byte key in `~/.dsh/workbench-vault.key`, mode `0600`;
- The namespace is fixed to `credential-manager`, sharing the file with other Workbench plugins without overwriting each other;
- `apply()` always chooses the vault, so `ctx.credentials` never receives raw secrets created by this plugin.

`CredentialManagerStore` also accepts a **`ctx.credentials` grant record** as an alternative backend (scope `credential-manager`, id `cred-<first 32 of sha256(id)>`). Combine this only when the deployment's credential provider **guarantees encrypted persistence**; the local `dsh-credentials-local` writes the grant payload into `0600` YAML without encrypting content, so raw secrets are not handed to it by default.

`ctx.credentials` still participates in `secret_ref`: `apply()` uses `ctx.credentials.describe(credentialRef(name))` to read only "whether configured", not the value.

### 3.3 Tool approval

All 7 tools in `src/tools.ts` call the approval gate first:

```ts
await approve({ toolName, exec, reason })
// outcome !== 'allowed-once' -> 直接失败
```

- A call without `exec.agent` is rejected outright;
- Rejected, cancelled, or unavailable approval all fail closed;
- Extra deletion gate: `confirm === true` **and** `confirm_name` exactly matches the current name;
- Deletion removes the encrypted record first, then the metadata; if encrypted-record deletion fails, the whole deletion aborts with an error, leaving no "gone from the list but key still present" orphan;
- Tool descriptions explicitly tell the model that `secret` is write-only and to prefer `secret_ref`.

### 3.4 Why the MVP has no "real connection test"

`credential_test` only validates locally: required config, URL scheme, port range, TLS toggle, whether keys are configured, and whether `secret_ref` resolves. It returns:

```json
{
  "ok": true,
  "mode": "validation",
  "networkAttempted": false,
  "checks": [{ "id": "secret", "label": "密钥", "ok": true, "detail": "加密凭据已配置" }]
}
```

It sends no request to the user-entered address, so the model cannot use it as an SSRF probe.

### 3.5 Host-only service seam (`ctx.credentialManager`)

`apply()` registers a service object visible only to other in-Host plugins via `ctx.provide('credentialManager', ...)`; it is neither an HTTP route nor a model tool:

| Method | Returns | Description |
|---|---|---|
| `listForSite({ type, origin })` | `CredentialSiteOption[]` | returns only enabled, type-matching metadata whose endpoint origin exactly matches |
| `describeForSite(id, { type, origin })` | `CredentialSiteOption` | re-validates type/origin/enabled state; mismatch throws `credential_not_available` |
| `readSecret(id)` | `Record<string,string> \| undefined` | returns encrypted values; the caller must already have completed site matching in the Host, and must not write logs/audit/page/model |

`CredentialSiteOption` contains only `id/name/type/authKind/username/origin/tags/secretConfigured`, no secret values. Origin queries must be HTTPS; a credential's `baseUrl` / `endpoint` must be an http(s) absolute address. `listForSite` contains no keys; the caller must use `describeForSite` again before login to prove the credential still matches the site.

### 3.6 Security prerequisites for future connectors

`src/connectors.ts` reserves `CredentialRequestSeam` / `CredentialDbQuerySeam` but **registers no tools**. A future implementation must satisfy:

- The target origin comes from the credential template/metadata, not free model input;
- scheme/host/port go through a deployment allowlist;
- Redirects forbidden; each hop's DNS result is checked for loopback, link-local, private, and cloud-metadata addresses and pinned to the validated IP;
- Response size and time limits; results redacted before entering the model;
- `credential_db_query` allows only a single read-only statement, row limit, and timeout;
- Both operations require explicit approval and write audit without secrets / full response bodies.

---

## 4. AI tools

| Tool | Approval | Behavior | Returns |
|---|---|---|---|
| `credential_list` | yes | list by type/keyword/enabled state | metadata array, `count` |
| `credential_get` | yes | read one credential | metadata + type-template field names; **no secret** |
| `credential_create` | yes | create a credential; `secret` write-only | metadata summary |
| `credential_update` | yes | update metadata / rotate secret; omitted fields unchanged | metadata summary |
| `credential_delete` | yes + double confirm | delete the credential and encrypted record | `{ deleted, secretCleanup }` |
| `credential_test` | yes | local config validation | `{ ok, mode, networkAttempted:false, checks }` |
| `credential_templates` | yes | list types, config fields, auth methods, key field names | template array |

`credential_create`'s `secret` and `secret_ref` are mutually exclusive. Prefer letting the user configure the env var in DSH credentials first, then AI passes `secret_ref`; this keeps the secret out of model context.

> Note: if AI passes `secret` directly, the plaintext appears in that tool call's session record (the plugin itself writes no log, no metadata, no echo, but cannot delete the upstream call record). Production should prefer right-sidebar entry or `secret_ref`.

### Deletion contract (two layers)

1. Tool layer: `confirm: true` + exact `confirm_name` match;
2. Storage layer: `delete(id, { confirmed: true, name })` validates again.

Either layer failing rejects, and it never deletes the secret first then errors.

---

## 5. Install and build

### Prerequisites

- DSH `0.2.1-rc.2` (Host and client package versions in `package.json`)
- Node `^22.19.0 || >=24`
- pnpm

### Build and test

```bash
cd /root/projects/dsh-credential-manager
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm pack
```

Artifacts:

```text
lib/index.js        Host ESM 入口
lib/index.d.ts      Host 类型
lib/client.js       浏览器 module-loader bundle
sparkelf-dsh-credential-manager-0.1.0.tgz
```

### Install into a profile (not done in this task)

```bash
dsh plugin --profile <profile> add ./sparkelf-dsh-credential-manager-0.1.0.tgz
```

This command reads `package.json`'s `dsh.bundle.patch` and merges the `credential-manager` row of `cordis.patch.yml` into the profile. For the manual route, add to the profile's `cordis.patch.yml`:

```yaml
- insert:
    - id: credential-manager
      name: '@sparkelf/dsh-credential-manager'
```

After install, restart DSH the deployment's normal way (do not kill the process directly; DataOps workspaces use `dataops-dsh-service`). This task performed no install or restart.

### Verify

1. Open the session right sidebar, click "Add" and choose "Credentials";
2. Create a Prefect credential, fill `apiUrl` and the API Key;
3. After saving, confirm the list shows only "key configured" and the detail does not echo the value;
4. Click "Test"; you should see itemized local validation results and "no network connection made";
5. Click "Delete"; you must type the full name to confirm.

---

## 6. Host API

All requests are same-origin `POST /dsh-credential-manager/api/<method>`, JSON body, response `no-store`.

| method | body | Description |
|---|---|---|
| `state` | `{}` | metadata list + computed `secretConfigured` |
| `templates` | `{}` | type templates |
| `credentials.save` | `{ credential, secret? }` | update when `credential.id` present, else create |
| `credentials.delete` | `{ credentialId, confirm: true, confirmName }` | two-layer confirmation |
| `credentials.toggle` | `{ credentialId, enabled }` | enable/disable |
| `credentials.test` | `{ credentialId }` | local validation |

The above is the browser-accessible same-origin HTTP API and **excludes** any secret-reading method. Cross-plugin reads go through `ctx.credentialManager` (3.5), not HTTP.

Boundaries:

- Request body limit 1 MiB;
- Error responses contain only field names/reasons, no secrets;
- No CORS headers; cross-origin JSON POST is blocked by browser preflight;
- The route provides no "read secret" method.

---

## 7. Code structure

```text
src/
  index.ts            Host 入口：HTTP API、工具注册、审计
  types.ts            共享类型（元数据 / 只写 secret / 校验结果）
  templates.ts        6 类模板与默认配置
  validation.ts       草稿、配置、secret 字段校验与输出脱敏
  store.ts            元数据 CRUD + 加密后端（vault 优先，credentials 备选）
  service.ts          Host-only ctx.credentialManager seam（按站点列元数据 / 读 secret）
  tools.ts            7 个受审批保护的模型工具
  connectors.ts       credential_request / credential_db_query 预留设计
  client/
    index.tsx         注册右侧栏 tab 与 guide
    CredentialsPane.tsx  列表/详情/表单/删除弹窗
    api.ts            同源 Host API 客户端
    model.ts          纯前端模型辅助
    i18n.tsx          中英文案
    CredentialsPane.module.css
tests/
  store.test.ts       元数据 CRUD、secret 隔离、vault 加密、校验、删除确认
  tools.test.ts       工具审批、secret 不出现在输出、删除双确认
  api.test.ts         Host API 映射、confirm=true、更新路径
  apply.test.ts       路由、manifest 工具清单与 ctx.credentialManager 注册
  service.test.ts     按 type/origin 过滤、停用排除、元数据无 secret、Host-only 读值
```

---

## 8. Test and build results (measured on this host)

```text
pnpm typecheck  -> exit 0
pnpm test       -> 5 files, 23 tests passed
pnpm build      -> lib/index.js 54.2 KB; lib/client.js 959.5 KB（gzip 261 KB，含 react-icons）
```

Coverage points:

- Secrets never appear in `list` / `get` / `state` / tool output / metadata files;
- No plaintext in the WorkbenchVault encrypted file; only `readSecret` retrieves it; vault wins when both vault and credentials are configured;
- Type, required config, URL scheme, unknown secret fields, duplicate names, type immutability;
- Deletion: `confirmed=false`, name mismatch, missing `confirm=true` all rejected;
- Metadata create/read/update/toggle/delete;
- Every tool calls approval; store unchanged when approval rejects;
- `credential_test`'s `networkAttempted` is always `false`;
- The 7 tools registered by `apply` exactly match `dsh.plugin.json`'s `contributes.tools`;
- `ctx.credentialManager` returns only enabled, type/origin-matching metadata; `readSecret` returns values only through the Host service;
- Routes on a real HTTP server: save/list/delete/unknown method/invalid JSON/oversized body, with no secrets in responses.

---

## 9. Not implemented / known limits

- **No real connection test**: Prefect/DataOps/database/SSH make no network request; the detail page explicitly says "local validation".
- **No system integration**: no Prefect flow pull, no DataOps API execution, no SQL run, no SSH connection.
- **No `credential_request` / `credential_db_query` tools**: only interfaces and security requirements, see `src/connectors.ts`.
- **Type immutability**: after creation you cannot change `prefect` to `ssh`; create a new one.
- **No import/export, no bulk operations, no key-rotation history**.
- **The Host service trusts in-process plugins**: `readSecret` does not authenticate by caller identity; any plugin loadable into the Host can call it. It is only for trusted plugins and cannot replace process isolation.
- **Production uses WorkbenchVault**: `ctx.credentials` is only for `secret_ref` resolution; `dsh-credentials-local`'s grant payload is unencrypted, so it is not a raw-secret backend.
- **WorkbenchVault is a shared file**: writes serialize within one Host process; cross-process concurrent writes have no extra file lock.
- **UI copy is Chinese-first**, English fallback; template labels are Chinese (except product names).
- **Not installed into a running profile**, so there are no real DSH page screenshots; `lib/client.js` builds but is not yet load-verified on 3080.
- `@deepseek-ai/dsh-agent` was auto-installed by pnpm as `0.2.1-rc.4` due to peer dependencies; the plugin does not import it directly.

---

## 10. Version and compatibility

- `peerDependencies` declares `>=0.2.1-rc.2`;
- The Host uses only the four public seams `ctx.webServer`, `ctx.tools`, `ctx.approval`, `ctx.credentials`, plus `@sparkelf/dsh-workbench-vault` encrypted storage;
- The Client uses only `ctx.slots`, `ctx.sidebarRightTabs`, `ctx.locale`; tab registration follows `@deepseek-ai/dsh-client-ui-sidebar-right`'s `id/kind/title/guide` contract;
- CSS colors use `--dsw-alias-*` theme tokens, following DSH light/dark themes.
