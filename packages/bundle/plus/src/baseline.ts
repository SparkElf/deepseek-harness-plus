/**
 * Applied-baseline record and whole-distribution upgrade planning for a Plus profile.
 *
 * A profile owns its dependency specifiers after creation, so an upgrade of `@sparkelf/dsh-plus`
 * must distinguish a specifier that still follows the distribution baseline from one the user
 * changed. The profile stores the applied distribution version, source base, patch-set digest,
 * and baseline dependency snapshot so the upgrade can merge the new baseline without losing
 * overrides and can tell whether the official source patches changed.
 *
 * @module baseline
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { projectEdition, readDistributionFacts, type DistributionFacts } from './manifest.ts'

/** File under the profile storing the last applied Plus distribution baseline. */
export const PLUS_BASELINE_FILENAME = '.dsh-plus-baseline.json'

/** The applied distribution facts a profile records after apply or a manifest-only upgrade. */
export interface PlusBaseline {
  readonly plusVersion: string
  readonly sourceBase: string
  readonly patchSetDigest: string
  readonly dependencies: Readonly<Record<string, string>>
}

/** A planned whole-distribution upgrade for one profile. */
export interface DistributionUpgradePlan {
  readonly edition: string | undefined
  readonly dependencies: Record<string, string>
  readonly bundles: readonly string[]
  readonly baseline: PlusBaseline
  readonly needsApply: boolean
  readonly dependenciesChanged: boolean
  readonly bundlesChanged: boolean
}

function readDistributionManifest(distributionDirectory: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(readFileSync(resolve(distributionDirectory, 'package.json'), 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('distribution manifest must be a JSON object')
  }
  return parsed as Record<string, unknown>
}

/**
 * Digest of the distribution's official-source patch payloads and their file bytes.
 *
 * @param distributionDirectory - installed Plus distribution directory.
 * @returns Lowercase hex SHA-256 over the patch set, third-party patches, and referenced bytes.
 */
export function distributionPatchSetDigest(distributionDirectory: string): string {
  const manifest = readDistributionManifest(distributionDirectory)
  const plus = manifest.dshPlus
  if (plus === null || typeof plus !== 'object' || Array.isArray(plus)) {
    throw new Error('distribution declares no dshPlus block')
  }
  const block = plus as Record<string, unknown>
  const patchSet = block.patchSet
  const thirdPartyPatches = block.thirdPartyPatches ?? []
  const entries = [
    ...(patchSet !== null && typeof patchSet === 'object' && Array.isArray((patchSet as { entries?: unknown }).entries)
      ? (patchSet as { entries: unknown[] }).entries
      : []),
    ...(Array.isArray(thirdPartyPatches) ? thirdPartyPatches : []),
  ].filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === 'object' && !Array.isArray(entry))
  const files = [...new Set(entries.map(entry => typeof entry.file === 'string' ? entry.file : '').filter(file => file !== ''))]
    .sort()
    .map((file) => {
      const path = resolve(distributionDirectory, file)
      return { file, sha256: existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null }
    })
  return createHash('sha256').update(JSON.stringify({ patchSet, thirdPartyPatches, files })).digest('hex')
}

/**
 * Baseline dependency snapshot for a distribution edition.
 *
 * The snapshot is the projected edition dependencies plus the distribution's runtime dependencies,
 * keyed exactly as the profile manifest declares them.
 *
 * @param distributionDirectory - installed Plus distribution directory.
 * @param editionId - edition whose projection defines the baseline, or undefined for the default.
 * @returns dependency specifiers sorted by name.
 */
export function baselineDependencies(distributionDirectory: string, editionId?: string): Record<string, string> {
  const facts = readDistributionFacts(distributionDirectory)
  const projection = projectEdition(facts, editionId)
  const manifest = readDistributionManifest(distributionDirectory)
  const dependencies: Record<string, string> = { ...projection.dependencies }
  const declared = manifest.dependencies
  if (declared !== null && typeof declared === 'object' && !Array.isArray(declared)) {
    for (const [name, spec] of Object.entries(declared as Record<string, unknown>)) {
      if (name.startsWith('@deepseek-ai/') || typeof spec !== 'string' || dependencies[name] !== undefined) continue
      dependencies[name] = spec
    }
  }
  return Object.fromEntries(Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)))
}

/**
 * Build the baseline record for one distribution and edition.
 *
 * @param distributionDirectory - installed Plus distribution directory.
 * @param editionId - edition projection to snapshot, or undefined for the default.
 * @returns the baseline record without carrier self-pin.
 */
