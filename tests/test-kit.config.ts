import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { defineTestKitConfig, type CustomAstRule, type CustomAstRuleContext } from '../tools/agent-test-kit/core/types.ts'
import { dshAdapter, type DshTestEnv } from './adapters/dsh.adapter.ts'

const DEFAULT_HOST = '127.0.0.1'
const DEFAULT_PORT = process.env.DSH_PORT?.trim() || process.env.VERIFY_PORT?.trim() || '3091'
const DEFAULT_BASE_URL = process.env.DSH_BASE_URL?.trim() || process.env.VERIFY_URL?.trim() || `http://${DEFAULT_HOST}:${DEFAULT_PORT}`
const DEFAULT_EVIDENCE_DIR = process.env.DSH_EVIDENCE_DIR?.trim() || join(homedir(), '.dsh', 'evidence', 'journeys')

const FORBIDDEN_PW_SPECIFIERS = /^(@playwright\/test|playwright(?:-core)?)(?:\/.*)?$/u
const TOKEN_PARAM_FRAGMENT = ['token', '='].join('')

function lineCol(sourceFile: { getLineAndCharacterOfPosition(pos: number): { line: number; character: number } }, pos: number): { line: number; column: number } {
  const lc = sourceFile.getLineAndCharacterOfPosition(pos)
  return { line: lc.line + 1, column: lc.character + 1 }
}

function unwrapExpression(ts: typeof import('typescript'), expr: import('typescript').Expression): import('typescript').Expression {
  let current = expr
  while (
    ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isSatisfiesExpression(current)
  ) {
    current = current.expression
  }
  return current
}

