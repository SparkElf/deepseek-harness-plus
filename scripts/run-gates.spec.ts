import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi, type MockInstance } from 'vitest'
import {
  cliGateOptions,
  collectDescendants,
  defaultConcurrency,
  formatGateResultReason,
  gatesForMode,
  parsePidPpidLines,
  runGate,
  runGateWithRetry,
  runGates,
  taskkillArgs,
  type Gate,
  type GateResult,
} from './run-gates.ts'

// The cli-help leaf reads its child allowance from the environment; graph
// fixtures must not inherit the value of the lane that runs this file.
beforeEach(() => {
  vi.stubEnv('DSH_CLI_HELP_CONCURRENCY', undefined)
})
afterEach(() => vi.unstubAllEnvs())

/**
 * Capture output a gate streams through runGate's streamOutput path.
 * @param onOutput - optional observer called after each captured chunk.
 * @returns the accumulated chunks and the stdout spy to restore in finally.
 */
function captureStreamedOutput(onOutput?: (chunks: readonly string[]) => void): { writes: string[]; write: MockInstance } {
  const writes: string[] = []
  const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    writes.push(String(chunk))
    onOutput?.(writes)
    return true
  })
  return { writes, write }
}

/**
 * A process has stopped executing when its /proc entry is gone, or when it
 * lingers as a zombie ('Z') — an un-reaped but dead entry still answers
 * kill(pid, 0), so existence is not a liveness check. Non-Linux falls back to
 * kill(pid, 0), whose ESRCH means the process is gone.
 */
function procStopped(pid: number): boolean {
  if (process.platform === 'linux') {
    try {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
      return /\)\s+Z\s/.test(stat)
    } catch {
      return true
    }
  }
  try {
    process.kill(pid, 0)
    return false
  } catch {
    return true
  }
}

/**
 * Wait until the captured output contains `marker` and the grandchild pid the
 * gate printed, then return that pid.
 * @param writes - chunks captured from the gate's streamed stdout.
 * @param marker - the output line that proves the gate reached the abort point.
 * @param deadline - fail the wait when exceeded.
 * @returns the grandchild pid printed by the gate script.
 */
