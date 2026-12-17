// @ts-expect-error The classifier is runtime JavaScript without declaration artifacts.
import { isBumpOnlyChangeSet, isDocsOnlyChangeSet, isInstallChainChangeSet, isPackSkippableChangeSet } from './ci-pr-scope.mjs'
// @ts-expect-error The rehearsal entry is runtime JavaScript without declaration artifacts.
import { INSTALL_CHAIN_STATUS_CONTEXT } from './deploy/rehearse-team-image.mjs'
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

/** A docs-only change set: documentation, website, note, root Markdown, and spec files. */
const DOCS_ONLY_FILES = [
  'docs/architecture.md',
  'website/index.md',
  '.agents/notes/implemented/process/2026-12-14-ci-docs-only-skip-filters.md',
  'README.md',
  'scripts/ci-pr-scope.spec.ts',
  'packages/core/session/tests/example.spec.ts',
]

describe('isDocsOnlyChangeSet', () => {
  it('admits documentation, website, note, root-Markdown, and spec-only change sets', () => {
    expect(isDocsOnlyChangeSet(DOCS_ONLY_FILES, [])).toBe(true)
    expect(isDocsOnlyChangeSet(['docs/architecture.md'], [])).toBe(true)
    expect(isDocsOnlyChangeSet(['AGENTS.md'], [])).toBe(true)
    expect(isDocsOnlyChangeSet(['scripts/release/pack.spec.ts'], [])).toBe(true)
    expect(isDocsOnlyChangeSet(['packages/core/session/tests/example.test.ts'], [])).toBe(true)
  })

  it.each([
    'packages/core/session/src/index.ts',
    'packages/bundle/plus/package.json',
    'pnpm-lock.yaml',
    'scripts/run-gates.ts',
    'scripts/ci-pr-scope.mjs',
    '.github/workflows/ci.yml',
    '.agents/skills/dsh-doc/SKILL.md',
    'vendor/im/adapter-telegram/tests/rich.spec.ts',
    'downstream/packages/plugins/knowledge-base/tests/example.spec.ts',
    'packages/core/session/README.md',
  ])('rejects a docs set carrying %s', path => {
    expect(isDocsOnlyChangeSet([...DOCS_ONLY_FILES, path], [])).toBe(false)
    expect(isDocsOnlyChangeSet([path], [])).toBe(false)
  })

  it('rejects an empty change set so a degenerate diff runs the full checks', () => {
    expect(isDocsOnlyChangeSet([], [])).toBe(false)
  })

  it('has no label shortcut: the bump-only label does not assert docs-only', () => {
    expect(isDocsOnlyChangeSet(['packages/core/session/src/index.ts'], ['bump-only'])).toBe(false)
    expect(isDocsOnlyChangeSet([], ['bump-only'])).toBe(false)
  })

  it('lets the base-upgrade label win over whitelisted paths', () => {
    expect(isDocsOnlyChangeSet(DOCS_ONLY_FILES, ['base-upgrade'])).toBe(false)
  })
})

/**
 * The install-chain path list of governance proposal B: every path the team image's
 * install chain consumes. Each admitted path is pinned individually so a classifier
 * edit cannot quietly drop one; the rejected neighbors pin the detection boundary.
 */
const INSTALL_CHAIN_FILES = [
  'packages/bundle/plus/src/apply.ts',
  'packages/bundle/plus/src/profile.ts',
  'packages/bundle/plus/src/profile-pnpmfile.ts',
  'packages/bundle/plus/tests/install-merge.spec.ts',
  'packages/bundle/plus/profile-lockfile/intranet-team/pnpm-lock.yaml',
  'packages/bundle/plus/profile-lockfile/personal/package.json',
  'scripts/release/generate-profile-lockfile.mjs',
  'scripts/release/generate-profile-lockfile.spec.ts',
  'scripts/deploy/build-personal-release.sh',
  'scripts/deploy/build-release-scripts.spec.ts',
  'images/workspace/context/apply-plus.sh',
  'images/workspace/context/Dockerfile.plus-cli-src',
]