const dshLintRules: readonly CustomAstRule[] = [
  {
    id: 'dsh-no-playwright-import',
    description: 'Playwright is disabled; tests must never import Playwright directly or indirectly.',
    scope: 'all',
    severity: 'error',
    check(ctx: CustomAstRuleContext) {
      const violations: { file: string; line: number; column: number; message: string }[] = []
      const recordSpecifier = (node: import('typescript').Node, specifier: string): void => {
        if (!FORBIDDEN_PW_SPECIFIERS.test(specifier)) return
        const lc = lineCol(ctx.sourceFile, node.getStart(ctx.sourceFile))
        violations.push({
          file: ctx.relativePath,
          ...lc,
          message: `Forbidden Playwright import '${specifier}'; Playwright is disabled — use ego-browser via UiFlowSession instead.`,
        })
      }
      const visit = (node: import('typescript').Node): void => {
        if (ctx.ts.isImportDeclaration(node) && ctx.ts.isStringLiteral(node.moduleSpecifier)) {
          recordSpecifier(node.moduleSpecifier, node.moduleSpecifier.text)
        } else if (ctx.ts.isExportDeclaration(node) && node.moduleSpecifier && ctx.ts.isStringLiteral(node.moduleSpecifier)) {
          recordSpecifier(node.moduleSpecifier, node.moduleSpecifier.text)
        } else if (ctx.ts.isCallExpression(node)) {
          const firstArg = node.arguments[0]
          const isRequireOrDynamicImport =
            (ctx.ts.isIdentifier(node.expression) && node.expression.text === 'require')
            || node.expression.kind === ctx.ts.SyntaxKind.ImportKeyword
          if (isRequireOrDynamicImport && firstArg && ctx.ts.isStringLiteral(firstArg)) {
            recordSpecifier(firstArg, firstArg.text)
          }
        }
        ctx.ts.forEachChild(node, visit)
      }
      visit(ctx.sourceFile)
      return violations
    },
  },
  {
    id: 'dsh-enforce-ego-tier',
    description: "All journeys must use ego-lite lanes ('ci-ego' | 'real-carrier' | 'both'); legacy 'ego' and 'headless' tiers are rejected.",
    scope: 'journeys',
    severity: 'error',
    check(ctx: CustomAstRuleContext) {
      const violations: { file: string; line: number; column: number; message: string }[] = []
      const visit = (node: import('typescript').Node): void => {
        if (ctx.ts.isCallExpression(node)) {
          const callee = node.expression
          const isDefineJourney =
            (ctx.ts.isIdentifier(callee) && callee.text === 'defineJourney')
            || (ctx.ts.isPropertyAccessExpression(callee) && callee.name.text === 'defineJourney')
          const firstArg = node.arguments[0]
          if (isDefineJourney && firstArg && ctx.ts.isObjectLiteralExpression(firstArg)) {
            for (const prop of firstArg.properties) {
              if (!ctx.ts.isPropertyAssignment(prop)) continue
              const key =
                ctx.ts.isIdentifier(prop.name) || ctx.ts.isStringLiteral(prop.name)
                  ? prop.name.text
                  : undefined
              if (key !== 'tier') continue
              const valueExpr = unwrapExpression(ctx.ts, prop.initializer)
              if (ctx.ts.isStringLiteralLike(valueExpr) && (valueExpr.text === 'headless' || valueExpr.text === 'ego')) {
                const lc = lineCol(ctx.sourceFile, valueExpr.getStart(ctx.sourceFile))
                violations.push({
                  file: ctx.relativePath,
                  ...lc,
                  message: `Forbidden journey tier '${valueExpr.text}'; Playwright/headless is disabled — use 'ci-ego', 'real-carrier', or 'both'.`,
                })
              }
            }
          }
        }
        ctx.ts.forEachChild(node, visit)
      }
      visit(ctx.sourceFile)
      return violations
    },
  },
  {
    id: 'dsh-no-token-url-goto',
    description: 'Do not embed literal token query assignments inside goto() call expressions.',
    scope: 'all',
    severity: 'error',
    check(ctx: CustomAstRuleContext) {
      const violations: { file: string; line: number; column: number; message: string }[] = []
      const visit = (node: import('typescript').Node): void => {
        if (ctx.ts.isCallExpression(node)) {
          const callee = node.expression
          const isGoto =
            (ctx.ts.isPropertyAccessExpression(callee) && callee.name.text === 'goto')
            || (ctx.ts.isIdentifier(callee) && callee.text === 'goto')
          const firstArg = node.arguments[0]
          if (isGoto && firstArg && firstArg.getText(ctx.sourceFile).includes(TOKEN_PARAM_FRAGMENT)) {
            const lc = lineCol(ctx.sourceFile, firstArg.getStart(ctx.sourceFile))
            violations.push({
              file: ctx.relativePath,
              ...lc,
              message: 'Construct tokenized auth URLs via URL.searchParams.set() beforehand instead of passing literal token query expressions to goto().',
            })
          }
        }
        ctx.ts.forEachChild(node, visit)
      }
      visit(ctx.sourceFile)
      return violations
    },
  },
  {
    id: 'dsh-require-flow-jsdoc',
    description: 'Every exported flow helper in *.flow.ts must include a concise JSDoc summary for FLOWS-CATALOG.md.',
    scope: 'flows',
    severity: 'error',
    check(ctx: CustomAstRuleContext) {
      if (!ctx.relativePath.endsWith('.flow.ts')) return []
      const violations: { file: string; line: number; column: number; message: string }[] = []
      for (const stmt of ctx.sourceFile.statements) {
        const isExported =
          ctx.ts.canHaveModifiers(stmt)
          && (ctx.ts.getModifiers(stmt)?.some((mod) => mod.kind === ctx.ts.SyntaxKind.ExportKeyword) ?? false)
        if (!isExported) continue
        if (!ctx.ts.isFunctionDeclaration(stmt) && !ctx.ts.isVariableStatement(stmt)) continue
        const fullText = ctx.sourceFile.getFullText()
        const ranges = ctx.ts.getLeadingCommentRanges(fullText, stmt.getFullStart()) ?? []
        const hasJsDoc = ranges.some((range) => fullText.slice(range.pos, range.end).startsWith('/**'))
        if (!hasJsDoc) {
          const lc = lineCol(ctx.sourceFile, stmt.getStart(ctx.sourceFile))
          violations.push({
            file: ctx.relativePath,
            ...lc,
            message: 'Exported flow function must declare a single-sentence JSDoc comment for gen-catalog.',
          })
        }
      }
      return violations
    },
  },
  {
    id: 'dsh-no-hardcoded-secret',
    description: 'Disallow hardcoded secret tokens or API keys in governed test files.',
    scope: 'all',
    severity: 'error',
    pattern: /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|Bearer\s+[A-Za-z0-9._-]{20,})/u,
    message: 'Do not hardcode API keys or bearer tokens; inject credentials from DshTestEnv.',
  },
]

