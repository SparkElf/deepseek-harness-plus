/**
 * The WeChat connector account as the official connector account registry shows
 * it. The plugin owns the bridge state machine; this source maps that state to
 * the registry's display and routes the page's connect / disconnect operations
 * to the same actions the connect page uses, so the Plugins and Connectors
 * pages drive the bridge without a second transport.
 * @module @sparkelf/dsh-wechat/account
 */
import { randomBytes } from 'node:crypto'
import type {
  ConnectorAccountButton, ConnectorAccountCopy, ConnectorAccountDisplay, ConnectorAccountSource,
  ConnectorAccountView, ConnectorOperationId, ConnectorOperationResult,
} from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** The page operations: start the bridge, or stop it and leave the service killed. */
export type WechatAccountKind = 'connect' | 'disconnect'

/** The phase of a connect operation that has not finished. */
export type WechatAccountPhase = 'dialing'

/** Why a connect operation failed. */
export type WechatAccountFailure = 'version-mismatch' | 'unreachable' | 'login-required' | 'service-error'

/** The bridge state the source last published. */
export interface WechatAccountState {
  /** The bridge state machine phase. */
  phase: 'stopped' | 'connecting' | 'running' | 'version-mismatch' | 'logged-out' | 'failed'
  endpoint: string
  enabled: boolean
  nickname: string
  wxid: string
  wechatVersion: string
  wcfVersion: string
  mode: 'wcf' | 'hook4' | 'wxauto'
  groupCount: number
  /** Untranslated diagnostic detail of the current failure. */
  reason: string
}

/** The complete account view: bridge state, a running operation, and the latest finished operation. */
export type WechatAccountView = ConnectorAccountView<WechatAccountState, WechatAccountKind, WechatAccountPhase, WechatAccountFailure>

/** The bridge reads and actions the plugin passes to the account source. */
export interface WechatAccountOptions {
  read: () => WechatAccountState
  subscribe: (listener: () => void) => () => void
  /** Start the bridge (master switch on + dial). */
  connect: () => void
  /** Stop the bridge and kill the service side. */
  disconnect: () => void
}

/** The registry's operation id is a branded string whose brand is type-only. */
function operationId(id: string): ConnectorOperationId {
  return id as ConnectorOperationId
}

const L = (en: string, zh: string): LocalizedText => ({ en, zh })

/** The section's fixed copy, including the risk disclosure the product decision requires. */
export const COPY: ConnectorAccountCopy = {
  title: L('WeChat', '微信'),
  hint: L(
    'Bridges a pinned WeChat PC client on Windows through WeChatFerry. Use a dedicated sacrificial account: automation violates WeChat terms and can ban the account; upstream WeChatFerry is archived.',
    '通过 WeChatFerry 桥接 Windows 上指定版本的微信 PC 客户端。请仅用专用牺牲账号：自动化违反微信条款，可能封号；上游 WeChatFerry 已归档停更。',
  ),
  activation: {
    title: L('Connect WeChat', '连接微信'),
    body: L(
      'Configure the Windows bridge service endpoint, then connect. Only whitelisted groups that @ the bot reach a DSH session.',
      '先配置 Windows 桥接服务地址，再连接。只有白名单群里 @ 机器人的消息会进入 DSH 会话。',
    ),
    connect: L('Connect', '连接'),
  },
}

/** The success notices each operation reports in the browser that started it. */
export const NOTICES: Record<WechatAccountKind, LocalizedText> = {
  connect: L('WeChat bridge connected', '微信桥接已连接'),
  disconnect: L('WeChat bridge stopped', '微信桥接已停止'),
}

function classifyFailure(state: WechatAccountState): WechatAccountFailure {
  if (state.phase === 'version-mismatch') return 'version-mismatch'
  if (state.phase === 'logged-out') return 'login-required'
  if (state.reason.includes('unreachable') || state.reason.includes('network') || state.reason.includes('timed out')) return 'unreachable'
  return 'service-error'
}

