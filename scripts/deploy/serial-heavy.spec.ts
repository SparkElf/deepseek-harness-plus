import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { removeFixtureSafely } from '../test-fixture-cleanup.ts'

const script = resolve(import.meta.dirname, 'serial-heavy.sh')
const bash = ['/bin/bash', '/usr/bin/bash'].find(candidate => existsSync(candidate)) ?? 'bash'

/** Environment with every host policy variable removed, so each case states its own. */
function policyEnv(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const name of ['CI', 'DSH_TYPESCRIPT_COMPILER', 'DSH_ALLOW_LOCAL_TS6', 'DSH_ALLOW_LOCAL_TS7', 'DSH_ALLOW_LOCAL_LINT', 'OXLINT_TSGOLINT_PATH', 'DSH_GATE_CONCURRENCY', 'DSH_SERIAL_HEAVY_ACTIVE_TIER', 'DSH_SERIAL_HEAVY_DEPTH']) {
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

/** Child pids of one process, read from procfs; empty when the process is gone. */
function procChildren(pid: number): number[] {
  try {
    return readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number)
  } catch {
    // The process exited between spawn and read; no children remain to report.
    return []
  }
}

/** Comm name of one process, empty when it is gone. */
function procComm(pid: number): string {
  try {
    return readFileSync(`/proc/${pid}/comm`, 'utf8').trim()
  } catch {
    // The process exited; an empty name never matches a lookup.
    return ''
  }
}

/** True while the pid exists and is neither zombie nor dead. */
function procRunning(pid: number): boolean {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const state = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0]
    return state !== 'Z' && state !== 'X'
  } catch {
    // No procfs entry means the process was reaped.
    return false
  }
}

