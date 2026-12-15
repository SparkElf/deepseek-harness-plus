#!/usr/bin/env node
/**
 * Rehearse a Plus release wave end to end in isolation before any real publication.
 *
 * The release chain's chicken-egg failures (carrier self-pin resolved before publication, relative
 * `file:` specs resolved from the wrong base, apply-path repoint missing a member tarball, the 303
 * launch-token exchange misread, unpublished pins inside a tarball) used to surface one per serial
 * fix-PR-CI-merge-retry round. This conductor runs the whole chain once against packed artifacts and
 * reports every finding together, so a wave exposes all of them in a single pass.
 *
 * It reuses the single-source publishers and gates rather than repacking or reimplementing them:
 *   plugins/publish-package.mjs --dry-run --pack-out   each plus-line member's verified tarball
 *   publish-plus.mjs --dry-run --pack-out              the distribution (build, governance, per-edition
 *                                                      lockfile generation, pack, payload verification)
 *   registry-boot-smoke.mjs --packs --skip-turn        isolated install/boot/recovery per edition
 *   release-wave.mjs --dry-run                         the publication plan
 *
 * Phases:
 *   1 pack-members   pack every plus-line member into <out>/packs (failures collected per member).
 *   2 pack-dist      build and pack the distribution; its tarball carries the per-edition lockfiles.
 *   3 lockfile-audit read each edition's shipped lockfile manifest out of the dist tarball and reject
 *                    a carrier self-pin, a relative or dangling `file:` spec (the police symlink), or
 *                    an unexpanded `workspace:` range.
 *   4 packs-complete every plus-line member version an edition pins must have a tarball in packs, so
 *                    the apply-path repoint (DSH_PLUS_PACKS_DIR) resolves before the isolated install.
 *   5 frozen-apply   the registry-flow inventory specs once, then registry-frozen-apply.mjs per
 *                    edition: the full dsh-plus apply chain consuming the shipped frozen lockfile
 *                    (the blind spot the online boot-smoke and the pack rehearsal share). A failure
 *                    blocks boot-smoke and publish-plan downstream.
 *   6 boot-smoke     isolated install/boot/recovery per edition (-L cookie-jar 303 semantics live in
 *                    registry-boot-smoke); a non-200 carrier root fails the phase.
 *   7 publish-plan   release-wave dry-run plan plus the boot-evidence and frozen-apply-evidence
 *                    tarball digest joins publish-plus enforces before a real publish.
 *
 * A phase that produces an artifact downstream phases need marks them blocked on failure; independent
 * failures within a phase are all collected. Exit is non-zero when any phase fails or is blocked.
 *
 * Usage:
 *   node scripts/release/rehearse-release.mjs [--out <dir>] [--editions a,b] [--registry <url>]
 *     [--skip-boot] [--skip-frozen-apply] [--with-turn] [--skip-build] [--dry-run]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attempt, pluginDirectories, plusMemberDirectories } from './release-wave.mjs'
import { verifyBootSmokeEvidence } from '../deploy/registry-boot-smoke.mjs'
import { verifyFrozenApplyEvidence } from '../deploy/registry-frozen-apply.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(here, '../..')
const REGISTRY = process.env.DSH_PUBLISH_REGISTRY ?? 'https://registry.npmjs.org'

/**
 * The tarball filename `npm pack` produces for a package name and version.
 * @param name - package name, possibly scoped.
 * @param version - concrete version.
 * @returns the `.tgz` basename npm writes.
 */
