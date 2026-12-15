#!/usr/bin/env node
/**
 * Pre-merge rehearsal of the team image install chain (governance proposal B).
 *
 * An install-chain change (apply, profile install graph, pnpmfile template, shipped-lockfile
 * generator, image apply entry, plus-cli-src Dockerfile, profile lockfiles) used to reach the
 * production image batch unexercised: since #931 no full team-image build ran before merge, so
 * every install defect surfaced one serial fix-build-retry round at release time. This entry
 * runs the whole image chain once against the candidate checkout before merge:
 *
 *   1 preflight      clean tracked tree (evidence binds to HEAD), docker present, base image
 *                    present, distribution version and sourceBase pin read and cross-checked.
 *   2 pack-dist      publish-plus.mjs --dry-run --pack-out: the single-source builder packs the
 *                    candidate carrier with per-edition lockfiles (exercising the generator and
 *                    the pnpmfile template), or --tarball reuses an already-packed candidate.
 *   3 prepare-inputs prepare-inputs.sh --public with a file:// source repository: dsh-src.tar.gz
 *                    is cut from the local checkout at the pinned sourceBase revision, vendor
 *                    tarballs verified against inputs.lock.json, carrier staged and verified.
 *   4 image-build    the base image is aliased into the rehearsal namespace and
 *                    build-workspace-final.sh runs SKIP_BASE=1: plus-cli-src source phase
 *                    (apply --source-only), profile phase (apply --skip-build, frozen install,
 *                    carrier restore), stage gates, runtime layer.
 *   5 verify         verify-runtime-paths.sh (entry/symlink/root proof) and
 *                    verify-workspace-image.mjs (in-image boot, sidecar, routes, plugin mount).
 *   6 evidence       JSON binding HEAD sha, carrier sha256, base/plus/final image ids, phase
 *                    results and timings; archived under $DSH_HOME/evidence/gov-b-image-gate/.
 *
 * A failed or blocked phase exits non-zero: the rehearsal is red and the change must not merge.
 * --post-status additionally posts the `Install-chain rehearsal` commit status for the repo HEAD
 * through gh (success when green, failure when red), which is the context the master ruleset's
 * third required check consumes once the user approves that ruleset change. The ci.yml pr-scope
 * job posts the same context as pending for install-chain PRs and success for every other PR.
 *
 * The whole entry runs under the host resource gate; no new concurrency lock is introduced:
 *   /root/.dsh/serial-heavy.sh --heavy node scripts/deploy/rehearse-team-image.mjs [options]
 *
 * Options:
 *   --repo <dir>          Plus repo checkout (default: this script's repository)
 *   --base-image <ref>    Base image to reuse (default dataops-ai-workspace-plus-base:base-py312-trixie)
 *   --image-repo <name>   Rehearsal namespace (default dataops-ai-workspace-rehearsal; candidate
 *                         and production namespaces are refused)
 *   --tarball <path>      Reuse an already-packed candidate carrier instead of packing one
 *   --evidence-out <path> Evidence JSON destination (default $DSH_HOME/evidence/gov-b-image-gate/)
 *   --post-status         Post the commit status for the repo HEAD after the run
 *   --dry-run             Print the resolved plan; pack, build, verify, and post nothing
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { attempt } from '../release/release-wave.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const rootDir = resolve(here, '../..')

/** The commit-status context the ci.yml publisher and this entry share; the ruleset proposal requires it. */
export const INSTALL_CHAIN_STATUS_CONTEXT = 'Install-chain rehearsal'

/** Namespaces a rehearsal must never tag: production images and the candidate release-binding namespace. */
const FORBIDDEN_IMAGE_REPOS = ['dataops-ai-workspace', 'dataops-ai-workspace-plus-base']

/**
 * Read the distribution pins the image build consumes: carrier version, sourceBase revision,
 * and the committed upstream lock revision the build entry cross-checks.
 * @param {string} root - repository root.
 * @returns {{plusVersion:string, sourceRevision:string, lockRevision:string}} pins; empty strings when absent.
 */
