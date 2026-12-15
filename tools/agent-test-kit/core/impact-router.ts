import { spawnSync } from 'node:child_process'
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { load as loadYaml } from 'js-yaml'
import { normalizePosix, scanAllJourneys } from './journey-scanner.ts'
import type {
  ImpactDomainConfig,
  ImpactDomainSubtagConfig,
  ImpactDomainsManifest,
  ImpactPlan,
  SelectedJourneyInfo,
  TestKitConfig,
} from './types.ts'

function expandBraces(pattern: string): string[] {
  const openIdx = pattern.indexOf('{')
  if (openIdx === -1) return [pattern]

  let depth = 0
  let closeIdx = -1
  for (let i = openIdx; i < pattern.length; i += 1) {
    if (pattern[i] === '{') depth += 1
    else if (pattern[i] === '}') {
      depth -= 1
      if (depth === 0) {
        closeIdx = i
        break
      }
    }
  }
  if (closeIdx === -1) return [pattern]

  const prefix = pattern.slice(0, openIdx)
  const body = pattern.slice(openIdx + 1, closeIdx)
  const suffix = pattern.slice(closeIdx + 1)

  const parts: string[] = []
  let current = ''
  let nested = 0
  for (const ch of body) {
    if (ch === '{') nested += 1
    else if (ch === '}') nested -= 1
    if (ch === ',' && nested === 0) {
      parts.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  parts.push(current)

  const results: string[] = []
  for (const part of parts) {
    for (const expanded of expandBraces(`${prefix}${part}${suffix}`)) {
      results.push(expanded)
    }
  }
  return results
}

function compileSingleGlob(globPattern: string): RegExp {
  const normalized = normalizePosix(globPattern.trim())
  let regex = '^'
  let i = 0
  while (i < normalized.length) {
    const ch = normalized[i]!
    if (ch === '*') {
      const next = normalized[i + 1]
      const after = normalized[i + 2]
      if (next === '*' && after === '/') {
        regex += '(?:.*/)?'
        i += 3
        continue
      }
      if (next === '*') {
        regex += '.*'
        i += 2
        continue
      }
      regex += '[^/]*'
      i += 1
      continue
    }
    if (ch === '?') {
      regex += '[^/]'
      i += 1
      continue
    }
    if (ch === '[') {
      const close = normalized.indexOf(']', i + 1)
      if (close !== -1) {
        let cls = normalized.slice(i + 1, close)
        if (cls.startsWith('!')) {
          cls = `^${cls.slice(1)}`
        }
        regex += `[${cls}]`
        i = close + 1
        continue
      }
    }
    if ('\\^$.|+()[]{}'.includes(ch)) {
      regex += `\\${ch}`
    } else {
      regex += ch
    }
    i += 1
  }
  regex += '$'
  return new RegExp(regex)
}

export function matchesGlob(candidate: string, pattern: string): boolean {
  const target = normalizePosix(candidate)
  return expandBraces(pattern).some((expanded) => compileSingleGlob(expanded).test(target))
}

export function matchesAnyGlob(candidate: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => matchesGlob(candidate, pattern))
}

function asStringArray(value: unknown, fieldPath: string): readonly string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`impact-domains.yaml: '${fieldPath}' must be an array of strings`)
  }
  return value.map((item) => item.trim()).filter((item) => item.length > 0)
}

function parseSubtagConfig(
  raw: unknown,
  domainName: string,
  subtagName: string,
): ImpactDomainSubtagConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`impact-domains.yaml: domains.${domainName}.subtags.${subtagName} must be an object`)
  }
  const obj = raw as Record<string, unknown>
  const paths = asStringArray(obj.paths, `domains.${domainName}.subtags.${subtagName}.paths`)
  const tiers = asStringArray(obj.tiers, `domains.${domainName}.subtags.${subtagName}.tiers`)
  const replaySpecs = asStringArray(obj.replaySpecs, `domains.${domainName}.subtags.${subtagName}.replaySpecs`)
  const journeys = asStringArray(obj.journeys, `domains.${domainName}.subtags.${subtagName}.journeys`)
  const carrierJourneys = asStringArray(
    obj.carrierJourneys,
    `domains.${domainName}.subtags.${subtagName}.carrierJourneys`,
  )
  return {
    paths,
    ...(tiers.length > 0 ? { tiers } : {}),
    ...(replaySpecs.length > 0 ? { replaySpecs } : {}),
    ...(journeys.length > 0 ? { journeys } : {}),
    ...(carrierJourneys.length > 0 ? { carrierJourneys } : {}),
  }
}

