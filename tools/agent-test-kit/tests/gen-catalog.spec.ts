import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { describeCatalogDrift, generateFlowsCatalog } from '../core/gen-catalog.ts'

const tempDirs: string[] = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe('gen-catalog', () => {
  it('scans *.flow.ts AST, extracts JSDoc, signatures, and data-testid hints, and verifies --check', () => {
    const root = mkdtempSync(join(tmpdir(), 'atk-catalog-'))
    tempDirs.push(root)
    mkdirSync(join(root, 'tests/flows'), { recursive: true })

    writeFileSync(
      join(root, 'tests/flows/workspace.flow.ts'),
      `/**
 * Create a new workspace via the sidebar modal.
 * @param ui - UI session.
 * @param name - Workspace display name.
 */
export async function createWorkspace(ui: unknown, name: string): Promise<void> {
  await (ui as any).byTestId('new-workspace-btn').click()
  await (ui as any).byTestId('workspace-name-input').fill(name)
  await (ui as any).locator('[data-testid="workspace-save-btn"]').click()
}

/** Read active workspace title synchronously. */
export const readWorkspaceSelector = (suffix: string): string => {
  return \`[data-testid="workspace-\${suffix}"]\`
}
`,
      'utf8',
    )

    // Missing catalog fails --check
    const missingCheck = generateFlowsCatalog({ projectRoot: root }, { check: true })
    expect(missingCheck.changed).toBe(true)
    expect(describeCatalogDrift(missingCheck)).toContain('missing')

    // Write catalog
    const written = generateFlowsCatalog({ projectRoot: root }, { check: false })
    expect(written.changed).toBe(true)
    expect(written.entries).toHaveLength(2)

    const md = readFileSync(written.catalogPath, 'utf8')
    expect(md).toContain('## workspace (`tests/flows/workspace.flow.ts`)')
    expect(md).toContain('`createWorkspace`')
    expect(md).toContain('Create a new workspace via the sidebar modal.')
    expect(md).toContain('`new-workspace-btn`')
    expect(md).toContain('`workspace-name-input`')
    expect(md).toContain('`workspace-save-btn`')
    expect(md).toContain('`readWorkspaceSelector`')

    // Fresh catalog passes --check
    const cleanCheck = generateFlowsCatalog({ projectRoot: root }, { check: true })
    expect(cleanCheck.changed).toBe(false)

    // Stale catalog fails --check with line diff hint
    writeFileSync(written.catalogPath, `${md}\nstale line\n`, 'utf8')
    const staleCheck = generateFlowsCatalog({ projectRoot: root }, { check: true })
    expect(staleCheck.changed).toBe(true)
    expect(describeCatalogDrift(staleCheck)).toContain('out of date at line')
  })
})
