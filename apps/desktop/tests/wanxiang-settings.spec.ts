import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DesktopWanxiangSettings, renderWanxiangOverlay } from '../src/wanxiang-settings.ts'

const CONFIG = { baseUrl: 'https://wanxiang.example.test', webBaseUrl: 'https://portal.example.test' }

describe('desktop Wanxiang settings', () => {
  it('renders an empty overlay when unconfigured and a dataops-managed override when configured', () => {
    expect(renderWanxiangOverlay(undefined)).toBe('[]\n')
    expect(renderWanxiangOverlay(CONFIG)).toContain('- id: dataops-managed')
    expect(renderWanxiangOverlay(CONFIG)).toContain('baseUrl: "https://wanxiang.example.test"')
    expect(renderWanxiangOverlay(CONFIG)).toContain('webBaseUrl: "https://portal.example.test"')
    expect(renderWanxiangOverlay(CONFIG)).toContain('authMode: standalone')
  })

  it('saves, reads, and clears the user address and keeps the Host overlay in sync', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'dsh-wanxiang-settings-'))
    const settings = new DesktopWanxiangSettings(userData)
    expect(await settings.read()).toBeUndefined()
    await settings.save(CONFIG)
    expect(await settings.read()).toEqual(CONFIG)
    expect(readFileSync(settings.overlayPath, 'utf8')).toContain('dataops-managed')
    await settings.save(undefined)
    expect(await settings.read()).toBeUndefined()
    expect(readFileSync(settings.overlayPath, 'utf8')).toBe('[]\n')
  })

  it('ignores an invalid settings document instead of blocking startup', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'dsh-wanxiang-settings-'))
    const settings = new DesktopWanxiangSettings(userData)
    mkdirSync(join(userData, 'desktop'), { recursive: true })
    writeFileSync(settings.path, '{broken')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await settings.read()).toBeUndefined()
      expect(warn).toHaveBeenCalled()
    } finally { warn.mockRestore() }
  })
})
