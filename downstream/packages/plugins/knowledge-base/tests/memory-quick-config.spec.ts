/**
 * The memory quick-config flow's contract.
 *
 * The orchestration is driven with injected plain-object dependencies (no browser,
 * no model, no clock), the session launcher with a fake client context, and the
 * wiring that a server render cannot show is asserted as source shape: the plaza
 * and the memory page must share ONE launcher, and the guiding prompt must name
 * the skill, the four settings and the default-off Git backup.
 */
import { readFile } from 'node:fs/promises'
import { describe, expect, it, vi } from 'vitest'
import {
  quickConfigPrompt,
  startMemoryQuickConfig,
  type QuickConfigDeps,
} from '../src/client/memoryQuickConfig.ts'
import { createSessionLauncher } from '../src/client/sessionLauncher.ts'
import { en, zh } from '../src/client/locales.ts'

/** Deps that record the call order and answer success by default. */
function recordingDeps(overrides: Partial<QuickConfigDeps> = {}): {
  deps: QuickConfigDeps
  calls: string[]
  prompts: Array<{ sessionId: string; text: string }>
} {
  const calls: string[] = []
  const prompts: Array<{ sessionId: string; text: string }> = []
  const deps: QuickConfigDeps = {
    createSession: async () => {
      calls.push('create')
      return 'session-new'
    },
    sendPrompt: async (sessionId, text) => {
      calls.push('prompt')
      prompts.push({ sessionId, text })
      return true
    },
    openSession: (sessionId) => {
      calls.push(`open:${sessionId}`)
    },
    ...overrides,
  }
  return { deps, calls, prompts }
}

describe('startMemoryQuickConfig', () => {
  it('creates a session, delivers the guiding prompt, then opens the conversation', async () => {
    const { deps, calls, prompts } = recordingDeps()
    const outcome = await startMemoryQuickConfig(deps)
    expect(outcome).toEqual({ ok: true, sessionId: 'session-new' })
    expect(calls).toEqual(['create', 'prompt', 'open:session-new'])
    expect(prompts).toEqual([{ sessionId: 'session-new', text: quickConfigPrompt() }])
  })

  it('reports session-failed when creation throws, without prompting', async () => {
    const { deps, calls } = recordingDeps({
      createSession: async () => { throw new Error('sessions service unavailable') },
    })
    expect(await startMemoryQuickConfig(deps)).toEqual({ ok: false, failure: 'session-failed' })
    expect(calls).toEqual([])
  })

  it('reports session-unaddressable for an empty id', async () => {
    const { deps, calls } = recordingDeps({ createSession: async () => '' })
    expect(await startMemoryQuickConfig(deps)).toEqual({ ok: false, failure: 'session-unaddressable' })
    expect(calls).toEqual([])
  })

   it('reports prompt-failed with the session id and does not open it', async () => {
     const { deps, calls } = recordingDeps()
     // Record the attempt through the base dep, then refuse it.
     const refused: QuickConfigDeps = {
       ...deps,
       sendPrompt: async (id, text) => {
         await deps.sendPrompt(id, text)
         return false
       },
     }
     expect(await startMemoryQuickConfig(refused)).toEqual({
       ok: false,
       failure: 'prompt-failed',
       sessionId: 'session-new',
     })
     expect(calls).toEqual(['create', 'prompt'])
   })

  it('stays successful when focusing the session throws or is unavailable', async () => {
    const throwing = recordingDeps({
      openSession: () => { throw new Error('navigation refused') },
    })
    expect(await startMemoryQuickConfig(throwing.deps)).toEqual({ ok: true, sessionId: 'session-new' })
    const { openSession: _open, ...withoutOpen } = recordingDeps().deps
    expect(await startMemoryQuickConfig(withoutOpen)).toEqual({ ok: true, sessionId: 'session-new' })
  })
})

describe('quickConfigPrompt', () => {
  const prompt = quickConfigPrompt()

  it('names the memory skill first and the remote-backup reference', () => {
    expect(prompt).toContain('skill 工具读取 memory 技能')
    expect(prompt).toContain('references/remote-backup.md')
    expect(prompt.indexOf('memory 技能')).toBeLessThan(prompt.indexOf('可配置项'))
  })

  it('lists the four configurable items with bounds and defaults', () => {
    expect(prompt).toContain('记忆开关（字段 enabled）')
    expect(prompt).toContain('整理间隔（字段 consolidationIntervalMinutes）')
    expect(prompt).toContain('15–1440')
    expect(prompt).toContain('守护子代理数（字段 guardianMaxSubagents）')
    expect(prompt).toContain('1–8')
    expect(prompt).toContain('Git 远程备份（字段 gitRemoteEnabled）')
    expect(prompt).toContain('默认关闭')
  })

  it('applies choices through the existing settings routes and forbids silent failure', () => {
    expect(prompt).toContain('/knowledge-base/api/memory.settings')
    expect(prompt).toContain('/knowledge-base/api/memory.save-settings')
    expect(prompt).toContain('只提交我选定修改的字段')
    expect(prompt).toContain('不要静默跳过')
    expect(prompt).toContain('不要执行 git push')
  })
})

