import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { RESOURCE_GATE_DISABLE, RESOURCE_GATE_SELECTOR, gatedInvocation, resolveResourceGate } from './resource-gate.ts'
import { removeFixtureSafely } from './test-fixture-cleanup.ts'

const managed = resolve(import.meta.dirname, 'deploy/serial-heavy.sh')

describe('resource gate resolution', () => {
  it('resolves the managed copy of this checkout on a Linux host outside CI', () => {
    expect(existsSync(managed)).toBe(true)
    expect(resolveResourceGate({}, 'linux')).toBe(managed)
  })

  it('starts commands directly in CI, on other platforms, and under the disable switch', () => {
    expect(resolveResourceGate({ CI: 'true' }, 'linux')).toBeUndefined()
    expect(resolveResourceGate({}, 'darwin')).toBeUndefined()
    expect(resolveResourceGate({}, 'win32')).toBeUndefined()
    expect(resolveResourceGate({ [RESOURCE_GATE_DISABLE]: '1' }, 'linux')).toBeUndefined()
    expect(resolveResourceGate({ [RESOURCE_GATE_DISABLE]: '0' }, 'linux')).toBe(managed)
  })

  it('prefers an explicitly named gate and refuses one that names no file', () => {
    const directory = mkdtempSync(join(tmpdir(), 'dsh-resource-gate-'))
    onTestFinished(() => { removeFixtureSafely(directory) })
    const named = join(directory, 'gate.sh')
    writeFileSync(named, '#!/usr/bin/env bash\n')
    expect(resolveResourceGate({ [RESOURCE_GATE_SELECTOR]: named }, 'linux')).toBe(named)
    expect(() => resolveResourceGate({ [RESOURCE_GATE_SELECTOR]: join(directory, 'missing.sh') }, 'linux')).toThrow('names no file')
  })

  it('wraps an invocation with its tier only when a gate applies', () => {
    expect(gatedInvocation('node', ['x.js'], 'light', { CI: 'true' }, 'linux')).toEqual({ command: 'node', args: ['x.js'] })
    expect(gatedInvocation('node', ['x.js'], 'medium', {}, 'linux')).toEqual({ command: managed, args: ['--medium', '--', 'node', 'x.js'] })
    expect(gatedInvocation('node', ['x.js'], 'heavy', {}, 'darwin')).toEqual({ command: 'node', args: ['x.js'] })
  })
})