# @sparkelf/dsh-system-patrol

English | [中文](README.zh.md)

System patrol: keep the **memory guardian session** on a usable model. When the
guardian's model becomes unavailable or keeps failing requests, the patrol fails
over to an available model so personal-memory processing resumes without a human
reopening the session.

## Use this package

Mount the bundle patch (`cordis.patch.yml`) into a profile that also mounts
`@sparkelf/dsh-knowledge-base` (the guardian owner). The patrol reads guardian
identity through the knowledge-base public seam `memoryGuardianSessions`; it never
reads the private guardian state files.

```yaml
- id: system-patrol
  name: '@sparkelf/dsh-system-patrol'
  config:
    enabled: true
    intervalMs: 60000
    failureThreshold: 3
    fallbackModels: []
```

| Field | Default | Meaning |
|---|---|---|
| `enabled` | `true` | Whether the patrol runs. |
| `intervalMs` | `60000` | Periodic catalog re-check interval. |
| `failureThreshold` | `3` | Consecutive failed guardian requests before an event-driven failover. |
| `fallbackModels` | `[]` | Preferred failover routes `{provider, model}`, tried in order before a catalog scan. |

## Understand the implementation

Two triggers share one failover path:

- **Event**: a guardian `assistant/attempt` session event records a failed model
  request (a success settles `assistant/message`). After `failureThreshold`
  consecutive failures the patrol switches the model; a success resets the count.
  `model/selection` events keep the patrol's view of the guardian's current model.
- **Periodic**: a timer re-checks each guardian's model with
  `llm.isModelInCatalog`, catching a model that disappeared while the guardian was
  idle.

The switch uses `sessionController.selectModel`, the same durable path as the model
selector. Like other `session/event` listeners, the patrol only schedules inside the
publication window; the probe and switch run from a timer outside it.

Services are looked up optionally (`memoryGuardianSessions`, `sessionController`,
`llm`, `agentDefaultModel`); if the guardian seam, controller, or LLM registry is
absent the patrol logs once and stays inactive.

## Model Experience

The patrol adds no model-facing tools, prompts, or session events of its own. Its
only model-visible effect is the `model/selection` recorded by `selectModel` when it
fails over, which is the same event the model selector writes.

## Known Limitations and Deferred Work

- Failover targets a model that is **available in the catalog**; a provider that is
  listed but erroring at runtime is handled via the repeated-failure trigger, not a
  live provider health probe.
- The guardian's initial reference model is `agentDefaultModel.currentSelection()`
  until a `model/selection` event is observed; a guardian created on a different
  model is tracked accurately only after its first recorded selection.
- One deployment-wide patrol watches every user's guardian; per-guardian policy is
  deferred.
