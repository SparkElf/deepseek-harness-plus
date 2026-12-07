# Agent Note: Environment SSH remote-execution acceptance

Status: implemented

English | [中文](2026-12-08-env-ssh-remote-execution-acceptance.zh.md)

## Problem

The environment family's default mount shipped with projection and boot specs ([Plus defaults auto-review and the execution environment option on](../process/2026-12-07-plus-default-review-environment.md)), but nothing proved on a running deployment that the New Session option lists the registered SSH hosts, that selecting one commits through the remote directory browser, and that bash and read calls actually execute over the selected environment. The right sidebar's Files tree and Terminal also keep showing the local workspace while a Session runs on an SSH host, and that consumer gap had no documented home.

## Decision

[tests/env-ssh-acceptance-run.mjs](../../../../tests/env-ssh-acceptance-run.mjs) boots a built personal-edition mirror on the isolated :3091 harness through the shared verify kit: the mirror's installed profile is symlinked into a fresh runtime home, the deployment's credential and model configuration is copied (never printed), and a marker file is seeded. An overlay quiets system-patrol and supplies the dashscope provider profile to the dormant pi-ai adapter — the base bundle mounts it with zero routes until a provider profile registers one, which is exactly what the web Models page writes — then names that route's `qwen4-max` as the default model, the key resolving through the copied credentials. Environment routing is model-agnostic. After the run the runner asserts boot readiness, a clean log, and zero skipped or waiting bundle rows through the boot-smoke scanner.

[tests/env-ssh-acceptance.mjs](../../../../tests/env-ssh-acceptance.mjs) walks the page through the kit fixtures. It first selects the harness workspace: the option hides until the draft Session has a working directory, the official "a failed read hides the option" behavior. It then opens the environment menu, selects the `verify-local` Host alias (the local sshd, key auth, host key in known_hosts), and adopts `/root` through the directory browser — whose first listing is the first remote call and bootstraps the SSH daemon. One bash call reports `SSH_CONNECTION`, which only a session reached through SSH carries and which therefore discriminates remote execution on a same-filesystem localhost target; one read call reports the seeded marker content. The last test records the right panel's Files and Terminal surfaces while the Session runs on the SSH host: observational, because making those surfaces follow the Session environment is separate deferred work, disclosed in the [client-ui-environment README](../../../../packages/experimental/client-ui-environment/README.md#known-limitations-and-deferred-work).

## Alternatives considered

**A real remote box as the SSH target.** Rejected for the acceptance: the provider installs a daemon and ripgrep on the destination, which would write to a production VPS. The local sshd under a dedicated Host alias is the approved safe target, and `SSH_CONNECTION` is the execution-path discriminator that a shared filesystem cannot fake.

**Asserting the right panel follows the environment.** Rejected: the follow behavior is an enhancement with its own task; this change documents the status quo and records it, it does not assert a fix.

**A deepseek model turn.** Rejected: the copied deepseek-account credential has no balance (`ACCOUNT_QUOTA`), and the api-key adapter's listing answers 401. The dashscope route through the pi-ai provider-profile mechanism is the deployment's own model path, supplied the same way the Models page supplies it.

## Consequences

The acceptance machine needs a local sshd, a `verify-local` Host alias in `~/.ssh/config` with key auth and its host key in known_hosts, a supported Node on the remote non-interactive PATH, and a resolvable `DASHSCOPE_API_KEY` credential for the model turn; the runner refuses a mirror whose personal profile does not mount the environment bundle. The confined-command case of the environment loader-composition spec fails on this WSL host because bwrap does not confine there; it fails identically on unmodified master, so it is an environmental baseline red, not a regression of the mount. Screenshots upload through the kit's asset-branch path; the boot zero-skip assertion reuses the boot-smoke scanner rather than a second skip definition.

## Rollback

Delete the two acceptance files. The README limitation bullet and this note stay: they document shipped behavior, not the acceptance harness.
