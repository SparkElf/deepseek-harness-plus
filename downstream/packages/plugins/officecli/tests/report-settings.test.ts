import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_REPORT_SETTINGS,
  readReportSettingsSync,
  reportSettingsPath,
  writeReportSettingsSync,
} from '../src/report-settings.js'

let root = ''
let file = ''

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'officecli-report-settings-'))
  file = path.join(root, 'officecli-settings.json')
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('report settings store', () => {
  it('defaults to ask-first when the file is absent', () => {
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: false })
    expect(DEFAULT_REPORT_SETTINGS.htmlDashboardReport).toBe(false)
  })

  it('round-trips an enabled preference and leaves no temporary file', () => {
    const written = writeReportSettingsSync({ htmlDashboardReport: true }, file)
    expect(written).toEqual({ htmlDashboardReport: true })
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: true })
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ htmlDashboardReport: true })
    expect(existsSync(file + '.tmp')).toBe(false)
    writeReportSettingsSync({ htmlDashboardReport: false }, file)
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: false })
  })

  it('tolerates corrupt JSON and non-object payloads', () => {
    writeFileSync(file, '{broken', 'utf8')
    expect(readReportSettingsSync(file)).toEqual(DEFAULT_REPORT_SETTINGS)
    writeFileSync(file, 'null', 'utf8')
    expect(readReportSettingsSync(file)).toEqual(DEFAULT_REPORT_SETTINGS)
    writeFileSync(file, '[1,2]', 'utf8')
    expect(readReportSettingsSync(file)).toEqual(DEFAULT_REPORT_SETTINGS)
  })

  it('accepts only a real boolean true; truthy strings stay off', () => {
    writeFileSync(file, JSON.stringify({ htmlDashboardReport: 'yes' }), 'utf8')
    expect(readReportSettingsSync(file)).toEqual({ htmlDashboardReport: false })
    const written = writeReportSettingsSync({ htmlDashboardReport: 'yes' } as never, file)
    expect(written).toEqual({ htmlDashboardReport: false })
  })

  it('resolves the path from DSH_HOME, falling back to ~/.dsh', () => {
    expect(reportSettingsPath('/home/tester', '/custom/dsh')).toBe('/custom/dsh/officecli-settings.json')
    // An omitted argument takes the live environment; blank values fall back.
    const fromEnv = process.env.DSH_HOME?.trim() !== '' && process.env.DSH_HOME !== undefined
      ? process.env.DSH_HOME
      : '/home/tester/.dsh'
    expect(reportSettingsPath('/home/tester')).toBe(`${fromEnv}/officecli-settings.json`)
    expect(reportSettingsPath('/home/tester', '')).toBe('/home/tester/.dsh/officecli-settings.json')
    expect(reportSettingsPath('/home/tester', '  ')).toBe('/home/tester/.dsh/officecli-settings.json')
  })
})