export function parseImpactDomainsYaml(yamlText: string): ImpactDomainsManifest {
  const parsed = loadYaml(yamlText)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('impact-domains.yaml: root document must be a YAML mapping')
  }
  const root = parsed as Record<string, unknown>
  const escalation = asStringArray(root.escalation, 'escalation')
  const staticLeafPatterns = asStringArray(root.staticLeafPatterns, 'staticLeafPatterns')
  const unmappedExempt = asStringArray(root.unmappedExempt, 'unmappedExempt')

  const rawDomains = root.domains
  if (!rawDomains || typeof rawDomains !== 'object' || Array.isArray(rawDomains)) {
    throw new Error(`impact-domains.yaml: 'domains' mapping is required`)
  }

  const domains: Record<string, ImpactDomainConfig> = {}
  for (const [domainName, rawDomain] of Object.entries(rawDomains as Record<string, unknown>)) {
    if (!rawDomain || typeof rawDomain !== 'object' || Array.isArray(rawDomain)) {
      throw new Error(`impact-domains.yaml: domains.${domainName} must be an object`)
    }
    const obj = rawDomain as Record<string, unknown>
    const paths = asStringArray(obj.paths, `domains.${domainName}.paths`)
    const tiers = asStringArray(obj.tiers, `domains.${domainName}.tiers`)
    const replaySpecs = asStringArray(obj.replaySpecs, `domains.${domainName}.replaySpecs`)
    const journeys = asStringArray(obj.journeys, `domains.${domainName}.journeys`)
    const carrierJourneys = asStringArray(obj.carrierJourneys, `domains.${domainName}.carrierJourneys`)

    let subtags: Record<string, ImpactDomainSubtagConfig> | undefined
    if (obj.subtags !== undefined) {
      if (!obj.subtags || typeof obj.subtags !== 'object' || Array.isArray(obj.subtags)) {
        throw new Error(`impact-domains.yaml: domains.${domainName}.subtags must be a mapping`)
      }
      subtags = {}
      for (const [subName, subVal] of Object.entries(obj.subtags as Record<string, unknown>)) {
        subtags[subName] = parseSubtagConfig(subVal, domainName, subName)
      }
    }

    domains[domainName] = {
      paths,
      ...(tiers.length > 0 ? { tiers } : {}),
      ...(replaySpecs.length > 0 ? { replaySpecs } : {}),
      ...(journeys.length > 0 ? { journeys } : {}),
      ...(carrierJourneys.length > 0 ? { carrierJourneys } : {}),
      ...(subtags !== undefined ? { subtags } : {}),
    }
  }

  return {
    ...(escalation.length > 0 ? { escalation } : {}),
    ...(staticLeafPatterns.length > 0 ? { staticLeafPatterns } : {}),
    ...(unmappedExempt.length > 0 ? { unmappedExempt } : {}),
    domains,
  }
}

export function loadImpactDomainsManifest(
  projectRoot: string,
  impactDomainsPath = 'tests/impact-domains.yaml',
): ImpactDomainsManifest {
  const fullPath = resolve(projectRoot, impactDomainsPath)
  if (!existsSync(fullPath)) {
    throw new Error(`impact-domains.yaml not found at ${fullPath}`)
  }
  return parseImpactDomainsYaml(readFileSync(fullPath, 'utf8'))
}

