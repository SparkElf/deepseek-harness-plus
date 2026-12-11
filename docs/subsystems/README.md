# Subsystems

English | [中文](README.zh.md)

One page per subsystem of the DeepSeek Harness: what it is, the data structures it moves, and — where a `ctx` service or event scope backs it — a generated **Cordis API** section carrying its service and event reference. The folder complements [architecture.md](../architecture.md), which describes *behavior* across subsystems (the service map, the session/turn/step lifecycle, the event taxonomy); each page here is the reference for one subsystem's vocabulary and wiring.

| Page | Owns |
|---|---|
| [core.md](core.md) | how `packages/core` controls the agent loop: the package-by-package loop description, agent creation and ownership (`AgentHandle`), the `Agent` handle's delivery/cancellation/interception contracts, and the repo-wide type patterns (`…Map → derived-union`, branded ids) |
| [llm-streaming.md](llm-streaming.md) | the `packages/llm` conversation types — `Message`/`ContentBlock`, the assembled model request, the `StreamChunk` wire protocol and adapter contract, `BlockAssembler`, and the `LlmAdapter` provider contract |
| [token-meter.md](token-meter.md) | immutable scalar and positional replay measurements with consumed-log revisions |
| [scope.md](scope.md) | scoped registration identity, dispatch carriers, and the owned `Scope` context |
| [typert.md](typert.md) | Remote invocation descriptors, lookup/Context declarations, Typert registries, and the Host Gateway/Client API boundaries |
| [goal.md](goal.md) | persisted goal identity, lifecycle snapshots, activation, change records, and round attribution |
| [schedule.md](schedule.md) | Host-wide scheduled task records, the seven timing kinds, delivery targets, the catalog entry, and at-least-once inbox delivery |
| [todo.md](todo.md) | the todo package's whole-list item type, durable event ownership, projection, and open-turn invariant |
| [commands.md](commands.md) | the human-command registry service: definitions, adapter discovery, direct invocation, results, and parsing views |
| [session.md](session.md) | the full `SessionEventMap` variant catalog, `TurnEndReason`, `deriveMessages()`, execution enclosure, and standalone events |
| [persistence.md](persistence.md) | the durability seam: `SessionPersistence`, the JSONL provider, `session/flush`, crash recovery, `SessionHeader` |
| [settings.md](settings.md) | the user-settings seam: `SettingsNamespace` registration, layered resolution (defaults → composition `base` → user document), owner scopes, hot commits |
| [credentials.md](credentials.md) | the credential seam: `CredentialRef` references (never values) in configuration, per-operation resolution, UI-safe `CredentialInfo`, provider source layers |
| [session-query.md](session-query.md) | logical records, bounded exact-event reads, relationship traces, semantic filters/documents, and full-text result pages |
| [feedback.md](feedback.md) | lifecycle-bound per-message feedback records, optimistic versions, sidecar persistence, and the Host Remote contract |
| [session-title.md](session-title.md) | durable title snapshots, cited source-message seqs, and the asynchronous provider contract |
| [session-reference.md](session-reference.md) | structured cross-session references: `SessionReferenceInput`/`Candidate`, prepared message contexts, the stable error taxonomy |
| [system-prompt.md](system-prompt.md) | per-assembly context, tool-provider results, prompt sections, and cooperative assembly |
| [tools.md](tools.md) | `ToolDefinition` full fields, the schema DSL, `ToolExecution`/`ToolResult`, tool-presentation UI types, and the guarded execution pipeline |
| [user-questions.md](user-questions.md) | the UI-backed human question/answer seam: `AskUserQuestionRequest`, answer/options vocabulary, provider API, error taxonomy |
| [approval.md](approval.md) | the one-shot user-approval seam: `ApprovalRequest`, `ApprovalOutcome`, per-session policy, audit events, and answerer contracts |
| [attachment.md](attachment.md) | durable image identity and metadata, validation inputs, verified reads, and the `AttachmentStore` seam |
| [shell.md](shell.md) | the bash executor seam: `ShellExecRequest`/`Spec`, `ShellRunResult`, background `ShellProcess` handles |
| [subprocess.md](subprocess.md) | the subprocess seam: fully-explicit `SubprocessSpawnSpec`, offset-based output readers, unclassified `SubprocessOutcome`, and the managed `DSH_*` environment vocabulary |
| [terminal.md](terminal.md) | persistent terminal ids, backend/session contracts, send readiness, bounded reads, and owner-visible snapshots |
| [sandbox.md](sandbox.md) | per-session policy resolution and the process-confinement seam: file-effect modes, execution/provider policies, `ConfinedArgv`, enforcement and fail-closed errors |
| [code-runtime.md](code-runtime.md) | the code-execution seam: `CodeRunRequest`/`Result`, binding namespaces, captured logs, the `CodeRunFailure` taxonomy |
| [extensions.md](extensions.md) | versioned dynamic Cordis Plugins and Packages, Host/Client activation, approval, runtime inspection, and lifecycle teardown |
| [filesystem.md](filesystem.md) | the filesystem seam: `FsTarget`, read/write/edit outcomes, observed-file state, `FsErrorCode` |
| [lsp.md](lsp.md) | the LSP navigation seam: `LspQueryRequest`/`Result`, `LspProvider`/`Service`, four operations, `LspError` |
| [skills.md](skills.md) | the skill service: discovery priority, `SkillSummary`/`SkillDefinition`, session-prefix catalog, model-facing `skill` loading |
| [compaction.md](compaction.md) | the compaction seam: the `compaction/*` session events, `CompactionResult`, the `CompactionEngine` interface |
| [subagent.md](subagent.md) | the subagent seam: the named-provider registry, `SubagentStartRequest`/`Result`/`Run`, the start-time-vs-runtime capability split |
| [agent-team.md](agent-team.md) | Agent Teams: implicit Lead identity, named continuable teammates, durable peer mailbox, and shared task DAG |
| [web.md](web.md) | the web access seam: `WebSearchRequest`/`Result`, `WebFetchRequest`/`Result`, `WebFetchBody`, provider availability, `WebError` |
| [spill.md](spill.md) | the spill storage seam: `SaveTextSpill`, `SpillOwner`/`SpillSource`, `SpillRef`, the branded `SpillLocator` |
| [workflow.md](workflow.md) | the workflow seam: `WorkflowStartRequest`, `WorkflowMeta`, `WorkflowRun`/`Result`, the `workflow/*` event payloads, `WorkflowError` fatality |
| [jobs.md](jobs.md) | the background-job runtime: branded `JobId`s, the producer contract, consumer views, and `ctx.jobs` service behavior |
| [permission-presets.md](permission-presets.md) | the permission-preset layer: `PresetSpec`/`PresetOption`, the derived `custom` state, the log-only `permission/preset` event |
| [plan.md](plan.md) | plan mode: the log-only `plan/mode` state, pending-selection flush, `PlanModeConfig`, the `exit_plan_mode` review arc |
| [invariants.md](invariants.md) | the runtime-invariant registry: selection `Config`, `InvariantInstaller`/`InvariantFailure`, the empty-companion contract |
| [web-server.md](web-server.md) | the HTTP carrier: `WebRouteKind`/`WebRoute`, match order, the claimable fallback seat, index taps |
| [webhook.md](webhook.md) | authenticated provider deliveries, arbitrary programmatic rules, and fire-and-forget Workspace Session creation |
| [storage.md](storage.md) | the storage subsystem: the backend contract (`StorageBackend`), `StorageForms`, `DomainSpec`/`Domain`, `domain/changed` |
| [workspace.md](workspace.md) | the workspace registry: `Workspace`/`WorkspaceId`, registration and resolution, the session `cwd` relationship |
| [web-client.md](web-client.md) | the browser architecture: boot, Remote communication, paired Client models, UI adapters, Conversation assembly, Slots, and reconnect semantics |
| [client-modules.md](client-modules.md) | the web plugin table: `dsh.client` declarations, `WebBootGraph` wire composition, the bundle route and index tap |
| [slots.md](slots.md) | typed Web UI composition: declaration ownership, cardinality and scope, framework and feature injection, props derivation, and the shipped hierarchy |
| [client-resources.md](client-resources.md) | the client resource model: `dsh-resource://<type>/…` addresses, protocol providers and `ResourceProtocolMap`, the `useResource` global hook and its states, pins and release |
| [sidebar-right.md](sidebar-right.md) | the right Sidebar: resource and navigation addresses, tab-type registration and routing, the `ctx.sidebarRight` navigation service, the pane-tab slots and owner props, the resource model, and the Workspace Files service |
| [conversation.md](conversation.md) | target-neutral Session-event assembly: Context identity, Location data, replay paths, view builders, and target-owned render nodes |
| [session-projection.md](session-projection.md) | the projection seam: `SessionProjectionMap`, the pure `ProjectionDefinition` unit, `ProjectionSnapshot`'s consistent cut, the change feed |
| [session-telemetry.md](session-telemetry.md) | the outbound session-reporting capability seam: `SessionTelemetryRecord`/`SessionTelemetrySeverity`, the `SessionTelemetrySink` contract, and the `session-telemetry/record` redact waterfall |
| [account.md](account.md) | the DeepSeek account service: system-browser sign-in, the stored grant as a credential record, per-request account credentials released to Host consumers, and the credential-free `account` Remote namespace |
| [boot.md](boot.md) | launcher-provided profile access and the plugin manager: management records, persistence, reload, and package-operation behavior |
| [browser-use.md](browser-use.md) | the browser-use seam: a configured backend's page inspection and operation, the DSH-owned task loop, and provider-held browser state across one live Session's turns |
| [claude-code-mods.md](claude-code-mods.md) | Claude Code mod compatibility through the bridge: per-behavior differences from the Claude Code reference, packaging and loading, and the served `$` call table |
| [computer-use.md](computer-use.md) | the computer-use seam: desktop observation and operation through a configured provider (Cua Driver), and the optional experimental macOS/Windows bundle |
| [deliverables.md](deliverables.md) | what a turn hands to the user: `present`-declared files and git-snapshot working-tree changes, their log-only events, the Host service, and turn-start/turn-end comparisons |
| [environment.md](environment.md) | the execution-environment registry `ctx.environments`: provider-contributed environments running defined functions |
| [forge.md](forge.md) | the forge seam: change requests (pull and merge requests) from code hosts, `ctx.forge`/`forgeSession`/`forgePanel`, GitHub/GitLab providers, and the default-disabled bundle |
| [im.md](im.md) | IM automation: admission-rule message storage, the `im/message` waterfall, dispatcher sessions, outbound publication with durable receipts, and per-turn activity |
| [liveshare.md](liveshare.md) | the opt-in LiveShare bundle: owner-shared Sessions served to external viewers under one Workspace ACL, the `share-viewer` principal, and the remote-access policy |
| [mcp.md](mcp.md) | the MCP package group: external-server tools with cancellation, permission checks and recorded results, scope-bound resource discovery, logged server instructions, and protocol-revision negotiation |
| [office-kit.md](office-kit.md) | the document package family: Office render/convert/recalculate on the Node Host, the shared provider's engine, bounded admission and output store, and the model-facing document tools |
| [otel.md](otel.md) | the OTel reporting service `ctx.otel`: independent ordinary-event and Session-log channels, transport and SDK batching, and consumer-owned channel shutdown |
| [product-telemetry.md](product-telemetry.md) | the product-telemetry service: explicitly selected analytics events over OTLP/HTTP, `ProductTelemetryRecord`/`ProductTelemetryScalar`, the Desktop analytics consumer, and the launch-time collection switch |
| [ptc-runtime.md](ptc-runtime.md) | the PTC execution seam `ctx.ptcRuntime`: one program run against host bindings, output/failure/sandbox facts, and the optional typed-return contract |
| [read-aloud.md](read-aloud.md) | experimental read-aloud: the text-to-speech Service Definition, the DeepSeek synthesis provider, and the Remote consumer that plans and synthesizes finalized replies |
| [shared-texture.md](shared-texture.md) | the shared-texture seam: GPU-backed frame transfer from Host to presentation without JavaScript pixel copies, the `SharedTexture` service, and renderer lease/export types |
| [ssh.md](ssh.md) | the SSH provider family: one remote filesystem/process world over a deployment-owned OpenSSH connection, implementing the existing filesystem/subprocess/sandbox APIs |
| [translation.md](translation.md) | the experimental translator: text translation through anonymous browser endpoints or paid native Flash routes, consumer-owned display/scheduling, and Session-bound reusable results |
| [voice-input.md](voice-input.md) | experimental speech recognition: the speech-to-text Service Definition, the SenseVoice local-inference provider, and the Remote browser consumer |
| [working-directory.md](working-directory.md) | a Session's active directory: the immutable header's original project, `workspace-root/change` moves, and directory selection |
| [worktrees.md](worktrees.md) | the experimental worktree service `ctx.worktrees`: `enter_worktree`/`exit_worktree` checkout selection through the working-directory service, branch creation, and retention |

> Type declarations and their JSDoc on these pages are source-equivalent and drift-checked by `pnpm run verify-type-equiv` (see [development.md](../development.md#documenting-types-verbatim-ts-type-equiv)). Ordinary blocks preserve complete declarations; `public-api` blocks preserve body-stripped public class declarations. Cordis services and events use each page's generated **Cordis API** section.
