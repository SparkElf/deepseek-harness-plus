import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { plusMemberNamesAt } from './sync-plus-mirror.ts'

/** A repository root carrying the given Plus manifests, removed when the test finishes. */
function fixture(manifests: ReadonlyArray<readonly [string, { name: string; version: string; private?: boolean }]>): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-plus-mirror-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  for (const [path, manifest] of manifests) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(manifest)}\n`)
  }
  return root
}

describe('plusMemberNamesAt', () => {
  it('names every Plus member at the release version', () => {
    // The sync step must cover the whole closure: a package left out of the request is
    // exactly the 404 a consumer hits after the publisher's install succeeded. Members
    // on another version line and private workspaces are not part of this release.
    const root = fixture([
      ['packages/bundle/plus/package.json', { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.181' }],
      ['packages/plus/backup/package.json', { name: '@sparkelf/dsh-plugin-backup', version: '0.2.9-alpha.181' }],
      ['packages/plus/bot-agent/package.json', { name: '@sparkelf/dsh-bot-agent', version: '0.2.9-alpha.150' }],
      ['patches/npm/example/package.json', { name: '@sparkelf/dsh-patch-example', version: '0.2.9-alpha.181' }],
      ['packages/plus/private/package.json', { name: '@sparkelf/dsh-private', version: '0.2.9-alpha.181', private: true }],
    ])

    expect(plusMemberNamesAt(root, '0.2.9-alpha.181')).toEqual([
      '@sparkelf/dsh-patch-example',
      '@sparkelf/dsh-plugin-backup',
      '@sparkelf/dsh-plus',
    ])
  })

  it('refuses a version no member declares', () => {
    // Matching nothing would otherwise report success for a release that does not exist.
    const root = fixture([
      ['packages/bundle/plus/package.json', { name: '@sparkelf/dsh-plus', version: '0.2.9-alpha.181' }],
    ])
    expect(() => plusMemberNamesAt(root, '0.1.0-rc.99'))
      .toThrow(/no Plus member declares version/u)
  })
})
