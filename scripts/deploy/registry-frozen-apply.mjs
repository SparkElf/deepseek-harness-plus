#!/usr/bin/env node
/**
 * Release pre-gate: rehearse the registry-flow frozen consumption of a candidate Plus tarball.
 *
 * The online boot-smoke installs with npm re-resolution and the pack rehearsal boots a packed
 * tarball; neither consumes the per-edition profile lockfile the distribution ships through the
 * `dsh-plus apply` chain. The 2026-12-14 personal-next-batch wave exposed six defects in exactly
 * that blind spot — pnpmfile checksum double template (F1), stale tsbuildinfo emit (F2),
 * unmaterialized thirdPartyPatches (F3), fetch before materialization (F4), hoisted fetch ENOENT
 * plus carrier .ignored (F5), projectBundleVersions carrier resolution (F6) — one production
 * publish at a time. This gate runs the whole consumption chain once against the candidate
 * tarball in an isolated DSH_HOME, with the registry builder's semantics
 * (build-personal-release.sh): clone the official sourceBase, skeleton the profile, stage the
 * carrier, copy the shipped lockfile, apply under the heavy resource gate, assert the frozen
 * consumption facts, verify the deploy pins, and boot/turn/recover through the shared boot-smoke
 * owner. The defect-family negative controls live in the specs the registry-flow inventory
 * manifest consolidates (registry-flow-inventory.json); this gate's own rejection paths are
 * proven by registry-frozen-apply.spec.mjs.
 *
 * Usage:
 *   node scripts/deploy/registry-frozen-apply.mjs --tarball <plus.tgz> [options]
 *
 * Options:
 *   --edition <name>      edition whose shipped lockfile to consume (default personal).
 *   --registry <url>      registry the mirror source install and profile fetch resolve from
 *                         (default npmjs; the mainland host passes npmmirror).
 *   --repo <dir>          fork repository holding the official sourceBase revision and the built
 *                         plus CLI (default this checkout).
 *   --home <dir>          isolated DSH_HOME mirror (default a fresh temp dir, removed on exit).
 *   --port <n>            web port (default an atomically allocated loopback port).
 *   --turn-task <path>    verify-kit turn task (default the sibling registry-boot-smoke-turn.mjs).
 *   --skip-turn           skip the real model turn (keyless boot/recovery subset).
 *   --keep                keep the isolated mirror for inspection.
 *   --evidence-out <path> write the green-run evidence JSON here (consumed by publish-plus).
 *
 * The shipped lockfile pins registry versions, so every edition pin must already be published
 * (the same precondition as the host lockfile generation); the online boot-smoke's packs repoint
 * is not this gate's path. Run the gate without an outer serial-heavy --heavy wrapper: it gates
 * its own heavy steps (apply, post-apply build) and an outer heavy lock would deadlock the inner.
 *
 * The pure helpers (verifyFrozenApplyEvidence, assertFrozenConsumption, pnpmfileChecksumOf,
 * lockfilePnpmfileChecksum, editionProfileName) are exported so the spec can prove each rejection
 * with a negative control without a registry, a mirror build, or a model key.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { allocatePort, bootTurnRecovery, verifyCandidateBundle, verifyGateEvidence } from './registry-boot-smoke.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(here, '..', '..')
const REGISTRY = process.env.DSH_PUBLISH_REGISTRY ?? 'https://registry.npmjs.org'

/**
 * The profile directory name an edition materializes: the edition's own profile fact, else plus.
 * @param manifest - the candidate distribution manifest.
 * @param edition - edition id the gate consumes.
 * @returns the profile directory name under <DSH_HOME>/profiles/.
 */
export function editionProfileName(manifest, edition) {
  const editions = manifest.dshPlus?.editions ?? {}
  if (editions[edition] === undefined) {
    throw new Error('registry-frozen-apply: candidate declares no edition ' + edition + '; declared: ' + (Object.keys(editions).join(', ') || '(none)'))
  }
  return editions[edition].profile ?? 'plus'
}

/**
 * The sha256-base64 checksum pnpm records for a profile's .pnpmfile.cjs bytes.
 * @param profileDirectory - profile root whose .pnpmfile.cjs the frozen install validates.
 * @returns the `sha256-<base64>` spelling pnpm writes into pnpmfileChecksum.
 */
