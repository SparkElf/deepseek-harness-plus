#!/usr/bin/env node
/**
 * Generate the profile pnpm-lock.yaml on the HOST and ship it inside the Plus tarball.
 *
 * The Docker VM's registry-metadata path stalls the in-image profile resolution, while the
 * host's is proven (the mirror build resolves from the same registry). Shipping the lockfile
 * WITH the distribution lets every consumer — host release build and image alike — install
 * `--frozen-lockfile --offline` without re-resolving metadata, instead of depending on a separate
 * build-context input one repo has to remember to produce.
 *
 * Caliber (single source with `dsh-plus apply`): the edition projection already excludes the
 * source-linked `@deepseek-ai/*` officials — `projectEdition` skips the official prefix, so the
 * profile installs only `@sparkelf/*` and third-party plugins. The one remaining edge is that a
 * third-party plugin may itself declare an official dependency; the CLI's `manifest
 * --official-roster-from` writes the same `.pnpmfile.cjs` `apply` writes, from the official
 * roster of the pinned `sourceBase` revision after the distribution's `dsh-source` patches are
 * applied, so the shipped lockfile's `pnpmfileChecksum` matches the bytes every frozen consumer
 * installs with. A mismatch is refused by `ERR_PNPM_LOCKFILE_CONFIG_MISMATCH` /
 * `ERR_PNPM_OUTDATED_LOCKFILE`, not silently re-resolved.
 *
 * Recipe per edition:
 *   1. `dsh-plus manifest --distribution <plus> --edition <id> --out <tmp>` projects the edition
 *      profile (officials already excluded) through the product CLI — the projection is the
 *      product's own, not a second copy that drifts.
 *   2. Materialize the pinned `sourceBase` revision as a bare archive (`git archive` from the fork
 *      repository, read-only), apply the distribution's applicable `dsh-source` patches in the
 *      same order `apply --source-only` applies them, and let the same CLI call write
 *      `.pnpmfile.cjs` from that patched tree's official roster. The patches create official
 *      workspace packages, so enumerating the bare archive omits them and drifts the checksum.
 *   3. `pnpm install --lockfile-only` resolves the closure on the host registry (metadata only).
 *   4. Copy package.json + pnpm-lock.yaml to <out>/<edition>/.
 *
 * Usage:
 *   node scripts/release/generate-profile-lockfile.mjs [--distribution <plus-dir>] [--editions a,b]
 *     [--out <dir>] [--registry <url>] [--root <fork-repo>] [--dry-run]
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import { resolveWorkspaceSpec, workspaceVersions } from './plugins/workspace-protocol.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const rootDir = resolve(here, '../..')
const DEFAULT_REGISTRY = process.env.DSH_PLUS_INSTALL_REGISTRY ?? 'https://registry.npmjs.org'

/** Run one command, capturing streams; throw on non-zero with the output. */
export function run(command, args, opts = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
  if (result.error !== undefined) throw result.error
  if (result.status !== 0) {
    throw new Error(command + ' ' + args.join(' ') + ' failed exit ' + String(result.status) + '\n' + (result.stdout ?? '') + (result.stderr ?? ''))
  }
  return result
}

/**
 * Materialize the pinned official revision as a bare source tree for roster enumeration.
 *
 * `git archive` reads the revision from the fork repository without touching its working tree or
 * worktree metadata; the extracted tree carries the workspace manifests `pnpm -r list` enumerates,
 * so the roster equals the one `apply` reads from a checkout of the same revision.
 * @param {string} root - fork repository holding the official revision (tag or commit).
 * @param {string} revision - the distribution's `dshPlus.sourceBase.revision`.
 * @param {string} dest - empty directory to extract into.
 * @param {function} [runGit] - injected command runner for specs.
 */
