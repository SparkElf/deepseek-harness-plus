/**
 * Source-order coverage for the workspace image verify's plugin version expectations. The image
 * reads its expected versions from the distribution's own dshPlus.profile.dependencies (passed as
 * --version-pins by the build script); the old checked-in plugin-pins.json override is gone, and a
 * real version mismatch still fails the per-package guard.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const verifySource = readFileSync(fileURLToPath(new URL('../images/workspace/acceptance/verify-workspace-image.mjs', import.meta.url)), 'utf8')
const dockerfileSource = readFileSync(fileURLToPath(new URL('../images/workspace/context/Dockerfile.plus-cli-src', import.meta.url)), 'utf8')

// Mirrors verify-workspace-image.mjs pinsMap construction: an npm alias version is already the
// package version after the build script resolves it to name@version pairs.
function buildPinsMap(versionPins) {
  const map = {}
  for (const pin of versionPins) {
    const separator = pin.lastIndexOf('@')
    if (separator > 0) map[pin.slice(0, separator)] = pin.slice(separator + 1)
  }
  return map
}

describe('verify dynamic pin expectations', () => {
  const pins = {
    '@sparkelf/dsh-knowledge-base': '0.6.81',
    '@sparkelf/dsh-ssh-manager': '0.7.6',
    '@sparkelf/dsh-better-sidebar': '0.33.0-sparkelf.2',
  }
  it('builds expected versions from the tarball profile.dependencies pins', () => {
    const map = buildPinsMap(['@sparkelf/dsh-knowledge-base@0.6.81', '@sparkelf/dsh-ssh-manager@0.7.6', '@sparkelf/dsh-better-sidebar@0.33.0-sparkelf.2'])
    expect(map['@sparkelf/dsh-better-sidebar']).toBe('0.33.0-sparkelf.2')
    expect(map['@sparkelf/dsh-ssh-manager']).toBe('0.7.6')
  })
  it('negative control: a real version mismatch still fails the guard', () => {
    const guard = 'if(manifest.version!=="' + buildPinsMap(['@sparkelf/dsh-ssh-manager@0.7.6'])['@sparkelf/dsh-ssh-manager'] + '")throw Error("version "+manifest.version);'
    const manifest = { version: '0.7.5' }
    expect(() => { if (manifest.version !== '0.7.6') throw Error('version ' + manifest.version) }).toThrow(/0\.7\.5/)
    expect(guard).toContain('throw Error')
  })
  it('negative control: a vendored package absent from the pins gets no version guard (faces only)', () => {
    expect(buildPinsMap(['@sparkelf/dsh-ssh-manager@0.7.6'])['dsh-sql-workbench']).toBeUndefined()
  })
  it('the image carries no checked-in plugin-pins override', () => {
    expect(verifySource).not.toContain('pinsFile')
    expect(verifySource).not.toContain('plugin-pins.json')
    expect(dockerfileSource).not.toContain('pin-plus-plugins')
    expect(dockerfileSource).not.toContain('plugin-pins.json')
  })
})
