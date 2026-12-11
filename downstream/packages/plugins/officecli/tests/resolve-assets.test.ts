import { describe, expect, it } from 'vitest'
import {
  VENDOR_LIBS,
  parseArgs,
  resolveAssets,
  type FetchImpl,
} from '../skills/data-dashboard/scripts/resolve-assets.mjs'

const ORIGIN = 'http://portal.internal'

const KATEX_CSS = '@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main-Regular.woff2) format("woff2"),url(fonts/KaTeX_Main-Regular.woff) format("woff"),url(fonts/KaTeX_Main-Regular.ttf) format("truetype");font-weight:400;font-style:normal}.katex{font:normal 1.21em KaTeX_Main}'
const FONT_BYTES = Buffer.from('fake-woff2-bytes')
const THREE_MODULE = 'export const REVISION="165";'

/** The P2 team manifest contract: schemaVersion 1, libs → files → integrity. */
function teamManifest() {
  const libs: Record<string, { version: string; dir: string; files: Record<string, { bytes: number; sha256: string; integrity: string }> }> = {}
  for (const [name, lib] of Object.entries(VENDOR_LIBS)) {
    const files: Record<string, { bytes: number; sha256: string; integrity: string }> = {}
    for (const file of Object.keys(lib.files)) {
      files[file] = { bytes: 10, sha256: 'ab'.repeat(32), integrity: `sha256-${name.toUpperCase()}-${file}` }
    }
    if (name === 'katex') {
      files['fonts/KaTeX_Main-Regular.woff2'] = { bytes: FONT_BYTES.length, sha256: 'cd'.repeat(32), integrity: 'sha256-KATEX-FONT' }
    }
    libs[name] = { version: lib.version, dir: `${name}@${lib.version}`, files }
  }
  return { schemaVersion: 1, generatedAt: '2026-12-05T00:00:00Z', baseUrl: '/static/vendor/', libs }
}

/** Asset bodies keyed by URL: every pinned CDN file plus the KaTeX woff2 font. */
function cdnAssets(): Record<string, string | Buffer> {
  const map: Record<string, string | Buffer> = {}
  for (const lib of Object.values(VENDOR_LIBS)) {
    for (const [name, file] of Object.entries(lib.files)) {
      map[file.cdn] = name === 'katex.min.css' ? KATEX_CSS : name === 'three.module.min.js' ? THREE_MODULE : `/*${name}*/`
    }
  }
  map[`https://cdn.jsdelivr.net/npm/katex@${VENDOR_LIBS.katex.version}/dist/fonts/KaTeX_Main-Regular.woff2`] = FONT_BYTES
  return map
}

/** Team proxy asset bodies mirroring the CDN set under the manifest layout. */
function teamAssets(): Record<string, string | Buffer> {
  const map: Record<string, string | Buffer> = {}
  const manifest = teamManifest()
  for (const [name, lib] of Object.entries(VENDOR_LIBS)) {
    for (const file of Object.keys(lib.files)) {
      const body = file === 'katex.min.css' ? KATEX_CSS : file === 'three.module.min.js' ? THREE_MODULE : `/*${name}/${file}*/`
      map[`${ORIGIN}/static/vendor/${manifest.libs[name].dir}/${file}`] = body
    }
  }
  map[`${ORIGIN}/static/vendor/katex@${VENDOR_LIBS.katex.version}/fonts/KaTeX_Main-Regular.woff2`] = FONT_BYTES
  return map
}

/** One fetch stub recording calls; unknown URLs answer 404. */
function stubFetch(options: { manifest?: unknown; assets?: Record<string, string | Buffer>; fail?: string[] } = {}) {
  const calls: string[] = []
  const empty = { ok: false, status: 404, json: async () => ({}), text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }
  const impl: FetchImpl = async (url) => {
    calls.push(url)
    if (url.endsWith('/api/static/vendor/manifest')) {
      if (options.manifest === undefined) return { ...empty, status: 404 }
      return { ok: true, status: 200, json: async () => options.manifest, text: async () => JSON.stringify(options.manifest), arrayBuffer: async () => new ArrayBuffer(0) }
    }
    if (options.fail?.includes(url)) return { ...empty, status: 500 }
    const body = options.assets?.[url]
    if (body === undefined) return empty
    const text = typeof body === 'string' ? body : body.toString('utf8')
    const bytes = typeof body === 'string' ? Buffer.from(body) : body
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(text),
      text: async () => text,
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
    }
  }
  return { impl, calls }
}

const TWO_SCRIPTS = '<script data-vendor="echarts"></script><script data-vendor="marked"></script>'
const FULL_PAGE = [
  '<script data-vendor="echarts"></script>',
  '<link data-vendor="katex-css" rel="stylesheet">',
  '<script data-vendor="katex"></script>',
  '<script type="importmap" data-vendor="three-importmap"></script>',
].join('\n')

