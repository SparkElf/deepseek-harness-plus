import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { requiredEntryFiles, verifyTarball } from '../../../../../scripts/release/plugins/verify-package-main.mjs'

const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'package-main-gate-'))
  roots.push(root)
  return root
}

/**
 * Build a tarball shaped like npm's: entries live under `package/`.
 *
 * @param manifest - package.json contents.
 * @param files - package-relative path to contents.
 * @param dirs - package-relative empty directories to include as bare entries.
 * @returns the tarball path.
 */
function tarball(manifest: Record<string, unknown>, files: Record<string, string>, dirs: readonly string[] = []): string {
  const root = scratch()
  const packageDirectory = join(root, 'package')
  mkdirSync(packageDirectory, { recursive: true })
  writeFileSync(join(packageDirectory, 'package.json'), JSON.stringify(manifest))
  for (const [path, contents] of Object.entries(files)) {
    const target = join(packageDirectory, path)
    mkdirSync(join(target, '..'), { recursive: true })
    writeFileSync(target, contents)
  }
  for (const dir of dirs) mkdirSync(join(packageDirectory, dir), { recursive: true })
  const output = join(root, 'package.tgz')
  execFileSync('tar', ['-czf', output, '-C', root, 'package'])
  return output
}

const MANIFEST = {
  name: '@sparkelf/dsh-demo',
  version: '1.0.0',
  main: './lib/index.js',
  exports: {
    '.': { default: './lib/index.js' },
    './client': { default: './lib/client.js' },
  },
}

const WILDCARD_MANIFEST = {
  name: '@sparkelf/dsh-demo',
  version: '1.0.0',
  main: './lib/index.js',
  exports: {
    '.': { types: './lib/types/index.d.ts', default: './lib/index.js' },
    './assets/*': './lib/assets/*',
    './locale/*.json': './locale/*.json',
  },
}

