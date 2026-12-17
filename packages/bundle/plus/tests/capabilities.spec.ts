import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CAPABILITY_RECORD,
  capabilityEnvironment,
  capabilityPatchLayer,
  detectEnabledCapabilities,
  dropRetiredCapabilityRows,
  editCapabilityPatchLayer,
  readCapabilityRecord,
} from '../src/capabilities.ts'

/**
 * The profile loader requires a top-level YAML array in the capability layer, so a
 * selection that mounts nothing still has to produce one.
 *
 * Measured: an empty selection wrote comments alone, which parse as `null`, and the
 * profile refused to boot with "must be a top-level YAML array of loader patch entries".
 * The failure took down the whole deployment rather than only the omitted capability,
 * which is why an empty selection is asserted here beside the populated one.
 */
describe('capability patch layer', () => {
  it('mounts an array when the selection enables nothing', () => {
    const layer = capabilityPatchLayer({ enabled: [] })
    expect(layer).toContain('[]')
    // Comments alone would parse as null; the array marker is what the loader needs.
    expect(layer.split('\n').some(line => line.trim() === '[]')).toBe(true)
  })

  it('leaves web search to the bundle and distribution layers', () => {
    // The profile's bundle mounts AnySearch and the distribution's patch mounts the mixed
    // router unconditionally. Writing a second row here duplicated the loader entry id, and
    // two activations of a plugin then registered the same provider id twice.
    const layer = capabilityPatchLayer({ enabled: ['anysearch'] })
    expect(layer).not.toContain('web-search')
    expect(layer).not.toContain('searchProvider')
    expect(layer.split('\n').some(line => line.trim() === '[]')).toBe(true)
  })

  it('keeps a hand-written row the capability rows do not own', () => {
    // This file is the profile's only user layer. Rewriting it whole to change one capability
    // dropped every row an operator had put there — measured 2026-09-29: enabling a capability
    // from the GUI emptied a 9.6 kB layer down to the capability rows, taking a hand-written
    // model provider, the permission presets, and the theme with it.
    const existing = [
      '- id: llm-pi-ai',
      "  name: '@deepseek-ai/dsh-llm-pi-ai'",
      '  config:',
      '    providers:',
      '      link_api:',
      '        baseURL: https://example.invalid/v1',
      '',
      '- id: permission',
      "  name: '@deepseek-ai/dsh-permission-presets'",
      '  config:',
      '    defaultPreset: danger-full-access',
      '',
    ].join('\n')
    const layer = capabilityPatchLayer({ enabled: ['officecli', 'anysearch'] }, existing)
    expect(layer).toContain('id: llm-pi-ai')
    expect(layer).toContain('https://example.invalid/v1')
    expect(layer).toContain('id: permission')
    expect(layer).toContain('defaultPreset: danger-full-access')
    // The capability's own rows are still written, and a row this module owns is replaced
    // rather than duplicated.
    expect(layer).toContain("name: '@sparkelf/dsh-officecli'")
    expect(layer.match(/id: officecli/g)?.length).toBe(1)
  })

  it('drops a capability row the selection no longer enables', () => {
    // The rewrite is also how a capability is turned back off, so an owned row must not
    // survive on the strength of "keep what was there".
    const existing = [
      '- insert:',
      '    - id: mineru',
      "      name: '@sparkelf/dsh-mineru'",
      '      config:',
      '        endpoint: http://127.0.0.1:8000/file_parse',
      '',
      '- id: permission',
      "  name: '@deepseek-ai/dsh-permission-presets'",
      '',
    ].join('\n')
    const layer = capabilityPatchLayer({ enabled: [] }, existing)
    expect(layer).not.toContain('id: mineru')
    expect(layer).toContain('id: permission')
  })

  it('drops the retired Exa row a previous release wrote', () => {
    // The profile no longer installs the Exa package, so a layer that keeps inserting it
    // would fail module resolution at boot; the rewrite removes the retired row.
    const existing = [
      '- insert:',
      '    - id: web-search-exa',
      "      name: '@deepseek-ai/dsh-web-search-exa'",
      '    - id: mineru',
      "      name: '@sparkelf/dsh-mineru'",
      '',
    ].join('\n')
    const layer = capabilityPatchLayer({ enabled: ['officecli'] }, existing)
    expect(layer).not.toContain('web-search-exa')
    expect(layer).toContain('id: officecli')
  })

  it('mounts both computer-use plugins together', () => {
    // The capability is one choice but two plugins: the registry service and the driver
    // that talks to it. Mounting either alone leaves the capability unusable.
    const layer = capabilityPatchLayer({ enabled: ['computer-use'] })
    expect(layer).toContain("name: '@deepseek-ai/dsh-computer-use'")
    expect(layer).toContain("name: '@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp'")
    // The MCP provider loads its driver tools on demand so a fresh profile does not
    // pay for all 51 tool schemas in every session.
    expect(layer).toContain('toolLoading: on-demand')
  })

  it('keeps on-demand tool loading when the capability is edited in place', () => {
    const layer = editCapabilityPatchLayer('- id: llm-pi-ai\n', 'computer-use', true)
    expect(layer).toContain('- id: computer-use-cua-driver-mcp')
    expect(layer).toContain('toolLoading: on-demand')
  })

  it('rewrites a mixed insert block without duplicating or orphaning capability rows', () => {
    const existing = [
      '- insert:',
      '    - id: officecli',
      "      name: '@sparkelf/dsh-officecli'",
      '    - id: computer-use',
      "      name: '@deepseek-ai/dsh-computer-use'",
      '    - id: computer-use-cua-driver-mcp',
      "      name: '@deepseek-ai/dsh-experimental-computer-use-cua-driver-mcp'",
      '      config:',
      '        args: [mcp]',
      '        toolLoading: on-demand',
      '    - id: custom-row',
      '      name: example',
      '',
    ].join('\n')
    const layer = capabilityPatchLayer({ enabled: ['officecli'] }, existing)
    expect(layer.match(/id: officecli/g)?.length).toBe(1)
    expect(layer).not.toContain('computer-use')
    expect(layer).not.toContain('toolLoading')
    expect(layer).not.toContain('args: [mcp]')
    expect(layer).toContain('id: custom-row')
    expect(layer).toContain("name: '@sparkelf/dsh-officecli'")
  })

  it('carries the MinerU endpoint as plugin config rather than an environment variable', () => {
    // The plugin reads `endpoint` from its own config; a `DSH_`-prefixed name is refused in any
    // .env because DSH_HOME is bootstrap-only. Writing the endpoint to the env file instead made
    // the launcher refuse to start at all.
    const layer = capabilityPatchLayer({ enabled: ['mineru'], mineruEndpoint: 'http://127.0.0.1:9000/parse' })
    expect(layer).toContain("name: '@sparkelf/dsh-mineru'")
    expect(layer).toContain('endpoint: http://127.0.0.1:9000/parse')
  })
})

