import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { satisfies } from 'semver'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as {
  peerDependencies: Record<string, string>
  engines: { dsh: string }
}
const dshPeers = Object.entries(pkg.peerDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
const supportedRange = '^0.2.0-rc.1 <0.2.3-alpha.1 || ^0.2.1-alpha.1 <0.2.3-alpha.1 || ^0.2.2-alpha.2 <0.2.3-alpha.1 || ^0.2.3-alpha.2'
const compatibilityVersions = JSON.parse(await readFile(fileURLToPath(new URL('../scripts/compat-host-versions.json', import.meta.url)), 'utf8')) as string[]

describe('DSH peer version ranges', () => {
  it('covers all 18 DSH packages', () => {
    expect(dshPeers).toHaveLength(18)
  })

  it('pins every DSH peer to the workspace generation', () => {
    // The monorepo publishes each peer expanded to the exact paired base version
    // (release/families validatePackedManifest owns that expansion); workspace:* is
    // the source form that keeps every peer on the one runtime generation it ships with.
    expect(dshPeers.every(([, range]) => range === 'workspace:*')).toBe(true)
  })

  it('accepts every exact npm host in the release matrix in both SemVer modes', () => {
    expect(compatibilityVersions).toHaveLength(22)
    expect(new Set(compatibilityVersions).size).toBe(compatibilityVersions.length)
    for (const version of compatibilityVersions) {
      expect(satisfies(version, pkg.engines.dsh), version).toBe(true)
      expect(satisfies(version, pkg.engines.dsh, { includePrerelease: true }), version).toBe(true)
    }
  })

  it('rejects the broken stock alpha even in the host’s prerelease mode', () => {
    const blockedHost = '0.2.3-alpha.1'
    expect(compatibilityVersions).not.toContain(blockedHost)
    expect(satisfies(blockedHost, pkg.engines.dsh, { includePrerelease: true })).toBe(false)
  })

  it('declares the engine window separately from the workspace peers', () => {
    expect(pkg.engines.dsh).toBe(supportedRange)
  })
})
