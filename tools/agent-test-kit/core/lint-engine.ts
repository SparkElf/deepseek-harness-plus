import { existsSync, globSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describeCatalogDrift, generateFlowsCatalog } from './gen-catalog.ts'
import {
  collectManifestJourneyIds,
  computeImpactPlan,
  loadImpactDomainsManifest,
} from './impact-router.ts'
import { inspectTypeScriptFile, normalizePosix, type ScannedJourneyFile } from './journey-scanner.ts'
import type { CustomAstRule, ImpactDomainsManifest, LintViolation, TestKitConfig } from './types.ts'

const PLAYWRIGHT_SPECIFIER_RE = /^(?:@playwright\/.*|playwright(?:\/.*)?|playwright-core(?:\/.*)?)$/
const PLAYWRIGHT_COMMAND_RE = /\bplaywright(?:-core)?\b/i

export interface LintProjectResult {
  readonly passed: boolean
  readonly violations: readonly LintViolation[]
  readonly checkedFiles: readonly string[]
}

function listTsFiles(projectRoot: string, dirPath: string): string[] {
  const absDir = resolve(projectRoot, dirPath)
  if (!existsSync(absDir)) return []
  return globSync('**/*.ts', { cwd: absDir }).map((f) => resolve(absDir, f)).sort()
}

function collectManifestTiers(manifest: ImpactDomainsManifest): string[] {
  const tiers = new Set<string>()
  for (const domain of Object.values(manifest.domains)) {
    for (const t of domain.tiers ?? []) tiers.add(t)
    if (domain.subtags) {
      for (const subtag of Object.values(domain.subtags)) {
        for (const t of subtag.tiers ?? []) tiers.add(t)
      }
    }
  }
  return [...tiers].sort()
}

function checkForbiddenPlaywrightImports(
  scanned: ScannedJourneyFile,
  ruleId: string,
  messageForSpecifier: (specifier: string) => string,
  violations: LintViolation[],
): void {
  for (const imp of scanned.imports) {
    if (PLAYWRIGHT_SPECIFIER_RE.test(imp.specifier)) {
      violations.push({
        ruleId,
        file: scanned.relativePath,
        line: imp.line,
        column: imp.column,
        message: messageForSpecifier(imp.specifier),
        severity: 'error',
      })
    }
  }
}

function lineColFromIndex(sourceText: string, index: number): { line: number; column: number } {
  const prefix = sourceText.slice(0, index)
  const lines = prefix.split('\n')
  const line = lines.length
  const column = (lines[lines.length - 1]?.length ?? 0) + 1
  return { line, column }
}

function runCustomRules(
  rules: readonly CustomAstRule[],
  scanned: ScannedJourneyFile,
  kind: 'journey' | 'flow' | 'other',
  violations: LintViolation[],
): void {
  for (const rule of rules) {
    const scope = rule.scope ?? 'all'
    if (scope === 'journeys' && kind !== 'journey') continue
    if (scope === 'flows' && kind !== 'flow') continue

    if (rule.pattern) {
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '') + 'g')
      for (const match of scanned.sourceText.matchAll(regex)) {
        const lc = lineColFromIndex(scanned.sourceText, match.index ?? 0)
        violations.push({
          ruleId: rule.id,
          file: scanned.relativePath,
          line: lc.line,
          column: lc.column,
          message: rule.message ?? rule.description,
          severity: rule.severity ?? 'error',
        })
      }
    }

    if (rule.check) {
      const found = rule.check({
        filePath: scanned.filePath,
        relativePath: scanned.relativePath,
        sourceText: scanned.sourceText,
        kind,
        sourceFile: scanned.sourceFile,
        ts,
      })
      for (const item of found) {
        violations.push({
          ruleId: rule.id,
          ...item,
          severity: item.severity ?? rule.severity ?? 'error',
        })
      }
    }
  }
}

