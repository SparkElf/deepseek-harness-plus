/**
 * The Mobile Bridge connector account as the official connector account registry shows it. The plugin owns the
 * outbound E2EE relay tunnel; this source maps the tunnel state to the registry's display and routes the page's
 * connect / disconnect operations to the same actions the settings section uses, so the Plugins and Connectors
 * pages drive the bridge without a second transport.
 */
import { randomBytes } from 'node:crypto'
import type {
  ConnectorAccountButton, ConnectorAccountCopy, ConnectorAccountDisplay, ConnectorAccountSource,
  ConnectorAccountView, ConnectorOperationId, ConnectorOperationResult,
} from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type { LocalizedText } from '@deepseek-ai/dsh-package-manifest'

/** The page operations: dial the relay tunnel, or close it and stop reconnecting. */
export type MobileBridgeAccountKind = 'connect' | 'disconnect'

/** The phase of a connect operation that has not finished. */
export type MobileBridgeAccountPhase = 'dialing'

/** Why a connect operation failed: the tunnel is down and no attempt is pending. */
export type MobileBridgeAccountFailure = 'tunnel-down'

/** The tunnel state the source last published. */
export interface MobileBridgeAccountState {
  /** Whether the relay WebSocket is open. */
  readonly connected: boolean
  /** Whether a connection attempt or an automatic retry is pending while the tunnel is down. */
  readonly connecting: boolean
  /** The relay base address the tunnel dials. */
  readonly serverUrl: string
  /** How many phones are paired with this desktop identity. */
  readonly deviceCount: number
  /** How many paired phones are online right now. */
  readonly onlineCount: number
}

/** The complete account view: the tunnel state, a running operation, and the latest finished operation. */
export type MobileBridgeAccountView = ConnectorAccountView<MobileBridgeAccountState, MobileBridgeAccountKind, MobileBridgeAccountPhase, MobileBridgeAccountFailure>

/** The tunnel reads and actions the plugin passes to the account source. */
export interface MobileBridgeAccountOptions {
  /** Read the current tunnel state; the plugin's status projection is the one authority. */
  read: () => MobileBridgeAccountState
  /** Subscribe to the plugin's status publications; the returned disposer stops the calls. */
  subscribe: (listener: () => void) => () => void
  /** Start a connection attempt without changing the reconnect policy. */
  connect: () => void
  /** Close the tunnel and stop reconnecting. */
  disconnect: () => void
}

/** The registry's operation id is a branded string whose brand is type-only, so the random id constructs it directly. */
function operationId(id: string): ConnectorOperationId {
  return id as ConnectorOperationId
}

/**
 * Reads the relay tunnel state through the plugin's callbacks and runs the page's operations. One instance owns
 * the operation lifecycle for the plugin's lifetime; a connect operation settles from the status publications the
 * plugin emits while the tunnel dials, connects, or gives up.
 */
export class MobileBridgeAccount implements ConnectorAccountSource<MobileBridgeAccountView> {
  private active: { readonly id: ConnectorOperationId; readonly kind: 'connect'; readonly phase: MobileBridgeAccountPhase } | undefined
  private finished: ConnectorOperationResult<MobileBridgeAccountKind, MobileBridgeAccountFailure> | undefined
  private readonly listeners = new Set<() => void>()
  private unsubscribe: (() => void) | undefined

  /** @param options - the tunnel reads, status subscription, and connect/disconnect actions. */
  constructor(private readonly options: MobileBridgeAccountOptions) {}

  /** @returns the last published tunnel state with a running operation and the latest finished operation. */
  snapshot(): MobileBridgeAccountView {
    return {
      account: this.options.read(),
      ...this.active === undefined ? {} : {
        operation: { id: this.active.id, kind: this.active.kind, phase: this.active.phase, cancellable: true },
      },
      ...this.finished === undefined ? {} : { result: this.finished },
    }
  }

  /**
   * @param listener - called after each published change.
   * @returns a disposer that stops the calls and, for the last listener, the tunnel subscription.
   */
  observe(listener: () => void): () => void {
    this.listeners.add(listener)
    this.unsubscribe ??= this.options.subscribe(() => {
      this.settle()
      this.notify()
    })
    return () => {
      this.listeners.delete(listener)
      if (this.listeners.size === 0) {
        this.unsubscribe?.()
        this.unsubscribe = undefined
      }
    }
  }

  /** The view reads the live tunnel on every snapshot, so a check has nothing to start. */
  refresh(): void {}

  /**
   * Start one page operation.
   * @param kind - connect dials the relay and settles when the tunnel opens or gives up; disconnect closes the
   *   tunnel and stops reconnecting at once.
   * @returns the operation identity.
   * @throws when another operation is still running.
   */
  start(kind: MobileBridgeAccountKind): ConnectorOperationId {
    if (this.active !== undefined) throw new Error('mobile-bridge: an operation is already running')
    const id = operationId(randomBytes(16).toString('base64url'))
    if (kind === 'disconnect') {
      this.options.disconnect()
      this.finished = { id, kind, outcome: 'succeeded' }
      this.notify()
      return id
    }
    this.finished = undefined
    if (this.options.read().connected) {
      this.finished = { id, kind, outcome: 'succeeded' }
      this.notify()
      return id
    }
    this.active = { id, kind, phase: 'dialing' }
    this.options.connect()
    this.settle()
    this.notify()
    return id
  }

