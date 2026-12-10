/**
 * DolphinScheduler operations skill carrier.
 *
 * One bundled skill travels with this package: version-probed DolphinScheduler
 * REST operations (3.3.0 primary, 2.x/3.2 fallback) with token-auth handling,
 * per-action user approval for production mutations, and curl templates that
 * were executed against a live 3.3.0 standalone server.
 *
 * The plugin owns only the skill registration. The skill's references resolve
 * relative to its own directory through `resourceBase`, and `path` lets the
 * skill center open the detail panel from the published package. The package
 * adds no Host tool surface: every API call is a curl template the agent runs
 * through its existing shell tool.
 *
 * @module @sparkelf/dsh-dolphinscheduler
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'

export const name = 'dolphinscheduler-ops'
export const inject = ['skills']

/** The catalog entry for the bundled skill, resolved against the published package. */
function skillEntry() {
  const locator = new URL('../skills/dolphinscheduler-ops/SKILL.md', import.meta.url)
  return {
    name: 'dolphinscheduler-ops',
    description: SKILL_DESCRIPTION,
    summary: SKILL_SUMMARY,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'dolphinscheduler-ops',
    source: 'bundled',
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL('../skills/dolphinscheduler-ops/', import.meta.url)) },
    rank: BUNDLED_SKILL_RANK,
    locator,
    // The skill center reads a provider skill's body and file tree from this absolute
    // path; without it a Host whose skill center lacks the composed-content fallback
    // cannot open the detail panel.
    path: fileURLToPath(locator),
  } as const
}

/**
 * Catalog trigger text; repeats the SKILL.md frontmatter description.
 * `tests/skill.test.ts` asserts the two stay in agreement.
 */
const SKILL_DESCRIPTION = 'DolphinScheduler 运维技能：版本探测先行，按版本路由 REST API 模板（3.3.0 主路径 workflow-*，2.x/3.2 回退 process-*），覆盖项目、工作流定义、上线下线、cron 定时、手动运行、实例查询、任务日志、补数、重跑、停止与删除清理。'
  + '触发：用户提到 DolphinScheduler / DS 调度平台、工作流上线下线、定时调度、实例重跑/停止、补数（backfill/complement）、任务日志排查，或给出 DS 地址与 token 要求查询/操作。'
  + '安全铁律：生产环境启动/停止/重跑/删除/补数必须逐次用户批准；token 凭据只放 gitignored 文件，禁打印禁截图。'
  + 'Use when the user asks to query or operate an Apache DolphinScheduler cluster (projects, workflow definitions, schedules, workflow instances, task logs, complement/backfill) through its REST API. Do NOT trigger for other schedulers (Airflow, Azkaban, XXL-JOB) unless the user names DolphinScheduler.'

/** One-line Chinese card introduction; repeats the SKILL.md frontmatter summary. */
const SKILL_SUMMARY = 'DolphinScheduler 运维：版本探测 + REST 模板 + 逐次审批（3.3.0 实机验证）'

/**
 * Register the skill as a bundled provider.
 * @param ctx - DSH Host context with the skill registry.
 */
export function apply(ctx: Context): void {
  const entry = skillEntry()
  ctx.skills.registerProvider(() => ({
    name: 'dolphinscheduler-ops',
    list: () => Promise.resolve([entry]),
    async get() {
      return { ...entry, content: await readFile(entry.locator, 'utf8') }
    },
  }))
}