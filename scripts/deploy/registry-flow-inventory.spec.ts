/**
 * Consolidated registry-flow defect inventory guard (process-governance-audit proposal D).
 *
 * The 2026-12-14 personal-next-batch wave exposed six frozen-consumption defects one production
 * publish at a time; each fix PR landed its own spec and negative control. This guard consolidates
 * them into one manifest (registry-flow-inventory.json) and fails when a re-fork, base upgrade, or
 * cleanup drops a fix marker, a negative-control test, or the frozen-apply gate wiring — the
 * patch-drop incident's lesson applied to the install chain. The frozen-apply rehearsal phase runs
 * every listed spec file; this spec pins that the list itself stays complete and anchored.
 * Consolidation only: the listed specs are owned by their fix PRs and are not rewritten here.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

interface InventorySpec { readonly file: string; readonly tests: readonly string[] }
interface InventoryMarker { readonly file: string; readonly marker: string }
interface InventoryFamily {
  readonly id: string
  readonly defect: string
  readonly fixCommit: string
  readonly pr: number
  readonly negativeControl: string
  readonly specs: readonly InventorySpec[]
  readonly markers: readonly InventoryMarker[]
}
interface InventoryManifest {
  readonly formatVersion: number
  readonly gate: { readonly phase: string; readonly conductor: string; readonly script: string; readonly publishEvidenceFlag: string }
  readonly families: readonly InventoryFamily[]
}

const manifest = JSON.parse(readFileSync(resolve(repositoryRoot, 'scripts/deploy/registry-flow-inventory.json'), 'utf8')) as InventoryManifest

describe('registry-flow inventory manifest', () => {
  it('consolidates the six defect families with fix commits, specs, and negative controls', () => {
    expect(manifest.formatVersion).toBe(1)
    expect(manifest.families.map(family => family.id)).toEqual(['F1', 'F2', 'F3', 'F4', 'F5', 'F6'])
    for (const family of manifest.families) {
      expect(family.fixCommit, family.id).toMatch(/^[0-9a-f]{10}$/u)
      expect(family.pr, family.id).toBeGreaterThan(0)
      expect(family.defect.length, family.id).toBeGreaterThan(0)
      expect(family.negativeControl.length, family.id).toBeGreaterThan(0)
      expect(family.specs.length, family.id).toBeGreaterThan(0)
      expect(family.markers.length, family.id).toBeGreaterThan(0)
    }
  })

  it('names the frozen-apply gate that runs the consolidated list', () => {
    expect(manifest.gate.phase).toBe('frozen-apply')
    expect(existsSync(resolve(repositoryRoot, manifest.gate.conductor))).toBe(true)
    expect(existsSync(resolve(repositoryRoot, manifest.gate.script))).toBe(true)
  })
})

describe('registry-flow spec anchors survive', () => {
  for (const family of manifest.families) {
    for (const spec of family.specs) {
      it(`${family.id}: ${spec.file} keeps its pinned tests`, () => {
        const path = resolve(repositoryRoot, spec.file)
        expect(existsSync(path), `${spec.file} must exist`).toBe(true)
        const text = readFileSync(path, 'utf8')
        for (const title of spec.tests) {
          expect(text, `${spec.file} must keep the test "${title}"`).toContain(title)
        }
      })
    }
  }
})

describe('registry-flow fix markers survive in source', () => {
  for (const family of manifest.families) {
    for (const marker of family.markers) {
      it(`${family.id}: ${marker.file} keeps its fix marker`, () => {
        const path = resolve(repositoryRoot, marker.file)
        expect(existsSync(path), `${marker.file} must exist`).toBe(true)
        const text = readFileSync(path, 'utf8')
        expect(text, `${marker.file} must contain the ${family.id} fix marker`).toContain(marker.marker)
      })
    }
  }
})

describe('frozen-apply gate wiring survives', () => {
  it('the rehearsal conductor runs the frozen-apply phase and blocks downstream on failure', () => {
    const conductor = readFileSync(resolve(repositoryRoot, 'scripts/release/rehearse-release.mjs'), 'utf8')
    expect(conductor).toContain("record('frozen-apply'")
    expect(conductor).toContain('registry-frozen-apply.mjs')
    expect(conductor).toContain('!distOk || !frozenOk')
  })

  it('a real publish requires the frozen-apply evidence beside the boot-smoke evidence', () => {
    const publisher = readFileSync(resolve(repositoryRoot, 'scripts/release/publish-plus.mjs'), 'utf8')
    expect(publisher).toContain("'--frozen-apply-evidence'")
    expect(publisher).toContain('verifyFrozenApplyEvidence(frozenApplyEvidence, tarballPath)')
    expect(publisher).toContain('a real publish requires --frozen-apply-evidence')
  })

  it('the gate exports the evidence verifier and the consumption assertions', () => {
    const gate = readFileSync(resolve(repositoryRoot, 'scripts/deploy/registry-frozen-apply.mjs'), 'utf8')
    expect(gate).toContain('export function verifyFrozenApplyEvidence(')
    expect(gate).toContain('export function assertFrozenConsumption(')
    expect(gate).toContain('bootTurnRecovery')
  })
})
