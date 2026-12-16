import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * The boot loader resolves each `dsh.profile.bundles` row against the profile's
 * installed dependency keys. A row spelled with an npm alias TARGET (the scoped
 * full name) while the dependency installs under the alias key resolves nowhere
 * and skips the whole plugin at boot — the knowledge-base file tree disappeared
 * that way when better-sidebar was skipped (kb-tree-missing, 2026-12-07).
 *
 * The manifest is the single source the edition projection writes, so pin the
 * spelling here: a bundle row naming an npm alias target is only resolvable when
 * the target is also a direct dependency key; otherwise the row must use the
 * alias key the install actually creates.
 */
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  dependencies: Record<string, string>
  dshPlus: {
    profile: { bundles: string[]; dependencies: Record<string, string> }
    editions: Record<string, { bundles: string[] }>
  }
}

/** npm alias specs look like `npm:@scope/name@1.2.3`; the target is the name part. */
function aliasTargets(dependencies: Record<string, string>): Map<string, string> {
  const targets = new Map<string, string>()
  for (const [key, spec] of Object.entries(dependencies)) {
    if (!spec.startsWith('npm:')) continue
    const body = spec.slice(4)
    const at = body.lastIndexOf('@')
    if (at > 0) targets.set(body.slice(0, at), key)
  }
  return targets
}

describe('edition bundle rows use the installed dependency spelling', () => {
  const declared = { ...manifest.dshPlus.profile.dependencies, ...manifest.dependencies }
  const targets = aliasTargets(declared)
  const lists: Array<[string, string[]]> = [
    ['default profile', manifest.dshPlus.profile.bundles],
    ...Object.entries(manifest.dshPlus.editions).map(([id, edition]) => [`edition ${id}`, edition.bundles] as [string, string[]]),
  ]

  it.each(lists)('%s mounts rows the install can resolve', (_label, bundles) => {
    // A row resolves when the install creates that exact key. An alias target
    // spelled as a row only resolves if the target is ALSO a direct dependency
    // key; otherwise the loader skips the whole plugin (better-sidebar did).
    const offenders = bundles.filter(row => targets.has(row) && !(row in declared))
    expect(offenders).toEqual([])
  })
})
