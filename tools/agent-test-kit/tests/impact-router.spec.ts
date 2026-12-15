import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  computeImpactPlan,
  executeImpactPlan,
  formatImpactPlanSummary,
  parseImpactDomainsYaml,
} from '../core/impact-router.ts'
import type { TestKitConfig } from '../core/types.ts'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

const SAMPLE_YAML = `escalation:
  - package.json
  - pnpm-lock.yaml
  - tsconfig*.json

staticLeafPatterns:
  - packages/util/*
  - vendor/*

unmappedExempt:
  - packages/host/exempt-pkg

domains:
  auth:
    paths:
      - packages/host/auth/**
    tiers:
      - unit
    journeys:
      - auth.login
  chat:
    paths:
      - packages/client/chat/**
    tiers:
      - unit
    replaySpecs:
      - specs/chat.replay.ts
    journeys:
      - chat.send
    carrierJourneys:
      - chat.real-carrier-voice
    subtags:
      abort:
        paths:
          - packages/client/chat/src/abort/**
        tiers:
          - unit
          - replay
        replaySpecs:
          - specs/chat-abort.replay.ts
        journeys:
          - chat.abort
`

function setupFakeRepo(): { root: string; config: TestKitConfig } {
  const root = mkdtempSync(join(tmpdir(), 'atk-impact-'))
  tempDirs.push(root)

  mkdirSync(join(root, 'packages/host/auth'), { recursive: true })
  mkdirSync(join(root, 'packages/host/exempt-pkg'), { recursive: true })
  mkdirSync(join(root, 'packages/host/unmapped-host'), { recursive: true })
  mkdirSync(join(root, 'packages/client/chat/src/abort'), { recursive: true })
  mkdirSync(join(root, 'packages/util/strings'), { recursive: true })
  mkdirSync(join(root, 'tests/journeys'), { recursive: true })

  writeFileSync(join(root, 'tests/impact-domains.yaml'), SAMPLE_YAML, 'utf8')
  writeFileSync(
    join(root, 'tests/journeys/chat.abort.journey.ts'),
    `export const j = defineJourney({
  id: 'chat.abort',
  domain: 'chat',
  title: 'Abort streaming',
  tier: 'both',
  mutatesState: false,
  nonMutationReason: 'Aborts in-flight stream without committing persistent messages',
})`,
    'utf8',
  )
  writeFileSync(
    join(root, 'tests/journeys/orphan.journey.ts'),
    `export const orphan = defineJourney({
  id: 'orphan.check',
  domain: 'misc',
  title: 'Unmapped journey',
  tier: 'both',
})`,
    'utf8',
  )

  const config: TestKitConfig = {
    projectRoot: root,
    baseUrl: 'http://app.test',
    evidenceDir: join(root, 'evidence'),
    sourceRoots: ['packages/{host,client}/*'],
    tiers: {
      unit: { command: process.execPath, args: ['-e', 'process.exit(0)'] },
      replay: { command: process.execPath, args: ['-e', 'process.exit(0)'] },
    },
    adapter: {
      async readBackendState<T>() { return null as T },
    },
  }

  return { root, config }
}

