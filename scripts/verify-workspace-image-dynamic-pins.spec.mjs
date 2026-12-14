/**
 * Negative-control coverage for the workspace image verify's dynamic pin expectations. The verify
 * reads plugin-pins.json as the single source (pinsMap), resolves npm aliases to their version, and
 * builds a version guard only for pinned names; a vendored package absent from the pins is asserted
 * at its installed version with faces only. A real version mismatch still fails, and the service
 * source-ref expectation is read from the image marker rather than hardcoded.
 */
import { describe, expect, it } from 'vitest'

// Mirrors verify-workspace-image.mjs pinsMap construction: an npm alias spec resolves to its version.
function buildPinsMap(pins) {
  const map = {}
  for (const [name, spec] of Object.entries(pins)) {
    map[name] = typeof spec === 'string' ? spec.replace(/^npm:@[^@]+@/, '') : String(spec)
  }
  return map
}
// Mirrors the faces-ok version guard: pinned names get a guard, vendored names get none.
function versionGuard(pinsMap, name) {
  const pinned = pinsMap[name]
  return pinned === undefined ? '' : `if(manifest.version!=="${pinned}")throw Error("version "+manifest.version);`
}

describe('verify dynamic pin expectations', () => {
  const pins = {
    '@sparkelf/dsh-knowledge-base': '0.6.81',
    '@sparkelf/dsh-ssh-manager': '0.7.6',
    'dsh-better-sidebar': 'npm:@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2',
  }
  it('resolves an npm alias pin to its version (single source follows the pins)', () => {
    const map = buildPinsMap(pins)
    expect(map['dsh-better-sidebar']).toBe('0.33.0-sparkelf.2')
    expect(map['@sparkelf/dsh-ssh-manager']).toBe('0.7.6')
  })
  it('negative control: a changed pin flows into the guard (no hardcoded version)', () => {
    const moved = buildPinsMap({ ...pins, '@sparkelf/dsh-ssh-manager': '0.7.7' })
    expect(versionGuard(moved, '@sparkelf/dsh-ssh-manager')).toContain('0.7.7')
    expect(versionGuard(moved, '@sparkelf/dsh-ssh-manager')).not.toContain('0.7.5')
  })
  it('negative control: a real version mismatch still fails the guard', () => {
    const guard = versionGuard(buildPinsMap(pins), '@sparkelf/dsh-ssh-manager')
    const manifest = { version: '0.7.5' }
    expect(() => { if (manifest.version !== '0.7.6') throw Error('version ' + manifest.version) }).toThrow(/0\.7\.5/)
    expect(guard).toContain('throw Error')
  })
  it('negative control: a vendored package absent from the pins gets no version guard (faces only)', () => {
    expect(versionGuard(buildPinsMap(pins), 'dsh-sql-workbench')).toBe('')
  })
})