export function collectGitChangedFiles(projectRoot: string, baseRef?: string): string[] {
  const collected = new Set<string>()
  const runGit = (args: string[]): string[] => {
    const res = spawnSync('git', ['-C', projectRoot, ...args], { encoding: 'utf8' })
    if (res.status !== 0 || !res.stdout) return []
    return res.stdout
      .split(/\r?\n/u)
      .map((line) => normalizePosix(line.trim()))
      .filter(Boolean)
  }

  if (baseRef) {
    for (const file of runGit(['diff', '--name-only', `${baseRef}...HEAD`])) {
      collected.add(file)
    }
  }
  for (const file of runGit(['diff', '--name-only', 'HEAD'])) {
    collected.add(file)
  }
  for (const file of runGit(['diff', '--name-only', '--cached'])) {
    collected.add(file)
  }
  for (const file of runGit(['ls-files', '--others', '--exclude-standard'])) {
    collected.add(file)
  }
  return [...collected].sort()
}

function collectAllMappedPathPatterns(manifest: ImpactDomainsManifest): string[] {
  const patterns: string[] = []
  for (const domain of Object.values(manifest.domains)) {
    patterns.push(...domain.paths)
    if (domain.subtags) {
      for (const subtag of Object.values(domain.subtags)) {
        patterns.push(...subtag.paths)
      }
    }
  }
  return patterns
}

function isModuleCovered(
  modPath: string,
  isDir: boolean,
  patterns: readonly string[],
): boolean {
  if (matchesAnyGlob(modPath, patterns)) return true
  if (!isDir) return false
  return (
    matchesAnyGlob(`${modPath}/index.ts`, patterns)
    || matchesAnyGlob(`${modPath}/src/index.ts`, patterns)
    || matchesAnyGlob(`${modPath}/__probe__`, patterns)
  )
}

function discoverModulesUnderRoots(
  projectRoot: string,
  roots: readonly string[],
): { path: string; isDir: boolean }[] {
  const found = new Map<string, boolean>()

  for (const rawRoot of roots) {
    const rootPattern = normalizePosix(rawRoot)
    const hasGlob = /[*?{[]/.test(rootPattern)
    if (hasGlob) {
      for (const expanded of expandBraces(rootPattern)) {
        for (const match of globSync(expanded, { cwd: projectRoot })) {
          const norm = normalizePosix(match)
          const abs = resolve(projectRoot, norm)
          if (existsSync(abs)) {
            found.set(norm, statSync(abs).isDirectory())
          }
        }
      }
      continue
    }

    const absRoot = resolve(projectRoot, rootPattern)
    if (!existsSync(absRoot) || !statSync(absRoot).isDirectory()) continue

    if (existsSync(resolve(absRoot, 'package.json'))) {
      found.set(rootPattern, true)
      continue
    }

    for (const entry of readdirSync(absRoot, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'lib') {
        continue
      }
      const childRel = normalizePosix(`${rootPattern}/${entry.name}`)
      found.set(childRel, entry.isDirectory())
    }
  }

  return [...found.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, isDir]) => ({ path, isDir }))
}

export function collectManifestJourneyIds(manifest: ImpactDomainsManifest): Set<string> {
  const ids = new Set<string>()
  for (const domain of Object.values(manifest.domains)) {
    for (const id of domain.journeys ?? []) ids.add(id)
    for (const id of domain.carrierJourneys ?? []) ids.add(id)
    if (domain.subtags) {
      for (const subtag of Object.values(domain.subtags)) {
        for (const id of subtag.journeys ?? []) ids.add(id)
        for (const id of subtag.carrierJourneys ?? []) ids.add(id)
      }
    }
  }
  return ids
}

export interface ComputeImpactPlanOptions {
  readonly projectRoot?: string | undefined
  readonly manifest?: ImpactDomainsManifest | undefined
  readonly changedFiles?: readonly string[] | undefined
  readonly baseRef?: string | undefined
  readonly includeCarrier?: boolean | undefined
  readonly skipCarrier?: boolean | undefined
  readonly tierFilter?: string | undefined
}

