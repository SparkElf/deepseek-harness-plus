/**
 * Host baseline contract: package DSH peers/dev pins, standalone installers,
 * e2e fallback/version check and CI must move together, without floating CLI tags.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** The host runtime the mount lane and the standalone installers pin. It follows
 *  `package.json#engines.dsh`, which is stricter than the peer floor: the plugin
 *  installs on this line or newer, so every place that actually runs it moves. */
const hostBaseline = '0.2.2-rc.3'
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const bash = readFileSync(new URL('../scripts/install.sh', import.meta.url), 'utf8')
const powershell = readFileSync(new URL('../scripts/install.ps1', import.meta.url), 'utf8')
const e2e = readFileSync(new URL('../scripts/e2e-common.sh', import.meta.url), 'utf8')
const ciUrl = new URL('../.github/workflows/ci.yml', import.meta.url)
/** The monorepo fork does not track the standalone repository's `.github`
 *  workflows; in that layout there is no CI pin to guard. */
const ci = existsSync(ciUrl) ? readFileSync(ciUrl, 'utf8') : undefined

describe('DSH host baseline', () => {
  it('keeps all DSH package peers and dev pins on the workspace generation', () => {
    // The monorepo publishes each DSH peer/dev expanded to the exact paired base
    // version (release/families validatePackedManifest owns that expansion);
    // workspace:* is the source form that keeps every pin on the one runtime
    // generation it ships with, instead of a floating npm caret.
    for (const section of ['peerDependencies', 'devDependencies'] as const) {
      const entries = Object.entries(pkg[section]).filter(([name]) => name.startsWith('@deepseek-ai/dsh-'))
      expect(entries.length, section).toBeGreaterThan(0)
      for (const [name, version] of entries) {
        expect(version, `${section}.${name}`).toBe('workspace:*')
      }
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
      expect(source).not.toMatch(/^\s*(?:source|\.)\s+[^\r\n]*e2e-common/m)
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