const FAILURE_TEXT: Record<WechatAccountFailure, LocalizedText> = {
  'version-mismatch': L(
    'The WeChat client or WeChatFerry SDK version does not match the pin. Bridging is refused. Restore the pinned WeChat 3.9.12.51 installer, or switch to the wxauto fallback per the runbook.',
    '微信客户端或 WeChatFerry SDK 版本与 pin 不符，已拒绝桥接。请回退安装 pin 版本微信 3.9.12.51，或按手册切换 wxauto 备选。',
  ),
  unreachable: L(
    'The Windows bridge service is unreachable. Check that the service is running, the endpoint matches the Windows host IP, and the firewall allows the WSL subnet.',
    '无法连接 Windows 桥接服务。请确认服务已启动、endpoint 与 Windows 主机 IP 一致、防火墙放行 WSL 子网。',
  ),
  'login-required': L(
    'The sacrificial account is not logged in on the Windows WeChat client. Scan the QR code shown on this page with the sacrificial account phone.',
    '牺牲账号尚未在 Windows 微信客户端登录。请用牺牲账号手机扫描本页显示的二维码。',
  ),
  'service-error': L(
    'The bridge service reported an error. See the diagnostic detail and the service log on Windows.',
    '桥接服务报错。请查看诊断详情与 Windows 侧服务日志。',
  ),
}

/** Map the bridge state to what the Plugins / Connectors page shows. */
export function present(view: WechatAccountView): ConnectorAccountDisplay {
  const state = view.account
  const connectButton: ConnectorAccountButton = {
    label: L('Connect', '连接'),
    command: { kind: 'start', operation: 'connect' },
    variant: 'primary',
  }
  const disconnectButton: ConnectorAccountButton = {
    label: L('Stop bridge', '停止桥接'),
    command: { kind: 'start', operation: 'disconnect' },
    confirm: {
      title: L('Stop the WeChat bridge?', '停止微信桥接？'),
      body: L('Stops polling and sending, and sets the service-side kill switch. Group sessions are kept.', '停止收发消息并置服务侧 kill switch。群会话保留。'),
      label: L('Stop', '停止'),
    },
  }
  const retryButton: ConnectorAccountButton = { label: L('Retry', '重试'), command: { kind: 'start', operation: 'connect' } }
  const notes = []
  if (state.endpoint !== '') notes.push({ text: L(`Endpoint: ${state.endpoint}`, `服务地址：${state.endpoint}`) })
  if (state.wechatVersion !== '') {
    notes.push({ text: L(`WeChat ${state.wechatVersion} · WeChatFerry ${state.wcfVersion} · mode ${state.mode}`, `微信 ${state.wechatVersion} · WeChatFerry ${state.wcfVersion} · 模式 ${state.mode}`) })
  }
  switch (state.phase) {
    case 'running':
      return {
        phase: 'connected',
        status: L(`Connected as ${state.nickname || state.wxid} · ${String(state.groupCount)} whitelisted groups`, `已连接：${state.nickname || state.wxid} · 白名单群 ${String(state.groupCount)} 个`),
        badge: L('Connected', '已连接'),
        buttons: [disconnectButton],
        notes,
      }
    case 'connecting':
      return {
        phase: 'connecting',
        status: L('Connecting to the Windows bridge service…', '正在连接 Windows 桥接服务…'),
        buttons: [{ label: L('Cancel', '取消'), command: { kind: 'cancel' } }],
        notes,
      }
    case 'logged-out':
      return {
        phase: 'disconnected',
        status: L('WeChat is not logged in on Windows — scan the QR code on this page', '微信未在 Windows 登录——请扫描本页二维码'),
        buttons: [retryButton, disconnectButton],
        connect: { kind: 'start', operation: 'connect' },
        notes,
        failure: { text: FAILURE_TEXT['login-required'] },
      }
    case 'version-mismatch':
      return {
        phase: 'unavailable',
        status: L('Version pin mismatch — bridging refused', '版本与 pin 不符——已拒绝桥接'),
        buttons: [disconnectButton],
        notes,
        failure: { text: FAILURE_TEXT['version-mismatch'], ...state.reason === '' ? {} : { details: [state.reason] } },
      }
    case 'failed':
      return {
        phase: 'disconnected',
        status: L('Bridge failed', '桥接失败'),
        buttons: [retryButton, disconnectButton],
        connect: { kind: 'start', operation: 'connect' },
        notes,
        failure: { text: FAILURE_TEXT[classifyFailure(state)], ...state.reason === '' ? {} : { details: [state.reason] } },
      }
    case 'stopped':
    default:
      return {
        phase: 'disconnected',
        status: state.enabled
          ? L('Stopped', '已停止')
          : L('Not enabled — the master switch is off', '未启用——总闸关闭'),
        buttons: state.endpoint === '' ? [] : [connectButton],
        ...state.endpoint === '' ? {} : { connect: { kind: 'start', operation: 'connect' } },
        detail: state.endpoint === ''
          ? L('Configure the Windows bridge service endpoint on this page first.', '请先在本页配置 Windows 桥接服务地址。')
          : undefined,
        notes,
      }
  }
}

