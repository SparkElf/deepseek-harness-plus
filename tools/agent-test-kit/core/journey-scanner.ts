import { existsSync, globSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import ts from 'typescript'
import { isJourneyTier, VALID_JOURNEY_TIERS } from './types.ts'
import type { JourneyTier } from './types.ts'

export { isJourneyTier, VALID_JOURNEY_TIERS }

export interface JourneyImportInfo {
  readonly specifier: string
  readonly line: number
  readonly column: number
  /** True for `import type` declarations, which erase at runtime. */
  readonly typeOnly?: boolean | undefined
}

export interface DefineJourneyCallInfo {
  readonly id?: string | undefined
  readonly domain?: string | undefined
  readonly title?: string | undefined
  readonly tier?: JourneyTier | undefined
  readonly rawTier?: string | undefined
  readonly mutatesState?: boolean | undefined
  readonly nonMutationReason?: string | undefined
  readonly hasPersistenceCheck: boolean
  readonly persistenceMode?: string | undefined
  readonly line: number
  readonly column: number
}

export interface WaitForTimeoutCallInfo {
  readonly ms?: number | undefined
  readonly line: number
  readonly column: number
}

export interface HardcodedLiteralInfo {
  readonly kind: 'localhost-url' | 'root-path'
  readonly text: string
  readonly line: number
  readonly column: number
}

export interface ScannedJourneyFile {
  readonly filePath: string
  readonly relativePath: string
  readonly sourceText: string
  readonly sourceFile: ts.SourceFile
  readonly imports: readonly JourneyImportInfo[]
  readonly journeys: readonly DefineJourneyCallInfo[]
  readonly waitForTimeouts: readonly WaitForTimeoutCallInfo[]
  readonly hardcodedLiterals: readonly HardcodedLiteralInfo[]
}

export function normalizePosix(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//, '')
}

function getLineAndCol(sourceFile: ts.SourceFile, pos: number): { line: number; column: number } {
  const lc = sourceFile.getLineAndCharacterOfPosition(pos)
  return { line: lc.line + 1, column: lc.character + 1 }
}

function getPropertyKeyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text
  }
  return undefined
}

function extractStaticString(node: ts.Expression): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text
  }
  return undefined
}

function extractStaticBoolean(node: ts.Expression): boolean | undefined {
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false
  return undefined
}

function parseObjectLiteralProperties(
  obj: ts.ObjectLiteralExpression,
): Map<string, ts.Expression> {
  const map = new Map<string, ts.Expression>()
  for (const prop of obj.properties) {
    if (ts.isPropertyAssignment(prop)) {
      const key = getPropertyKeyName(prop.name)
      if (key !== undefined) map.set(key, prop.initializer)
    } else if (ts.isShorthandPropertyAssignment(prop)) {
      map.set(prop.name.text, prop.name)
    } else if (ts.isMethodDeclaration(prop)) {
      const key = getPropertyKeyName(prop.name)
      if (key !== undefined) {
        map.set(key, prop as unknown as ts.Expression)
      }
    }
  }
  return map
}

