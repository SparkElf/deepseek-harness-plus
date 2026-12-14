import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { runEgoTask } from '../../scripts/deploy/verify-kit/boot-target.mjs'
import { createEgoSession } from '../../tools/agent-test-kit/core/carrier-session.ts'
import { armEgoRuntimeCapture } from '../../tools/agent-test-kit/core/ego-runtime-capture.ts'
import { runJourney } from '../../tools/agent-test-kit/core/journey.ts'
import config from '../test-kit.config.ts'
import { ALL_JOURNEYS } from './index.ts'

function parseSelectedIds(cliArgs) {
  const fromCli = cliArgs
    .flatMap((arg) => arg.split(','))
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('-'))
  if (fromCli.length > 0) return fromCli
  const fromEnv = (process.env.TEST_KIT_SELECTED_JOURNEYS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return fromEnv
}

const SELECTION_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '.journey-selection.json')

function readSelectionFile() {
  try {
    if (!existsSync(SELECTION_FILE)) return []
    const parsed = JSON.parse(readFileSync(SELECTION_FILE, 'utf8'))
    return Array.isArray(parsed) ? parsed.filter((s) => typeof s === 'string' && s.length > 0) : []
  } catch {
    return []
  }
}

function selectJourneys(requestedIds) {
  const candidates = ALL_JOURNEYS.filter(
    (journey) => journey.tier === 'ci-ego' || journey.tier === 'real-carrier' || journey.tier === 'both',
  )
  if (requestedIds.length === 0) return candidates
  const wanted = new Set(requestedIds)
  const matched = candidates.filter((journey) => wanted.has(journey.id))
  if (matched.length === 0) {
    throw new Error(`No matching ci-ego / real-carrier / both journeys found for: ${requestedIds.join(', ')}`)
  }
  return matched
}

function sanitizeSegment(value) {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'journey'
}

// Windows-side Node fetch resolves `localhost` to ::1 first, which WSL2 localhost
// forwarding / TUN does not reliably serve; pin the loopback authority to 127.0.0.1
// for the adapter's HTTP probes and the journey's navigation (house interop rule).
function normalizeLoopback(url) {
  return url ? url.replace(/\/\/localhost([:/])/u, '//127.0.0.1$1') : url
}

const verifyKit = globalThis.__VERIFY_KIT__

if (verifyKit?.test) {
  const { test, target: kitTarget } = verifyKit
  const fromEnvOrCli = parseSelectedIds([])
  const requestedIds = fromEnvOrCli.length > 0 ? fromEnvOrCli : readSelectionFile()
  const journeys = selectJourneys(requestedIds)

  for (const journey of journeys) {
    test(`[ego:${journey.domain}] ${journey.title} (${journey.id})`, async ({ page, target }) => {
      const effectiveTarget = target ?? kitTarget
      const targetUrl = normalizeLoopback(effectiveTarget?.url)
      // The ego runtime does not inherit the WSL shell environment and may carry a stale
      // token from a prior target; force the current verify-kit target coordinates so the
      // adapter's HTTP probes authenticate against this boot's launch token.
      if (effectiveTarget?.token) {
        process.env.VERIFY_TOKEN = effectiveTarget.token
        process.env.DSH_TOKEN = effectiveTarget.token
      }
      if (targetUrl) process.env.VERIFY_URL = targetUrl
      const env = config.adapter.resolveEnv
        ? await config.adapter.resolveEnv({
            carrier: 'ego',
            journeyId: journey.id,
            targetUrl,
          })
        : undefined
      const capture = await armEgoRuntimeCapture(page)
      const session = createEgoSession(page, {
        baseUrl: env?.baseUrl ?? config.baseUrl,
        evidenceDir: join(config.evidenceDir, sanitizeSegment(journey.id)),
        allowed5xxPatterns: [...(config.allowed5xxPatterns ?? []), ...(journey.allowed5xxPatterns ?? [])],
        allowedRuntimeErrorPatterns: [...(config.allowedRuntimeErrorPatterns ?? []), ...(journey.allowedRuntimeErrorPatterns ?? [])],
        runtimeErrorSource: capture,
      })
      try {
        const result = await runJourney(journey, {
          ui: session,
          config,
          env,
        })
        console.log(`JOURNEY-PASS: ${result.journeyId} (${String(result.durationMs)}ms)`)
      } finally {
        await capture.dispose()
      }
    })
  }
} else {
  const scriptPath = fileURLToPath(import.meta.url)
  const repoRoot = resolve(dirname(scriptPath), '../..')
  const requestedIds = parseSelectedIds(process.argv.slice(2))
  writeFileSync(SELECTION_FILE, JSON.stringify(requestedIds))
  try {
    const result = await runEgoTask({
      repo: repoRoot,
      mode: process.env.DSH_VERIFY_MODE?.trim() || 'source',
      profile: process.env.DSH_PROFILE?.trim() || 'web',
      keepHome: process.env.DSH_KEEP_HOME === '1',
      task: scriptPath,
      readyTimeout: Number(process.env.DSH_READY_TIMEOUT || '180'),
    })
    process.exitCode = result.code ?? 1
  } finally {
    rmSync(SELECTION_FILE, { force: true })
  }
}
