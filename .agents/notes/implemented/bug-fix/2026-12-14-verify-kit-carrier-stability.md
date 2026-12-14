# Agent Note: verify-kit carrier survives ego space races, blank-session chrome, and WSL shot dirs

Status: implemented

English | [中文](2026-12-14-verify-kit-carrier-stability.zh.md)

## Problem

The baseline-reds acceptance (PR #935) could not complete three real-device walks on the isolated `:3091` carrier. The page fixture's `taskSpace(name)` call intermittently failed with `Task space does not exist` while standalone space creation still worked, and a fresh blank session hides its header chrome, so workspace/session selection timed out before the panel toggle rendered. The fixed-carrier rerun surfaced two more deterministic causes the instability had masked: the committed task passed the Promise of ego's async `page.url()` straight to `goto`, and the selection walk waited for the right-column expand button unconditionally while the column's open/collapsed state persists in the browser profile — an already-open column never renders that button. Separately, the deploy-reconcile batch proved a `shotSet` path defect: a task passing a WSL absolute evidence dir ran on the Windows ego side, where `/root/...` is drive-relative, so captures landed in `C:\root\.dsh\evidence\...` and the WSL evidence directory stayed empty (the eight-facet frames had to be copied back by hand; both copies carry identical sha256).

## Decision

Three carrier fixes in `scripts/deploy/verify-kit/`, no product code changes.

`ego-space.mjs` owns task-space resolution. `resolveTaskSpace(name)` reuses an existing space before creating one: it lists the spaces, matches by name, and resumes by numeric id following the space's ownership (`user` → `claimTaskSpace`, `agentDelegatedToUser` → `takeOverTaskSpace`, agent-owned → `taskSpace(id)`), the resume order ego's own guide prescribes. An ended space can still be listed as agent-owned for a moment; when `taskSpace(id)` answers ego's hard-stop "task has ended" error, the resolver follows that error's own prescription and claims the space. With no match it creates via `taskSpace(name)`. Each of the bounded three attempts re-lists, so a create that raced another process converges to reuse on the next attempt; a persistent failure still throws with the last error. The retry lives at the ego external-provider boundary, where the transient registry failure was observed, not around a deterministic local test. The `page` fixture resolves its space through it.

`flows.mjs` owns session selection and chrome readiness. `openSessionChat` waits on the session row and either right-column state — the collapsed expand button or the already-open panel, whose open/collapsed state persists in the browser profile across runs — instead of a fixed sleep. `openRightSidebar` presses the expand button only when the column is collapsed and waits for the open panel. `revealSessionChrome` sends one composer message through ego's `keyboard.insertText` only when the panel toggle is absent, then waits for the toggle to render; an already-visible chrome is left untouched and no message is sent. `tests/baseline-reds-accept.mjs` composes these instead of hand-rolled selection and `execCommand` reveal, and awaits ego's async `page.url()` before passing it to `goto`.

`shot.mjs` maps a WSL absolute `dir` to its UNC form on the Windows runtime through `paths.mjs` `readablePath`, so the bytes land on the WSL filesystem and stay visible at the original path from WSL; UNC dirs join in Windows style regardless of the host runtime. The receipt keeps the caller's `dir` form, so WSL-side consumers (`archiveShots`, evidence records) read the same bytes at the WSL path. Windows and UNC dirs pass through unchanged, and the WSL runtime never converts.

`flows.resetCarrierStorage` clears the carrier origin's localStorage through CDP `Storage.clearDataForOrigin` once per run. The ego browser profile persists DSH layout and preference keys (right-column tabs, panel mode, docking preference) across runs, so a "fresh" session otherwise inherits prior layout and the walks read stale state; an in-app `localStorage.removeItem` is defeated by the store's pagehide flush on reload, while a CDP origin clear on the not-yet-mutated login page survives the next reload. The acceptance task also normalizes the session panel to a visible state through the toggle (the panel docks only when the layout has room and overlays beside an open right column; both modes render the roster) and awaits ego's async `page.url()` before `goto`.

## Alternatives considered

**Retry `taskSpace(name)` without reuse.** Rejected: space names are unique, so a leftover space from a crashed run blocks creation forever; reuse-first also stops space accumulation across runs of the same task.

**Fail loud on WSL dirs in `shotSet` and make callers convert.** Rejected: tasks legitimately name WSL evidence directories, and the kit already owns dual-runtime path conversion in `paths.mjs`; converting at the capture boundary keeps one conversion home instead of pushing UNC folklore into every task.

**Stage captures in a Windows temp dir and copy back to WSL.** Rejected: UNC writes are already proven in the kit (storageState files, module imports), and a staging directory adds a lifecycle for no benefit; the probe confirmed ego's screenshot writes UNC paths directly.

**Wait a fixed sleep for the chrome before selecting.** Rejected: the toggle selector is the readiness signal; a sleep decides the race by load, which is exactly how the original timeout appeared.

## Consequences

Acceptance runs survive ego's transient space-registry failures and blank-session chrome hiding, and WSL-dir captures are WSL-visible without manual copy-back. The specs own the negative controls: retry convergence and bounded persistent failure, ownership-branched reuse, the chrome wait with a never-rendering toggle still failing, and the mapping guard that rejects a drive-relative capture path on Windows. `shotSet` receipts for WSL dirs now name WSL paths; consumers that assumed the returned path was always Windows-side must read the receipt's `dir` form.

## Testing

The kit spec suite passes 93/93 across 8 files under `serial-heavy.sh --light` with `--maxWorkers=1`, including the new `shot.spec.mjs`, `ego-space.spec.mjs`, and `flows-session-chrome.spec.mjs`. The mapping guard was proven as a negative control before the fix: the same spec run against unfixed `shot.mjs` fails the four path-mapping tests (drive-relative capture path observed). Real-device evidence on the isolated `:3091` carrier through the fixed kit (run r10, all four walks green): the sidebar-beside-global-panel, docking-preference-across-reload (`off:false → on:true` survives reload), and section-order-rehydration walks pass with archived screenshots, and a dedicated WSL-dir probe's ego-side capture receipt matches the WSL-side file's sha256. Two half-chains are disclosed rather than faked: the reveal-glow walk proves the first reveal on device (the file row opens the preview tab) but the repeated-reveal flash needs the revealed tab already active — `flashShowing` glows only then, so a row click from the docked tree (which switches tabs) never glows by design, and the gesture that keeps the tree visible (a floating/split files pane) needs the dockkit tab context menu, which does not open under programmatic dispatch; the flash contract stays covered by `seat.client.spec.tsx`. The section-order walk discloses that a fresh web-profile session carries only the Environment section (`orderChangeObservable:false`), so the multi-section drag half-chain stays with `section-order.client.spec.ts`. Evidence archives under `/root/.dsh/evidence/verify-kit-stability/` and `/root/.dsh/evidence/baseline-reds-accept/`.

## Related

- [Shared verify-kit owns UI acceptance](../process/2026-12-07-verify-kit-shared-acceptance.md)
- [Baseline seat and session-panel specs follow the shipped persistence and global-panel semantics](../testing/2026-12-14-baseline-specs-follow-shipped-semantics.md)
