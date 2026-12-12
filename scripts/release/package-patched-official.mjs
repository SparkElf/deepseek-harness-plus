#!/usr/bin/env node
/**
 * Package the patched official DSH workspaces for publication under our scope.
 *
 * Plus patches official DSH source, which a registry installation cannot apply: the
 * published packages carry built \`lib/\` output and no \`src/\`, so a source patch has
 * nowhere to land. The alternative is to publish the patched packages themselves —
 * the approach the Desktop installer already takes at build time, moved to release
 * time so a consumer needs no checkout, no toolchain, and no build.
 *
 * This reads a built official checkout that already has the patches applied (the
 * release mirror), copies each affected workspace into a package tree, rewrites the
 * name onto our scope and the workspace dependency specifiers onto real versions, and
 * writes them under \`--out\` ready for \`npm publish\`.
 *
 * Usage:
 *   node scripts/release/package-patched-official.mjs --source <built-checkout> --out <dir>
 */

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Our scope replaces the official one on every republished package. */
export const OUR_SCOPE = '@sparkelf/'

/**
 * The version one repackaging run publishes, resolved from the built checkout.
 *
 * Deriving it rather than hardcoding matters twice. A republished package keeps its
 * dependencies on the OFFICIAL names and ranges, because the official registry serves
 * those; writing our own version into a range resolves nothing. And a repackaging of a
 * new upstream revision must not require editing this file — the checkout already knows
 * which version it built.
 *
 * @param source - built official checkout root.
 * @returns the version every republished package carries.
 */
export function sourceVersion(source) {
  return JSON.parse(readFileSync(join(source, 'packages/bundle/web-app/package.json'), 'utf8')).version
}

/** The official scope this script rewrites. */
const OFFICIAL_SCOPE = '@deepseek-ai/'

/**
 * The workspaces the Plus patches modify, by repository path.
 *
 * A patch that adds a workspace updates this list. The spec beside this module derives
 * the same set from each patch file's \`diff --git\` headers and fails when the two
 * diverge, because a hand-written list drifts and a missing entry publishes a package set
 * the patches do not describe.
 */
export const PATCHED_WORKSPACES = [
  'apps/web',
  'packages/api/gateway',
  'packages/api/session-controller',
  'packages/boot/app-boot',
  'packages/bundle/base',
  'packages/client/ui-agent-preset',
  'packages/client/ui-brand-official',
  'packages/client/ui-deliverables',
  'packages/client/ui-input-trigger',
  'packages/client/ui-layout',
  'packages/client/ui-model-selection',
  'packages/client/ui-permission-presets',
  'packages/client/ui-plugin-manager',
  'packages/client/ui-primitives',
  'packages/client/ui-settings-account',
  'packages/client/ui-settings-general',
  'packages/client/ui-sidebar-documentpreview',
  'packages/client/ui-sidebar-files',
  'packages/client/ui-sidebar-right',
  'packages/client/ui-subagent',
  'packages/client/ui-workspace',
  'packages/core/tool-registry-ptc',
  'packages/core/tools',
  'packages/document/tool-document',
  'packages/experimental/client-ui-connectors',
  'packages/experimental/client-ui-office-frame-forwarding',
  'packages/experimental/computer-use-cua-driver-mcp',
  'packages/experimental/liveshare',
  'packages/experimental/timeline',
  'packages/extensions/creation-recommendations',
  'packages/host/open-in-app',
  'packages/interaction/permission-presets',
  'packages/interaction/user-approval',
  'packages/llm/llm-pi-ai',
  'packages/mcp/mcp-client',
  'packages/schedule/schedule',
  'packages/session-query/session-query-sqlite',
  'packages/session/session-format-v0-to-v1',
  'packages/session/session-format-v3-to-v4',
  'packages/skill/skill',
  'packages/skill/skill-filesystem',
  'packages/skill/skill-office',
  'packages/skill/tool-skill',
  'packages/subagent/subagent',
  'packages/subagent/subagent-fork-in-process',
  'packages/subagent/tool-subagent',
  'packages/util/atomic-write',
  'packages/util/native-command',
  'packages/web/web',
  'packages/workspace/workspace',
]

/**
 * Files and directories a published package must carry.
 *
 * \`dist\` matters for the web frontend, whose payload is the built application the
 * server serves; omitting it published a package whose \`files\` promised a directory it
 * did not contain, and the server answered 404 for every page.
 */
export const PACKAGED_FILES = [
  'lib',
  'dist',
  'presets',
  'skills',
  // A bundle's composition lives here; without it the plugin installs and mounts nothing.
  'cordis.patch.yml',
  'README.md',
  'README.zh.md',
  'LICENSE',
]