export function baselineFromDistribution(distributionDirectory: string, editionId?: string): PlusBaseline {
  const manifest = readDistributionManifest(distributionDirectory)
  const facts = readDistributionFacts(distributionDirectory)
  const plus = manifest.dshPlus as Record<string, unknown>
  const sourceBase = plus.sourceBase
  const revision = sourceBase !== null && typeof sourceBase === 'object' && !Array.isArray(sourceBase)
    ? (sourceBase as Record<string, unknown>).revision
    : undefined
  if (typeof revision !== 'string' || revision === '') {
    throw new Error('distribution declares no dshPlus.sourceBase.revision')
  }
  return {
    plusVersion: facts.version,
    sourceBase: revision,
    patchSetDigest: distributionPatchSetDigest(distributionDirectory),
    dependencies: baselineDependencies(distributionDirectory, editionId),
  }
}

/**
 * Read the profile's baseline record.
 *
 * @param profileDirectory - profile root.
 * @returns the baseline record, or undefined when the profile has none yet.
 */
export function readPlusBaseline(profileDirectory: string): PlusBaseline | undefined {
  const path = resolve(profileDirectory, PLUS_BASELINE_FILENAME)
  if (!existsSync(path)) return undefined
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(PLUS_BASELINE_FILENAME + ' must hold a JSON object')
  }
  const record = parsed as Record<string, unknown>
  for (const field of ['plusVersion', 'sourceBase', 'patchSetDigest'] as const) {
    if (typeof record[field] !== 'string' || record[field] === '') {
      throw new Error(PLUS_BASELINE_FILENAME + '.' + field + ' must be a non-empty string')
    }
  }
  const rawDependencies = record.dependencies
  if (rawDependencies === null || typeof rawDependencies !== 'object' || Array.isArray(rawDependencies)) {
    throw new Error(PLUS_BASELINE_FILENAME + '.dependencies must be an object')
  }
  const dependencies: Record<string, string> = {}
  for (const [name, spec] of Object.entries(rawDependencies as Record<string, unknown>)) {
    if (typeof spec !== 'string' || spec === '') {
      throw new Error(PLUS_BASELINE_FILENAME + '.dependencies.' + name + ' must be a non-empty string')
    }
    dependencies[name] = spec
  }
  return {
    plusVersion: record.plusVersion as string,
    sourceBase: record.sourceBase as string,
    patchSetDigest: record.patchSetDigest as string,
    dependencies,
  }
}

/**
 * Write the profile's baseline record atomically.
 *
 * @param profileDirectory - profile root.
 * @param baseline - baseline record to persist.
 */
export function writePlusBaseline(profileDirectory: string, baseline: PlusBaseline): void {
  mkdirSync(profileDirectory, { recursive: true })
  const dependencies = Object.fromEntries(Object.entries(baseline.dependencies).sort(([left], [right]) => left.localeCompare(right)))
  const path = resolve(profileDirectory, PLUS_BASELINE_FILENAME)
  const temporary = path + '.dsh-plus-tmp'
  writeFileSync(temporary, JSON.stringify({
    plusVersion: baseline.plusVersion,
    sourceBase: baseline.sourceBase,
    patchSetDigest: baseline.patchSetDigest,
    dependencies,
  }, null, 2) + '\n')
  // Atomic replace avoids a half-written baseline if the process exits mid-upgrade.
  renameSync(temporary, path)
}

/**
 * Merge a new baseline dependency table into the profile dependencies.
 *
 * New baseline packages are added; packages the baseline dropped are removed only while the
 * profile still carries the previous baseline specifier; existing packages follow the new
 * baseline only while they still equal the previous baseline specifier. Any other specifier is
 * a user override and stays untouched.
 *
 * @param profileDependencies - current profile dependency table.
 * @param previous - previous baseline dependency snapshot.
 * @param next - new baseline dependency snapshot.
 * @returns merged dependencies and whether any entry changed.
 */
export function mergeBaselineDependencies(
  profileDependencies: Readonly<Record<string, string>>,
  previous: Readonly<Record<string, string>>,
  next: Readonly<Record<string, string>>,
): { dependencies: Record<string, string>; changed: boolean } {
  const dependencies = { ...profileDependencies }
  let changed = false
  for (const [name, previousSpec] of Object.entries(previous)) {
    if (next[name] !== undefined) continue
    if (dependencies[name] === previousSpec) {
      delete dependencies[name]
      changed = true
    }
  }
  for (const [name, nextSpec] of Object.entries(next)) {
    const current = dependencies[name]
    const previousSpec = previous[name]
    if (current === undefined) {
      dependencies[name] = nextSpec
      changed = true
      continue
    }
    if (current === previousSpec && nextSpec !== current) {
      dependencies[name] = nextSpec
      changed = true
    }
  }
  return { dependencies, changed }
}

/**
 * Detect which edition a profile was materialized from by dependency-set closeness.
 *
 * @param distributionDirectory - distribution whose editions are candidates.
 * @param dependencies - profile dependency table.
 * @returns the closest edition id, or undefined when the distribution declares none.
 */