export function packFilename(name, version) {
  return name.replace(/^@/u, '').replace(/\//gu, '-') + '-' + version + '.tgz'
}

/**
 * Audit one edition's shipped lockfile manifest for the publication-order defects.
 *
 * The carrier self-pin must be absent (the distribution is applied, not registry-resolved); every
 * `file:` spec must be absolute and its target must exist (the police edition's cert-login checkout
 * is a sibling symlink); no `workspace:` range may survive into a shipped manifest.
 * @param opts - manifest, carrier name, distribution dir the relative specs are spelled against.
 * @returns {Array<{kind:string, name?:string, detail:string}>} findings; empty when clean.
 */
export function auditEditionManifest({ manifest, carrierName, distributionDir }) {
  const findings = []
  const deps = manifest.dependencies ?? {}
  if (deps[carrierName] !== undefined) {
    findings.push({ kind: 'carrier-self-pin', name: carrierName, detail: 'edition manifest pins the carrier ' + carrierName + '@' + deps[carrierName] + ', which is not on the registry at lockfile-generation time' })
  }
  for (const [name, spec] of Object.entries(deps)) {
    if (typeof spec !== 'string') continue
    if (spec.startsWith('workspace:')) {
      findings.push({ kind: 'workspace-range', name, detail: 'unexpanded workspace range ' + spec })
      continue
    }
    if (!spec.startsWith('file:')) continue
    const target = spec.slice('file:'.length)
    if (!target.startsWith('/')) {
      findings.push({ kind: 'relative-file-spec', name, detail: 'relative file: spec ' + spec + ' resolves from the install tmp dir, not the distribution dir' })
      continue
    }
    if (!existsSync(target)) {
      findings.push({ kind: 'dangling-file-target', name, detail: 'file: target does not exist: ' + target + ' (police symlink convention broken?)' })
    }
  }
  return findings
}

/**
 * Audit packs completeness: every plus-line member version an edition pins needs a tarball in packs
 * so the apply-path repoint resolves it locally instead of failing on an unpublished registry version.
 * @param opts - edition manifests (name→manifest), packs dir, the plus-line member name set.
 * @returns {Array<{kind:string, name:string, detail:string}>} findings; empty when complete.
 */
export function auditPacksCompleteness({ editionManifests, packsDir, memberNames }) {
  const findings = []
  const present = new Set(existsSync(packsDir) ? readdirSync(packsDir) : [])
  const seen = new Set()
  for (const manifest of Object.values(editionManifests)) {
    for (const [name, spec] of Object.entries(manifest.dependencies ?? {})) {
      if (!memberNames.has(name) || typeof spec !== 'string') continue
      if (!/^\d/u.test(spec)) continue // file:/npm:/range specs are not registry-version pins
      const key = name + '@' + spec
      if (seen.has(key)) continue
      seen.add(key)
      const filename = packFilename(name, spec)
      if (!present.has(filename)) {
        findings.push({ kind: 'missing-pack', name, detail: 'edition pins ' + key + ' but packs has no ' + filename + '; apply-path repoint would fail on the unpublished version' })
      }
    }
  }
  return findings
}

/** Read the distribution manifest and its declared editions from the source checkout. */
function readDistribution(root) {
  const distribution = resolve(root, 'packages/bundle/plus')
  const manifest = JSON.parse(readFileSync(join(distribution, 'package.json'), 'utf8'))
  const editions = Object.keys(manifest.dshPlus?.editions ?? {})
  return { distribution, manifest, editions }
}

/** Extract the shipped per-edition lockfile manifests out of the packed dist tarball. */
function readShippedEditions(tarballPath, editions) {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-rehearse-lockfile-'))
  try {
    execFileSync('tar', ['-xzf', tarballPath, '-C', scratch], { stdio: 'inherit' })
    const pkgRoot = join(scratch, 'package')
    const manifests = {}
    for (const edition of editions) {
      const manifestPath = join(pkgRoot, 'profile-lockfile', edition, 'package.json')
      const lockPath = join(pkgRoot, 'profile-lockfile', edition, 'pnpm-lock.yaml')
      if (!existsSync(manifestPath) || !existsSync(lockPath)) {
        throw new Error('rehearse-release: dist tarball missing profile-lockfile/' + edition + '/{package.json,pnpm-lock.yaml}')
      }
      manifests[edition] = JSON.parse(readFileSync(manifestPath, 'utf8'))
    }
    return manifests
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * Run the rehearsal conductor. Exported for specs; `opts.run` injects the command runner so a spec
 * never builds, packs, boots, or publishes.
 * @param opts - root, out dir, editions, registry, flags, injected run/log.
 * @returns {Promise<{status:string, phases:Array, findings:Array}>} the rehearsal outcome.
 */
export async function rehearse(opts) {
  const {
    root = rootDir, out, editions: wanted, registry = REGISTRY,
    skipBoot = false, skipFrozenApply = false, withTurn = false, skipBuild = false, dryRun = false,
    run = attempt, log = console.log,
  } = opts
  const { distribution, manifest, editions: declared } = readDistribution(root)
  const editions = wanted ?? declared
  if (editions.length === 0) throw new Error('rehearse-release: the distribution declares no editions')
  const outDir = resolve(out ?? join(root, '.rehearse-release'))
  const packsDir = join(outDir, 'packs')
  const carrierName = manifest.name
  const members = [...pluginDirectories(root), ...plusMemberDirectories(root)]
  const memberNames = new Set(members.map(m => m.name))
  const phases = []
  const findings = []

  const record = (id, status, phaseFindings = []) => {
    phases.push({ id, status, findings: phaseFindings })
    findings.push(...phaseFindings.map(f => ({ ...f, phase: id })))
    log('rehearse-release: phase ' + id + ' ' + status + (phaseFindings.length > 0 ? ' (' + phaseFindings.length + ' finding(s))' : ''))
  }
  const runCommand = (args, env) => {
    const result = run(process.execPath, args, { cwd: root, env: { ...process.env, ...(env ?? {}) } })
    if (result.status !== 0) {
      throw new Error('exit ' + String(result.status) + ': ' + args.join(' ') + '\n' + (result.stderr || result.stdout || '').split('\n').slice(-12).join('\n'))
    }
    return result
  }
  const runGated = (tier, args, env) => {
    const result = run('bash', [resolve(root, 'scripts/deploy/serial-heavy.sh'), tier, ...args], { cwd: root, env: { ...process.env, ...(env ?? {}) } })
    if (result.status !== 0) {
      throw new Error('exit ' + String(result.status) + ': ' + args.join(' ') + '\n' + (result.stderr || result.stdout || '').split('\n').slice(-12).join('\n'))
    }
    return result
  }

  if (dryRun) {
    log('rehearse-release: dry run; editions ' + editions.join(', ') + '; ' + members.length + ' member(s); out ' + outDir)
    return { status: 'dry-run', phases: [], findings: [] }
  }
  mkdirSync(packsDir, { recursive: true })

  // Phase 1 — pack every plus-line member; collect each failure rather than stopping at the first.
  const memberFailures = []
  for (const member of members) {
    const destination = join(packsDir, packFilename(member.name, member.version))
    try {
      runCommand([resolve(here, 'plugins/publish-package.mjs'), '--dir', member.dir, '--dry-run', '--pack-out', destination])
    } catch (error) {
      memberFailures.push({ kind: 'member-pack-failed', name: member.name, detail: String(error.message) })
    }
  }
  record('pack-members', memberFailures.length > 0 ? 'failed' : 'passed', memberFailures)

  // Phase 2 — build and pack the distribution; its tarball carries the per-edition lockfiles.
  const distTarball = join(packsDir, packFilename(carrierName, manifest.version))
  let distOk = false
  try {
    const args = [resolve(here, 'publish-plus.mjs'), '--dry-run', '--pack-out', distTarball]
    if (skipBuild) args.push('--skip-build')
    runCommand(args)
    distOk = existsSync(distTarball)
    if (!distOk) throw new Error('publish-plus produced no tarball at ' + distTarball)
    record('pack-dist', 'passed')
  } catch (error) {
    record('pack-dist', 'failed', [{ kind: 'dist-pack-failed', name: carrierName, detail: String(error.message) }])
  }

  // Phases 3 and 4 need the shipped lockfiles; block them when the dist tarball is absent.
  let shipped = {}
  if (distOk) {
    try {
      shipped = readShippedEditions(distTarball, editions)
      const auditFindings = []
      for (const edition of editions) {
        auditFindings.push(...auditEditionManifest({ manifest: shipped[edition], carrierName, distributionDir: distribution }).map(f => ({ ...f, detail: '[' + edition + '] ' + f.detail })))
      }
      record('lockfile-audit', auditFindings.length > 0 ? 'failed' : 'passed', auditFindings)
    } catch (error) {
      record('lockfile-audit', 'failed', [{ kind: 'lockfile-read-failed', detail: String(error.message) }])
    }
    const completeness = auditPacksCompleteness({ editionManifests: shipped, packsDir, memberNames })
    record('packs-complete', completeness.length > 0 ? 'failed' : 'passed', completeness)
  } else {
    record('lockfile-audit', 'blocked')
    record('packs-complete', 'blocked')
  }

  // Phase 5 — registry-flow frozen consumption: the consolidated defect-family inventory specs
  // once, then the full apply chain per edition against the packed dist tarball. The online
  // boot-smoke below re-resolves with npm; this phase consumes the shipped frozen lockfile the
  // way a consumer build does, so the six 2026-12-14 defect families surface here in one pass.
  let frozenOk = false
  if (skipFrozenApply) {
    record('frozen-apply', 'skipped')
    frozenOk = true
  } else if (!distOk) {
    record('frozen-apply', 'blocked')
  } else {
    const frozenFailures = []
    try {
      const inventory = JSON.parse(readFileSync(resolve(root, 'scripts/deploy/registry-flow-inventory.json'), 'utf8'))
      const specFiles = [...new Set(inventory.families.flatMap(family => family.specs.map(spec => spec.file)))]
      runGated('--light', ['pnpm', 'exec', 'vitest', 'run', ...specFiles, '--maxWorkers=1'])
    } catch (error) {
      frozenFailures.push({ kind: 'inventory-spec-failed', detail: String(error.message) })
    }
    // The inventory specs are the cheap precondition: a red family means a fix or its negative
    // control already drifted, so the heavy per-edition rehearsal would only re-prove it.
    if (frozenFailures.length === 0) {
      for (const edition of editions) {
        const evidenceOut = join(outDir, 'frozen-apply-' + edition + '.json')
        const args = [resolve(here, '../deploy/registry-frozen-apply.mjs'), '--tarball', distTarball,
          '--edition', edition, '--registry', registry, '--repo', root, '--evidence-out', evidenceOut]
        if (!withTurn) args.push('--skip-turn')
        try {
          runCommand(args)
        } catch (error) {
          frozenFailures.push({ kind: 'frozen-apply-failed', name: edition, detail: String(error.message) })
        }
      }
    }
    record('frozen-apply', frozenFailures.length > 0 ? 'failed' : 'passed', frozenFailures)
    frozenOk = frozenFailures.length === 0
  }

  // Phase 6 — isolated boot per edition; the 303 launch-token exchange semantics live in the gate.
  if (skipBoot) {
    record('boot-smoke', 'skipped')
  } else if (!distOk || !frozenOk) {
    record('boot-smoke', 'blocked')
  } else {
    const bootFailures = []
    for (const edition of editions) {
      const evidenceOut = join(outDir, 'boot-' + edition + '.json')
      const args = [resolve(here, '../deploy/registry-boot-smoke.mjs'), '--tarball', distTarball, '--packs', packsDir,
        '--edition', edition, '--registry', registry, '--evidence-out', evidenceOut]
      if (!withTurn) args.push('--skip-turn')
      try {
        runCommand(args)
      } catch (error) {
        bootFailures.push({ kind: 'boot-failed', name: edition, detail: String(error.message) })
      }
    }
    record('boot-smoke', bootFailures.length > 0 ? 'failed' : 'passed', bootFailures)
  }

  // Phase 7 — publication plan plus the evidence/digest joins a real publish enforces.
  if (!frozenOk) {
    record('publish-plan', 'blocked')
  } else {
    try {
      runCommand([resolve(here, 'release-wave.mjs'), '--dry-run'])
      if (distOk && !skipBoot) {
        for (const edition of editions) {
          const evidenceOut = join(outDir, 'boot-' + edition + '.json')
          if (existsSync(evidenceOut)) verifyBootSmokeEvidence(evidenceOut, distTarball)
        }
      }
      if (distOk && !skipFrozenApply) {
        for (const edition of editions) {
          const evidenceOut = join(outDir, 'frozen-apply-' + edition + '.json')
          if (existsSync(evidenceOut)) verifyFrozenApplyEvidence(evidenceOut, distTarball)
        }
      }
      record('publish-plan', 'passed')
    } catch (error) {
      record('publish-plan', 'failed', [{ kind: 'publish-plan-failed', detail: String(error.message) }])
    }
  }

  const failed = phases.some(p => p.status === 'failed' || p.status === 'blocked')
  const status = failed ? 'failed' : 'passed'
  log('rehearse-release: ' + status.toUpperCase() + '; ' + findings.length + ' finding(s) across ' + phases.length + ' phase(s); artifacts ' + outDir)
  return { status, phases, findings }
}

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]; const value = argv[i + 1]
    if (arg === '--out') { opts.out = resolve(value); i += 1; continue }
    if (arg === '--editions') { opts.editions = value.split(',').map(s => s.trim()).filter(Boolean); i += 1; continue }
    if (arg === '--registry') { opts.registry = value; i += 1; continue }
    if (arg === '--skip-boot') { opts.skipBoot = true; continue }
    if (arg === '--skip-frozen-apply') { opts.skipFrozenApply = true; continue }
    if (arg === '--with-turn') { opts.withTurn = true; continue }
    if (arg === '--skip-build') { opts.skipBuild = true; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    throw new Error('rehearse-release: unknown option ' + arg)
  }
  return opts
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  rehearse(parseArgs(process.argv.slice(2))).then(result => {
    process.exit(result.status === 'passed' || result.status === 'dry-run' ? 0 : 1)
  }).catch(error => {
    console.error('rehearse-release: ' + String(error?.message ?? error))
    process.exit(1)
  })
}
