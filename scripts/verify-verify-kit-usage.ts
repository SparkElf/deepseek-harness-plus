/** Reject new ad-hoc login/boot acceptance code outside the shared verify kit, retiring the recorded legacy inventory. */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import {
  countInventory,
  listInventorySources,
  runInventoryGate,
  syntaxFingerprint,
  verifyInventory,
  type InventoryBaseline,
  type InventoryGate,
} from './baseline-inventory.ts'

const root = resolve(import.meta.dirname, '..')

/** Existing ad-hoc acceptance finding counts, keyed by repository path and syntax fingerprint. */
export type VerifyKitUsageBaseline = InventoryBaseline

/** The rejected ad-hoc acceptance forms. */
export type AdHocForm = 'playwright-carrier' | 'browser-launch' | 'password-literal-fill' | 'token-url-goto'

/** One ad-hoc acceptance finding in the tests/ and scripts/ corpus. */
export interface AdHocAcceptance {
  /** Repository-relative path with forward slashes. */
  file: string
  /** One-based source line. */
  line: number
  /** Which rejected form matched. */
  form: AdHocForm
  /** SHA-256 of the finding's syntax tokens, excluding comments and whitespace. */
  fingerprint: string
}

const CARRIER_SPECIFIER = /^(@playwright\/test|playwright(-core)?)$/u
const LAUNCH_RECEIVERS = new Set(['chromium', 'firefox', 'webkit'])
const FILL_METHODS = new Set(['fill', 'type', 'pressSequentially'])

/**
 * Whether a repository path belongs to this gate's corpus: acceptance scripts under tests/ and scripts/,
 * excluding the kit itself, this gate and its spec, and the CI-only Playwright suites.
 * @param file - repository-relative path with forward slashes.
 * @returns true when the file is scanned.
 */
export function isKitUsageCorpus(file: string): boolean {
  if (!file.startsWith('tests/') && !file.startsWith('scripts/')) return false
  if (file.startsWith('scripts/deploy/verify-kit/')) return false
  if (file === 'scripts/verify-verify-kit-usage.ts' || file === 'scripts/verify-verify-kit-usage.spec.ts') return false
  if (file.startsWith('tests/plus-web/') || file.startsWith('tests/bot-scope-web/') || file.startsWith('tests/bot-self-profile-web/')) return false
  return true
}

/**
 * Find ad-hoc acceptance forms in one source file, syntax-aware so comments and strings do not match.
 * @param file - repository-relative source path; its extension selects TS or TSX parsing.
 * @param text - source contents.
 * @returns findings in AST traversal order.
 */
export function findAdHocAcceptance(file: string, text: string): AdHocAcceptance[] {
  const normalized = file.replaceAll('\\', '/')
  const source = ts.createSourceFile(normalized, text, ts.ScriptTarget.Latest, true)
  const findings: AdHocAcceptance[] = []
  const record = (node: ts.Node, form: AdHocForm): void => {
    findings.push({
      file: normalized,
      line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
      form,
      fingerprint: syntaxFingerprint(node, source),
    })
  }
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && CARRIER_SPECIFIER.test(node.moduleSpecifier.text)) {
      record(node, 'playwright-carrier')
    }
    if (ts.isCallExpression(node)) {
      const first = node.arguments[0]
      const specifier = first && ts.isStringLiteral(first) ? first.text : undefined
      if ((ts.isIdentifier(node.expression) && node.expression.text === 'require' || node.expression.kind === ts.SyntaxKind.ImportKeyword)
        && specifier !== undefined && CARRIER_SPECIFIER.test(specifier)) {
        record(node, 'playwright-carrier')
      }
      if (ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text
        const receiver = node.expression.expression.getText(source)
        if (method === 'launch' && LAUNCH_RECEIVERS.has(receiver)) record(node, 'browser-launch')
        if (FILL_METHODS.has(method) && first && ts.isStringLiteral(first) && first.text.length > 0 && /password|密码/iu.test(receiver)) {
          record(node, 'password-literal-fill')
        }
        if (method === 'goto' && first && first.getText(source).includes('token=')) record(node, 'token-url-goto')
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return findings
}

/**
 * Scan the acceptance corpus and guard against an empty or narrowed discovery.
 * @param repoRoot - repository root containing the Git index.
 * @returns every ad-hoc acceptance finding in the current working tree.
 * @throws when discovery omits tests/ or scripts/ source.
 */
export function scanAdHocAcceptance(repoRoot: string): AdHocAcceptance[] {
  const corpus = listInventorySources(repoRoot, 'verify-verify-kit-usage').filter(isKitUsageCorpus)
  if (!corpus.some(file => file.startsWith('tests/'))) throw new Error('verify-verify-kit-usage: source discovery omitted tests/')
  if (!corpus.some(file => file.startsWith('scripts/'))) throw new Error('verify-verify-kit-usage: source discovery omitted scripts/')
  return corpus.flatMap(file => findAdHocAcceptance(file, readFileSync(resolve(repoRoot, file), 'utf8')))
}

const gate: InventoryGate<AdHocAcceptance> = {
  name: 'verify-verify-kit-usage',
  baselinePath: 'scripts/verify-kit-usage.baseline.json',
  scan: scanAdHocAcceptance,
  rejection: 'new ad-hoc acceptance code is forbidden. Use scripts/deploy/verify-kit (fixtures/login/boot/shot/assert/flows) via run-ego.mjs; carrier URLs and ports stay parameters. Legacy inventory: scripts/deploy/verify-kit/MIGRATION.md.',
  describe: finding => `${finding.file}:${String(finding.line)} (${finding.form} ${finding.fingerprint})`,
  success: count => `verify-verify-kit-usage: no new ad-hoc acceptance code; ${String(count)} recorded legacy finding(s) remain.`,
}

/**
 * Count exact findings without granting a file-wide allowance.
 * @param findings - observed ad-hoc acceptance findings.
 * @returns path and fingerprint counts in stable order for comparison and pruning.
 */
export function countAdHocAcceptance(findings: readonly AdHocAcceptance[]): VerifyKitUsageBaseline {
  return countInventory(findings)
}

/**
 * Enforce the recorded legacy inventory, optionally deleting retired allowances.
 * @param repoRoot - repository root to scan.
 * @param prune - remove stale entries only after establishing that no new finding exists.
 * @returns the number of existing findings still present.
 * @throws for new findings, malformed inventories, or stale entries without pruning.
 */
export function verifyVerifyKitUsage(repoRoot: string, prune = false): number {
  return verifyInventory(gate, repoRoot, prune)
}

if (import.meta.filename === resolve(process.argv[1] ?? '')) {
  runInventoryGate(gate, root)
}