describe('capability environment file', () => {
  it('never writes a name the launcher refuses to read', () => {
    // `DSH_` and `XDG_` are bootstrap prefixes: a .env setting one makes the launcher exit with
    // "only the launching environment may set". Enabling every capability must still produce a file
    // it accepts.
    const file = capabilityEnvironment({ enabled: ['anysearch', 'mineru', 'officecli', 'computer-use'], anysearchApiKey: 'k' })
    for (const line of file.split('\n')) {
      const name = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1]
      if (name === undefined) continue
      expect(name.startsWith('DSH_')).toBe(false)
      expect(name.startsWith('XDG_')).toBe(false)
    }
  })

  it('keeps an unrelated assignment the deployment wrote itself', () => {
    const file = capabilityEnvironment({ enabled: ['anysearch'], anysearchApiKey: 'k' }, 'MY_OWN_FLAG=1\nANYSEARCH_API_KEY=old\n')
    expect(file).toContain('MY_OWN_FLAG=1')
    // The interview owns this name, so the stale value is replaced rather than kept beside it.
    expect(file).toContain('ANYSEARCH_API_KEY=k')
    expect(file).not.toContain('ANYSEARCH_API_KEY=old')
  })

  it('keeps the key already in the file when the answers carry none', () => {
    // The interview returns no key when the user chose the anonymous quota, and enabling any
    // other capability rewrites this whole file. Dropping the key there would silently
    // downgrade a configured search quota.
    const file = capabilityEnvironment({ enabled: ['anysearch', 'officecli'] }, 'ANYSEARCH_API_KEY=already-there\n')
    expect(file).toContain('ANYSEARCH_API_KEY=already-there')
  })

  it('drops the key when web search is no longer selected', () => {
    // Deselecting the capability is what removes the assignment that turned it on; keeping
    // it would make the file disagree with the profile layer.
    const file = capabilityEnvironment({ enabled: ['officecli'] }, 'ANYSEARCH_API_KEY=already-there\n')
    expect(file).not.toContain('ANYSEARCH_API_KEY')
  })

  it('removes the retired Exa key assignment on rewrite', () => {
    // Exa is retired: the name stays owned so a previous release's assignment is cleaned up,
    // and no capability writes it again.
    const file = capabilityEnvironment({ enabled: ['anysearch'], anysearchApiKey: 'k' }, 'EXA_API_KEY=old\nMY_OWN_FLAG=1\n')
    expect(file).not.toContain('EXA_API_KEY')
    expect(file).toContain('MY_OWN_FLAG=1')
    expect(file).toContain('ANYSEARCH_API_KEY=k')
  })
})

