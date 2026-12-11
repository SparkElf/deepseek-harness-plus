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
  main,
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
})
