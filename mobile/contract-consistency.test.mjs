// 三端壳桥契约一致性测试（零依赖，node --test mobile/contract-consistency.test.mjs）。
// 契约单源 = mobile/bridge-contract（M1 工所有，@sparkelf/dsh-mobile-shell-contract）。
// 本测试断言：①三端 wire 常量镜像互比且等于 M1 定稿（2026-12-10 消息定稿：protocolVersion=1、
// 点号式 method、错误码闭集、push kind 定稿名 approval-needed/turn-done/turn-failed）；
// ②三端页面适配层同面（protocolVersion/request/on + id=0 握手）；
// ③契约包落地后（M1 PR 合入）追加包源码/schema 比对——包缺失时该节以诊断说明放行，
// lead 集成顺序 M1 先行，合入后本测试自动升级为全包比对。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const mobileDir = path.dirname(fileURLToPath(import.meta.url))

// M1 定稿 wire 常量（feat-mobile-p0-protocol 2026-12-10 对齐消息；契约包合入后以包为准复核）。
const METHODS = ['app.getInfo', 'push.register', 'cert.available', 'cert.signChallenge', 'cert.login', 'biometric.status', 'biometric.unlock']
const ERROR_CODES = ['unsupported', 'invalid-params', 'denied', 'internal']
const PUSH_KINDS = ['approval-needed', 'turn-done', 'turn-failed']
const EVENT_PUSH = 'push.event'
const EVENT_NETWORK = 'network.state'
const NETWORK_TYPES = ['wifi', 'cellular', 'offline']
const PROTOCOL_VERSION = 1

const contractFiles = {
  android: path.join(mobileDir, 'android/app/src/main/java/com/deepseek/dshplus/shell/BridgeContract.kt'),
  ios: path.join(mobileDir, 'ios/DshShell/BridgeContract.swift'),
  harmony: path.join(mobileDir, 'harmony/entry/src/main/ets/bridge/BridgeContract.ets'),
}

// 平台传输通道名是平台细节，不属于 wire 合同，跨端比对时排除。
const channelNames = new Set(['dsh_native', 'dshNative', 'dshNativePort'])

function quotedStrings(source) {
  // 先剥离注释，避免注释里的引号文本（如 'protocol-mismatch' 本地判定说明）混入 wire 常量集。
  const code = source.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/[^\n]*/gu, '')
  return new Set([...code.matchAll(/["']([^"'\n]+)["']/gu)].map((m) => m[1]))
}

function protocolVersionOf(source) {
  const match = source.match(/PROTOCOL_VERSION[^=\d]*=\s*(\d+)/u) ?? source.match(/protocolVersion\s*=\s*(\d+)/u)
  assert.ok(match, 'protocol version constant not found')
  return Number(match[1])
}

for (const [platform, file] of Object.entries(contractFiles)) {
  test(`${platform} wire constants match the finalized contract`, () => {
    const source = readFileSync(file, 'utf8')
    const strings = quotedStrings(source)
    for (const expected of [...METHODS, ...ERROR_CODES, ...PUSH_KINDS, EVENT_PUSH, EVENT_NETWORK, ...NETWORK_TYPES]) {
      assert.ok(strings.has(expected), `${platform} missing wire constant ${expected}`)
    }
    const wireStrings = new Set([...strings].filter((s) => !channelNames.has(s)))
    const expectedSet = new Set([...METHODS, ...ERROR_CODES, ...PUSH_KINDS, EVENT_PUSH, EVENT_NETWORK, ...NETWORK_TYPES])
    assert.deepEqual(wireStrings, expectedSet, `${platform} has unexpected/missing wire strings`)
    assert.equal(protocolVersionOf(source), PROTOCOL_VERSION, `${platform} protocol version mismatch`)
  })
}

const adapterFiles = {
  android: path.join(mobileDir, 'android/app/src/main/assets/bridge-ext/page.js'),
  ios: path.join(mobileDir, 'ios/DshShell/bridge.js'),
  harmony: path.join(mobileDir, 'harmony/entry/src/main/ets/bridge/bridgeJs.ets'),
}

for (const [platform, file] of Object.entries(adapterFiles)) {
  test(`${platform} page adapter exposes the DshNativeBridge surface with handshake`, () => {
    const source = readFileSync(file, 'utf8')
    assert.match(source, /protocolVersion:\s*PROTOCOL_VERSION/u, `${platform} adapter protocolVersion`)
    assert.match(source, /request:\s*function/u, `${platform} adapter request`)
    assert.match(source, /on:\s*function/u, `${platform} adapter on`)
    assert.match(source, /PROTOCOL_VERSION\s*=\s*1/u, `${platform} adapter version pin`)
    assert.match(source, /id:\s*0,\s*method:\s*"app\.getInfo"/u, `${platform} handshake request`)
    assert.match(source, /bridgeProtocolVersion\s*===\s*PROTOCOL_VERSION/u, `${platform} handshake version check`)
    assert.match(source, /msg\.error\.code/u, `${platform} error shape {code,message}`)
  })
}

