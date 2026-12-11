import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HAND_WRITTEN_HOST_ENTRIES, isPackageSource, scanSrcArtifacts, srcArtifactKind } from './verify-src-no-artifacts.ts'

const roots: string[] = []
afterEach(() => {
  for (const directory of roots.splice(0)) rmSync(directory, { recursive: true, force: true })
})

/** The declared Host entries and one TypeScript source every scan fixture must carry. */
function anchorFiles(): Record<string, string> {
  const files: Record<string, string> = {
    'packages/client/ui-primitives/src/client/index.ts': 'export const view = 1\n',
  }
  for (const entry of HAND_WRITTEN_HOST_ENTRIES) files[entry] = 'export function apply() {}\n'
  return files
}

function kind(file: string, siblings: readonly string[] = []): ReturnType<typeof srcArtifactKind> {
  return srcArtifactKind(file, new Set([file, ...siblings]))
}

describe('src artifact classification', () => {
  it.each([
    ['a compiled index.js beside index.ts', 'packages/skill/skill/src/index.js', ['packages/skill/skill/src/index.ts']],
    ['a compiled error.js beside error.ts', 'packages/skill/skill/src/error.js', ['packages/skill/skill/src/error.ts']],
    ['a compiled .cjs beside its source', 'packages/a/b/src/worker.cjs', ['packages/a/b/src/worker.ts']],
    ['a compiled .mjs beside its source', 'packages/a/b/src/worker.mjs', ['packages/a/b/src/worker.ts']],
    ['a nested compiled entry', 'packages/a/b/src/client/index.js', ['packages/a/b/src/client/index.ts']],
    ['a compiled entry beside a .tsx source', 'packages/a/b/src/view.js', ['packages/a/b/src/view.tsx']],
  ])('rejects %s', (_form, file, siblings) => {
    expect(kind(file, siblings)).toBe('javascript')
  })

  it.each([
    ['a compiled declaration beside its source', 'packages/skill/skill/src/index.d.ts', ['packages/skill/skill/src/index.ts']],
    ['a compiled declaration beside a .tsx source', 'packages/a/b/src/view.d.ts', ['packages/a/b/src/view.tsx']],
    ['a declaration emitted for a JavaScript source', 'packages/a/b/src/worker.d.ts', ['packages/a/b/src/worker.js']],
  ])('rejects %s', (_form, file, siblings) => {
    expect(kind(file, siblings)).toBe('declaration')
  })

  it.each([
    ['a JavaScript source map', 'packages/skill/skill/src/index.js.map'],
    ['a declaration source map', 'packages/skill/skill/src/index.d.ts.map'],
    ['a source map without any sibling', 'packages/a/b/src/orphan.map'],
  ])('rejects %s', (_form, file) => {
    expect(kind(file)).toBe('source-map')
  })

  it.each([
    ['a CSS-module ambient declaration', 'packages/client/locale/src/css-modules.d.ts'],
    ['a nested CSS-module ambient declaration', 'packages/client/ui-primitives/src/client/css-modules.d.ts'],
    ['a module declaration for an untyped dependency', 'packages/fs/tool-fs-search/src/ripgrep.d.ts'],
    ['an asset-import ambient declaration', 'packages/client/ui-sidebar-documentpreview/src/client/excel/asset-imports.d.ts'],
  ])('admits %s without a same-stem source', (_form, file) => {
    expect(kind(file)).toBeUndefined()
  })

  it.each(HAND_WRITTEN_HOST_ENTRIES)('admits the hand-written Host entry %s', (entry) => {
    expect(kind(entry)).toBeUndefined()
  })

  it('rejects a hand-written Host entry once a same-stem TypeScript source appears', () => {
    expect(kind('packages/client/ui-slots/src/index.js', ['packages/client/ui-slots/src/index.ts'])).toBe('javascript')
  })

  it('rejects an unlisted JavaScript file even without a TypeScript sibling', () => {
    expect(kind('packages/a/b/src/helper.js')).toBe('javascript')
  })

  it.each([
    ['a script outside packages', 'scripts/build.js'],
    ['a built library file', 'packages/a/b/lib/index.js'],
    ['a package root file outside src', 'packages/a/b/index.js'],
    ['a TypeScript source', 'packages/a/b/src/index.ts'],
    ['a TSX source', 'packages/a/b/src/view.tsx'],
    ['a stylesheet', 'packages/a/b/src/client/styles.css'],
    ['a deeper workspace level', 'packages/a/b/c/src/index.js'],
  ])('does not examine %s', (_form, file) => {
    expect(kind(file)).toBeUndefined()
    expect(isPackageSource(file) && /\.(?:js|cjs|mjs|d\.ts|map)$/u.test(file)).toBe(false)
  })
})