function extractDefineJourneyInfo(
  call: ts.CallExpression,
  sourceFile: ts.SourceFile,
): DefineJourneyCallInfo | undefined {
  const firstArg = call.arguments[0]
  const pos = getLineAndCol(sourceFile, call.getStart(sourceFile))
  if (!firstArg || !ts.isObjectLiteralExpression(firstArg)) {
    return {
      hasPersistenceCheck: false,
      line: pos.line,
      column: pos.column,
    }
  }

  const props = parseObjectLiteralProperties(firstArg)
  const idExpr = props.get('id')
  const domainExpr = props.get('domain')
  const titleExpr = props.get('title')
  const tierExpr = props.get('tier')
  const mutatesExpr = props.get('mutatesState')
  const reasonExpr = props.get('nonMutationReason')
  const persistenceExpr = props.get('persistenceCheck')

  const id = idExpr ? extractStaticString(idExpr) : undefined
  const domain = domainExpr ? extractStaticString(domainExpr) : undefined
  const title = titleExpr ? extractStaticString(titleExpr) : undefined
  const rawTier = tierExpr ? extractStaticString(tierExpr) : undefined
  const tier: JourneyTier | undefined = isJourneyTier(rawTier) ? rawTier : undefined
  const mutatesState = mutatesExpr ? extractStaticBoolean(mutatesExpr) : undefined
  const nonMutationReason = reasonExpr ? extractStaticString(reasonExpr) : undefined

  let hasPersistenceCheck = false
  let persistenceMode: string | undefined
  if (persistenceExpr) {
    if (
      persistenceExpr.kind === ts.SyntaxKind.UndefinedKeyword
      || persistenceExpr.kind === ts.SyntaxKind.NullKeyword
    ) {
      hasPersistenceCheck = false
    } else if (ts.isObjectLiteralExpression(persistenceExpr)) {
      hasPersistenceCheck = true
      const pProps = parseObjectLiteralProperties(persistenceExpr)
      const modeExpr = pProps.get('mode')
      persistenceMode = modeExpr ? extractStaticString(modeExpr) : undefined
    } else {
      hasPersistenceCheck = true
    }
  }

  return {
    ...(id !== undefined ? { id } : {}),
    ...(domain !== undefined ? { domain } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(tier !== undefined ? { tier } : {}),
    ...(rawTier !== undefined ? { rawTier } : {}),
    ...(mutatesState !== undefined ? { mutatesState } : {}),
    ...(nonMutationReason !== undefined ? { nonMutationReason } : {}),
    hasPersistenceCheck,
    ...(persistenceMode !== undefined ? { persistenceMode } : {}),
    line: pos.line,
    column: pos.column,
  }
}

const LOCALHOST_PORT_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+/i
const ROOT_PATH_RE = /(?:^|[\s"'`(=:])\/root\/[a-zA-Z0-9._-]/

export function inspectTypeScriptFile(
  filePath: string,
  projectRoot: string,
): ScannedJourneyFile {
  const sourceText = readFileSync(filePath, 'utf8')
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.ES2024, true)
  const relativePath = normalizePosix(relative(projectRoot, filePath))

  const imports: JourneyImportInfo[] = []
  const journeys: DefineJourneyCallInfo[] = []
  const waitForTimeouts: WaitForTimeoutCallInfo[] = []
  const hardcodedLiterals: HardcodedLiteralInfo[] = []

  const checkLiteral = (text: string, node: ts.Node): void => {
    if (LOCALHOST_PORT_RE.test(text)) {
      const lc = getLineAndCol(sourceFile, node.getStart(sourceFile))
      hardcodedLiterals.push({ kind: 'localhost-url', text, ...lc })
    }
    if (ROOT_PATH_RE.test(text)) {
      const lc = getLineAndCol(sourceFile, node.getStart(sourceFile))
      hardcodedLiterals.push({ kind: 'root-path', text, ...lc })
    }
  }

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const lc = getLineAndCol(sourceFile, node.moduleSpecifier.getStart(sourceFile))
      const typeOnly = node.importClause?.isTypeOnly === true
      imports.push({ specifier: node.moduleSpecifier.text, ...lc, ...(typeOnly ? { typeOnly } : {}) })
    } else if (
      ts.isExportDeclaration(node)
      && node.moduleSpecifier
      && ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const lc = getLineAndCol(sourceFile, node.moduleSpecifier.getStart(sourceFile))
      imports.push({ specifier: node.moduleSpecifier.text, ...lc })
    } else if (
      ts.isImportEqualsDeclaration(node)
      && ts.isExternalModuleReference(node.moduleReference)
      && ts.isStringLiteral(node.moduleReference.expression)
    ) {
      const lc = getLineAndCol(sourceFile, node.moduleReference.expression.getStart(sourceFile))
      imports.push({ specifier: node.moduleReference.expression.text, ...lc })
    } else if (
      ts.isImportTypeNode(node)
      && ts.isLiteralTypeNode(node.argument)
      && ts.isStringLiteral(node.argument.literal)
    ) {
      const lc = getLineAndCol(sourceFile, node.argument.literal.getStart(sourceFile))
      imports.push({ specifier: node.argument.literal.text, ...lc })
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression
      const arg0 = node.arguments[0]
      if (
        (callee.kind === ts.SyntaxKind.ImportKeyword
          || (ts.isIdentifier(callee) && callee.text === 'require'))
        && arg0
        && ts.isStringLiteral(arg0)
      ) {
        const lc = getLineAndCol(sourceFile, arg0.getStart(sourceFile))
        imports.push({ specifier: arg0.text, ...lc })
      }
      if (ts.isIdentifier(callee) && callee.text === 'defineJourney') {
        const info = extractDefineJourneyInfo(node, sourceFile)
        if (info) journeys.push(info)
      } else if (ts.isPropertyAccessExpression(callee) && callee.name.text === 'defineJourney') {
        const info = extractDefineJourneyInfo(node, sourceFile)
        if (info) journeys.push(info)
      }

      const isWaitForTimeout =
        (ts.isPropertyAccessExpression(callee) && callee.name.text === 'waitForTimeout')
        || (ts.isIdentifier(callee) && callee.text === 'waitForTimeout')
      if (isWaitForTimeout) {
        const lc = getLineAndCol(sourceFile, node.getStart(sourceFile))
        const arg0 = node.arguments[0]
        const ms = arg0 && ts.isNumericLiteral(arg0) ? Number(arg0.text) : undefined
        waitForTimeouts.push({ ...(ms !== undefined ? { ms } : {}), ...lc })
      }
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (!ts.isImportDeclaration(node.parent)) {
        checkLiteral(node.text, node)
      }
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      checkLiteral(node.text, node)
    }

    ts.forEachChild(node, visit)
  }

  visit(sourceFile)

  return {
    filePath,
    relativePath,
    sourceText,
    sourceFile,
    imports,
    journeys,
    waitForTimeouts,
    hardcodedLiterals,
  }
}

export function listJourneyFiles(projectRoot: string, journeysDir: string): string[] {
  const absDir = resolve(projectRoot, journeysDir)
  if (!existsSync(absDir)) return []
  const matches = globSync('**/*.journey.ts', { cwd: absDir })
  return matches.map((m) => resolve(absDir, m)).sort()
}

export function scanAllJourneys(projectRoot: string, journeysDir: string): ScannedJourneyFile[] {
  return listJourneyFiles(projectRoot, journeysDir).map((filePath) =>
    inspectTypeScriptFile(filePath, projectRoot),
  )
}
