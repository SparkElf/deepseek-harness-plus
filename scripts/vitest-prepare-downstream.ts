/**
 * Vitest global setup: prepare downstream fork build artifacts the source-plane
 * suites import but a `--ignore-scripts` install (the isolated worktree setup)
 * does not generate.
 *
 * better-sidebar's markdown preview embeds a self-contained mermaid iframe
 * document generated into `src/client/editor/mermaid-frame-asset.generated.ts` by the
 * fork's own `scripts/build-mermaid-frame-asset.mjs` (its `prepare`/`build` run
 * it). The asset is gitignored — never committed — so a fresh worktree that
 * skipped install scripts lacks it and the mermaid-frame suites fail to import.
 * Generate it here, once, before any suite loads, through the fork's existing
 * script rather than a second copy of the generation logic.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

/** Generate the better-sidebar mermaid frame asset when the install skipped it. */
function prepareBetterSidebarMermaidFrame(): void {
  const fork = `${root}/downstream/packages/forks/dsh-better-sidebar`
  const asset = `${fork}/src/client/editor/mermaid-frame-asset.generated.ts`
  if (existsSync(asset)) return
  execFileSync(process.execPath, [`${fork}/scripts/build-mermaid-frame-asset.mjs`], { cwd: fork, stdio: 'inherit' })
}

export default function setup(): void {
  prepareBetterSidebarMermaidFrame()
}