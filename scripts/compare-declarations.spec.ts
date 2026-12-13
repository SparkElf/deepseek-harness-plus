/**
 * Regression coverage for the declarations compatibility command: a dropped public
 * export must fail, an additive export must pass, and an empty emission must fail loud.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  declarationExports,
  diffDeclarations,
  inventoryDeclarations,
  loadAllowlist,
  main,
  partitionRegressions,
  type DeclarationInventory,
} from './compare-declarations.ts'

const roots: string[] = []
function tree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), 'dsh-declarations-'))
  roots.push(root)
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name)
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, content)
  }
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function inventory(files: Readonly<Record<string, string>>): DeclarationInventory {
  return inventoryDeclarations(tree(files))
}

describe('declarationExports', () => {
  it('collects named exports of every declaration form and ignores non-exported names', () => {
    const entry = declarationExports([
      'declare const hidden: unique symbol;',
      'export type Branded<B extends string> = string & { readonly [hidden]: B };',
      'export declare function make(): void;',
      'export declare class Box {}',
      'export interface Shape { area(): number }',
      'export declare const value: number;',
      'export declare enum Color { Red }',
      'export { renamed } from "./other";',
      'export * from "./rest";',
    ].join('\n'), 'index.d.ts')
    expect(entry.names).toEqual(['Box', 'Branded', 'Color', 'Shape', 'make', 'renamed', 'value'])
    expect(entry.stars).toEqual(['./rest'])
  })
  it('collects names bound by destructured const exports (tsrs emission form)', () => {
    const entry = declarationExports([
      'export declare const { isPromise, isDate, isRegExp, isTypedArray }: { isPromise: (v: unknown) => boolean; isDate: (v: unknown) => boolean; isRegExp: (v: unknown) => boolean; isTypedArray: (v: unknown) => boolean; };',
      'export declare const { readFile, writeFile }: { readFile: () => void; writeFile: () => void; };',
      'export declare const [first, , third]: [number, number, number];',
    ].join('\n'), 'types.d.ts')
    expect(entry.names).toEqual(['first', 'isDate', 'isPromise', 'isRegExp', 'isTypedArray', 'readFile', 'third', 'writeFile'])
  })
})

describe('diffDeclarations', () => {
  const before = inventory({
    'pkg/lib/types/index.d.ts': 'export type Keep = string;\nexport declare function gone(): void;\nexport * from "./extra";',
  })
  it('flags a removed exported name as a regression', () => {
    const after = inventory({ 'pkg/lib/types/index.d.ts': 'export type Keep = string;\nexport * from "./extra";' })
    expect(diffDeclarations(before, after)).toEqual([{ file: 'pkg/lib/types/index.d.ts', kind: 'name', symbol: 'gone' }])
  })
  it('flags a removed declaration file as a regression', () => {
    const after = inventory({ 'other/lib/types/index.d.ts': 'export type Keep = string;' })
    expect(diffDeclarations(before, after)).toEqual([{ file: 'pkg/lib/types/index.d.ts', kind: 'file', symbol: 'pkg/lib/types/index.d.ts' }])
  })
  it('flags a removed export-star as a regression', () => {
    const after = inventory({ 'pkg/lib/types/index.d.ts': 'export type Keep = string;\nexport declare function gone(): void;' })
    expect(diffDeclarations(before, after)).toEqual([{ file: 'pkg/lib/types/index.d.ts', kind: 'star', symbol: './extra' }])
  })
  it('passes an additive export and an unchanged tree', () => {
    const additive = inventory({ 'pkg/lib/types/index.d.ts': 'export type Keep = string;\nexport declare function gone(): void;\nexport * from "./extra";\nexport type Added = number;' })
    expect(diffDeclarations(before, additive)).toEqual([])
    expect(diffDeclarations(before, before)).toEqual([])
  })
  it('base-upgrade: dropping a public export the new upstream baseline carried is a regression', () => {
    // The before side is the new official tag, not the old fork base: an upstream
    // export the fork must keep. Plus-only additions pass; dropping upstream reds.
    const upstream = inventory({ 'pkg/lib/types/index.d.ts': 'export type UpstreamKeep = string;\nexport declare function upstreamFn(): void;' })
    const plusDrops = inventory({ 'pkg/lib/types/index.d.ts': 'export type UpstreamKeep = string;\nexport type PlusOnly = number;' })
    expect(diffDeclarations(upstream, plusDrops)).toEqual([{ file: 'pkg/lib/types/index.d.ts', kind: 'name', symbol: 'upstreamFn' }])
    const plusKeeps = inventory({ 'pkg/lib/types/index.d.ts': 'export type UpstreamKeep = string;\nexport declare function upstreamFn(): void;\nexport type PlusOnly = number;' })
    expect(diffDeclarations(upstream, plusKeeps)).toEqual([])
  })
  it('treats typescript6 individual and tsrs destructured emissions of the same names as compatible', () => {
    // The before side (official tag, typescript6) emits separate declarations; the
    // after side (head, tsrs) emits one destructured declaration. Same public names.
    const individual = inventory({ 'pkg/lib/types/util/types.d.ts': 'export declare const isDate: (v: unknown) => boolean;\nexport declare const isPromise: (v: unknown) => boolean;' })
    const destructured = inventory({ 'pkg/lib/types/util/types.d.ts': 'export declare const { isDate, isPromise }: { isDate: (v: unknown) => boolean; isPromise: (v: unknown) => boolean; };' })
    expect(diffDeclarations(individual, destructured)).toEqual([])
    expect(diffDeclarations(destructured, individual)).toEqual([])
  })
  it('still reds when the destructured after side drops a name the before side carried', () => {
    const before = inventory({ 'pkg/lib/types/util/types.d.ts': 'export declare const isDate: (v: unknown) => boolean;\nexport declare const isPromise: (v: unknown) => boolean;' })
    const afterDrops = inventory({ 'pkg/lib/types/util/types.d.ts': 'export declare const { isPromise }: { isPromise: (v: unknown) => boolean; };' })
    expect(diffDeclarations(before, afterDrops)).toEqual([{ file: 'pkg/lib/types/util/types.d.ts', kind: 'name', symbol: 'isDate' }])
  })
})

describe('inventoryDeclarations', () => {
  it('fails loud when a side emitted no declaration file', () => {
    const empty = mkdtempSync(join(tmpdir(), 'dsh-declarations-empty-'))
    roots.push(empty)
    expect(() => inventoryDeclarations(empty)).toThrow(/holds no \.d\.ts/)
  })
})

describe('main', () => {
  it('returns 2 without exactly two directories', () => {
    expect(main([])).toBe(2)
    expect(main(['only-one'])).toBe(2)
  })
  it('returns 1 on a dropped export and 0 on a compatible after side', () => {
    const before = tree({ 'pkg/lib/types/index.d.ts': 'export declare function gone(): void;' })
    const regressed = tree({ 'pkg/lib/types/index.d.ts': 'export type Other = string;' })
    const compatible = tree({ 'pkg/lib/types/index.d.ts': 'export declare function gone(): void;\nexport type Added = number;' })
    expect(main([before, regressed])).toBe(1)
    expect(main([before, compatible])).toBe(0)
  })
  it('still fails an unlisted drop even though the allowlist exists (negative control)', () => {
    // The shipped allowlist only names client-ui-rewind files; a drop in any other
    // file is unlisted and must still red the verdict.
    const before = tree({ 'pkg/lib/types/index.d.ts': 'export declare function gone(): void;' })
    const regressed = tree({ 'pkg/lib/types/index.d.ts': 'export type Other = string;' })
    expect(main([before, regressed])).toBe(1)
  })
})

describe('loadAllowlist', () => {
  function rootWithGuide(): string {
    const root = mkdtempSync(join(tmpdir(), 'dsh-declarations-allow-'))
    roots.push(root)
    mkdirSync(join(root, 'docs/upgrade-guide/v/item'), { recursive: true })
    writeFileSync(join(root, 'docs/upgrade-guide/v/item/guide.md'), '# guide\n')
    return root
  }
  function allowlistFile(root: string, content: string): string {
    const path = join(root, 'allowlist.json')
    writeFileSync(path, content)
    return path
  }
  it('returns no allowances when the file is absent (original fail-on-any-drop behavior)', () => {
    const root = rootWithGuide()
    expect(loadAllowlist(join(root, 'missing.json'), root)).toEqual([])
  })
  it('loads a valid entry whose guide exists', () => {
    const root = rootWithGuide()
    const path = allowlistFile(root, JSON.stringify([{ file: 'pkg/index.d.ts', reason: 'upstream removal', guide: 'docs/upgrade-guide/v/item/guide.md' }]))
    expect(loadAllowlist(path, root)).toEqual([{ file: 'pkg/index.d.ts', reason: 'upstream removal', guide: 'docs/upgrade-guide/v/item/guide.md' }])
  })
  it('rejects an entry whose guide does not exist', () => {
    const root = rootWithGuide()
    const path = allowlistFile(root, JSON.stringify([{ file: 'pkg/index.d.ts', reason: 'r', guide: 'docs/upgrade-guide/v/absent/guide.md' }]))
    expect(() => loadAllowlist(path, root)).toThrow(/does not exist/)
  })
  it('rejects an entry missing file, reason, or guide', () => {
    const root = rootWithGuide()
    const guide = 'docs/upgrade-guide/v/item/guide.md'
    expect(() => loadAllowlist(allowlistFile(root, JSON.stringify([{ reason: 'r', guide }])), root)).toThrow(/non-empty file/)
    expect(() => loadAllowlist(allowlistFile(root, JSON.stringify([{ file: 'p', guide }])), root)).toThrow(/needs a reason/)
    expect(() => loadAllowlist(allowlistFile(root, JSON.stringify([{ file: 'p', reason: 'r' }])), root)).toThrow(/needs a guide/)
  })
  it('rejects a non-array allowlist', () => {
    const root = rootWithGuide()
    expect(() => loadAllowlist(allowlistFile(root, '{"file":"p"}'), root)).toThrow(/must be a JSON array/)
  })
})

describe('partitionRegressions', () => {
  const drop = { file: 'pkg/lib/types/index.d.ts', kind: 'file' as const, symbol: 'pkg/lib/types/index.d.ts' }
  const other = { file: 'other/lib/types/index.d.ts', kind: 'name' as const, symbol: 'gone' }
  it('allows a listed file drop and keeps an unlisted drop failing', () => {
    const { allowed, remaining } = partitionRegressions([drop, other], [{ file: drop.file, reason: 'r', guide: 'g' }])
    expect(allowed).toEqual([drop])
    expect(remaining).toEqual([other])
  })
  it('with an empty allowlist every drop remains failing (original behavior)', () => {
    const { allowed, remaining } = partitionRegressions([drop, other], [])
    expect(allowed).toEqual([])
    expect(remaining).toEqual([drop, other])
  })
})
