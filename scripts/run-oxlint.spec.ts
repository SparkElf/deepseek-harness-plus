import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { localLintRefusal, resolveOxlintInvocation } from './run-oxlint.ts'

const root = resolve(import.meta.dirname, '..')

describe('local lint refusal', () => {
  it('refuses every non-CI invocation, with no override', () => {
    for (const env of [{}, { CI: 'false' }, { DSH_ALLOW_LOCAL_LINT: '1' }, { DSH_OXLINT_THREADS: '2' }]) {
      expect(localLintRefusal(env)).toContain('CI only')
    }
  })

  it('allows CI invocations', () => {
    expect(localLintRefusal({ CI: 'true' })).toBeUndefined()
  })

  it('the command exits 2 outside CI without starting Oxlint', () => {
    const env = { ...process.env }
    Reflect.deleteProperty(env, 'CI')
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', resolve(root, 'scripts/run-oxlint.ts'), '.'], {
      cwd: root,
      encoding: 'utf8',
      env,
    })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('lint runs in CI only')
    expect(result.stdout).toBe('')
  }, 30_000)
})

describe('Oxlint invocation', () => {
  it('keeps Oxlint\'s own worker default in CI', () => {
    expect(resolveOxlintInvocation(['.'], { CI: 'true', PATH: '/bin' })).toEqual({
      args: ['.', '--format=default'],
      env: { CI: 'true', PATH: '/bin' },
    })
  })

  it('passes a caller\'s own worker bound through without the environment setting', () => {
    expect(resolveOxlintInvocation(['.', '--threads=2'], { CI: 'true', PATH: '/bin' })).toEqual({
      args: ['.', '--threads=2', '--format=default'],
      env: { CI: 'true', PATH: '/bin' },
    })
  })

  it('bounds every backend worker pool from one setting', () => {
    expect(resolveOxlintInvocation(['.', '--fix'], { CI: 'true', DSH_OXLINT_THREADS: '4', GOMAXPROCS: '12' })).toEqual({
      args: ['.', '--fix', '--format=default', '--threads=4'],
      env: { CI: 'true', DSH_OXLINT_THREADS: '4', GOMAXPROCS: '4', RAYON_NUM_THREADS: '4', TOKIO_WORKER_THREADS: '4' },
    })
  })

  it('preserves an explicitly selected CI formatter', () => {
    expect(resolveOxlintInvocation(['.', '--format', 'github'], { CI: 'true' }).args)
      .toEqual(['.', '--format', 'github'])
  })

  it.each(['0', '-1', '1.5', 'auto'])('rejects invalid worker bound %s', (value) => {
    expect(() => resolveOxlintInvocation(['.'], { CI: 'true', DSH_OXLINT_THREADS: value }))
      .toThrow('DSH_OXLINT_THREADS must be a positive integer')
  })

  it('rejects a competing direct worker bound', () => {
    expect(() => resolveOxlintInvocation(['.', '--threads=2'], { CI: 'true', DSH_OXLINT_THREADS: '4' }))
      .toThrow('use DSH_OXLINT_THREADS instead')
  })
})