describe('createSessionLauncher', () => {
  /** A fake session-controller service recording retain/prompt usage. */
  function fakeSessions(options: { promptOk?: boolean; promptThrows?: boolean; open?: (id: string) => void } = {}) {
    const prompts: Array<{ id: string; content: unknown[]; mode: string }> = []
    const released: string[] = []
    return {
      prompts,
      released,
      service: {
        create: vi.fn(async () => 'session-created'),
        using: async <T>(
          id: string,
          _options: { source: string },
          operation: (reference: {
            ready: Promise<unknown>
            binding: { session: { prompt: (content: unknown[], mode: 'queue' | 'steer') => Promise<{ ok: boolean }> } }
            release: () => void
          }) => Promise<T>,
        ): Promise<T> => {
          try {
            return await operation({
              ready: Promise.resolve(),
              binding: {
                session: {
                  prompt: async (content, mode) => {
                    prompts.push({ id, content, mode })
                    if (options.promptThrows === true) throw new Error('not ready')
                    return { ok: options.promptOk !== false }
                  },
                },
              },
              release: () => { released.push(id) },
            })
          } finally {
            released.push(id)
          }
        },
        ...(options.open === undefined ? {} : { open: options.open }),
      },
    }
  }

  it('creates through sessions.create and prompts through a retained reference', async () => {
    const sessions = fakeSessions()
    const opened: string[] = []
    const launcher = createSessionLauncher({
      get: name => name === 'sessions' ? sessions.service
        : name === 'uiWorkspace' ? { openSession: (id: string) => { opened.push(id) } }
        : undefined,
    })
    expect(await launcher.createSession()).toBe('session-created')
    expect(sessions.service.create).toHaveBeenCalledWith({})
    expect(await launcher.sendPrompt('session-created', '你好')).toBe(true)
    expect(sessions.prompts).toEqual([{ id: 'session-created', content: [{ type: 'text', text: '你好' }], mode: 'queue' }])
    launcher.openSession?.('session-created')
    expect(opened).toEqual(['session-created'])
  })

  it('answers false for a refused or throwing prompt, and releases the reference', async () => {
    const refused = fakeSessions({ promptOk: false })
    const launcher = createSessionLauncher({ get: () => refused.service })
    expect(await launcher.sendPrompt('s1', 'x')).toBe(false)
    expect(refused.released).toContain('s1')
    const throwing = fakeSessions({ promptThrows: true })
    const launcher2 = createSessionLauncher({ get: () => throwing.service })
    expect(await launcher2.sendPrompt('s2', 'x')).toBe(false)
    expect(throwing.released).toContain('s2')
  })

  it('falls back to sessions.open and reports missing services honestly', async () => {
    const opened: string[] = []
    const sessions = fakeSessions({ open: id => { opened.push(id) } })
    const launcher = createSessionLauncher({ get: name => name === 'sessions' ? sessions.service : undefined })
    launcher.openSession?.('s3')
    expect(opened).toEqual(['s3'])

    const bare = createSessionLauncher({ get: () => undefined })
    expect(bare.openSession).toBeUndefined()
    await expect(bare.createSession()).rejects.toThrow('sessions service unavailable')
    expect(await bare.sendPrompt('s4', 'x')).toBe(false)
    expect(createSessionLauncher(undefined).openSession).toBeUndefined()
  })
})

describe('wiring source shape', () => {
  it('shares one launcher between the workflow plaza and the memory page', async () => {
    const index = await readFile(new URL('../src/client/index.ts', import.meta.url), 'utf8')
    expect(index).toContain("import { createSessionLauncher, type SessionLauncherContext } from './sessionLauncher.ts'")
    const plaza = index.slice(index.indexOf('function createWorkflowPlazaDeps'), index.indexOf('export const inject'))
    expect(plaza).toContain('const launcher = createSessionLauncher(ctx)')
    expect(plaza).toContain('createSession: launcher.createSession')
    expect(plaza).toContain('sendPrompt: launcher.sendPrompt')
    // The plaza keeps its own snapshot read for turn failures.
    expect(plaza).toContain('readSessionFailure')

    const panel = await readFile(new URL('../src/client/KnowledgePanel.tsx', import.meta.url), 'utf8')
    expect(panel).toContain("import { createSessionLauncher, type SessionLauncherContext } from './sessionLauncher.ts'")
    expect(panel).toContain('quickConfig={createSessionLauncher(props.ctx as SessionLauncherContext | undefined)}')
  })

  it('keeps the quick-config copy in both locale dictionaries', () => {
    const keys = [
      'memoryQuickConfig',
      'memoryQuickConfigSessionFailed',
      'memoryQuickConfigPromptFailed',
      'memoryGitRemoteLabel',
      'memoryGitRemoteHint',
      'memoryGitRemoteSaved',
    ] as const
    for (const key of keys) {
      expect(en[key], `en.${key}`).toBeTruthy()
      expect(zh[key], `zh.${key}`).toBeTruthy()
    }
    expect(zh.memoryQuickConfig).toBe('快速配置')
    expect(zh.memoryGitRemoteHint).toContain('默认关闭')
  })
})