export function readImagePins(root) {
  const manifest = JSON.parse(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8'))
  let lockRevision = ''
  const lockPath = join(root, 'downstream/upstream.lock.json')
  if (existsSync(lockPath)) lockRevision = JSON.parse(readFileSync(lockPath, 'utf8')).revision ?? ''
  return {
    plusVersion: manifest.version,
    sourceRevision: manifest.dshPlus?.sourceBase?.revision ?? '',
    lockRevision,
  }
}

/**
 * Parse the entry's command line.
 * @param {string[]} argv - arguments after the script path.
 * @returns {object} resolved options.
 */
export function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]; const value = argv[i + 1]
    if (arg === '--repo') { opts.repo = resolve(value); i += 1; continue }
    if (arg === '--base-image') { opts.baseImage = value; i += 1; continue }
    if (arg === '--image-repo') { opts.imageRepo = value; i += 1; continue }
    if (arg === '--tarball') { opts.tarball = resolve(value); i += 1; continue }
    if (arg === '--evidence-out') { opts.evidenceOut = resolve(value); i += 1; continue }
    if (arg === '--post-status') { opts.postStatus = true; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    throw new Error('rehearse-team-image: unknown option ' + arg)
  }
  return opts
}

/**
 * Run the rehearsal. Exported for specs; `opts.run` injects the command runner so a spec never
 * packs, builds, boots, or posts. File reads (manifests, tarball digests) still happen against
 * `opts.root`, so a spec points it at a fixture checkout.
 * @param {object} opts - root, baseImage, imageRepo, tarball, evidenceOut, postStatus, dryRun, run, log, now.
 * @returns {Promise<{status:string, phases:Array, evidence:object}>} the rehearsal outcome.
 */