async function waitForGrandchildPid(writes: string[], marker: string, deadline: number): Promise<number> {
  let pid: number | undefined
  while ((pid === undefined || !writes.join('').includes(marker)) && Date.now() < deadline) {
    const match = writes.join('').match(/grandchild:(\d+)/)
    if (match !== null) pid = Number(match[1])
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  expect(pid ?? 0).toBeGreaterThan(0)
  expect(writes.join('')).toContain(marker)
  return pid!
}

/**
 * Abort the run and assert it settles marked aborted with the grandchild no
 * longer executing — the abort path must have signalled it from the captured
 * descendant list rather than settling over a live orphan.
 * @param promise - the pending `runGate` promise.
 * @param controller - the signal source to abort.
 * @param pid - the grandchild pid the gate script printed.
 */
async function abortAndExpectTreeStopped(promise: Promise<GateResult>, controller: AbortController, pid: number): Promise<void> {
  controller.abort()
  const result = await promise
  expect(result.aborted).toBe(true)
  const stopDeadline = Date.now() + 8000
  while (!procStopped(pid) && Date.now() < stopDeadline) {
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  expect(procStopped(pid)).toBe(true)
}


function gate(id: string, options: Partial<Gate> = {}): Gate {
  return {
    id,
    label: id,
    displayCommand: `run ${id}`,
    command: process.execPath,
    args: ['-e', ''],
    ...options,
  }
}

function resultFor(subject: Gate, status: GateResult['status'] = 'passed'): GateResult {
  return {
    gate: subject,
    status,
    durationMs: 10,
    output: [],
    exitCode: status === 'passed' ? 0 : 1,
    signalCode: null,
  }
}

function withPnpmEntrypoint<T>(action: () => T, entrypoint = '/private/pnpm.cjs'): T {
  const previous = process.env.npm_execpath
  process.env.npm_execpath = entrypoint
  try {
    return action()
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, 'npm_execpath')
    else process.env.npm_execpath = previous
  }
}

function withEnv<T>(name: string, value: string | undefined, action: () => T): T {
  const previous = process.env[name]
  if (value === undefined) Reflect.deleteProperty(process.env, name)
  else process.env[name] = value
  try {
    return action()
  } finally {
    if (previous === undefined) Reflect.deleteProperty(process.env, name)
    else process.env[name] = previous
  }
}

// Mutates worker-global state: only use for synchronous, non-concurrent graph inspection.
function withNodeVersion<T>(version: string, action: () => T): T {
  const original = Object.getOwnPropertyDescriptor(process.versions, 'node')!
  Object.defineProperty(process.versions, 'node', { ...original, value: version })
  try { return action() } finally { Object.defineProperty(process.versions, 'node', original) }
}

describe('default concurrency', () => {
  it('caps local defaults below the CPU count Node reports', () => {
    expect(defaultConcurrency('node-compat', 60, 256, {})).toEqual({
      workers: 4,
      source: '4 local default worker(s) of 256 CPU(s)',
    })
    expect(defaultConcurrency('node-compat', 60, 2, {}).workers).toBe(2)
    expect(defaultConcurrency('node-compat', 60, 8, {}).workers).toBe(4)
  })

  it('shares the CI budget with the gate count', () => {
    expect(defaultConcurrency('ci-contracts', 17, 4, { CI: 'true' })).toEqual({
      workers: 4,
      source: '4 available CPU(s)',
    })
    expect(defaultConcurrency('ci-contracts', 3, 16, { CI: 'true' }).workers).toBe(3)
  })
})

describe('gate graph validation', () => {
  it.each([
    'ci-contracts',
    'node-compat',
    'check-all',
    'hygiene',
    'doc-sync',
    'doc-quick',
  ] as const)('constructs and executes preflight for a valid non-empty %s graph', async (mode) => {
    const subject = withPnpmEntrypoint(() => gatesForMode(mode))
    const execute = vi.fn(async (item: Gate) => resultFor(item))

    await expect(runGates(subject, subject.length, execute)).resolves.toHaveLength(subject.length)
  })

  it('checks all maintained repository references locally and in CI', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>
    }
    for (const mode of ['doc-sync', 'doc-quick', 'ci-contracts'] as const) {
      const gates = withPnpmEntrypoint(() => gatesForMode(mode))
      expect(gates).toContainEqual(expect.objectContaining({
        id: 'repository-references',
        displayCommand: 'pnpm run verify-repository-references',
      }))
    }
    expect(scripts['verify-repository-references']).toBe('tsx scripts/verify-repository-references.ts')
  })

  it('keeps the public repository link policy in the documentation gate', () => {
    const ids = withPnpmEntrypoint(() => gatesForMode('doc-sync').map(subject => subject.id))

    expect(ids).toContain('public-repository-links')
  })

  it.each([undefined, ''])('allocates one CLI help child inside each aggregate when its allowance is %j', (raw) => {
    vi.stubEnv('DSH_CLI_HELP_CONCURRENCY', raw)
    for (const mode of ['doc-sync', 'check-all'] as const) {
      const gates = withPnpmEntrypoint(() => gatesForMode(mode))
      expect(gates.find(gate => gate.id === 'cli-help')).toMatchObject({ env: { DSH_CLI_HELP_CONCURRENCY: '1' } })
      expect(gates.filter(gate => gate.id !== 'cli-help').every(gate => gate.env?.DSH_CLI_HELP_CONCURRENCY === undefined)).toBe(true)
    }
  })

  it.each(['3', 'invalid'])('passes an explicit CLI help allowance %j to its owner', (raw) => {
    vi.stubEnv('DSH_CLI_HELP_CONCURRENCY', raw)
    const gates = withPnpmEntrypoint(() => gatesForMode('doc-sync'))
    expect(gates.find(gate => gate.id === 'cli-help')).toMatchObject({ env: { DSH_CLI_HELP_CONCURRENCY: raw } })
  })

  it('checks retrospective releases alongside the current persistence history', () => {
    for (const mode of ['doc-sync'] as const) {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))
      expect(ids).toEqual(expect.arrayContaining(['persistence-changes', 'persistence-releases']))
    }
  })

  it('requires complete Session format references locally and in CI', () => {
    const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      scripts: Record<string, string>
    }
    for (const mode of ['doc-sync', 'doc-quick', 'ci-contracts'] as const) {
      expect(withPnpmEntrypoint(() => gatesForMode(mode))).toContainEqual(expect.objectContaining({
        id: 'persistence-formats',
        displayCommand: 'pnpm run verify-persistence-formats',
      }))
    }
    expect(scripts['verify-persistence-formats']).toBe('tsx scripts/persistence-formats.ts')
  })

  it('keeps package-group subsystem ownership in the documentation gate', () => {
    const ids = withPnpmEntrypoint(() => gatesForMode('doc-sync').map(subject => subject.id))

    expect(ids).toContain('subsystem-pages')
  })

  it('derives the quick documentation aggregate from marked doc-sync leaves', () => {
    const full = withPnpmEntrypoint(() => gatesForMode('doc-sync'))
    const quick = withPnpmEntrypoint(() => gatesForMode('doc-quick'))

    expect(quick).toEqual(full.filter(gate => gate.quick === true))
  })

  it('checks the recorded npm dependency catalog in both documentation aggregates', () => {
    for (const mode of ['doc-sync', 'doc-quick'] as const) {
      expect(withPnpmEntrypoint(() => gatesForMode(mode).find(gate => gate.id === 'dependency-catalog')))
        .toMatchObject({ args: ['/private/pnpm.cjs', 'run', 'verify-dependency-catalog'] })
    }
  })

  it('keeps the hygiene aggregate aligned with the package script checks', () => {
    const ids = withPnpmEntrypoint(() => gatesForMode('hygiene').map(subject => subject.id))

    expect(ids).toEqual([
      'rescope-vendor', 'publint', 'constraints', 'default-product-isolation', 'product-use', 'official-bundle-catalog', 'provider-data', 'package-dependencies', 'application-entrypoints',
      'dsh-package-licenses', 'node-next-types', 'client-package-consumer-types',
      'optional-dependency-imports', 'client-packages', 'installer-locales', 'locale-metadata', 'client-ui-i18n', 'client-route-resolution', 'no-bare-dispatcher',
      'typescript-compiler', 'plugin-record-callers', 'verify-kit-usage', 'evidence-upload-policy', 'exec-host-functions',
      'no-new-deprecated-api-uses', 'typed-errors', 'css-selectors', 'theme-attributes', 'cordis-root', 'no-top-level-await', 'plugin-entry-exports',
      'src-no-artifacts',
      'vendor-assets-line',
      'cordis-config', 'runtime-closure',
    ])
  })

  it('includes JSON resource checks in local and CI aggregates', () => {
    for (const mode of ['i18n', 'check-all', 'hygiene'] as const) {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(gate => gate.id))
      expect(ids).toEqual(expect.arrayContaining(['installer-locales', 'locale-metadata']))
      if (mode !== 'i18n') expect(ids).not.toContain('locale-dictionaries')
    }
    expect(withPnpmEntrypoint(() => gatesForMode('i18n').map(gate => gate.id)))
      .toEqual(['installer-locales', 'locale-metadata', 'locale-dictionaries'])
  })

  it('caps the local hygiene aggregate at eight workers', () => {
    const ids = withPnpmEntrypoint(() => gatesForMode('hygiene').map(subject => subject.id))

    expect(defaultConcurrency('hygiene', ids.length, 16, { CI: 'true' })).toEqual({
      workers: 8,
      source: '16 available CPU(s), hygiene cap 8',
    })
    expect(defaultConcurrency('doc-sync', 43, 256, {})).toEqual({
      workers: 4,
      source: '4 local default worker(s) of 256 CPU(s), doc-sync cap 8',
    })
  })

  it('schedules the longest documentation leaves before short checks', () => {
    const ids = withPnpmEntrypoint(() => gatesForMode('doc-sync').map(subject => subject.id))

    expect(ids.slice(0, 10)).toEqual([
      'doc-typecheck', 'docs-site-build', 'cli-help', 'markdown-links', 'type-equivalence',
      'cordis-catalog', 'cordis-inspect-catalog', 'workflow-guest', 'mermaid', 'translation-pairing',
    ])
  })

  it('launches a native pnpm entrypoint directly', () => {
    const entrypoint = String.raw`C:\Program Files\pnpm\pnpm.exe`
    const subject = withPnpmEntrypoint(() => gatesForMode('check-all')[0], entrypoint)

    expect(subject).toMatchObject({
      command: entrypoint,
      args: ['run', 'verify-runtime-closure'],
    })
  })

  it.each(['check-all', 'hygiene'] as const)(
    'keeps the DSH package license policy in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('dsh-package-licenses')
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'rejects new deprecated API uses in %s',
    (mode) => {
      const gate = withPnpmEntrypoint(() => gatesForMode(mode).find(subject => subject.id === 'no-new-deprecated-api-uses'))

      expect(gate?.args).toContain('verify-no-new-deprecated-api-uses')
      expect(gate?.allowFailure).not.toBe(true)
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'enforces typed error checks in %s',
    (mode) => {
      const gate = withPnpmEntrypoint(() => gatesForMode(mode).find(subject => subject.id === 'typed-errors'))

      expect(gate?.args).toContain('verify-typed-errors')
      expect(gate?.allowFailure).not.toBe(true)
    },
  )

  it.each(['check-all', 'hygiene', 'ci-contracts'] as const)(

    'rejects new Cordis root reads in %s',
    (mode) => {
      const gate = withPnpmEntrypoint(() => gatesForMode(mode).find(subject => subject.id === 'cordis-root'))

      expect(gate?.args).toContain('verify-cordis-root')
      expect(gate?.allowFailure).not.toBe(true)
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'rejects theme presenter attributes in feature plugins in %s',
    (mode) => {
      const gate = withPnpmEntrypoint(() => gatesForMode(mode).find(subject => subject.id === 'theme-attributes'))

      expect(gate?.args).toContain('verify-theme-attributes')
      expect(gate?.allowFailure).not.toBe(true)
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'keeps package dependency enforcement in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('package-dependencies')
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'executes default-product experimental isolation in %s',
    (mode) => {
      const gate = withPnpmEntrypoint(() => gatesForMode(mode)
        .find(subject => subject.id === 'default-product-isolation'))

      expect(gate?.args).toContain('verify-default-product-isolation')
      expect(gate?.allowFailure).not.toBe(true)
    },
  )

  it.each(['check-all', 'hygiene', 'ci-contracts'] as const)(
    'keeps the client dependency policy in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('client-packages')
    },
  )

  it.each(['check-all'] as const)(
    'keeps weighted approval policy tests in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('approval-policy')
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'keeps hard-coded Client UI copy enforcement in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('client-ui-i18n')
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'keeps browser app-route resolution enforcement in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('client-route-resolution')
    },
  )

  it.each(['check-all', 'hygiene'] as const)(
    'keeps application entrypoint enforcement in %s',
    (mode) => {
      const ids = withPnpmEntrypoint(() => gatesForMode(mode).map(subject => subject.id))

      expect(ids).toContain('application-entrypoints')
    },
  )

  it.each([
    ['empty', [], /gate graph has no gates/],
    ['duplicate ids', [gate('same'), gate('same')], /duplicate gate id "same"/],
    ['unknown dependencies', [gate('subject', { needs: ['missing'] })], /depends on unknown gate "missing"/],
    ['unknown ordering predecessors', [gate('subject', { after: ['missing'] })], /waits for unknown gate "missing"/],
    ['cycles', [gate('first', { needs: ['second'] }), gate('second', { needs: ['first'] })], /dependency cycle: first -> second -> first/],
    ['mixed cycles', [gate('first', { after: ['second'] }), gate('second', { needs: ['first'] })], /dependency cycle: first -> second -> first/],
  ] as const)('rejects %s before starting a child', async (_label, invalid, message) => {
    const execute = vi.fn(async (subject: Gate) => resultFor(subject))

    await expect(runGates([...invalid], 1, execute)).rejects.toThrow(message)
    expect(execute).not.toHaveBeenCalled()
  })

  it('rejects an invalid worker count before starting a child', async () => {
    const execute = vi.fn(async (subject: Gate) => resultFor(subject))

    await expect(runGates([gate('subject')], 0, execute)).rejects.toThrow('max concurrency must be a positive integer')
    expect(execute).not.toHaveBeenCalled()
  })

  it('skips dependents after their prerequisite fails', async () => {
    const dependent = gate('dependent', { needs: ['root'] })
    const root = gate('root')
    const execute = vi.fn(async (subject: Gate) => resultFor(subject, 'failed'))

    const results = await runGates([dependent, root], 1, execute)

    expect(execute).toHaveBeenCalledOnce()
    expect(execute).toHaveBeenCalledWith(root, undefined)
    expect(results[0]).toMatchObject({ gate: dependent, status: 'skipped', error: 'dependency failed or skipped: root' })
  })

  it('runs an ordered follower after its predecessor fails', async () => {
    const follower = gate('follower', { after: ['root'] })
    const root = gate('root')
    const execute = vi.fn(async (subject: Gate) => resultFor(subject, subject === root ? 'failed' : 'passed'))

    const results = await runGates([follower, root], 2, execute)

    expect(execute.mock.calls.map(([subject]) => subject.id)).toEqual(['root', 'follower'])
    expect(results.map(result => result.status)).toEqual(['passed', 'failed'])
  })

  it('runs an ordered follower after its predecessor is skipped', async () => {
    const follower = gate('follower', { after: ['dependent'] })
    const dependent = gate('dependent', { needs: ['root'] })
    const root = gate('root')
    const execute = vi.fn(async (subject: Gate) => resultFor(subject, subject === root ? 'failed' : 'passed'))

    const results = await runGates([follower, dependent, root], 2, execute)

    expect(execute.mock.calls.map(([subject]) => subject.id)).toEqual(['root', 'follower'])
    expect(results.map(result => result.status)).toEqual(['passed', 'skipped', 'failed'])
  })
})