describe('isInstallChainChangeSet', () => {
  it.each(INSTALL_CHAIN_FILES)('admits the install-chain path %s', path => {
    expect(isInstallChainChangeSet([path], [])).toBe(true)
  })

  it('admits a mixed set: one install-chain path beside unrelated files still requires the rehearsal', () => {
    expect(isInstallChainChangeSet(['docs/architecture.md', 'packages/bundle/plus/src/apply.ts', 'README.md'], [])).toBe(true)
  })

  it.each([
    'packages/bundle/plus/src/cli.ts',
    'packages/bundle/plus/src/manifest.ts',
    'packages/bundle/plus/tests/apply.spec.ts',
    'packages/bundle/plus/package.json',
    'packages/bundle/plus/patches/residual-packages-session-query-session-query.patch',
    'scripts/release/publish-plus.mjs',
    'scripts/release/rehearse-release.mjs',
    'scripts/deploy/rehearse-team-image.mjs',
    'images/workspace/context/Dockerfile',
    'images/workspace/context/Dockerfile.runtime-cli',
    'images/workspace/scripts/build-workspace-final.sh',
    'images/workspace/scripts/prepare-inputs.sh',
    'images/workspace/inputs.lock.json',
    'docs/architecture.md',
    'pnpm-lock.yaml',
  ])('rejects the neighboring path %s', path => {
    expect(isInstallChainChangeSet([path], [])).toBe(false)
  })

  it('rejects an empty change set', () => {
    expect(isInstallChainChangeSet([], [])).toBe(false)
  })

  it('lets the base-upgrade label require the rehearsal: a source-base advance re-runs the image source install', () => {
    expect(isInstallChainChangeSet(['docs/architecture.md'], ['base-upgrade'])).toBe(true)
    expect(isInstallChainChangeSet([], ['base-upgrade'])).toBe(true)
  })

  it('honors the install-chain label as the author assertion for an off-list install surface', () => {
    expect(isInstallChainChangeSet(['images/workspace/scripts/build-workspace-final.sh'], ['install-chain'])).toBe(true)
  })

  it('does not let bump-only hide a listed install-chain path', () => {
    expect(isInstallChainChangeSet(['packages/bundle/plus/src/apply.ts'], ['bump-only'])).toBe(true)
    expect(isInstallChainChangeSet(['packages/bundle/plus/profile-lockfile/team/pnpm-lock.yaml'], ['bump-only'])).toBe(true)
  })
})

interface WorkflowJob {
  name?: string
  if?: string
  needs?: string | string[]
  outputs?: Record<string, string>
  permissions?: Record<string, string>
  steps?: Array<{ id?: string; name?: string; if?: string; uses?: string; run?: string; env?: Record<string, string>; with?: Record<string, unknown> }>
}