/**
 * Manifest fields a republished package drops.
 *
 * Everything here is about building the package rather than running it. \`dsh\` is NOT
 * on the list: it carries the package's own declarations, including \`dsh.client\`, which
 * is how a browser module registers itself.
 */
export const STRIPPED_FIELDS = ['devDependencies', 'scripts', 'private']
const PUBLISHED_FILES = PACKAGED_FILES

/** Read one JSON file. */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

/**
 * Rename one package onto our scope.
 * @param name - the official package name.
 * @returns the republished name.
 */
function ourName(name) {
  if (!name.startsWith(OFFICIAL_SCOPE)) throw new Error('not an official package name: ' + name)
  return OUR_SCOPE + name.slice(OFFICIAL_SCOPE.length)
}

/**
 * Rewrite the generated TYPERT manifests' owning package onto the republished name.
 *
 * The typert generator stamps `package: '<official name>'` into `lib/typert.host.js` and
 * `lib/typert.remote-client.js`. The new-base typert-loader validates that the manifest's
 * owning package equals the package that exports it (the republished `package.json` name);
 * a manifest still naming the official scope is refused and the contributor never registers,
 * breaking the RPC gateway. Renaming the package without renaming its TYPERT ownership
 * publishes an artifact the runtime rejects.
 *
 * @param target - republished package directory whose lib was just copied.
 * @param officialName - the official package name the generator stamped.
 * @param republishedName - the republished package name that owns the manifest now.
 */
export function rewriteTypertOwnership(target, officialName, republishedName) {
  for (const face of ['typert.host.js', 'typert.remote-client.js']) {
    const file = join(target, 'lib', face)
    if (!existsSync(file)) continue
    const text = readFileSync(file, 'utf8')
    const rewritten = text.replaceAll(`package: '${officialName}'`, `package: '${republishedName}'`)
    if (rewritten !== text) writeFileSync(file, rewritten)
  }
}

/**
 * Rewrite every workspace specifier in a dependency map onto a real version.
 *
 * Every dependency keeps its official name, including a package this script
 * republishes. The built code imports the official specifier — \`@deepseek-ai/dsh-tools\`
 * appears verbatim in \`lib/index.js\` — and Node resolves an import by name, so the
 * installed location must carry that name. Renaming a dependency here would point the
 * manifest at a package name the code never asks for, and the import would fail.
 *
 * The consumer's \`overrides\` map is what substitutes our build for the official one;
 * this function only turns the workspace protocol into a version.
 *
 * @param map - the dependency map, or undefined.
 * @param versions - official package name to published version.
 * @returns the rewritten map, or undefined when there was none.
 */
function rewriteSpecs(map, versions) {
  if (map === undefined) return undefined
  const out = {}
  for (const [name, spec] of Object.entries(map)) {
    if (typeof spec === 'string' && spec.startsWith('workspace:')) {
      const version = versions[name]
      if (version === undefined) throw new Error('no version for workspace dependency ' + name)
      out[name] = '^' + version
      continue
    }
    out[name] = spec
  }
  return out
}

/**
 * Collect the published version of every official package a workspace may depend on.
 *
 * Two trees hold them: \`packages/<group>/<name>\` for the product workspaces, and
 * \`vendor/<name>\` for the pinned upstream copies the official registry also serves.
 * Missing the vendor tree made every workspace specifier onto a vendored package look
 * unresolvable.
 *
 * @param source - built official checkout root.
 * @returns official name to version.
 */
function officialVersions(source) {
  const versions = {}
  const collect = (manifestPath) => {
    if (!existsSync(manifestPath)) return
    const manifest = readJson(manifestPath)
    if (typeof manifest.name === 'string') versions[manifest.name] = manifest.version
  }
  const root = join(source, 'packages')
  for (const group of readdirNames(root)) {
    for (const name of readdirNames(join(root, group))) collect(join(root, group, name, 'package.json'))
  }
  const vendor = join(source, 'vendor')
  for (const name of readdirNames(vendor)) collect(join(vendor, name, 'package.json'))
  // The native addon workspaces live outside `packages/`; a patched workspace that
  // depends on them (subprocess-local, ssh-helper-runtime) needs their versions too.
  collect(join(source, 'native', 'system', 'package.json'))
  const nativePackages = join(source, 'native', 'system', 'packages')
  for (const name of readdirNames(nativePackages)) collect(join(nativePackages, name, 'package.json'))
  // The web frontend is an application workspace, outside \`packages/\`.
  collect(join(source, 'apps', 'web', 'package.json'))
  return versions
}

/** Names of the direct children of a directory, empty when it does not exist. */
function readdirNames(path) {
  if (!existsSync(path)) return []
  return readdirSync(path, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name)
}

/**
 * Write one republished package.
 * @param source - built official checkout root.
 * @param out - output directory.
 * @param workspace - repository-relative workspace path.
 * @param versions - official name to version.
 * @param version - the version every republished package carries.
 * @returns the republished package name.
 */
