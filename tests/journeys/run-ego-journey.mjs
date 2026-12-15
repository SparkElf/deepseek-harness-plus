import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { runEgoTask } from '../../scripts/deploy/verify-kit/boot-target.mjs'
import { createEgoSession } from '../../tools/agent-test-kit/core/carrier-session.ts'
import { armEgoRuntimeCapture } from '../../tools/agent-test-kit/core/ego-runtime-capture.ts'
import { runJourney } from '../../tools/agent-test-kit/core/journey.ts'
import { wslToUnc } from '../../scripts/deploy/verify-kit/paths.mjs'
import { startJourneyMockLlm } from '../fixtures/journey-mock-llm.mjs'
import config from '../test-kit.config.ts'
import { ALL_JOURNEYS } from './index.ts'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUS_PROFILE_PATCH = resolve(HERE, '..', 'fixtures', 'plus-journey-overlay.yml')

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

const SELECTION_FILE = resolve(HERE, '.journey-selection.json')

function readSelectionFile() {
  try {
    if (!existsSync(SELECTION_FILE)) return { ids: [], mockLlm: false, evidenceDir: undefined }
    const parsed = JSON.parse(readFileSync(SELECTION_FILE, 'utf8'))
    if (Array.isArray(parsed)) {
      return { ids: parsed.filter((s) => typeof s === 'string' && s.length > 0), mockLlm: false, evidenceDir: undefined }
    }
    if (parsed && typeof parsed === 'object') {
      const ids = Array.isArray(parsed.ids) ? parsed.ids.filter((s) => typeof s === 'string' && s.length > 0) : []
      return { ids, mockLlm: parsed.mockLlm === true, evidenceDir: typeof parsed.evidenceDir === 'string' ? parsed.evidenceDir : undefined }
    }
    return { ids: [], mockLlm: false, evidenceDir: undefined }
  } catch {
    return { ids: [], mockLlm: false, evidenceDir: undefined }
  }
}

function normalizeProfile(profile) {
  return profile === 'plus' ? 'plus' : 'web'
}

function selectJourneys(requestedIds) {
  const candidates = ALL_JOURNEYS.filter(
    (journey) => journey.tier === 'ci-ego' || journey.tier === 'real-carrier' || journey.tier === 'both',
  )
  if (requestedIds.length === 0) return [...candidates]
  const wanted = new Set(requestedIds)
  const matched = candidates.filter((journey) => wanted.has(journey.id))
  if (matched.length === 0) {
    throw new Error(`No matching ci-ego / real-carrier / both journeys found for: ${requestedIds.join(', ')}`)
  }
  return matched
}

function verificationHome() {
  const dshHome = process.env.DSH_HOME?.trim() || join(homedir(), '.dsh')
  return join(dshHome, 'verify-3091', 'runtime-home')
}

function preparePlusProfile() {
  // The isolated source target has no installed Plus distribution profile; seed the shipped
  // web composition with a profile-owned patch that inserts the Plus capabilities under test.
  // A profile patch (not a --patch overlay) is required so live settings edits can persist.
  const runtimeHome = verificationHome()
  if (process.env.DSH_KEEP_HOME !== '1') {
    rmSync(runtimeHome, { recursive: true, force: true })
    rmSync(join(runtimeHome, '..', 'workspace'), { recursive: true, force: true })
  }
  const profileDir = join(runtimeHome, 'profiles', 'plus')
  mkdirSync(profileDir, { recursive: true })
  writeFileSync(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-plus',
    private: true,
    type: 'module',
    dependencies: {},
    dsh: {
      profile: {
        bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'],
      },
    },
  }, null, 2) + '\n')
  writeFileSync(join(profileDir, 'cordis.yml'), '[]\n')
  writeFileSync(join(profileDir, 'cordis.patch.yml'), readFileSync(PLUS_PROFILE_PATCH, 'utf8'))
  writeFileSync(join(profileDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\n\nnodeLinker: hoisted\nautoInstallPeers: false\n')
}

function profileBootSpec(profile) {
  if (profile === 'plus') {
    preparePlusProfile()
    return { harnessProfile: 'plus', patches: [] }
  }
  return { harnessProfile: 'web', patches: [] }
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
  const fileSelection = readSelectionFile()
  const fromEnvOrCli = parseSelectedIds([])
  const requestedIds = fileSelection.ids.length > 0 ? fileSelection.ids : fromEnvOrCli
  const journeys = selectJourneys(requestedIds)
  if (fileSelection.mockLlm) process.env.DSH_CHAT_LIVE_SEND = '1'

  for (const journey of journeys) {
    test(`[ego:${journey.domain}] ${journey.title} (${journey.id})`, async ({ page, target }) => {
      process.env.DSH_PROFILE = normalizeProfile(journey.profile)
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
      if (effectiveTarget?.home) process.env.VERIFY_HOME = effectiveTarget.home
      if (effectiveTarget?.target) process.env.DSH_REPO_DIR = effectiveTarget.target
      if (effectiveTarget?.cookieFileUnc) process.env.VERIFY_COOKIE_FILE = effectiveTarget.cookieFileUnc
      const env = config.adapter.resolveEnv
        ? await config.adapter.resolveEnv({
            carrier: 'ego',
            journeyId: journey.id,
            targetUrl,
          })
        : undefined
      const capture = await armEgoRuntimeCapture(page)
      const evidenceRoot = fileSelection.evidenceDir ?? config.evidenceDir
      const session = createEgoSession(page, {
        baseUrl: env?.baseUrl ?? config.baseUrl,
        evidenceDir: join(evidenceRoot, sanitizeSegment(journey.id)),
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
  const repoRoot = resolve(HERE, '../..')
  const requestedIds = parseSelectedIds(process.argv.slice(2))
  const selected = selectJourneys(requestedIds)
  const mockLlm = selected.some((journey) => journey.mockLlm === true)
  const profiles = [...new Set(selected.map((journey) => normalizeProfile(journey.profile)))]
  const mockServer = await startJourneyMockLlm()
  const mockPort = mockServer.port
  let exitCode = 0
  try {
    const evidenceDir = process.platform === 'win32' ? config.evidenceDir : wslToUnc(config.evidenceDir)
    for (const profile of profiles) {
      const group = selected.filter((journey) => normalizeProfile(journey.profile) === profile)
      writeFileSync(SELECTION_FILE, JSON.stringify({ ids: group.map((journey) => journey.id), mockLlm, evidenceDir }))
      const spec = profileBootSpec(profile)
      const result = await runEgoTask({
        repo: repoRoot,
        mode: process.env.DSH_VERIFY_MODE?.trim() || 'source',
        profile: spec.harnessProfile,
        patches: spec.patches,
        mockPort,
        keepHome: process.env.DSH_KEEP_HOME === '1' || profile === 'plus',
        task: scriptPath,
        readyTimeout: Number(process.env.DSH_READY_TIMEOUT || '180'),
      })
      if ((result.code ?? 1) !== 0) {
        exitCode = result.code ?? 1
        break
      }
    }
  } finally {
    console.log(`[journey-mock-llm] replies served: ${String(mockServer.responses.length)}`)
    rmSync(SELECTION_FILE, { force: true })
    await mockServer.close()
    if (exitCode !== 0) process.exitCode = exitCode
  }
}
