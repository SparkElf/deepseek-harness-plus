# @sparkelf/dsh-plugin-supervisor

English | [中文](README.zh.md)

This package joins two process roles under one npm release: a Host Cordis plugin exposes the current running top-level Session set and admits recovery prompts, while a plain Node Supervisor starts, stops, rebuilds, and restarts one explicitly described Plus Web runtime. Which owner continues the Sessions a restart interrupts is a profile composition decision recorded in the manifest's `sessionRecovery` field: `endpoint` captures running Sessions before shutdown and queues one recovery prompt in each after the replacement runtime listens; `auto-resume` sends no recovery message and leaves continuation to the Web profile's `@deepseek-ai/dsh-session-auto-resume` bundle.

### Usage

A profile that uses endpoint recovery mounts the package's Host entry; the `dsh-plus-supervisor` executable serves either mode. The Supervisor reads this manifest:

```json
{
  "dshHome": "/root/.dsh",
  "port": 3080,
  "supervisorPort": 3082,
  "socketPath": "/root/.dsh/supervisor/runtime.sock",
  "sessionRecovery": "endpoint",
  "runtime": {
    "command": "node",
    "args": ["/path/to/apps/cli/lib/bin.js", "--profile", "plus", "--port", "3080", "--no-open"],
    "cwd": "/path/to/materialized-dsh"
  },
  "build": {
    "command": "pnpm",
    "args": ["run", "build:official"],
    "cwd": "/path/to/materialized-dsh"
  }
}
```

`sessionRecovery` accepts `endpoint` or `auto-resume`. An absent field resolves to `endpoint`, the composition every manifest described before the field existed: the dataops-web profile mounts the Host recovery wrapper and carries no session-auto-resume bundle. An unknown value fails loud at load. A profile that selects `auto-resume` mounts the session-auto-resume bundle instead of the Host entry.

Start the Supervisor with `dsh-plus-supervisor --manifest <path>`. The same executable accepts `status`, `start`, `stop`, `restart`, `reload`, and `rebuild-and-restart` before `--manifest`. The progress page listens on the configured `supervisorPort` and reports process, build, and ready phases, plus capture and recovery phases in endpoint mode.

In endpoint mode a restart performs one ordered operation: optional build, capture the current running top-level Session IDs, stop the old process, start the configured command, wait for its Web port and recovery endpoint, and queue the recovery prompt. In auto-resume mode the same operation ends at waiting for the Web port; the session-auto-resume bundle inside the new runtime scans and continues the interrupted Sessions on its own. Ordinary start, stop, process crash, and network reconnect do not send recovery messages in either mode. When the Web child exits on its own, the Supervisor respawns it with backoff (at most 5 attempts).

Deployment note: the systemd unit manages the daemon, not the web, and must set `KillMode=process` (see `systemd/deepseek-harness-plus.killmode.conf`) so the daemon stops web in order rather than the control-group killing processes out of sequence on stop. Install: `cp systemd/deepseek-harness-plus.killmode.conf /etc/systemd/system/deepseek-harness-plus.service.d/killmode.conf && systemctl daemon-reload`.

### Model Experience

In endpoint mode, each captured Session receives one ordinary user message stating that Supervisor restarted DSH, directing the model to inspect durable history, current workspace state, and tool results, avoid repeating completed operations, re-arm a paused goal when the Session has one, finish remaining work, and answer `已完成` when nothing remains. The Session Controller logs the message through its normal `SessionController.prompt` path. The fixed instruction is retained in later history until compaction shadows it; restarting the process does not preserve process-local cache state. In auto-resume mode the continuation message belongs to the session-auto-resume bundle, not to this package.

### Known Limitations

- In endpoint mode a failed recovery prompt is reported by the Supervisor and is not retried automatically.
- The Supervisor manages one runtime manifest and one Web port per process.
- In endpoint mode the Supervisor marks ready only after the recovery endpoint answers, so a profile that selects `endpoint` without mounting the Host entry never becomes ready.

The implementation was extracted from `SparkElf/deepseek-harness-plus` master at `d57a57795f25753a3ccf7d69fc25a34fa2e77d9e`.

## Accepted profile guard

Install `runtime/profile-guard.mjs` at a stable path outside the mutable profile, then add it as the service `ExecStartPre`. A closure-verified promotion explicitly records the accepted profile:

`dsh-plus-profile-guard accept --profile /path/to/profile --profile-link ~/.dsh/profiles/plus --manifest ~/.dsh/supervisor/runtime.json --state ~/.dsh/supervisor/accepted-profile.json`

Every Supervisor start must run:

`node ~/.dsh/supervisor/profile-guard.mjs guard --state ~/.dsh/supervisor/accepted-profile.json`

The guard verifies the accepted profile complete runtime fingerprint. If an updater changed the profile symlink without a new explicit acceptance, it atomically restores both the accepted symlink and its status-free runtime manifest before any code is imported from the mutable profile.