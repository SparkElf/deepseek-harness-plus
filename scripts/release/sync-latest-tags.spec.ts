/** Latest-tag policy: every repaired/plus-line package, the distribution bundle included, tracks the newest published version on `latest`. */

// @ts-expect-error The sync module is runtime JavaScript without declaration artifacts.
import { BUNDLE_NAME, distributionSyncNames, newestVersion, planLatestMoves, plusLineNames, repairedOfficialNames } from './sync-latest-tags.mjs'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))

/** One registry packument row as planLatestMoves consumes it. */
function packument(name: string, latest: string | undefined, versions: string[]) {
  return { name, distTags: latest === undefined ? {} : { latest }, versions }
}

describe('newestVersion', () => {
  it('orders the plus prerelease line numerically: alpha.280 beats alpha.279, alpha.253, and alpha.125', () => {
    expect(newestVersion(['0.2.9-alpha.253', '0.2.9-alpha.280', '0.2.9-alpha.279', '0.2.9-alpha.125'])).toBe('0.2.9-alpha.280')
  })

  it('orders republish generation suffixes numerically: sparkelf.10 beats sparkelf.9', () => {
    expect(newestVersion(['0.3.0-sparkelf.9', '0.3.0-sparkelf.10'])).toBe('0.3.0-sparkelf.10')
  })

  it('ranks a stable release above its own prereleases', () => {
    expect(newestVersion(['0.3.0-rc.1', '0.3.0'])).toBe('0.3.0')
  })

  it('picks the highest stable patch', () => {
    expect(newestVersion(['0.6.80', '0.6.81'])).toBe('0.6.81')
  })

  it('returns undefined when nothing is published', () => {
    expect(newestVersion([])).toBeUndefined()
  })
})

describe('planLatestMoves', () => {
  it('moves a stale latest to the newest published version', () => {
    const moves = planLatestMoves([packument('@sparkelf/dsh-knowledge-base', '0.6.80', ['0.6.80', '0.6.81'])])
    expect(moves).toEqual([{ name: '@sparkelf/dsh-knowledge-base', from: '0.6.80', to: '0.6.81' }])
  })

  it('moves a plus member across the prerelease line to the newest alpha', () => {
    const moves = planLatestMoves([packument('@sparkelf/dsh-bot-agent', '0.2.9-alpha.145', ['0.2.9-alpha.145', '0.2.9-alpha.279'])])
    expect(moves).toEqual([{ name: '@sparkelf/dsh-bot-agent', from: '0.2.9-alpha.145', to: '0.2.9-alpha.279' }])
  })

  it('leaves an aligned latest alone', () => {
    expect(planLatestMoves([packument('@sparkelf/dsh-base', '0.3.0-sparkelf.2', ['0.3.0-sparkelf.1', '0.3.0-sparkelf.2'])])).toEqual([])
  })

  it('plans a move from null when the package has no latest tag', () => {
    const moves = planLatestMoves([packument('@sparkelf/dsh-chart', undefined, ['0.1.4'])])
    expect(moves).toEqual([{ name: '@sparkelf/dsh-chart', from: null, to: '0.1.4' }])
  })

  it('skips a package with no published versions', () => {
    expect(planLatestMoves([packument('@sparkelf/dsh-dataops-model-default', undefined, [])])).toEqual([])
  })

  it('moves the bundle latest off the retired frozen value to the newest published version', () => {
    const bundle = packument(BUNDLE_NAME, '0.2.9-alpha.253', ['0.2.9-alpha.253', '0.2.9-alpha.279', '0.2.9-alpha.280'])
    expect(planLatestMoves([bundle])).toEqual([{ name: BUNDLE_NAME, from: '0.2.9-alpha.253', to: '0.2.9-alpha.280' }])
  })

  it('leaves an aligned bundle latest alone', () => {
    const bundle = packument(BUNDLE_NAME, '0.2.9-alpha.280', ['0.2.9-alpha.253', '0.2.9-alpha.279', '0.2.9-alpha.280'])
    expect(planLatestMoves([bundle])).toEqual([])
  })
})

describe('population discovery', () => {
  it('covers every publishable downstream plugin and every public packages/plus member', () => {
    const names = plusLineNames(root)
    expect(names).toContain('@sparkelf/dsh-knowledge-base')
    const membersRoot = join(root, 'packages/plus')
    const members = readdirSync(membersRoot, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => JSON.parse(readFileSync(join(membersRoot, entry.name, 'package.json'), 'utf8')) as { name: string, private?: boolean })
      .filter(manifest => manifest.private !== true)
    expect(members.length).toBeGreaterThan(0)
    for (const manifest of members) expect(names).toContain(manifest.name)
  })

  it('excludes private packages and the distribution bundle', () => {
    const names = plusLineNames(root)
    const pluginsRoot = join(root, 'downstream/packages/plugins')
    for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const manifestPath = join(pluginsRoot, entry.name, 'package.json')
      if (!existsSync(manifestPath)) continue
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { name: string, private?: boolean }
      if (manifest.private === true) expect(names).not.toContain(manifest.name)
    }
    expect(names).not.toContain(BUNDLE_NAME)
  })

  it('the publish-plus sync set adds the distribution bundle to the plus-line population', () => {
    const names = distributionSyncNames(root)
    expect(names).toEqual([...plusLineNames(root), BUNDLE_NAME])
    expect(names).toContain(BUNDLE_NAME)
    expect(names).toContain('@sparkelf/dsh-knowledge-base')
  })

  it('derives one scope-rewritten name per patched official package in the patchSet', () => {
    const names = repairedOfficialNames(root)
    const manifest = JSON.parse(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8')) as {
      dshPlus: { patchSet: { entries: { target: { kind: string, packages?: string[] } }[] } }
    }
    const expected = new Set<string>()
    for (const entry of manifest.dshPlus.patchSet.entries) {
      if (entry.target.kind !== 'dsh-source') continue
      for (const pkg of entry.target.packages ?? []) {
        if (pkg.startsWith('@deepseek-ai/')) expected.add(pkg.replace(/^@deepseek-ai\//, '@sparkelf/'))
      }
    }
    expect(names).toEqual([...expected].sort())
    for (const name of names) expect(name.startsWith('@sparkelf/')).toBe(true)
    expect(names).toContain('@sparkelf/dsh-base')
    expect(names).not.toContain(BUNDLE_NAME)
  })
})