export function pnpmfileChecksumOf(profileDirectory) {
  const pnpmfile = join(profileDirectory, '.pnpmfile.cjs')
  if (!existsSync(pnpmfile)) throw new Error('registry-frozen-apply: profile has no .pnpmfile.cjs at ' + pnpmfile)
  return 'sha256-' + createHash('sha256').update(readFileSync(pnpmfile)).digest('base64')
}

/**
 * The pnpmfileChecksum a lockfile records, or undefined when it records none.
 * @param lockText - pnpm-lock.yaml text.
 * @returns the recorded checksum string, or undefined.
 */
export function lockfilePnpmfileChecksum(lockText) {
  const match = /^pnpmfileChecksum:\s*(\S+)\s*$/mu.exec(String(lockText))
  return match === null ? undefined : match[1]
}

/**
 * Assert the frozen consumption facts on an applied profile. Each assertion pins one defect
 * family from the 2026-12-14 wave; a red assertion names the family so the report points at the
 * fix rather than at a generic install failure.
 *
 * @param opts - profileDirectory, shippedLockfileDirectory (the tarball's profile-lockfile/<edition>),
 *   carrierName, carrierVersion, npmPatchTargets (thirdPartyPatches npm targets the edition installs).
 * @returns the assertion results the evidence records.
 */
export function assertFrozenConsumption({ profileDirectory, shippedLockfileDirectory, carrierName, carrierVersion, npmPatchTargets = [] }) {
  // The shipped lockfile must survive the apply chain byte-for-byte: a re-resolve or a
  // composition rewrite means the frozen install did not consume what the tarball ships.
  const shippedLock = readFileSync(join(shippedLockfileDirectory, 'pnpm-lock.yaml'))
  const profileLockPath = join(profileDirectory, 'pnpm-lock.yaml')
  if (!existsSync(profileLockPath)) {
    throw new Error('registry-frozen-apply: profile has no pnpm-lock.yaml after apply (shipped lockfile not consumed)')
  }
  if (!shippedLock.equals(readFileSync(profileLockPath))) {
    throw new Error('registry-frozen-apply: profile lockfile differs from the shipped lockfile (frozen install re-resolved or composition rewrote it)')
  }
  // F1: the consumer pnpmfile must match the checksum the shipped lockfile records; a generation/
  // consumption template fork is refused by pnpm itself, and the gate refuses it here too.
  const recorded = lockfilePnpmfileChecksum(shippedLock.toString('utf8'))
  if (recorded === undefined) throw new Error('registry-frozen-apply: shipped lockfile records no pnpmfileChecksum')
  const actual = pnpmfileChecksumOf(profileDirectory)
  if (recorded !== actual) {
    throw new Error('registry-frozen-apply: pnpmfileChecksum mismatch (F1 double template): lockfile ' + recorded + ' != consumer ' + actual)
  }
  // F3: patchedDependencies must be present and every payload materialized on disk; a fetch
  // before materialization (F4) is refused by pnpm, and a missing payload is refused here.
  const workspace = parseYaml(readFileSync(join(profileDirectory, 'pnpm-workspace.yaml'), 'utf8')) ?? {}
  const patched = workspace.patchedDependencies ?? {}
  const patchedKeys = Object.keys(patched)
  for (const target of npmPatchTargets) {
    if (!patchedKeys.some(key => key.startsWith(target + '@'))) {
      throw new Error('registry-frozen-apply: patchedDependencies missing npm patch target ' + target + ' (F3 generation-time materialization)')
    }
  }
  for (const [key, rel] of Object.entries(patched)) {
    if (typeof rel !== 'string' || !existsSync(resolve(profileDirectory, rel))) {
      throw new Error('registry-frozen-apply: patchedDependencies payload missing for ' + key + ': ' + String(rel))
    }
  }
  // F5: the staged carrier must be back at its node_modules path with the tarball's version;
  // a frozen install moves it to .ignored and apply's restoreStagedCarrier brings it back.
  const carrierManifestPath = join(profileDirectory, 'node_modules', carrierName, 'package.json')
  if (!existsSync(carrierManifestPath)) {
    throw new Error('registry-frozen-apply: carrier ' + carrierName + ' missing after apply (F5 .ignored not restored)')
  }
  const carrierManifest = JSON.parse(readFileSync(carrierManifestPath, 'utf8'))
  if (carrierManifest.version !== carrierVersion) {
    throw new Error('registry-frozen-apply: restored carrier version ' + String(carrierManifest.version) + ' != tarball ' + carrierVersion)
  }
  // F6: the bundle lock must carry the carrier row projectBundleVersions resolved from the
  // staged manifest; an absent row means the carrier was not present at lock time.
  const lockPath = join(profileDirectory, '.dsh-plus', 'patchset.lock.json')
  if (!existsSync(lockPath)) throw new Error('registry-frozen-apply: apply wrote no patchset.lock.json')
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'))
  const row = (lock.profile?.bundles ?? []).find(entry => entry.name === carrierName)
  if (row === undefined) {
    throw new Error('registry-frozen-apply: bundle lock has no carrier row for ' + carrierName + ' (F6 projectBundleVersions resolution)')
  }
  if (row.version !== carrierVersion) {
    throw new Error('registry-frozen-apply: bundle lock carrier version ' + String(row.version) + ' != tarball ' + carrierVersion)
  }
  return {
    lockfileConsumed: true,
    pnpmfileChecksumMatch: true,
    patchedDependenciesMaterialized: true,
    patchedDependenciesCount: patchedKeys.length,
    carrierRestored: true,
    bundleLockCarrierVersion: row.version,
  }
}

