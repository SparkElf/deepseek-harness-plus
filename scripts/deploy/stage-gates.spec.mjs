/**
 * Image stage gates: prove each rejection with a negative control, and pin the Dockerfile wiring.
 *
 * The gates run in-image during `docker build`; that path needs a full build and is exercised by the
 * next release build. These tests exercise the pure helpers on per-test temp fixtures and prove a
 * broken source install, an unresolvable bundle row, a missing host face, an unresolved peer, and an
 * unclean boot each turn the gate red. The wiring pins refuse a Dockerfile that drops a gate or moves
 * it off the layer that produces the fact.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import {
  bootHealthOk,
  checkBundleMounts,
  checkSourceInstall,
  parseBootHealth,
} from '../../images/workspace/context/stage-gates.mjs'

const contextDir = join(import.meta.dirname, '..', '..', 'images', 'workspace', 'context')
const gatePath = join(contextDir, 'stage-gates.mjs')

/**
 * Run checkPluginFacesAndPeers in a clean child Node process.
 *
 * The helper resolves peers with createRequire; vitest's vite-node runner intercepts module
 * resolution in-process and would resolve a peer from the repository's own node_modules, masking the
 * missing-peer defect. A child process resolves natively, exactly as the gate does in-image.
 * @param fixtureRoot - the profile fixture directory.
 * @returns the helper's `{ok, problems, count}` verdict.
 */
