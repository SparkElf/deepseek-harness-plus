/**
 * Build this host's declared system binaries. Landlock is a static musl
 * executable; flock uses stable Node-API with separate Linux libc builds.
 * Node headers come from the Node installation running this script.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const root = resolve(import.meta.dirname, '..')
const { values } = parseArgs({
  options: { 'host-addon-only': { type: 'boolean' }, force: { type: 'boolean' } },
  allowPositionals: false,
})
const hostAddonOnly = values['host-addon-only'] === true
const force = values.force === true
const sources: Record<string, string> = {
  'landlock-run': 'packages/entry/src/main.c',
  flock: 'packages/entry/src/flock.c',
}

interface Binary {
  tool: string
  kind: string
  path: string
  napi?: number
  libc?: string
}

interface BuildStamp {
  inputHash: string
  outputHash: string
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function hashHeaderDir(dirPath: string): string {
  const hash = createHash('sha256')
  for (const entry of readdirSync(dirPath).sort()) {
    if (!entry.endsWith('.h')) continue
    hash.update(entry).update('\0').update(readFileSync(join(dirPath, entry)))
  }
  return hash.digest('hex')
}

const compilerVersions = new Map<string, string>()

function compilerSignature(compiler: string): string {
  const cached = compilerVersions.get(compiler)
  if (cached !== undefined) return cached
  const result = spawnSync(compiler, ['--version'], { encoding: 'utf8' })
  const sig = result.status === 0
    ? `${compiler}:${result.stdout.trim()}`
    : `${compiler}:status=${result.status ?? 'err'}`
  compilerVersions.set(compiler, sig)
  return sig
}

function stampIsValid(stampFile: string, output: string, inputHash: string): boolean {
  if (force || !existsSync(stampFile) || !existsSync(output)) return false
  try {
    const parsed = JSON.parse(readFileSync(stampFile, 'utf8')) as Partial<BuildStamp>
    return parsed.inputHash === inputHash
      && typeof parsed.outputHash === 'string'
      && parsed.outputHash === sha256File(output)
  } catch {
    return false
  }
}

if (process.platform !== 'linux' && process.platform !== 'darwin') {
  if (hostAddonOnly) process.exit(0)
  throw new Error('build: system binaries are built on Linux or macOS; no native target for this host')
}
const host = `${process.platform}-${process.arch}`
const libc = process.platform === 'linux'
  ? ((process.report.getReport() as { header: { glibcVersionRuntime?: string } }).header.glibcVersionRuntime ? 'glibc' : 'musl')
  : undefined
const headers = resolve(dirname(process.execPath), '../include/node')
const stampDir = join(root, '.release', 'native-stamps')
const scriptHash = sha256File(import.meta.filename)
let cachedHeadersHash: string | undefined
let matched = 0

function computeInputHash(
  metadataHash: string,
  sourcePath: string,
  compiler: string,
  flags: readonly string[],
  headersHash: string,
  target: string,
): string {
  const hash = createHash('sha256')
  for (const item of [
    scriptHash,
    metadataHash,
    sha256File(sourcePath),
    compilerSignature(compiler),
    headersHash,
    target,
    ...flags,
  ]) {
    hash.update(item).update('\0')
  }
  return hash.digest('hex')
}

for (const name of readdirSync(join(root, 'packages')).sort()) {
  const dir = join(root, 'packages', name)
  const metadata = join(dir, 'prebuilds.json')
  if (!existsSync(metadata)) continue
  const spec = JSON.parse(readFileSync(metadata, 'utf8')) as { platform: string; binaries: Binary[] }
  if (spec.platform !== host) continue
  const metadataHash = sha256File(metadata)

  for (const binary of spec.binaries) {
    if (hostAddonOnly && (binary.kind !== 'node-api' || (binary.libc !== undefined && binary.libc !== libc))) continue
    const source = sources[binary.tool]
    if (source === undefined) throw new Error(`build: unknown tool ${binary.tool}`)
    const sourcePath = join(root, source)
    const output = join(dir, binary.path)
    let compiler: string
    let flags: string[]
    let headersHash = ''

    if (binary.kind === 'static-musl' && process.platform === 'linux' && binary.tool === 'landlock-run') {
      compiler = 'musl-gcc'
      flags = ['-std=c11', '-Os', '-Wall', '-Wextra', '-Werror', '-static', '-s']
    } else if (binary.kind === 'node-api' && binary.tool === 'flock' && binary.napi === 8) {
      if (!existsSync(join(headers, 'node_api.h'))) {
        throw new Error(`build: Node-API headers missing at ${headers}; use a Node installation with development headers`)
      }
      compiler = process.platform === 'linux' && binary.libc === 'musl' ? 'musl-gcc' : 'cc'
      flags = ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror', '-fPIC', '-fvisibility=hidden', '-DNAPI_VERSION=8', '-I', headers]
      if (process.platform === 'darwin') {
        if (binary.libc !== undefined) throw new Error('build: macOS flock does not select a Linux libc')
        flags.push('-bundle', '-undefined', 'dynamic_lookup', '-mmacosx-version-min=11.0')
      } else {
        if (binary.libc !== 'glibc' && binary.libc !== 'musl') {
          throw new Error('build: Linux flock must select glibc or musl')
        }
        flags.push('-shared')
      }
      cachedHeadersHash ??= hashHeaderDir(headers)
      headersHash = cachedHeadersHash
    } else {
      throw new Error(`build: unsupported ${binary.tool}/${binary.kind} target on ${host}`)
    }

    const inputHash = computeInputHash(
      metadataHash,
      sourcePath,
      compiler,
      flags,
      headersHash,
      `${host}:${libc ?? ''}:${binary.tool}:${binary.kind}:${binary.path}`,
    )
    const stampFile = join(stampDir, `${basename(dir)}__${binary.path.replace(/[^a-zA-Z0-9._-]+/g, '_')}.json`)
    if (stampIsValid(stampFile, output, inputHash)) {
      console.log(`build: up-to-date ${basename(dir)}/${binary.path}`)
      matched++
      continue
    }

    mkdirSync(dirname(output), { recursive: true })
    mkdirSync(join(root, '.release'), { recursive: true })
    const temporary = mkdtempSync(join(root, '.release', 'native-build-'))
    try {
      const pending = join(temporary, basename(output))
      const result = spawnSync(compiler, [...flags, '-o', pending, sourcePath], { stdio: 'inherit' })
      if (result.error) throw result.error
      if (result.status !== 0) throw new Error(`build: ${compiler} failed for ${binary.path}`)
      // Readers never see a truncated addon when source checks build concurrently.
      renameSync(pending, output)
      mkdirSync(stampDir, { recursive: true })
      const pendingStamp = join(temporary, 'stamp.json')
      const stamp: BuildStamp = { inputHash, outputHash: sha256File(output) }
      writeFileSync(pendingStamp, `${JSON.stringify(stamp)}\n`)
      renameSync(pendingStamp, stampFile)
    } finally {
      rmSync(temporary, { recursive: true, force: true })
    }
    console.log(`build: built ${basename(dir)}/${binary.path}`)
    matched++
  }
}
if (matched === 0) throw new Error(`build: no declared binaries for ${host}`)