/**
 * Verify a green-run frozen-apply evidence file authorizes publishing this exact tarball.
 *
 * publish-plus calls this beside verifyBootSmokeEvidence before a real publication: the evidence
 * must name the packed tarball's SHA-256, record every frozen consumption assertion green, a clean
 * boot, an ok recovery, and a turn that passed or was explicitly skipped. A mismatched digest, a
 * red assertion, or a lost session refuses the publish, so a stale or failed gate run cannot
 * authorize a different bundle.
 *
 * @param evidencePath - the JSON file the gate wrote on green.
 * @param tarballPath - the packed tarball about to be published.
 * @returns the parsed evidence.
 */
export function verifyFrozenApplyEvidence(evidencePath, tarballPath) {
  const evidence = verifyGateEvidence(evidencePath, tarballPath, 'registry-frozen-apply')
  if (evidence.flow !== 'registry-frozen-apply') {
    throw new Error('registry-frozen-apply: evidence is not a frozen-apply run')
  }
  const assertions = evidence.assertions ?? {}
  for (const key of ['lockfileConsumed', 'pnpmfileChecksumMatch', 'patchedDependenciesMaterialized', 'carrierRestored', 'deployPinsOk']) {
    if (assertions[key] !== true) {
      throw new Error('registry-frozen-apply: evidence records a failed or missing assertion ' + key)
    }
  }
  if (typeof assertions.bundleLockCarrierVersion !== 'string' || assertions.bundleLockCarrierVersion === '') {
    throw new Error('registry-frozen-apply: evidence records no resolved carrier bundle version')
  }
  return evidence
}