function pluginVerdict(fixtureRoot) {
  // vitest exports NODE_PATH pointing at the repository's own .pnpm/node_modules; a child that
  // inherits it would resolve a "missing" peer from the repo and mask the defect. Strip it so the
  // child resolves only from the fixture, exactly as the gate does in-image.
  const { NODE_PATH: _nodePath, ...env } = process.env
  const out = execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { checkPluginFacesAndPeers } from ${JSON.stringify(gatePath)};`
    + 'console.log(JSON.stringify(checkPluginFacesAndPeers(process.argv[1])))', fixtureRoot],
  { encoding: 'utf8', env })
  return JSON.parse(out.trim())
}

function scratch() {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-stage-gates-spec-'))
  onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
  return directory
}

/** A minimal whole source tree: CLI entry source, one parseable workspace manifest, vendored cordis. */
function sourceFixture() {
  const root = scratch()
  mkdirSync(join(root, 'apps/cli/src'), { recursive: true })
  writeFileSync(join(root, 'apps/cli/src/bin.ts'), 'export {}\n')
  mkdirSync(join(root, 'packages/core/session'), { recursive: true })
  writeFileSync(join(root, 'packages/core/session/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-session' }))
  mkdirSync(join(root, 'vendor/cordis'), { recursive: true })
  writeFileSync(join(root, 'vendor/cordis/package.json'), JSON.stringify({ name: '@deepseek-ai/cordis' }))
  mkdirSync(join(root, 'node_modules/@deepseek-ai/dsh-session'), { recursive: true })
  writeFileSync(join(root, 'node_modules/@deepseek-ai/dsh-session/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-session' }))
  return root
}

/** A profile fixture with the given bundle rows and installed package directories. */
function profileFixture(bundles, installed) {
  const root = scratch()
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dsh: { profile: { bundles } } }))
  for (const [dir, manifest] of Object.entries(installed)) {
    mkdirSync(join(root, 'node_modules', dir), { recursive: true })
    writeFileSync(join(root, 'node_modules', dir, 'package.json'), JSON.stringify(manifest))
  }
  return root
}

describe('checkSourceInstall', () => {
  it('accepts a whole source install', () => {
    expect(checkSourceInstall(sourceFixture()).ok).toBe(true)
  })

  it('rejects a missing CLI entry source', () => {
    const root = sourceFixture()
    rmSync(join(root, 'apps/cli/src/bin.ts'))
    const result = checkSourceInstall(root)
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toMatch(/missing CLI entry source/u)
  })

  it('rejects an unparseable workspace manifest', () => {
    const root = sourceFixture()
    writeFileSync(join(root, 'packages/core/session/package.json'), '{ truncated')
    expect(checkSourceInstall(root).problems.join()).toMatch(/unparseable manifest/u)
  })

  it('rejects a missing vendored core', () => {
    const root = sourceFixture()
    rmSync(join(root, 'vendor/cordis'), { recursive: true })
    expect(checkSourceInstall(root).problems.join()).toMatch(/vendored core vendor\/cordis is missing/u)
  })

  // A dangling symlink needs symlink privilege Windows CI runners may lack; the POSIX lane owns it.
  it.skipIf(process.platform === 'win32')('rejects a dangling official-scope dependency link', () => {
    const root = sourceFixture()
    symlinkSync(join(root, 'does-not-exist'), join(root, 'node_modules/@deepseek-ai/dsh-broken'))
    expect(checkSourceInstall(root).problems.join()).toMatch(/dangling dependency link/u)
  })
})

describe('checkBundleMounts', () => {
  it('accepts rows that resolve, including the unscoped alias form', () => {
    const root = profileFixture(['@sparkelf/dsh-x', 'dsh-y'], {
      '@sparkelf/dsh-x': { name: '@sparkelf/dsh-x' },
      '@sparkelf/dsh-y': { name: '@sparkelf/dsh-y' },
    })
    const result = checkBundleMounts(root)
    expect(result.ok).toBe(true)
    expect(result.count).toBe(2)
  })

  it('rejects a row whose package the install never delivered', () => {
    const root = profileFixture(['@sparkelf/dsh-x', '@sparkelf/dsh-missing'], {
      '@sparkelf/dsh-x': { name: '@sparkelf/dsh-x' },
    })
    const result = checkBundleMounts(root)
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toMatch(/bundle not resolvable: @sparkelf\/dsh-missing/u)
  })

  it('rejects a profile that declares no bundle', () => {
    const root = profileFixture([], {})
    expect(checkBundleMounts(root).ok).toBe(false)
  })
})

describe('checkPluginFacesAndPeers', () => {
  function pluginFixture({ face = true, peer = true } = {}) {
    const root = scratch()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ dsh: { profile: { bundles: ['@sparkelf/dsh-x'] } } }))
    const dir = join(root, 'node_modules/@sparkelf/dsh-x')
    mkdirSync(join(dir, 'lib'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: '@sparkelf/dsh-x',
      main: 'lib/index.js',
      peerDependencies: { '@deepseek-ai/dsh-tools': '0.3.0' },
    }))
    if (face) writeFileSync(join(dir, 'lib/index.js'), 'export {}\n')
    if (peer) {
      mkdirSync(join(root, 'node_modules/@deepseek-ai/dsh-tools'), { recursive: true })
      writeFileSync(join(root, 'node_modules/@deepseek-ai/dsh-tools/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-tools' }))
    }
    return root
  }

  it('accepts a plugin with its host face and a resolvable peer', () => {
    expect(pluginVerdict(pluginFixture()).ok).toBe(true)
  })

  it('rejects a host plugin missing lib/index.js', () => {
    const result = pluginVerdict(pluginFixture({ face: false }))
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toMatch(/missing host face/u)
  })

  it('rejects a plugin whose official peer does not resolve', () => {
    const result = pluginVerdict(pluginFixture({ peer: false }))
    expect(result.ok).toBe(false)
    expect(result.problems.join()).toMatch(/peer unresolved: @deepseek-ai\/dsh-tools/u)
  })
})

describe('parseBootHealth / bootHealthOk', () => {
  const clean = 'dsh web: http://127.0.0.1:3080/?token=tok_123-ABC\napp ready\n'

  it('reads a clean boot as healthy', () => {
    const health = parseBootHealth(clean)
    expect(health.token).toBe('tok_123-ABC')
    expect(bootHealthOk(health)).toBe(true)
  })

  it('rejects a typert ownership error', () => {
    const health = parseBootHealth(clean + 'typert registry ownership conflict\n')
    expect(health.typertErrors).toBeGreaterThan(0)
    expect(bootHealthOk(health)).toBe(false)
  })

  it('rejects a skipped or disabled plugin row', () => {
    for (const line of ['skipping profile bundle "@sparkelf/dsh-quant"', 'disabling profile plugin row "auto-review"']) {
      const health = parseBootHealth(clean + line + '\n')
      expect(health.pluginSkips, line).toBeGreaterThan(0)
      expect(bootHealthOk(health), line).toBe(false)
    }
  })

  it('rejects a boot with no launch token', () => {
    expect(bootHealthOk(parseBootHealth('app ready\n'))).toBe(false)
  })
})

describe('Dockerfile stage-gate wiring', () => {
  const plus = readFileSync(join(contextDir, 'Dockerfile.plus-cli-src'), 'utf8')
  const runtime = readFileSync(join(contextDir, 'Dockerfile.runtime-cli'), 'utf8')

  it('copies the gate into the plus layer and runs source-install after the source install', () => {
    expect(plus).toMatch(/COPY stage-gates\.mjs \/usr\/local\/lib\/stage-gates\.mjs/u)
    const install = plus.indexOf('pnpm install --frozen-lockfile')
    const gate = plus.indexOf('stage-gates.mjs source-install')
    expect(install).toBeGreaterThan(-1)
    expect(gate).toBeGreaterThan(install)
  })

  it('runs the apply and profile-install gates after the one-shot install and profile rename', () => {
    const install = plus.indexOf('dsh-plus install --edition team --dsh-root /opt/dsh-source')
    const rename = plus.indexOf('mv /opt/dsh-home/profiles/plus /opt/dsh-home/profiles/dataops-web')
    const applyGate = plus.indexOf('stage-gates.mjs apply')
    const profileGate = plus.indexOf('stage-gates.mjs profile-install')
    expect(install).toBeGreaterThan(-1)
    expect(rename).toBeGreaterThan(install)
    expect(applyGate).toBeGreaterThan(rename)
    expect(profileGate).toBeGreaterThan(applyGate)
  })

  it('runs the runtime-boot gate in the runtime layer', () => {
    expect(runtime).toMatch(/RUN node \/usr\/local\/lib\/stage-gates\.mjs runtime-boot/u)
  })
})