export async function computeImpactPlan<TEnv = unknown>(
  config: TestKitConfig<TEnv>,
  options: ComputeImpactPlanOptions = {},
): Promise<ImpactPlan> {
  const projectRoot = resolve(options.projectRoot ?? config.projectRoot ?? process.cwd())
  const manifest =
    options.manifest
    ?? loadImpactDomainsManifest(projectRoot, config.impactDomainsPath ?? 'tests/impact-domains.yaml')

  const rawChanged =
    options.changedFiles !== undefined
      ? [...options.changedFiles]
      : config.gitDiffProvider
        ? [...(await config.gitDiffProvider({ baseRef: options.baseRef, projectRoot }))]
        : collectGitChangedFiles(projectRoot, options.baseRef)

  const changedFiles = [...new Set(rawChanged.map((f) => normalizePosix(f)).filter(Boolean))].sort()

  const escalationGlobs = manifest.escalation ?? []
  const escalationMatches = changedFiles.filter((file) => matchesAnyGlob(file, escalationGlobs))
  const escalated = escalationMatches.length > 0

  const staticLeafPatterns = [
    ...(config.staticLeafPatterns ?? []),
    ...(manifest.staticLeafPatterns ?? []),
  ]
  const staticLeafFilePatterns = staticLeafPatterns.flatMap((pat) => {
    const norm = normalizePosix(pat.trim())
    return norm.endsWith('/*') ? [norm, `${norm}/**`] : [norm]
  })
  const unmappedExempt = [
    ...(config.unmappedExempt ?? []),
    ...(manifest.unmappedExempt ?? []),
  ]

  const matchedDomains = new Set<string>()
  const matchedSubtags = new Set<string>()
  const selectedTiers = new Set<string>()
  const selectedReplaySpecs = new Set<string>()
  const selectedJourneys = new Set<string>()
  const selectedCarrierJourneys = new Set<string>()
  const staticLeafFiles = new Set<string>()

  const addDomainSelections = (domain: ImpactDomainConfig): void => {
    for (const tier of domain.tiers ?? []) selectedTiers.add(tier)
    for (const spec of domain.replaySpecs ?? []) selectedReplaySpecs.add(spec)
    for (const j of domain.journeys ?? []) selectedJourneys.add(j)
    for (const cj of domain.carrierJourneys ?? []) selectedCarrierJourneys.add(cj)
  }

  const addSubtagSelections = (subtag: ImpactDomainSubtagConfig): void => {
    for (const tier of subtag.tiers ?? []) selectedTiers.add(tier)
    for (const spec of subtag.replaySpecs ?? []) selectedReplaySpecs.add(spec)
    for (const j of subtag.journeys ?? []) selectedJourneys.add(j)
    for (const cj of subtag.carrierJourneys ?? []) selectedCarrierJourneys.add(cj)
  }

  if (escalated) {
    for (const [domainName, domain] of Object.entries(manifest.domains)) {
      matchedDomains.add(domainName)
      addDomainSelections(domain)
      if (domain.subtags) {
        for (const [subName, subtag] of Object.entries(domain.subtags)) {
          matchedSubtags.add(`${domainName}.${subName}`)
          addSubtagSelections(subtag)
        }
      }
    }
    for (const tierName of Object.keys(config.tiers)) {
      selectedTiers.add(tierName)
    }
  } else {
    for (const file of changedFiles) {
      let matchedAnyDomain = false
      for (const [domainName, domain] of Object.entries(manifest.domains)) {
        const directMatch = matchesAnyGlob(file, domain.paths)
        let subtagMatched = false
        if (domain.subtags) {
          for (const [subName, subtag] of Object.entries(domain.subtags)) {
            if (matchesAnyGlob(file, subtag.paths)) {
              subtagMatched = true
              matchedAnyDomain = true
              matchedDomains.add(domainName)
              matchedSubtags.add(`${domainName}.${subName}`)
              addSubtagSelections(subtag)
            }
          }
        }
        if (directMatch) {
          matchedAnyDomain = true
          matchedDomains.add(domainName)
          addDomainSelections(domain)
        } else if (subtagMatched) {
          // Ensure domain's base tiers run if subtag didn't declare all of them.
          for (const tier of domain.tiers ?? []) selectedTiers.add(tier)
        }
      }

      if (!matchedAnyDomain && matchesAnyGlob(file, staticLeafFilePatterns)) {
        staticLeafFiles.add(file)
      }
    }
  }

  // Filter tiers if --tier is explicitly provided
  const finalTiers = [...selectedTiers]
    .filter((tier) => !options.tierFilter || tier === options.tierFilter)
    .sort()

  // Discover journeys metadata on disk for --plan transparency and drift checks
  const scannedJourneys = scanAllJourneys(projectRoot, config.journeysDir ?? 'tests/journeys')
  const journeyMetaById = new Map<string, SelectedJourneyInfo>()
  const manifestJourneyIds = collectManifestJourneyIds(manifest)
  const unmappedJourneys: string[] = []

  for (const scanned of scannedJourneys) {
    for (const j of scanned.journeys) {
      if (!j.id) continue
      journeyMetaById.set(j.id, {
        id: j.id,
        file: scanned.relativePath,
        ...(j.domain !== undefined ? { domain: j.domain } : {}),
        ...(j.tier !== undefined ? { tier: j.tier } : {}),
        ...(j.mutatesState !== undefined ? { mutatesState: j.mutatesState } : {}),
        ...(j.nonMutationReason !== undefined ? { nonMutationReason: j.nonMutationReason } : {}),
      })
      if (!manifestJourneyIds.has(j.id) && !matchesAnyGlob(scanned.relativePath, unmappedExempt)) {
        unmappedJourneys.push(j.id)
      }
    }
  }

  // Include carrier journeys when enforceCarrier === 'ego' or --include-carrier, unless --skip-carrier is set
  const includeCarrierJourneys =
    options.skipCarrier !== true
    && (options.includeCarrier === true || config.enforceCarrier === 'ego')
  const combinedSelectedJourneys = new Set(selectedJourneys)
  if (includeCarrierJourneys) {
    for (const cj of selectedCarrierJourneys) {
      combinedSelectedJourneys.add(cj)
    }
  }

  const sortedSelectedJourneys = [...combinedSelectedJourneys].sort()
  const selectedJourneyDetails: SelectedJourneyInfo[] = sortedSelectedJourneys.map((id) => {
    const meta = journeyMetaById.get(id)
    return meta ?? { id }
  })

  // Unmapped module drift detection across sourceRoots / governedRoots
  const roots = config.sourceRoots ?? config.governedRoots ?? []
  const mappedPatterns = collectAllMappedPathPatterns(manifest)
  const allCoverPatterns = [...escalationGlobs, ...mappedPatterns, ...staticLeafPatterns, ...unmappedExempt]
  const discoveredModules = discoverModulesUnderRoots(projectRoot, roots)
  const unmappedModules = discoveredModules
    .filter((mod) => !isModuleCovered(mod.path, mod.isDir, allCoverPatterns))
    .map((mod) => mod.path)
    .sort()

  return {
    changedFiles,
    escalated,
    escalationMatches: [...escalationMatches].sort(),
    matchedDomains: [...matchedDomains].sort(),
    matchedSubtags: [...matchedSubtags].sort(),
    selectedTiers: finalTiers,
    selectedReplaySpecs: [...selectedReplaySpecs].sort(),
    selectedJourneys: sortedSelectedJourneys,
    selectedJourneyDetails,
    selectedCarrierJourneys: [...selectedCarrierJourneys].sort(),
    staticLeafFiles: [...staticLeafFiles].sort(),
    unmappedModules,
    unmappedJourneys: [...new Set(unmappedJourneys)].sort(),
  }
}