function parseArgs(argv) {
  const args = { edition: 'personal', registry: REGISTRY, skipTurn: false, keep: false }
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i]
    if (key === '--skip-turn') { args.skipTurn = true; continue }
    if (key === '--keep') { args.keep = true; continue }
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) throw new Error('registry-frozen-apply: missing value for ' + key)
    const name = key.slice(2)
    if (name === 'tarball') args.tarball = resolve(value)
    else if (name === 'registry') args.registry = value
    else if (name === 'repo') args.repo = resolve(value)
    else if (name === 'edition') args.edition = value
    else if (name === 'home') args.home = resolve(value)
    else if (name === 'port') args.port = Number(value)
    else if (name === 'turn-task') args.turnTask = resolve(value)
    else if (name === 'evidence-out') args.evidenceOut = resolve(value)
    else throw new Error('registry-frozen-apply: unknown option ' + key)
    i += 1
  }
  if (args.tarball === undefined) throw new Error('registry-frozen-apply: --tarball is required')
  return args
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const repo = args.repo ?? rootDir
  const stagingDir = mkdtempSync(join(tmpdir(), 'dsh-frozen-apply-'))
  const home = args.home ?? mkdtempSync(join(tmpdir(), 'dsh-frozen-apply-home-'))
  const port = args.port ?? await allocatePort()
  let exitCode = 0
  try {
    // Phase 1 — the bytes are installable and carry the edition's shipped lockfile.
    console.log('== phase 1: verify candidate bundle')
    const manifest = verifyCandidateBundle(args.tarball, stagingDir)
    const edition = args.edition
    const profileName = editionProfileName(manifest, edition)
    const candidateRoot = join(stagingDir, 'candidate', 'package')
    const shippedDir = join(candidateRoot, 'profile-lockfile', edition)
    for (const file of ['pnpm-lock.yaml', 'package.json']) {
      if (!existsSync(join(shippedDir, file))) {
        throw new Error('registry-frozen-apply: candidate tarball ships no profile-lockfile/' + edition + '/' + file + '; the frozen consumption chain cannot run')
      }
    }
    const revision = manifest.dshPlus?.sourceBase?.revision
    if (typeof revision !== 'string' || revision === '') throw new Error('registry-frozen-apply: candidate declares no dshPlus.sourceBase.revision')
    const cliBin = resolve(repo, 'packages/bundle/plus/lib/bin.js')
    if (!existsSync(cliBin)) throw new Error('registry-frozen-apply: ' + cliBin + ' is missing; build packages/bundle/plus first')

    // Phase 2 — isolated mirror at the pinned official revision (the builder's bare-commit fetch).
    console.log('== phase 2: clone official sourceBase ' + revision + ' into ' + home)
    mkdirSync(home, { recursive: true })
    execFileSync('git', ['init', '-q', home], { stdio: 'inherit' })
    execFileSync('git', ['-C', home, 'remote', 'add', 'origin', 'file://' + repo], { stdio: 'inherit' })
    execFileSync('git', ['-C', home, 'fetch', '--depth', '1', '--upload-pack=git -c uploadpack.allowAnySHA1InWant=true upload-pack', 'origin', revision], { stdio: 'inherit' })
    execFileSync('git', ['-C', home, 'checkout', '-q', 'FETCH_HEAD'], { stdio: 'inherit' })
    const head = execFileSync('git', ['-C', home, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    if (head !== revision) throw new Error('registry-frozen-apply: mirror HEAD ' + head + ' != sourceBase ' + revision)

    // Phase 3 — skeleton profile through the built plus CLI, isolated home, registry env. The
    // skeleton pnpmfile carries the live roster of the mirror so the shipped-lockfile fetch sees
    // the same bytes apply rewrites (the builder's --dsh-root seeding).
    console.log('== phase 3: skeleton profile edition=' + edition)
    const registryEnv = {
      ...process.env,
      DSH_HOME: home,
      DSH_PLUS_REGISTRY: args.registry,
      npm_config_registry: args.registry,
      PNPM_CONFIG_REGISTRY: args.registry,
    }
    execFileSync(process.execPath, [cliBin, 'install', '--edition', edition, '--dry-run', '--dsh-root', home], { cwd: home, env: registryEnv, stdio: 'inherit' })
    const profileDirectory = join(home, 'profiles', profileName)

    // Phase 4 — stage the carrier and copy the shipped lockfile (registry branch semantics). The
    // shipped package.json replaces the skeleton manifest: it excludes the carrier self-pin, so
    // the frozen install treats the staged carrier as extraneous and apply restores it afterwards.
    console.log('== phase 4: stage carrier + shipped lockfile')
    const carrierDirectory = join(profileDirectory, 'node_modules', manifest.name)
    mkdirSync(carrierDirectory, { recursive: true })
    execFileSync('tar', ['-xzf', args.tarball, '--strip-components=1', '-C', carrierDirectory], { stdio: 'inherit' })
    copyFileSync(join(shippedDir, 'pnpm-lock.yaml'), join(profileDirectory, 'pnpm-lock.yaml'))
    copyFileSync(join(shippedDir, 'package.json'), join(profileDirectory, 'package.json'))

    // Phase 5 — the apply chain in two phases, mirroring the team image flow: the source phase
    // applies the reviewed dsh-source patches and builds, so the profile phase enumerates the
    // patched official roster (the shipped lockfile's pnpmfileChecksum) before its frozen install.
    const serialHeavy = resolve(rootDir, 'scripts/deploy/serial-heavy.sh')
    console.log('== phase 5: dsh-plus apply --source-only (heavy: source patches, official build)')
    const sourceApply = spawnSync('bash', [serialHeavy, '--heavy', process.execPath, cliBin, 'apply', '--dsh-root', home, '--edition', edition, '--source-only'], { cwd: profileDirectory, env: registryEnv, stdio: 'inherit' })
    if (sourceApply.error !== undefined) throw sourceApply.error
    if (sourceApply.status !== 0) throw new Error('registry-frozen-apply: dsh-plus apply --source-only failed exit ' + String(sourceApply.status))
    console.log('== phase 5b: dsh-plus apply --skip-build (heavy: pnpmfile roster, frozen install, links)')
    const profileApply = spawnSync('bash', [serialHeavy, '--heavy', process.execPath, cliBin, 'apply', '--dsh-root', home, '--edition', edition, '--skip-build'], { cwd: profileDirectory, env: registryEnv, stdio: 'inherit' })
    if (profileApply.error !== undefined) throw profileApply.error
    if (profileApply.status !== 0) throw new Error('registry-frozen-apply: dsh-plus apply --skip-build failed exit ' + String(profileApply.status))

    // Phase 6 — the frozen consumption assertions (the six defect families).
    console.log('== phase 6: frozen consumption assertions')
    const shippedManifest = JSON.parse(readFileSync(join(shippedDir, 'package.json'), 'utf8'))
    const npmPatchTargets = (manifest.dshPlus?.thirdPartyPatches ?? [])
      .filter(patch => patch.target?.kind === 'npm' && shippedManifest.dependencies?.[patch.target.name] !== undefined)
      .map(patch => patch.target.name)
    const assertions = assertFrozenConsumption({
      profileDirectory,
      shippedLockfileDirectory: shippedDir,
      carrierName: manifest.name,
      carrierVersion: manifest.version,
      npmPatchTargets,
    })

    // Phase 7 — post-apply link repair and official brand verification, then the deploy pin guard.
    console.log('== phase 7: post-apply build + check-deploy-pins')
    execFileSync('bash', [resolve(rootDir, 'scripts/deploy/dsh-plus-build'), '--post-apply', home], { cwd: home, env: { ...process.env, DSH_HOME: home }, stdio: 'inherit' })
    // The launcher reads cordis.yml as the profile root; the skeleton seeds cordis.patch.yml and
    // the builder writes cordis.yml after apply. Isolation keeps the seeded user layer instead of
    // copying a serving profile's layer into the rehearsal.
    const cordisRoot = join(profileDirectory, 'cordis.yml')
    if (!existsSync(cordisRoot)) {
      writeFileSync(cordisRoot, [
        '# dsh profile root — an empty entry list. The tree is composed as patches:',
        "# each bundle in package.json's dsh.profile.bundles, then cordis.patch.yml, then any",
        '# --patch overlays. Edit cordis.patch.yml, not this file.',
        '[]',
        '',
      ].join('\n'))
    }
    execFileSync(process.execPath, [resolve(rootDir, 'scripts/deploy/check-deploy-pins.mjs'), '--profile', profileDirectory, '--json'], { cwd: home, env: { ...process.env, DSH_HOME: home }, stdio: 'inherit' })
    assertions.deployPinsOk = true

    // Phases 8–10 — boot, real turn, and restart recovery through the shared boot-smoke owner.
    const { health, turn, sessionsBefore } = await bootTurnRecovery({
      home, profile: profileName, port, stagingDir, skipTurn: args.skipTurn, turnTask: args.turnTask, rootDir,
    })

    const evidence = {
      flow: 'registry-frozen-apply',
      tarballSha256: createHash('sha256').update(readFileSync(args.tarball)).digest('hex'),
      edition,
      registry: args.registry,
      sourceBaseRevision: revision,
      assertions,
      bootHealthOk: true,
      typertErrors: health.typertErrors,
      pluginSkips: health.pluginSkips,
      turn,
      recoveryOk: true,
      sessionsBefore,
      timestamp: new Date().toISOString(),
    }
    if (args.evidenceOut !== undefined) {
      mkdirSync(dirname(args.evidenceOut), { recursive: true })
      writeFileSync(args.evidenceOut, JSON.stringify(evidence, null, 2) + '\n')
      console.log('== evidence written: ' + args.evidenceOut)
    }
    console.log('REGISTRY-FROZEN-APPLY-PASS edition=' + edition + ' turn=' + turn)
  } catch (error) {
    exitCode = 1
    console.error('REGISTRY-FROZEN-APPLY-FAIL: ' + (error instanceof Error ? error.message : String(error)))
    const logPath = join(stagingDir, 'web.log')
    if (existsSync(logPath)) console.error(readFileSync(logPath, 'utf8').split('\n').slice(-20).join('\n'))
  } finally {
    if (!args.keep) {
      rmSync(stagingDir, { recursive: true, force: true })
      if (args.home === undefined) rmSync(home, { recursive: true, force: true })
    } else {
      console.log('kept home=' + home + ' staging=' + stagingDir)
    }
  }
  process.exit(exitCode)
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
