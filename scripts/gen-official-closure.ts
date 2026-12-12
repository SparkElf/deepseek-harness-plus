/**
 * Generate the official runtime dependency closure for the Plus distribution.
 *
 * A registry installation resolves an official package's floating prerelease range
 * (`^0.3.0-alpha.1`) to the newest matching prerelease, so a sibling published later
 * (`0.3.0-rc.1`) drifts into nested positions and mixes the tree. The profile pins every
 * official package in the runtime closure to `dshPlus.runtime.version` through overrides;
 * this generator projects that closure from the workspace dependency graph so the pin list
 * is derived, never hand-maintained. Run `pnpm run gen-official-closure`.
 */
import { existsSync, globSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')

/** Map every official workspace package name to its manifest. */
function officialManifests(): Map<string, Record<string, unknown>> {
  const manifests = new Map<string, Record<string, unknown>>()
  for (const path of globSync('packages/*/*/package.json', { cwd: root })) {
    const manifest = JSON.parse(readFileSync(resolve(root, path), 'utf8')) as Record<string, unknown>
    const name = manifest.name
    if (typeof name === 'string' && name.startsWith('@deepseek-ai/dsh')) manifests.set(name, manifest)
  }
  return manifests
}

/** Official names declared in a manifest's runtime dependencies and peer dependencies. */
function officialEdges(manifest: Record<string, unknown>): string[] {
  const edges: string[] = []
  for (const field of ['dependencies', 'peerDependencies'] as const) {
    const table = manifest[field]
    if (table === undefined || typeof table !== 'object') continue
    for (const name of Object.keys(table as Record<string, unknown>)) {
      if (name.startsWith('@deepseek-ai/dsh')) edges.push(name)
    }
  }
  return edges
}

const manifests = officialManifests()
const distribution = JSON.parse(readFileSync(resolve(root, 'packages/bundle/plus/package.json'), 'utf8')) as {
  dshPlus: { profile: { bundles: string[]; dependencies: Record<string, string> } }
}
const roots = new Set<string>([
  ...distribution.dshPlus.profile.bundles.filter(name => name.startsWith('@deepseek-ai/dsh')),
  ...Object.keys(distribution.dshPlus.profile.dependencies).filter(name => name.startsWith('@deepseek-ai/dsh')),
])

const closure = new Set<string>()
const queue = [...roots]
while (queue.length > 0) {
  const name = queue.pop()!
  if (closure.has(name)) continue
  const manifest = manifests.get(name)
  if (manifest === undefined) continue
  closure.add(name)
  for (const edge of officialEdges(manifest)) if (!closure.has(edge)) queue.push(edge)
}

const sorted = [...closure].sort()
const body = `/** Generated official runtime closure. Run pnpm gen-official-closure; do not edit. */\n\n/** Every official package the runtime closure installs, pinned to dshPlus.runtime.version. */\nexport const OFFICIAL_RUNTIME_CLOSURE: readonly string[] = ${JSON.stringify(sorted, null, 2)}\n`
const target = resolve(root, 'packages/bundle/plus/src/official-closure.generated.ts')
if (process.argv.includes('--check')) {
  const committed = existsSync(target) ? readFileSync(target, 'utf8') : ''
  if (committed !== body) {
    console.error('gen-official-closure: official-closure.generated.ts is stale; run pnpm run gen-official-closure')
    process.exit(1)
  }
  console.log(`gen-official-closure: ${String(sorted.length)} official packages current`)
} else {
  writeFileSync(target, body)
  console.log(`gen-official-closure: ${String(sorted.length)} official packages from ${String(roots.size)} roots`)
}