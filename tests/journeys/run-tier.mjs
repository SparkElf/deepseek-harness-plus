import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const tier = process.argv[2]

function runSerial(weightFlag, commandArgs) {
  // Hosted CI runners have no local serial-heavy lock namespace or cgroup scope; run the
  // command directly, as every other CI test step does.
  if (process.env.CI === 'true') {
    const res = spawnSync(commandArgs[0], commandArgs.slice(1), {
      cwd: repoRoot,
      stdio: 'inherit',
      env: process.env,
    })
    process.exit(res.status ?? 1)
  }
  const res = spawnSync('./scripts/deploy/serial-heavy.sh', [weightFlag, ...commandArgs], {
    cwd: repoRoot,
    stdio: 'inherit',
    env: process.env,
  })
  process.exit(res.status ?? 1)
}

if (tier === 'unit') {
  const preselected = (process.env.TEST_KIT_CHANGED_FILES ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  let files = preselected.filter((file) => existsSync(resolve(repoRoot, file)))
  if (files.length === 0) {
    const baseRef = process.env.TEST_KIT_BASE_REF?.trim() || 'HEAD'
    const raw = execFileSync(
      process.execPath,
      ['--import', 'tsx', resolve(repoRoot, 'scripts/change-scope.ts'), '--base', baseRef],
      { cwd: repoRoot, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
    )
    const parsed = JSON.parse(raw)
    files = [...new Set([
      ...(parsed.paths?.committed ?? []),
      ...(parsed.paths?.staged ?? []),
      ...(parsed.paths?.unstaged ?? []),
      ...(parsed.paths?.untracked ?? []),
    ])].filter((file) => existsSync(resolve(repoRoot, file)))
  }

  if (files.length === 0) {
    console.log('[unit] no changed source files to run vitest related against; skipping cleanly.')
    process.exit(0)
  }
  runSerial('--light', ['pnpm', 'exec', 'vitest', 'related', '--run', ...files])
} else if (tier === 'replay') {
  const specs = (process.env.TEST_KIT_SELECTED_REPLAY_SPECS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((spec) => (spec.startsWith('apps/web/tests/') ? spec : `apps/web/tests/${spec}`))
    .filter((spec) => existsSync(resolve(repoRoot, spec)))

  if (specs.length === 0) {
    console.log('[replay] no matching replay specs selected; skipping cleanly.')
    process.exit(0)
  }
  runSerial('--medium', ['pnpm', 'exec', 'vitest', 'run', '--config', 'vitest.web.config.ts', ...specs])
} else {
  console.error(`Unknown tier '${String(tier)}'; expected 'unit' or 'replay'.`)
  process.exit(2)
}