describe('verify-package-main', () => {
  it('reads every declared entry from main and exports', () => {
    expect(requiredEntryFiles(MANIFEST)).toEqual([
      { label: 'main', path: 'lib/index.js' },
      { label: 'exports["."].default', path: 'lib/index.js' },
      { label: 'exports["./client"].default', path: 'lib/client.js' },
    ])
  })

  it('accepts a tarball that carries its entry files', () => {
    const file = tarball(MANIFEST, {
      'lib/index.js': 'export {}\n',
      'lib/client.js': 'export {}\n',
    })
    expect(verifyTarball(file)).toEqual({ name: '@sparkelf/dsh-demo', version: '1.0.0' })
  })

  it('rejects the 0.3.34 tarball shape: types and skills, no runtime entry', () => {
    // The published 0.3.34 carried exactly this shape: the build had emptied lib/ before
    // failing, and `npm pack --ignore-scripts` shipped skills plus type declarations. The
    // gate must fail on the file the launcher imports first.
    const file = tarball(MANIFEST, {
      'lib/types/index.d.ts': 'export {}\n',
      'lib/types/client/index.d.ts': 'export {}\n',
      'skills/dataops-collect/SKILL.md': '# collect\n',
    })
    const message = (() => {
      try {
        verifyTarball(file)
        return ''
      } catch (error) {
        return error instanceof Error ? error.message : String(error)
      }
    })()
    expect(message).toContain('missing lib/index.js (from package.json main)')
    expect(message).toContain('missing lib/client.js (from package.json exports["./client"].default)')
    // The diagnostic lists what lib/ actually holds, so a maintainer sees types-only at once.
    expect(message).toContain('lib/ contains:')
    expect(message).toContain('package/lib/types/index.d.ts')
  })

  it('names a missing exports default even when main exists', () => {
    const file = tarball(MANIFEST, { 'lib/index.js': 'export {}\n' })
    expect(() => verifyTarball(file)).toThrow(/lib\/client\.js/)
    expect(() => verifyTarball(file)).toThrow(/exports\["\.\/client"\]\.default/)
  })

  it('rejects a package that declares no entry at all', () => {
    const file = tarball({ name: '@sparkelf/dsh-demo', version: '1.0.0' }, { 'lib/index.js': 'export {}\n' })
    expect(() => verifyTarball(file)).toThrow(/declares no main or exports entry/)
  })

  it('collects every string condition, not only default', () => {
    expect(requiredEntryFiles({
      main: './lib/index.js',
      exports: {
        '.': { types: './lib/types/index.d.ts', default: './lib/index.js' },
        './assets/*': { import: './lib/assets/*.js' },
        './nested': { node: { require: './lib/nested.cjs' } },
        './blocked/*': null,
      },
    })).toEqual([
      { label: 'main', path: 'lib/index.js' },
      { label: 'exports["."].types', path: 'lib/types/index.d.ts' },
      { label: 'exports["."].default', path: 'lib/index.js' },
      { label: 'exports["./assets/*"].import', path: 'lib/assets/*.js' },
      { label: 'exports["./nested"].node.require', path: 'lib/nested.cjs' },
    ])
  })

  it('accepts wildcard exports whose patterns match carried files', () => {
    const file = tarball(WILDCARD_MANIFEST, {
      'lib/index.js': 'export {}\n',
      'lib/types/index.d.ts': 'export {}\n',
      'lib/assets/icon.svg': '<svg/>\n',
      'lib/assets/nested/logo.svg': '<svg/>\n',
      'locale/en.json': '{}\n',
    })
    expect(verifyTarball(file)).toEqual({ name: '@sparkelf/dsh-demo', version: '1.0.0' })
  })

  it('rejects a wildcard subpath declared with import alone when no file matches', () => {
    // The import condition is a real entry for ESM consumers: with no lib/assets file,
    // every ./assets/* import fails at runtime even though main is present.
    const file = tarball({
      name: '@sparkelf/dsh-demo',
      version: '1.0.0',
      main: './lib/index.js',
      exports: { '.': './lib/index.js', './assets/*': { import: './lib/assets/*.js' } },
    }, { 'lib/index.js': 'export {}\n' })
    expect(() => verifyTarball(file)).toThrow(/no tarball file matches lib\/assets\/\*\.js/u)
    expect(() => verifyTarball(file)).toThrow(/exports\["\.\/assets\/\*"\]\.import/u)
  })

  it('rejects a wildcard default target when no file matches', () => {
    const file = tarball(WILDCARD_MANIFEST, {
      'lib/index.js': 'export {}\n',
      'lib/types/index.d.ts': 'export {}\n',
      'locale/en.json': '{}\n',
    })
    expect(() => verifyTarball(file)).toThrow(/no tarball file matches lib\/assets\/\*/u)
  })

  it('matches a suffix pattern across directories and rejects a non-matching extension', () => {
    const manifest = {
      name: '@sparkelf/dsh-demo',
      version: '1.0.0',
      main: './lib/index.js',
      exports: { '.': './lib/index.js', './locale/*.json': './locale/*.json' },
    }
    const ok = tarball(manifest, { 'lib/index.js': 'export {}\n', 'locale/zh-CN.json': '{}\n' })
    expect(verifyTarball(ok)).toEqual({ name: '@sparkelf/dsh-demo', version: '1.0.0' })
    const bad = tarball(manifest, { 'lib/index.js': 'export {}\n', 'locale/en.txt': 'x\n' })
    expect(() => verifyTarball(bad)).toThrow(/no tarball file matches locale\/\*\.json/u)
  })

  it('does not count a bare directory entry as a pattern match', () => {
    const file = tarball(WILDCARD_MANIFEST, {
      'lib/index.js': 'export {}\n',
      'lib/types/index.d.ts': 'export {}\n',
      'locale/en.json': '{}\n',
    }, ['lib/assets'])
    expect(() => verifyTarball(file)).toThrow(/no tarball file matches lib\/assets\/\*/u)
  })
})
