import { describe, expect, it } from 'vitest'

import { selectTypecheckScope } from './typecheck-changed.ts'

describe('selectTypecheckScope', () => {
  it('skips an empty change', () => {
    expect(selectTypecheckScope([])).toEqual({ mode: 'skip', projects: [] })
  })

  it('skips a documentation-only change', () => {
    const paths = [
      'docs/architecture.md',
      'website/index.md',
      '.agents/notes/implemented/architecture/example.md',
      'packages/client/ui-sidebar/README.md',
      'packages/client/ui-sidebar/README.i18n.yaml',
      'snapshots/session/headless.snapshot.ts.md',
      '.github/workflows/ci.yml',
      'packages/client/ui-theme/src/styles/logo.svg',
    ]
    expect(selectTypecheckScope(paths)).toEqual({ mode: 'skip', projects: [] })
  })

  it('focuses on the package projects a source change touches', () => {
    const paths = [
      'packages/client/ui-sidebar/src/client/index.ts',
      'packages/client/ui-sidebar/src/client/panel.tsx',
      'packages/client/ui-theme/src/styles/token.css',
    ]
    expect(selectTypecheckScope(paths)).toEqual({
      mode: 'focused',
      projects: ['packages/client/ui-sidebar', 'packages/client/ui-theme'],
    })
  })

  it('focuses on an app project and deduplicates repeated paths', () => {
    const paths = ['apps/web/src/main.tsx', 'apps/web/src/app.tsx', 'apps/cli/src/bin.ts']
    expect(selectTypecheckScope(paths)).toEqual({
      mode: 'focused',
      projects: ['apps/cli', 'apps/web'],
    })
  })

  it('treats a package manifest or tsconfig edit as a focused project change', () => {
    expect(selectTypecheckScope(['packages/client/ui-sidebar/package.json'])).toEqual({
      mode: 'focused',
      projects: ['packages/client/ui-sidebar'],
    })
    expect(selectTypecheckScope(['packages/core/session/tsconfig.json'])).toEqual({
      mode: 'focused',
      projects: ['packages/core/session'],
    })
  })

  it('falls back to the full typecheck when build infrastructure changes', () => {
    for (const path of [
      'scripts/build.ts',
      'tsconfig.base.json',
      'package.json',
      'pnpm-workspace.yaml',
      'vendor/cordis/src/index.ts',
      'native/node-addon-system/src/lib.rs',
      'lefthook.yml',
    ]) {
      expect(selectTypecheckScope([path]).mode).toBe('full')
    }
  })

  it('lets an infrastructure path dominate a mixed change', () => {
    const paths = ['packages/client/ui-sidebar/src/client/index.ts', 'scripts/build.ts']
    expect(selectTypecheckScope(paths)).toEqual({ mode: 'full', projects: [] })
  })

  it('normalizes Windows separators before classifying', () => {
    expect(selectTypecheckScope(['packages\\client\\ui-sidebar\\src\\client\\index.ts'])).toEqual({
      mode: 'focused',
      projects: ['packages/client/ui-sidebar'],
    })
  })

  it('treats an unrecognized top-level directory as infrastructure', () => {
    expect(selectTypecheckScope(['unknown-area/file.ts']).mode).toBe('full')
  })

  it('skips full typecheck for non-TypeScript image, workflow, patch, and deploy assets', () => {
    expect(selectTypecheckScope([
      'scripts/deploy/build-personal-release.sh',
      'scripts/deploy/install-deploy-tools.sh',
      'images/workspace/context/apply-plus.sh',
      '.github/workflows/ci.yml',
      'patches/foo/patch.diff',
    ])).toEqual({ mode: 'skip', projects: [] })
  })
})
