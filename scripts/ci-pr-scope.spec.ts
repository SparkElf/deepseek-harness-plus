// @ts-expect-error The classifier is runtime JavaScript without declaration artifacts.
import { isBumpOnlyChangeSet, isPackSkippableChangeSet } from './ci-pr-scope.mjs'
import { readFileSync } from 'node:fs'
import yaml from 'js-yaml'
import { describe, expect, it } from 'vitest'

/** The changed-file set of the alpha.262 bump (#883): bundle + plus-line manifests, source-base pin, lockfile, note triplet. */
const BUMP_883_FILES = [
  '.agents/notes/implemented/process/2026-12-12-base-upgrade-030a1-clean-refork.i18n.yaml',
  '.agents/notes/implemented/process/2026-12-12-base-upgrade-030a1-clean-refork.md',
  '.agents/notes/implemented/process/2026-12-12-base-upgrade-030a1-clean-refork.zh.md',
  'downstream/upstream.lock.json',
  'packages/bundle/plus/package.json',
  'packages/plus/backup/package.json',
  'packages/plus/bot-agent/package.json',
  'packages/plus/mcp-credentials/package.json',
  'packages/plus/mcp-server/package.json',
  'packages/plus/omitted/package.json',
  'packages/plus/proactive-toggle/package.json',
  'packages/plus/ui-skill-center/package.json',
  'packages/plus/web-runtime-compat/package.json',
  'packages/plus/web-search-mixed/package.json',
  'pnpm-lock.yaml',
]

/** The changed-file set of the alpha.265 bump (#886): a downstream plugin manifest rides along. */
const BUMP_886_FILES = [
  'downstream/packages/plugins/proactive-agent/package.json',
  'downstream/upstream.lock.json',
  'packages/bundle/plus/package.json',
  'packages/plus/backup/package.json',
  'packages/plus/bot-agent/package.json',
  'packages/plus/mcp-credentials/package.json',
  'packages/plus/mcp-server/package.json',
  'packages/plus/omitted/package.json',
  'packages/plus/proactive-toggle/package.json',
  'packages/plus/ui-skill-center/package.json',
  'packages/plus/web-runtime-compat/package.json',
  'packages/plus/web-search-mixed/package.json',
  'pnpm-lock.yaml',
]

describe('isBumpOnlyChangeSet', () => {
  it('admits the recorded release-bump change sets', () => {
    expect(isBumpOnlyChangeSet(BUMP_883_FILES, [])).toBe(true)
    expect(isBumpOnlyChangeSet(BUMP_886_FILES, [])).toBe(true)
  })

  it('admits notes-only, lockfile-only, and bundle-manifest-only change sets', () => {
    expect(isBumpOnlyChangeSet(['.agents/notes/implemented/process/2026-12-12-ci-bump-only-skip-filters.md'], [])).toBe(true)
    expect(isBumpOnlyChangeSet(['pnpm-lock.yaml'], [])).toBe(true)
    expect(isBumpOnlyChangeSet(['downstream/upstream.lock.json'], [])).toBe(true)
    expect(isBumpOnlyChangeSet(['packages/bundle/plus/package.json'], [])).toBe(true)
  })

  it.each([
    'packages/core/session/src/index.ts',
    'packages/bundle/plus/src/index.ts',
    'downstream/packages/plugins/proactive-agent/src/index.ts',
    'tsconfig.base.json',
    'packages/bundle/plus/tsconfig.json',
    'docs/architecture.md',
    '.agents/skills/dsh-doc/SKILL.md',
    'scripts/run-gates.ts',
    '.github/workflows/ci.yml',
    'vendor/cordis/package.json',
    'patches/npm/dsh-session/package.json',
    'packages/bundle/plus/cordis.patch.yml',
    'packages/bundle/plus/patches/fix.json',
    'packages/core/session/package.json',
    'apps/cli/package.json',
    'package.json',
    'pnpm-workspace.yaml',
  ])('rejects a bump set carrying %s', path => {
    expect(isBumpOnlyChangeSet([...BUMP_886_FILES, path], [])).toBe(false)
    expect(isBumpOnlyChangeSet([path], [])).toBe(false)
  })

  it('rejects an empty change set so a degenerate diff runs the full CI', () => {
    expect(isBumpOnlyChangeSet([], [])).toBe(false)
  })

  it('honors the bump-only label as the author assertion', () => {
    expect(isBumpOnlyChangeSet(['packages/core/session/src/index.ts'], ['bump-only'])).toBe(true)
    expect(isBumpOnlyChangeSet([], ['bump-only'])).toBe(true)
  })

  it('lets the base-upgrade label win over bump-only and over whitelisted paths', () => {
    expect(isBumpOnlyChangeSet(BUMP_883_FILES, ['base-upgrade'])).toBe(false)
    expect(isBumpOnlyChangeSet(BUMP_883_FILES, ['base-upgrade', 'bump-only'])).toBe(false)
  })
})

describe('isPackSkippableChangeSet', () => {
  it('skips both pack jobs on the recorded bump change sets', () => {
    expect(isPackSkippableChangeSet(BUMP_883_FILES, [])).toBe(true)
    expect(isPackSkippableChangeSet(BUMP_886_FILES, ['bump-only'])).toBe(true)
  })

  it('keeps pack verification for any path outside the whitelist, even under the label', () => {
    expect(isPackSkippableChangeSet([...BUMP_886_FILES, 'packages/core/session/src/index.ts'], ['bump-only'])).toBe(false)
    expect(isPackSkippableChangeSet(['vendor/cordis/src/index.ts'], ['bump-only'])).toBe(false)
    expect(isPackSkippableChangeSet(['patches/npm/dsh-session/package.json'], ['bump-only'])).toBe(false)
    expect(isPackSkippableChangeSet([], ['bump-only'])).toBe(false)
  })

  it('always packs a base-upgrade pull request', () => {
    expect(isPackSkippableChangeSet(BUMP_883_FILES, ['base-upgrade'])).toBe(false)
    expect(isPackSkippableChangeSet(BUMP_883_FILES, ['base-upgrade', 'bump-only'])).toBe(false)
  })
})

