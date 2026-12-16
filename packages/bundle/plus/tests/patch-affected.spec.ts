import { describe, expect, it } from 'vitest'
import { patchAffectedPackages, type SelectedSourcePatch } from '../src/apply.ts'

function patch(id: string, packages: readonly string[]): SelectedSourcePatch {
  return {
    id,
    patchPackage: { name: '@sparkelf/dsh-plus', version: '0.0.0' },
    file: id + '.patch',
    absoluteFile: '/tmp/' + id + '.patch',
    target: { kind: 'dsh-source', baseRevision: 'base', packages },
    alreadyApplied: false,
  }
}

describe('patch affected packages', () => {
  it('unions and sorts the declared target packages', () => {
    expect(patchAffectedPackages([patch('a', ['b-pkg', 'a-pkg']), patch('b', ['a-pkg'])])).toEqual(['a-pkg', 'b-pkg'])
  })

  it('returns empty when no patch declares a package', () => {
    expect(patchAffectedPackages([patch('doc', [])])).toEqual([])
  })
})
