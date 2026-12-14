import { describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
// @ts-expect-error The gate is runtime JavaScript without declaration artifacts.
import { assertA2Precondition, readA2Enabled, readImageNodeBase } from './image-host-abi-gate.mjs'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const hostNodeVersion = process.version.slice(1)

function scratchDockerfile(content: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'abi-gate-spec-'))
  const path = join(dir, 'Dockerfile')
  writeFileSync(path, content)
  // The spec owns the temp dir; remove it synchronously after the assertions in each test.
  return path
}

describe('assertA2Precondition', () => {
  it('allows a disabled A2 stage on a mismatched base (the current defer state)', () => {
    expect(() => assertA2Precondition({ baseNodeVersion: '26.13.1', hostNodeVersion: '24.22.3', a2Enabled: false })).not.toThrow()
  })
  it('allows an enabled A2 stage when the base node equals the host node', () => {
    expect(() => assertA2Precondition({ baseNodeVersion: '24.22.3', hostNodeVersion: '24.22.3', a2Enabled: true })).not.toThrow()
  })
  it('refuses an enabled A2 stage on a mismatched base (negative control)', () => {
    expect(() => assertA2Precondition({ baseNodeVersion: '26.13.1', hostNodeVersion: '24.22.3', a2Enabled: true }))
      .toThrow(/A2 COPY-only host-shared build is enabled but the image base node 26.13.1 != host node 24.22.3/u)
  })
})

describe('Dockerfile pin readers', () => {
  it('reads the base node version, stripping the suite suffix', () => {
    const path = scratchDockerfile('ARG NODE_BASE_IMAGE=node:26.13.1-bookworm-slim\nFROM ${NODE_BASE_IMAGE}\n')
    try { expect(readImageNodeBase(path)).toBe('26.13.1') } finally { rmSync(resolve(path, '..'), { recursive: true, force: true }) }
  })
  it('refuses a Dockerfile without a node base pin', () => {
    const path = scratchDockerfile('FROM ubuntu:24.04\n')
    try { expect(() => readImageNodeBase(path)).toThrow(/no ARG NODE_BASE_IMAGE/u) } finally { rmSync(resolve(path, '..'), { recursive: true, force: true }) }
  })
  it('treats a commented COPY profile-materialized line as disabled', () => {
    const path = scratchDockerfile('# COPY profile-materialized/ /opt/dsh-home/profiles/dataops-web/\nRUN true\n')
    try { expect(readA2Enabled(path)).toBe(false) } finally { rmSync(resolve(path, '..'), { recursive: true, force: true }) }
  })
  it('treats an uncommented COPY profile-materialized line as enabled', () => {
    const path = scratchDockerfile('COPY profile-materialized/ /opt/dsh-home/profiles/dataops-web/\n')
    try { expect(readA2Enabled(path)).toBe(true) } finally { rmSync(resolve(path, '..'), { recursive: true, force: true }) }
  })
})

describe('repository A2 defer invariant', () => {
  it('the live image base and A2 stage satisfy the ABI precondition', () => {
    const baseNodeVersion = readImageNodeBase(join(root, 'images/workspace/context/Dockerfile'))
    const a2Enabled = readA2Enabled(join(root, 'images/workspace/context/Dockerfile.plus-cli-src'))
    // Measured 2026-12-14: host v24.22.3 (ABI 137) vs image base v26.13.1 (ABI 147). Until the base
    // is rebuilt on the host node version, A2 must stay disabled; this assertion fails the suite if
    // a batch enables host-shared build on a mismatched base.
    expect(() => assertA2Precondition({ baseNodeVersion, hostNodeVersion, a2Enabled })).not.toThrow()
    if (baseNodeVersion !== hostNodeVersion) expect(a2Enabled).toBe(false)
  })
})