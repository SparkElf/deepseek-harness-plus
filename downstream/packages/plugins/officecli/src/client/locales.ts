/**
 * Settings copy for the Office HTML data-report section.
 *
 * One English object is the key set and each other locale is a complete record
 * over it, so a missing translation fails to compile rather than falling back at
 * runtime. The reader-facing name says what the feature is for: an HTML visual
 * report attached to data answers, not the skill's internal name.
 *
 * @module @sparkelf/dsh-officecli/client/locales
 */

/** English copy for the Office data-report settings section. */
export const en = {
  /** Settings navigation entry. */
  nav: 'Office reports',
  /** Visible heading of the section. */
  title: 'HTML data dashboard reports',
  /** Accessible name of the toggle; the visible label beside it. */
  toggleLabel: 'Enable HTML dashboard reports by default',
  /** What the toggle changes, in one paragraph under the control. */
  toggleHint: 'On: data-analysis answers automatically attach a single-file HTML visual report (bento layout, interactive charts, attribution evidence, detail sparklines, risks and method limits) alongside the in-chat answer. Off (default): the reply ends with a short question offering the report, and it is generated only after you agree.',
  /** Shown while the stored preference is being read. */
  loading: 'Loading…',
  /** Shown when the Host route cannot answer at all. */
  unavailable: 'The Office report preference is unavailable: the Host route did not answer.',
  /** Shown while a write is in flight. */
  saving: 'Saving…',
  /** Shown after a successful write. */
  saved: 'Saved. Newly assembled session prompts use this choice immediately.',
  /** Shown after a failed write; {reason} carries the Host message. */
  saveFailed: 'Save failed: {reason}',
} as const

/** One copy key. */
export type SettingsOfficecliKey = keyof typeof en

/** Chinese copy, complete over the English key set. */
export const zh: Record<SettingsOfficecliKey, string> = {
  nav: 'Office 报告',
  title: 'HTML 数据看板汇报',
  toggleLabel: '默认启用 HTML 数据看板汇报',
  toggleHint: '开启后：数据类任务在会话内汇报之外，自动附加单文件 HTML 图文报告（bento 排版、交互图表、归因证据、明细走势、风险与方法局限）。关闭时（默认）：仅在回答末尾询问是否需要，经你同意后才生成。',
  loading: '加载中…',
  unavailable: '无法读取 Office 报告偏好：Host 路由未响应。',
  saving: '保存中…',
  saved: '已保存。新组装的会话提示词立即按此选择生效。',
  saveFailed: '保存失败：{reason}',
}
