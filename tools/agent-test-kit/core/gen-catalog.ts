import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'
import ts from 'typescript'
import { normalizePosix } from './journey-scanner.ts'
import type { TestKitConfig } from './types.ts'

export interface FlowCatalogEntry {
  readonly moduleName: string
  readonly filePath: string
  readonly functionName: string
  readonly isAsync: boolean
  readonly signature: string
  readonly description: string
  readonly testIds: readonly string[]
}

export interface CatalogGenerationResult {
  readonly catalogPath: string
  readonly content: string
  readonly entries: readonly FlowCatalogEntry[]
  readonly changed: boolean
}

function cleanJsDocSummary(node: ts.Node): string {
  const tagsAndComments = ts.getJSDocCommentsAndTags(node)
  for (const item of tagsAndComments) {
    if (ts.isJSDoc(item) && typeof item.comment === 'string') {
      const firstLine = item.comment
        .split(/\r?\n/u)
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ')
      if (firstLine) return firstLine
    }
    if (ts.isJSDoc(item) && Array.isArray(item.comment)) {
      const text = item.comment.map((part) => part.text).join('').trim()
      if (text) return text.replace(/\s+/g, ' ')
    }
  }

  const fullText = node.getSourceFile().getFullText()
  const ranges = ts.getLeadingCommentRanges(fullText, node.getFullStart())
  if (ranges && ranges.length > 0) {
    const raw = fullText.slice(ranges[ranges.length - 1]!.pos, ranges[ranges.length - 1]!.end)
    if (raw.startsWith('/**')) {
      const stripped = raw
        .replace(/^\/\*\*/, '')
        .replace(/\*\/$/, '')
        .split(/\r?\n/u)
        .map((line) => line.replace(/^\s*\*\s?/, '').trim())
        .filter((line) => line.length > 0 && !line.startsWith('@'))
        .join(' ')
      if (stripped) return stripped
    }
  }
  return ''
}

function formatParameters(params: ts.NodeArray<ts.ParameterDeclaration>, sourceFile: ts.SourceFile): string {
  const rendered = params.map((param) => {
    const name = param.name.getText(sourceFile)
    const optional = param.questionToken ? '?' : ''
    const typeText = param.type ? `: ${param.type.getText(sourceFile).replace(/\s+/g, ' ')}` : ''
    return `${name}${optional}${typeText}`
  })
  return `(${rendered.join(', ')})`
}

function extractTestIdHints(node: ts.Node): readonly string[] {
  const found = new Set<string>()
  const testIdAttrRe = /\[data-testid=["']([^"']+)["']\]|data-testid=["']([^"']+)["']/g

  const scanString = (text: string): void => {
    for (const match of text.matchAll(testIdAttrRe)) {
      const hit = match[1] ?? match[2]
      if (hit) found.add(hit)
    }
  }

  const visit = (child: ts.Node): void => {
    if (ts.isCallExpression(child)) {
      const callee = child.expression
      const isByTestId =
        (ts.isPropertyAccessExpression(callee) && callee.name.text === 'byTestId')
        || (ts.isIdentifier(callee) && callee.text === 'byTestId')
      if (isByTestId) {
        const arg0 = child.arguments[0]
        if (arg0 && (ts.isStringLiteral(arg0) || ts.isNoSubstitutionTemplateLiteral(arg0))) {
          found.add(arg0.text)
        }
      }
    } else if (ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child)) {
      scanString(child.text)
    } else if (ts.isTemplateHead(child) || ts.isTemplateMiddle(child) || ts.isTemplateTail(child)) {
      scanString(child.text)
    }
    ts.forEachChild(child, visit)
  }

  visit(node)
  return [...found].sort()
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false
  const modifiers = ts.getModifiers(node)
  return modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
}

function hasAsyncModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false
  const modifiers = ts.getModifiers(node)
  return modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword) ?? false
}

export function scanFlowFile(filePath: string, projectRoot: string): FlowCatalogEntry[] {
  const sourceText = readFileSync(filePath, 'utf8')
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2024, true)
  const relPath = normalizePosix(relative(projectRoot, filePath))
  const moduleName = basename(filePath).replace(/\.flow\.ts$/, '').replace(/\.ts$/, '')
  const entries: FlowCatalogEntry[] = []

  for (const stmt of sourceFile.statements) {
    if (ts.isFunctionDeclaration(stmt) && hasExportModifier(stmt) && stmt.name) {
      const isAsync = hasAsyncModifier(stmt)
      const sig = `${isAsync ? 'async ' : ''}${formatParameters(stmt.parameters, sourceFile)}`
      entries.push({
        moduleName,
        filePath: relPath,
        functionName: stmt.name.text,
        isAsync,
        signature: sig,
        description: cleanJsDocSummary(stmt) || '-',
        testIds: extractTestIdHints(stmt),
      })
      continue
    }

    if (ts.isVariableStatement(stmt) && hasExportModifier(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
        const init = decl.initializer
        if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
          const isAsync = hasAsyncModifier(init)
          const sig = `${isAsync ? 'async ' : ''}${formatParameters(init.parameters, sourceFile)}`
          const description = cleanJsDocSummary(stmt) || cleanJsDocSummary(decl) || '-'
          entries.push({
            moduleName,
            filePath: relPath,
            functionName: decl.name.text,
            isAsync,
            signature: sig,
            description,
            testIds: extractTestIdHints(init),
          })
        }
      }
    }
  }

  return entries
}

