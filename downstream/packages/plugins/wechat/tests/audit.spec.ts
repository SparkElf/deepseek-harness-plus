/** Operation audit unit tests: config default off, path resolution, truncation, and best-effort JSONL appends. */
import { describe, expect, it } from 'vitest'
import { AuditLogger, AUDIT_TEXT_LIMIT, resolveAuditLogPath, truncateAuditText } from '../src/audit.ts'
import * as Wechat from '../src/index.ts'

describe('audit configuration', () => {
  it('defaults auditLog to false and auditLogPath to empty', () => {
    const config = Wechat.Config({})
    expect(config.auditLog.get()).toBe(false)
    expect(config.auditLogPath.get()).toBe('')
  })

  it('resolves the default path under DSH_HOME and honours an explicit path', () => {
    expect(resolveAuditLogPath('', { DSH_HOME: '/var/dsh-home' }, '/home/user')).toBe('/var/dsh-home/wechat-audit.jsonl')
    expect(resolveAuditLogPath('', {}, '/home/user')).toBe('/home/user/.dsh/wechat-audit.jsonl')
    expect(resolveAuditLogPath('/tmp/custom/audit.jsonl', { DSH_HOME: '/var/dsh-home' }, '/home/user')).toBe('/tmp/custom/audit.jsonl')
  })
})

describe('truncateAuditText', () => {
  it('keeps short text and caps long text at the character limit', () => {
    expect(truncateAuditText('hello')).toBe('hello')
    expect(truncateAuditText('x'.repeat(AUDIT_TEXT_LIMIT))).toHaveLength(AUDIT_TEXT_LIMIT)
    expect(truncateAuditText('x'.repeat(AUDIT_TEXT_LIMIT + 50))).toBe('x'.repeat(AUDIT_TEXT_LIMIT))
  })
})

describe('AuditLogger', () => {
  it('writes nothing while disabled', async () => {
    const written: string[] = []
    const logger = new AuditLogger({
      enabled: () => false,
      path: () => '/tmp/unused.jsonl',
      append: async (_path, line) => { written.push(line) },
    })
    logger.record({ action: 'send', roomId: 'r1@chatroom', text: 'hidden', ok: true })
    await logger.flush()
    expect(written).toEqual([])
  })

  it('appends one JSON line with an ISO timestamp and truncated text', async () => {
    const written: Array<{ path: string; line: string }> = []
    const logger = new AuditLogger({
      enabled: () => true,
      path: () => '/tmp/audit.jsonl',
      append: async (path, line) => { written.push({ path, line }) },
      now: () => new Date('2026-01-02T03:04:05.000Z'),
    })
    logger.record({
      action: 'send', roomId: 'r1@chatroom', agentId: 'bot-a', text: 'y'.repeat(250),
      atWxids: ['wxid_a'], ok: true, msgId: 'out-1',
    })
    await logger.flush()
    expect(written).toHaveLength(1)
    expect(written[0]!.path).toBe('/tmp/audit.jsonl')
    expect(written[0]!.line.endsWith('\n')).toBe(true)
    expect(JSON.parse(written[0]!.line) as unknown).toEqual({
      time: '2026-01-02T03:04:05.000Z',
      action: 'send', roomId: 'r1@chatroom', agentId: 'bot-a', text: 'y'.repeat(200),
      atWxids: ['wxid_a'], ok: true, msgId: 'out-1',
    })
  })

  it('swallows append failures, reports them, and keeps later records flowing', async () => {
    const written: string[] = []
    const errors: unknown[] = []
    let calls = 0
    const logger = new AuditLogger({
      enabled: () => true,
      path: () => '/tmp/audit.jsonl',
      onError: error => { errors.push(error) },
      append: async (_path, line) => {
        calls += 1
        if (calls === 1) throw new Error('disk full')
        written.push(line)
      },
    })
    logger.record({ action: 'send', roomId: 'r1@chatroom', ok: false, error: 'network' })
    logger.record({ action: 'whitelist.add', roomId: 'r1@chatroom', ok: true })
    await logger.flush()
    expect(errors).toHaveLength(1)
    expect((errors[0] as Error).message).toBe('disk full')
    expect(written).toHaveLength(1)
    expect(JSON.parse(written[0]!) as unknown).toMatchObject({ action: 'whitelist.add', roomId: 'r1@chatroom', ok: true })
  })
})