/** Create a disposable Git repository with the given tracked files. */
function gitFixture(files: Record<string, string>, tracked: readonly string[] = Object.keys(files)): string {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-src-no-artifacts-'))
  roots.push(directory)
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_AUTHOR_EMAIL: 'src-artifacts@example.test',
    GIT_AUTHOR_NAME: 'Src Artifacts Test',
    GIT_COMMITTER_EMAIL: 'src-artifacts@example.test',
    GIT_COMMITTER_NAME: 'Src Artifacts Test',
    GIT_CONFIG_GLOBAL: join(directory, 'global.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
  }
  execFileSync('git', ['init', '--quiet', '--initial-branch=master', directory], { env })
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true })
    writeFileSync(join(directory, path), text)
  }
  if (tracked.length > 0) execFileSync('git', ['add', '--', ...tracked], { cwd: directory, env })
  return directory
}

describe('repository scan', () => {
  it('rejects a committed compiler output beside its source', () => {
    const directory = gitFixture({
      ...anchorFiles(),
      'packages/skill/skill/src/index.ts': 'export const value = 1\n',
      'packages/skill/skill/src/index.js': 'export const value = 1\n',
      'packages/skill/skill/src/index.d.ts': 'export declare const value: number\n',
      'packages/skill/skill/src/index.js.map': '{"version":3}\n',
      'packages/skill/skill/src/index.d.ts.map': '{"version":3}\n',
    })
    expect(scanSrcArtifacts(directory).violations).toEqual([
      { file: 'packages/skill/skill/src/index.d.ts', kind: 'declaration' },
      { file: 'packages/skill/skill/src/index.d.ts.map', kind: 'source-map' },
      { file: 'packages/skill/skill/src/index.js', kind: 'javascript' },
      { file: 'packages/skill/skill/src/index.js.map', kind: 'source-map' },
    ])
  })

  it('rejects an uncommitted emit before it is tracked', () => {
    const directory = gitFixture({
      ...anchorFiles(),
      'packages/a/b/src/index.ts': 'export const value = 1\n',
      'packages/a/b/src/index.js': 'export const value = 1\n',
    }, [...Object.keys(anchorFiles()), 'packages/a/b/src/index.ts'])
    expect(scanSrcArtifacts(directory).violations).toEqual([
      { file: 'packages/a/b/src/index.js', kind: 'javascript' },
    ])
  })

  it('rejects a tracked artifact even when .gitignore later names its pattern', () => {
    const directory = gitFixture({
      ...anchorFiles(),
      'packages/a/b/src/index.ts': 'export const value = 1\n',
      'packages/a/b/src/index.js': 'export const value = 1\n',
    })
    writeFileSync(join(directory, '.gitignore'), 'packages/a/b/src/*.js\n')
    expect(scanSrcArtifacts(directory).violations).toEqual([
      { file: 'packages/a/b/src/index.js', kind: 'javascript' },
    ])
  })

  it('passes a clean tree with ambient declarations and the declared Host entries', () => {
    const directory = gitFixture({
      ...anchorFiles(),
      'packages/client/locale/src/css-modules.d.ts': "declare module '*.module.css'\n",
      'packages/fs/tool-fs-search/src/ripgrep.d.ts': "declare module '@vscode/ripgrep'\n",
    })
    const result = scanSrcArtifacts(directory)
    expect(result.violations).toEqual([])
    expect(result.admitted).toEqual([
      { file: 'packages/client/locale/src/css-modules.d.ts', form: 'ambient-declaration' },
      { file: 'packages/client/ui-dockkit/src/index.js', form: 'hand-written-host-entry' },
      { file: 'packages/client/ui-primitives/src/index.js', form: 'hand-written-host-entry' },
      { file: 'packages/client/ui-slots/src/index.js', form: 'hand-written-host-entry' },
      { file: 'packages/fs/tool-fs-search/src/ripgrep.d.ts', form: 'ambient-declaration' },
    ])
  })

  it('refuses an empty listing', () => {
    const directory = gitFixture({})
    expect(() => scanSrcArtifacts(directory)).toThrow('empty file list')
  })

  it('refuses a listing without TypeScript package sources', () => {
    const directory = gitFixture({ 'packages/a/b/README.md': '# no sources\n' })
    expect(() => scanSrcArtifacts(directory)).toThrow('no TypeScript package source')
  })

  it('refuses a stale hand-written Host entry list', () => {
    const files = anchorFiles()
    delete files['packages/client/ui-slots/src/index.js']
    const directory = gitFixture(files)
    expect(() => scanSrcArtifacts(directory)).toThrow('hand-written Host entry packages/client/ui-slots/src/index.js is absent')
  })

  it('refuses a pathspec narrowed to fewer package source directories', () => {
    const directory = gitFixture({
      ...anchorFiles(),
      'packages/skill/skill/src/index.ts': 'export const value = 1\n',
    })
    expect(() => scanSrcArtifacts(directory, ['packages/client'])).toThrow('leaves out package sources: packages/skill/skill/src')
  })

  it('passes on the current tree, admitting only the declared source forms', () => {
    const result = scanSrcArtifacts()
    expect(result.violations).toEqual([])
    for (const entry of HAND_WRITTEN_HOST_ENTRIES) {
      expect(result.admitted).toContainEqual({ file: entry, form: 'hand-written-host-entry' })
    }
    expect(result.checked).toBe(result.admitted.length)
  }, 60_000)
})
