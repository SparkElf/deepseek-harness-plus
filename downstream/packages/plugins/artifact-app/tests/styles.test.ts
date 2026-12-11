/**
 * Bundled style library and theme parameterization.
 *
 * Pins the four-style registry (license mandatory), the shared grid guarantee,
 * the cockpit contract on every skeleton, theme resolution defaults (undeclared
 * documents stay dark) and the two style tools.
 */

import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ArtifactApi } from '../src/api.ts'
import type { Config } from '../src/config.ts'
import {
  assertCockpitStyleId,
  listCockpitStyles,
  parseCockpitStyleManifest,
  readCockpitStyleHtml,
  readCockpitStyleManifest,
  resolveDefaultStyle,
} from '../src/styles.ts'
import { assertCockpitHtml, cockpitDocumentTheme, injectCockpitRuntime } from '../src/templates.ts'
import { registerCockpitTools } from '../src/tools.ts'

const STYLE_IDS = ['elegant-white', 'fusion', 'red-gold', 'tech-blue']

describe('bundled style registry', () => {
  it('lists the four styles with a declared license and a valid theme', async () => {
    const items = await listCockpitStyles()
    expect(items.map((item) => item.id)).toEqual(STYLE_IDS)
    for (const item of items) {
      expect(item.license.trim()).not.toBe('')
      expect(['dark', 'light']).toContain(item.theme)
      expect(item.slots).toContain('charts')
      expect(item.name.trim()).not.toBe('')
    }
  })

  it('every skeleton satisfies the cockpit contract without external resources', async () => {
    for (const id of STYLE_IDS) {
      const html = await readCockpitStyleHtml(id)
      expect(() => assertCockpitHtml(html, 1024 * 1024)).not.toThrow()
      expect(html).toContain('<meta name="artifact-app-style" content="' + id + '">')
    }
  })

  it('keeps the layout grid and demo script byte-identical across styles', async () => {
    const documents = await Promise.all(STYLE_IDS.map((id) => readCockpitStyleHtml(id)))
    const section = (html: string, start: string, end: string): string => {
      const from = html.indexOf(start)
      const to = html.indexOf(end, from)
      expect(from).toBeGreaterThan(-1)
      expect(to).toBeGreaterThan(from)
      return html.slice(from, to)
    }
    const grids = documents.map((html) => section(html, '/* ===== 共享栅格', '/* ===== 风格装饰'))
    const scripts = documents.map((html) => section(html, '<script>', '</script>'))
    for (const grid of grids) expect(grid).toBe(grids[0])
    for (const script of scripts) expect(script).toBe(scripts[0])
  })

  it('declares the document theme matching the manifest', async () => {
    for (const id of STYLE_IDS) {
      const manifest = await readCockpitStyleManifest(id)
      const html = await readCockpitStyleHtml(id)
      expect(cockpitDocumentTheme(html)).toBe(manifest.theme)
    }
  })

  it('refuses ids that cannot name a bundled directory', () => {
    for (const bad of ['', '../tech-blue', 'tech-blue/../elegant-white', 'TechBlue', 'a/b', '.hidden', 'x'.repeat(42)]) {
      expect(() => assertCockpitStyleId(bad)).toThrow('未知风格模板 id')
    }
    expect(() => assertCockpitStyleId('tech-blue')).not.toThrow()
  })

  it('fails loud on an unknown style and on a misconfigured default', async () => {
    await expect(readCockpitStyleManifest('no-such-style')).rejects.toThrow()
    await expect(readCockpitStyleHtml('no-such-style')).rejects.toThrow()
    const items = await listCockpitStyles()
    expect(resolveDefaultStyle(items, 'tech-blue').id).toBe('tech-blue')
    expect(() => resolveDefaultStyle(items, 'nope')).toThrow('defaultStyle 不是内置风格模板')
  })

  it('refuses a manifest without a declared license (license gate)', async () => {
    const items = await listCockpitStyles()
    const base = items.find((item) => item.id === 'tech-blue')!
    const { license: _license, ...withoutLicense } = base
    expect(() => parseCockpitStyleManifest('tech-blue', withoutLicense)).toThrow('license')
    expect(() => parseCockpitStyleManifest('tech-blue', { ...base, license: '  ' })).toThrow('license')
    expect(() => parseCockpitStyleManifest('tech-blue', { ...base, id: 'other' })).toThrow('目录不一致')
    expect(() => parseCockpitStyleManifest('tech-blue', { ...base, theme: 'sepia' })).toThrow('theme')
    expect(() => parseCockpitStyleManifest('tech-blue', null)).toThrow('不是 JSON 对象')
    expect(parseCockpitStyleManifest('tech-blue', base).id).toBe('tech-blue')
  })
})

