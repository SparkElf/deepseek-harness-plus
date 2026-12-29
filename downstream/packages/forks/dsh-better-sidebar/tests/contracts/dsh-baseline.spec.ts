/**
 * Host baseline contract: package DSH peers/dev pins, standalone installers,
 * e2e fallback/version check and CI must move together, without floating CLI tags.
 */
import { existsSync, readFileSync } from 'node:fs'
import { satisfies } from 'semver'
import { describe, expect, it } from 'vitest'

const baseline = '0.4.0-rc.1'
/** The host runtime the mount lane and the standalone installers pin. It follows
 *  `package.json#engines.dsh`, which is stricter than the peer floor: the plugin
 *  installs on this line or newer, so every place that actually runs it moves. */
const hostBaseline = '0.4.0-rc.1'
const nodeEngine = '^24.22.3 || >=26.13.1'
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
const bash = readFileSync(new URL('../../scripts/install.sh', import.meta.url), 'utf8')
const powershell = readFileSync(new URL('../../scripts/install.ps1', import.meta.url), 'utf8')
const e2e = readFileSync(new URL('../../scripts/e2e-common.sh', import.meta.url), 'utf8')
const ciUrl = new URL('../../.github/workflows/ci.yml', import.meta.url)
/** The monorepo fork does not track the standalone repository's `.github`
 *  workflows; in that layout there is no CI pin to guard. */
const ci = existsSync(ciUrl) ? readFileSync(ciUrl, 'utf8') : undefined

describe('DSH host baseline', () => {
  it('keeps all DSH package peers floating and dev pins on the workspace generation', () => {
    // The monorepo keeps devDependencies on workspace:* (the release tooling
    // expands them to the paired base version); published peers stay floating
    // prerelease-aware ranges that admit the deployment host (0.4.0-rc.1) and
    // reject the next minor series.
    const peerEntries = Object.entries(pkg.peerDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
    expect(peerEntries.length, 'peerDependencies').toBeGreaterThan(0)
    for (const [name, range] of peerEntries) {
      expect(range, `peerDependencies.${name}`).not.toBe(pkg.version)
      expect(satisfies(baseline, String(range), { includePrerelease: true }), `peerDependencies.${name}`).toBe(true)
      expect(satisfies('0.5.0-0', String(range), { includePrerelease: true }), `peerDependencies.${name}`).toBe(false)
    }
    const devEntries = Object.entries(pkg.devDependencies).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
    expect(devEntries.length, 'devDependencies').toBeGreaterThan(0)
    for (const [name, version] of devEntries) {
      expect(version, `devDependencies.${name}`).toBe('workspace:*')
    }
  })

  it('keeps the Node baseline aligned across manifest and scripts', () => {
    expect(pkg.engines?.node).toBe(nodeEngine)
    for (const source of [bash, powershell, e2e]) {
      expect(source).toContain(nodeEngine)
    }
  })

  it('does not publish or depend on the retired invariant companion', () => {
    expect(pkg.exports).not.toHaveProperty('./invariant')
    expect(pkg.files).not.toContain('lib/invariant.js')
    for (const section of ['peerDependencies', 'devDependencies', 'dependencies']) {
      expect(pkg[section]).not.toHaveProperty('@deepseek-ai/dsh-invariants')
    }
  })

  it('pins both standalone installer npx fallbacks', () => {
    expect(bash).toContain(`printf 'npx -y --package @deepseek-ai/dsh@${hostBaseline} dsh'`)
    expect(powershell).toContain(`$cliArgs = @('-y', '--package', '@deepseek-ai/dsh@${hostBaseline}', 'dsh', 'plugin'`)
    for (const source of [bash, powershell]) {
      expect(source).not.toMatch(/^\s*(?:source|\.)\s+(?:\S[^\r\n]*)?e2e-common/m)
    }
  })

  it('pins the e2e fallback and expected version to the same baseline', () => {
    expect(e2e).toContain('DSH_NPX_SPEC="${DSH_NPX_SPEC:-@deepseek-ai/dsh@' + hostBaseline + '}"')
    expect(e2e).toContain('expected="${DSH_EXPECT_VERSION:-' + hostBaseline + '}"')
  })

  if (ci !== undefined) {
    it.each(['\n', '\r\n'])('pins CI with its heap budget and peer resolution intact (%j)', (eol) => {
      // Git may check out YAML as CRLF on Windows; the contract is the same.
      const source = ci.replace(/\r?\n/g, eol)
      expect(source).toContain(`NODE_OPTIONS: --max-old-space-size=4096${eol}        run: npm install -g @deepseek-ai/dsh@${hostBaseline}${eol}`)
      expect(source).not.toMatch(/^\s*run:.*--legacy-peer-deps/m)
    })
  }
})