function packageWorkspace(source, out, workspace, versions, version) {
  const from = join(source, workspace)
  const manifest = readJson(join(from, 'package.json'))
  const target = join(out, ourName(manifest.name).replace(OFFICIAL_SCOPE, '').replace('/', '__'))
  mkdirSync(target, { recursive: true })
  for (const entry of PUBLISHED_FILES) {
    const candidate = join(from, entry)
    if (existsSync(candidate)) cpSync(candidate, join(target, entry), { recursive: true })
  }
  rewriteTypertOwnership(target, manifest.name, ourName(manifest.name))
  const published = {
    ...manifest,
    name: ourName(manifest.name),
    version,
    // The official repository is not ours to point at, and a consumer reading the
    // manifest should reach the code that produced it.
    repository: { type: 'git', url: 'git+https://github.com/SparkElf/deepseek-harness-plus.git' },
    publishConfig: { access: 'public' },
  }
  published.dependencies = rewriteSpecs(manifest.dependencies, versions)
  published.peerDependencies = rewriteSpecs(manifest.peerDependencies, versions)
  published.optionalDependencies = rewriteSpecs(manifest.optionalDependencies, versions)
  // \`dsh\` stays: it is how a package declares itself, including the \`client\` entry that
  // registers a browser module. Dropping it published twenty packages that a consumer
  // installed but the web app never loaded — the model selector simply never appeared.
  for (const key of STRIPPED_FIELDS) delete published[key]
  // The republished package carries only PACKAGED_FILES. The workspace's own `files`
  // list also names `src` and `locale`, which a consumer never receives; keeping it
  // would make the manifest promise directories the tarball does not contain.
  published.files = [...PACKAGED_FILES]
  writeFileSync(join(target, 'package.json'), JSON.stringify(published, null, 2) + String.fromCharCode(10))
  return published.name
}

/**
 * Refuse a publish version the source checkout does not declare.
 *
 * `--version` rewrites every republished manifest, which is what a correction
 * under an already-released version needs. It cannot rewrite the source those
 * packages are built from, so a version the source does not declare publishes an
 * artifact that claims a release it was not built from. The check runs here
 * rather than in the publisher because this step is where the source is read.
 *
 * @param source - the built checkout being packaged.
 * @param version - the version to publish under.
 * @throws {Error} when `releases.json` and the workspace disagree.
 */
function requireSourceVersion(source, version) {
  // Every patched workspace ships as one version, so any of them answers for
  // the tree; releases.json is the field the rest of the release path reads.
  const declared = sourceVersion(source)
  if (declared === version) return
  // A `-sparkelf.N` suffix marks a Plus republish generation of the SAME official source:
  // npm forbids republishing an identical version (E409) and unpublishing is destructive,
  // so a corrected republish artifact carries the source version plus this generation marker.
  if (version.startsWith(declared + '-sparkelf.')) return
  throw new Error(
    'republish-patched-official: --version ' + version + ' but the source declares '
    + declared + ' at packages/bundle/web-app; rebase the patches onto the ' + version
    + ' tree first, then republish',
  )
}

// Importing this module must not package anything: a spec imports it for its table,
// and running the body on import would make that import throw instead.
async function main() {
  const argv = process.argv.slice(2)
  let source
  let out
  let version
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--source') { source = argv[index + 1]; index += 1; continue }
    if (argv[index] === '--out') { out = argv[index + 1]; index += 1; continue }
    if (argv[index] === '--version') { version = argv[index + 1]; index += 1; continue }
    throw new Error('unknown option: ' + argv[index])
  }
  if (source === undefined || out === undefined) {
    throw new Error('usage: package-patched-official.mjs --source <built-checkout> --out <dir> [--version <semver>]')
  }
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const versions = officialVersions(resolve(source))
  const resolvedVersion = version ?? sourceVersion(resolve(source))
  // A version number is a claim about contents. Overriding it republishes the
  // source under a version that source does not declare, and the two then
  // disagree wherever the newer release changed a validated field — measured on
  // 0.1.6-alpha.2: @sparkelf/dsh-api-session-controller@0.1.6-alpha.2 carried
  // 0.1.6-alpha.1's typert codecs, which lack the create() factory the alpha.2
  // loader requires, so every deployment honouring the override failed to boot.
  if (version !== undefined) requireSourceVersion(resolve(source), version)
  const names = PATCHED_WORKSPACES.map(workspace =>
    packageWorkspace(resolve(source), resolve(out), workspace, versions, resolvedVersion))
  console.log('package-patched-official: ' + String(names.length) + ' package(s) at ' + resolvedVersion + ' written to ' + out)
  for (const name of names) console.log('  ' + name)
}

if (process.argv[1] !== undefined && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  await main()
}