describe('Doc sync preparation', () => {
  it('keeps standalone doc sync responsible for preparation', () => {
    const docTypecheck = withPnpmEntrypoint(() =>
      gatesForMode('doc-sync').find(item => item.id === 'doc-typecheck'))

    expect(docTypecheck?.displayCommand).toBe('pnpm run doc-typecheck')
  })
})

describe('Node compatibility graph', () => {
  it.each(['24.22.3', '24.23.0', '26.0.0'])('runs all source compatibility smokes serially on Node %s', (version) => {
    const subject = withNodeVersion(version, () =>
      withPnpmEntrypoint(() => gatesForMode('node-compat')))

    expect(subject.filter(item => item.id === 'source-compat-smokes')).toMatchObject([{
      label: 'source compatibility smokes',
      args: [
        '/private/pnpm.cjs',
        'exec',
        'vitest',
        'run',
        'packages/workflow/workflow-ptc/tests/source-runtime.compat.spec.ts',
        'packages/session/session-persistence-jsonl/tests/zstd.compat.spec.ts',
        'apps/cli/tests/source-launch.compat.spec.ts',
        'scripts/vitest-environment.compat.spec.ts',
        'scripts/command-entrypoints.compat.spec.ts',
        'packages/boot/app-boot/tests/profile-resolution.spec.ts',
        'packages/boot/app-boot/tests/profile-resolution-service.spec.ts',
        'packages/boot/app-boot/tests/profile-resolution-worker-bootstrap.spec.ts',
        '--no-file-parallelism',
        '--maxWorkers=1',
      ],
      env: { VITEST_MAX_WORKERS: '1' },
    }])
  })

  it.each(['1', '8'])('keeps source compatibility smokes serial with inherited VITEST_MAX_WORKERS=%s', (workers) => {
    const subject = withEnv('VITEST_MAX_WORKERS', workers, () =>
      withPnpmEntrypoint(() => gatesForMode('node-compat')))

    expect(subject.find(item => item.id === 'source-compat-smokes')?.env).toEqual({ VITEST_MAX_WORKERS: '1' })
  })

  // `check:node-compat` runs this mode on any supported Node, including the floor release itself.
  it.each(['24.22.3', '24.23.0', '26.0.0'])('keeps Node %s compatibility source-only without a build request', (version) => {
    const subject = withNodeVersion(version, () =>
      withEnv('DSH_NODE_COMPAT_BUILD', undefined, () =>
        withPnpmEntrypoint(() => gatesForMode('node-compat'))))

    expect(subject.map(item => item.id)).not.toContain('build')
    expect(subject.map(item => item.id)).not.toContain('cli-lazy-search-startup-smoke')
  })

  it.each(['24.23.0', '26.0.0'])('rejects a build request on Node %s', (version) => {
    expect(() => withNodeVersion(version, () =>
      withEnv('DSH_NODE_COMPAT_BUILD', '1', () =>
        withPnpmEntrypoint(() => gatesForMode('node-compat')))))
      .toThrow(`DSH_NODE_COMPAT_BUILD requires Node 24.22.3, got ${version}.`)
  })

  it.each([undefined, '1'])('builds the complete Node 24.22.3 artifacts once on request with skip-typecheck=%s', (skipTypecheck) => {
    const subject = withNodeVersion('24.22.3', () =>
      withEnv('DSH_NODE_COMPAT_BUILD', '1', () =>
        withEnv('DSH_NODE_COMPAT_SKIP_TYPECHECK', skipTypecheck, () =>
          withPnpmEntrypoint(() => gatesForMode('node-compat')))))

    expect(subject.filter(item => item.displayCommand === 'pnpm run build:artifacts')).toHaveLength(1)
    expect(subject.find(item => item.id === 'build')?.args).toEqual([
      '/private/pnpm.cjs', 'run', 'build:artifacts',
    ])
    expect(subject.map(item => item.id)).not.toContain('build:web')
    expect(subject.find(item => item.id === 'cli-lazy-search-startup-smoke')).toMatchObject({
      needs: ['build'],
      env: { DSH_REQUIRE_BUILT_CLI_SMOKE: '1' },
    })
  })

  it.each(['passed', 'failed'] as const)('runs the Node 24.22.3 lazy-search smoke only after a passed build (%s)', async (buildStatus) => {
    const subject = withNodeVersion('24.22.3', () =>
      withEnv('DSH_NODE_COMPAT_BUILD', '1', () =>
        withEnv('DSH_NODE_COMPAT_SKIP_TYPECHECK', '1', () =>
          withPnpmEntrypoint(() => gatesForMode('node-compat')))))
    let buildCompleted = false
    let smokeStarted = false
    const results = await runGates(subject, 2, async (item) => {
      if (item.id === 'build') {
        buildCompleted = true
        return resultFor(item, buildStatus)
      }
      if (item.id === 'cli-lazy-search-startup-smoke') {
        expect(buildCompleted).toBe(true)
        smokeStarted = true
      }
      return resultFor(item)
    })

    expect(smokeStarted).toBe(buildStatus === 'passed')
    expect(results.find(item => item.gate.id === 'cli-lazy-search-startup-smoke')?.status)
      .toBe(buildStatus === 'passed' ? 'passed' : 'skipped')
  })
})

