#!/usr/bin/env node
/**
 * Build, verify, pack, and publish `@sparkelf/dsh-plus` with `workspace:` dependency ranges expanded.
 *
 * npm publishes `workspace:` ranges verbatim, and `npm install -g <tarball>` fails outside the
 * monorepo with EUNSUPPORTEDPROTOCOL. This wrapper builds `packages/bundle/plus`, expands
 * `workspace:` ranges temporarily, packs and verifies the tarball payload (files, patch files,
 * syntax check on `lib/*.js`, and no remaining `workspace:` ranges), publishes the verified
 * tarball, and always restores `package.json` afterwards.
 *
 * Usage:
 *   node scripts/release/publish-plus.mjs [--tag alpha] [--dry-run] [--skip-build] [--with-plugins]
 *     [--boot-smoke-evidence <evidence.json>] [--frozen-apply-evidence <evidence.json>]
 *     [--pack-out <tarball-path>]
 *
 * --pack-out copies the verified tarball to the given path before cleanup, so a rehearsal can
 * feed the exact packed artifact to registry-boot-smoke --packs without repacking.
 *
 * --with-plugins first publishes every publishable downstream/packages/plugins/* package
 * through the ported tarball gate (scripts/release/plugins/publish-package.mjs), then the
 * distribution. Plugin versions must already be bumped; npm refuses a duplicate version.
 *
 * A real publication (not --dry-run) requires --boot-smoke-evidence naming the green run of
 * scripts/deploy/registry-boot-smoke.mjs for this exact tarball: the isolated registry install,
 * boot, real turn, and session recovery must pass before the bundle reaches consumers. Run the
 * gate first (`pnpm run release:boot-smoke -- --tarball <tgz> --evidence-out <json>`), then publish
 * with its evidence. --dry-run is exempt so packing can be rehearsed without a carrier.
 *
 * A real publication also requires --frozen-apply-evidence naming the green run of
 * scripts/deploy/registry-frozen-apply.mjs for the same tarball: the shipped per-edition profile
 * lockfile must survive the full dsh-plus apply chain (patch materialization, isolated fetch,
 * frozen offline install, pnpmfile checksum parity, carrier restore, bundle lock, deploy pins)
 * and boot/recover. Run it with `pnpm run release:frozen-apply -- --tarball <tgz> --evidence-out
 * <json>`. The online boot-smoke re-resolves with npm and cannot see a shipped-lockfile defect;
 * both evidences bind the same tarball SHA-256. --dry-run is exempt.
 *
 * After a successful non-dry-run publication, the plus-line population (downstream plugins and
 * packages/plus members) and the distribution bundle itself have their npm `latest` dist-tag
 * synced to each package's newest published version through scripts/release/sync-latest-tags.mjs.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { workspaceVersions } from './plugins/workspace-protocol.mjs'
import { distributionSyncNames, syncLatestTags } from './sync-latest-tags.mjs'
import { verifyBootSmokeEvidence } from '../deploy/registry-boot-smoke.mjs'
import { verifyFrozenApplyEvidence } from '../deploy/registry-frozen-apply.mjs'
import { generateAll } from './generate-profile-lockfile.mjs'

const rootDir = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const plusDir = resolve(rootDir, 'packages/bundle/plus')
const manifestPath = resolve(plusDir, 'package.json')
const REGISTRY = 'https://registry.npmjs.org/'
const REQUIRED_FILES = [
  'package.json',
  'cordis.patch.yml',
  'README.md',
  'README.zh.md',
  'README.i18n.yaml',
  'lib/bin.js',
  'lib/index.js',
  'lib/apply.js',
  'lib/types/index.d.ts',
  'lib/types/apply.d.ts',
]

function parseArgs(argv) {
  let tag = 'alpha'
  let dryRun = false
  let skipBuild = false
  let withPlugins = false
  let bootSmokeEvidence
  let frozenApplyEvidence
  let skipLockfile = false
  let packOut
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--dry-run') { dryRun = true; continue }
    if (arg === '--skip-build') { skipBuild = true; continue }
    if (arg === '--with-plugins') { withPlugins = true; continue }
    if (arg === '--skip-lockfile') { skipLockfile = true; continue }
    if (arg === '--pack-out') {
      const value = argv[i + 1]
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error('publish-plus: --pack-out requires a non-empty path')
      }
      packOut = resolve(value)
      i += 1
      continue
    }
    if (arg === '--tag') {
      const value = argv[i + 1]
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error('publish-plus: --tag requires a non-empty value')
      }
      tag = value
      i += 1
      continue
    }
    if (arg === '--boot-smoke-evidence') {
      const value = argv[i + 1]
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error('publish-plus: --boot-smoke-evidence requires a non-empty path')
      }
      bootSmokeEvidence = resolve(value)
      i += 1
      continue
    }
    if (arg === '--frozen-apply-evidence') {
      const value = argv[i + 1]
      if (value === undefined || value === '' || value.startsWith('--')) {
        throw new Error('publish-plus: --frozen-apply-evidence requires a non-empty path')
      }
      frozenApplyEvidence = resolve(value)
      i += 1
      continue
    }
    throw new Error('publish-plus: unknown option ' + arg)
  }
  return { tag, dryRun, skipBuild, withPlugins, bootSmokeEvidence, frozenApplyEvidence, skipLockfile, packOut }
}

/**
 * Expand one dependency map in place, including peerDependencies.
 *
 * Vendored members such as `@deepseek-ai/cordis` are not linked into the root
 * `node_modules`; their version comes from the workspace source manifests.
 *
 * @param map - dependency map whose `workspace:` ranges are expanded.
 */
