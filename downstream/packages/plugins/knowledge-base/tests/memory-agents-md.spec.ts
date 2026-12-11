import { afterEach, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import {
  AGENTS_MD_AUTO_END,
  AGENTS_MD_AUTO_MAX_LINES,
  AGENTS_MD_AUTO_START,
  AgentsMdError,
  curateAgentsMdFile,
  curateAgentsMdText,
  parseAgentsMd,
  readAgentsMdAutoSection,
  renderAgentsMd,
} from '../src/memoryAgentsMd.ts'

const execFileAsync = promisify(execFile)
const roots: string[] = []
async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'kb-agents-md-'))
  roots.push(root)
  return root
}
afterEach(async () => {
  while (roots.length > 0) await rm(roots.pop()!, { recursive: true, force: true })
})

const USER_TEXT = '# 用户全局约定\n\n- 手写规则一\n- 手写规则二\n'

describe('AGENTS.md fence protocol', () => {
  it('parses and re-renders without touching user-locked bytes', () => {
    const text = `${USER_TEXT}\n${AGENTS_MD_AUTO_START}\n- 自动规则\n${AGENTS_MD_AUTO_END}\n`
    const doc = parseAgentsMd(text)
    expect(doc.hasFence).toBe(true)
    expect(doc.autoLines).toEqual(['- 自动规则'])
    expect(renderAgentsMd(doc)).toBe(text)
    expect(doc.userBefore).toContain('手写规则一')
  })

  it('refuses a broken fence pair instead of guessing', () => {
    expect(() => parseAgentsMd(`${USER_TEXT}${AGENTS_MD_AUTO_START}\n- x\n`)).toThrow(AgentsMdError)
    expect(() => parseAgentsMd(`${AGENTS_MD_AUTO_END}\n${AGENTS_MD_AUTO_START}\n`)).toThrow(AgentsMdError)
  })

  it('replaces only the auto section, dedupes lines and keeps the user area verbatim', () => {
    const existing = `${USER_TEXT}\n${AGENTS_MD_AUTO_START}\n- 旧自动规则\n${AGENTS_MD_AUTO_END}\n\n## 用户尾部\n`
    const { text, autoLines, changed } = curateAgentsMdText(existing, [
      { text: '新规则甲', sourceRef: 'mem-1' },
      { text: '新规则甲', sourceRef: 'mem-1' },
      { text: '新规则乙', sourceRef: 'mem-2' },
    ])
    expect(changed).toBe(true)
    expect(autoLines).toHaveLength(2)
    expect(text.startsWith(USER_TEXT)).toBe(true)
    expect(text).toContain('## 用户尾部')
    expect(text).not.toContain('旧自动规则')
    expect(text).toContain('（source: mem-1）')
  })

  it('enforces the 150-line hard cap', () => {
    const rules = Array.from({ length: AGENTS_MD_AUTO_MAX_LINES + 1 }, (_value, index) => ({ text: `规则 ${String(index)}`, sourceRef: 'mem-x' }))
    expect(() => curateAgentsMdText('', rules)).toThrow(/150/)
    const ok = curateAgentsMdText('', rules.slice(0, AGENTS_MD_AUTO_MAX_LINES))
    expect(ok.autoLines).toHaveLength(AGENTS_MD_AUTO_MAX_LINES)
  })

  it('requires evidence per rule unless an explicit user directive bypasses the gate', () => {
    expect(() => curateAgentsMdText('', [{ text: '无证据规则' }])).toThrow(/sourceRef/)
    const bypassed = curateAgentsMdText('', [{ text: '用户全局硬指令' }], { explicitUserDirective: true })
    expect(bypassed.autoLines).toEqual(['- 用户全局硬指令'])
  })

  it('creates a missing file, is idempotent, and leaves a git commit trail', async () => {
    const root = await tempRoot()
    await execFileAsync('git', ['init', '-q', root])
    await execFileAsync('git', ['-C', root, 'config', 'user.email', 'guardian@test'])
    await execFileAsync('git', ['-C', root, 'config', 'user.name', 'guardian'])
    const path = join(root, 'AGENTS.md')
    await writeFile(path, USER_TEXT)
    await execFileAsync('git', ['-C', root, 'add', '-A'])
    await execFileAsync('git', ['-C', root, 'commit', '-qm', 'user baseline'])

    const first = await curateAgentsMdFile({ path, rules: [{ text: '通用必须规则', sourceRef: 'mem-1' }] })
    expect(first.changed).toBe(true)
    expect(first.lineCount).toBe(1)
    expect(first.commit).toMatch(/^[0-9a-f]{40}$/)
    const text = await readFile(path, 'utf8')
    expect(text.startsWith(USER_TEXT)).toBe(true)
    expect(text).toContain(AGENTS_MD_AUTO_START)
    expect(text).toContain('- 通用必须规则（source: mem-1）')

    // Idempotent: the same desired section does not rewrite or commit again.
    const second = await curateAgentsMdFile({ path, rules: [{ text: '通用必须规则', sourceRef: 'mem-1' }] })
    expect(second.changed).toBe(false)
    expect(second.commit).toBeUndefined()

    // The commit trail is readable in the repo log.
    const log = await execFileAsync('git', ['-C', root, 'log', '--oneline'])
    expect(log.stdout).toContain('memory-guardian: curate AGENTS.md')
  })

  it('reports (not throws) a missing git trail outside a work tree', async () => {
    const root = await tempRoot()
    const path = join(root, 'AGENTS.md')
    const result = await curateAgentsMdFile({ path, rules: [{ text: '规则', sourceRef: 'mem-1' }] })
    expect(result.changed).toBe(true)
    expect(result.gitNote).toBeDefined()
    expect(await readFile(path, 'utf8')).toContain('- 规则')
  })

  it('readAgentsMdAutoSection exposes the auto lines and user-area size', async () => {
    const root = await tempRoot()
    const path = join(root, 'AGENTS.md')
    const missing = await readAgentsMdAutoSection(path)
    expect(missing.exists).toBe(false)
    await writeFile(path, `${USER_TEXT}\n${AGENTS_MD_AUTO_START}\n- r1\n- r2\n${AGENTS_MD_AUTO_END}\n`)
    const read = await readAgentsMdAutoSection(path)
    expect(read).toMatchObject({ exists: true, autoLines: ['- r1', '- r2'], cap: AGENTS_MD_AUTO_MAX_LINES })
    expect(read.userLineCount).toBeGreaterThan(0)
  })
})