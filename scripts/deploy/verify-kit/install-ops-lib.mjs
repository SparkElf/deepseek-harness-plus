#!/usr/bin/env node
/** Install the ops verify-lib re-export shims from the kit (single logic source); backs up existing shims first. */
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const KIT_DIR = dirname(fileURLToPath(import.meta.url))
const OPS_DIR = process.env.DSH_VERIFY_LIB ?? '/root/.dsh/verify-lib'
const BACKUP_DIR = '/root/.dsh/backups'

/** The kit's public surface per module; the shims re-export exactly these names. */
const MODULES = {
  'ego-login': ['parseNetscapeCookies', 'saveStorageState', 'restoreStorageState', 'injectCookieJar', 'readCredentials', 'loginDsh', 'loginPortal'],
  'ego-page': ['DESKTOP_VIEWPORT', 'MOBILE_VIEWPORT', 'OVERLAY_DISMISS_TEXTS', 'setViewport', 'openPage', 'gotoStable', 'cleanupBackdrop', 'acknowledgeOverlays', 'clickWithFallback', 'clickByText', 'selectorCount', 'pageText', 'waitForText'],
  'flows': ['openDsh', 'openAiWorkspace', 'navKnowledge', 'navSkills', 'navPlugins', 'navAgents', 'openSuperAssistant', 'openSharePanel', 'openCockpitShare', 'readModelSelector', 'openMemorySettings', 'SCHEDULE_LIST_LABELS', 'readScheduleRow', 'dismissToast', 'clearOverlays', 'waitAppReady', 'expandSidebarGroup', 'readSessionRows', 'runScheduleNow', 'readSkillIconState', 'openSkillsBundled', 'setThemePreference'],
  'shot': ['VIEWPORTS', 'EVIDENCE_ROOT', 'shotSet', 'archiveShots', 'assertRepoPrivate', 'uploadShots', 'verifyUpload', 'listShots'],
  'assert': ['assertSelectorUnique', 'assertListLoaded', 'assertNoRedBanner', 'assertTextPresent', 'assertLogReady', 'assertLogClean', 'assertZeroSkip', 'assertHttp200'],
  'boot-target': ['VERIFY_3091', 'targetArgs', 'readTargetEnv', 'withVerifyTarget', 'runEgoTask', 'status', 'stop'],
  'fixtures': ['configure', 'run', 'test'],
  'paths': ['WSL_DISTRO', 'wslToUnc', 'wslToFileUrl', 'winToWsl', 'wslToWin', 'readablePath'],
}

function shimSource(name, exports) {
  return [
    '// ops 转调 shim：单一逻辑源在仓内 scripts/deploy/verify-kit/（禁双份）。由 install-ops-lib.mjs 生成。',
    '// PR 合入 master 前用 DSH_VERIFY_KIT_DIR=<worktree>/scripts/deploy/verify-kit 指向在途副本。',
    "const kit = process.env.DSH_VERIFY_KIT_DIR ?? '/root/projects/deepseek-harness-plus/scripts/deploy/verify-kit'",
    'let m',
    'try {',
    `  m = await import(\`\${kit}/${name}.mjs\`)`,
    '} catch (error) {',
    '  throw new Error(`verify-lib: kit 未就位（${kit}）：合入前设 DSH_VERIFY_KIT_DIR=<worktree>/scripts/deploy/verify-kit；${String(error).slice(0, 160)}`)',
    '}',
    `export const { ${exports.join(', ')} } = m`,
    '',
  ].join('\n')
}

mkdirSync(OPS_DIR, { recursive: true })
mkdirSync(BACKUP_DIR, { recursive: true })
const stamp = new Date().toISOString().replaceAll(/[:.]/gu, '-')
let installed = 0
for (const [name, exports] of Object.entries(MODULES)) {
  const target = join(OPS_DIR, `${name}.mjs`)
  const source = shimSource(name, exports)
  if (existsSync(target)) {
    const current = await import('node:fs').then(fs => fs.readFileSync(target, 'utf8'))
    if (current === source) continue
    copyFileSync(target, join(BACKUP_DIR, `verify-lib-${name}.mjs.bak-${stamp}`))
  }
  writeFileSync(target, source)
  installed += 1
}
console.log(`install-ops-lib: ${String(installed)} shim(s) installed to ${OPS_DIR} (kit source ${KIT_DIR})`)