export function detectProfileEdition(
  distributionDirectory: string,
  dependencies: Readonly<Record<string, unknown>>,
): string | undefined {
  const facts: DistributionFacts = readDistributionFacts(distributionDirectory)
  const editionKeys = Object.keys(facts.editions).map(id => Object.keys(projectEdition(facts, id).dependencies))
  const knownKeys = new Set(editionKeys.flat())
  const profileNames = new Set(Object.keys(dependencies).filter(name => knownKeys.has(name)))
  let best: string | undefined
  let bestScore = Number.POSITIVE_INFINITY
  for (const [index, entry] of Object.entries(facts.editions).entries()) {
    const id = entry[0]
    const expected = new Set(editionKeys[index])
    let score = 0
    for (const name of profileNames) if (!expected.has(name)) score += 1
    for (const name of expected) if (!profileNames.has(name)) score += 1
    if (score < bestScore) {
      bestScore = score
      best = id
    }
  }
  return best
}

/**
 * Plan a whole-distribution upgrade without writing anything.
 *
 * @param profileDirectory - profile root holding package.json.
 * @param distributionDirectory - newly installed Plus distribution directory.
 * @param options - previous baseline (captured before install), explicit edition, and explicit bundles.
 * @returns merged dependencies, new bundle order, new baseline, and whether apply must rerun.
 */
export function planDistributionUpgrade(
  profileDirectory: string,
  distributionDirectory: string,
  options: {
    readonly previousBaseline?: PlusBaseline
    readonly editionId?: string
    readonly bundles?: readonly string[]
  } = {},
): DistributionUpgradePlan {
  const manifest = readDistributionManifest(profileDirectory)
  const rawDependencies = manifest.dependencies
  if (rawDependencies === null || typeof rawDependencies !== 'object' || Array.isArray(rawDependencies)) {
    throw new Error('profile manifest has no dependencies to merge')
  }
  const profileDependencies: Record<string, string> = {}
  for (const [name, spec] of Object.entries(rawDependencies as Record<string, unknown>)) {
    if (typeof spec !== 'string') throw new Error('profile dependency ' + name + ' must be a string')
    profileDependencies[name] = spec
  }
  const edition = options.editionId ?? detectProfileEdition(distributionDirectory, profileDependencies)
  const previous = options.previousBaseline ?? readPlusBaseline(profileDirectory) ?? baselineFromDistribution(distributionDirectory, edition)
  const baseline = baselineFromDistribution(distributionDirectory, edition)
  const merged = mergeBaselineDependencies(profileDependencies, previous.dependencies, baseline.dependencies)
  const facts = readDistributionFacts(distributionDirectory)
  const projection = projectEdition(facts, edition)
  const bundles = options.bundles === undefined ? projection.bundles : options.bundles
  const dsh = manifest.dsh !== null && typeof manifest.dsh === 'object' && !Array.isArray(manifest.dsh)
    ? manifest.dsh as Record<string, unknown>
    : {}
  const profile = dsh.profile !== null && typeof dsh.profile === 'object' && !Array.isArray(dsh.profile)
    ? dsh.profile as Record<string, unknown>
    : {}
  const currentBundles = Array.isArray(profile.bundles) ? profile.bundles : []
  return {
    edition,
    dependencies: merged.dependencies,
    bundles,
    baseline,
    needsApply: previous.sourceBase !== baseline.sourceBase || previous.patchSetDigest !== baseline.patchSetDigest,
    dependenciesChanged: merged.changed,
    bundlesChanged: JSON.stringify(currentBundles) !== JSON.stringify(bundles),
  }
}

/**
 * Write a planned upgrade's manifest fields and baseline record into the profile.
 *
 * @param profileDirectory - profile root.
 * @param plan - result of {@link planDistributionUpgrade}.
 * @param options - `writeBaseline: false` leaves the baseline for a following apply to record.
 * @returns whether package.json changed.
 */
export function writeDistributionUpgrade(
  profileDirectory: string,
  plan: DistributionUpgradePlan,
  options: { readonly writeBaseline?: boolean } = {},
): boolean {
  const manifestPath = resolve(profileDirectory, 'package.json')
  const manifest = readDistributionManifest(profileDirectory)
  const dsh = manifest.dsh !== null && typeof manifest.dsh === 'object' && !Array.isArray(manifest.dsh)
    ? manifest.dsh as Record<string, unknown>
    : {}
  const profile = dsh.profile !== null && typeof dsh.profile === 'object' && !Array.isArray(dsh.profile)
    ? dsh.profile as Record<string, unknown>
    : {}
  const changed = plan.dependenciesChanged || plan.bundlesChanged
  if (changed) {
    const next = {
      ...manifest,
      dependencies: plan.dependencies,
      dsh: { ...dsh, profile: { ...profile, bundles: [...plan.bundles] } },
    }
    writeFileSync(manifestPath, JSON.stringify(next, undefined, 2) + '\n')
  }
  if (options.writeBaseline !== false) writePlusBaseline(profileDirectory, plan.baseline)
  return changed
}