export interface ExecutedCommandResult {
  readonly target: string
  readonly command: string
  readonly exitCode: number
}

export interface ExecuteImpactPlanResult {
  readonly plan: ImpactPlan
  readonly executed: readonly ExecutedCommandResult[]
  readonly exitCode: number
}

export function executeImpactPlan<TEnv = unknown>(
  config: TestKitConfig<TEnv>,
  plan: ImpactPlan,
  options: {
    readonly projectRoot?: string | undefined
    readonly includeCarrier?: boolean | undefined
    readonly skipCarrier?: boolean | undefined
    readonly dryRun?: boolean | undefined
  } = {},
): ExecuteImpactPlanResult {
  const projectRoot = resolve(options.projectRoot ?? config.projectRoot ?? process.cwd())
  const executed: ExecutedCommandResult[] = []

  const tiersToRun = [...plan.selectedTiers]
  const journeyTierName =
    config.tiers.journeys !== undefined
      ? 'journeys'
      : config.tiers['ci-ego'] !== undefined
        ? 'ci-ego'
        : config.tiers.ego !== undefined
          ? 'ego'
          : config.tiers['real-carrier'] !== undefined
            ? 'real-carrier'
            : undefined
  if (plan.selectedJourneys.length > 0 && journeyTierName && !tiersToRun.includes(journeyTierName)) {
    tiersToRun.push(journeyTierName)
  }

  const allowEgoCarrier =
    options.skipCarrier !== true
    && (options.includeCarrier === true || config.enforceCarrier === 'ego')

  for (const tierName of tiersToRun) {
    const runner = config.tiers[tierName]
    if (!runner) continue
    if (
      config.disablePlaywright === true
      && tierName === 'headless'
    ) {
      continue
    }
    if (runner.carrier === 'ego' && !allowEgoCarrier) {
      continue
    }
    if (
      options.skipCarrier === true
      && runner.carrier === undefined
      && (tierName === 'ego' || tierName === 'ci-ego' || tierName === 'real-carrier' || tierName === 'journeys')
    ) {
      continue
    }

    const args = [...(runner.args ?? [])]
    const cmdLine = `${runner.command} ${args.join(' ')}`.trim()
    if (options.dryRun) {
      executed.push({ target: tierName, command: cmdLine, exitCode: 0 })
      continue
    }

    const res = spawnSync(runner.command, args, {
      cwd: runner.cwd ? resolve(projectRoot, runner.cwd) : projectRoot,
      stdio: 'inherit',
      timeout: runner.timeoutMs,
      env: {
        ...process.env,
        ...(runner.env ?? {}),
        TEST_KIT_CHANGED_FILES: plan.changedFiles.join(','),
        TEST_KIT_SELECTED_JOURNEYS: plan.selectedJourneys.join(','),
        TEST_KIT_SELECTED_REPLAY_SPECS: plan.selectedReplaySpecs.join(','),
      },
    })

    const exitCode = res.status ?? 1
    executed.push({ target: tierName, command: cmdLine, exitCode })
    if (exitCode !== 0) {
      return { plan, executed, exitCode }
    }
  }

  return { plan, executed, exitCode: 0 }
}

