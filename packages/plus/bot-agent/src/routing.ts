/**
 * Task→bot routing: match a delegation's task text against each bot's
 * retrievalSummary and pick the best-covering bot preset.
 *
 * The business rule lives here, not in the delegation tool: `dsh-tool-subagent`
 * offers the task text through the `subagent/preset-proposal` waterfall, and this
 * package's host half answers with a bot id. Matching is token coverage — the
 * fraction of a summary's tokens that appear in the task — over ASCII words and
 * CJK character bigrams, so Chinese summaries match without a segmenter.
 * @module @sparkelf/dsh-bot-agent/routing
 */

/** A bot offered for routing: its identity and configurable scenario summary. */
export interface RoutableBot {
  /** The bot id, which is also its agent preset id. */
  id: string
  /** The configurable scenario/capability summary matched against the task. */
  retrievalSummary: string
}

/** CJK ideograph runs tokenized into sliding bigrams (main block, ext A, compatibility). */
const CJK_RUN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/g

/**
 * Tokenize text for coverage matching: lowercase ASCII words plus CJK character
 * bigrams. Bigrams approximate Chinese word boundaries without a segmenter; a
 * one-character CJK run yields no bigram and contributes nothing.
 * @param text - the task or summary text.
 * @returns the distinct match tokens.
 */
export function matchTokens(text: string): Set<string> {
  const tokens = new Set<string>()
  const lower = text.toLowerCase()
  for (const word of lower.match(/[a-z0-9]+/g) ?? []) tokens.add(word)
  for (const run of lower.match(CJK_RUN) ?? []) {
    for (let i = 0; i + 1 < run.length; i += 1) tokens.add(run.slice(i, i + 2))
  }
  return tokens
}

/**
 * Pick the bot whose retrievalSummary best covers the task text. Coverage is the
 * fraction of the summary's tokens present in the task; a bot is eligible only
 * when its coverage reaches `minCoverage`. The highest-coverage eligible bot wins;
 * ties keep the caller's order. A bot with an empty summary is never eligible.
 * @param bots - candidate bots, in the caller's preference order.
 * @param taskText - the delegation's task text (description and prompt).
 * @param minCoverage - the minimum coverage in [0,1] a bot must reach.
 * @returns the selected bot id, or undefined when no bot reaches the threshold.
 */
export function matchBotPreset(
  bots: readonly RoutableBot[],
  taskText: string,
  minCoverage: number,
): string | undefined {
  const taskTokens = matchTokens(taskText)
  let best: { id: string; coverage: number } | undefined
  for (const bot of bots) {
    const summaryTokens = matchTokens(bot.retrievalSummary)
    if (summaryTokens.size === 0) continue
    let hit = 0
    for (const token of summaryTokens) if (taskTokens.has(token)) hit += 1
    const coverage = hit / summaryTokens.size
    if (coverage >= minCoverage && (best === undefined || coverage > best.coverage)) {
      best = { id: bot.id, coverage }
    }
  }
  return best?.id
}
