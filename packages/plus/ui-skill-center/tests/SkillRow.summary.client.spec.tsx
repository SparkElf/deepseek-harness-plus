// @vitest-environment jsdom
/**
 * Market row subtitle: the skill's own frontmatter summary is the single
 * introduction source; without it the routing description shows. An empty
 * summary is absent, and the translation never supplies a second subtitle.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { SkillRow } from '../src/client/SkillRow.tsx'
import type { SkillEntry } from '../src/client/api.ts'
import { zh } from '../src/client/locales.ts'

const base: SkillEntry = {
  name: 'demo-skill',
  description: 'English routing description',
  level: 'bundled',
  modelInvocable: true,
  userInvocable: true,
}

const t = (key: keyof typeof zh): string => zh[key]

afterEach(cleanup)

function mount(skill: SkillEntry): void {
  render(
    <SkillRow
      skill={skill}
      category="general"
      groupKey="bundled"
      t={t}
      share={{ status: 'local', sharedByMe: false }}
      shareBusy={false}
      shareDisabled={false}
      onToggle={vi.fn()}
      onDelete={vi.fn()}
      onShare={vi.fn()}
      onUnshare={vi.fn()}
      onOpenDetail={vi.fn()}
    />,
  )
}

describe('SkillRow subtitle', () => {
  it('prefers the frontmatter summary over the routing description', () => {
    mount({ ...base, summary: '一句话简介', i18n: { title: '演示', description: '中文描述' } })
    expect(screen.getByText('一句话简介')).toBeTruthy()
    expect(screen.queryByText('English routing description')).toBeNull()
    expect(screen.getByText('演示')).toBeTruthy()
  })

  it('shows the routing description when the skill declares no summary, even with a translation', () => {
    mount({ ...base, i18n: { title: '演示', description: '中文描述' } })
    expect(screen.getByText('English routing description')).toBeTruthy()
  })

  it('treats an empty summary as absent', () => {
    mount({ ...base, summary: '' })
    expect(screen.getByText('English routing description')).toBeTruthy()
  })
})
