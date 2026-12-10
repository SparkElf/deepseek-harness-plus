/**
 * Input-face gating: the boolean guardrails — no real source NO_ACTION,
 * 1:1 without third-party evidence extracts no commitments, meetings without
 * a connector or explicit info are never guessed, insights need ≥2 independent
 * sources plus an engineering consequence.
 */
import { describe, expect, it } from 'vitest'
import {
  gateCommitmentExtraction, gateCooldown, gateInputSource, gateInsightDelivery,
  gateMeeting, gatePromiseDue, inQuietHours,
} from '../src/gating.ts'

describe('gateInputSource', () => {
  it('no real source → NO_ACTION, fabricating input is forbidden', () => {
    expect(gateInputSource({}).action).toBe('NO_ACTION')
    expect(gateInputSource({ connector: false, groupChat: false, userExplicit: false }).action).toBe('NO_ACTION')
  })

  it('any one of the three source states proceeds', () => {
    expect(gateInputSource({ connector: true }).action).toBe('PROCEED')
    expect(gateInputSource({ groupChat: true }).action).toBe('PROCEED')
    expect(gateInputSource({ userExplicit: true }).action).toBe('PROCEED')
  })
})

describe('gateCommitmentExtraction', () => {
  it('1:1 without third-party commitment evidence extracts nothing', () => {
    expect(gateCommitmentExtraction({ participants: 2, thirdPartyEvidence: false }).action).toBe('NO_ACTION')
    expect(gateCommitmentExtraction({ participants: 1, thirdPartyEvidence: false }).action).toBe('NO_ACTION')
  })

  it('multi-party or explicit third-party evidence proceeds', () => {
    expect(gateCommitmentExtraction({ participants: 3, thirdPartyEvidence: false }).action).toBe('PROCEED')
    expect(gateCommitmentExtraction({ participants: 2, thirdPartyEvidence: true }).action).toBe('PROCEED')
  })
})

describe('gateMeeting', () => {
  it('no connector and no explicit meeting info → NO_ACTION (never guess)', () => {
    expect(gateMeeting({ connectorPresent: false, explicitMeetingInfo: false }).action).toBe('NO_ACTION')
  })

  it('connector or explicit paste proceeds', () => {
    expect(gateMeeting({ connectorPresent: true, explicitMeetingInfo: false }).action).toBe('PROCEED')
    expect(gateMeeting({ connectorPresent: false, explicitMeetingInfo: true }).action).toBe('PROCEED')
  })
})

describe('gatePromiseDue (chain gate)', () => {
  it('task 1 disabled or empty ledger → NO_ACTION', () => {
    expect(gatePromiseDue({ extractEnabled: false, ledgerCount: 5 }).action).toBe('NO_ACTION')
    expect(gatePromiseDue({ extractEnabled: true, ledgerCount: 0 }).action).toBe('NO_ACTION')
  })

  it('enabled with a non-empty ledger proceeds', () => {
    expect(gatePromiseDue({ extractEnabled: true, ledgerCount: 2 }).action).toBe('PROCEED')
  })
})

describe('gateInsightDelivery', () => {
  it('fewer than two independent sources archives only', () => {
    expect(gateInsightDelivery({ sourceRefs: ['a'], engineeringConsequence: true }).action).toBe('ARCHIVE_ONLY')
    expect(gateInsightDelivery({ sourceRefs: ['a', 'a'], engineeringConsequence: true }).action).toBe('ARCHIVE_ONLY')
    expect(gateInsightDelivery({ sourceRefs: ['a', ' '], engineeringConsequence: true }).action).toBe('ARCHIVE_ONLY')
  })

  it('two sources without an engineering consequence archive only', () => {
    expect(gateInsightDelivery({ sourceRefs: ['a', 'b'], engineeringConsequence: false }).action).toBe('ARCHIVE_ONLY')
  })

  it('≥2 independent sources plus consequence deliver', () => {
    expect(gateInsightDelivery({ sourceRefs: ['a', 'b'], engineeringConsequence: true }).action).toBe('DELIVER')
  })
})

describe('cooldown and quiet hours', () => {
  const now = new Date('2026-12-09T12:00:00Z')

  it('inside the cooldown window → NO_ACTION; outside proceeds', () => {
    expect(gateCooldown({ lastAt: '2026-12-09T11:00:00Z', now, windowMs: 24 * 3_600_000 }).action).toBe('NO_ACTION')
    expect(gateCooldown({ lastAt: '2026-12-08T11:00:00Z', now, windowMs: 24 * 3_600_000 }).action).toBe('PROCEED')
    expect(gateCooldown({ lastAt: undefined, now, windowMs: 1000 }).action).toBe('PROCEED')
  })

  it('quiet hours are 23:00–08:00 local', () => {
    expect(inQuietHours(new Date(2026, 11, 9, 23, 30))).toBe(true)
    expect(inQuietHours(new Date(2026, 11, 9, 3, 0))).toBe(true)
    expect(inQuietHours(new Date(2026, 11, 9, 8, 0))).toBe(false)
    expect(inQuietHours(new Date(2026, 11, 9, 12, 0))).toBe(false)
  })
})