interface WorkflowJob {
  name?: string
  if?: string
  needs?: string | string[]
  outputs?: Record<string, string>
  steps?: Array<{ id?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> }>
}

function loadWorkflow(name: string): Record<string, WorkflowJob> {
  const parsed = yaml.load(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')) as { jobs: Record<string, WorkflowJob> }
  return parsed.jobs
}

const SCOPE_RUN = 'node scripts/ci-pr-scope.mjs "$RUNNER_TEMP/changed-files.txt" >> "$GITHUB_OUTPUT"'

describe('ci.yml skip filters', () => {
  const jobs = loadWorkflow('ci.yml')

  it('publishes both classifier outputs from the pr-scope job', () => {
    const scope = jobs['pr-scope']!
    expect(scope.outputs).toEqual({
      'bump-only': '${{ steps.scope.outputs.bump-only }}',
      'pack-skippable': '${{ steps.scope.outputs.pack-skippable }}',
    })
    const step = scope.steps!.find(entry => entry.id === 'scope')!
    expect(step.run).toContain('git fetch --depth=1 origin "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain('git diff --name-only --no-renames "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain(SCOPE_RUN)
    expect(step.env!.PR_LABELS).toBe('${{ toJson(github.event.pull_request.labels.*.name) }}')
  })

  it('gates the contract suite on bump-only with an explicit fail-open clause', () => {
    expect(jobs.contracts!.needs).toBe('pr-scope')
    expect(jobs.contracts!.if).toBe("${{ !cancelled() && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.bump-only != 'true') }}")
    expect(jobs.contracts!.steps!.some(step => step.run === 'pnpm run check:ci:contracts')).toBe(true)
  })

  it('gates the declarations chain on bump-only and keeps the draft condition', () => {
    expect(jobs['declarations-base']!.needs).toBe('pr-scope')
    expect(jobs['declarations-base']!.if).toBe("${{ !cancelled() && !github.event.pull_request.draft && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.bump-only != 'true') }}")
    expect(jobs.declarations!.needs).toEqual(['declarations-base', 'pr-scope'])
    expect(jobs.declarations!.if).toBe("${{ !cancelled() && !github.event.pull_request.draft && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.bump-only != 'true') }}")
    expect(jobs['declarations-verdict']!.needs).toEqual(['declarations', 'pr-scope'])
    expect(jobs['declarations-verdict']!.if).toBe("${{ !cancelled() && !github.event.pull_request.draft && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.bump-only != 'true') }}")
  })
})

describe.each(['release.yml', 'release-vendor.yml'])('%s pack skip filter', name => {
  const jobs = loadWorkflow(name)

  it('runs the classifier only on pull requests and fails pack open otherwise', () => {
    const scope = jobs['pr-scope']!
    expect(scope.if).toBe("${{ github.event_name == 'pull_request' }}")
    expect(scope.outputs).toEqual({
      'bump-only': '${{ steps.scope.outputs.bump-only }}',
      'pack-skippable': '${{ steps.scope.outputs.pack-skippable }}',
    })
    const step = scope.steps!.find(entry => entry.id === 'scope')!
    expect(step.run).toContain('git fetch --depth=1 origin "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain('git diff --name-only --no-renames "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain(SCOPE_RUN)
    expect(jobs.pack!.needs).toBe('pr-scope')
    expect(jobs.pack!.if).toBe("${{ !cancelled() && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.pack-skippable != 'true') }}")
  })
})

it('keeps Dependency layout on every pull request', () => {
  const jobs = loadWorkflow('release.yml')
  expect(jobs.dependencies!.if).toBeUndefined()
  expect(jobs.dependencies!.needs).toBeUndefined()
})

// A head branch cut before the filters landed carries no classifier script in
// its own tree; the merge-ref checkout finds it from the base. Pinning the
// checkout away from head.sha keeps that regression closed.
describe.each(['ci.yml', 'release.yml', 'release-vendor.yml'])('%s pre-filter head survival', name => {
  const jobs = loadWorkflow(name)

  it('runs the classifier from the merge ref, never from a head-only checkout', () => {
    const checkout = jobs['pr-scope']!.steps!.find(step => step.uses?.startsWith('actions/checkout@'))!
    expect(checkout.with?.ref).toBeUndefined()
    expect(checkout.with?.['fetch-depth']).toBe(1)
  })
})

// GitHub skips a job transitively when any needed ancestor fails unless the
// job's own if carries a status function. Every gated job must therefore name
// the classifier result explicitly: a failed pr-scope runs the full CI.
describe.each(['ci.yml', 'release.yml', 'release-vendor.yml'])('%s fail-open coverage', name => {
  const jobs = loadWorkflow(name)
  const gated = name === 'ci.yml' ? ['contracts', 'declarations-base', 'declarations', 'declarations-verdict'] : ['pack']

  it.each(gated)('%s runs when pr-scope does not succeed', job => {
    const condition = jobs[job]!.if!
    expect(condition).toContain('!cancelled()')
    expect(condition).toContain("needs.pr-scope.result != 'success'")
    const needs = jobs[job]!.needs
    const list = Array.isArray(needs) ? needs : [needs]
    expect(list).toContain('pr-scope')
  })
})
