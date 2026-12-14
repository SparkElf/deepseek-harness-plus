/**
 * Pack a workspace package, verify what the tarball actually carries, then publish it.
 *
 * Publishing used to be `pnpm publish` per package, which trusts the tarball `prepack`
 * produced even when the build had emptied `lib` first. This script makes the tarball the
 * unit under review: `npm pack` runs the package's own build, the verifier reads
 * `package/package.json` out of the artifact, and only a complete artifact reaches npm.
 *
 * `npm pack` also copies the manifest verbatim, so a `workspace:` dependency survives into
 * the artifact: api-client 0.5.4 shipped `workspace:*` and consumers failed with
 * ERR_PNPM_WORKSPACE_PKG_NOT_FOUND. When the packed manifest declares workspace specs,
 * this script resolves them to the monorepo packages' concrete versions, repacks the
 * rewritten tree without running any lifecycle script, and verifies the rewritten tarball
 * before publishing it. A spec that names no monorepo package refuses the publish.
 *
 * The verification step never builds. A build inside a publish gate would repeat the side
 * effect (`rm -rf lib`) that produced the incident this guards against.
 *
 * Usage:
 *   node scripts/release/plugins/publish-package.mjs --dir downstream/packages/plugins/dataops-managed [--tag latest]
 *                                   [--access public] [--dry-run] [--pack-out <tarball-path>]
 *
 * --pack-out copies the verified tarball to the given path before cleanup, so a rehearsal can
 * collect every member's exact packed artifact into one packs dir for registry-boot-smoke --packs.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyTarball } from './verify-package-main.mjs'
import {
  assertTarballNoWorkspace,
  readTarballManifest,
  resolveWorkspaceManifest,
  workspaceSpecs,
  workspaceVersions,
} from './workspace-protocol.mjs'

/**
 * Read one option value.
 *
 * @param argv - arguments after the script name.
 * @param name - option to look for.
 * @returns the value that follows it, if present.
 */
function option(argv, name) {
  const index = argv.indexOf(name)
  return index === -1 ? undefined : argv[index + 1]
}

/** Read the JSON block `npm pack --json` appends after any prepack build output. */
function parsePackJson(stdout) {
  const text = String(stdout).trim()
  try {
    return JSON.parse(text)
  } catch {
    // Fall through to the trailing-block scan.
  }
  const lines = text.split('\n')
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim()
    if (!line.startsWith('[') && !line.startsWith('{')) continue
    try {
      return JSON.parse(lines.slice(index).join('\n'))
    } catch {
      // Keep scanning: an earlier bracket may still open the real payload.
    }
  }
  throw new Error('publish-package: npm pack --json printed no parsable JSON block')
}

/**
 * Find the monorepo root above a package directory.
 *
 * @param packageDirectory - the package being published.
 * @returns the nearest ancestor holding pnpm-workspace.yaml.
 * @throws when no workspace root exists above the package.
 */
function findRepoRoot(packageDirectory) {
  let current = resolve(packageDirectory)
  for (;;) {
    if (existsSync(join(current, 'pnpm-workspace.yaml'))) return current
    const parent = dirname(current)
    if (parent === current) throw new Error('publish-package: no pnpm-workspace.yaml above ' + resolve(packageDirectory))
    current = parent
  }
}

/**
 * Rewrite the workspace specs inside a packed tarball and repack the result.
 *
 * The tarball is extracted to a scratch directory, its root manifest is rewritten with
 * concrete versions, and `npm pack --ignore-scripts` repacks the tree. The repack never
 * runs `prepack`: a second build inside the gate would repeat the side effect the gate
 * exists to contain. The input tarball is left untouched for inspection on failure.
 *
 * @param tarballPath - the packed `.tgz` whose manifest declares workspace specs.
 * @param repoRoot - monorepo root holding the linked packages' source manifests.
 * @returns the rewritten tarball, the replacements, and the scratch directory the caller
 *   must remove once the publish succeeds.
 * @throws when a spec names no monorepo package, or the rewritten tarball fails the
 *   entry-file or workspace-protocol gates.
 */
