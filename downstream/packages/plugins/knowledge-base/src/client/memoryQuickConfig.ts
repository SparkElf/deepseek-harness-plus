/**
 * The memory page's 「快速配置」 flow: a new conversation that guides the reader
 * through the memory settings.
 *
 * ## Why this goes through a Session
 *
 * Choosing memory settings is a conversation, not a form: the reader may want each
 * option explained before deciding, and the Git remote backup opt-in deserves a
 * plain-language warning about what leaves the machine. So the button does what the
 * workflow plaza's subscription does — create a Session, deliver one guiding prompt,
 * open the Conversation — and the model walks the reader through the choices using
 * the existing `memory.settings` / `memory.save-settings` Host routes.
 *
 * Unlike a subscription there is nothing to verify afterwards: the deliverable IS
 * the conversation. Once the prompt is accepted and the Session opened, the flow is
 * complete; a refusal is reported with a reason the page can show.
 *
 * Every dependency is injected, so a test can drive the sequence without a browser,
 * a model, or a clock.
 *
 * @module @sparkelf/dsh-knowledge-base/client/memoryQuickConfig
 */

/** Everything the orchestration needs from the outside world. */
export interface QuickConfigDeps {
  /** Create a Session and return its id. */
  readonly createSession: () => Promise<string>
  /** Send one text prompt into a Session. Resolves false when it was refused. */
  readonly sendPrompt: (sessionId: string, text: string) => Promise<boolean>
  /** Focus the new Session immediately; absent on a Host without navigation. */
  readonly openSession?: (sessionId: string) => void
}

/** Why an attempt failed, in terms the page can explain. */
export type QuickConfigFailure =
  /** The Host refused to create a Session. */
  | 'session-failed'
  /** The new Session could not be addressed, so no prompt could be sent. */
  | 'session-unaddressable'
  /** The prompt was refused (e.g. the Session was not ready to accept it). */
  | 'prompt-failed'

/** How a quick-config attempt ended. */
export interface QuickConfigOutcome {
  readonly ok: boolean
  /** The Session created, when one was; useful for a failure message. */
  readonly sessionId?: string
  /** Present on failure: why. */
  readonly failure?: QuickConfigFailure
}

/**
 * The exact instruction handed to the new Session.
 *
 * Written as a repeatable order rather than a conversation opener: it names the
 * skill to read first, the four configurable items with their bounds and defaults,
 * and the one route that applies the reader's choices. The Git remote backup item
 * is explicitly default-off and opt-in, because pushing personal memory off the
 * machine must never happen as a side effect of a setup conversation.
 *
 * @returns the prompt text.
 */
export function quickConfigPrompt(): string {
  return [
    '请引导我完成个人记忆的快速配置。按下面的步骤做，不要跳步。',
    '',
    '第一步：调用 skill 工具读取 memory 技能（name=memory），先了解记忆系统的规则；涉及 Git 远程备份时再读该技能的 references/remote-backup.md。',
    '',
    '第二步：读取我当前的记忆设置。用 bash 调用知识库插件的 Host 路由（与本 GUI 同源）：',
    'curl -s -X POST <DSH Web 源>/knowledge-base/api/memory.settings -H "content-type: application/json" -d "{}"',
    '把读到的当前值告诉我；读不到就如实说明，并按默认值继续。',
    '',
    '第三步：向我逐项列出下面的可配置项，每一项说明作用、当前值、默认值与可选范围，然后让我选择要修改哪些、改成什么（可以逐项问，也可以一次列全让我挑）：',
    '1. 记忆开关（字段 enabled）：是否允许从会话中学习偏好、事实、踩坑和方法；默认关闭，开启前说明影响。',
    '2. 整理间隔（字段 consolidationIntervalMinutes）：守护会话整理记忆的间隔，15–1440 的整数分钟，默认 60。',
    '3. 守护子代理数（字段 guardianMaxSubagents）：整理记忆时并发子代理的上限，1–8 的整数，默认 4。',
    '4. Git 远程备份（字段 gitRemoteEnabled）：是否允许守护会话把个人记忆推送到已配置的 Git 远程仓库做备份。默认关闭；开启前必须向我说明推送的是整个个人记忆 scope、包含哪些隐私级别的内容，由我明确确认后才算选择开启。',
    '',
    '第四步：按我的选择应用配置。只提交我选定修改的字段，未选择的字段不要提交：',
    'curl -s -X POST <DSH Web 源>/knowledge-base/api/memory.save-settings -H "content-type: application/json" -d \'{"enabled":true,"consolidationIntervalMinutes":60,"guardianMaxSubagents":4,"gitRemoteEnabled":false}\'',
    '（上面的值只是示例，以我的选择为准。）',
    '',
    '第五步：再读一次 memory.settings，把保存后的设置向我复述确认。任何一步失败都要如实报告原因，不要静默跳过，也不要谎称已保存。',
    '',
    '边界：本次会话只负责引导与保存设置。不要执行 git push，不要改动远程仓库配置，不要替我开启 Git 远程备份。',
  ].join('\n')
}

/**
 * Create the guiding Session and open it.
 *
 * The sequence is: create a Session, deliver the guiding prompt, open the
 * Conversation. Success means the prompt was accepted — the configuration itself
 * happens inside the conversation, so there is no post-hoc verification wait.
 *
 * @param deps - injected Host operations.
 * @returns the outcome, including the created Session id.
 */
export async function startMemoryQuickConfig(deps: QuickConfigDeps): Promise<QuickConfigOutcome> {
  let sessionId: string
  try {
    sessionId = await deps.createSession()
  } catch {
    return { ok: false, failure: 'session-failed' }
  }
  if (sessionId === '') return { ok: false, failure: 'session-unaddressable' }

  const delivered = await deps.sendPrompt(sessionId, quickConfigPrompt())
  if (!delivered) return { ok: false, failure: 'prompt-failed', sessionId }

  // Open BEFORE returning, so the page has nothing left to await. A Host without
  // navigation still counts as success: the Session exists and carries the prompt.
  if (deps.openSession !== undefined) {
    try {
      deps.openSession(sessionId)
    } catch {
      // A failed focus must not report the whole attempt as failed; the reader can
      // still reach the Session from the session list.
    }
  }
  return { ok: true, sessionId }
}