/** Pure decision logic: admission, version pin, dedup, backoff, rate limiting. */
import { describe, expect, it } from 'vitest'
import {
  admitEvent, checkVersionPin, isGroupRoom, nextBackoffMs, normalizeInboundEvent, normalizeVersion,
  parseAppmsgXml, RateLimiter, resolveAtWxids, SeenIds, type InboundEvent,
} from '../src/protocol.ts'

const event = (overrides: Partial<InboundEvent> = {}): InboundEvent => ({
  id: 'm1', ts: 1700000000, roomId: 'r1@chatroom', senderWxid: 'wxid_sender', senderName: '张三',
  type: 'text', text: '你好', atList: ['wxid_bot'], isAtSelf: true, ...overrides,
})

const rule = { enabled: true, selfWxid: 'wxid_bot', whitelist: new Set(['r1@chatroom']) }

describe('admission (T5 logic)', () => {
  it('admits a whitelisted group text that @s the bot', () => {
    expect(admitEvent(event(), rule)).toBe(true)
  })
  it('admits via atList when isAtSelf is false', () => {
    expect(admitEvent(event({ isAtSelf: false }), rule)).toBe(true)
  })
  it('denies when the master switch is off', () => {
    expect(admitEvent(event(), { ...rule, enabled: false })).toBe(false)
  })
  it('denies an empty whitelist', () => {
    expect(admitEvent(event(), { ...rule, whitelist: new Set() })).toBe(false)
  })
  it('denies a non-whitelisted group', () => {
    expect(admitEvent(event({ roomId: 'other@chatroom' }), rule)).toBe(false)
  })
  it('denies a non-whitelisted private chat', () => {
    expect(admitEvent(event({ roomId: 'wxid_sender' }), rule)).toBe(false)
  })
  it('admits a whitelisted private chat text without an @', () => {
    const privateRule = { ...rule, whitelist: new Set(['wxid_sender']) }
    expect(admitEvent(event({ roomId: 'wxid_sender', isAtSelf: false, atList: [] }), privateRule)).toBe(true)
  })
  it('denies a group message without an @', () => {
    expect(admitEvent(event({ isAtSelf: false, atList: [] }), rule)).toBe(false)
  })
  it('denies @someone-else', () => {
    expect(admitEvent(event({ isAtSelf: false, atList: ['wxid_other'] }), rule)).toBe(false)
  })
  it('denies non-text and empty text', () => {
    expect(admitEvent(event({ type: 'image' }), rule)).toBe(false)
    expect(admitEvent(event({ text: '   ' }), rule)).toBe(false)
  })
  it('denies while logged out (no self wxid)', () => {
    expect(admitEvent(event(), { ...rule, selfWxid: '' })).toBe(false)
  })
  it('admits a normalized appmsg title and revoke notices', () => {
    expect(admitEvent(event({ type: 'appmsg', text: '标题' }), rule)).toBe(true)
    expect(admitEvent(event({ type: 'revoke', text: '"张三" 撤回了一条消息' }), rule)).toBe(true)
  })
})

describe('appmsg and revoke normalization', () => {
  it('extracts the title and quote facts from appmsg XML', () => {
    const parsed = parseAppmsgXml('<msg><appmsg><title>我的回复</title><refermsg><content>被引用的话</content><svrid>42</svrid></refermsg></appmsg></msg>')
    expect(parsed).toEqual({ title: '我的回复', quote: { title: '被引用的话', ref: '42' } })
  })
  it('decodes CDATA and entities in quoted content', () => {
    const parsed = parseAppmsgXml('<appmsg><title><![CDATA[看这个 &amp; 那个]]></title><refermsg><title>A &lt; B</title><fromusr>wxid_x</fromusr></refermsg></appmsg>')
    expect(parsed).toEqual({ title: '看这个 & 那个', quote: { title: 'A < B', ref: 'wxid_x' } })
  })
  it('normalizes appmsg events and blanks unparseable raw XML', () => {
    const xml = '<msg><appmsg><title>回复</title><refermsg><content>原文</content><svrid>7</svrid></refermsg></appmsg></msg>'
    expect(normalizeInboundEvent(event({ type: 'appmsg', text: xml }))).toMatchObject({
      type: 'appmsg', text: '回复', quote: { title: '原文', ref: '7' },
    })
    expect(normalizeInboundEvent(event({ type: '49', text: '<msg><appmsg></appmsg></msg>' })).text).toBe('')
    expect(normalizeInboundEvent(event({ type: 'appmsg', text: '[链接/文件]' })).text).toBe('[链接/文件]')
  })
  it('turns a revokemsg sysmsg into a revoke event', () => {
    const xml = '<sysmsg type="revokemsg"><revokemsg><replacemsg><![CDATA["张三" 撤回了一条消息]]></replacemsg></revokemsg></sysmsg>'
    expect(normalizeInboundEvent(event({ type: 'sysmsg', text: xml }))).toMatchObject({
      type: 'revoke', text: '"张三" 撤回了一条消息',
    })
    expect(normalizeInboundEvent(event({ type: 'sysmsg', text: '<sysmsg type="other"></sysmsg>' })).type).toBe('sysmsg')
    expect(normalizeInboundEvent(event({ type: '10000', text: xml })).type).toBe('revoke')
  })
})

