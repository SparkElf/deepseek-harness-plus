# Agent Note: Skill detail action row becomes enable plus publish; facts move to a compact sidebar card

Status: implemented

English | [中文](2026-12-05-skill-detail-enable-row-and-compact-facts.zh.md)

## Problem

User feedback (12-05): the skill detail's right column led with a full-width 「运行此技能」 button that opened a new session, below it a green model-invocation switch, and beside the switch a separate publish button — three controls for two decisions (enable, share), where the run action duplicated what the composer already does. The Installation Method section (I'm an Agent / I'm a Human tabs, a copyable agent prompt, manual steps) repeated install guidance the skill center's create and GitHub-add flows already carry, and the facts card sat under the reading column with reading-column whitespace while the sidebar spent its height on the install card.

## Decision

The detail's action row carries exactly two decisions: an enable/disable toggle labelled 启用技能 while the skill is disabled and 停用技能 while enabled (`aria-pressed` mirrors the state; primary fill for the enable action, outline for the disable action), and beside it — for non-bundled skills only — the share action: 上架 / 重新提交 while submittable, 取消共享 once shared by this workspace. Bundled skills render the toggle alone. The green switch and the run button leave the detail; the market row keeps its inline switch and its overflow menu, so unshare and delete stay reachable there. The Installation Method section is removed together with its locale keys and the runSkill session-draft chain (client index inject, page prop, detail prop). The facts card moves into the sidebar between the action row and the file tree as a compact card (12px/18px rows, 2px row padding, 60px label column), and the reading column keeps only the package preview. The page resolves the open detail entry from the live list on every render, so a toggle or share submitted from the detail repaints from the reloaded list instead of the snapshot taken at row click.

## Alternatives considered

**Keep the run button and rename it.** Rejected: the user's semantics for the button are enable/disable, and a run CTA beside a switch asked the user to decide model invocation twice.

**Keep unshare and delete in the detail row.** Rejected: the row's overflow menu already owns both; a third and fourth button would break the one-row, two-decision layout the user approved.

**Leave the facts under the reading column.** Rejected by the user's direct instruction: the sidebar's install-card slot is the facts' new home, compressed to tight rows instead of the reading column's whitespace.

## Consequences

The detail no longer opens sessions: `detail.run` / `detail.runPrompt` and the eleven installation keys leave both dictionaries, and the client half no longer injects `uiWorkspace`. The bundled-level constant moves to the client API module (`BUNDLED_LEVEL`) so the page's grouping and the detail's share gate read one value. Component specs cover the action row's counts, labels, toggle callbacks, share-slot states, and facts placement; the plus-web Playwright system case covers the bundled single-button detail and a personal skill created through the UI with a toggle round-trip, the plaza dialog opened from publish and cancelled, and cleanup through the row menu. Verified on the live plus-128 GUI after the targeted client deploy of 0.2.9-alpha.134 without a supervisor restart: the bundled detail renders the single toggle above the compact facts card, and a personal skill created through the panel shows 停用技能 beside 上架, opens the plaza dialog with the name prefilled, round-trips the toggle, and deletes through the row menu. The local profile answers 404 on the two DataOps bridge routes, a pre-existing condition the panel tolerates by leaving publish submittable and reporting the failure on submit.