async function dshGitDiffProvider(options?: { readonly baseRef?: string | undefined }): Promise<readonly string[]> {
  const repoRoot = resolve(import.meta.dirname, '..')
  const baseRef = options?.baseRef?.trim() || process.env.TEST_KIT_BASE_REF?.trim() || 'HEAD'
  const raw = execFileSync(
    process.execPath,
    ['--import', 'tsx', resolve(repoRoot, 'scripts/change-scope.ts'), '--base', baseRef],
    {
      cwd: repoRoot,
      encoding: 'utf8',
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    },
  )
  const parsed = JSON.parse(raw) as {
    readonly paths?: {
      readonly committed?: readonly string[]
      readonly staged?: readonly string[]
      readonly unstaged?: readonly string[]
      readonly untracked?: readonly string[]
    }
  }
  const combined = new Set<string>([
    ...(parsed.paths?.committed ?? []),
    ...(parsed.paths?.staged ?? []),
    ...(parsed.paths?.unstaged ?? []),
    ...(parsed.paths?.untracked ?? []),
  ])
  return [...combined].sort()
}

const config = defineTestKitConfig<DshTestEnv>({
  baseUrl: DEFAULT_BASE_URL,
  evidenceDir: DEFAULT_EVIDENCE_DIR,
  testsDir: 'tests',
  flowsDir: 'tests/flows',
  journeysDir: 'tests/journeys',
  catalogPath: 'tests/FLOWS-CATALOG.md',
  impactDomainsPath: 'tests/impact-domains.yaml',
  sourceRoots: [
    'packages/*/*',
    'apps/*',
    'downstream/packages/*/*',
    'tests/flows',
    'tests/journeys',
    'tests/adapters',
    'tools/agent-test-kit',
  ],
  staticLeafPatterns: [
    'packages/util/**',
    'packages/typert/**',
    'packages/test-support/**',
    'packages/storage/**',
    'packages/spill/**',
    'packages/subprocess/**',
    'packages/shared-texture/**',
    'packages/identity/**',
    'packages/guard/**',
    'packages/telemetry/**',
    'packages/runtime-diagnostics/**',
    'packages/client/ui-primitives/**',
    'packages/client/ui-react/**',
    'packages/client/ui-renderer/**',
    'packages/client/ui-brand-official/**',
    'packages/client/locale/**',
    'packages/client/resources/**',
    'packages/plus/omitted/**',
    'vendor/**',
  ],
  unmappedExempt: [
    'packages/*/README*',
    'packages/*/AGENTS.md',
    'packages/*/tsdown*.ts',
    'downstream/packages/plugins/wechat-miniprogram',
  ],
  maxWaitForTimeoutMs: 1000,
  // Attributed third-party noise: the ego acceptance browser profile carries extensions whose
  // chrome.runtime messaging emits these Chrome artifacts during navigation ("message channel
  // closed before a response was received", "Could not establish connection. Receiving end does
  // not exist."). They originate outside the app under test; app pageerrors/console.errors still fail.
  allowedRuntimeErrorPatterns: [
    /message channel closed before a response was received/u,
    /Receiving end does not exist/u,
  ],
  enforceCarrier: 'ego',
  disablePlaywright: true,
  gitDiffProvider: dshGitDiffProvider,
  tiers: {
    unit: {
      command: process.execPath,
      args: ['tests/journeys/run-tier.mjs', 'unit'],
      description: 'vitest related --run {files}',
    },
    replay: {
      command: process.execPath,
      args: ['tests/journeys/run-tier.mjs', 'replay'],
      description: 'vitest run --config vitest.web.config.ts {replaySpecs} (keyless apps/web/tests/*.e2e.ts dsh-llm-replay snapshots only)',
    },
    journeys: {
      command: './scripts/deploy/serial-heavy.sh',
      args: ['--heavy', 'node', 'tests/journeys/run-ego-journey.mjs'],
      carrier: 'ego',
      description: 'ego-lite closed-loop via verify-kit (:3091 isolated target; local gate lane until a Windows self-hosted ego runner is registered)',
    },
  },
  lintRules: dshLintRules,
  adapter: dshAdapter,
})

export default config