export function rewrite(map) {
  if (map === undefined) return
  for (const [name, range] of Object.entries(map)) {
    if (typeof range !== 'string' || !range.startsWith('workspace:')) continue
    let next = range.slice('workspace:'.length)
    if (next === '^' || next === '~' || next === '*') {
      let version
      try {
        version = JSON.parse(
          readFileSync(resolve(rootDir, 'node_modules', name, 'package.json'), 'utf8'),
        ).version
      } catch {
        version = workspaceVersions(rootDir).get(name)
      }
      next = version === undefined ? '*' : next === '*' ? version : `${next}${version}`
    }
    map[name] = next
  }
}

function buildPlusBundle() {
  // tsc never deletes a retired source's emit: #931 removed official-closure.generated from
  // src, but its stale lib/types output kept shipping in the tarball. Remove the declaration
  // tree so the rebuild emits exactly the current sources; tsdown's own clean glob then
  // refreshes the lib/*.js bundles from the fresh lib/types inputs.
  rmSync(join(plusDir, 'lib', 'types'), { recursive: true, force: true })
  // tsrs keeps the incremental state beside outDir (lib/tsconfig.tsbuildinfo), not inside it.
  // Deleting only lib/types leaves that state claiming the deleted outputs are current, so the
  // rebuild skips emit and tsdown fails with UNRESOLVED_ENTRY on every lib/types entry.
  rmSync(join(plusDir, 'lib', 'tsconfig.tsbuildinfo'), { force: true })
  execFileSync('pnpm', ['exec', 'tsc-compat', '-b', 'packages/bundle/plus'], {
    cwd: rootDir,
    stdio: 'inherit',
  })
  execFileSync('pnpm', ['exec', 'tsdown', '--config-loader', 'native'], {
    cwd: plusDir,
    stdio: 'inherit',
  })
}

/**
 * Verify the packed distribution tarball carries its payload and no unexpanded workspace ranges.
 *
 * @param tarballPath - packed `.tgz` to inspect.
 * @param stagingDir - scratch directory the tarball is unpacked into.
 */
