/**
 * Compare two emitted public-declaration trees for API compatibility.
 *
 * The declarations CI job emits each pull request side's package `.d.ts` with the
 * repository's bundle-free contract compilation, then this command inventories the
 * exported symbols of every declaration file and fails when the after side drops a
 * public export the before side carried. Additive exports pass; a removed file or a
 * removed exported name is a regression. The command only reads the two trees, so it
 * runs from the head checkout against artifacts downloaded for both sides.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'

/** One declaration file's exported public names, sorted for a stable inventory. */
interface FileInventory {
  /** Exported symbol names declared or re-exported by name in this file. */
  readonly names: readonly string[]
  /** Module specifiers of `export * from` re-exports, sorted. */
  readonly stars: readonly string[]
}

/** A side's complete inventory keyed by repository-relative declaration path. */
export type DeclarationInventory = ReadonlyMap<string, FileInventory>

/**
 * Collect every identifier bound by an exported variable declaration's name.
 * A compiler may emit `export declare const { a, b }` as one destructured
 * declaration (tsrs) or as separate `export declare const a` / `b` declarations
 * (typescript6); both carry the same public names, so the inventory reads through
 * object and array binding patterns instead of only plain identifiers.
 * @param name - the declaration's binding name.
 * @param into - the set receiving each bound public identifier.
 */
function bindingNames(name: ts.BindingName, into: Set<string>): void {
  if (ts.isIdentifier(name)) {
    into.add(name.text)
    return
  }
  if (ts.isObjectBindingPattern(name)) {
    for (const element of name.elements) bindingNames(element.name, into)
    return
  }
  for (const element of name.elements) {
    if (!ts.isOmittedExpression(element)) bindingNames(element.name, into)
  }
}

/**
 * Collect the exported public names of one declaration source file.
 * @param content - the `.d.ts` text.
 * @param path - repository-relative path used only for diagnostics.
 * @returns the named exports and `export *` module specifiers.
 */
export function declarationExports(content: string, path: string): FileInventory {
  const source = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const names = new Set<string>()
  const stars = new Set<string>()
  for (const statement of source.statements) {
    const exported = ts.canHaveModifiers(statement)
      && (ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword) ?? false)
    if (ts.isExportDeclaration(statement)) {
      if (statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
        if (statement.exportClause === undefined) stars.add(statement.moduleSpecifier.text)
        else if (ts.isNamedExports(statement.exportClause)) {
          for (const element of statement.exportClause.elements) names.add(element.name.text)
        }
      }
      continue
    }
    if (!exported) continue
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        bindingNames(declaration.name, names)
      }
    } else if (
      ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)
      || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
      || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)
    ) {
      if (statement.name !== undefined && ts.isIdentifier(statement.name)) names.add(statement.name.text)
    }
  }
  return { names: [...names].sort(), stars: [...stars].sort() }
}

/**
 * Walk one emitted tree and inventory every `.d.ts` it holds.
 * @param root - directory holding the downloaded declaration tree.
 * @returns the inventory keyed by path relative to `root`.
 * @throws when the root is absent or holds no declaration file, so an empty emission fails loud.
 */
export function inventoryDeclarations(root: string): DeclarationInventory {
  const absolute = resolve(root)
  if (!statSync(absolute).isDirectory()) throw new Error(`compare-declarations: ${root} is not a directory`)
  const inventory = new Map<string, FileInventory>()
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const child = join(directory, entry.name)
      if (entry.isDirectory()) walk(child)
      else if (entry.isFile() && entry.name.endsWith('.d.ts')) {
        const key = relative(absolute, child).split('\\').join('/')
        inventory.set(key, declarationExports(readFileSync(child, 'utf8'), key))
      }
    }
  }
  walk(absolute)
  if (inventory.size === 0) throw new Error(`compare-declarations: ${root} holds no .d.ts; emission produced nothing`)
  return inventory
}

/** A public export the after side dropped relative to the before side. */
export interface DeclarationRegression {
  readonly file: string
  readonly kind: 'file' | 'name' | 'star'
  readonly symbol: string
}

/**
 * Diff two inventories and return every dropped public export.
 * @param before - the base side inventory.
 * @param after - the head side inventory.
 * @returns regressions in stable order; an empty list means the after side is compatible.
 */
export function diffDeclarations(before: DeclarationInventory, after: DeclarationInventory): DeclarationRegression[] {
  const regressions: DeclarationRegression[] = []
  for (const [file, entry] of [...before].sort(([left], [right]) => left.localeCompare(right))) {
    const counterpart = after.get(file)
    if (counterpart === undefined) {
      regressions.push({ file, kind: 'file', symbol: file })
      continue
    }
    const afterNames = new Set(counterpart.names)
    for (const name of entry.names) {
      if (!afterNames.has(name)) regressions.push({ file, kind: 'name', symbol: name })
    }
    const afterStars = new Set(counterpart.stars)
    for (const star of entry.stars) {
      if (!afterStars.has(star)) regressions.push({ file, kind: 'star', symbol: star })
    }
  }
  return regressions
}

/**
 * Run the command line: inventory both trees, report regressions, fail on any drop.
 * @param args - the before and after tree directories.
 * @returns the process exit status.
 */
export function main(args: readonly string[]): number {
  const [beforeDir, afterDir] = args
  if (args.length !== 2 || beforeDir === undefined || afterDir === undefined) {
    console.error('compare-declarations: usage: tsx scripts/compare-declarations.ts <before-dir> <after-dir>')
    return 2
  }
  let before: DeclarationInventory
  let after: DeclarationInventory
  try {
    before = inventoryDeclarations(beforeDir)
    after = inventoryDeclarations(afterDir)
  } catch (error) {
    console.error(`compare-declarations: ${error instanceof Error ? error.message : String(error)}`)
    return 2
  }
  const regressions = diffDeclarations(before, after)
  console.log(`compare-declarations: before ${String(before.size)} file(s), after ${String(after.size)} file(s).`)
  if (regressions.length === 0) {
    console.log('compare-declarations: no public declaration regression.')
    return 0
  }
  console.error(`compare-declarations: ${String(regressions.length)} public declaration regression(s):`)
  for (const regression of regressions) {
    console.error(`  ${regression.file}: dropped ${regression.kind} ${regression.symbol}`)
  }
  return 1
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2))