export function formatImpactPlanSummary(plan: ImpactPlan): string {
  const lines: string[] = [
    `Changed files (${String(plan.changedFiles.length)}): ${plan.changedFiles.join(', ') || 'none'}`,
    `Escalated: ${plan.escalated ? `yes (${plan.escalationMatches.join(', ')})` : 'no'}`,
    `Matched domains: ${plan.matchedDomains.join(', ') || 'none'}`,
    `Matched subtags: ${plan.matchedSubtags.join(', ') || 'none'}`,
    `Selected tiers: ${plan.selectedTiers.join(', ') || 'none'}`,
    `Selected replay specs: ${plan.selectedReplaySpecs.join(', ') || 'none'}`,
  ]

  if (plan.selectedJourneyDetails.length === 0) {
    lines.push('Selected journeys: none')
  } else {
    lines.push('Selected journeys:')
    for (const j of plan.selectedJourneyDetails) {
      const reason =
        j.mutatesState === false && j.nonMutationReason
          ? ` [non-mutating: ${j.nonMutationReason}]`
          : ''
      const tier = j.tier ? ` (${j.tier})` : ''
      lines.push(`  - ${j.id}${tier}${reason}`)
    }
  }

  lines.push(`Real-carrier journeys: ${plan.selectedCarrierJourneys.join(', ') || 'none'}`)
  lines.push(`Static leaf files: ${plan.staticLeafFiles.join(', ') || 'none'}`)
  lines.push(`Unmapped modules: ${plan.unmappedModules.join(', ') || 'none'}`)
  lines.push(`Unmapped journeys: ${plan.unmappedJourneys.join(', ') || 'none'}`)
  return lines.join('\n')
}
