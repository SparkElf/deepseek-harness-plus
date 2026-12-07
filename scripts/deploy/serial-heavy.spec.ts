import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { removeFixtureSafely } from '../test-fixture-cleanup.ts'

const script = resolve(import.meta.dirname, 'serial-heavy.sh')
const bash = ['/bin/bash', '/usr/bin/bash'].find(candidate => existsSync(candidate)) ?? 'bash'

/** Environment with every host policy variable removed, so each case states its own. */
function policyEnv(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of ['CI', 'DSH_TYPESCRIPT_COMPILER', 'DSH_ALLOW_LOCAL_TS6', 'DSH_ALLOW_LOCAL_TS7', 'DSH_ALLOW_LOCAL_LINT', 'OXLINT_TSGOLINT_PATH']) {
    Reflect.deleteProperty(env, name)
  }
  return { ...env, ...overrides }
}

/** Source the gate in a fresh shell and call one of its functions. */
function sourceAndCall(call: string, env: NodeJS.ProcessEnv = {}) {
  const result = spawnSync(bash, ['-c', `source "$1"; ${call}`, 'bash', script], { encoding: 'utf8', env: policyEnv(env) })
  if (result.error !== undefined) throw result.error
  return result
}

describe('serial-heavy classify_command', () => {
  it.each([
    ['pnpm exec vitest run scripts/build.spec.ts', 'light'],
    ['tsx scripts/run-oxlint.ts --config .oxlintrc.staged.json --fix a.ts', 'light'],
    ['tsc-compat -b packages/util/brand', 'light'],
    ['tsc-compat -b --noCheck packages/util/brand', 'light'],
    ['tsc-compat -p apps/cli', 'light'],
    ['tsrs -b packages/util/brand', 'light'],
    ['tsc -p packages/util/brand/tsconfig.json', 'light'],
    ['pnpm install --frozen-lockfile', 'medium'],
    ['tsdown --config-loader native', 'medium'],
    ['tsc-compat -b packages/util/brand packages/util/brand-core', 'medium'],
    ['tsc -b --noCheck packages/a packages/b', 'medium'],
    ['tsrs -b packages/a packages/b', 'medium'],
    ['pnpm run typecheck', 'heavy'],
    ['tsx scripts/build.ts --scope typecheck', 'heavy'],
    ['tsc-compat -b tsconfig.client.json', 'heavy'],
    ['tsc-compat -p tsconfig.host.json', 'heavy'],
    ['tsrs -b tsconfig.host.json', 'heavy'],
    ['tsc-compat -b', 'heavy'],
    ['tsc-compat', 'heavy'],
    ['tsrs-lint --headless .', 'heavy'],
    ['pnpm run lint', 'heavy'],
    ['pnpm run lint:fix', 'heavy'],
    ['tsx scripts/run-oxlint.ts .', 'heavy'],
    ['pnpm run build:lib:host', 'heavy'],
    ['docker build .', 'heavy'],
    ['some-unknown-tool --flag', 'heavy'],
    ['echo hello', 'heavy'],
  ])('classifies %j as %s', (command, tier) => {
    const result = sourceAndCall(`classify_command ${JSON.stringify(command)}`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe(tier)
  })

  it('sourcing defines the functions without running the gate', () => {
    const result = sourceAndCall('type classify_command')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('function')
    expect(result.stderr).not.toContain('[serial-heavy]')
  })
})

describe('serial-heavy local policy guards', () => {
  it.each([
    [{}, 'tsx scripts/run-oxlint.ts .', 2],
    [{ DSH_ALLOW_LOCAL_LINT: '1' }, 'tsx scripts/run-oxlint.ts .', 2],
    [{}, 'tsx scripts/run-oxlint.ts --config .oxlintrc.staged.json a.ts', 2],
    [{}, 'pnpm run lint', 2],
    [{}, 'pnpm run lint:contracts-ready', 2],
    [{}, 'tsrs-lint --headless .', 2],
    [{ DSH_ALLOW_LOCAL_LINT: '1' }, 'tsrs-lint x', 2],
    [{ OXLINT_TSGOLINT_PATH: '/repo/node_modules/.bin/tsrs-lint' }, 'oxlint .', 2],
    [{ CI: 'true' }, 'tsx scripts/run-oxlint.ts .', 0],
    [{ CI: 'true' }, 'tsrs-lint x', 0],
    [{}, 'pnpm exec vitest run', 0],
    [{}, 'tsc-compat -b packages/util/brand', 0],
  ])('guard_local_full_lint with %j on %j exits %i', (env, command, status) => {
    const result = sourceAndCall(`guard_local_full_lint ${JSON.stringify(command)}`, env)
    expect(result.status, result.stderr).toBe(status)
  })

  it.each([
    [{ DSH_TYPESCRIPT_COMPILER: 'typescript6' }, 'tsc-compat -b', 2],
    [{ DSH_TYPESCRIPT_COMPILER: 'typescript6', DSH_ALLOW_LOCAL_TS6: '1' }, 'tsc-compat -b', 0],
    [{ DSH_TYPESCRIPT_COMPILER: 'typescript7' }, 'tsc-compat -b', 2],
    [{ DSH_TYPESCRIPT_COMPILER: 'typescript7', DSH_ALLOW_LOCAL_TS7: '1' }, 'tsc-compat -b', 0],
    [{}, 'pnpm run typecheck:cross-check', 2],
    [{ DSH_ALLOW_LOCAL_TS6: '1' }, 'pnpm run typecheck:cross-check', 0],
    [{ CI: 'true', DSH_TYPESCRIPT_COMPILER: 'typescript6' }, 'tsc-compat -b', 0],
    [{}, 'tsc-compat -b packages/util/brand', 0],
  ])('guard_local_compiler_fallback with %j on %j exits %i', (env, command, status) => {
    const result = sourceAndCall(`guard_local_compiler_fallback ${JSON.stringify(command)}`, env)
    expect(result.status, result.stderr).toBe(status)
  })
})

describe('serial-heavy execution', () => {
  it.runIf(process.platform === 'linux')('runs a light command under its own locks and reports the tier', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    onTestFinished(() => { removeFixtureSafely(home) })
    const result = spawnSync(bash, [script, '--light', '--', 'echo', 'ok'], {
      encoding: 'utf8',
      env: policyEnv({ DSH_HOME: home, DSH_DISABLE_CGROUP: '1' }),
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('ok\n')
    expect(result.stderr).toContain('[serial-heavy] tier=light')
    expect(existsSync(join(home, 'locks'))).toBe(true)
  }, 30_000)

  it.runIf(process.platform === 'linux')('refuses a local lint command before acquiring any slot', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    onTestFinished(() => { removeFixtureSafely(home) })
    const result = spawnSync(bash, [script, '--light', '--', 'tsx', 'scripts/run-oxlint.ts', '.'], {
      encoding: 'utf8',
      env: policyEnv({ DSH_HOME: home, DSH_DISABLE_CGROUP: '1' }),
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('lint never runs locally')
    expect(result.stdout).toBe('')
    expect(existsSync(join(home, 'locks'))).toBe(false)
  }, 30_000)
})
