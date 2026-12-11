import { describe, expect, it } from 'vitest'
import {
  LOCAL_PARALLELISM_CAP,
  LOCAL_TEST_PARALLELISM_CAP,
  defaultParallelism,
  describeDefaultParallelism,
  localTestWorkerBudget,
} from './parallelism.ts'

describe('default worker budget', () => {
  it('uses every reported CPU in CI', () => {
    expect(defaultParallelism({ CI: 'true' }, 256)).toBe(256)
    expect(describeDefaultParallelism({ CI: 'true' }, 16)).toBe('16 available CPU(s)')
  })

  it('caps local runs without exceeding the reported CPUs', () => {
    expect(LOCAL_PARALLELISM_CAP).toBe(4)
    expect(defaultParallelism({}, 256)).toBe(4)
    expect(defaultParallelism({ CI: 'false' }, 256)).toBe(4)
    expect(defaultParallelism({}, 2)).toBe(2)
    expect(describeDefaultParallelism({}, 256)).toBe('4 local default worker(s) of 256 CPU(s)')
  })

  it('caps Vitest forks locally and drops to one worker in light-tier cgroups', () => {
    expect(LOCAL_TEST_PARALLELISM_CAP).toBe(2)
    expect(defaultParallelism({}, 256, LOCAL_TEST_PARALLELISM_CAP)).toBe(2)
    expect(defaultParallelism({ CI: 'true' }, 256, LOCAL_TEST_PARALLELISM_CAP)).toBe(256)
    expect(localTestWorkerBudget({}, 256)).toBe(2)
    expect(localTestWorkerBudget({ DSH_SERIAL_HEAVY_ACTIVE_TIER: 'light' }, 256)).toBe(1)
    expect(localTestWorkerBudget({ DSH_SERIAL_HEAVY_ACTIVE_TIER: 'medium' }, 256)).toBe(2)
    expect(localTestWorkerBudget({ DSH_SERIAL_HEAVY_ACTIVE_TIER: 'light', DSH_LOCAL_TEST_WORKERS: '3' }, 256)).toBe(3)
  })

  it('rejects invalid explicit DSH_LOCAL_TEST_WORKERS overrides', () => {
    for (const raw of ['0', '-1', '1.5', 'two']) {
      expect(() => localTestWorkerBudget({ DSH_LOCAL_TEST_WORKERS: raw }, 16)).toThrow(/positive integer/)
    }
  })
})