describe('theme resolution and injection', () => {
  const document = (head: string): string => '<!doctype html><html><head>' + head + '</head><body><div data-slot="charts"></div></body></html>'

  it('defaults undeclared documents to dark (backward compatible)', () => {
    expect(cockpitDocumentTheme(document(''))).toBe('dark')
    expect(cockpitDocumentTheme('<html><body>x</body></html>')).toBe('dark')
  })

  it('reads the meta declaration, case-insensitively', () => {
    expect(cockpitDocumentTheme(document('<meta name="artifact-app-theme" content="light">'))).toBe('light')
    expect(cockpitDocumentTheme(document('<meta name="artifact-app-theme" content="DARK">'))).toBe('dark')
  })

  it('falls back to the static html attribute; the meta wins when both exist', () => {
    expect(cockpitDocumentTheme('<html data-artifact-theme="light"><head></head><body></body></html>')).toBe('light')
    expect(cockpitDocumentTheme('<html data-artifact-theme="light"><head><meta name="artifact-app-theme" content="dark"></head><body></body></html>')).toBe('dark')
  })

  it('injects the historical dark reset byte-for-byte for undeclared documents', () => {
    const html = document('')
    const injected = injectCockpitRuntime(html, { runtimeJs: '/* runtime */' })
    expect(injected).toContain(':root{color-scheme:dark}')
    expect(injected).toContain('background:#060a14;color:#e6edf7')
    expect(injected).toContain('/* runtime */')
    expect(injected.indexOf('dsh-artifact-app-theme')).toBeLessThan(injected.indexOf('/* runtime */'))
  })

  it('injects the light reset for light documents and honors an explicit override', () => {
    const light = document('<meta name="artifact-app-theme" content="light">')
    const injected = injectCockpitRuntime(light, { runtimeJs: '/* runtime */' })
    expect(injected).toContain(':root{color-scheme:light}')
    expect(injected).toContain('background:#f5f7fb;color:#1f2937')
    expect(injected).not.toContain('color-scheme:dark')
    const forced = injectCockpitRuntime(light, { runtimeJs: '/* runtime */', theme: 'dark' })
    expect(forced).toContain(':root{color-scheme:dark}')
  })
})

describe('style tools', () => {
  interface ToolDefinition {
    name: string
    description: string
    parameters: Record<string, unknown>
    execute: (args: Record<string, unknown>, exec: unknown) => Promise<Record<string, unknown>>
  }
  const register = (config: Partial<Config> = {}): Map<string, ToolDefinition> => {
    const tools = new Map<string, ToolDefinition>()
    const ctx = {
      effect: (callback: () => (() => void) | undefined) => { callback(); return () => undefined },
      tools: {
        register: (definition: ToolDefinition) => {
          tools.set(definition.name, definition)
          return () => tools.delete(definition.name)
        },
      },
    } as unknown as Context
    registerCockpitTools({
      ctx,
      api: {} as ArtifactApi,
      hub: {} as never,
      config: { workspaceRoot: '/workspace', htmlMaxBytes: 1024 * 1024, defaultStyle: 'tech-blue', ...config } as Config,
      store: {} as never,
    })
    return tools
  }

  it('artifact_style_list reports the default and every bundled style', async () => {
    const tools = register()
    const answer = await tools.get('artifact_style_list')!.execute({}, undefined)
    expect(answer.ok).toBe(true)
    expect(answer.defaultStyle).toBe('tech-blue')
    const items = answer.items as Array<{ id: string; license: string; theme: string }>
    expect(items.map((item) => item.id)).toEqual(STYLE_IDS)
    for (const item of items) expect(item.license).not.toBe('')
  })

  it('artifact_style_list fails loud when defaultStyle names no bundled style', async () => {
    const tools = register({ defaultStyle: 'nope' })
    await expect(tools.get('artifact_style_list')!.execute({}, undefined)).rejects.toThrow('defaultStyle 不是内置风格模板')
  })

  it('artifact_style_get returns the manifest and the full skeleton', async () => {
    const tools = register()
    const answer = await tools.get('artifact_style_get')!.execute({ style_id: 'fusion' }, undefined)
    expect(answer.ok).toBe(true)
    expect(answer.id).toBe('fusion')
    expect(answer.theme).toBe('light')
    expect(answer.license).toBe('MIT')
    const html = answer.html as string
    expect(html).toContain('data-slot="charts"')
    expect(html).toContain('artifactApp.ready(')
    const onDisk = await readFile(new URL('../templates/fusion/index.html', import.meta.url), 'utf8')
    expect(html).toBe(onDisk)
  })

  it('artifact_style_get refuses unknown ids', async () => {
    const tools = register()
    await expect(tools.get('artifact_style_get')!.execute({ style_id: '../etc' }, undefined)).rejects.toThrow('未知风格模板 id')
  })
})