function escapeMarkdownCell(text: string): string {
  return text.replaceAll('|', '\\|').replace(/\r?\n/g, ' ').trim()
}

export function renderFlowsCatalogMarkdown(entries: readonly FlowCatalogEntry[]): string {
  const lines: string[] = [
    '<!-- AUTO-GENERATED by test-kit gen-catalog. Do not edit manually. -->',
    '# UI Flows Catalog',
    '',
    'Read this catalog before writing or editing journeys. Reuse existing functions in `tests/flows/*.flow.ts` and prefer `data-testid` selectors over raw click chains.',
    '',
  ]

  if (entries.length === 0) {
    lines.push('_No `*.flow.ts` functions found yet._', '')
    return lines.join('\n')
  }

  const byFile = new Map<string, FlowCatalogEntry[]>()
  for (const entry of entries) {
    const group = byFile.get(entry.filePath) ?? []
    group.push(entry)
    byFile.set(entry.filePath, group)
  }

  for (const [filePath, group] of [...byFile.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const moduleName = group[0]?.moduleName ?? basename(filePath)
    lines.push(`## ${moduleName} (\`${filePath}\`)`, '')
    lines.push('| Function | Signature | Description | `data-testid` hints |')
    lines.push('|---|---|---|---|')
    for (const item of group) {
      const hints = item.testIds.length > 0 ? item.testIds.map((id) => `\`${id}\``).join(', ') : '-'
      lines.push(
        `| \`${escapeMarkdownCell(item.functionName)}\` | \`${escapeMarkdownCell(item.signature)}\` | ${escapeMarkdownCell(item.description)} | ${hints} |`,
      )
    }
    lines.push('')
  }

  return lines.join('\n')
}

export function generateFlowsCatalog<TEnv = unknown>(
  config: Pick<TestKitConfig<TEnv>, 'projectRoot' | 'flowsDir' | 'catalogPath'>,
  options: {
    readonly projectRoot?: string | undefined
    readonly check?: boolean | undefined
  } = {},
): CatalogGenerationResult {
  const projectRoot = resolve(options.projectRoot ?? config.projectRoot ?? process.cwd())
  const flowsDir = resolve(projectRoot, config.flowsDir ?? 'tests/flows')
  const catalogPath = resolve(projectRoot, config.catalogPath ?? 'tests/FLOWS-CATALOG.md')

  const flowFiles = existsSync(flowsDir)
    ? globSync('**/*.flow.ts', { cwd: flowsDir }).map((f) => resolve(flowsDir, f)).sort()
    : []

  const entries = flowFiles.flatMap((file) => scanFlowFile(file, projectRoot))
  const content = renderFlowsCatalogMarkdown(entries)
  const existing = existsSync(catalogPath) ? readFileSync(catalogPath, 'utf8') : null
  const changed = existing !== content

  if (!options.check && changed) {
    mkdirSync(dirname(catalogPath), { recursive: true })
    writeFileSync(catalogPath, content, 'utf8')
  }

  return {
    catalogPath,
    content,
    entries,
    changed,
  }
}

export function describeCatalogDrift(result: CatalogGenerationResult): string {
  if (!existsSync(result.catalogPath)) {
    return `FLOWS-CATALOG.md is missing at ${result.catalogPath}. Run \`test-kit gen-catalog\` to generate it.`
  }
  const actual = readFileSync(result.catalogPath, 'utf8').split('\n')
  const expected = result.content.split('\n')
  const maxLines = Math.max(actual.length, expected.length)
  for (let i = 0; i < maxLines; i += 1) {
    if (actual[i] !== expected[i]) {
      return [
        `FLOWS-CATALOG.md is out of date at line ${String(i + 1)}:`,
        `  actual:   ${actual[i] ?? '<EOF>'}`,
        `  expected: ${expected[i] ?? '<EOF>'}`,
        `Run \`test-kit gen-catalog\` to update ${result.catalogPath}.`,
      ].join('\n')
    }
  }
  return `FLOWS-CATALOG.md is out of date. Run \`test-kit gen-catalog\` to update ${result.catalogPath}.`
}
