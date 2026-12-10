/**
 * 任务中心面板的失败文案。
 *
 * 401/403 表示工作区凭证被拒（DataOps 会话过期或 per-tab 路由令牌失效），不是网络故障：
 * 读者需要的是「重新登录」而不是网关的英文内部文案。文案与群聊侧 credentialRejected 同句，
 * 两个面板对同一种拒绝给出同一种指引。
 *
 * @module @sparkelf/dsh-task-bus/client/failure-copy
 */

/** 面板文案的 locale 命名空间。 */
export const PANEL_NS = 'task-bus.panel'

/** 面板失败文案字典键。 */
export type PanelCopyKey = keyof typeof PANEL_COPY.zh

/** 凭证被拒的双语文案。 */
export const PANEL_COPY = {
  zh: {
    credentialRejected: '工作区凭证被拒绝。请重新登录 DataOps 后重试。',
  },
  en: {
    credentialRejected: 'The workspace credential was refused. Sign in to DataOps again, then retry.',
  },
} as const

/**
 * 判定一个 HTTP 状态是否属于凭证被拒。
 *
 * @param status - 响应状态码。
 * @returns 401/403 为 true；其余状态走各自的错误文案。
 */
export const isCredentialStatus = (status: number): boolean => status === 401 || status === 403

/**
 * 取凭证被拒的本地化文案。
 *
 * @param translate - apply 注册 locale 后就位的翻译器；未就位时回退中文，保证任何挂载时序都有可读指引。
 * @returns 可直接渲染的错误文案。
 */
export const credentialFailureMessage = (
  translate: ((key: PanelCopyKey) => string) | null,
): string => translate?.('credentialRejected') ?? PANEL_COPY.zh.credentialRejected
