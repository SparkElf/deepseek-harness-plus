/**
 * Base-consistent Host webserver pin: the reviewed official base (dshPlus.runtime.version,
 * sourceBase at release tag dsh-v0.3.0-rc.2) is the only generation the supply-chain policy admits
 * without a same-day review. Open consumer ranges (>=0.3.0-alpha.1) otherwise drift to a freshly
 * published upstream release the minimumReleaseAge policy rejects, turning every PR's immutable
 * install red. The pnpm-workspace override pins every resolution to the base generation, which
 * linkWorkspacePackages maps to the workspace source; the lockfile therefore carries no npm
 * snapshot of dsh-host-webserver at a drifted version. Consuming a newer base waits for the
 * base-upgrade batch, which moves runtime.version and this pin together.
 */
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(dirname(dirname(fileURLToPath(import.meta.url))))
const PACKAGE = '@deepseek-ai/dsh-host-webserver'

function loadYaml(file: string): any {
  return yaml.load(readFileSync(resolve(ROOT, file), 'utf8'))
}

describe('base-consistent dsh-host-webserver pin', () => {
  const base = loadYaml('packages/bundle/plus/package.json').dshPlus.runtime.version
  const workspaceOverride = loadYaml('pnpm-workspace.yaml').overrides?.[PACKAGE]
  const lock = loadYaml('pnpm-lock.yaml')

  it('pins the workspace override to the reviewed base runtime version', () => {
    expect(workspaceOverride, 'pnpm-workspace.yaml must override dsh-host-webserver to the base').toBe(base)
  })

  it('records the same base pin in the lockfile overrides', () => {
    expect(lock.overrides?.[PACKAGE]).toBe(base)
  })

  it('carries no npm snapshot of dsh-host-webserver at a drifted version (workspace link only)', () => {
    const snapshots = Object.keys(lock.snapshots ?? {})
    const drifted = snapshots.filter(key => key.startsWith(`${PACKAGE}@`))
    expect(drifted, 'dsh-host-webserver must resolve to the workspace source, not a drifted npm release').toEqual([])
  })
})