  /**
   * Cancel the named connect operation: close the tunnel the attempt may have opened and stop reconnecting.
   * @param id - the operation to cancel; a finished one is ignored.
   */
  async cancel(id: ConnectorOperationId): Promise<void> {
    if (this.active?.id !== id) return
    this.options.disconnect()
    this.active = undefined
    this.finished = { id, kind: 'connect', outcome: 'cancelled' }
    this.notify()
  }

  /** Drop the tunnel subscription and the listeners; the plugin's disposal calls this. */
  dispose(): void {
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.listeners.clear()
    this.active = undefined
  }

  /** Settle a running connect operation from the tunnel state the plugin just published. */
  private settle(): void {
    if (this.active === undefined) return
    const state = this.options.read()
    if (state.connected) {
      this.finished = { id: this.active.id, kind: 'connect', outcome: 'succeeded' }
      this.active = undefined
    } else if (!state.connecting) {
      this.finished = { id: this.active.id, kind: 'connect', outcome: 'failed', failure: 'tunnel-down' }
      this.active = undefined
    }
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}

const CONNECT = { kind: 'start', operation: 'connect' } as const
const DISCONNECT = { kind: 'start', operation: 'disconnect' } as const
const CANCEL: ConnectorAccountButton = { label: text('Cancel', '取消'), command: { kind: 'cancel' }, variant: 'ghost' }

function text(en: string, zh: string): LocalizedText {
  return { en, zh }
}

/** The paired-device note: how many phones are paired and how many of them are online. */
function deviceNote(state: MobileBridgeAccountState): LocalizedText {
  if (state.deviceCount === 0) return text('No paired phones yet', '还没有配对的手机')
  return text(
    `${state.deviceCount} paired phone${state.deviceCount === 1 ? '' : 's'}, ${state.onlineCount} online`,
    `已配对手机 ${state.deviceCount} 台，在线 ${state.onlineCount} 台`,
  )
}

/**
 * Map the account view to the section display: a running connect shows Cancel, a connected tunnel shows
 * Disconnect with the relay and paired-device notes, a pending automatic retry shows Stop reconnecting, a
 * failed attempt shows the recovery guidance, and a closed tunnel shows Connect.
 * @param view - the account view.
 * @returns the section display.
 */
export function present(view: MobileBridgeAccountView): ConnectorAccountDisplay {
  const state = view.account
  if (view.operation !== undefined) {
    return {
      phase: 'connecting', status: text('Connecting to the relay', '正在连接中继'),
      badge: text('Connecting', '连接中'),
      buttons: [CANCEL], notes: [],
    }
  }
  if (state.connected) {
    const disconnect = text('Disconnect', '断开')
    return {
      phase: 'connected', status: text('Connected', '已连接'), badge: text('Connected', '已连接'),
      buttons: [{
        label: disconnect, command: DISCONNECT,
        confirm: {
          title: text('Disconnect Mobile Bridge?', '断开移动桥接？'),
          body: text('Paired phones stop reaching this Harness until the tunnel connects again.', '断开后，已配对的手机将无法访问本机 Harness，直到隧道重新连接。'),
          label: disconnect,
        },
      }],
      notes: [
        { text: text(`Relay: ${state.serverUrl}`, `中继：${state.serverUrl}`) },
        { text: deviceNote(state) },
      ],
    }
  }
  if (view.result?.outcome === 'failed') {
    return {
      phase: 'disconnected', status: text('Connection failed', '连接失败'), badge: text('Disconnected', '未连接'),
      failure: { text: text('The relay did not accept the connection. Check the server address in the bridge settings, then connect again.', '中继未接受连接。请在桥接设置中检查服务器地址后重新连接。') },
      buttons: [{ label: text('Connect again', '重新连接'), command: CONNECT, variant: 'primary' }],
      connect: CONNECT, notes: [],
    }
  }
  if (state.connecting) {
    return {
      phase: 'connecting', status: text('Reconnecting', '正在重连'), badge: text('Connecting', '连接中'),
      buttons: [{ label: text('Stop reconnecting', '停止重连'), command: DISCONNECT }],
      notes: [],
    }
  }
  return {
    phase: 'disconnected', status: text('Not connected', '未连接'), badge: text('Disconnected', '未连接'),
    detail: text('Connect the relay so paired phones can reach this Harness.', '连接中继后，已配对的手机即可访问本机 Harness。'),
    buttons: [{ label: text('Connect', '连接'), command: CONNECT, variant: 'primary' }],
    connect: CONNECT, notes: [],
  }
}

/** The section's fixed text naming the Mobile Bridge connector. */
export const COPY: ConnectorAccountCopy = {
  title: text('Mobile Bridge', '移动桥接'),
  hint: text('Phones reach this Harness through an end-to-end encrypted relay that only forwards ciphertext.', '手机通过端到端加密中继访问本机 Harness，中继只转发密文。'),
  activation: {
    title: text('Connect Mobile Bridge', '连接移动桥接'),
    body: text('Connect the relay so paired phones can open this Harness.', '连接中继后，已配对的手机即可打开本机 Harness。'),
    connect: text('Connect', '连接'),
  },
}

/** The success notices the page reports for connect and disconnect. */
export const NOTICES = {
  connected: text('Mobile Bridge connected', '移动桥接已连接'),
  disconnected: text('Mobile Bridge disconnected', '移动桥接已断开'),
} as const
