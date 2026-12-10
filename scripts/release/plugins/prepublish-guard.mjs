/**
 * Refuse a package-manager publish that bypasses the tarball gate.
 *
 * `prepublishOnly` runs before `prepack`, so it cannot inspect the tarball: the artifact does
 * not exist yet. What it can do is make the unsupported path loud. Publishing these packages
 * goes through `scripts/release/plugins/publish-package.mjs`, which packs, verifies the tarball carries every
 * declared entry file, resolves any `workspace:` dependency to a concrete version, then
 * publishes the verified tarball.
 *
 * The marker exists for the wrapper's own tooling and for a deliberate manual override; an
 * ordinary `npm publish` / `pnpm publish` in a package directory fails here. Even with the
 * marker, `npm publish` is refused while the manifest declares `workspace:` specs: npm ships
 * them unconverted (api-client 0.5.4) and consumers fail with ERR_PNPM_WORKSPACE_PKG_NOT_FOUND.
 * `pnpm publish` rewrites the protocol itself, so the override keeps working under pnpm.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { workspaceSpecs } from './workspace-protocol.mjs'

if (process.env.DSH_PUBLISH_GATE !== '1') {
  console.error('prepublish-guard: publish through `pnpm run publish:plugin -- --dir <package>`;')
  console.error('prepublish-guard: it verifies the packed tarball carries every package.json entry file before publishing.')
  process.exit(1)
}

// npm_config_user_agent starts with `pnpm/` when pnpm runs the lifecycle script.
const userAgent = process.env.npm_config_user_agent ?? ''
if (!userAgent.startsWith('pnpm/')) {
  const manifestPath = join(process.cwd(), 'package.json')
  const specs = existsSync(manifestPath) ? workspaceSpecs(JSON.parse(readFileSync(manifestPath, 'utf8'))) : []
  if (specs.length > 0) {
    console.error('prepublish-guard: package.json declares workspace: specs (' + specs.map(entry => entry.name + ' ' + entry.spec).join(', ') + ');')
    console.error('prepublish-guard: npm publish ships them unconverted and consumers fail with ERR_PNPM_WORKSPACE_PKG_NOT_FOUND.')
    console.error('prepublish-guard: publish through `pnpm run publish:plugin -- --dir <package>` instead.')
    process.exit(1)
  }
}