export function materializeOfficialCheckout(root, revision, dest, runGit = run) {
  let present
  try {
    present = runGit('git', ['-C', root, 'cat-file', '-e', revision + '^{commit}'])
  } catch {
    // The probe's non-zero exit is the answer; translate it into the actionable message below.
    present = { status: 1 }
  }
  if (present.status !== 0) {
    throw new Error('generate-profile-lockfile: sourceBase revision ' + revision + ' is not present in ' + root + '; fetch the official tag first')
  }
  const archive = runGit('git', ['-C', root, 'archive', '--format=tar', revision], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 })
  mkdirSync(dest, { recursive: true })
  runGit('tar', ['-x', '-C', dest], { input: archive.stdout, maxBuffer: 512 * 1024 * 1024 })
}

/**
 * Apply the distribution's `dsh-source` patches to a materialized official tree.
 *
 * `dsh-plus apply --source-only` applies these patches to the official checkout before it
 * enumerates the workspace roster, and the patches create official workspace packages whose
 * manifests join that roster. The lockfile generator must enumerate the patched tree so its
 * `.pnpmfile.cjs` bytes match the consumer; the bare archive roster omits the added officials
 * and yields a different checksum. Entries are selected by the same rules as `apply`: source
 * targets whose `dsh` range matches the checkout version, applied in patch-id order.
 * @param dest - materialized official source tree to patch in place.
 * @param distribution - Plus distribution directory holding the patch set and payloads.
 * @param [runGit] - injected command runner for specs.
 * @returns IDs of the source patches applied.
 */
export function applyOfficialSourcePatches(dest, distribution, runGit = run) {
  const manifest = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8'))
  const entries = manifest.dshPlus?.patchSet?.entries
  if (!Array.isArray(entries)) throw new Error('generate-profile-lockfile: distribution declares no dshPlus.patchSet.entries')
  const dshVersion = JSON.parse(readFileSync(resolve(dest, 'package.json'), 'utf8')).version
  if (typeof dshVersion !== 'string' || dshVersion === '') throw new Error('generate-profile-lockfile: materialized official tree declares no version')
  const selected = entries
    .filter(entry => entry?.target?.kind === 'dsh-source' && semver.satisfies(dshVersion, entry.dsh, { includePrerelease: true }))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)))
  const applied = []
  for (const entry of selected) {
    const file = resolve(distribution, entry.file)
    if (!existsSync(file)) throw new Error('generate-profile-lockfile: source patch ' + String(entry.id) + ' does not exist: ' + file)
    runGit('git', ['-C', dest, 'apply', file])
    applied.push(String(entry.id))
  }
  return applied
}

function distributionPatchPackageNames(plus) {
  if (!plus || typeof plus !== 'object') return new Set()
  if (Array.isArray(plus.patchPackages)) return new Set(plus.patchPackages)
  const entries = plus.patchSet?.entries
  if (!Array.isArray(entries)) return new Set()
  const names = new Set()
  for (const entry of entries) {
    if (entry?.target?.kind === 'npm' && typeof entry.target.name === 'string') names.add(entry.target.name)
  }
  return names
}

/**
 * Remove the distribution's carrier self-pin from the projected profile manifest and promote
 * the carrier's non-official runtime dependencies so the lockfile matches `dsh-plus apply`.
 *
 * The projection pins the carrier (`@sparkelf/dsh-plus`) to the version being published, but that
 * version is not on the registry yet at lockfile-generation time: the lockfile ships inside the dist
 * tarball, so it must be generated before the dist is published, and resolving the carrier from the
 * registry would fail with ERR_PNPM_NO_MATCHING_VERSION. The carrier is the distribution being
 * applied — the consumer installs it separately (global install plus node_modules extraction), not
 * as a registry-resolved profile dependency — so it must not enter the frozen profile-install set.
 * Because the carrier is no longer in `importers['.'].dependencies`, its non-official runtime
 * dependencies (e.g. `semver`, `yaml`, `@sparkelf/dsh-plugin-backup`) that `apply` adds to
 * `profile/package.json` must be promoted into the projected manifest before `--lockfile-only`.
 * Removing the carrier self-pin lets `pnpm install --lockfile-only` resolve only the plugins and
 * third-party closure. A `file:` provisional-tarball redirect cannot work here: the published dist
 * tarball contains the lockfile while the provisional must be packed before it, so their bytes
 * (and pnpm's recorded `file:` integrity) can never match.
 * @param {string} profileDirectory - projected profile root.
 * @param {string} distribution - distribution package dir whose manifest declares name and dependencies.
 * @param {string} [root] - monorepo root used to resolve `workspace:^`/`~`/`*` specs when promoting deps.
 * @returns {boolean} whether a carrier self-pin was removed.
 */
