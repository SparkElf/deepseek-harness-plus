# @sparkelf/dsh-knowledge-base

English | [中文](README.zh.md)

DeepSeek-Harness knowledge base: a left-sidebar destination, Settings configuration, and index tooling over a mounted directory. Runs standalone or against a DataOps backend.

## Memory graph (0.2.0)

The graph's authoritative topology moved from visible folders to `<scope>/.graphs/<graphId>/graph.rl` (the embedded Relate graph store, Cypher 25, single-file WAL+checkpoint): node bodies stay in ordinary category directories, with frontmatter carrying `id/type/title/authority/internalizable/origin/reviewStatus`; relation bodies live in `.graphs/<graphId>/links/`. The retired `graph.json` serves only as the read fallback for unmigrated graphs and as the export format; migration/rollback/export use `scripts/migrate-graph-store.mjs` (idempotent, keeps `.pre-relate.bak` backups; migration and rollback must run while the host process is stopped — Relate's single-writer lease is mutually exclusive across processes). The old `<scope>/知识图谱/` file tree is still scanned, but responses mark `format=legacy`, `readOnly=true`; migration tooling: see `scripts/migrate-graphs.mjs` and `docs/migration-knowledge-graphs.md` (in the dataops repo).

- Permissions: ordinary members see their department's non-private; department admins see their department and below; admins/superadmins see their managed scope; private is owner-only. The loader gates each graph on the Host side by `canReadPath`.
- Personal bindings: `users/<id>/bindings/*.yaml`, `pending / subscribe / internalize`; subscribe is a live read-source proxy that copies no body; internalize is an independent personal branch. The guardian session runs manually via `runGuardianPass` or `scripts/memory-guardian.mjs`.
- Redline: `authority: redline` or `internalizable: false` rejects internalization on the Host side (nodes and relations both inherit endpoint policy), subscribe-only; runtime injection carries the `nonOverridable` mark.
- AI labels: `origin` / `reviewStatus` show `[AI 生成]` / `[已审核]` / `[红线]` on graph rows and the selected bar.
- Summary changes: `src/summaryIndex.ts` provides sha256 snapshots, deterministic parent-chain dirty marking, and an entry that recomputes only dirty documents; `src/summaryWriteback.ts` is wired into the index flow, writing deterministic summaries of changed/added/removed documents back to `kb_docs`/SQLite and rewriting `index/md/<docId>.INDEX.md` as needed (LLM summaries are not downgraded; the snapshot writes last, atomically).
- Runtime tools: `memory_context` returns live subscribe proxies, internalized branches, the caller's own current personal memory, the department/global promoted shared memory, and redlines (`nonOverridable`); `memory_guardian_run` runs one guardian pass manually (requires `kb:config:manage`). The plugin also registers a standing system-prompt instruction requiring the model to call `memory_context` first when relying on department口径/process/redlines.
- Graph writes: `kg_get/kg_add/kg_set/kg_del` read/write the `.graphs/<id>/graph.rl` manifest and node frontmatter for `format: 'graph-json'` graphs; writes validate inside a single transaction and a validator failure rolls back the whole write; deletion only moves into `_trash`.
- Document-level badges: legacy-graph document rows and topic cards also show `[AI 生成]` / `[已审核]` / `[红线]`.

## Personal memory (0.3.0)

