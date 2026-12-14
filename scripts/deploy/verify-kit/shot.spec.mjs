/** Regression: shotSet maps a WSL absolute dir to UNC on the Windows ego runtime so bytes land on the WSL filesystem, and a failed capture still fails. */
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('node:fs', async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    mkdirSync: vi.fn(),
    readFileSync: vi.fn(() => Buffer.from('fake-png-bytes')),
    copyFileSync: vi.fn(),
    readdirSync: vi.fn(() => []),
    mkdtempSync: vi.fn(() => '/tmp/verify-kit-readback-stub'),
    rmSync: vi.fn(),
  }
})

const { mkdirSync, readFileSync, copyFileSync } = await import('node:fs')
const { shotSet, archiveShots } = await import('./shot.mjs')

const PNG_BYTES = Buffer.from('fake-png-bytes')
const PNG_SHA = createHash('sha256').update(PNG_BYTES).digest('hex')

/** Stub ego page: viewport rides the CDP path, screenshot records its destination without writing. */
function makePage() {
  return {
    cdp: vi.fn(async () => ({})),
    evaluate: vi.fn(async () => {}),
    waitForTimeout: vi.fn(async () => {}),
    screenshot: vi.fn(async () => {}),
  }
}

const platformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform')
function setPlatform(value) {
  Object.defineProperty(process, 'platform', { value, configurable: true, enumerable: true })
}
afterEach(() => {
  Object.defineProperty(process, 'platform', platformDescriptor)
  vi.clearAllMocks()
  readFileSync.mockImplementation(() => PNG_BYTES)
})

describe('shotSet path mapping', () => {
  it('maps a WSL absolute dir to UNC on the Windows runtime and keeps the WSL path in the receipt', async () => {
    setPlatform('win32')
    const page = makePage()
    const shots = await shotSet(page, { dir: '/root/.dsh/evidence/probe', name: 'shot', viewports: ['desktop'] })
    const uncDir = '\\\\wsl.localhost\\Ubuntu-24.04\\root\\.dsh\\evidence\\probe'
    expect(mkdirSync).toHaveBeenCalledWith(uncDir, { recursive: true })
    const capturePath = page.screenshot.mock.calls[0][0].path
    expect(capturePath).toBe(`${uncDir}\\shot-desktop.png`)
    // The mangle this guards: a drive-relative '/root/...' path on Windows lands in C:\root\...
    expect(capturePath.startsWith('/')).toBe(false)
    expect(readFileSync).toHaveBeenCalledWith(capturePath)
    expect(shots).toEqual([{ name: 'shot-desktop', path: '/root/.dsh/evidence/probe/shot-desktop.png', bytes: PNG_BYTES.length, sha256: PNG_SHA }])
  })

  it('uses the target distro for the UNC mapping', async () => {
    setPlatform('win32')
    const page = makePage()
    await shotSet(page, { dir: '/root/x', name: 's', viewports: ['desktop'], distro: 'Ubuntu-22.04' })
    expect(mkdirSync).toHaveBeenCalledWith('\\\\wsl.localhost\\Ubuntu-22.04\\root\\x', { recursive: true })
  })

  it('keeps a Windows dir unchanged on the Windows runtime', async () => {
    setPlatform('win32')
    const page = makePage()
    const shots = await shotSet(page, { dir: 'C:/Users/x/shots', name: 's', viewports: ['desktop'] })
    expect(mkdirSync).toHaveBeenCalledWith('C:/Users/x/shots', { recursive: true })
    expect(page.screenshot.mock.calls[0][0].path).toBe(join('C:/Users/x/shots', 's-desktop.png'))
    expect(shots[0].path).toBe('C:/Users/x/shots/s-desktop.png')
  })

  it('keeps an explicit UNC dir unchanged on the Windows runtime', async () => {
    setPlatform('win32')
    const page = makePage()
    const uncDir = '\\\\wsl.localhost\\Ubuntu-24.04\\root\\x'
    await shotSet(page, { dir: uncDir, name: 's', viewports: ['desktop'] })
    expect(mkdirSync).toHaveBeenCalledWith(uncDir, { recursive: true })
    expect(page.screenshot.mock.calls[0][0].path).toBe(`${uncDir}\\s-desktop.png`)
  })

  it('keeps a WSL dir unchanged on the WSL runtime', async () => {
    setPlatform('linux')
    const page = makePage()
    const shots = await shotSet(page, { dir: '/root/x', name: 's', viewports: ['desktop'] })
    expect(mkdirSync).toHaveBeenCalledWith('/root/x', { recursive: true })
    expect(page.screenshot.mock.calls[0][0].path).toBe(join('/root/x', 's-desktop.png'))
    expect(shots[0].path).toBe('/root/x/s-desktop.png')
  })

  it('captures both default viewports and restores the desktop viewport', async () => {
    setPlatform('linux')
    const page = makePage()
    const shots = await shotSet(page, { dir: '/root/x', name: 's' })
    expect(shots.map(shot => shot.name)).toEqual(['s-desktop', 's-mobile'])
    const overrides = page.cdp.mock.calls.map(call => call[1])
    expect(overrides[0]).toMatchObject({ width: 1440, height: 900, mobile: false })
    expect(overrides[1]).toMatchObject({ width: 390, height: 844, mobile: true })
    expect(overrides.at(-1)).toMatchObject({ width: 1440, height: 900 })
  })
})

describe('shotSet failure semantics', () => {
  it('still fails after two screenshot attempts per viewport', async () => {
    setPlatform('linux')
    const page = makePage()
    page.screenshot.mockRejectedValue(new Error('capture broke'))
    await expect(shotSet(page, { dir: '/root/x', name: 's', viewports: ['desktop'] })).rejects.toThrow(/screenshot failed twice/u)
    expect(page.screenshot).toHaveBeenCalledTimes(2)
  })

  it('requires dir and name', async () => {
    const page = makePage()
    await expect(shotSet(page, { name: 's' })).rejects.toThrow(/requires dir and name/u)
    await expect(shotSet(page, { dir: '/root/x' })).rejects.toThrow(/requires dir and name/u)
  })

  it('rejects an unknown viewport', async () => {
    const page = makePage()
    await expect(shotSet(page, { dir: '/root/x', name: 's', viewports: ['tablet'] })).rejects.toThrow(/unknown viewport/u)
  })
})

describe('archiveShots', () => {
  it('refuses an empty file and an empty list', () => {
    readFileSync.mockImplementation(() => Buffer.alloc(0))
    expect(() => archiveShots(['/root/x/a.png'], { dir: '/root/.dsh/evidence/x' })).toThrow(/empty file/u)
    expect(() => archiveShots([], { dir: '/root/.dsh/evidence/x' })).toThrow(/at least one file/u)
    expect(copyFileSync).not.toHaveBeenCalled()
  })

  it('copies non-empty files and records their sha256', () => {
    const archived = archiveShots(['/root/x/a.png'], { dir: '/root/.dsh/evidence/x' })
    expect(copyFileSync).toHaveBeenCalledWith('/root/x/a.png', join('/root/.dsh/evidence/x', 'a.png'))
    expect(archived).toEqual([{ file: '/root/x/a.png', path: join('/root/.dsh/evidence/x', 'a.png'), sha256: PNG_SHA }])
  })
})
