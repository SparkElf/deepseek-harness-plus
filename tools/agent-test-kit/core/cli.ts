import { existsSync, realpathSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describeCatalogDrift, generateFlowsCatalog } from './gen-catalog.ts'
import {
  computeImpactPlan,
  executeImpactPlan,
  formatImpactPlanSummary,
} from './impact-router.ts'
import { initProject } from './init.ts'
import { formatLintResult, lintProject } from './lint-engine.ts'
import { createNewJourney } from './new-journey.ts'
import type { JourneyTier, TestKitConfig } from './types.ts'

export interface CliIo {
  readonly cwd?: string | undefined
  readonly stdout?: ((text: string) => void) | undefined
  readonly stderr?: ((text: string) => void) | undefined
}

interface ParsedCliArgs {
  readonly flags: Map<string, string | boolean>
  readonly positionals: string[]
}

const VALUE_FLAGS = new Set([
  'config',
  'dir',
  'base-url',
  'evidence-dir',
  'domain',
  'id',
  'tier',
  'title',
  'mutates',
  'non-mutation-reason',
  'base',
  'changed',
])

function parseCliArgs(args: readonly string[]): ParsedCliArgs {
  const flags = new Map<string, string | boolean>()
  const positionals: string[] = []

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i]!
    if (token === '--') {
      positionals.push(...args.slice(i + 1))
      break
    }
    if (token.startsWith('--')) {
      const eqIdx = token.indexOf('=')
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx)
        const val = token.slice(eqIdx + 1)
        flags.set(key, val)
      } else {
        const key = token.slice(2)
        if (VALUE_FLAGS.has(key)) {
          const next = args[i + 1]
          if (next === undefined || next.startsWith('-')) {
            throw new Error(`Missing value for flag --${key}`)
          }
          flags.set(key, next)
          i += 1
        } else {
          flags.set(key, true)
        }
      }
      continue
    }
    if (token === '-h') {
      flags.set('help', true)
      continue
    }
    if (token.startsWith('-')) {
      throw new Error(`Unknown flag '${token}'`)
    }
    positionals.push(token)
  }

  return { flags, positionals }
}

function getStringFlag(flags: Map<string, string | boolean>, name: string): string | undefined {
  const val = flags.get(name)
  return typeof val === 'string' ? val : undefined
}

function getBooleanFlag(flags: Map<string, string | boolean>, name: string): boolean {
  return flags.get(name) === true
}

function inferProjectRootFromConfigPath(absConfigPath: string): string {
  const parent = dirname(absConfigPath)
  if (basename(parent) === 'tests') {
    return dirname(parent)
  }
  return parent
}

function unwrapTestKitConfig(mod: unknown): TestKitConfig | undefined {
  let current: unknown = mod
  for (let depth = 0; depth < 3; depth += 1) {
    if (!current || typeof current !== 'object') return undefined
    const record = current as { adapter?: unknown; default?: unknown; config?: unknown }
    if (record.adapter && typeof record.adapter === 'object') {
      return current as TestKitConfig
    }
    if (record.default !== undefined) {
      current = record.default
      continue
    }
    if (record.config !== undefined) {
      current = record.config
      continue
    }
    return undefined
  }
  return undefined
}

export async function loadTestKitConfig(
  cwd: string,
  explicitConfigPath?: string,
): Promise<{ config: TestKitConfig; configPath: string; projectRoot: string }> {
  const candidates = explicitConfigPath
    ? [resolve(cwd, explicitConfigPath)]
    : [resolve(cwd, 'tests/test-kit.config.ts'), resolve(cwd, 'test-kit.config.ts')]

  const resolvedPath = candidates.find((candidate) => existsSync(candidate))
  if (!resolvedPath) {
    throw new Error(
      `TestKit config not found (checked: ${candidates.join(', ')}). Run \`test-kit init\` or pass --config <path>.`,
    )
  }

  const imported: unknown = await import(pathToFileURL(resolvedPath).href)
  const rawConfig = unwrapTestKitConfig(imported)
  if (!rawConfig) {
    throw new Error(`Invalid TestKit config module at ${resolvedPath}: expected default export with adapter`)
  }

  const projectRoot = rawConfig.projectRoot
    ? resolve(cwd, rawConfig.projectRoot)
    : inferProjectRootFromConfigPath(resolvedPath)

  return {
    config: { ...rawConfig, projectRoot },
    configPath: resolvedPath,
    projectRoot,
  }
}

const HELP_TEXT = `Usage: test-kit <command> [options]

Commands:
  init         Scaffold tests/, flows, starter journey, catalog, and CI snippets
  affected     Compute or execute impacted tests from git diff and impact-domains.yaml
  new-journey  Create a compliant 5-step *.journey.ts file from template
  gen-catalog  Generate or verify tests/FLOWS-CATALOG.md from tests/flows/*.flow.ts
  lint         Run AST, catalog freshness, and anti-drift impact-domain checks

Common options:
  --config <path>   Path to test-kit.config.ts (default: ./tests/test-kit.config.ts)
  --help, -h        Show help

Affected options:
  --plan              Print impact plan without executing runners
  --include-carrier   Include carrier journeys and ego carrier execution
  --skip-carrier      Skip ego carrier execution even when enforceCarrier='ego'
  --json              Output machine-readable JSON
`

