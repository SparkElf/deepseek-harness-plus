/**
 * Return briefing: the ≥6h silence / online triggers, one page per day with
 * same-day merge, aggregation order, the unified five-intent payload, the
 * genui component mapping, and urgency routing with the quiet-hours downgrade.
 */
import { describe, expect, it } from 'vitest'
import {
  INTENT_COMPONENTS, INTENT_TYPES, ONLINE_WINDOW_MS, SILENCE_GAP_MS,
  aggregateBriefing, buildDeliveryPayload, feedbackConsequence, isUserOnline,
  renderBriefingMarkdown, routeUrgency, shouldReturnBriefing,
} from '../src/briefing.ts'
import type { Proposal } from '../src/directory.ts'

const now = new Date('2026-12-09T12:00:00Z')
const today = '2026-12-09'

function proposal(id: string, task = 'B1'): Proposal {
  return {
    frontmatter: { id, task, type: 'design', thread_ref: 't', feedback: '', created_at: '2026-12-09T00:00:00.000Z' },
    body: '',
    relPath: `proposals/design/${id}.md`,
  }
}

describe('shouldReturnBriefing', () => {
  it('first user turn after ≥6h silence briefs', () => {
    expect(shouldReturnBriefing({
      now,
      lastUserActivityAt: new Date(now.getTime() - SILENCE_GAP_MS).toISOString(),
      firstUserTurn: true,
      userOnline: false,
      lastBriefDate: undefined,
    })).toBe('brief')
  })

  it('a gap under 6h skips', () => {
    expect(shouldReturnBriefing({
      now,
      lastUserActivityAt: new Date(now.getTime() - SILENCE_GAP_MS + 1000).toISOString(),
      firstUserTurn: true,
      userOnline: false,
      lastBriefDate: undefined,
    })).toBe('skip')
  })

  it('an online user (last_active <5min) triggers without the silence gap', () => {
    expect(shouldReturnBriefing({
      now,
      lastUserActivityAt: new Date(now.getTime() - 60_000).toISOString(),
      firstUserTurn: false,
      userOnline: true,
      lastBriefDate: undefined,
    })).toBe('brief')
  })

  it('at most one page per day: a same-day trigger merges', () => {
    expect(shouldReturnBriefing({
      now,
      lastUserActivityAt: new Date(now.getTime() - SILENCE_GAP_MS * 2).toISOString(),
      firstUserTurn: true,
      userOnline: false,
      lastBriefDate: today,
    })).toBe('merge')
  })

  it('no activity baseline and offline skips', () => {
    expect(shouldReturnBriefing({ now, lastUserActivityAt: undefined, firstUserTurn: true, userOnline: false, lastBriefDate: undefined })).toBe('skip')
  })
})

describe('isUserOnline', () => {
  it('inside the 5-minute window is online', () => {
    expect(isUserOnline(new Date(now.getTime() - ONLINE_WINDOW_MS + 1000).toISOString(), now)).toBe(true)
    expect(isUserOnline(new Date(now.getTime() - ONLINE_WINDOW_MS).toISOString(), now)).toBe(false)
    expect(isUserOnline(undefined, now)).toBe(false)
  })
})

describe('aggregateBriefing', () => {
  it('orders overdue commitments > patrol > pending proposals and merges counts', () => {
    const aggregate = aggregateBriefing({
      proposals: [proposal('p1'), proposal('p2')],
      commitments: [
        { id: 'c-due', title: '今日到期', due_at: today, overdue: false },
        { id: 'c-over', title: '已逾期', due_at: '2026-12-01', overdue: true },
      ],
      patrolAlerts: [{ id: 'a1', title: '磁盘越界', severity: 'warning' }],
    })
    expect(aggregate.items.map(item => item.ref)).toEqual(['c-over', 'c-due', 'a1', 'proposals/design/p1.md', 'proposals/design/p2.md'])
    expect(aggregate.counts).toEqual({ overdue: 1, patrol: 1, proposals: 2 })
  })

  it('renders one page and folds past the limit', () => {
    const aggregate = aggregateBriefing({
      proposals: Array.from({ length: 15 }, (_, index) => proposal(`p${index}`)),
      commitments: [],
      patrolAlerts: [],
    })
    const markdown = renderBriefingMarkdown(aggregate, 12)
    expect(markdown.split('\n')).toHaveLength(13)
    expect(markdown).toContain('另有 3 项')
    expect(markdown).toContain('待拍板 15')
  })
})

describe('unified payload', () => {
  it('carries the five contract fields and the nested payload', () => {
    const payload = buildDeliveryPayload({
      intentType: 'prework',
      urgency: 'medium',
      userLoad: 'idle',
      title: 'A/B 方案',
      whyNow: '主线停设计态',
      bodyMarkdown: '# 方案',
      sourceRefs: ['s1', 's2'],
      actions: ['采纳 A', '采纳 B', '都不'],
      now,
      random: () => 'abc123',
    })
    expect(payload).toEqual({
      delivery_id: 'dlv-2026-12-09-abc123',
      intent_type: 'prework',
      urgency: 'medium',
      user_load: 'idle',
      payload: {
        title: 'A/B 方案',
        why_now: '主线停设计态',
        body_markdown: '# 方案',
        source_refs: ['s1', 's2'],
        actions: ['采纳 A', '采纳 B', '都不'],
      },
    })
  })

  it('maps all five intents to their genui components', () => {
    expect(INTENT_TYPES).toEqual(['insight', 'prework', 'digest', 'alert', 'approval'])
    expect(INTENT_COMPONENTS.insight).toEqual(['callout', 'choices'])
    expect(INTENT_COMPONENTS.prework).toEqual(['card', 'accordion', 'submit'])
    expect(INTENT_COMPONENTS.digest).toEqual(['table', 'accordion'])
    expect(INTENT_COMPONENTS.alert).toEqual(['callout-danger', 'submit'])
    expect(INTENT_COMPONENTS.approval).toEqual(['submit', 'choices'])
  })
})

describe('routeUrgency', () => {
  it('silent stores quietly; low/medium join the briefing; high interrupts', () => {
    expect(routeUrgency({ urgency: 'silent', quietHours: false })).toBe('silent')
    expect(routeUrgency({ urgency: 'low', quietHours: false })).toBe('digest')
    expect(routeUrgency({ urgency: 'medium', quietHours: false })).toBe('digest')
    expect(routeUrgency({ urgency: 'high', quietHours: false })).toBe('interrupt')
  })

  it('quiet hours downgrade high to the briefing except P0', () => {
    expect(routeUrgency({ urgency: 'high', quietHours: true })).toBe('digest')
    expect(routeUrgency({ urgency: 'high', quietHours: true, p0: true })).toBe('interrupt')
  })
})

describe('feedbackConsequence', () => {
  it('ignored pauses the schedules; other feedback only archives', () => {
    expect(feedbackConsequence('ignored')).toEqual({ pauseSchedules: true })
    expect(feedbackConsequence('adopted')).toEqual({ pauseSchedules: false })
    expect(feedbackConsequence('edited')).toEqual({ pauseSchedules: false })
  })
})