function loadWorkflow(name: string): Record<string, WorkflowJob> {
  const parsed = yaml.load(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')) as { jobs: Record<string, WorkflowJob> }
  return parsed.jobs
}

const SCOPE_RUN = 'node scripts/ci-pr-scope.mjs "$RUNNER_TEMP/changed-files.txt" >> "$GITHUB_OUTPUT"'

describe('ci.yml skip filters', () => {
  const jobs = loadWorkflow('ci.yml')

  it('publishes every classifier output from the pr-scope job', () => {
    const scope = jobs['pr-scope']!
    expect(scope.outputs).toEqual({
      'bump-only': '${{ steps.scope.outputs.bump-only }}',
      'docs-only': '${{ steps.scope.outputs.docs-only }}',
      'pack-skippable': '${{ steps.scope.outputs.pack-skippable }}',
      'install-chain': '${{ steps.scope.outputs.install-chain }}',
    })
    const step = scope.steps!.find(entry => entry.id === 'scope')!
    expect(step.run).toContain('git fetch --depth=1 origin "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain('git diff --name-only --no-renames "$BASE_SHA" "$HEAD_SHA"')
    expect(step.run).toContain(SCOPE_RUN)
    expect(step.env!.PR_LABELS).toBe('${{ toJson(github.event.pull_request.labels.*.name) }}')
  })

  it('gates the checks job on bump-only with an explicit fail-open clause', () => {
    expect(jobs.checks!.needs).toBe('pr-scope')
    expect(jobs.checks!.if).toBe("${{ !cancelled() && (needs.pr-scope.result != 'success' || needs.pr-scope.outputs.bump-only != 'true') }}")
    expect(jobs.checks!.steps!.some(step => step.run === 'pnpm run verify:plus-governance')).toBe(true)
    expect(jobs.checks!.steps!.some(step => step.run === 'pnpm run verify-package-dependencies')).toBe(true)
    expect(jobs.checks!.steps!.some(step => step.run?.includes('scripts/typecheck-changed.ts') === true)).toBe(true)
  })

  it('skips the dependency-policy and typecheck steps on docs-only, keeping governance', () => {
    const steps = jobs.checks!.steps!
    const dependency = steps.find(step => step.run === 'pnpm run verify-package-dependencies')!
    const typecheck = steps.find(step => step.run?.includes('scripts/typecheck-changed.ts') === true)!
    const governance = steps.find(step => step.run === 'pnpm run verify:plus-governance')!
    const testGovernance = steps.find(step => step.name === 'Verify test governance')!
    expect(dependency.if).toBe("${{ needs.pr-scope.outputs.docs-only != 'true' }}")
    expect(typecheck.if).toBe("${{ needs.pr-scope.outputs.docs-only != 'true' }}")
    expect(governance.if).toBeUndefined()
    expect(testGovernance.if).toBeUndefined()
    expect(testGovernance.run).toContain('pnpm run verify-verify-kit-usage')
    expect(testGovernance.run).toContain('pnpm run test:lint')
  })
})

describe('ci.yml install-chain rehearsal publisher', () => {
  const jobs = loadWorkflow('ci.yml')

  it('posts the shared context from the pr-scope job with statuses write', () => {
    const scope = jobs['pr-scope']!
    expect(scope.permissions).toEqual({ 'contents': 'read', 'statuses': 'write' })
    const step = scope.steps!.find(entry => entry.name === 'Publish the install-chain rehearsal status')!
    expect(step.env!.GH_TOKEN).toBe('${{ github.token }}')
    expect(step.env!.HEAD_SHA).toBe('${{ github.event.pull_request.head.sha }}')
    expect(step.env!.INSTALL_CHAIN).toBe('${{ steps.scope.outputs.install-chain }}')
    expect(step.run).toContain("context='" + INSTALL_CHAIN_STATUS_CONTEXT + "'")
    expect(step.run).toContain('repos/${{ github.repository }}/statuses/$HEAD_SHA')
  })

  it('keeps install-chain PRs pending for the local rehearsal and passes every other PR', () => {
    const step = jobs['pr-scope']!.steps!.find(entry => entry.name === 'Publish the install-chain rehearsal status')!
    expect(step.run).toContain('if [ "$INSTALL_CHAIN" = "true" ]; then')
    expect(step.run).toContain('state=pending')
    expect(step.run).toContain('scripts/deploy/rehearse-team-image.mjs --post-status')
    expect(step.run).toContain('state=success')
    expect(step.run).toContain('not install-chain')
  })

  it('runs no heavy image work on the hosted pipeline: the rehearsal stays local under serial-heavy', () => {
    for (const job of Object.values(jobs)) {
      for (const step of job.steps ?? []) {
        const run = step.run ?? ''
        // The pending description names the rehearsal entry as guidance; an invocation would
        // execute it. Pin that no step executes the entry, the image build, or any docker work.
        expect(run).not.toMatch(/node\s+scripts\/deploy\/rehearse-team-image\.mjs/u)
        expect(run).not.toContain('build-workspace-final.sh ')
        expect(run).not.toMatch(/docker\s+(build|run|buildx)/u)
      }
    }
  })
})

describe.each(['release.yml', 'release-vendor.yml'])('%s manual trigger posture', name => {
  it('triggers on workflow_dispatch only (no pull_request or push)', () => {
    const parsed = yaml.load(readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), 'utf8')) as {
      on: Record<string, unknown>
    }
    expect(Object.keys(parsed.on)).toEqual(['workflow_dispatch'])
  })
})

// A head branch cut before the filters landed carries no classifier script in
// its own tree; the merge-ref checkout finds it from the base. Pinning the
// checkout away from head.sha keeps that regression closed.
describe('ci.yml pre-filter head survival', () => {
  const jobs = loadWorkflow('ci.yml')

  it('runs the classifier from the merge ref, never from a head-only checkout', () => {
    const checkout = jobs['pr-scope']!.steps!.find(step => step.uses?.startsWith('actions/checkout@'))!
    expect(checkout.with?.ref).toBeUndefined()
    expect(checkout.with?.['fetch-depth']).toBe(1)
  })
})

// GitHub skips a job transitively when any needed ancestor fails unless the
// job's own if carries a status function. Every gated job must therefore name
// the classifier result explicitly: a failed pr-scope runs checks.
describe('ci.yml fail-open coverage', () => {
  const jobs = loadWorkflow('ci.yml')

  it('checks runs when pr-scope does not succeed', () => {
    const condition = jobs.checks!.if!
    expect(condition).toContain('!cancelled()')
    expect(condition).toContain("needs.pr-scope.result != 'success'")
    const needs = jobs.checks!.needs
    const list = Array.isArray(needs) ? needs : [needs]
    expect(list).toContain('pr-scope')
  })
})