export function verifyPackedTarball(tarballPath, stagingDir) {
  const unpackedDir = join(stagingDir, 'unpacked')
  mkdirSync(unpackedDir, { recursive: true })
  execFileSync('tar', ['-xzf', tarballPath, '-C', unpackedDir], { stdio: 'inherit' })
  const pkgRoot = join(unpackedDir, 'package')

  for (const rel of REQUIRED_FILES) {
    if (!existsSync(join(pkgRoot, rel))) {
      throw new Error('publish-plus: packed tarball missing required payload file ' + rel)
    }
  }

  const packedManifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'))
  for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = packedManifest[section] ?? {}
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && spec.startsWith('workspace:')) {
        throw new Error(`publish-plus: unexpanded workspace range in packed ${section}.${name}: ${spec}`)
      }
    }
  }

  const entries = [
    ...(packedManifest.dshPlus?.patchSet?.entries ?? []),
    ...(packedManifest.dshPlus?.thirdPartyPatches ?? []),
  ]
  for (const entry of entries) {
    if (typeof entry.file !== 'string' || !existsSync(resolve(pkgRoot, entry.file))) {
      throw new Error('publish-plus: packed tarball missing patch file ' + String(entry.file))
    }
  }

  // The distribution ships a host-generated profile lockfile per edition so consumers install
  // --frozen-lockfile --offline without re-resolving metadata. A manifest that declares editions
  // must carry each edition's lockfile; a fixture without editions (the workspace-gate spec) skips.
  const editions = packedManifest.dshPlus?.editions
  if (editions !== undefined && editions !== null && typeof editions === 'object') {
    for (const edition of Object.keys(editions)) {
      for (const file of ['pnpm-lock.yaml', 'package.json']) {
        const rel = 'profile-lockfile/' + edition + '/' + file
        if (!existsSync(join(pkgRoot, rel))) {
          throw new Error('publish-plus: packed tarball missing profile lockfile ' + rel)
        }
      }
    }
  }

  const builtJs = globSync('lib/**/*.js', { cwd: pkgRoot })
  if (builtJs.length === 0) throw new Error('publish-plus: no built JS files under lib/')
  // Tombstone for the retired republish layer (#931): a stale build must never ship the
  // generated official-closure module again, even if a caller skipped the clean rebuild.
  const retired = globSync('**/official-closure.generated.*', { cwd: pkgRoot })
  if (retired.length > 0) {
    throw new Error('publish-plus: packed tarball carries retired republish-layer output ' + retired.join(', ') + ' (#931); rebuild with a clean lib/types')
  }
  for (const rel of builtJs) {
    execFileSync(process.execPath, ['--check', join(pkgRoot, rel)], { stdio: 'inherit' })
  }
  console.log(
    `publish-plus: verified tarball ${tarballPath} (${builtJs.length} js file(s), ${entries.length} patch file(s))`,
  )
}


