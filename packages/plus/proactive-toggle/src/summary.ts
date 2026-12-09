/** Fallback toggle summary under the proactive-agent directory, written only while the executor is absent. */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { FallbackOutcome } from './linkage.ts'

/** The personal edition's memory user; the proactive directory sits beside the memory roots, outside their scan roots. */
const LOCAL_USER = 'local'

/**
 * Record one fallback linkage pass as `<date>-toggle-fallback-<on|off>-<time>.md`, the naming the proactive
 * package's own toggle summaries share. The executor is the single writer while mounted; this record exists
 * only for changes applied without it.
 * @param enabled - the accepted master switch value.
 * @param outcome - the tasks this pass paused or resumed.
 */
export async function writeFallbackSummary(enabled: boolean, outcome: FallbackOutcome): Promise<void> {
  const now = new Date()
  const iso = now.toISOString()
  const dir = join(resolveDshHome(), '.memory', 'users', LOCAL_USER, 'proactive-agent', 'summary')
  await mkdir(dir, { recursive: true })
  const slug = `fallback-${enabled ? 'on' : 'off'}-${iso.slice(11, 19).replace(/:/g, '')}`
  const lines = [
    '---',
    'kind: toggle',
    `enabled: ${String(enabled)}`,
    'source: proactive-toggle-fallback',
    `created_at: ${iso}`,
    '---',
    '',
    `# 主动型智能体总开关：${enabled ? '启用' : '禁用'}（fallback）`,
    '',
    `- 暂停 schedule：${outcome.paused.join('、') || '无'}`,
    `- 恢复 schedule：${outcome.resumed.join('、') || '无'}`,
    '- proactiveAgent 服务缺席，本记录由 proactive-toggle fallback 写入；技能与感知写入门控由各自包自读 settings 兜底。',
    '',
  ]
  await writeFile(join(dir, `${iso.slice(0, 10)}-toggle-${slug}.md`), lines.join('\n'), 'utf8')
}