describe('gate process outcomes', () => {
  it('streams selected gate output without retaining it', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true)
    try {
      const result = await runGate(gate('streamed', {
        args: ['-e', "process.stdout.write('live output')"],
        streamOutput: true,
      }))

      expect(result.status).toBe('passed')
      expect(result.output).toEqual([])
      expect(write).toHaveBeenCalledWith('live output')
    } finally {
      write.mockRestore()
    }
  })

  it.skipIf(process.platform === 'win32')('reports signal termination independently from exit status', async () => {
    const result = await runGate(gate('terminated', {
      args: ['-e', "process.kill(process.pid, 'SIGTERM')"],
    }))

    expect(result.status).toBe('failed')
    expect(result.exitCode).toBeNull()
    expect(result.signalCode).toBe('SIGTERM')
    expect(formatGateResultReason(result)).toBe('signal SIGTERM')
  })
})

describe('gate retries', () => {
  it('runs a gate that declares no retries exactly once', async () => {
    const subject = gate('single')
    const execute = vi.fn(async () => resultFor(subject, 'passed'))

    const result = await runGateWithRetry(subject, undefined, execute)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ status: 'passed', exitCode: 0 })
  })

  it('repeats a failed gate until a later attempt passes', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'run-gates-retry-'))
    onTestFinished(() => { rmSync(directory, { recursive: true, force: true }) })
    const marker = join(directory, 'attempts')
    const result = await runGateWithRetry(gate('fetch', {
      args: ['-e', [
        "const fs = require('node:fs')",
        `const marker = ${JSON.stringify(marker)}`,
        "const attempts = fs.existsSync(marker) ? Number(fs.readFileSync(marker, 'utf8')) + 1 : 1",
        'fs.writeFileSync(marker, String(attempts))',
        'if (attempts === 1) process.exit(1)',
      ].join(';')],
      // One attempt remains unused after the second attempt passes, so the
      // loop also exercises its status check rather than only its attempt cap.
      retries: 2,
      retryDelayMs: 0,
    }))

    expect(result).toMatchObject({ status: 'passed', exitCode: 0 })
    expect(readFileSync(marker, 'utf8')).toBe('2')
  })

  it('stops at the declared attempt count and keeps the last failure', async () => {
    const subject = gate('fetch', { retries: 2 })
    const execute = vi.fn(async () => resultFor(subject, 'failed'))

    const result = await runGateWithRetry(subject, undefined, execute)

    expect(execute).toHaveBeenCalledTimes(3)
    expect(result).toMatchObject({ status: 'failed', exitCode: 1 })
  })

  it('does not repeat a gate that the fail-fast signal terminated', async () => {
    const controller = new AbortController()
    controller.abort()
    const subject = gate('fetch', { retries: 2, retryDelayMs: 0 })
    const execute = vi.fn(async () => ({ ...resultFor(subject, 'failed'), aborted: true }))

    const result = await runGateWithRetry(subject, controller.signal, execute)

    expect(execute).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ status: 'failed', aborted: true })
  })
})