test('android native port lives in the extension background (Gecko content-script restriction)', () => {
  const extDir = path.join(mobileDir, 'android/app/src/main/assets/bridge-ext')
  const manifest = JSON.parse(readFileSync(path.join(extDir, 'manifest.json'), 'utf8'))
  assert.ok(manifest.background?.scripts?.includes('background.js'), 'manifest must declare background.js')
  const content = readFileSync(path.join(extDir, 'content.js'), 'utf8')
  assert.ok(!content.includes('connectNative'), 'content script must not call connectNative (Gecko denies it)')
  const background = readFileSync(path.join(extDir, 'background.js'), 'utf8')
  assert.match(background, /connectNative\("dsh_native"\)/u, 'background owns the native port')
})

test('push.event payload is the closed {kind} set in every dispatcher', () => {
  const dispatchers = {
    android: path.join(mobileDir, 'android/app/src/main/java/com/deepseek/dshplus/shell/BridgeDispatcher.kt'),
    ios: path.join(mobileDir, 'ios/DshShell/BridgeDispatcher.swift'),
    harmony: path.join(mobileDir, 'harmony/entry/src/main/ets/bridge/BridgeDispatcher.ets'),
  }
  for (const [platform, file] of Object.entries(dispatchers)) {
    const source = readFileSync(file, 'utf8')
    // 分发器构造 payload 时只放 kind 单字段（闭集），不透传 provider 额外字段。
    assert.match(source, /["']kind["']\s*[:,]\s*kind/u, `${platform} payload kind-only construction`)
    assert.match(source, /pushEventMessage/u, `${platform} pushEventMessage gate`)
  }
})

test('contract package cross-check (activates when mobile/bridge-contract lands)', (t) => {
  const schemaPath = path.join(mobileDir, 'bridge-contract/schema/bridge-contract.schema.json')
  const indexPath = path.join(mobileDir, 'bridge-contract/src/index.ts')
  if (!existsSync(schemaPath) && !existsSync(indexPath)) {
    t.diagnostic('mobile/bridge-contract absent (M1 PR not merged into this branch); cross-shell + finalized-expectation assertions above are the active gate. Re-run after M1 merge for full package comparison.')
    return
  }
  if (existsSync(schemaPath)) {
    const schema = JSON.parse(readFileSync(schemaPath, 'utf8'))
    const defs = schema.$defs ?? schema.definitions ?? {}
    const pushHint = defs.PushHint
    assert.ok(pushHint, 'schema $defs.PushHint missing')
    assert.equal(pushHint.additionalProperties, false, 'PushHint must be a closed object')
    const kindEnum = pushHint.properties?.kind?.enum
    assert.deepEqual([...kindEnum].sort(), [...PUSH_KINDS].sort(), 'schema push kinds drifted from shells')
    const registration = defs.PushRegistration
    assert.ok(registration, 'schema $defs.PushRegistration missing')
    assert.equal(registration.additionalProperties, false, 'PushRegistration must be a closed object')
    const platformEnum = registration.properties?.platform?.enum
    assert.deepEqual([...platformEnum].sort(), ['apns', 'fcm', 'push-kit'], 'schema push platforms drifted')
    // 在 schema 全文中定位 method/error 枚举并与壳比对。
    const schemaText = JSON.stringify(schema)
    for (const method of METHODS) assert.ok(schemaText.includes(method), `schema missing method ${method}`)
    for (const code of ERROR_CODES) assert.ok(schemaText.includes(`"${code}"`), `schema missing error code ${code}`)
  }
  if (existsSync(indexPath)) {
    // 常量可能分布在 src 多模块（index.ts 重导出）——拼接全部 src TS 源码比对。
    const srcDir = path.join(mobileDir, 'bridge-contract/src')
    const source = readdirSync(srcDir).filter((f) => f.endsWith('.ts')).map((f) => readFileSync(path.join(srcDir, f), 'utf8')).join('\n')
    const versionMatch = source.match(/bridgeProtocolVersion\s*=\s*(\d+)/u)
    assert.ok(versionMatch, 'contract package bridgeProtocolVersion constant not found')
    assert.equal(Number(versionMatch[1]), PROTOCOL_VERSION, 'contract package protocol version drifted')
    for (const method of METHODS) assert.ok(source.includes(`'${method}'`) || source.includes(`"${method}"`), `contract package missing method ${method}`)
    for (const kind of PUSH_KINDS) assert.ok(source.includes(`'${kind}'`) || source.includes(`"${kind}"`), `contract package missing push kind ${kind}`)
    for (const code of ERROR_CODES) assert.ok(source.includes(`'${code}'`) || source.includes(`"${code}"`), `contract package missing error code ${code}`)
    assert.ok(source.includes(`'${EVENT_NETWORK}'`) || source.includes(`"${EVENT_NETWORK}"`), 'contract package missing network.state event')
    for (const type of NETWORK_TYPES) assert.ok(source.includes(`'${type}'`) || source.includes(`"${type}"`), `contract package missing network type ${type}`)
  }
})