export function excludeCarrierSelfPin(profileDirectory, distribution, root = rootDir) {
  const carrierManifest = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8'))
  const carrierName = carrierManifest.name
  const manifestPath = resolve(profileDirectory, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const hadCarrier = manifest.dependencies?.[carrierName] !== undefined
  if (hadCarrier) delete manifest.dependencies[carrierName]
  const patchNames = distributionPatchPackageNames(carrierManifest.dshPlus)
  let versions
  let promoted = false
  manifest.dependencies = manifest.dependencies ?? {}
  for (const [name, rawSpec] of Object.entries(carrierManifest.dependencies ?? {})) {
    if (name === carrierName || name.startsWith('@deepseek-ai/') || patchNames.has(name)) continue
    if (typeof rawSpec !== 'string' || manifest.dependencies[name] !== undefined) continue
    let spec = rawSpec
    if (spec.startsWith('workspace:')) {
      const range = spec.slice('workspace:'.length)
      let version = ''
      if (range === '*' || range === '^' || range === '~') {
        versions ??= workspaceVersions(root)
        version = versions.get(name) ?? ''
      }
      spec = resolveWorkspaceSpec(spec, version)
    }
    manifest.dependencies[name] = spec
    promoted = true
  }
  if (!hadCarrier && !promoted) return false
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  return hadCarrier
}

/**
 * Absolutize relative `file:` dependency specs against the distribution directory.
 *
 * The projection carries `file:` sources (the police edition's private cert-login checkout) spelled
 * relative to the distribution dir (`packages/bundle/plus`). The projection manifest is materialized
 * into a scratch tmp dir for `pnpm install --lockfile-only`, and pnpm resolves a relative `file:`
 * from that tmp dir, not the distribution dir — so `file:../../../deepseek-harness-plus-police/...`
 * would resolve to a nonexistent `/deepseek-harness-plus-police/...`. Resolving each relative `file:`
 * against the distribution dir before the install pins the correct absolute target, independent of
 * the process cwd or the tmp dir. A target that does not exist fails loudly rather than silently
 * producing a lockfile pnpm cannot install.
 * @param {string} profileDirectory - projected profile root holding the manifest to amend.
 * @param {string} distribution - distribution dir the relative `file:` specs are spelled against.
 * @returns {boolean} whether any spec was rewritten.
 */
export function absolutizeFileSpecs(profileDirectory, distribution) {
  const manifestPath = resolve(profileDirectory, 'package.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  let changed = false
  for (const [name, spec] of Object.entries(manifest.dependencies ?? {})) {
    if (typeof spec !== 'string' || !spec.startsWith('file:')) continue
    const absolute = resolve(distribution, spec.slice('file:'.length))
    if (!existsSync(absolute)) {
      throw new Error('generate-profile-lockfile: file: source for ' + name + ' does not exist: ' + absolute + ' (resolved against distribution ' + distribution + ')')
    }
    const next = 'file:' + absolute
    if (next !== spec) {
      manifest.dependencies[name] = next
      changed = true
    }
  }
  if (changed) writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  return changed
}

/**
 * Generate one edition's lockfile into outDir/<edition>.
 * @param {object} opts - distribution dir, edition id, out dir, registry, fork root, injected runners.
 * @returns {{edition:string, dest:string, officials:number, carrierRemoved:boolean}} the generation result.
 */
export function generateEdition(opts) {
  const { distribution, edition, outDir, registry = DEFAULT_REGISTRY, root = rootDir, runCli = run, runPnpm = run, runGit = run, log = console.log } = opts
  const bin = resolve(distribution, 'lib/bin.js')
  if (!existsSync(bin)) throw new Error('generate-profile-lockfile: ' + bin + ' is missing; build packages/bundle/plus first')
  const revision = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8')).dshPlus?.sourceBase?.revision
  if (typeof revision !== 'string' || revision === '') throw new Error('generate-profile-lockfile: distribution declares no dshPlus.sourceBase.revision')
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-profile-lockfile-'))
  const official = mkdtempSync(join(tmpdir(), 'dsh-profile-lockfile-official-'))
  try {
    materializeOfficialCheckout(root, revision, official, runGit)
    applyOfficialSourcePatches(official, distribution, runGit)
    // The manifest step resolves range dependency specs to concrete versions from the same
    // registry pnpm then resolves the lockfile against.
    const projected = runCli(process.execPath, [bin, 'manifest', '--distribution', distribution, '--edition', edition, '--out', tmp, '--official-roster-from', official], {
      env: { ...process.env, npm_config_registry: registry, PNPM_CONFIG_REGISTRY: registry },
    })
    const carrierRemoved = excludeCarrierSelfPin(tmp, distribution, root)
    absolutizeFileSpecs(tmp, distribution)
    runPnpm('pnpm', ['install', '--lockfile-only', '--dir', tmp, '--config.minimumReleaseAge=0'], {
      env: { ...process.env, npm_config_registry: registry, PNPM_CONFIG_REGISTRY: registry },
    })
    const manifestPath = join(tmp, 'package.json')
    const lockPath = join(tmp, 'pnpm-lock.yaml')
    if (!existsSync(lockPath)) throw new Error('generate-profile-lockfile: pnpm wrote no lockfile for ' + edition)
    const dest = join(outDir, edition)
    mkdirSync(dest, { recursive: true })
    copyFileSync(manifestPath, join(dest, 'package.json'))
    copyFileSync(lockPath, join(dest, 'pnpm-lock.yaml'))
    const officials = JSON.parse(projected.stdout).officialRoster
    log('generate-profile-lockfile: ' + edition + ' → ' + dest + ' (carrier self-pin ' + (carrierRemoved ? 'excluded' : 'absent') + ', omitted ' + String(officials) + ' source-linked official(s))')
    return { edition, dest, officials, carrierRemoved }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    rmSync(official, { recursive: true, force: true })
  }
}

/** Generate every requested edition (default: all dshPlus.editions keys). */
export function generateAll(opts) {
  const { distribution = resolve(rootDir, 'packages/bundle/plus'), outDir, registry, editions, root = rootDir, dryRun = false, log = console.log, runCli, runPnpm, runGit } = opts
  const plus = JSON.parse(readFileSync(resolve(distribution, 'package.json'), 'utf8')).dshPlus
  const wanted = editions ?? Object.keys(plus.editions ?? {})
  if (wanted.length === 0) throw new Error('generate-profile-lockfile: the distribution declares no editions')
  const out = outDir ?? resolve(distribution, 'profile-lockfile')
  if (dryRun) {
    log('generate-profile-lockfile: dry run; editions ' + wanted.join(', ') + ' → ' + out)
    return { dryRun: true, editions: wanted, out }
  }
  mkdirSync(out, { recursive: true })
  const results = wanted.map(edition => generateEdition({ distribution, edition, outDir: out, registry, root, log, runCli, runPnpm, runGit }))
  return { dryRun: false, editions: wanted, out, results }
}

function parseArgs(argv) {
  const opts = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]; const value = argv[i + 1]
    if (arg === '--distribution') { opts.distribution = resolve(value); i += 1; continue }
    if (arg === '--editions') { opts.editions = value.split(',').map(s => s.trim()).filter(Boolean); i += 1; continue }
    if (arg === '--out') { opts.outDir = resolve(value); i += 1; continue }
    if (arg === '--registry') { opts.registry = value; i += 1; continue }
    if (arg === '--root') { opts.root = resolve(value); i += 1; continue }
    if (arg === '--dry-run') { opts.dryRun = true; continue }
    throw new Error('generate-profile-lockfile: unknown option ' + arg)
  }
  return opts
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    generateAll(parseArgs(process.argv.slice(2)))
  } catch (error) {
    console.error('generate-profile-lockfile: ' + String(error?.message ?? error))
    process.exit(1)
  }
}
