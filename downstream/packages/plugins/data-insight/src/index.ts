/**
 * Data insight analysis skill carrier.
 *
 * The skill ships with this plugin so the analysis methodology travels with the
 * package rather than the deployment profile: personal editions mount it alone,
 * managed editions mount it beside `@sparkelf/dsh-dataops-managed`, whose
 * `dataops-query` skill becomes its data-fetch execution layer.
 *
 * The plugin owns two registrations: the bundled skill provider, and an optional
 * system-prompt section that tells the model which deployment form it is in. The
 * section is re-derived whenever the skill catalog changes, so mounting or
 * unmounting the managed integration flips the hint without a restart.
 *
 * @module @sparkelf/dsh-data-insight
 */

import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'

export const name = 'data-insight'
export const inject = ['skills']

/** The skill this plugin contributes: hypothesis-driven analysis over queried or user-provided data. */
const SKILL_NAME = 'data-insight-analysis'
/** Location of the skill document inside the published package. */
const SKILL_FILE = new URL('../skills/data-insight-analysis/SKILL.md', import.meta.url)
/** Skill directory, which the skill loads its relative `references/` files against. */
const SKILL_ROOT = fileURLToPath(new URL('../skills/data-insight-analysis/', import.meta.url))

/**
 * Describe the skill to the catalog without reading it.
 *
 * The description repeats what the skill file declares, because a catalog listing
 * must answer whether the skill applies before its content is loaded.
 */
const SKILL = {
  name: SKILL_NAME,
  description: '当用户需要基于数据进行深度分析、归因诊断、异常排查、趋势研判或提炼业务洞察时触发（如“为什么跌了”、“分析一下异常”、“帮我看看有什么问题”）。先判取数形态：团队/受管部署的平台数据一律委托 dataops-query 多轮取数验证假设；个人版（无问数）仅分析用户提供/上传的数据并明确提示问数不可用。不触发：单纯查数、取数、拉表、出报表、问数（那是 dataops-query 技能）。',
  summary: '数据深度分析、归因诊断与业务洞察',
  invocation: { modelInvocable: true, userInvocable: true },
  provider: SKILL_NAME,
  source: 'bundled',
  resourceBase: { kind: 'directory', path: SKILL_ROOT },
  rank: BUNDLED_SKILL_RANK,
  locator: SKILL_FILE,
  // The skill center reads a provider skill's body and file tree from this absolute
  // path; without it a Host whose skill center lacks the composed-content fallback
  // cannot open the detail panel.
  path: fileURLToPath(SKILL_FILE),
} as const

/** Serve the skill to the catalog. */
const skillProvider = {
  name: SKILL_NAME,
  list: () => Promise.resolve([SKILL]),
  async get() {
    return { ...SKILL, content: await readFile(SKILL_FILE, 'utf8') }
  },
}

/** The query skill whose presence decides the analysis form. */
const QUERY_SKILL_NAME = 'dataops-query'

/** Prompt section identity; the order places the hint after the memory and report sections. */
const FORM_SECTION_NAME = 'data-insight:form'
const FORM_SECTION_ORDER = 5200

/**
 * The form hint for one deployment shape.
 *
 * The skill body carries the same routing table; the section restates the decided
 * form so the model does not have to re-derive it from the tool surface each turn.
 */
function formText(queryPresent: boolean): string {
  return queryPresent
    ? '数据分析形态：团队/受管部署，dataops-query 问数技能在场。data-insight-analysis 需要平台业务数据时委托 dataops-query 取数，遵守其问数边界与选表策略；单纯查数/拉表/出报表仍仅用 dataops-query。'
    : '数据分析形态：个人版部署，未挂载 DataOps 问数（dataops-query 不可用）。data-insight-analysis 仅分析用户提供/上传的数据（CSV/Excel/粘贴文本）；用户需要平台数据时明确告知问数不可用并请其提供数据，严禁尝试调用问数工具或以外部搜索替代取数。'
}

/** Prompt assembly registry, as far as this plugin uses it. */
interface PromptRegistry {
  section: (section: { name: string; order: number; text: string }) => () => void
}

/** The scoped context one `ctx.inject` callback receives. */
interface FormScopedContext {
  /** Effect lifecycle owned by the inject fiber. */
  readonly effect: (run: () => () => void, label?: string) => void
  /** Present in the systemPrompt inject callback. */
  readonly systemPrompt?: PromptRegistry
}

/**
 * Whether the managed query skill is currently in the catalog.
 *
 * A catalog read failure is treated as absence: the personal-form hint is the
 * safe default, because it never directs the model at a tool that may not exist.
 */
async function queryPresent(ctx: Context): Promise<boolean> {
  try {
    const skills = await ctx.skills.list()
    return skills.some(skill => skill.name === QUERY_SKILL_NAME)
  } catch {
    return false
  }
}

/**
 * Register the skill and, when the Host offers prompt assembly, the form hint.
 *
 * The hint sync is serialized: catalog changes can arrive while a previous read
 * is still in flight, and the last observed form must win without leaking a
 * section registration per event.
 * @param ctx - DSH Host context with the skill registry and optional prompt assembly.
 */
export function apply(ctx: Context): void {
  ctx.skills.registerProvider(() => skillProvider)

  // An older Host without prompt assembly still gets the skill; the routing table
  // in the skill body is the fallback the model reads there.
  ctx.inject(['systemPrompt'], (scoped: FormScopedContext) => {
    const registry = scoped.systemPrompt
    if (registry === undefined) return
    // The inject fiber can deactivate while a catalog read is in flight: a boot
    // reload (for example a market hot-mount) tears it down before the async
    // continuation resumes. Registering a section on the dead fiber throws
    // INACTIVE_EFFECT, which escapes `void sync()` as a fatal unhandled rejection.
    // The lifetime signal lets every continuation detect teardown and abandon
    // silently; a remounted fiber runs its own sync with fresh state.
    const lifetime = new AbortController()
    let disposeSection: (() => void) | undefined
    let currentForm: boolean | undefined
    let reading = false
    let pending = false
    const sync = async (): Promise<void> => {
      if (lifetime.signal.aborted) return
      if (reading) { pending = true; return }
      reading = true
      try {
        do {
          pending = false
          const present = await queryPresent(ctx)
          if (lifetime.signal.aborted) return
          if (present !== currentForm) {
            currentForm = present
            disposeSection?.()
            disposeSection = registry.section({
              name: FORM_SECTION_NAME,
              order: FORM_SECTION_ORDER,
              text: formText(present),
            })
          }
        } while (pending)
      } finally {
        reading = false
      }
    }
    void sync()
    const offChange = ctx.on('skills/change', () => { void sync() })
    scoped.effect(() => () => {
      lifetime.abort()
      offChange()
      disposeSection?.()
      disposeSection = undefined
      currentForm = undefined
    }, 'data-insight: form prompt section')
  })
}