- Five memory kinds: `preference`, `lesson` (formerly `pitfall`; reads/migration stay compatible with the old value), `episodic`, `fact`, `sop` (skill draft); privacy dimension `normal/private/sensitive/secret`; `secret` stores only `credentialRef`, never plaintext.
- Semantic type × strength are orthogonal: there is no `rule` memory kind; authority backing (redline/canonical) maps to universal-must candidates (strength=must, channel=agents-md, curated by the guardian into the AGENTS.md fenced region), and the rest are advisory (strength=reference, channel=retrieval). enforced/promoted no longer inject into the system prompt.
- Storage: pure per-entry `个人记忆图谱/preference|lesson|fact/<id>.md` (body + ## Sources, zero frontmatter), `记忆日志/YYYY-MM-DD.md`, `SOP/<slug>.md`, `scenes/<id>.md` (scene-derived views); metadata authority lives in SQLite `kb_memory_meta` (with status/superseded_by: supersede keeps the old entry marked superseded, recall reads only active); writes also update `.graphs/personal-memory/graph.rl`, visible on the graph page. The old aggregates (偏好.md/踩坑.md/事实.md) and the old pitfall/ directory are backed up then migrated and deleted by `memory_migrate`.
- Agent isolation: memory tools read `exec.agent.session.header.agentId` and scope the personal tree to `<actualRoot>/personal/<userId>/agents/<agentId>/个人记忆图谱`; sessions without an `agentId` keep the legacy `<actualRoot>/personal/<userId>/个人记忆图谱` path. Memory HTTP methods (`memory.list/get/update/forget/settings/promote`) accept an optional `?agentId=` query parameter to view that agent's namespace (an unsafe id answers 400), and the guardian turn-end scene sync uses the ending guardian Session's header `agentId`, falling back to the legacy tree when unbound. The memory page reads the visible bot-agent namespaces through `memory.agents`, lists them with the legacy unassigned tree as an explicit option, defaults to `bot-super`, sends `?agentId=` on its memory requests, and falls back to the legacy tree when bot-agent is not mounted; its list is a five-column table (memory/source/updated/privacy/actions) with a total count. Extra cross-agent access is opt-in via `<agentRoot>/memory-access.json` (`{ "memoryAccess": [{ "agentId": "...", "mode": "read" | "shared" }] }`, default `[]`): `read`/`shared` add that agent's tree to `memory_search`/`memory_context` recall (entries carry `agentId`), and `shared` allows `memory_record(targetAgentId=...)` to write it. `migrateLegacyPersonalMemoryToAgent()` (dry-run by default) moves the legacy user tree and `.graphs/personal-memory` into the super agent's namespace without overwriting an existing target; personal boot applies it once for the local user into `bot-super`, copying a pre-move backup under `.memory/migration-backups/` and staying idempotent on later boots.
- Guardian routing: the per-agent guardian automation tasks created by bot-agent are the only guardian automation (the legacy user-level guardian schedule is retired). Each agent's guardian session is resolved from that agent's task (`target.create.agentId` before first delivery, Session header `agentId` after) and recorded in `<usersRoot>/<userId>/agents/<agentId>/guardian.json`; `isGuardianSession` and `memoryGuardianSessions` recognise every per-agent guardian session. Idle, compaction, `memory_guardian_send` and storage-error alerts route to the guardian of the source session's `header.agentId`; an agent without its own guardian routes to the `bot-super` guardian when present, and only sessions with no `agentId` fall back to the legacy user guardian with a warning.
- Triggers: an ordinary session calls `memory_guardian_send` after 30 minutes idle; compaction listens to `compaction/start` to send a message; daily dream. There is no plugin queue/idle cron — message delivery itself is the queue.
- The guardian session uses the standard mode (no new preset); each agent's guardian binding file records its sessionId and task binding, while the legacy `users/<uid>/guardian.json` records the fallback user guardian for sessions without an `agentId`; it reads the `memory` skill and loads `references/guardian.md`, and subagents load `references/extract.md` / `references/sop-evaluate.md` respectively.
- Write tools: `memory_record` (guardian session only) writes the five kinds (a lesson must carry zh+en aliases); `memory_promote_sop` promotes an effective SOP to `$DSH_HOME/skills/<slug>/SKILL.md` and deletes the SOP; `memory_scenes` syncs/refines scene-derived views; `memory_agents_md` curates the AGENTS.md guardian region (fence + 150-line hard cap + git trail).
- The system prompt injects only one incremental search-behavior hint; type/recall/write details live in the `memory` skill.
- Runtime read (0.6.2): when memory is enabled, `memory_context` directly reads the caller's own current `MemoryStore` entries (preference/pitfall/fact/SOP/episodic), deduped against bindings by id/content; `sensitive`/`secret` never enter model context, staying on the memory page only.
- Pause semantics (0.6.3): when paused, personal entries, the personal graph, and personal internalized copies are not injected; department/global subscriptions, shared memory, and redlines (`nonOverridable`) still apply.

## Memory settings (0.6.0)

- The memory page manages both the toggle and the consolidation interval: `memoryEnabled` and `consolidationIntervalMinutes` (default 60, integer minutes 15–1440 allowed).
- Settings still write to `<usersRoot>/<userId>/settings.json`; 0.6.0 writes `version: 2`; old `{version:1,memoryEnabled}` or hand-written `{memoryEnabled}` remain readable; a missing/corrupt interval falls back to 60 without changing the user's explicitly chosen toggle.
- Saving uses one tmp+rename atomic write: `memory.save-settings` accepts `enabled` and/or `consolidationIntervalMinutes`, preserving the toggle when only the interval is saved. `memory.settings` returns `enabled`, `consolidationIntervalMinutes`, `intervalMin`, `intervalMax`, `intervalDefault`.
- First-read default: only principals whose `/auth/me` `permissions` include the config item `memoryDefaultEnabledPermission` (default `kb:config:manage`, superadmin/admin only in DataOps) default to `memoryEnabled: true`; other new users remain paused. The default applies only when no settings file exists; a user's explicit `false` always wins. The KB package hardcodes no role names; a deployment can point this config at a stricter permission key or set it to the empty string to disable the admin default.
- guardian/tool/trigger and the page share the same default policy; the page request passes the already-resolved permission projection directly to the store, avoiding repeated DataOps calls.
- `consolidationIntervalMinutes` this round only validates, persists, and displays. The existing trigger model is idle/compaction/dream; there is no scheduler running at that interval; wiring the interval into dream/external scheduling belongs to the next phase, not a secretly added cron this round.

### Outstanding items (2026-11-18)

- **Guardian**: the `memory_context` / `memory_guardian_send` / `memory_guardian_run` code paths exist; this round added a 30s session-resolution/delivery cap (`GuardianTimeoutError`, code=unreachable) so an ordinary session's tool call does not wait forever when the guardian session is stuck. The guardian model turn's own duration is still decided by the DSH agent runtime; this round did not re-run the full AI guardian E2E.
- **SOP→skill**: `memory_promote_sop` has only the guardian-session tool entry; it writes an effective SOP to `$DSH_HOME/skills/<slug>/SKILL.md` then deletes the SOP. This path and the next section's "memory promotion to department/global" are two different things; this round added no product-page entry for the former.
- **Department/global promotion**: landed by 0.6.1's `memory.promote` / `memory.promotions` / `memory.review-promotion` / `memory.shared` (see below); revoke/demote, cross-department migration, and skill-ownership policy remain undone.

## Memory promotion and department/global visibility (0.6.1)

- Product API: `memory.promote` promotes the caller's **own** normal-privacy memory (including SOP) to `department:<code>` or `global`.
- Permissions: a global target requires `kb:config:manage` + platform admin; a department target requires that department in `review.departments` (department admin suffices, no `kb:config:manage`). DataOps `canWrite` remains the final authority on the target path; a projection inconsistent with the backend only narrows.
- Review: by default creates a `pending` record approved by **another** reviewer; submitter self-approval returns 403 `SELF_APPROVAL_FORBIDDEN`. Admins can use `confirm: true` for "explicit confirmation" to take effect directly, audited as `confirmed`, distinct from review approval.
- Privacy: only `privacy: normal` is promotable; `private`/`sensitive`/`secret` are rejected outright (`PRIVACY_NOT_PROMOTABLE`), never demoted then shared.
- Persistence: on approval, writes `<scope>/记忆共享/<promotion-id>.md` and registers `<scope>/.graphs/shared-memory/graph.rl`; department/global lists filter by existing KB read/write permissions; responses contain no `sourceUserId`, session id, or personal-source label.
- Queue: `<actualRoot>/.memory/promotions.json` (v1), recording actor, source memory, target graph, reviewer, time, and step-by-step audit.
- UI: the memory page shows each item's "pending/promoted/rejected" state; with review permission it shows the promotion review queue (self-approval button disabled with explanation); "Department and global memory" is a read-only table with no view/correct/forget actions for personal memory.

## Shared-memory runtime injection (0.6.3)

- `memory_context` reads the department chain (`department/<chain>`) and `global`'s `.graphs/shared-memory/graph.rl`, injecting `记忆共享/<id>.md` as `mode: shared` entries without a binding. Other department scopes are not loaded; `canViewGraph` further rejects by department visibility.
- Only shared documents with `privacy: normal/private` and `reviewStatus` not `draft` are injected; `sensitive`/`secret` never enter model context.
- Shared entries keep the document's `authority` (promotion writes `advisory`), ranked below redline/canonical; the budget drops shared/episodic entries first, redlines never. Deduped against bindings and personal memory by id + title/body fingerprint.
- Before reading, calls DataOps `canRead` once each for `global` and the department scope root, using the same permission gate as the `memory.shared` list. A missing/corrupt shared graph is treated as empty, not affecting personal memory or redlines.
- Shared memory is still injected when personal memory is paused; the personal `MemoryStore`, personal graph, and internalized copies are not.
- Compatibility: personal memory files, `settings.json` v1/v2, and the existing `memory.list` contract are unchanged; promotion is a copy, the original personal memory is retained.

## Two deployment forms

The same package, one codebase; **whether `baseUrl` is configured** decides which form runs. This is not a runtime switch but a deployment fact: an empty `baseUrl` is the personal edition.

### Personal (`baseUrl` unset)

One operator, one local directory, **no DataOps dependency at all**.

**Can do:**
- Create / edit / rename / copy / move / delete documents and directories
- Upload files with automatic Markdown extraction (MinerU address from this plugin's `mineruBaseUrl`, or derived from `mineruPort`)
- Directory browsing, full-text search, preview
- Favorites, pinning, view modes, recycle bin, audit records — all local files, no backend dependency
- Template read/write

**Cannot do (because there is no authority to ask):**
- **No member/account system**: it does not know "who I am", only a fixed `local` identity
- **No permission control**: paths are not isolated by user; the only restriction is "cannot escape the knowledge root"
- **No shared config**: no admin to distribute addresses; the MinerU address must be filled in yourself
- **No authorization/sharing**: cannot authorize documents to others, nor see others' shares
- **No member directory**: cannot list users / roles / departments as authorization targets
- **No organization tree**: the view has only one flat level
- **Does not read the shared OCR address**: does not call `GET /api/ocr/config`, uses only this plugin's own config

**Boundaries still exist:** all paths are relative to the knowledge root; `..`, absolute paths, and NUL bytes are rejected with a reason (`checkLocalPath`). "No permission system" does not mean "no boundary".

### Team (`baseUrl` set)

The form installed into a DataOps workspace, behaving as before: accounts, path-authorized read/write, shared MinerU address, member directory, shared config, per-user isolated views (`/nas/kb/views/<userId>` symlinked to `mountPoint`).

Path validation, upload, extraction, search, and preview — these core chains share one implementation across both forms; the only difference is the permission criterion changing from "ask the backend" to "check local boundaries".

## Write-through indexing (0.4.3)

A write does not end at "bytes on disk". `kb_file_write` and the create/edit/upload/approve routes all run `afterDocumentWrite` after a successful write:

- Extractable formats like PDF/DOCX/XLSX/PPTX: enter the extractionQueue; the worker writes `<source>.md` then chunks + indexes; the tool result returns an `extraction` task handle, queried for final state via `extract.status`. overwrite first deletes the old derived `.md`, preventing the document from being retrieved by stale body text.
- Text formats like Markdown/TXT/CSV: incremental index directly; the result returns `index: {status, docId, chunks, indexedAt}`.
- `kb_file_write` supports `encoding:"base64"`, so AI can write real PDF/DOCX/XLSX bytes rather than corrupting binary as text.
- Only two outcomes: `indexed` (retrievable, with line numbers) or `pending-extraction`/`indexing` (async in progress). A successful write with failed indexing is returned only as status, never rolling back the file.

`kb_sync`/`views.sync` no longer directly delete "unregistered files" in a view: files with write permission are first `adoptViewFile`-imported into `actualRoot` (copy + hardlink back to the view), then extract/index; only without write permission or on an authoritative same-name conflict does it unlink as before. This fixes the cause of "AI uses shell cp to put a PDF into the view, extract reports no such document, and the next sync clears the file".

## Permission-based tool disclosure

The tool list the model sees is decided by the coordinator in `src/toolDisclosure.ts`, not by re-querying the permission tree in each `execute()`. Policy is grouped:

| Group | Tools | Requirement |
| --- | --- | --- |
| `read` | `kb_search`, `kb_chunk_get`, `kb_outline`, `kb_outline_rewrite`, `kb_vectorize`, `workflow_list` | `kb:file:read` / `workflow:read`, specific to the tool |
| `write` | `kb_file_write`, `kb_file_move`, `kb_file_delete`, `kb_file_mkdir`, `kb_file_extract`, `kb_outline_save` | `kb:file:write` / `kb:file:delete` / `kb:file:extract`; `kb_outline_save` requires both read and write |
| `manage` | `kb_config_get`, `kb_config_update`, `kb_grant_list`, `kb_grant_set`, `kb_audit_list`, `kb_review_list`, `kb_review_decide`, `kb_sync`, `kb_index_rebuild`, `workflow_unpublish`, `workflow_review_*` | the corresponding manage / audit / review / config permission, or reviewer/superadmin capability |
| `publish` | `workflow_publish`, `workflow_update` | `workflow:publish`; `visibility=global` still checks `workflow:review:global` inside the call |

Disclosure points (all existing permission-read locations in the plugin, no new per-call query):

- Plugin init: the personal edition registers synchronously with a local full-permission context; the team edition reads `/api/ai/review/context` asynchronously and registers no tools until it reads (fail-closed).
- The `status` route: the page already reads the permission context once per load; here the same context is handed to the coordinator, with no extra backend request.
- `/knowledge-base/api/*` routes with permission mapping: the context the route gate already read also refreshes the tool face.
- `credentials/reference-updated`: re-syncs when the credential the DataOps token points to updates.

**Known gap:** DataOps currently has no "role change" push event. When a role changes in the background but the token is not updated, the tool face updates only at the next `status` request or the next permission-gated API request; a turn the model starts in between may still see the old tool face. The old tool face only causes the backend to reject calls, never privilege escalation. When the permission-context read fails, or the backend returns an empty permission list (old/unknown backend), the coordinator treats it as no permission and disposes all tools, recording the reason. For an active refresh, the host can trigger one via `knowledgeBaseToolDisclosure(ctx).syncToolDisclosure()`.

Path-level `canRead` / `canWrite` (and department-scope filtering for audit, authorization, and review queues) stay inside tool execution: they decide "which data a visible tool may touch", not "whether a tool appears". The DataOps backend remains the final authorization boundary per request.

## Locally verify a personal edition

The personal edition depends on no backend, so you can start a temporary profile to verify four chains directly:

```bash
mkdir -p ~/.dsh/profiles/kb-personal/plugins
cd ~/.dsh/profiles/kb-personal
# package.json 的 dsh.profile.bundles 里放 @deepseek-ai/dsh-base + dsh-web-app + 本插件
# cordis.patch.yml 里放 baseUrl: '' 和两个根目录（见下）
~/.dsh/.../bin.js --profile kb-personal --port 6688 --no-open
```

**`mountPoint` must equal `actualRoot`.** The team edition joins the two with a symlink via `pointMountAtView`; the personal edition has no view layer — lists read `mountPoint`, writes land in `actualRoot`, and writing them as two directories manifests as "upload succeeded but the file is gone".

### Do not use Chrome's reserved ports for verification

**Chrome refuses to load ports like 6666, 6667** (`ERR_UNSAFE_PORT`, a hard browser limit unrelated to this plugin), manifesting as Playwright / browser unable to connect while curl works:

```
page.goto: net::ERR_UNSAFE_PORT at http://127.0.0.1:6666/?token=...
```

Choose a port like 6688 for local verification. Also **`curl` the target port once before starting the service** to judge occupancy — `ss` showing idle does not mean binding will succeed (rapid start/stop has transient binding failures).

## Citation contract

Every `kb_search` hit and every `kb_chunk_get` response carries a stable token:

```
kb://doc/<docId>/chunk/<key>
```

`key` is the content-addressed `chunk_key` (16 hex digits); in old indexes it may be a numeric chunk id. When answering, the model **cites this token verbatim** — do not write `:193`, `第N块`, `path:line`, or the derived `.docx.md`/`.pdf.md` path. `kb_chunk_get` accepts the full token, or `docId` + `chunkId` (numeric id or chunk_key).

`@sparkelf/dsh-kb-citation` renders the token as `文件名:第N块`: clicking opens the original `.docx/.pdf/.xlsx`, scrolls to the chunk's first hit page, and **draws exactly 1 union box per page**. The source panel, body, and GenUI share the same parsing and label logic; old `.docx.md:line` links are a compatibility fallback only, and new answers should not produce them.

### Table-of-contents index (INDEX.md) and `kb_outline`

When each document is FTS-indexed, a **navigation structure** is generated alongside: the table of contents (chapters/sections/articles) and section rows, but **no summary by default**. Summaries are written by the agent calling `kb_outline_save` after reading the original per the `knowledge-base` skill's `references/summarize.md`, only when the user explicitly asks.

- File: `<indexDir>/md/<docId>.INDEX.md` (default `/nas/kb/index/md/<docId>.INDEX.md`), sibling to `kb-index.sqlite`, **not written into the source directory** and not entering any user's visible view.
- After upload/extraction: `kb_docs.summary` is empty; `kb_outline` returns `summaryStatus: "missing"` + a `hint` pointing to the summary flow (`references/summarize.md`); the TOC and `kb_sections` are already available.
- Explicit generation: `kb_outline` takes `toc`/`sectionId`/`chunkIds` → reads the original chapter by chapter via `kb_chunk_get` → the agent generates doc/section summary + keyFacts → `kb_outline_save` validates and persists.
- Validation: numbers, ratios, amounts, clause numbers, and responsible bodies in the summary and keyFacts must be findable in the corresponding source chunks' original text (strict normalization); a mismatch returns `rejected[]`, **writing no half-product**.
- Storage: `kb_docs.summary` / `toc_json` / `summary_version` / `summary_kind`; section rows write to `kb_sections`; the summary and first/all-section summaries write to `kb_summary_chunks` + `kb_summary_fts` (a separate FTS table, not affecting `kb_chunks_fts`).
- Compatibility: 0.1.9's extractive summary is retained as `summary_kind='extractive'`; `outline.autoGenerate=true` restores the old automatic extractive behavior (default `false`). After an explicit save, the whole document is covered as `summary_kind='llm'`.
- Rebuild conditions: a source-file hash or `CHUNKER_VERSION` change rebuilds the TOC structure and invalidates old summaries; an old-index upgrade only supplements outline rows, **without re-chunking or changing chunk ids**, so existing citation tokens remain valid.

`kb_outline(docId | kb://doc/<docId>/chunk/<key>)` returns `{docId,path,summary,summaryKind,summaryStatus,toc,sections,indexPath}`, not whole-chapter text. When `summaryStatus` is `missing` the summary is empty and must not be fabricated; `kb_search` hits carry `sectionId/sectionPath/sectionSummary/docSummary` when the index has summaries; summary-type results never carry `citation`, used for navigation only. Citations still use only the original chunk's `kb://doc/<docId>/chunk/<key>` token.

The `knowledge-base` main skill carries specialized flows in `references/{organize,summarize,vectorize,graph}.md`; `list()` returns both `knowledge-base` and `memory` candidates.

### Chunking and bbox contract

- `kb_chunk_boxes` stores provenance one record per extracted block (paragraph/table row/OCR block) for troubleshooting and re-aggregation, **not** the frontend drawing granularity.
- The `boxes` field of `POST /knowledge-base/api/chunk`, `/api/resolve`, and `kb_search` is all **1 union per page**; `kb_chunk_unions` caches that result, computed on the fly by the API when an old index has no cache.
- Chunking is structure-first: `第X章/第X节`, `第X条`, Markdown/`一、` headings, and table rows all open a new chunk; chapter/article headings are not merged into the previous block; in-article lists like `（一）` may merge but must not cross chapters. 430 chars is only a soft target; the 800-char cap is only for splitting overlong paragraphs. A `CHUNKER_VERSION` change triggers a rebuild.
- After a rebuild, old `chunk_key`s remap via `kb_chunk_key_aliases` by text overlap (≥20%, short blocks require exact match); old tokens whose content was rewritten/deleted resolve to 404, and the citation side shows "citation expired", never landing on an adjacent block.

## MinerU deployment (`scripts/deploy-mineru.mjs`)

The knowledge base's document indexing depends on MinerU for Markdown extraction. This script splits "prepare the offline bundle" and "install on the target machine" into two steps, because they usually happen on different machines: the packing machine has internet, the deployment machine often does not.

```bash
# 1) 在有外网的机器上：把镜像（和可选的模型缓存）打成一个可搬运的目录
node scripts/deploy-mineru.mjs fetch --image mineru:4 --output ./mineru-bundle

# 2) 把 ./mineru-bundle 拷到目标机后：加载镜像并起服务
node scripts/deploy-mineru.mjs deploy --host root@10.0.0.12 --bundle ./mineru-bundle

# 3) 用插件真正发送的请求验证一次
node scripts/deploy-mineru.mjs verify --url http://10.0.0.12:8000
```

Every subcommand supports `--dry-run`: it only prints the commands and artifact paths to be executed, downloading, copying, and starting nothing. Run it once before operating on a machine for the first time.

### Post-deployment request contract

`verify` sends exactly the form the knowledge-base plugin actually uses, not the old docs' wording:

```
POST {base}/v1/file_parse?tier=basic&output_formats=markdown&ocr_mode=auto
Content-Type: multipart/form-data
body: 只有 files 一个字段
```

MinerU 4.x parses multipart with `max_fields=0`; one extra body field is rejected (`Too many fields. Maximum number of fields is 0.`), and all parse options are read from the query string. `output_formats` has no default and must be passed explicitly; when `tier` is omitted the server chooses `standard` itself, measured at 17.8 s versus `basic`'s 2.0 s for the same one-page PDF, so the script always passes `tier=basic`.

### Idempotency and credentials

- Repeat-safe: an existing bundle skips rebuild (only `--force` redoes); an already-loaded image on the target skips `docker load`; an existing container without `--force` stays as-is.
- SSH uses only keys, ssh-agent, or `~/.ssh/config`. When a password is needed, configure `--ask-pass` with the `MINERU_DEPLOY_SSH_PASSWORD` env var; **no password is ever written to a file or appears in command-line arguments** (the helper script reads from the environment and deletes after use).
- For machines without Docker, fall back to `fetch --mode=wheels`: download wheels and models, but the target still needs Python 3.10+ and venv; whatever is missing is reported explicitly at `deploy`, never faking success.

### Where the image comes from

MinerU officially publishes a Dockerfile, not a directly pullable tag: `docker/compose.yaml` uses a locally built `mineru:4`. So `fetch` tries in order "local existing image → build from `--build-from <repo>` → `docker pull`", printing the build command when the last step fails:

```bash
git clone https://github.com/opendatalab/MinerU
docker build -f docker/global/Dockerfile -t mineru:4 .
```

For mainland networks use `docker/china/Dockerfile` (DaoCloud vllm base + Aliyun PyPI + ModelScope); `fetch --model-source modelscope` is the default.