describe('resolve-assets: personal supply', () => {
  it('fills markers with pinned jsdelivr URLs and keeps the anchors', async () => {
    const { impl } = stubFetch()
    const result = await resolveAssets(TWO_SCRIPTS, { mode: 'personal', fetchImpl: impl })
    expect(result.mode).toBe('personal')
    expect(result.html).toContain(`src="${VENDOR_LIBS.echarts.files['echarts.min.js'].cdn}"`)
    expect(result.html).toContain(`src="${VENDOR_LIBS.marked.files['marked.min.js'].cdn}"`)
    expect(result.html).toContain('data-vendor="echarts"')
    expect(result.html).not.toContain('integrity=')
    expect(result.resolved.map(asset => asset.marker)).toEqual(['echarts', 'marked'])
  })

  it('keeps rel=stylesheet on the KaTeX link and adds it when missing', async () => {
    const { impl } = stubFetch()
    const result = await resolveAssets('<link data-vendor="katex-css" rel="stylesheet">', { mode: 'personal', fetchImpl: impl })
    expect(result.html).toContain('rel="stylesheet"')
    expect(result.html).toContain(`href="${VENDOR_LIBS.katex.files['katex.min.css'].cdn}"`)
  })

  it('auto without a team origin stays personal and never probes', async () => {
    const { impl, calls } = stubFetch()
    const result = await resolveAssets(TWO_SCRIPTS, { fetchImpl: impl })
    expect(result.mode).toBe('personal')
    expect(calls).toHaveLength(0)
  })

  it('leaves a marker-free report untouched', async () => {
    const { impl } = stubFetch()
    const html = '<style>body{color:red}</style><script>const a=1</script>'
    const result = await resolveAssets(html, { fetchImpl: impl })
    expect(result.html).toBe(html)
    expect(result.resolved).toHaveLength(0)
  })
})

describe('resolve-assets: team supply', () => {
  it('uses the proxy layout with manifest SRI when auto probes successfully', async () => {
    const { impl, calls } = stubFetch({ manifest: teamManifest(), assets: teamAssets() })
    const result = await resolveAssets(TWO_SCRIPTS, { teamOrigin: ORIGIN, fetchImpl: impl })
    expect(result.mode).toBe('team')
    expect(calls[0]).toBe(`${ORIGIN}/api/static/vendor/manifest`)
    expect(result.html).toContain(`src="${ORIGIN}/static/vendor/echarts@5.5.0/echarts.min.js"`)
    expect(result.html).toContain('integrity="sha256-ECHARTS-echarts.min.js"')
    expect(result.html).toContain('crossorigin="anonymous"')
  })

  it('explicit team mode refuses an unreachable manifest', async () => {
    const { impl } = stubFetch()
    await expect(resolveAssets(TWO_SCRIPTS, { mode: 'team', teamOrigin: ORIGIN, fetchImpl: impl }))
      .rejects.toThrow(/team manifest unavailable/u)
  })

  it('auto falls back to personal with a warning when the probe fails', async () => {
    const { impl } = stubFetch()
    const result = await resolveAssets(TWO_SCRIPTS, { teamOrigin: ORIGIN, fetchImpl: impl })
    expect(result.mode).toBe('personal')
    expect(result.warnings.join(' ')).toMatch(/fell back to personal CDN/u)
  })

  it('auto falls back when the manifest lacks a wanted library; explicit team refuses', async () => {
    const partial = teamManifest()
    delete (partial.libs as Record<string, unknown>).marked
    const auto = await resolveAssets(TWO_SCRIPTS, { teamOrigin: ORIGIN, fetchImpl: stubFetch({ manifest: partial }).impl })
    expect(auto.mode).toBe('personal')
    expect(auto.warnings.join(' ')).toMatch(/marked/u)
    await expect(resolveAssets(TWO_SCRIPTS, { mode: 'team', teamOrigin: ORIGIN, fetchImpl: stubFetch({ manifest: partial }).impl }))
      .rejects.toThrow(/team manifest missing/u)
  })
})