describe('fail-fast scheduling', () => {
  it('aborts the aggregate at the first blocking failure', async () => {
    const slow = gate('slow')
    const fast = gate('fast')
    const dependent = gate('dependent', { needs: ['slow'] })
    const execute = vi.fn(async (subject: Gate, signal?: AbortSignal) => {
      if (subject.id === 'fast') {
        return new Promise<GateResult>((resolve) => {
          signal?.addEventListener('abort', () => {
            // The real runGate marks a gate the abort terminated; the drain
            // must then record it skipped rather than keep the failure.
            resolve({ ...resultFor(subject, 'failed'), aborted: true })
          }, { once: true })
        })
      }
      return resultFor(subject, subject.id === 'slow' ? 'failed' : 'passed')
    })

    const results = await runGates([slow, fast, dependent], 2, execute, () => {}, { failFast: true })

    expect(execute.mock.calls.map(([subject]) => subject.id)).toEqual(['slow', 'fast'])
    expect(results.map(result => result.status)).toEqual(['failed', 'skipped', 'skipped'])
    expect(results[1]).toMatchObject({
      status: 'skipped',
      error: 'aborted by fail-fast: slow failed',
    })
    expect(results[2]).toMatchObject({
      status: 'skipped',
      error: 'aborted by fail-fast: slow failed',
    })
  })

  it('does not abort on a non-blocking gate failure', async () => {
    const observational = gate('observational', { allowFailure: true })
    const root = gate('root')
    const execute = vi.fn(async (subject: Gate) => (
      resultFor(subject, subject.id === 'observational' ? 'failed' : 'passed')
    ))

    const results = await runGates([observational, root], 2, execute, () => {}, { failFast: true })

    expect(execute).toHaveBeenCalledTimes(2)
    expect(results.map(result => result.status)).toEqual(['failed', 'passed'])
  })

  it('runs independent gates to completion when fail-fast is disabled', async () => {
    const root = gate('root')
    const sibling = gate('sibling')
    const execute = vi.fn(async (subject: Gate) => (
      resultFor(subject, subject.id === 'root' ? 'failed' : 'passed')
    ))

    const results = await runGates([root, sibling], 2, execute, () => {}, { failFast: false })

    expect(execute).toHaveBeenCalledTimes(2)
    expect(results.map(result => result.status)).toEqual(['failed', 'passed'])
  })

  it('kills the child when the abort signal fires', async () => {
    const controller = new AbortController()
    const promise = runGate(gate('killable', { args: ['-e', 'setInterval(() => {}, 1000)'] }), controller.signal)
    controller.abort()
    const result = await promise

    expect(result.status).toBe('failed')
    expect(result.aborted).toBe(true)
    if (process.platform !== 'win32') expect(result.signalCode).toBe('SIGTERM')
  })

  it.skipIf(process.platform === 'win32')('marks a zero-exit child as aborted when the signal fired', async () => {
    const marker = 'signal-trap-armed'
    const armed = Promise.withResolvers<undefined>()
    const controller = new AbortController()
    let promise: Promise<GateResult> | undefined
    const { write } = captureStreamedOutput((chunks) => {
      if (chunks.join('').split('\n').slice(0, -1).includes(marker)) armed.resolve(undefined)
    })
    const cleanup = async (): Promise<void> => {
      controller.abort()
      try { await promise } finally { write.mockRestore() }
    }
    onTestFinished(cleanup)
    try {
      // Readiness belongs after native signal-handler registration.
      const script = [
        "process.on('SIGTERM', () => process.exit(0))",
        `process.stdout.write(${JSON.stringify(`${marker}\n`)})`,
        'setInterval(() => {}, 1000)',
      ].join(';')
      const child = gate('traps-signal', { args: ['-e', script], streamOutput: true })
      promise = runGate(child, controller.signal)
      await Promise.race([
        armed.promise,
        promise.then((result) => { throw new Error(`signal fixture exited before readiness: ${formatGateResultReason(result)}`) }),
      ])
      controller.abort()
      const result = await promise

      // The child trapped the signal and exited zero; the drain must not
      // report this gate passed, so the raw outcome carries the abort mark.
      expect(result, formatGateResultReason(result)).toMatchObject({
        status: 'passed', exitCode: 0, signalCode: null, aborted: true,
      })
    } finally {
      await cleanup()
    }
  })

  it.skipIf(process.platform === 'win32')('kills the whole gate process tree when the abort signal fires', async () => {
    const { writes, write } = captureStreamedOutput()
    const controller = new AbortController()
    let promise: Promise<GateResult> | undefined
    try {
      const script = [
        "const { spawn } = require('node:child_process')",
        // Detached, so the grandchild leads its own process group: the gate
        // group signal cannot reach it, and only the descendant enumeration in
        // treeKill does — the shape of a nested run-gates' leaf gates.
        "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true })",
        "process.stdout.write('grandchild:' + grandchild.pid + '\\n')",
        'setInterval(() => {}, 1000)',
      ].join(';')
      promise = runGate(gate('tree', { args: ['-e', script], streamOutput: true }), controller.signal)
      const deadline = Date.now() + 5000
      let pid: number | undefined
      while (pid === undefined && Date.now() < deadline) {
        const match = writes.join('').match(/grandchild:(\d+)/)
        if (match !== null) pid = Number(match[1])
        else await new Promise(resolve => setTimeout(resolve, 20))
      }
      expect(pid ?? 0).toBeGreaterThan(0)
      controller.abort()
      const result = await promise
      expect(result.status).toBe('failed')
      // The descendant enumeration signals the detached grandchild at the same
      // time as the group signal reaches the direct child; the direct child's
      // own death closes the gate pipes, so poll for the grandchild to stop
      // executing rather than asserting on a fixed instant.
      const stopDeadline = Date.now() + 5000
      while (!procStopped(pid!) && Date.now() < stopDeadline) {
        await new Promise(resolve => setTimeout(resolve, 20))
      }
      expect(procStopped(pid!)).toBe(true)
    } finally {
      // A failed wait or assertion must not leave the forever-looping detached
      // grandchild behind on the host: abort the gate and wait for the
      // process tree to settle before restoring the spy.
      controller.abort()
      await promise
      write.mockRestore()
    }
  })

  it('forwards host interruption signals to the abort path', async () => {
    const slow = gate('slow')
    const sibling = gate('sibling')
    const execute = vi.fn(async (subject: Gate, signal?: AbortSignal) => {
      if (subject.id === 'slow') {
        return new Promise<GateResult>((resolve) => {
          signal?.addEventListener('abort', () => {
            // A child can trap the signal and exit zero; the drain must still
            // record the gate skipped so the interrupted run fails.
            resolve({ ...resultFor(subject, 'passed'), aborted: true })
          }, { once: true })
        })
      }
      return resultFor(subject)
    })

    const promise = runGates([slow, sibling], 1, execute, () => {}, { failFast: true, forwardProcessSignals: true })
    // The first loop iteration starts `slow` synchronously, so its abort
    // listener is registered before the signal is emitted.
    process.emit('SIGTERM')
    const results = await promise

    expect(execute).toHaveBeenCalledOnce()
    expect(results.map(result => result.status)).toEqual(['skipped', 'skipped'])
    expect(results[0]).toMatchObject({
      status: 'skipped',
      error: 'aborted by fail-fast: host interruption',
    })
  })

  it('pairs host signal forwarding with fail-fast at the CLI entrypoint', () => {
    expect(cliGateOptions(true)).toEqual({ failFast: true, forwardProcessSignals: true })
    expect(cliGateOptions(false)).toEqual({ failFast: false, forwardProcessSignals: false })
  })

  it('rejects host signal forwarding without fail-fast', async () => {
    const execute = vi.fn(async (subject: Gate) => resultFor(subject))

    await expect(runGates([gate('subject')], 1, execute, () => {}, { forwardProcessSignals: true }))
      .rejects.toThrow('forwardProcessSignals requires failFast')
    expect(execute).not.toHaveBeenCalled()
  })

  it('leaves an un-aborted child running to completion', async () => {
    const result = await runGate(gate('settles', { args: ['-e', ''] }), new AbortController().signal)

    expect(result.status).toBe('passed')
    expect(result.aborted).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('kills a detached descendant that outlived the child when the abort arrives later', async () => {
    const writes: string[] = []
    const write = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      writes.push(String(chunk))
      return true
    })
    const controller = new AbortController()
    let promise: Promise<GateResult> | undefined
    try {
      const script = [
        "const { spawn } = require('node:child_process')",
        // Detached with inherited stdio: the grandchild leads its own process
        // group (the gate group signal misses it) and holds the gate's
        // stdout write end (so `close` stays pending past the child exit).
        "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'inherit' })",
        "process.stdout.write('grandchild:' + grandchild.pid + '\\n')",
        // Outlive the first descendant-sampler tick with margin so the cache
        // holds the grandchild even on a loaded runner, then exit normally
        // before the abort arrives.
        "setTimeout(() => { process.stdout.write('child-exit\\n'); process.exit(0) }, 350)",
      ].join(';')
      promise = runGate(gate('late-abort', { args: ['-e', script], streamOutput: true }), controller.signal, {
        sampleIntervalMs: 150,
        escalationDelayMs: 300,
        quiescenceTimeoutMs: 3000,
      })
      const pid = await waitForGrandchildPid(writes, 'child-exit', Date.now() + 5000)
      // terminate must not re-enumerate over the sampler cache now that the
      // child is gone; the detached grandchild is killed from the cached list.
      await abortAndExpectTreeStopped(promise, controller, pid)
    } finally {
      // A failed wait or assertion must not leave the forever-looping detached
      // grandchild behind on the host: abort the gate and wait for the
      // process tree to settle before restoring the spy.
      controller.abort()
      await promise
      write.mockRestore()
    }
  }, 20000)

  it.skipIf(process.platform === 'win32')('keeps a reparented detached descendant tracked across a sampler tick', async () => {
    const { writes, write } = captureStreamedOutput()
    const controller = new AbortController()
    let promise: Promise<GateResult> | undefined
    try {
      const script = [
        "const { spawn } = require('node:child_process')",
        // Wrapper spawns a detached grandchild with inherited stdio (its own
        // process group, holding the gate's stdout write end), prints the pid,
        // then exits after 250ms — after the first sampler tick (150ms), before
        // the second (300ms). From then on the grandchild is reparented and
        // unreachable by parent id.
        "const wrapper = spawn(process.execPath, ['-e', \"const { spawn } = require('node:child_process'); const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'inherit' }); process.stdout.write('grandchild:' + grandchild.pid + '\\\\n'); setTimeout(() => process.exit(0), 250)\"], { stdio: 'inherit' })",
        "wrapper.on('exit', () => process.stdout.write('wrapper-exited\\n'))",
        // Keep the root child alive past the abort with a heartbeat so the
        // test can abort while it is still running.
        "setInterval(() => process.stdout.write('hb\\n'), 100)",
      ].join(';')
      promise = runGate(gate('sampler-merge', { args: ['-e', script], streamOutput: true }), controller.signal, {
        sampleIntervalMs: 150,
        escalationDelayMs: 300,
        quiescenceTimeoutMs: 3000,
      })
      const pid = await waitForGrandchildPid(writes, 'wrapper-exited', Date.now() + 5000)
      // Wait past the second sampler tick (t=300ms) with margin: a replacing tick
      // would drop the reparented grandchild from the cache, after which the
      // abort cannot reach it. The root child keeps running throughout.
      const tickDeadline = Date.now() + 2000
      const wrapperExitedAt = Date.now()
      while (Date.now() - wrapperExitedAt < 250 && Date.now() < tickDeadline) {
        await new Promise(resolve => setTimeout(resolve, 25))
      }
      expect(Date.now() - wrapperExitedAt).toBeGreaterThanOrEqual(250)
      await abortAndExpectTreeStopped(promise, controller, pid)
    } finally {
      // A failed wait or assertion must not leave the forever-looping detached
      // grandchild behind on the host: abort the gate and wait for the
      // process tree to settle before restoring the spy.
      controller.abort()
      await promise
      write.mockRestore()
    }
  }, 30000)
})