/** Poll until the predicate holds, failing the test on timeout. */
async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('waitFor timed out')
    await new Promise(resolveDelay => setTimeout(resolveDelay, 100))
  }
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

  it.runIf(process.platform === 'linux')('propagates the command exit code', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    onTestFinished(() => { removeFixtureSafely(home) })
    const result = spawnSync(bash, [script, '--light', '--', 'bash', '-c', 'exit 7'], {
      encoding: 'utf8',
      env: policyEnv({ DSH_HOME: home, DSH_DISABLE_CGROUP: '1' }),
    })
    expect(result.status).toBe(7)
  }, 30_000)

  it.runIf(process.platform === 'linux')('promotes an explicit --light aggregate to heavy and runs it', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    const bin = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-bin-'))
    onTestFinished(() => { removeFixtureSafely(home); removeFixtureSafely(bin) })
    // A fake tsx keeps the aggregate-shaped command harmless; the gate prepends its Node
    // bin dir (which ships no tsx), so this stub wins on PATH.
    writeFileSync(join(bin, 'tsx'), '#!/bin/sh\necho "fake-tsx $*"\n', { mode: 0o755 })
    const result = spawnSync(bash, [script, '--light', '--', 'tsx', 'scripts/run-gates.ts', 'doc-sync'], {
      encoding: 'utf8',
      env: policyEnv({
        DSH_HOME: home,
        DSH_DISABLE_CGROUP: '1',
        DSH_HEAVY_MIN_AVAIL_KB: '0',
        PATH: `${bin}:${process.env.PATH ?? ''}`,
      }),
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('fake-tsx scripts/run-gates.ts doc-sync\n')
    expect(result.stderr).toContain('promoting light -> heavy')
    expect(result.stderr).toContain('tier=heavy')
  }, 30_000)

  it.runIf(process.platform === 'linux')('auto-sets DSH_GATE_CONCURRENCY=1 for a ci-contracts aggregate', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    const bin = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-bin-'))
    onTestFinished(() => { removeFixtureSafely(home); removeFixtureSafely(bin) })
    writeFileSync(join(bin, 'tsx'), '#!/bin/sh\necho "conc=${DSH_GATE_CONCURRENCY:-unset}"\n', { mode: 0o755 })
    const result = spawnSync(bash, [script, '--light', '--', 'tsx', 'scripts/run-gates.ts', 'ci-contracts'], {
      encoding: 'utf8',
      env: policyEnv({
        DSH_HOME: home,
        DSH_DISABLE_CGROUP: '1',
        DSH_HEAVY_MIN_AVAIL_KB: '0',
        PATH: `${bin}:${process.env.PATH ?? ''}`,
      }),
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('conc=1\n')
    expect(result.stderr).toContain('promoting light -> heavy')
    expect(result.stderr).toContain('auto-setting DSH_GATE_CONCURRENCY=1')
  }, 30_000)

  it.runIf(process.platform === 'linux')('respects an explicit DSH_GATE_CONCURRENCY for ci-contracts', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    const bin = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-bin-'))
    onTestFinished(() => { removeFixtureSafely(home); removeFixtureSafely(bin) })
    writeFileSync(join(bin, 'tsx'), '#!/bin/sh\necho "conc=${DSH_GATE_CONCURRENCY:-unset}"\n', { mode: 0o755 })
    const result = spawnSync(bash, [script, '--light', '--', 'tsx', 'scripts/run-gates.ts', 'ci-contracts'], {
      encoding: 'utf8',
      env: policyEnv({
        DSH_HOME: home,
        DSH_DISABLE_CGROUP: '1',
        DSH_HEAVY_MIN_AVAIL_KB: '0',
        DSH_GATE_CONCURRENCY: '2',
        PATH: `${bin}:${process.env.PATH ?? ''}`,
      }),
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('conc=2\n')
    expect(result.stderr).not.toContain('auto-setting')
  }, 30_000)

  it.runIf(process.platform === 'linux')('TERM to the wrapper reaps its own child and releases the slot', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    const child = spawn(bash, [script, '--medium', '--', 'sleep', '30'], {
      env: policyEnv({ DSH_HOME: home, DSH_DISABLE_CGROUP: '1' }),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let payload = 0
    onTestFinished(() => {
      if (payload !== 0) {
        try {
          process.kill(payload, 'SIGKILL')
        } catch {
          // The payload already exited and was reaped; nothing remains to kill.
        }
      }
      if (child.exitCode === null) child.kill('SIGKILL')
      removeFixtureSafely(home)
    })
    await waitFor(() => {
      payload = procChildren(child.pid ?? 0).find(pid => procComm(pid) === 'sleep') ?? 0
      return payload !== 0
    })
    expect(procRunning(payload)).toBe(true)
    child.kill('SIGTERM')
    const code = await new Promise<number | null>(resolveExit => child.on('exit', resolveExit))
    expect(code).toBe(143)
    await waitFor(() => !procRunning(payload))
    const probe = spawnSync('flock', ['-n', join(home, 'locks', 'medium-0.lock'), '-c', 'true'], { encoding: 'utf8' })
    expect(probe.status, probe.stderr).toBe(0)
  }, 30_000)
})

describe('serial-heavy aggregate tier promotion', () => {
  it.each([
    ['pnpm run doc-sync', true],
    ['pnpm --config.verify-deps-before-run=false run doc-sync', true],
    ['pnpm run hygiene', true],
    ['pnpm run check:ci:contracts', true],
    ['pnpm run build:artifacts', true],
    ['pnpm run website:build', true],
    ['pnpm run docs:build', true],
    ['pnpm run docs:build:mpa', true],
    ['pnpm doc-sync', true],
    ['npm run doc-sync', true],
    ['tsx scripts/run-gates.ts doc-sync', true],
    ['tsx scripts/run-gates.ts hygiene', true],
    ['tsx scripts/run-gates.ts ci-contracts', true],
    ['tsx scripts/build.ts --scope artifacts', true],
    ['tsx website/build.ts', true],
    ['pnpm --filter @deepseek-ai/website run build', true],
    ['pnpm run build', true],
    ['pnpm run typecheck', true],
    ['npm run build', true],
    ['vitest run packages/core/session', false],
    ['pnpm run test:focused --maxWorkers=1', false],
    ['tsrs -b packages/core/session', false],
    ['pnpm install --frozen-lockfile', false],
    ['pnpm exec tsdown', false],
    ['pnpm run verify-md-links', false],
    ['pnpm --filter @deepseek-ai/dsh-session run build', false],
    ['pnpm --filter @deepseek-ai/dsh-session run typecheck', false],
    ['echo hello', false],
  ])('is_aggregate_command %j -> %s', (command, expected) => {
    const result = sourceAndCall(`is_aggregate_command ${JSON.stringify(command)}`)
    expect(result.status, result.stderr).toBe(expected ? 0 : 1)
  })

  it.each([
    ['light', 'heavy'],
    ['medium', 'heavy'],
    ['heavy', 'heavy'],
  ] as const)('promotes an aggregate from %s to %s', (tier, effective) => {
    const result = sourceAndCall(`resolve_aggregate_tier ${tier} "pnpm run doc-sync"`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe(effective)
  })

  it.each(['light', 'medium', 'heavy'] as const)('keeps a non-aggregate %s request unchanged', (tier) => {
    const result = sourceAndCall(`resolve_aggregate_tier ${tier} "pnpm --filter @deepseek-ai/dsh-session run build"`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe(tier)
  })
})

describe('serial-heavy ci-contracts concurrency', () => {
  it.each([
    ['pnpm run check:ci:contracts', true],
    ['pnpm --config.verify-deps-before-run=false run check:ci:contracts', true],
    ['pnpm check:ci:contracts', true],
    ['npm run check:ci:contracts', true],
    ['tsx scripts/run-gates.ts ci-contracts', true],
    ['pnpm run doc-sync', false],
    ['tsx scripts/run-gates.ts doc-sync', false],
    ['pnpm run build', false],
  ])('is_ci_contracts_command %j -> %s', (command, expected) => {
    const result = sourceAndCall(`is_ci_contracts_command ${JSON.stringify(command)}`)
    expect(result.status, result.stderr).toBe(expected ? 0 : 1)
  })

  it('defaults ci-contracts to one worker when the caller sets nothing', () => {
    const result = sourceAndCall('effective_gate_concurrency "pnpm run check:ci:contracts"')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('1')
  })

  it('leaves other commands to the run-gates default', () => {
    const result = sourceAndCall('effective_gate_concurrency "pnpm run doc-sync"')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('')
  })

  it.each(['1', '2', '3'] as const)('respects an explicit DSH_GATE_CONCURRENCY=%s', (value) => {
    const result = sourceAndCall('effective_gate_concurrency "pnpm run check:ci:contracts"', { DSH_GATE_CONCURRENCY: value })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe(value)
  })
})

/** Source the gate with fixed memory readings and evaluate the heavy admission predicate. */
function heavyMemOk(availKb: number, swapFreeKb: number, env: NodeJS.ProcessEnv = {}) {
  return sourceAndCall(
    `mem_available_kb() { echo ${availKb}; }; mem_swap_free_kb() { echo ${swapFreeKb}; }; heavy_mem_ok`,
    env,
  )
}

describe('serial-heavy swap-aware heavy admission', () => {
  it.each([
    // The four controls: avail clause, empty swap, swap rescue, guardian.
    [6606029, 1992294, 0], // 6.3G avail + 1.9G swap: avail clause admits
    [3145728, 0, 1], // 3G avail + no swap: blocked
    [3145728, 3145728, 0], // 3G avail + 3G swap: rescue total 6G admits
    [3670016, 262144, 1], // 3.5G avail + 256M swap: guardian below 512M blocks rescue
    // Boundaries of the avail clause.
    [4194304, 0, 0], // exactly 4G
    [4194303, 0, 1], // 4G - 1K
    // Boundaries of the rescue total; the guardian boundary is isolated under the override below.
    [3145728, 3145727, 1], // total 6G - 1K
    [3670016, 524288, 1], // 3.5G avail + 512M swap: total below the 6G rescue floor
  ])('heavy_mem_ok avail=%iK swapfree=%iK -> %i', (avail, swap, status) => {
    const result = heavyMemOk(avail, swap)
    expect(result.status, result.stderr).toBe(status)
  })

  it('keeps the DSH_HEAVY_MIN_AVAIL_KB override for the avail clause', () => {
    expect(heavyMemOk(7340032, 0, { DSH_HEAVY_MIN_AVAIL_KB: '7340032' }).status).toBe(0)
    expect(heavyMemOk(6815744, 0, { DSH_HEAVY_MIN_AVAIL_KB: '7340032' }).status).toBe(1)
  })

  it('lets the guardian block the rescue alone when the avail override is higher', () => {
    const env = { DSH_HEAVY_MIN_AVAIL_KB: '6291456' }
    // 6G - 1K avail + 512M swap: rescue total clears 6G, guardian intact -> admits.
    expect(heavyMemOk(6291455, 524288, env).status).toBe(0)
    // Same avail, guardian broken: only the avail clause counts, and it is 1K short.
    expect(heavyMemOk(6291455, 524287, env).status).toBe(1)
  })

  it('keeps light and medium admission on pure MemAvailable', () => {
    const defaults = sourceAndCall('printf "%s %s" "$LIGHT_MIN_AVAIL_KB" "$MEDIUM_MIN_AVAIL_KB"')
    expect(defaults.status, defaults.stderr).toBe(0)
    expect(defaults.stdout).toBe('2621440 4194304')
    const body = sourceAndCall('type acquire_slot_flock')
    expect(body.status, body.stderr).toBe(0)
    expect(body.stdout).toContain('min_avail_kb')
    expect(body.stdout).not.toContain('heavy_mem_ok')
    expect(body.stdout).not.toContain('swap_free')
  })
})

describe('serial-heavy heavy lock acquisition', () => {
  it.runIf(process.platform === 'linux')('never holds heavy.lock while waiting on memory and tears down interruptibly', async () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    const child = spawn(bash, [script, '--heavy', '--', 'echo', 'ok'], {
      env: policyEnv({
        DSH_HOME: home,
        DSH_DISABLE_CGROUP: '1',
        DSH_HEAVY_MIN_AVAIL_KB: '999999999',
        DSH_HEAVY_SWAP_RESCUE_TOTAL_KB: '999999999',
        DSH_WAIT_POLL: '30',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stderr = ''
    child.stderr.on('data', chunk => { stderr += String(chunk) })
    onTestFinished(() => {
      if (child.exitCode === null) child.kill('SIGKILL')
      removeFixtureSafely(home)
    })
    await waitFor(() => stderr.includes('waiting on memory'))
    expect(stderr).toContain('before heavy lock')
    // The starvation form must not recur: a memory-starved waiter holds no lock,
    // so another heavy caller that fits can take the slot.
    const probe = spawnSync('flock', ['-n', join(home, 'heavy.lock'), '-c', 'true'], { encoding: 'utf8' })
    expect(probe.status, probe.stderr).toBe(0)
    const killedAt = Date.now()
    child.kill('SIGTERM')
    const code = await new Promise<number | null>(resolveExit => child.on('exit', resolveExit))
    expect(code).toBe(143)
    // Interruptible wait: teardown must not wait out the 30s poll interval.
    expect(Date.now() - killedAt).toBeLessThan(10_000)
  }, 30_000)

  it.runIf(process.platform === 'linux')('admits a heavy command at the threshold and releases the lock after exit', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-serial-heavy-spec-'))
    onTestFinished(() => { removeFixtureSafely(home) })
    const result = spawnSync(bash, [script, '--heavy', '--', 'echo', 'ok'], {
      encoding: 'utf8',
      env: policyEnv({ DSH_HOME: home, DSH_DISABLE_CGROUP: '1', DSH_HEAVY_MIN_AVAIL_KB: '0' }),
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toBe('ok\n')
    expect(result.stderr).toContain('[serial-heavy] tier=heavy')
    expect(result.stderr).toContain('cgroup=6G/8G/swap=1G')
    const probe = spawnSync('flock', ['-n', join(home, 'heavy.lock'), '-c', 'true'], { encoding: 'utf8' })
    expect(probe.status, probe.stderr).toBe(0)
  }, 30_000)
})
