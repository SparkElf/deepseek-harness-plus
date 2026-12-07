# @sparkelf/dsh-plugin-supervisor

English | [中文](README.zh.md)

This package joins two process roles under one npm release: a Host Cordis plugin exposes the current running top-level Session set and admits recovery prompts, while a plain Node Supervisor starts, stops, rebuilds, and restarts one explicitly described Plus Web runtime. A controlled restart captures running Sessions immediately before shutdown and queues one recovery message in each after the replacement runtime listens.

### Usage

The Plus profile mounts the package's Host entry and provides the `dsh-plus-supervisor` executable. The Supervisor reads this manifest:

```json
{
  "dshHome": "/root/.dsh",
  "port": 3080,
  "supervisorPort": 3082,
  "socketPath": "/root/.dsh/supervisor/runtime.sock",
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

Start the Supervisor with `dsh-plus-supervisor --manifest <path>`. The same executable accepts `status`, `start`, `stop`, `restart`, and `rebuild-and-restart` before `--manifest`. The progress page listens on the configured `supervisorPort` and reports process, build, capture, and recovery phases.

A restart performs one ordered operation: optional build, capture the current running top-level Session IDs, stop the old process, start the configured command, wait for its Web port, and queue the recovery prompt. Ordinary start, stop, process crash, and network reconnect do not send recovery messages.

### Model Experience

Each captured Session receives one ordinary user message stating that Supervisor restarted DSH, directing the model to inspect durable history, current workspace state, and tool results, avoid repeating completed operations, re-arm a paused goal when the Session has one, finish remaining work, and answer `已完成` when nothing remains. The Session Controller logs the message through its normal `SessionController.prompt` path. The fixed instruction is retained in later history until compaction shadows it; restarting the process does not preserve process-local cache state.

### Known Limitations

- A failed recovery prompt is reported by the Supervisor and is not retried automatically.
- The Supervisor manages one runtime manifest and one Web port per process.

The implementation was extracted from `SparkElf/deepseek-harness-plus` master at `d57a57795f25753a3ccf7d69fc25a34fa2e77d9e`.

## Accepted profile guard

Install `runtime/profile-guard.mjs` at a stable path outside the mutable profile, then add it as the service `ExecStartPre`. A closure-verified promotion explicitly records the accepted profile:

`dsh-plus-profile-guard accept --profile /path/to/profile --profile-link ~/.dsh/profiles/plus --manifest ~/.dsh/supervisor/runtime.json --state ~/.dsh/supervisor/accepted-profile.json`

Every Supervisor start must run:

`node ~/.dsh/supervisor/profile-guard.mjs guard --state ~/.dsh/supervisor/accepted-profile.json`

The guard verifies the accepted profile complete runtime fingerprint. If an updater changed the profile symlink without a new explicit acceptance, it atomically restores both the accepted symlink and its status-free runtime manifest before any code is imported from the mutable profile.
