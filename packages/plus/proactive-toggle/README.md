---
description: "General settings master switch for the proactive agent: the live proactive.enabled field, its settings row, and the schedule linkage fallback."
kind: "package-reference"
---

# @sparkelf/dsh-proactive-toggle

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The proactive agent master switch: one General settings row over the live `proactive.enabled` settings field (namespace `proactive`, default `true`). Turning it off pauses proactive automation; turning it on restores it. Ordinary memory, the memory guardian, and everyday recall are never affected.

<a id="what-it-does"></a>
## What it does

- **Settings field**: the host half declares `enabled: boolean` as a volatile Config field on the profile entry `proactive`, so Settings → General edits it live without remounting the plugin.
- **General settings row**: the client half registers a switch row (`settings.general.item`, order 20) with the title, the scope description, and an info tooltip spelling out what off and on change. The row exists only while the Host serves the `proactive` namespace.
- **Linkage**: on every accepted change the host half calls the proactive package's `proactiveAgent.applyEnabled(enabled)` executor when that service is mounted — the single executor for schedule pause/resume, the bundled skill's invocation, perception gating, and the toggle summary.
- **Fallback**: while the proactive package is absent, the host half pauses/resumes every schedule whose title starts with `proactive:` (the agreed prefix; guardian and ordinary tasks never match) and records one summary under `<DSH_HOME>/.memory/users/local/proactive-agent/summary/`. Skill and perception gating always read the settings key in their owning packages.

<a id="table-of-contents"></a>
## Table of Contents

- [What it does](#what-it-does)
- [Design](#design)
- [Install](#install)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

------

<a id="design"></a>
## Design

The host half is a function plugin whose volatile `enabled` field is the settings key itself; a `loader/volatile-update` listener compares the live value with the last applied one and runs the linkage once per accepted change. The executor is consumed structurally (`ctx.get('proactiveAgent')` plus a function check) because the proactive package ships independently; no import edge couples the two releases. The fallback enumerates `schedule.catalog()` and edits only prefixed tasks: `active → paused` on off, `paused → active` on on; `ended` tasks stay ended. A refused edit is logged and skipped. The fallback summary is written only when a pass changed at least one task, and never while the executor is mounted, keeping the proactive package the single summary writer.

The client half mirrors the `ui-action-cards` settings-row pattern: `configForms.get('proactive')` supplies the accepted value, `form.set('enabled', …)` writes it, and a refused or failed write keeps the accepted value and shows an error. The entry registers `settings.configure({ auto: false })` so no generated plugin page duplicates the row.

<a id="install"></a>
## Install

The Plus bundle mounts the host half under the entry id `proactive` (the settings namespace); the client half is declared by `dsh.client` and loaded by the Web shell. The row appears in Settings → General → Preferences.

<a id="model-experience"></a>
## Model Experience

#### What the model sees

Nothing directly: this plugin adds no prompt section, tool, or skill. Its effect reaches the model only through the packages that read `proactive.enabled` — the proactive package's skill catalog and schedule delivery, and the knowledge-base perception gate.

#### Token effect

None. No model-visible input is added or removed by this package itself.

#### KV Cache effect

None. The switch changes no prompt prefix; downstream packages decide what their own gating does to their sections.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- The fallback addresses the personal edition's `local` memory user; a deployment with another user id and no proactive package mounted records its fallback summary under `local`. The executor path has no such assumption.
- The fallback does not disable the proactive-agent skill file: the bundled skill's invocation is gated by its owning package reading the settings key, and a filesystem skill copy is managed by the skill center's own switch.