export async function rehearseTeamImage(opts) {
  const {
    root = rootDir,
    baseImage = 'dataops-ai-workspace-plus-base:base-py312-trixie',
    imageRepo = 'dataops-ai-workspace-rehearsal',
    tarball: candidateTarball,
    evidenceOut,
    postStatus = false,
    dryRun = false,
    run = attempt,
    log = console.log,
    now = () => new Date(),
  } = opts
  const startedAt = now()
  const phases = []
  let head = ''
  const record = (id, status, detail = '') => {
    phases.push({ id, status, detail })
    log('rehearse-team-image: phase ' + id + ' ' + status + (detail ? ' (' + detail + ')' : ''))
  }
  const runCommand = (command, args, env) => {
    const result = run(command, args, { cwd: root, env: { ...process.env, ...(env ?? {}) } })
    if (result.status !== 0) {
      throw new Error('exit ' + String(result.status) + ': ' + command + ' ' + args.join(' ') + '\n' + (result.stderr || result.stdout || '').split('\n').slice(-12).join('\n'))
    }
    return result
  }
  const evidence = {
    schemaVersion: 1,
    gate: 'gov-b-install-chain-image-rehearsal',
    status: 'failed',
    startedAt: startedAt.toISOString(),
    finishedAt: '',
    repoRoot: root,
    repoHead: '',
    repoBranch: '',
    plusVersion: '',
    sourceRevision: '',
    carrierTarball: '',
    carrierSha256: '',
    baseImage,
    baseImageId: '',
    imageRepo,
    plusImageId: '',
    finalImageId: '',
    phases,
  }
  const finish = status => {
    evidence.status = status
    evidence.finishedAt = now().toISOString()
    if (evidenceOut !== undefined && status !== 'dry-run') {
      mkdirSync(dirname(evidenceOut), { recursive: true })
      writeFileSync(evidenceOut, JSON.stringify(evidence, null, 2) + '\n')
      log('rehearse-team-image: evidence ' + evidenceOut)
    }
    return { status, phases, evidence }
  }
  // Post the verdict for the exact head the evidence binds, then archive. A gh failure turns a
  // green run red: the required check must never read success without a posted status.
  const complete = status => {
    if (postStatus && status !== 'dry-run') {
      try {
        const remote = runCommand('git', ['remote', 'get-url', 'origin']).stdout.trim()
        const slug = remote.replace(/\.git$/u, '').replace(/^git@github\.com:/u, '').replace(/^https:\/\/github\.com\//u, '')
        const failedPhase = phases.find(phase => phase.status === 'failed')?.id ?? ''
        const description = status === 'passed'
          ? 'image rehearsal passed: carrier ' + evidence.carrierSha256.slice(0, 12) + ' head ' + head.slice(0, 12)
          : 'image rehearsal ' + status + (failedPhase ? ' at ' + failedPhase : '') + '; head ' + head.slice(0, 12)
        runCommand('gh', ['api', 'repos/' + slug + '/statuses/' + head, '-f', 'state=' + (status === 'passed' ? 'success' : 'failure'),
          '-f', 'context=' + INSTALL_CHAIN_STATUS_CONTEXT, '-f', 'description=' + description])
        record('post-status', 'passed', slug + '@' + head.slice(0, 12))
      } catch (error) {
        record('post-status', 'failed', String(error.message))
        status = 'failed'
      }
    }
    return finish(status)
  }

  if (imageRepo === '' || FORBIDDEN_IMAGE_REPOS.includes(imageRepo) || imageRepo.includes('candidate')) {
    record('preflight', 'failed', 'refusing namespace ' + JSON.stringify(imageRepo) + ': a rehearsal must not tag production images or write the candidate release binding')
    return complete('failed')
  }

  // Phase 1 — preflight. Every read here is cheap; a failure stops the entry before any heavy pack.
  const pins = readImagePins(root)
  evidence.plusVersion = pins.plusVersion
  evidence.sourceRevision = pins.sourceRevision
  const preflightProblems = []
  if (!/^\d+\.\d+\.\d+/u.test(pins.plusVersion)) preflightProblems.push('distribution version is not a concrete version: ' + pins.plusVersion)
  if (!/^[0-9a-f]{40}$/u.test(pins.sourceRevision)) preflightProblems.push('dshPlus.sourceBase.revision is not a 40-hex commit: ' + pins.sourceRevision)
  if (pins.lockRevision !== '' && pins.lockRevision !== pins.sourceRevision) {
    preflightProblems.push('dshPlus.sourceBase (' + pins.sourceRevision + ') != downstream/upstream.lock.json (' + pins.lockRevision + ')')
  }
  try {
    head = runCommand('git', ['rev-parse', 'HEAD']).stdout.trim()
    evidence.repoHead = head
    evidence.repoBranch = runCommand('git', ['rev-parse', '--abbrev-ref', 'HEAD']).stdout.trim()
    const dirty = runCommand('git', ['status', '--porcelain', '--untracked-files=no']).stdout.trim()
    if (dirty !== '') preflightProblems.push('tracked changes are uncommitted; the rehearsal binds evidence to HEAD, commit first:\n' + dirty)
    runCommand('docker', ['version', '--format', '{{.Server.Version}}'])
    evidence.baseImageId = runCommand('docker', ['image', 'inspect', baseImage, '--format', '{{.Id}}']).stdout.trim()
  } catch (error) {
    preflightProblems.push(String(error.message))
  }
  if (preflightProblems.length > 0) {
    if (!dryRun) {
      record('preflight', 'failed', preflightProblems.join('; '))
      for (const id of ['pack-dist', 'prepare-inputs', 'image-build', 'verify']) record(id, 'blocked')
      return complete('failed')
    }
    log('rehearse-team-image: dry run preflight problems (a real run would stop here):')
    for (const problem of preflightProblems) log('  - ' + problem)
  } else {
    record('preflight', 'passed', 'HEAD ' + head.slice(0, 12) + ' base ' + evidence.baseImageId.slice(0, 19))
  }

  const debianSuite = process.env.DEBIAN_SUITE ?? 'trixie'
  const baseRef = debianSuite === 'bookworm' ? imageRepo + ':base-py312' : imageRepo + ':base-py312-' + debianSuite
  const outDir = join(root, '.rehearse-team-image')
  const packedTarball = join(outDir, 'packs', 'sparkelf-dsh-plus-' + pins.plusVersion + '.tgz')
  const carrier = candidateTarball ?? packedTarball
  evidence.carrierTarball = carrier
  const prepareEnv = {
    DSH_SOURCE_REPOSITORY: 'file://' + root,
    DSH_SOURCE_REVISION: pins.sourceRevision,
    DSH_PLUS_VERSION: pins.plusVersion,
    DSH_PLUS_TARBALL: carrier,
  }
  const buildEnv = {
    SKIP_BASE: '1',
    IMAGE_REPOSITORY: imageRepo,
    DSH_PLUS_VERSION: pins.plusVersion,
    DSH_PLUS_TARBALL: carrier,
    DSH_SOURCE_REVISION: pins.sourceRevision,
    DEBIAN_SUITE: debianSuite,
    RELEASE_BINDING: 'off',
  }
  const verifyImage = imageRepo + ':local'

  if (dryRun) {
    log('rehearse-team-image: dry run; HEAD ' + head.slice(0, 12) + ' plus ' + pins.plusVersion + ' source ' + pins.sourceRevision)
    log('  pack-dist      : ' + (candidateTarball ? 'reuse ' + carrier : process.execPath + ' scripts/release/publish-plus.mjs --dry-run --pack-out ' + packedTarball))
    log('  prepare-inputs : bash images/workspace/scripts/prepare-inputs.sh --public ' + JSON.stringify(prepareEnv))
    log('  base alias     : docker tag ' + baseImage + ' ' + baseRef)
    log('  image-build    : bash images/workspace/scripts/build-workspace-final.sh ' + pins.plusVersion + ' ' + JSON.stringify(buildEnv))
    log('  verify         : bash images/workspace/scripts/verify-runtime-paths.sh --image ' + verifyImage + ' --expect-plus ' + pins.plusVersion)
    log('                 : ' + process.execPath + ' images/workspace/acceptance/verify-workspace-image.mjs --image ' + verifyImage + ' --pins-file images/workspace/context/profile-defaults/plugin-pins.json')
    log('  evidence       : ' + (evidenceOut ?? join(process.env.DSH_HOME ?? '/root/.dsh', 'evidence', 'gov-b-image-gate', 'rehearse-<stamp>.json')))
    return finish('dry-run')
  }

  // Phase 2 — pack the candidate carrier through the single-source publisher, or verify a reused one.
  let carrierOk = false
  try {
    if (candidateTarball !== undefined) {
      const manifest = JSON.parse(runCommand('tar', ['-xzOf', carrier, 'package/package.json']).stdout)
      if (manifest.name !== '@sparkelf/dsh-plus' || manifest.version !== pins.plusVersion) {
        throw new Error('reused tarball is ' + manifest.name + '@' + manifest.version + ', expected @sparkelf/dsh-plus@' + pins.plusVersion)
      }
    } else {
      mkdirSync(join(outDir, 'packs'), { recursive: true })
      runCommand(process.execPath, [resolve(root, 'scripts/release/publish-plus.mjs'), '--dry-run', '--pack-out', packedTarball])
      if (!existsSync(packedTarball)) throw new Error('publish-plus produced no tarball at ' + packedTarball)
    }
    evidence.carrierSha256 = createHash('sha256').update(readFileSync(carrier)).digest('hex')
    carrierOk = true
    record('pack-dist', 'passed', 'sha256 ' + evidence.carrierSha256.slice(0, 12))
  } catch (error) {
    record('pack-dist', 'failed', String(error.message))
  }

  // Phases 3–5 need the carrier; block them when packing failed.
  if (!carrierOk) {
    for (const id of ['prepare-inputs', 'image-build', 'verify']) record(id, 'blocked')
    return complete('failed')
  }
  try {
    runCommand('bash', [resolve(root, 'images/workspace/scripts/prepare-inputs.sh'), '--public'], prepareEnv)
    record('prepare-inputs', 'passed')
  } catch (error) {
    record('prepare-inputs', 'failed', String(error.message))
    for (const id of ['image-build', 'verify']) record(id, 'blocked')
    return complete('failed')
  }
  try {
    runCommand('docker', ['tag', baseImage, baseRef])
    runCommand('bash', [resolve(root, 'images/workspace/scripts/build-workspace-final.sh'), pins.plusVersion], buildEnv)
    evidence.plusImageId = runCommand('docker', ['image', 'inspect', imageRepo + ':plus-cli-py312-' + pins.plusVersion, '--format', '{{.Id}}']).stdout.trim()
    evidence.finalImageId = runCommand('docker', ['image', 'inspect', verifyImage, '--format', '{{.Id}}']).stdout.trim()
    record('image-build', 'passed', 'final ' + evidence.finalImageId.slice(0, 19))
  } catch (error) {
    record('image-build', 'failed', String(error.message))
    record('verify', 'blocked')
    return complete('failed')
  }
  try {
    runCommand('bash', [resolve(root, 'images/workspace/scripts/verify-runtime-paths.sh'), '--image', verifyImage, '--expect-plus', pins.plusVersion])
    runCommand(process.execPath, [resolve(root, 'images/workspace/acceptance/verify-workspace-image.mjs'), '--image', verifyImage,
      '--pins-file', resolve(root, 'images/workspace/context/profile-defaults/plugin-pins.json')])
    record('verify', 'passed')
  } catch (error) {
    record('verify', 'failed', String(error.message))
    return complete('failed')
  }
  return complete('passed')
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.evidenceOut === undefined) {
    const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
    opts.evidenceOut = join(process.env.DSH_HOME ?? '/root/.dsh', 'evidence', 'gov-b-image-gate', 'rehearse-' + stamp + '.json')
  }
  rehearseTeamImage(opts).then(result => {
    process.exit(result.status === 'passed' || result.status === 'dry-run' ? 0 : 1)
  }).catch(error => {
    console.error('rehearse-team-image: ' + String(error?.message ?? error))
    process.exit(1)
  })
}
