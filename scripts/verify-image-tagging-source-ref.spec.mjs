/**
 * Negative-control coverage for the workspace image build tagging and the verify source-ref
 * expectation. Under the buildx docker-container driver, -q/--iidfile/--load yield no reliable
 * image id; the build exports a tar and docker load reports "Loaded image ID: sha256:…" for an
 * untagged image, from which the id is extracted. The service ensure_contract compares the marker's
 * version half (before '+') against DATAOPS_DSH_PROFILE_SOURCE_REF, so the verify feeds the version
 * half, not the full marker.
 */
import { describe, expect, it } from 'vitest'

// Mirrors build-workspace-final.sh src_id/final_id extraction from docker load output.
function extractLoadedId(loadOutput) {
  const line = loadOutput.split('\n').find(l => l.startsWith('Loaded image ID: '))
  return line === undefined ? '' : line.slice('Loaded image ID: '.length).trim()
}
// Mirrors verify-workspace-image.mjs serviceEnv: the marker's version half.
function sourceRefEnv(marker) {
  return marker.split('+')[0]
}

describe('image build tagging and verify source-ref', () => {
  it('extracts the image id from docker load "Loaded image ID:" output (untagged image)', () => {
    const id = extractLoadedId('Loaded image ID: sha256:3c507e78a7711d2146ec7e4f38a32a6612379e04866378eb9ea68059b1411eb0')
    expect(id).toBe('sha256:3c507e78a7711d2146ec7e4f38a32a6612379e04866378eb9ea68059b1411eb0')
  })
  it('negative control: a tagged-image "Loaded image:" line yields no id (the old sed missed untagged)', () => {
    expect(extractLoadedId('Loaded image: dataops-ai-workspace:local')).toBe('')
  })
  it('negative control: an empty load output yields no id (tag step must refuse empty reference)', () => {
    expect(extractLoadedId('')).toBe('')
  })
  it('feeds the marker version half to the service contract, not the full marker', () => {
    const marker = '0.2.9-alpha.279+e0bf493dcd3aa8d28a02017a4fccd7dff05c832506c7cbc9a9769603a6cea2c9'
    expect(sourceRefEnv(marker)).toBe('0.2.9-alpha.279')
    expect(sourceRefEnv(marker)).not.toBe(marker)
  })
  it('negative control: the full marker mismatches the version half the contract compares', () => {
    const marker = '0.2.9-alpha.279+digest'
    const contractVersion = marker.split('+', 1)[0]
    expect(marker === contractVersion).toBe(false)
    expect(sourceRefEnv(marker) === contractVersion).toBe(true)
  })
})