export async function lintProject<TEnv = unknown>(
  config: TestKitConfig<TEnv>,
  options: { readonly projectRoot?: string | undefined } = {},
): Promise<LintProjectResult> {
  const projectRoot = resolve(options.projectRoot ?? config.projectRoot ?? process.cwd())
  const testsDir = config.testsDir ?? 'tests'
  const journeysDir = config.journeysDir ?? 'tests/journeys'
  const flowsDir = config.flowsDir ?? 'tests/flows'
  const adaptersDir = config.adaptersDir ?? join(testsDir, 'adapters')
  const maxWaitMs = config.maxWaitForTimeoutMs ?? 2000
  const disablePlaywright = config.disablePlaywright === true
  const enforceCarrier = config.enforceCarrier

  const journeyFiles = listTsFiles(projectRoot, journeysDir)
  const flowFiles = listTsFiles(projectRoot, flowsDir)
  const configCandidates = [
    resolve(projectRoot, testsDir, 'test-kit.config.ts'),
    resolve(projectRoot, 'test-kit.config.ts'),
  ].filter((candidate) => existsSync(candidate))
  const adapterCandidates = [...listTsFiles(projectRoot, adaptersDir), ...configCandidates]
  const seenFiles = new Set<string>([...journeyFiles, ...flowFiles].map((f) => resolve(f)))
  const adapterAndConfigFiles: string[] = []
  for (const candidate of adapterCandidates) {
    const abs = resolve(candidate)
    if (!seenFiles.has(abs)) {
      seenFiles.add(abs)
      adapterAndConfigFiles.push(abs)
    }
  }

  const checkedFiles: string[] = []
  const violations: LintViolation[] = []
  const discoveredJourneyIds = new Set<string>()

  // 1. AST checks on journeysDir
  for (const filePath of journeyFiles) {
    const scanned = inspectTypeScriptFile(filePath, projectRoot)
    checkedFiles.push(scanned.relativePath)

    checkForbiddenPlaywrightImports(
      scanned,
      'forbidden-playwright-import',
      (specifier) => `Playwright import '${specifier}' is forbidden; the framework's sole carrier is ego-lite.`,
      violations,
    )

    for (const j of scanned.journeys) {
      if (j.id) discoveredJourneyIds.add(j.id)
      if (j.rawTier !== undefined && j.tier === undefined) {
        violations.push({
          ruleId: 'journey-invalid-carrier-tier',
          file: scanned.relativePath,
          line: j.line,
          column: j.column,
          message: `Unknown journey tier '${j.rawTier}'; expected ci-ego | real-carrier | both.`,
          severity: 'error',
        })
      }
      if (j.mutatesState === false) {
        if (!j.nonMutationReason || j.nonMutationReason.trim().length < 8) {
          violations.push({
            ruleId: 'journey-missing-non-mutation-reason',
            file: scanned.relativePath,
            line: j.line,
            column: j.column,
            message: `defineJourney({ mutatesState: false }) must provide nonMutationReason (>= 8 chars).`,
            severity: 'error',
          })
        }
      } else if (!j.hasPersistenceCheck) {
        violations.push({
          ruleId: 'journey-missing-persistence-check',
          file: scanned.relativePath,
          line: j.line,
          column: j.column,
          message: `defineJourney() must declare persistenceCheck unless mutatesState: false is explicitly set with nonMutationReason.`,
          severity: 'error',
        })
      }
    }

    if (!config.allowHardcodedUrls) {
      for (const lit of scanned.hardcodedLiterals) {
        violations.push({
          ruleId: lit.kind === 'localhost-url' ? 'no-hardcoded-localhost' : 'no-hardcoded-root-path',
          file: scanned.relativePath,
          line: lit.line,
          column: lit.column,
          message:
            lit.kind === 'localhost-url'
              ? `Hardcoded local URL '${lit.text}' is forbidden in journeys; use baseUrl via adapter/session.`
              : `Hardcoded '/root/' path '${lit.text}' is forbidden in journeys.`,
          severity: 'error',
        })
      }
    }

    for (const waitCall of scanned.waitForTimeouts) {
      if (waitCall.ms === undefined && maxWaitMs === 0) {
        violations.push({
          ruleId: 'no-excessive-wait-for-timeout',
          file: scanned.relativePath,
          line: waitCall.line,
          column: waitCall.column,
          message: `waitForTimeout() is disallowed when maxWaitForTimeoutMs is 0; wait on semantic DOM readiness.`,
          severity: 'error',
        })
      } else if (waitCall.ms !== undefined && waitCall.ms > maxWaitMs) {
        violations.push({
          ruleId: 'no-excessive-wait-for-timeout',
          file: scanned.relativePath,
          line: waitCall.line,
          column: waitCall.column,
          message: `waitForTimeout(${String(waitCall.ms)}) exceeds maxWaitForTimeoutMs (${String(maxWaitMs)}). Wait on semantic readiness instead.`,
          severity: 'error',
        })
      }
    }

    if (config.lintRules && config.lintRules.length > 0) {
      runCustomRules(config.lintRules, scanned, 'journey', violations)
    }
  }

  // 2. AST checks on flowsDir
  for (const filePath of flowFiles) {
    const scanned = inspectTypeScriptFile(filePath, projectRoot)
    checkedFiles.push(scanned.relativePath)

    checkForbiddenPlaywrightImports(
      scanned,
      'forbidden-playwright-import',
      (specifier) => `Playwright import '${specifier}' is forbidden in flows; the framework's sole carrier is ego-lite.`,
      violations,
    )

    if (!config.allowHardcodedUrls) {
      for (const lit of scanned.hardcodedLiterals) {
        violations.push({
          ruleId: lit.kind === 'localhost-url' ? 'no-hardcoded-localhost' : 'no-hardcoded-root-path',
          file: scanned.relativePath,
          line: lit.line,
          column: lit.column,
          message:
            lit.kind === 'localhost-url'
              ? `Hardcoded local URL '${lit.text}' is forbidden in flows; resolve relative to session baseUrl.`
              : `Hardcoded '/root/' path '${lit.text}' is forbidden in flows.`,
          severity: 'error',
        })
      }
    }

    for (const waitCall of scanned.waitForTimeouts) {
      if (waitCall.ms !== undefined && waitCall.ms > maxWaitMs) {
        violations.push({
          ruleId: 'no-excessive-wait-for-timeout',
          file: scanned.relativePath,
          line: waitCall.line,
          column: waitCall.column,
          message: `waitForTimeout(${String(waitCall.ms)}) exceeds maxWaitForTimeoutMs (${String(maxWaitMs)}). Wait on semantic readiness instead.`,
          severity: 'error',
        })
      }
    }

    if (config.lintRules && config.lintRules.length > 0) {
      runCustomRules(config.lintRules, scanned, 'flow', violations)
    }
  }

  // 2b. AST checks on adaptersDir and config TS files
  for (const filePath of adapterAndConfigFiles) {
    const scanned = inspectTypeScriptFile(filePath, projectRoot)
    checkedFiles.push(scanned.relativePath)

    checkForbiddenPlaywrightImports(
      scanned,
      'forbidden-playwright-import',
      (specifier) => `Playwright import '${specifier}' is forbidden in adapters/config; the framework's sole carrier is ego-lite.`,
      violations,
    )

    if (config.lintRules && config.lintRules.length > 0) {
      runCustomRules(config.lintRules, scanned, 'other', violations)
    }
  }

  // 2c. Validate config.tiers against disablePlaywright and enforceCarrier
  const configFileRel = existsSync(resolve(projectRoot, testsDir, 'test-kit.config.ts'))
    ? normalizePosix(join(testsDir, 'test-kit.config.ts'))
    : existsSync(resolve(projectRoot, 'test-kit.config.ts'))
      ? 'test-kit.config.ts'
      : normalizePosix(join(testsDir, 'test-kit.config.ts'))

  for (const [tierName, runner] of Object.entries(config.tiers)) {
    const invokesPlaywright = PLAYWRIGHT_COMMAND_RE.test(
      [runner.command, ...(runner.args ?? [])].join(' '),
    )
    if (disablePlaywright && (tierName === 'headless' || invokesPlaywright)) {
      violations.push({
        ruleId: 'tier-disabled-playwright',
        file: configFileRel,
        message: `Configured tier '${tierName}' references Playwright/headless execution, which is disabled when disablePlaywright is true.`,
        severity: 'error',
      })
    } else if (
      enforceCarrier !== undefined
      && runner.carrier !== undefined
      && runner.carrier !== enforceCarrier
    ) {
      violations.push({
        ruleId: 'tier-forbidden-carrier',
        file: configFileRel,
        message: `Configured tier '${tierName}' (carrier=${runner.carrier ?? 'unset'}) conflicts with enforceCarrier='${enforceCarrier}'.`,
        severity: 'error',
      })
    }
  }

  // 3. FLOWS-CATALOG.md freshness check
  const catalogRes = generateFlowsCatalog(config, { projectRoot, check: true })
  if (catalogRes.changed) {
    violations.push({
      ruleId: 'flows-catalog-stale',
      file: config.catalogPath ?? 'tests/FLOWS-CATALOG.md',
      message: describeCatalogDrift(catalogRes),
      severity: 'error',
    })
  }

  // 4. impact-domains.yaml anti-drift and completeness checks
  const impactRel = config.impactDomainsPath ?? 'tests/impact-domains.yaml'
  try {
    const manifest = loadImpactDomainsManifest(projectRoot, impactRel)
    const plan = await computeImpactPlan(config, {
      projectRoot,
      manifest,
      changedFiles: [],
    })

    for (const mod of plan.unmappedModules) {
      violations.push({
        ruleId: 'impact-unmapped-module',
        file: impactRel,
        message: `Governed module '${mod}' is not mapped to any domain, staticLeafPatterns, or unmappedExempt.`,
        severity: 'error',
      })
    }

    for (const journeyId of plan.unmappedJourneys) {
      violations.push({
        ruleId: 'impact-unmapped-journey',
        file: impactRel,
        message: `Journey '${journeyId}' exists in ${journeysDir} but is not mapped in ${impactRel}.`,
        severity: 'error',
      })
    }

    const declaredJourneyIds = collectManifestJourneyIds(manifest)
    for (const declaredId of [...declaredJourneyIds].sort()) {
      if (!discoveredJourneyIds.has(declaredId)) {
        violations.push({
          ruleId: 'impact-unknown-journey',
          file: impactRel,
          message: `Journey ID '${declaredId}' is declared in ${impactRel} but no matching defineJourney() was found in ${journeysDir}.`,
          severity: 'error',
        })
      }
    }

    const configuredTierNames = Object.keys(config.tiers)
    for (const manifestTier of collectManifestTiers(manifest)) {
      if ((disablePlaywright || enforceCarrier === 'ego') && manifestTier === 'headless') {
        violations.push({
          ruleId: 'impact-disabled-tier',
          file: impactRel,
          message: `Impact manifest references disabled tier 'headless' when ${disablePlaywright ? 'disablePlaywright is true' : "enforceCarrier is 'ego'"}.`,
          severity: 'error',
        })
      } else if (configuredTierNames.length > 0 && !(manifestTier in config.tiers)) {
        violations.push({
          ruleId: 'impact-unknown-tier',
          file: impactRel,
          message: `Impact manifest references unknown tier '${manifestTier}' not defined in config.tiers.`,
          severity: 'error',
        })
      }
    }
  } catch (error) {
    violations.push({
      ruleId: 'impact-manifest-invalid',
      file: impactRel,
      message: error instanceof Error ? error.message : String(error),
      severity: 'error',
    })
  }

  const hasErrors = violations.some((v) => (v.severity ?? 'error') === 'error')
  return {
    passed: !hasErrors,
    violations,
    checkedFiles,
  }
}

export function formatLintResult(result: LintProjectResult): string {
  if (result.violations.length === 0) {
    return `test-kit lint: PASSED (${String(result.checkedFiles.length)} file(s) checked, 0 violations)`
  }
  const lines = result.violations.map((v) => {
    const loc = v.line !== undefined ? `:${String(v.line)}${v.column !== undefined ? `:${String(v.column)}` : ''}` : ''
    return `[${(v.severity ?? 'error').toUpperCase()}] ${v.ruleId} (${v.file}${loc}): ${v.message}`
  })
  if (result.passed) {
    lines.push(
      `test-kit lint: PASSED (${String(result.checkedFiles.length)} file(s) checked, ${String(result.violations.length)} warning(s))`,
    )
  } else {
    lines.push(`test-kit lint: FAILED (${String(result.violations.length)} violation(s))`)
  }
  return lines.join('\n')
}