export function rewriteTarballWorkspace(tarballPath, repoRoot) {
  const absolute = resolve(tarballPath)
  const manifest = readTarballManifest(absolute)
  const { manifest: rewritten, resolved } = resolveWorkspaceManifest(manifest, workspaceVersions(repoRoot))
  const scratch = mkdtempSync(join(tmpdir(), 'publish-workspace-'))
  try {
    execFileSync('tar', ['-xzf', absolute, '-C', scratch])
    writeFileSync(join(scratch, 'package', 'package.json'), JSON.stringify(rewritten, null, 2) + '\n')
    const printed = execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', scratch], {
      cwd: join(scratch, 'package'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const packed = parsePackJson(printed)
    // npm 11 prints an array; npm 12 prints an object keyed by package name. Read both shapes.
    const entries = Array.isArray(packed) ? packed : Object.values(packed)
    const filename = entries[0]?.filename
    if (typeof filename !== 'string') throw new Error('publish-package: workspace repack printed no filename')
    const tarball = join(scratch, filename)
    verifyTarball(tarball)
    assertTarballNoWorkspace(tarball)
    return { tarball, resolved, scratch }
  } catch (error) {
    rmSync(scratch, { recursive: true, force: true })
    throw error
  }
}

/** Pack, resolve workspace specs, verify, and publish one package directory. */
function main() {
  const argv = process.argv.slice(2)
  const directory = option(argv, '--dir')
  const tag = option(argv, '--tag')
  const access = option(argv, '--access') ?? 'public'
  const dryRun = argv.includes('--dry-run')
  const packOut = option(argv, '--pack-out')
  if (directory === undefined) {
    throw new Error('usage: publish-package.mjs --dir <package directory> [--tag <dist-tag>] [--access public] [--dry-run]')
  }

  const packageDirectory = resolve(directory)
  const packOutput = execFileSync('npm', ['pack', '--json'], {
    cwd: packageDirectory,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  // `prepack` runs the build, and tsdown prints its log lines to the same stdout as `--json`.
  // Parse the trailing JSON block instead of the whole buffer; scanning from the end skips the
  // build lines (which also start with brackets, e.g. `ℹ [CJS] lib/client.js`).
  const packed = parsePackJson(packOutput)
  // npm 11 prints an array; npm 12 prints an object keyed by package name. Read both shapes.
  const entries = Array.isArray(packed) ? packed : Object.values(packed)
  const filename = entries[0]?.filename
  if (typeof filename !== 'string') throw new Error('publish-package: npm pack printed no filename')
  const original = join(packageDirectory, filename)

  let publishTarball = original
  let scratch
  let succeeded = false
  try {
    if (workspaceSpecs(readTarballManifest(original)).length > 0) {
      const rewritten = rewriteTarballWorkspace(original, findRepoRoot(packageDirectory))
      publishTarball = rewritten.tarball
      scratch = rewritten.scratch
      for (const entry of rewritten.resolved) {
        console.log('publish-package: resolved ' + entry.field + ' ' + entry.name + ': ' + entry.from + ' -> ' + entry.to)
      }
    }
    const verified = verifyTarball(publishTarball)
    // The last check before npm: no manifest in the artifact may carry the monorepo-only protocol.
    assertTarballNoWorkspace(publishTarball)
    console.log('publish-package: verified ' + verified.name + '@' + verified.version + ' -> ' + basename(publishTarball))
    if (packOut !== undefined) {
      const destination = resolve(packOut)
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(publishTarball, destination)
      console.log('publish-package: retained verified tarball at ' + destination)
    }
    if (dryRun) {
      console.log('publish-package: --dry-run, not publishing')
      succeeded = true
    } else {
      const args = ['publish', publishTarball, '--access', access]
      if (tag !== undefined) args.push('--tag', tag)
      // stdio inherit: the registry's response and any authentication error must stay visible.
      execFileSync('npm', args, { cwd: packageDirectory, stdio: 'inherit' })
      console.log('publish-package: published ' + verified.name + '@' + verified.version)
      succeeded = true
    }
  } finally {
    // Keep the artifact on failure: the error message names a file the operator needs to inspect.
    if (succeeded) {
      rmSync(original, { force: true })
      if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true })
    }
  }
}

// `import.meta.url` comparison keeps this module importable from tests without running the CLI.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