describe('resolve-assets: offline supply', () => {
  it('inlines scripts, the KaTeX stylesheet with woff2 data URLs, and the three importmap', async () => {
    const { impl, calls } = stubFetch({ assets: cdnAssets() })
    const result = await resolveAssets(FULL_PAGE, { mode: 'offline', fetchImpl: impl })
    expect(result.mode).toBe('offline')
    expect(result.html).toContain('/*echarts.min.js*/')
    expect(result.html).not.toContain('src=')
    expect(result.html).toContain('<style data-vendor="katex-css">')
    expect(result.html).toContain(`data:font/woff2;base64,${FONT_BYTES.toString('base64')}`)
    expect(result.html).not.toContain('url(fonts/')
    expect(result.html).not.toContain('.woff)')
    expect(result.html).not.toContain('.ttf)')
    const importmap = /<script[^>]*type="importmap"[^>]*>([\s\S]*?)<\/script>/u.exec(result.html)
    expect(importmap).not.toBeNull()
    const parsed = JSON.parse(importmap![1]) as { imports: { three: string } }
    expect(parsed.imports.three).toBe(`data:text/javascript;base64,${Buffer.from(THREE_MODULE).toString('base64')}`)
    expect(calls).toContain(VENDOR_LIBS.echarts.files['echarts.min.js'].cdn)
    expect(result.resolved.every(asset => asset.supply === 'inline')).toBe(true)
  })

  it('fetches from the team proxy when its manifest answers', async () => {
    const { impl, calls } = stubFetch({ manifest: teamManifest(), assets: teamAssets() })
    const result = await resolveAssets(FULL_PAGE, { mode: 'offline', teamOrigin: ORIGIN, fetchImpl: impl })
    expect(result.mode).toBe('offline')
    expect(calls).toContain(`${ORIGIN}/static/vendor/echarts@5.5.0/echarts.min.js`)
    expect(calls).toContain(`${ORIGIN}/static/vendor/katex@0.16.10/fonts/KaTeX_Main-Regular.woff2`)
    expect(calls.some(url => url.includes('jsdelivr'))).toBe(false)
  })

  it('refuses to ship a partial file when an asset fetch fails', async () => {
    const { impl } = stubFetch({ assets: cdnAssets(), fail: [VENDOR_LIBS.echarts.files['echarts.min.js'].cdn] })
    await expect(resolveAssets(FULL_PAGE, { mode: 'offline', fetchImpl: impl })).rejects.toThrow(/asset fetch failed/u)
  })

  it('neutralises sequences that would terminate an inline script', async () => {
    const assets = cdnAssets()
    assets[VENDOR_LIBS.echarts.files['echarts.min.js'].cdn] = 'const s="</script><!--";'
    const { impl } = stubFetch({ assets })
    const result = await resolveAssets('<script data-vendor="echarts"></script>', { mode: 'offline', fetchImpl: impl })
    expect(result.html).toContain('<\\/script')
    expect(result.html).toContain('<\\!--')
    expect(result.html.slice('<script data-vendor="echarts">'.length)).not.toContain('</script><!--')
  })
})

describe('resolve-assets: contract guards', () => {
  it('rejects an unknown marker before any network call', async () => {
    const { impl, calls } = stubFetch()
    await expect(resolveAssets('<script data-vendor="jquery"></script>', { fetchImpl: impl })).rejects.toThrow(/unknown data-vendor marker/u)
    expect(calls).toHaveLength(0)
  })

  it('rejects an unknown mode', async () => {
    await expect(resolveAssets('', { mode: 'cloud' as never })).rejects.toThrow(/unknown mode/u)
  })

  it('is idempotent across modes: personal → offline → personal rebuilds from the anchors', async () => {
    const assets = cdnAssets()
    const personal = await resolveAssets(FULL_PAGE, { mode: 'personal', fetchImpl: stubFetch().impl })
    const offline = await resolveAssets(personal.html, { mode: 'offline', fetchImpl: stubFetch({ assets }).impl })
    const again = await resolveAssets(offline.html, { mode: 'personal', fetchImpl: stubFetch().impl })
    expect(again.html).toContain(`src="${VENDOR_LIBS.echarts.files['echarts.min.js'].cdn}"`)
    expect(again.html).toContain('<link data-vendor="katex-css" rel="stylesheet"')
    expect(again.html).not.toContain('/*echarts.min.js*/')
    expect(again.html).not.toContain('data:font/woff2')
    expect((again.html.match(/data-vendor=/gu) ?? []).length).toBe(4)
  })

  it('parses CLI arguments and refuses missing input or unknown flags', () => {
    expect(parseArgs(['report.html', '--mode', 'offline', '--team-origin', ORIGIN, '--out', 'final.html']))
      .toEqual({ input: 'report.html', mode: 'offline', teamOrigin: ORIGIN, out: 'final.html' })
    expect(parseArgs(['report.html'])).toEqual({ input: 'report.html', mode: 'auto' })
    expect(() => parseArgs([])).toThrow(/usage/u)
    expect(() => parseArgs(['report.html', '--bogus'])).toThrow(/unknown flag/u)
    expect(() => parseArgs(['a.html', 'b.html'])).toThrow(/unexpected argument/u)
  })
})