describe('impact-router', () => {
  it('routes domain subtags like chat.abort, handles static leaves, and detects unmapped drift', async () => {
    const { config } = setupFakeRepo()

    const plan = await computeImpactPlan(config, {
      changedFiles: [
        'packages/client/chat/src/abort/cancel.ts',
        'packages/util/strings/trim.ts',
      ],
    })

    expect(plan.escalated).toBe(false)
    expect(plan.matchedDomains).toEqual(['chat'])
    expect(plan.matchedSubtags).toEqual(['chat.abort'])
    expect(plan.selectedTiers).toEqual(['replay', 'unit'])
    expect(plan.selectedReplaySpecs).toEqual(['specs/chat-abort.replay.ts', 'specs/chat.replay.ts'])
    expect(plan.selectedJourneys).toEqual(['chat.abort', 'chat.send'])
    expect(plan.selectedCarrierJourneys).toEqual(['chat.real-carrier-voice'])
    expect(plan.staticLeafFiles).toEqual(['packages/util/strings/trim.ts'])
    expect(plan.unmappedModules).toEqual(['packages/host/unmapped-host'])
    expect(plan.unmappedJourneys).toEqual(['orphan.check'])

    const abortDetail = plan.selectedJourneyDetails.find((d) => d.id === 'chat.abort')
    expect(abortDetail?.nonMutationReason).toContain('Aborts in-flight stream')

    const summary = formatImpactPlanSummary(plan)
    expect(summary).toContain('Matched subtags: chat.abort')
    expect(summary).toContain('[non-mutating: Aborts in-flight stream')
  })

  it('escalates to all domains/tiers/journeys when an escalation glob matches and respects --include-carrier', async () => {
    const { config } = setupFakeRepo()

    const plan = await computeImpactPlan(config, {
      changedFiles: ['package.json'],
      includeCarrier: true,
    })

    expect(plan.escalated).toBe(true)
    expect(plan.escalationMatches).toEqual(['package.json'])
    expect(plan.matchedDomains).toEqual(['auth', 'chat'])
    expect(plan.matchedSubtags).toEqual(['chat.abort'])
    expect(plan.selectedJourneys).toEqual([
      'auth.login',
      'chat.abort',
      'chat.real-carrier-voice',
      'chat.send',
    ])

    const execRes = executeImpactPlan(config, plan, { includeCarrier: true })
    expect(execRes.exitCode).toBe(0)
    expect(execRes.executed.map((e) => e.target)).toEqual(['replay', 'unit'])
  })

  it('rejects malformed impact-domains.yaml documents clearly', () => {
    expect(() => parseImpactDomainsYaml('not_domains: true')).toThrowError(/'domains' mapping is required/)
  })

  it('treats escalation globs as explicit module coverage', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-impact-cover-'))
    tempDirs.push(root)
    mkdirSync(join(root, 'tests/journeys'), { recursive: true })
    mkdirSync(join(root, 'tools/agent-test-kit'), { recursive: true })
    writeFileSync(join(root, 'tools/agent-test-kit/package.json'), '{"name":"@test/kit"}\n', 'utf8')
    writeFileSync(
      join(root, 'tests/impact-domains.yaml'),
      `escalation:
  - tools/agent-test-kit/**

domains:
  auth:
    paths:
      - src/auth/**
    tiers:
      - unit
`,
      'utf8',
    )
    const config: TestKitConfig = {
      projectRoot: root,
      baseUrl: 'http://app.test',
      evidenceDir: join(root, 'evidence'),
      sourceRoots: ['tools/agent-test-kit'],
      tiers: { unit: { command: process.execPath, args: ['-e', 'process.exit(0)'] } },
      adapter: {
        async readBackendState<T>() { return null as T },
      },
    }
    const plan = await computeImpactPlan(config, { changedFiles: ['tools/agent-test-kit/core/x.ts'] })
    expect(plan.escalated).toBe(true)
    expect(plan.unmappedModules).toEqual([])
  })

  it('runs ego carrier tier by default when enforceCarrier=ego unless skipCarrier=true, and resolves journeys/ci-ego/ego/real-carrier fallback', async () => {
    const { root, config: baseConfig } = setupFakeRepo()
    const egoConfig: TestKitConfig = {
      ...baseConfig,
      enforceCarrier: 'ego',
      disablePlaywright: true,
      tiers: {
        ...baseConfig.tiers,
        headless: { command: 'pnpm', args: ['exec', 'playwright', 'test'] },
        'real-carrier': {
          command: process.execPath,
          args: ['-e', 'process.exit(0)'],
          carrier: 'ego',
        },
      },
    }

    const planDefault = await computeImpactPlan(egoConfig, {
      projectRoot: root,
      changedFiles: ['packages/client/chat/src/abort/cancel.ts'],
    })
    expect(planDefault.selectedJourneys).toEqual([
      'chat.abort',
      'chat.real-carrier-voice',
      'chat.send',
    ])

    const execDefault = executeImpactPlan(egoConfig, planDefault)
    expect(execDefault.exitCode).toBe(0)
    expect(execDefault.executed.map((e) => e.target)).toEqual(['replay', 'unit', 'real-carrier'])

    const planSkipped = await computeImpactPlan(egoConfig, {
      projectRoot: root,
      changedFiles: ['packages/client/chat/src/abort/cancel.ts'],
      skipCarrier: true,
    })
    expect(planSkipped.selectedJourneys).toEqual(['chat.abort', 'chat.send'])

    const execSkipped = executeImpactPlan(egoConfig, planSkipped, { skipCarrier: true })
    expect(execSkipped.exitCode).toBe(0)
    expect(execSkipped.executed.map((e) => e.target)).toEqual(['replay', 'unit'])

    // Verify fallback precedence: journeys > ci-ego > ego > real-carrier
    const egoPreferredConfig: TestKitConfig = {
      ...egoConfig,
      tiers: {
        ...egoConfig.tiers,
        ego: { command: process.execPath, args: ['-e', 'process.exit(0)'], carrier: 'ego' },
      },
    }
    const execEgo = executeImpactPlan(egoPreferredConfig, planDefault)
    expect(execEgo.exitCode).toBe(0)
    expect(execEgo.executed.map((e) => e.target)).toEqual(['replay', 'unit', 'ego'])

    const ciEgoPreferredConfig: TestKitConfig = {
      ...egoPreferredConfig,
      tiers: {
        ...egoPreferredConfig.tiers,
        'ci-ego': { command: process.execPath, args: ['-e', 'process.exit(0)'], carrier: 'ego' },
      },
    }
    const execCiEgo = executeImpactPlan(ciEgoPreferredConfig, planDefault)
    expect(execCiEgo.exitCode).toBe(0)
    expect(execCiEgo.executed.map((e) => e.target)).toEqual(['replay', 'unit', 'ci-ego'])

    const journeysPreferredConfig: TestKitConfig = {
      ...ciEgoPreferredConfig,
      tiers: {
        ...ciEgoPreferredConfig.tiers,
        journeys: { command: process.execPath, args: ['-e', 'process.exit(0)'], carrier: 'ego' },
      },
    }
    const execJourneys = executeImpactPlan(journeysPreferredConfig, planDefault)
    expect(execJourneys.exitCode).toBe(0)
    expect(execJourneys.executed.map((e) => e.target)).toEqual(['replay', 'unit', 'journeys'])
  })
})