/**
 * Reads the bridge state through the plugin's callbacks and runs the page's
 * operations. A connect operation settles from the state publications the
 * plugin emits while the bridge dials, connects, or gives up.
 */
export class WechatAccount implements ConnectorAccountSource<WechatAccountView> {
  private active: { readonly id: ConnectorOperationId; readonly kind: WechatAccountKind; readonly phase: WechatAccountPhase } | undefined
  private finished: ConnectorOperationResult<WechatAccountKind, WechatAccountFailure> | undefined
  private readonly listeners = new Set<() => void>()
  private unsubscribe: (() => void) | undefined

  constructor(private readonly options: WechatAccountOptions) {}

  snapshot(): WechatAccountView {
    return {
      account: this.options.read(),
      ...this.active === undefined ? {} : {
        operation: { id: this.active.id, kind: this.active.kind, phase: this.active.phase, cancellable: true },
      },
      ...this.finished === undefined ? {} : { result: this.finished },
    }
  }

  observe(listener: () => void): () => void {
    this.listeners.add(listener)
    this.unsubscribe ??= this.options.subscribe(() => {
      this.evaluate()
      for (const callback of this.listeners) callback()
    })
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.unsubscribe?.()
        this.unsubscribe = undefined
      }
    }
  }

  refresh(): void {
    this.evaluate()
  }

  start(kind: WechatAccountKind): ConnectorOperationId {
    if (this.active !== undefined) return this.active.id
    const id = operationId(randomBytes(8).toString('hex'))
    this.active = { id, kind, phase: 'dialing' }
    this.finished = undefined
    if (kind === 'connect') this.options.connect()
    else this.options.disconnect()
    this.evaluate()
    for (const callback of this.listeners) callback()
    return id
  }

  async cancel(id: ConnectorOperationId): Promise<void> {
    const active = this.active
    if (active === undefined || active.id !== id) return
    const kind = active.kind
    this.active = undefined
    this.finished = { id, kind, outcome: 'cancelled' }
    if (kind === 'connect') this.options.disconnect()
    for (const callback of this.listeners) callback()
  }

  /** Settle the active operation from the published bridge state. */
  private evaluate(): void {
    if (this.active === undefined) return
    const state = this.options.read()
    const { id, kind } = this.active
    if (kind === 'connect') {
      if (state.phase === 'running') {
        this.active = undefined
        this.finished = { id, kind, outcome: 'succeeded' }
      } else if (state.phase === 'failed' || state.phase === 'version-mismatch' || state.phase === 'logged-out') {
        this.active = undefined
        this.finished = { id, kind, outcome: 'failed', failure: classifyFailure(state) }
      }
      return
    }
    if (state.phase === 'stopped') {
      this.active = undefined
      this.finished = { id, kind, outcome: 'succeeded' }
    }
  }

  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.listeners.clear()
    this.active = undefined
  }
}