describe('process-table parsing', () => {
  it('excludes the root when a parent link returns to it', () => {
    expect(collectDescendants(100, [[200, 100], [100, 200], [300, 200]]))
      .toEqual([200, 300])
  })

  it('visits duplicate and cyclic descendant links only once', () => {
    expect(collectDescendants(100, [
      [200, 100], [200, 100], [300, 100], [200, 200], [400, 200], [200, 400], [500, 300], [900, 800],
    ])).toEqual([200, 300, 400, 500])
  })

  it('returns no descendants for an isolated or self-parented root', () => {
    expect(collectDescendants(100, [])).toEqual([])
    expect(collectDescendants(100, [[100, 100]])).toEqual([])
  })

  it('walks a wide child set without spreading it into call arguments', () => {
    const children = Array.from({ length: 150_000 }, (_, i): [number, number] => [i + 3, 2])
    const descendants = collectDescendants(1, [[2, 1], ...children])
    expect(descendants).toHaveLength(children.length + 1)
    expect(descendants[0]).toBe(2)
    expect(descendants.at(-1)).toBe(150_002)
  })

  it('parses `pid ppid` rows from a POSIX ps dump', () => {
    expect(parsePidPpidLines('  123   1\n456 123\n  789 456\n')).toEqual([[123, 1], [456, 123], [789, 456]])
  })

  it('parses Windows PowerShell Get-CimInstance output of the same shape', () => {
    expect(parsePidPpidLines(' 123 1\r\n456 123\r\n')).toEqual([[123, 1], [456, 123]])
  })

  it('drops blank and malformed lines', () => {
    expect(parsePidPpidLines('  123   1\n\ncommand not found\n999 abc\n')).toEqual([[123, 1]])
  })
})

describe('Windows tree termination', () => {
  it('targets the root first and each captured descendant after it', () => {
    expect(taskkillArgs(100, [201, 302, 403])).toEqual([
      ['/PID', '100', '/T', '/F'],
      ['/PID', '201', '/T', '/F'],
      ['/PID', '302', '/T', '/F'],
      ['/PID', '403', '/T', '/F'],
    ])
  })

  it('terminates the root alone when no descendant was captured', () => {
    expect(taskkillArgs(100, [])).toEqual([['/PID', '100', '/T', '/F']])
  })
})
