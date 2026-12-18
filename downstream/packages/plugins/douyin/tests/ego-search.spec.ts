/** Ego browser helper: WSL executable resolution and spawn plan. */
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  spawnSync: vi.fn(),
  execFileSync: vi.fn(),
}))

vi.mock('node:child_process', () => ({
  spawnSync: mocks.spawnSync,
  execFileSync: mocks.execFileSync,
}))

interface EgoSearchModule {
  windowsPathToWslPath(value: string): string | undefined
  wslPathToWindowsPath(value: string): string | undefined
  resolveWslEgoBrowser(
    env: Record<string, string | undefined>,
    exists?: (path: string) => boolean,
  ): { directExe: string | undefined; windowsExe: string }
  spawnEgoNodejs(taskFile: string, options?: Record<string, unknown>): unknown
}

async function loadEgoSearch(): Promise<EgoSearchModule> {
  const url = new URL('../scripts/ego-search.mjs', import.meta.url).href
  return await import(url) as EgoSearchModule
}

afterEach(() => {
  mocks.spawnSync.mockReset()
  mocks.execFileSync.mockReset()
})

const SPAWN_OPTIONS = { encoding: 'utf8', timeout: 90000, maxBuffer: 32 * 1024 * 1024 }
const DEFAULT_WINDOWS_EXE = 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\Current\\ego-browser.exe'
const DEFAULT_WSL_EXE = '/mnt/c/Program Files/Citro Labs/ego lite/Application/Current/ego-browser.exe'

describe('WSL executable resolution', () => {
  it('converts between Windows drive paths and /mnt paths', async () => {
    const ego = await loadEgoSearch()
    expect(ego.windowsPathToWslPath('C:\\Program Files\\ego\\ego-browser.exe')).toBe('/mnt/c/Program Files/ego/ego-browser.exe')
    expect(ego.windowsPathToWslPath('d:/tools/ego-browser.exe')).toBe('/mnt/d/tools/ego-browser.exe')
    expect(ego.windowsPathToWslPath('/mnt/c/tools/ego-browser.exe')).toBeUndefined()
    expect(ego.wslPathToWindowsPath('/mnt/c/Program Files/ego/ego-browser.exe')).toBe('C:\\Program Files\\ego\\ego-browser.exe')
    expect(ego.wslPathToWindowsPath('/mnt/d/tools/ego-browser.exe')).toBe('D:\\tools\\ego-browser.exe')
    expect(ego.wslPathToWindowsPath('C:\\tools\\ego-browser.exe')).toBeUndefined()
  })

  it('prefers the direct WSL path when present and keeps the Windows form for fallback', async () => {
    const ego = await loadEgoSearch()
    expect(ego.resolveWslEgoBrowser({}, path => path === DEFAULT_WSL_EXE)).toEqual({
      directExe: DEFAULT_WSL_EXE,
      windowsExe: DEFAULT_WINDOWS_EXE,
    })
    expect(ego.resolveWslEgoBrowser({ EGO_BROWSER_BIN: 'D:\\Tools\\ego-browser.exe' }, () => false)).toEqual({
      directExe: undefined,
      windowsExe: 'D:\\Tools\\ego-browser.exe',
    })
    expect(ego.resolveWslEgoBrowser({ EGO_BROWSER_BIN: '/mnt/d/Tools/ego-browser.exe' }, path => path === '/mnt/d/Tools/ego-browser.exe')).toEqual({
      directExe: '/mnt/d/Tools/ego-browser.exe',
      windowsExe: 'D:\\Tools\\ego-browser.exe',
    })
  })
})

describe('ego-browser spawn plan', () => {
  it('spawns the Windows executable directly on WSL when the /mnt path exists', async () => {
    const ego = await loadEgoSearch()
    const result = { status: 0, stdout: '', stderr: '' }
    mocks.spawnSync.mockReturnValue(result)
    const returned = ego.spawnEgoNodejs('/tmp/douyin search/search.mjs', {
      wsl: true,
      winTask: '\\\\wsl.localhost\\Ubuntu-24.04\\tmp\\douyin search\\search.mjs',
      env: { EGO_BROWSER_BIN: DEFAULT_WSL_EXE },
      exists: () => true,
    })
    expect(returned).toBe(result)
    expect(mocks.spawnSync).toHaveBeenCalledTimes(1)
    expect(mocks.spawnSync).toHaveBeenCalledWith(
      DEFAULT_WSL_EXE,
      ['nodejs', '-e', "await import('file://wsl.localhost/Ubuntu-24.04/tmp/douyin search/search.mjs')"],
      SPAWN_OPTIONS,
    )
  })

  it('falls back to powershell.exe with the Windows path when the direct executable is missing', async () => {
    const ego = await loadEgoSearch()
    mocks.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' })
    ego.spawnEgoNodejs('/tmp/search.mjs', {
      wsl: true,
      winTask: 'C:\\Users\\me\\AppData\\Local\\Temp\\search.mjs',
      env: { EGO_BROWSER_BIN: DEFAULT_WINDOWS_EXE },
      exists: () => false,
    })
    expect(mocks.spawnSync).toHaveBeenCalledWith(
      'powershell.exe',
      ['-NoProfile', '-Command', `& '${DEFAULT_WINDOWS_EXE}' nodejs -e "await import('file:C:/Users/me/AppData/Local/Temp/search.mjs')"`],
      SPAWN_OPTIONS,
    )
  })

  it('spawns ego-browser directly off WSL with a POSIX file URL', async () => {
    const ego = await loadEgoSearch()
    mocks.spawnSync.mockReturnValue({ status: 0, stdout: '', stderr: '' })
    ego.spawnEgoNodejs('/tmp/search.mjs', {
      wsl: false,
      env: { EGO_BROWSER_BIN: '/opt/ego-browser' },
    })
    expect(mocks.spawnSync).toHaveBeenCalledWith(
      '/opt/ego-browser',
      ['nodejs', '-e', "await import('file:///tmp/search.mjs')"],
      SPAWN_OPTIONS,
    )
  })
})
