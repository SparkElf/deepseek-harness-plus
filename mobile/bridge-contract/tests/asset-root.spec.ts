import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LEGACY_ASSET_ROOT, probeModernFeatures, selectAssetRoot } from '../src/index.ts'

describe('asset-root selection', () => {
  it('pins the legacy route prefix', () => {
    expect(LEGACY_ASSET_ROOT).toBe('/mobile/legacy/')
  })

  it('selects modern only when both probes pass', () => {
    expect(selectAssetRoot({ es2022Syntax: true, dynamicImport: true })).toBe('modern')
    expect(selectAssetRoot({ es2022Syntax: true, dynamicImport: false })).toBe('legacy')
    expect(selectAssetRoot({ es2022Syntax: false, dynamicImport: true })).toBe('legacy')
    expect(selectAssetRoot({ es2022Syntax: false, dynamicImport: false })).toBe('legacy')
  })
})

describe('feature probe', () => {
  it('never throws and reports boolean verdicts in the runner context', async () => {
    const verdict = await probeModernFeatures()
    expect(typeof verdict.es2022Syntax).toBe('boolean')
    expect(typeof verdict.dynamicImport).toBe('boolean')
    expect(verdict.es2022Syntax).toBe(true)
  })

  it('measures both probes as supported on a current engine outside the module runner', () => {
    // The runner context has no dynamic-import callback for new Function; the
    // probe targets page engines, so a plain Node subprocess measures it.
    const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))
    const entry = fileURLToPath(new URL('../src/index.ts', import.meta.url))
    const script = `import { probeModernFeatures } from ${JSON.stringify(entry)}; console.log(JSON.stringify(await probeModernFeatures()))`
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', '--input-type=module', '-e', script], { cwd: repoRoot, encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.stdout.trim())).toEqual({ es2022Syntax: true, dynamicImport: true })
  })
})
