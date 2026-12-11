import { describe, expect, it } from 'vitest'
import {
  REPORT_PROMPT_SECTION_NAME,
  REPORT_PROMPT_SECTION_ORDER,
  reportPromptText,
} from '../src/report-prompt.js'

describe('data-report prompt section', () => {
  it('names one stable section after the knowledge-base memory order', () => {
    expect(REPORT_PROMPT_SECTION_NAME).toBe('officecli:data-report')
    expect(REPORT_PROMPT_SECTION_ORDER).toBeGreaterThan(5000)
  })

  it('OFF asks one closing question and forbids unasked generation', () => {
    const text = reportPromptText(false)
    expect(text).toContain('默认启用 HTML 数据看板汇报')
    expect(text).toContain('OFF')
    expect(text).toContain('data-dashboard')
    expect(text).toMatch(/question/iu)
    expect(text).toMatch(/only after the user agrees/iu)
    expect(text).toMatch(/never produce it unasked/iu)
  })

  it('ON attaches the report without asking and keeps the in-chat answer', () => {
    const text = reportPromptText(true)
    expect(text).toContain('默认启用 HTML 数据看板汇报')
    expect(text).toContain('ON')
    expect(text).toContain('data-dashboard')
    expect(text).toMatch(/without asking first/iu)
    expect(text).toMatch(/never replaces it/iu)
  })

  it('the two states are different instructions', () => {
    expect(reportPromptText(true)).not.toBe(reportPromptText(false))
  })
})
