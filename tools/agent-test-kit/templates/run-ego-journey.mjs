import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const scriptPath = fileURLToPath(import.meta.url)

if (typeof globalThis.taskSpace !== 'function') {
  const exe = process.env.EGO_BROWSER_EXE ?? (process.platform === 'win32' ? 'ego-browser.exe' : 'ego-browser')
  const importUrl = pathToFileURL(scriptPath).href
  const result = spawnSync(exe, ['nodejs', '-e', 'await import(' + JSON.stringify(importUrl) + ')'], { stdio: 'inherit', env: process.env })
  if (result.error) {
    console.error('run-ego-journey: cannot start ego-browser (' + exe + '): ' + String(result.error.message) + '; set EGO_BROWSER_EXE if it is not on PATH')
    process.exit(1)
  }
  process.exit(result.status ?? 1)
}

const { armEgoRuntimeCapture, createEgoSession, runJourney } = await import('__PACKAGE_NAME__')
const configModule = await import(pathToFileURL(resolve(HERE, '../test-kit.config.ts')).href)
const indexModule = await import(pathToFileURL(resolve(HERE, './index.ts')).href)
const config = configModule.default
const requested = process.argv.slice(2).flatMap((arg) => arg.split(',')).map((s) => s.trim()).filter((s) => s.length > 0 && !s.startsWith('-'))
const fromEnv = (process.env.TEST_KIT_SELECTED_JOURNEYS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
const wanted = new Set(requested.length > 0 ? requested : fromEnv)
const selected = wanted.size > 0
  ? indexModule.ALL_JOURNEYS.filter((journey) => wanted.has(journey.id))
  : [...indexModule.ALL_JOURNEYS]
if (selected.length === 0) {
  console.error('run-ego-journey: no matching journeys for ' + [...wanted].join(', '))
  process.exit(1)
}

const task = await globalThis.taskSpace('test-kit-journeys-' + String(Date.now()))
let failures = 0
try {
  const pages = await task.pages()
  const page = pages[0] ?? await task.newPage()
  if (typeof page.setViewportSize === 'function') await page.setViewportSize({ width: 1440, height: 900 })
  const capture = await armEgoRuntimeCapture(page)
  try {
    for (const journey of selected) {
      const env = config.adapter.resolveEnv ? await config.adapter.resolveEnv({ carrier: 'ego', journeyId: journey.id }) : undefined
      const session = createEgoSession(page, {
        baseUrl: env?.baseUrl ?? config.baseUrl,
        evidenceDir: join(config.evidenceDir, journey.id.replace(/[^a-zA-Z0-9._-]+/g, '-')),
        allowed5xxPatterns: [...(config.allowed5xxPatterns ?? []), ...(journey.allowed5xxPatterns ?? [])],
        allowedRuntimeErrorPatterns: [...(config.allowedRuntimeErrorPatterns ?? []), ...(journey.allowedRuntimeErrorPatterns ?? [])],
        runtimeErrorSource: capture,
      })
      try {
        const result = await runJourney(journey, { ui: session, config, env })
        console.log('JOURNEY-PASS: ' + result.journeyId + ' (' + String(result.durationMs) + 'ms)')
      } catch (error) {
        failures += 1
        console.error('JOURNEY-FAIL: ' + journey.id + '\n' + (error instanceof Error ? error.message : String(error)))
      }
    }
  } finally {
    await capture.dispose()
  }
} finally {
  await task.finish({ keep: [] })
}
process.exitCode = failures > 0 ? 1 : 0