describe('version pin (T3 logic)', () => {
  it('accepts the verified pair, tolerating a v prefix', () => {
    expect(checkVersionPin({ wechatVersion: '3.9.12.51', wcfVersion: 'v39.5.2' }, { wechatVersion: '3.9.12.51', wcfVersion: '39.5.2' }).ok).toBe(true)
  })
  it('refuses a newer WeChat client', () => {
    const result = checkVersionPin({ wechatVersion: '4.0.0', wcfVersion: '39.5.2' }, { wechatVersion: '3.9.12.51', wcfVersion: '39.5.2' })
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('3.9.12.51')
  })
  it('refuses a mismatched SDK', () => {
    expect(checkVersionPin({ wechatVersion: '3.9.12.51', wcfVersion: '39.6.0' }, { wechatVersion: '3.9.12.51', wcfVersion: '39.5.2' }).ok).toBe(false)
  })
  it('normalizes versions', () => {
    expect(normalizeVersion(' v39.5.2 ')).toBe('39.5.2')
    expect(isGroupRoom('r@chatroom')).toBe(true)
    expect(isGroupRoom('wxid_x')).toBe(false)
  })
})

describe('multi-@ and @all resolution', () => {
  it('keeps multiple wxids in order and appends @all for at_all', () => {
    expect(resolveAtWxids(['wxid_a', 'wxid_b'], true)).toEqual(['wxid_a', 'wxid_b', '@all'])
    expect(resolveAtWxids(undefined, true)).toEqual(['@all'])
  })
  it('deduplicates, trims, and leaves @all pass-through unchanged', () => {
    expect(resolveAtWxids([' wxid_a ', 'wxid_a', '', '@all'], true)).toEqual(['wxid_a', '@all'])
    expect(resolveAtWxids([], false)).toEqual([])
    expect(resolveAtWxids(['notify@all'])).toEqual(['notify@all'])
  })
})

describe('bounded dedup', () => {
  it('dedups and evicts the oldest at capacity', () => {
    const seen = new SeenIds(2)
    seen.add('a')
    seen.add('b')
    seen.add('a')
    expect(seen.toArray()).toEqual(['a', 'b'])
    seen.add('c')
    expect(seen.has('a')).toBe(false)
    expect(seen.has('c')).toBe(true)
  })
  it('restores from a durable snapshot, keeping the newest', () => {
    const seen = SeenIds.from(['a', 'b', 'c'], 2)
    expect(seen.has('a')).toBe(false)
    expect(seen.has('b')).toBe(true)
    expect(seen.has('c')).toBe(true)
  })
})

describe('backoff and rate limiting', () => {
  it('backs off exponentially up to the cap', () => {
    expect(nextBackoffMs(0)).toBe(1000)
    expect(nextBackoffMs(3)).toBe(8000)
    expect(nextBackoffMs(20)).toBe(30000)
  })
  it('reserves send slots with interval plus jitter', () => {
    let now = 1000
    const limiter = new RateLimiter(3000, 1000, () => now, () => 0.5)
    expect(limiter.reserve()).toBe(0)
    expect(limiter.reserve()).toBe(3500)
    // The second reserve pushed the next allowed slot to 1000+3500+3500=8000.
    now = 8000
    expect(limiter.reserve()).toBe(0)
  })
})
