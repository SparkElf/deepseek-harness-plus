/**
 * The model-facing prompt section carrying the HTML data-report preference.
 *
 * One section, two texts: the OFF text tells the model to close data-analysis
 * answers with an offer, the ON text tells it to attach the report without
 * asking. The Host re-registers the section when the preference changes, so a
 * session assembled after the write sees the new behavior.
 *
 * @module @sparkelf/dsh-officecli/report-prompt
 */

/** Section name the Host registers and disposes. */
export const REPORT_PROMPT_SECTION_NAME = 'officecli:data-report'

/** Assembly order: after the knowledge-base memory section (5000). */
export const REPORT_PROMPT_SECTION_ORDER = 5100

/**
 * Build the section text for one preference state.
 * @param enabled - whether HTML reports attach by default.
 * @returns the model-facing instruction paragraph.
 */
export function reportPromptText(enabled: boolean): string {
  const setting = 'The user setting "默认启用 HTML 数据看板汇报" (Settings → Office 报告) is '
  if (enabled) {
    return setting + 'ON. For data-analysis answers (metrics, charts, comparisons, numeric research), '
      + 'also generate a single-file HTML visual report with the data-dashboard skill and deliver its file path '
      + 'alongside the in-chat answer, without asking first. The HTML report supplements the in-chat answer; '
      + 'it never replaces it.'
  }
  return setting + 'OFF (default). After completing a data-analysis answer (metrics, charts, comparisons, numeric research), '
    + 'end the reply with one short question asking whether the user also wants a single-file HTML visual report. '
    + 'Generate that report with the data-dashboard skill only after the user agrees; never produce it unasked. '
    + 'Pure document, coding, or chat tasks carry no such question.'
}
