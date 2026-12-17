import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Mechanical pin: the pnpm store and metadata cache mounts in the Plus workspace image MUST use
// sharing=locked. pnpm's content-addressable store is not concurrent-safe; sharing=shared let a
// killed build leave a held store lock that stalled every later source/profile install (buildx du
// showed the mount Shared:false while the install made no progress). locked serializes the mounts
// so the source install releases the store before the profile install acquires it, matching the
// single-slot heavy build semantics. The npm cache mount stays shared (npm's cache is concurrent-
// safe). This spec refuses a regression to sharing=shared on the pnpm store/meta mounts.
const dockerfile = readFileSync(
  join(import.meta.dirname, '..', '..', 'images', 'workspace', 'context', 'Dockerfile.plus-cli-src'),
  'utf8',
)

describe('workspace image pnpm cache-mount sharing', () => {
  it('pins every pnpm store mount to sharing=locked', () => {
    const storeMounts = dockerfile.match(/id=dsh-pnpm-store,sharing=\w+/g) ?? []
    expect(storeMounts.length).toBeGreaterThan(0)
    for (const mount of storeMounts) expect(mount).toBe('id=dsh-pnpm-store,sharing=locked')
  })

  it('pins every pnpm meta mount to sharing=locked', () => {
    const metaMounts = dockerfile.match(/id=dsh-pnpm-meta,sharing=\w+/g) ?? []
    expect(metaMounts.length).toBeGreaterThan(0)
    for (const mount of metaMounts) expect(mount).toBe('id=dsh-pnpm-meta,sharing=locked')
  })

  it('keeps the npm cache mount shared (npm cache is concurrent-safe)', () => {
    const npmMounts = dockerfile.match(/id=dsh-npm-cache,sharing=\w+/g) ?? []
    expect(npmMounts.length).toBeGreaterThan(0)
    for (const mount of npmMounts) expect(mount).toBe('id=dsh-npm-cache,sharing=shared')
  })

  it('never uses sharing=shared on a pnpm store or meta mount', () => {
    expect(dockerfile).not.toMatch(/id=dsh-pnpm-store,sharing=shared/)
    expect(dockerfile).not.toMatch(/id=dsh-pnpm-meta,sharing=shared/)
  })
})

describe('workspace image plus distribution delivery', () => {
  it('installs the published tarball as the CLI without tarball rewrites or carrier extraction', () => {
    expect(dockerfile).toMatch(/npm install -g \/tmp\/sparkelf-dsh-plus\.tgz --ignore-scripts --legacy-peer-deps/)
    expect(dockerfile).not.toMatch(/plus-anysearch|dsh-plus-pkg|sparkelf-dsh-plus-repacked/)
    expect(dockerfile).not.toMatch(/--strip-components=1 -C \/opt\/dsh-home\/profiles\/dataops-web\/node_modules\/@sparkelf\/dsh-plus/)
    expect(dockerfile).not.toMatch(/dsh-plus install --edition team --dry-run/)
    expect(dockerfile).not.toContain("grep -q '\"@sparkelf/dsh-better-sidebar\"'")
  })

  it('runs the one-shot dsh-plus install and renames the plus profile to dataops-web', () => {
    const install = dockerfile.indexOf('dsh-plus install --edition team --dsh-root /opt/dsh-source')
    const rename = dockerfile.indexOf('mv /opt/dsh-home/profiles/plus /opt/dsh-home/profiles/dataops-web')
    expect(install).toBeGreaterThan(-1)
    expect(rename).toBeGreaterThan(install)
    expect(dockerfile).toContain('file:/opt/dsh-vendor/xlsx-0.20.3.tgz')
  })
})

// Mechanical pin (治理 F②): every team-image build wrapper under images/workspace/scripts MUST enable
// errexit. A wrapper missing `set -e` keeps going after a failed layer build and tags an invalid image
// as final — the 漏 -e 产无效 v2 incident (corrected ops-side; this pins the monorepo source of record
// against regression). Runtime entrypoints under context/ are deliberately out of this corpus:
// dataops_workspace_entrypoint.sh runs with `set -u` only so a non-critical sidecar failure does not
// kill the container. The negative controls below prove the same detector rejects a wrapper that
// cannot stop on a failed layer.
const wrappersDir = join(import.meta.dirname, '..', '..', 'images', 'workspace', 'scripts')
const wrapperScripts = readdirSync(wrappersDir).filter(name => name.endsWith('.sh')).sort()

/**
 * A build wrapper enables errexit when a `set` builtin line turns on -e (short cluster) or -o errexit.
 * Comment lines, `set +e` (disable), and option sets without -e (`set -u`, `set -o pipefail`) do not count.
 * @param {string} text wrapper script content
 * @returns {boolean} whether an enabling errexit line is present
 */
function wrapperEnablesErrexit(text) {
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line.startsWith('#')) continue
    const match = /^set\s+(.+)$/.exec(line)
    if (!match) continue
    const options = match[1].split(/\s+/)
    for (let i = 0; i < options.length; i++) {
      const option = options[i]
      if (option === '-o' && options[i + 1] === 'errexit') return true
      if (option.startsWith('-') && !option.startsWith('--') && option.includes('e')) return true
    }
  }
  return false
}

describe('workspace build wrapper errexit', () => {
  it('pins every build wrapper under images/workspace/scripts to enable errexit', () => {
    expect(wrapperScripts.length).toBeGreaterThan(0)
    for (const name of wrapperScripts) {
      const text = readFileSync(join(wrappersDir, name), 'utf8')
      expect(wrapperEnablesErrexit(text), `${name} must enable errexit (set -e / -euo pipefail / -o errexit)`).toBe(true)
    }
  })

  it('pins build-workspace-final.sh, the wrapper the 漏 -e 无效 v2 incident came from', () => {
    expect(wrapperScripts).toContain('build-workspace-final.sh')
    expect(readFileSync(join(wrappersDir, 'build-workspace-final.sh'), 'utf8')).toMatch(/^set -euo pipefail$/m)
  })

  it.each([
    ['set -e', true],
    ['set -eu', true],
    ['set -euo pipefail', true],
    ['set -eux', true],
    ['set -xe', true],
    ['set -eo pipefail', true],
    ['set -o errexit', true],
    ['set -o errexit -o pipefail', true],
  ])('accepts an enabling form: %s', (line, expected) => {
    expect(wrapperEnablesErrexit(`#!/usr/bin/env bash\n${line}\necho build\n`)).toBe(expected)
  })

  it.each([
    ['no set line at all', '#!/usr/bin/env bash\necho build\n'],
    ['nounset only', '#!/usr/bin/env bash\nset -u\necho build\n'],
    ['pipefail only', '#!/usr/bin/env bash\nset -o pipefail\necho build\n'],
    ['errexit explicitly disabled', '#!/usr/bin/env bash\nset +e\necho build\n'],
    ['errexit only in a comment', '#!/usr/bin/env bash\n# set -euo pipefail\necho build\n'],
    ['nounset long option only', '#!/usr/bin/env bash\nset -o nounset\necho build\n'],
  ])('rejects a wrapper that cannot stop on a failed layer (%s)', (_name, text) => {
    expect(wrapperEnablesErrexit(text)).toBe(false)
  })
})