describe('capability patch layer rows', () => {
  it('mounts officecli when it is selected', () => {
    // The capability reported itself as ready while writing no row, so the tools stayed
    // absent. The row id and package match the plugin's own bundle layer.
    const layer = capabilityPatchLayer({ enabled: ['officecli'] })
    expect(layer).toContain('- id: officecli')
    expect(layer).toContain("name: '@sparkelf/dsh-officecli'")
  })
})

describe('capability record', () => {
  it('round-trips the answers a configured run recorded', () => {
    const home = mkdtempSync(join(tmpdir(), 'dsh-capability-record-'))
    try {
      writeFileSync(join(home, CAPABILITY_RECORD), JSON.stringify({ enabled: ['anysearch', 'mineru'], mineruEndpoint: 'http://127.0.0.1:9000/parse' }))
      expect(readCapabilityRecord(home)).toEqual({ enabled: ['anysearch', 'mineru'], mineruEndpoint: 'http://127.0.0.1:9000/parse' })
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  it('treats an absent or malformed record as no record', () => {
    // The record is a cache of an earlier answer; refusing to boot over a corrupted one
    // would strand a deployment whose write was interrupted.
    const home = mkdtempSync(join(tmpdir(), 'dsh-capability-record-'))
    try {
      expect(readCapabilityRecord(home)).toBeUndefined()
      writeFileSync(join(home, CAPABILITY_RECORD), '{ not json')
      expect(readCapabilityRecord(home)).toBeUndefined()
      writeFileSync(join(home, CAPABILITY_RECORD), JSON.stringify({ enabled: 'anysearch' }))
      expect(readCapabilityRecord(home)).toBeUndefined()
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})

describe('capability detection', () => {
  it('reads the profile rows and the env file, not the record', () => {
    // AnySearch is tracked by its configured key, while officecli is enabled by the row the layer writes.
    const layer = capabilityPatchLayer({ enabled: ['anysearch', 'officecli'] })
    const detected = detectEnabledCapabilities(layer, 'ANYSEARCH_API_KEY=k\n')
    expect([...detected.mounted].sort()).toEqual(['anysearch', 'officecli'])
    expect(detected.env).toContain('ANYSEARCH_API_KEY')
  })

  it('does not count the retired Exa key or row as a capability', () => {
    const detected = detectEnabledCapabilities('- insert:\n    - id: web-search-exa\n', 'EXA_API_KEY=k\n')
    expect(detected.mounted).toEqual([])
  })

  it('does not count a package name mentioned in a comment', () => {
    // Matching a bare package name would report a capability as mounted because a comment
    // or an unrelated row's config mentioned it.
    const detected = detectEnabledCapabilities('# - id: mineru\n[]\n', '')
    expect(detected.mounted).toEqual([])
  })
})

describe('capability layer editing', () => {
  /** A layer shaped like a deployment's own: capability rows beside hand-written ones. */
  const ownLayer = [
    '# Written by hand for this deployment.',
    '- id: llm-pi-ai',
    '  config:',
    '    model: something',
    '',
    '- insert:',
    '    - id: officecli',
    "      name: '@sparkelf/dsh-officecli'",
    '',
    '- id: better-sidebar',
    '  config:',
    '    workspaceFence: false',
    '',
  ].join('\n')

  it('removes only the capability rows when disabling', () => {
    const off = editCapabilityPatchLayer(ownLayer, 'officecli', false)
    expect(off).not.toContain('id: officecli')
    // The rows this command does not own must survive: replacing the layer wholesale is
    // what `dsh-plus start` does, and it is why an operator with hand-written rows cannot
    // use that path to change one capability.
    expect(off).toContain('- id: llm-pi-ai')
    expect(off).toContain('- id: better-sidebar')
    expect(off).toContain('# Written by hand for this deployment.')
  })

  it('writes no web search row when enabling anysearch', () => {
    // The bundle mounts the provider and the distribution mounts the mixed router; the
    // capability supplies only the key through the env file.
    const on = editCapabilityPatchLayer(ownLayer, 'anysearch', true)
    expect(on).not.toContain('web-search')
    expect(on).not.toContain('searchProvider')
    expect(on).toContain('- id: llm-pi-ai')
  })

  it('is idempotent when the capability is already enabled', () => {
    const once = editCapabilityPatchLayer(ownLayer, 'anysearch', true)
    const twice = editCapabilityPatchLayer(once, 'anysearch', true)
    expect(twice).toBe(once)
  })

  it('creates the insert entry when the layer has none', () => {
    const on = editCapabilityPatchLayer('- id: llm-pi-ai\n', 'officecli', true)
    expect(on).toContain('- insert:')
    expect(on).toContain('- id: officecli')
    expect(on).toContain('- id: llm-pi-ai')
  })

  it('replaces the empty-array marker rather than nesting it', () => {
    // The loader requires a top-level array; a layer that mounts nothing is the literal
    // `[]`, and leaving it beside an insert would produce two documents.
    const on = editCapabilityPatchLayer('[]\n', 'officecli', true)
    expect(on).not.toContain('[]')
    expect(on).toContain('- insert:')
    expect(on).toContain('- id: officecli')
  })

  it('writes the MinerU endpoint from the answers', () => {
    const on = editCapabilityPatchLayer('- id: llm-pi-ai\n', 'mineru', true, 'http://127.0.0.1:9000/parse')
    expect(on).toContain("name: '@sparkelf/dsh-mineru'")
    expect(on).toContain('endpoint: http://127.0.0.1:9000/parse')
  })

  it('ends the file with exactly one newline', () => {
    const off = editCapabilityPatchLayer(ownLayer, 'officecli', false)
    expect(off.endsWith('\n')).toBe(true)
    expect(off.endsWith('\n\n')).toBe(false)
  })
})

describe('retired capability row cleanup', () => {
  /** A layer a previous release wrote: the retired Exa insert beside hand-written rows. */
  const legacyLayer = [
    '# Written by hand for this deployment.',
    '- id: llm-pi-ai',
    '  config:',
    '    model: something',
    '',
    '- insert:',
    '    - id: web-search-exa',
    "      name: '@deepseek-ai/dsh-web-search-exa'",
    '      config:',
    '        searchType: auto',
    '',
    '- id: web',
    '  config:',
    '    searchProvider: exa',
    '    fetchProvider: http',
    '',
  ].join('\n')

  it('drops the retired Exa insert row and keeps every other entry', () => {
    const cleaned = dropRetiredCapabilityRows(legacyLayer)
    expect(cleaned.removed).toBe(true)
    expect(cleaned.text).not.toContain('web-search-exa')
    expect(cleaned.text).not.toContain('insert')
    expect(cleaned.text).toContain('- id: llm-pi-ai')
    // The operator's own selector row is not a retired capability row; it stays verbatim.
    expect(cleaned.text).toContain('- id: web')
    expect(cleaned.text).toContain('# Written by hand for this deployment.')
    expect(cleaned.text.endsWith('\n')).toBe(true)
    expect(cleaned.text.endsWith('\n\n')).toBe(false)
  })

  it('keeps an insert block that still mounts other capabilities', () => {
    const layer = '- insert:\n    - id: web-search-exa\n    - id: officecli\n'
    const cleaned = dropRetiredCapabilityRows(layer)
    expect(cleaned.removed).toBe(true)
    expect(cleaned.text).toContain('- insert:')
    expect(cleaned.text).toContain('- id: officecli')
    expect(cleaned.text).not.toContain('web-search-exa')
  })

  it('is a no-op on a layer without the retired row', () => {
    const cleaned = dropRetiredCapabilityRows('- id: llm-pi-ai\n')
    expect(cleaned.removed).toBe(false)
    expect(cleaned.text).toBe('- id: llm-pi-ai\n')
  })
})
