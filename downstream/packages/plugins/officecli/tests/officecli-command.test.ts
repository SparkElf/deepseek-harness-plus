import { describe, expect, it } from 'vitest'
import { normalizeOfficeCliCommand } from '../src/index.js'

describe('normalizeOfficeCliCommand', () => {
  it('keeps the documented argv array', () => {
    expect(normalizeOfficeCliCommand(['validate', '/workspace/report.docx', '--json']))
      .toEqual(['validate', '/workspace/report.docx', '--json'])
  })

  it('decodes a JSON-encoded argv string emitted by a tool-call serializer', () => {
    expect(normalizeOfficeCliCommand('["validate", "/workspace/report.docx", "--json"]'))
      .toEqual(['validate', '/workspace/report.docx', '--json'])
  })

  it('rejects non-argv values with a clear error', () => {
    expect(() => normalizeOfficeCliCommand('validate report.docx')).toThrow('argv array')
    expect(() => normalizeOfficeCliCommand('["validate", 1]')).toThrow('array of strings')
    expect(() => normalizeOfficeCliCommand(['validate', 1])).toThrow('array of strings')
    expect(() => normalizeOfficeCliCommand({})).toThrow('array of strings')
  })
})