export async function runCli(argv: readonly string[], io: CliIo = {}): Promise<number> {
  const cwd = resolve(io.cwd ?? process.cwd())
  const out = io.stdout ?? ((line: string) => { process.stdout.write(`${line}\n`) })
  const errOut = io.stderr ?? ((line: string) => { process.stderr.write(`${line}\n`) })

  try {
    if (argv.length === 0 || argv[0] === '--help' || argv[0] === '-h') {
      out(HELP_TEXT.trimEnd())
      return 0
    }

    const subcommand = argv[0]!
    const parsed = parseCliArgs(argv.slice(1))

    if (getBooleanFlag(parsed.flags, 'help')) {
      out(HELP_TEXT.trimEnd())
      return 0
    }

    if (subcommand === 'init') {
      const targetDir = getStringFlag(parsed.flags, 'dir') ?? parsed.positionals[0] ?? cwd
      const result = initProject({
        targetDir,
        baseUrl: getStringFlag(parsed.flags, 'base-url'),
        evidenceDir: getStringFlag(parsed.flags, 'evidence-dir'),
        force: getBooleanFlag(parsed.flags, 'force'),
      })
      out(`Initialized test-kit in ${result.targetDir}`)
      for (const file of result.createdFiles) {
        out(`  created: ${file}`)
      }
      for (const file of result.skippedFiles) {
        out(`  skipped: ${file}`)
      }
      return 0
    }

    const configPathFlag = getStringFlag(parsed.flags, 'config')
    const { config, projectRoot } = await loadTestKitConfig(cwd, configPathFlag)

    if (subcommand === 'gen-catalog') {
      const check = getBooleanFlag(parsed.flags, 'check')
      const result = generateFlowsCatalog(config, { projectRoot, check })
      if (check) {
        if (result.changed) {
          errOut(describeCatalogDrift(result))
          return 1
        }
        out(`FLOWS-CATALOG.md is up to date (${String(result.entries.length)} flow(s)).`)
        return 0
      }
      out(`Generated ${result.catalogPath} (${String(result.entries.length)} flow(s)).`)
      return 0
    }

    if (subcommand === 'new-journey') {
      const domain = getStringFlag(parsed.flags, 'domain')
      const id = getStringFlag(parsed.flags, 'id')
      if (!domain || !id) {
        throw new Error('new-journey requires --domain <domain> and --id <id>')
      }
      const tierFlag = getStringFlag(parsed.flags, 'tier')
      const tier = tierFlag as JourneyTier | undefined
      const mutatesFlag = getStringFlag(parsed.flags, 'mutates')
      const mutatesState = mutatesFlag === undefined ? true : mutatesFlag !== 'false'

      const created = createNewJourney({
        projectRoot,
        journeysDir: config.journeysDir,
        domain,
        id,
        tier,
        title: getStringFlag(parsed.flags, 'title'),
        mutatesState,
        nonMutationReason: getStringFlag(parsed.flags, 'non-mutation-reason'),
        force: getBooleanFlag(parsed.flags, 'force'),
      })
      out(`Created journey: ${created.relativePath}`)
      out(`Next: map '${created.id}' in ${config.impactDomainsPath ?? 'tests/impact-domains.yaml'} under domain '${created.domain}'.`)
      return 0
    }

    if (subcommand === 'affected') {
      const planOnly = getBooleanFlag(parsed.flags, 'plan')
      const jsonOutput = getBooleanFlag(parsed.flags, 'json')
      const includeCarrier = getBooleanFlag(parsed.flags, 'include-carrier')
      const skipCarrier = getBooleanFlag(parsed.flags, 'skip-carrier')
      const tierFilter = getStringFlag(parsed.flags, 'tier')
      const baseRef = getStringFlag(parsed.flags, 'base')
      const changedFlag = getStringFlag(parsed.flags, 'changed')
      const changedFiles = changedFlag !== undefined
        ? changedFlag.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined

      const plan = await computeImpactPlan(config, {
        projectRoot,
        changedFiles,
        baseRef,
        includeCarrier,
        skipCarrier,
        tierFilter,
      })

      if (planOnly) {
        if (jsonOutput) {
          out(JSON.stringify(plan, null, 2))
        } else {
          out(formatImpactPlanSummary(plan))
        }
        return 0
      }

      const execResult = executeImpactPlan(config, plan, {
        projectRoot,
        includeCarrier,
        skipCarrier,
      })
      if (jsonOutput) {
        out(JSON.stringify(execResult, null, 2))
      } else {
        out(formatImpactPlanSummary(plan))
      }
      return execResult.exitCode
    }

    if (subcommand === 'lint') {
      const jsonOutput = getBooleanFlag(parsed.flags, 'json')
      const result = await lintProject(config, { projectRoot })
      if (jsonOutput) {
        out(JSON.stringify(result, null, 2))
      } else if (result.passed) {
        out(formatLintResult(result))
      } else {
        errOut(formatLintResult(result))
      }
      return result.passed ? 0 : 1
    }

    throw new Error(`Unknown command '${subcommand}'. Run \`test-kit --help\`.`)
  } catch (error) {
    errOut(error instanceof Error ? error.message : String(error))
    return 1
  }
}

function isDirectEntry(): boolean {
  const entry = process.argv[1]
  if (!entry) return false
  try {
    return pathToFileURL(realpathSync(entry)).href === import.meta.url
  } catch {
    return false
  }
}

if (isDirectEntry()) {
  const code = await runCli(process.argv.slice(2))
  if (code !== 0) {
    process.exitCode = code
  }
}
