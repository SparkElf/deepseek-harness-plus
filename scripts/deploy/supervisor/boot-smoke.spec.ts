import { describe, expect, it } from 'vitest'
import { scanBootLog } from './boot-smoke.mjs'

describe('scanBootLog', () => {
  it('returns nothing for a clean boot', () => {
    const log = [
      'dsh: profile plus loaded',
      'dsh: web listening on http://127.0.0.1:3080/',
      'dsh: 20 bundles mounted',
    ].join('\n')
    expect(scanBootLog(log)).toEqual([])
  })

  it('detects a skipped profile bundle line', () => {
    // The plus-133 defect: the row names the scoped build while the install directory is the alias.
    const line = 'dsh: skipping profile bundle "@sparkelf/dsh-better-sidebar": Error: dsh: cannot resolve profile bundle'
    expect(scanBootLog('dsh: starting\n' + line + '\ndsh: listening')).toEqual([line])
  })

  it('detects a module waiting for activation', () => {
    const line = 'client-modules: dsh-video-preview is waiting for activation'
    expect(scanBootLog(line)).toEqual([line])
  })

  it('returns only the defect lines from a mixed log', () => {
    const skip = 'dsh: skipping profile bundle "@deepseek-ai/dsh-client-ui-brand-official": declares no dsh.bundle'
    const wait = 'client-modules: foo is waiting for activation'
    const log = ['dsh: ok', skip, 'dsh: warning: unrelated', wait, 'dsh: listening'].join('\n')
    expect(scanBootLog(log)).toEqual([skip, wait])
  })

  it('does not flag an unrelated warning that mentions a bundle', () => {
    expect(scanBootLog('dsh: warning: bundle foo took 120ms to load')).toEqual([])
  })
})
