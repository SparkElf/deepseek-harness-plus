import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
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

  const codeFiles = files.filter((file) => /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u.test(file))
  if (codeFiles.length === 0) {
    console.log('[unit] no changed source files to run unit tests against; skipping cleanly.')
    process.exit(0)
  }
  const TEST_FILE_RE = /\.(?:spec|test)\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u
  const TEST_PATTERNS = [
    '**/*.spec.ts', '**/*.spec.tsx', '**/*.test.ts', '**/*.test.tsx',
    '**/*.spec.mjs', '**/*.test.mjs', '**/*.spec.js', '**/*.test.js',
  ]
  const packageRootFor = (file) => {
    const parts = file.split('/')
    if (parts[0] === 'packages' && parts.length >= 3) return parts.slice(0, 3).join('/')
    if (parts[0] === 'downstream' && parts[1] === 'packages' && parts.length >= 4) return parts.slice(0, 4).join('/')
    if (parts[0] === 'apps' && parts.length >= 2) return parts.slice(0, 2).join('/')
    if (parts[0] === 'tools' && parts.length >= 2) return parts.slice(0, 2).join('/')
    return undefined
  }
  const selectedSpecs = new Set()
  const specsByPackage = new Map()
  const packageSpecs = (packageRoot) => {
    if (specsByPackage.has(packageRoot)) return specsByPackage.get(packageRoot)
    const absPackage = resolve(repoRoot, packageRoot)
    const found = []
    if (existsSync(absPackage)) {
      for (const pattern of TEST_PATTERNS) {
        for (const rel of globSync(pattern, { cwd: absPackage })) {
          if (rel.split('/').some((segment) => segment === 'node_modules' || segment === 'lib' || segment === 'dist' || segment === '.cache')) continue
          found.push(`${packageRoot}/${rel}`)
        }
      }
    }
    specsByPackage.set(packageRoot, found)
    return found
  }
  const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  const importsStem = (specFile, stem) => {
    if (stem.length < 3) return false
    const text = readFileSync(resolve(repoRoot, specFile), 'utf8')
    const importRe = /(?:from|import|require\()\s*['"]([^'"]+)['"]/gu
    return [...text.matchAll(importRe)].some((match) => {
      const spec = match[1] ?? ''
      const base = spec.split('/').pop() ?? ''
      return base.replace(/\.[^.]+$/u, '') === stem || spec.includes(`/${stem}`)
    })
  }
  const kebabStem = (stem) => stem
    .replace(/([a-z0-9])([A-Z])/gu, '$1-$2')
    .replace(/[^A-Za-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase()
  for (const file of codeFiles) {
    if (TEST_FILE_RE.test(file)) {
      selectedSpecs.add(file)
      continue
    }
    const packageRoot = packageRootFor(file)
    if (packageRoot !== undefined) {
      const rawStem = file.split('/').pop().replace(/\.[^.]+$/u, '')
      const stem = kebabStem(rawStem)
      const packageSpecsList = packageSpecs(packageRoot)
      const filenameMatches = packageSpecsList.filter((spec) => {
        const specStem = spec.split('/').pop().replace(TEST_FILE_RE, '')
        return specStem.toLowerCase().includes(stem)
      })
      if (filenameMatches.length > 0) {
        for (const spec of filenameMatches) selectedSpecs.add(spec)
      } else {
        for (const spec of packageSpecsList) {
          if (importsStem(spec, rawStem)) selectedSpecs.add(spec)
        }
      }
      continue
    }
    if (file.startsWith('scripts/')) {
      const stem = file.replace(/\.[^.]+$/u, '')
      for (const ext of ['.spec.ts', '.test.ts', '.spec.mjs', '.test.mjs']) {
        const candidate = `${stem}${ext}`
        if (existsSync(resolve(repoRoot, candidate))) selectedSpecs.add(candidate)
      }
    }
  }
  const specs = [...selectedSpecs].filter((file) => existsSync(resolve(repoRoot, file))).sort()
  if (specs.length === 0) {
    console.log(`[unit] no package-local unit specs matched ${String(codeFiles.length)} changed source file(s); skipping cleanly.`)
    process.exit(0)
  }
  // Persistence-backed unit specs need the host system addon even in fresh CI checkouts;
  // root `test` and `test:coverage` build it before vitest for the same reason.
  execFileSync('pnpm', ['run', 'build:native-system'], { cwd: repoRoot, stdio: 'inherit' })
  runSerial('--light', ['pnpm', 'exec', 'vitest', 'run', ...specs])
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