/** Publishable downstream plugin directories: @sparkelf scope, not private, with a build script. */
function pluginDirectories() {
  const pluginsRoot = resolve(rootDir, 'downstream/packages/plugins')
  if (!existsSync(pluginsRoot)) return []
  const dirs = []
  for (const entry of readdirSync(pluginsRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const dir = join(pluginsRoot, entry.name)
    const manifestPath = join(dir, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (manifest.private === true) continue
    if (typeof manifest.name !== 'string' || !manifest.name.startsWith('@sparkelf/')) continue
    if (manifest.scripts?.build === undefined) continue
    dirs.push(dir)
  }
  return dirs.sort()
}

/** Publish each downstream plugin through the ported tarball gate before the distribution. */
function publishPlugins({ tag, dryRun }) {
  const gate = resolve(rootDir, 'scripts/release/plugins/publish-package.mjs')
  for (const dir of pluginDirectories()) {
    const args = [gate, '--dir', dir, '--access', 'public']
    if (tag !== undefined) args.push('--tag', tag)
    if (dryRun) args.push('--dry-run')
    console.log('publish-plus: plugin ' + dir.replace(rootDir + '/', ''))
    execFileSync(process.execPath, args, { cwd: rootDir, stdio: 'inherit' })
  }
}

async function main() {
  const { tag, dryRun, skipBuild, withPlugins, bootSmokeEvidence, frozenApplyEvidence, skipLockfile, packOut } = parseArgs(process.argv.slice(2))
  if (!skipBuild) buildPlusBundle()

  // Pre-publish governance: includes the edition projection gate that every bundle row
  // resolves in its projected dependencies (an alias directory name and its row agree),
  // so a row that would mount nothing is refused before the tarball is published.
  execFileSync('pnpm', ['exec', 'tsx', 'scripts/verify-plus-governance.ts'], {
    cwd: rootDir,
    stdio: 'inherit',
  })

  if (withPlugins) publishPlugins({ tag, dryRun })

  // Generate the per-edition profile lockfile on the host before packing, so the tarball carries it.
  const lockfileDir = join(plusDir, 'profile-lockfile')
  if (!skipLockfile) {
    generateAll({ distribution: plusDir, outDir: lockfileDir })
  }

  const original = readFileSync(manifestPath, 'utf8')
  const manifest = JSON.parse(original)
  rewrite(manifest.dependencies)
  rewrite(manifest.optionalDependencies)
  rewrite(manifest.devDependencies)
  rewrite(manifest.peerDependencies)
  if (!skipLockfile) {
    const files = Array.isArray(manifest.files) ? manifest.files : []
    if (!files.includes('profile-lockfile/**')) manifest.files = [...files, 'profile-lockfile/**']
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  const stagingDir = mkdtempSync(join(tmpdir(), 'dsh-plus-publish-'))
  try {
    const packJson = execFileSync('npm', ['pack', '--json', '--pack-destination', stagingDir], {
      cwd: plusDir,
      encoding: 'utf8',
    })
    const parsedPack = JSON.parse(packJson)
    const filename = parsedPack?.[0]?.filename
    if (typeof filename !== 'string' || filename === '') {
      throw new Error('publish-plus: npm pack --json did not return a tarball filename')
    }
    const tarballPath = join(stagingDir, filename)
    verifyPackedTarball(tarballPath, stagingDir)
    if (packOut !== undefined) {
      mkdirSync(dirname(packOut), { recursive: true })
      copyFileSync(tarballPath, packOut)
      console.log('publish-plus: retained verified tarball at ' + packOut)
    }

    // Pre-publish boot gate: a real publication waits on a green registry boot-smoke run for this
    // exact tarball. The payload gate above proves the bytes are well-formed; only an installed,
    // booted carrier proves the plugins mount, the typert registry is single, and a session
    // survives a restart. --dry-run rehearses packing without a carrier and is exempt.
    if (!dryRun) {
      if (bootSmokeEvidence === undefined) {
        throw new Error('publish-plus: a real publish requires --boot-smoke-evidence; run '
          + '`pnpm run release:boot-smoke -- --tarball <tgz> --evidence-out <json>` first')
      }
      verifyBootSmokeEvidence(bootSmokeEvidence, tarballPath)
      console.log('publish-plus: registry boot-smoke evidence verified for ' + tarballPath)
      // The frozen consumption gate covers the shipped-lockfile blind spot of the online boot:
      // the same tarball must also survive the full apply chain in an isolated mirror.
      if (frozenApplyEvidence === undefined) {
        throw new Error('publish-plus: a real publish requires --frozen-apply-evidence; run '
          + '`pnpm run release:frozen-apply -- --tarball <tgz> --evidence-out <json>` first')
      }
      verifyFrozenApplyEvidence(frozenApplyEvidence, tarballPath)
      console.log('publish-plus: registry frozen-apply evidence verified for ' + tarballPath)
    }

    const publishArgs = ['publish', tarballPath, `--registry=${REGISTRY}`, '--tag', tag]
    if (dryRun) publishArgs.push('--dry-run')
    execFileSync('npm', publishArgs, { cwd: plusDir, stdio: 'inherit' })
  } finally {
    writeFileSync(manifestPath, original)
    rmSync(stagingDir, { recursive: true, force: true })
    if (!skipLockfile) rmSync(lockfileDir, { recursive: true, force: true })
  }

  // The `latest` policy applies after the release lands: a tagless install of any plugin, member,
  // or the bundle itself must resolve the newest published build, not a stale one a new baseline
  // rejects.
  if (!dryRun) {
    const { applied } = await syncLatestTags({ names: distributionSyncNames(rootDir), registry: REGISTRY })
    console.log(`publish-plus: ${applied} latest tag(s) moved`)
  }
}

if (process.argv[1] !== undefined
  && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
