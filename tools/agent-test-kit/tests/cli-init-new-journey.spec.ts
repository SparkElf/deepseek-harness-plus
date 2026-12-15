import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { runCli } from '../core/cli.ts'

const KIT_ROOT = resolve(import.meta.dirname, '..')
const BIN_PATH = resolve(KIT_ROOT, 'bin/test-kit.mjs')
const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('CLI: init, new-journey, gen-catalog, affected, lint', () => {
  it('bootstraps a fresh temp project via init and passes lint + gen-catalog --check cleanly', async () => {
    const tempProject = mkdtempSync(join(tmpdir(), 'atk-init-e2e-'))
    tempDirs.push(tempProject)
    mkdirSync(join(tempProject, 'src/auth'), { recursive: true })
    writeFileSync(join(tempProject, 'src/auth/session.ts'), 'export const ok = true\n', 'utf8')

    const initOut: string[] = []
    const initErr: string[] = []
    const initCode = await runCli(['init', '--dir', tempProject], {
      cwd: tempProject,
      stdout: (s) => initOut.push(s),
      stderr: (s) => initErr.push(s),
    })

    expect(initErr).toEqual([])
    expect(initCode).toBe(0)
    expect(existsSync(join(tempProject, 'tests/test-kit.config.ts'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/impact-domains.yaml'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/flows/auth.flow.ts'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/journeys/auth.login-persistence.journey.ts'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/journeys/index.ts'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/journeys/run-ego-journey.mjs'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/FLOWS-CATALOG.md'))).toBe(true)
    expect(existsSync(join(tempProject, '.agents/skills/test-governance/SKILL.md'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/ci/lefthook-snippet.yml'))).toBe(true)
    expect(existsSync(join(tempProject, 'tests/ci/github-actions-snippet.yml'))).toBe(true)

    const initConfigSource = readFileSync(join(tempProject, 'tests/test-kit.config.ts'), 'utf8')
    expect(initConfigSource).toContain("enforceCarrier: 'ego'")
    expect(initConfigSource).toContain('disablePlaywright: true')
    const initJourneySource = readFileSync(
      join(tempProject, 'tests/journeys/auth.login-persistence.journey.ts'),
      'utf8',
    )
    expect(initJourneySource).toContain("tier: 'both'")
    expect(initJourneySource).toContain('negativeOrRecovery')
    const generatedRunner = readFileSync(join(tempProject, 'tests/journeys/run-ego-journey.mjs'), 'utf8')
    expect(generatedRunner).toContain('runJourney')
    expect(generatedRunner).toContain('ALL_JOURNEYS')

    const catalogCheckOut: string[] = []
    const checkCode = await runCli(['gen-catalog', '--check'], {
      cwd: tempProject,
      stdout: (s) => catalogCheckOut.push(s),
      stderr: (s) => initErr.push(s),
    })
    expect(checkCode).toBe(0)
    expect(catalogCheckOut.join('\n')).toContain('up to date')

    const lintOut: string[] = []
    const lintErr: string[] = []
    const lintCode = await runCli(['lint'], {
      cwd: tempProject,
      stdout: (s) => lintOut.push(s),
      stderr: (s) => lintErr.push(s),
    })
    expect(lintErr).toEqual([])
    expect(lintCode).toBe(0)
    expect(lintOut.join('\n')).toContain('PASSED')

    // Create a new journey via new-journey (default --tier should be 'both') and map it
    const newOut: string[] = []
    const newCode = await runCli(
      ['new-journey', '--domain', 'auth', '--id', 'auth.logout-clears-token'],
      {
        cwd: tempProject,
        stdout: (s) => newOut.push(s),
        stderr: (s) => lintErr.push(s),
      },
    )
    expect(newCode).toBe(0)
    const createdPath = join(tempProject, 'tests/journeys/auth.logout-clears-token.journey.ts')
    expect(existsSync(createdPath)).toBe(true)
    const journeySource = readFileSync(createdPath, 'utf8')
    expect(journeySource).toContain("id: 'auth.logout-clears-token'")
    expect(journeySource).toContain("tier: 'both'")
    expect(journeySource).toContain('persistenceCheck:')

    // Before mapping, lint flags unmapped journey; after mapping, lint passes again
    const unmappedLint = await runCli(['lint'], {
      cwd: tempProject,
      stdout: () => {},
      stderr: () => {},
    })
    expect(unmappedLint).toBe(1)

    const yamlPath = join(tempProject, 'tests/impact-domains.yaml')
    writeFileSync(
      yamlPath,
      readFileSync(yamlPath, 'utf8').replace(
        '      - auth.login-persistence',
        '      - auth.login-persistence\n      - auth.logout-clears-token',
      ),
      'utf8',
    )
    const remappedLint = await runCli(['lint'], {
      cwd: tempProject,
      stdout: () => {},
      stderr: () => {},
    })
    expect(remappedLint).toBe(0)

    // Deterministic --plan --json output
    const planOut: string[] = []
    const planCode = await runCli(
      ['affected', '--plan', '--json', '--changed', 'src/auth/session.ts'],
      {
        cwd: tempProject,
        stdout: (s) => planOut.push(s),
        stderr: (s) => lintErr.push(s),
      },
    )
    expect(planCode).toBe(0)
    const parsedPlan = JSON.parse(planOut.join('\n')) as {
      matchedDomains: string[]
      selectedJourneys: string[]
    }
    expect(parsedPlan.matchedDomains).toEqual(['auth'])
    expect(parsedPlan.selectedJourneys).toEqual([
      'auth.login-persistence',
      'auth.logout-clears-token',
    ])

    const skipOut: string[] = []
    const skipCode = await runCli(
      ['affected', '--plan', '--json', '--skip-carrier', '--changed', 'src/auth/session.ts'],
      {
        cwd: tempProject,
        stdout: (s) => skipOut.push(s),
        stderr: (s) => lintErr.push(s),
      },
    )
    expect(skipCode).toBe(0)
    expect(JSON.parse(skipOut.join('\n')).selectedJourneys).toEqual([
      'auth.login-persistence',
      'auth.logout-clears-token',
    ])
  })

  it('runs bin/test-kit.mjs end-to-end via Node + tsx loader', () => {
    const tempProject = mkdtempSync(join(tmpdir(), 'atk-bin-e2e-'))
    tempDirs.push(tempProject)

    const helpRes = spawnSync(process.execPath, [BIN_PATH, '--help'], {
      cwd: tempProject,
      encoding: 'utf8',
    })
    expect(helpRes.status).toBe(0)
    expect(helpRes.stdout).toContain('Usage: test-kit <command>')

    const initRes = spawnSync(process.execPath, [BIN_PATH, 'init', '--dir', tempProject], {
      cwd: tempProject,
      encoding: 'utf8',
    })
    expect(initRes.status).toBe(0)

    const lintRes = spawnSync(process.execPath, [BIN_PATH, 'lint'], {
      cwd: tempProject,
      encoding: 'utf8',
    })
    expect(lintRes.status).toBe(0)
    expect(lintRes.stdout).toContain('PASSED')

    const planRes = spawnSync(
      process.execPath,
      [BIN_PATH, 'affected', '--plan', '--json', '--changed', 'package.json'],
      {
        cwd: tempProject,
        encoding: 'utf8',
      },
    )
    expect(planRes.status).toBe(0)
    const parsed = JSON.parse(planRes.stdout) as { escalated: boolean; matchedDomains: string[] }
    expect(parsed.escalated).toBe(true)
    expect(parsed.matchedDomains).toEqual(['auth'])
  })
})
