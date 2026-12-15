# Agent Note: Localized failure summaries for session-query and search tools

Status: implemented

English | [中文](2026-12-06-tool-failure-summary-localization.zh.md)

## Problem

The collapsed error row of a tool call displays the first line of the model-facing result text. For the session-query tools that text is the service boundary's precise English failure message (for example `session history changed while paging; retry the complete search call`), and for `grep`/`glob` it can be the timeout policy's `tool call timed out after <ms>ms`. These messages exist for the model's retry precision, but the transcript shows them verbatim to the user as red failure text: internal English vocabulary with no actionable guidance, on a conversation surface whose product copy is localized.

## Decision

`ui-tool` owns a pure failure-copy model (`src/client/tool/models/tool-failure-copy.ts`) that selects a `conversation`-namespace locale key from the wire tool name and the recorded `tool/result` `error.code`. `SearchRow` (the keyed grep/glob row) and `DetailsRow` (the keyed row the five session-query tools register) render the selected key as the collapsed failure summary; the expanded output keeps the recorded model-facing message. This is the same summary/output split `web-row.tsx` already uses for web_fetch transport failures, under the [locale-owned copy](../../archived/architecture/2026-08-23-locale-owned-client-ui-copy.md) and [client-derived presentation](../architecture/2026-08-23-client-derived-tool-presentation.md) decisions. The wiring lives in the rows production dispatch actually reaches: a browser fiber inspection of a real timed-out `session_search` confirmed the keyed `DetailsRow`, not the generic fallback, renders the family.

The tables are scoped to the audited tools:

- The five session-query tools (`session_search`, `session_event_search`, `session_trace`, `session_event_trace`, `session_event_read`) map every failure code their service boundary emits. The seven invalid-argument codes share one copy because the user's next action is the same; `SESSION_QUERY_TOOL_FAILED` uses a generic see-the-output copy.
- `TOOL_TIMEOUT` maps only for `grep`, `glob`, `session_search`, and `session_event_search`, with a search-specific hint for the file searches and a session-search hint for the session searches. Every other tool keeps its recorded first line.

The model-facing messages, the session-query service boundary, the timeout policy, and the Session log format are unchanged: the separation rides the existing durable `error.code`, not a new host field. The locale keys live in the `ui-conversation` dictionaries in all eight shipped languages.

## Alternatives considered

**A host-side `userMessage` field on the tool result.** It would hardcode user copy outside the client locale mechanism, duplicate the durable error identity, and change the Session log format for a presentation concern. The recorded `error.code` already carries everything the client needs, and the web_fetch precedent proves the seam.

**Localize the model-facing message itself.** The model consumes the precise English wording for its retry decision; translating it would degrade retry precision and pin model-visible text to the user's locale.

**A generic failure copy for every tool.** Other tools' failures were not audited for user-facing wording, and a deployment-wide table would claim copy quality nobody reviewed. Unclassified failures keep the recorded first line instead of a misleading generic label.

**Classify failures by parsing the displayed message text.** Handling routes on the stable `error.code`, never on message parsing; the message stays free to change for the model.

## Consequences

The user sees a localized cause and a safe next action on the audited failures; the raw English detail remains one expansion away and unchanged in the Session log. The tables are hard-coded: a new failure code or tool needs a table entry and eight-language copy, and a tool cannot register its own failure copy (recorded in the package README's Known Limitations). Unknown codes and out-of-scope tools keep the recorded first line, so the change cannot hide an unclassified failure.

## Testing

`packages/client/ui-tool/tests/tool-failure-copy.client.spec.tsx` pins the code-to-key selection, the scope guards, and the rendered split: a localized collapsed summary, the raw detail after expansion, and the recorded first line for unclassified codes. The shipped-dictionary parity gate covers the eight-language key set.