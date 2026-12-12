// @ts-expect-error The packager is runtime JavaScript without declaration artifacts.
import { PACKAGED_FILES, PATCHED_WORKSPACES, STRIPPED_FIELDS, rewriteTypertOwnership } from './package-patched-official.mjs'
import { existsSync, globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../..', import.meta.url))

interface DistributionPatchEntry {
  id: string
  file: string
  target: {
    kind: string
    packages?: string[]
    republish?: boolean
  }
}

interface DistributionManifest {
  dshPlus: {
    patchSet: {
      entries: DistributionPatchEntry[]
    }
  }
}

function readDistribution(): DistributionManifest {
  return JSON.parse(readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8')) as DistributionManifest
}

function workspaceByPackageName(): Map<string, string> {
  const manifests = globSync(
    ['apps/*/package.json', 'packages/*/*/package.json', 'vendor/*/package.json', 'vendor/im/*/package.json', 'python/*/package.json'],
    { cwd: root },
  )
  const mapping = new Map<string, string>()
  for (const manifestPath of manifests) {
    const manifest = JSON.parse(readFileSync(join(root, manifestPath), 'utf8')) as { name?: string }
    if (typeof manifest.name === 'string' && manifest.name !== '') {
      mapping.set(manifest.name, dirname(manifestPath).replaceAll('\\', '/'))
    }
  }
  return mapping
}

function workspaceOfPath(filePath: string): string | undefined {
  const parts = filePath.split('/')
  if (parts[0] === 'apps' && parts.length >= 3) return parts.slice(0, 2).join('/')
  if (parts[0] === 'packages' && parts.length >= 4) return parts.slice(0, 3).join('/')
  if ((parts[0] === 'vendor' || parts[0] === 'python') && parts.length >= 3) return parts.slice(0, 2).join('/')
  return undefined
}

/**
 * Every repository workspace the active `dshPlus.patchSet` declares for republishing.
 *
 * @returns sorted repository-relative workspace paths.
 */
function workspacesThePatchesModify(): string[] {
  const byName = workspaceByPackageName()
  const derived = new Set<string>()
  for (const entry of readDistribution().dshPlus.patchSet.entries) {
    if (entry.target.kind !== 'dsh-source' || entry.target.republish === false) continue
    for (const packageName of entry.target.packages ?? []) {
      const workspace = byName.get(packageName)
      if (workspace === undefined) {
        throw new Error('dshPlus.patchSet entry ' + entry.id + ' names unknown workspace package ' + packageName)
      }
      derived.add(workspace)
    }
  }
  return [...derived].sort()
}

describe('PACKAGED_FILES', () => {
  it('carries every payload a published workspace declares', () => {
    // The built web frontend is its \`dist\` directory, a bundle's composition is its
    // \`cordis.patch.yml\`, and a preset package's payload is its \`presets\` tree. Omitting any
    // published a package whose own \`files\` list promised content it did not contain — the
    // server answered 404 for every page, and a bundle installed without mounting. Every
    // manifest looked correct.
    for (const entry of ['dist', 'lib', 'presets', 'skills', 'cordis.patch.yml']) {
      expect(PACKAGED_FILES).toContain(entry)
    }
  })

  it('names entries literally rather than by pattern', () => {
    // The copy skips a source the workspace lacks, so a typo publishes a short package
    // in silence; a glob would make that failure impossible to see at review time.
    for (const entry of PACKAGED_FILES) {
      expect(entry).not.toContain('*')
      expect(entry).not.toMatch(/^!/u)
    }
  })
})

describe('PATCHED_WORKSPACES', () => {
  it('matches the workspaces the declared patches modify', () => {
    // A hand-written list drifts: retired entries linger or new patch targets are omitted.
    // Derive the expected list from dshPlus.patchSet and assert patch file diff headers stay
    // covered by each entry's declared target.packages.
    const byName = workspaceByPackageName()
    const undeclared: string[] = []
    for (const entry of readDistribution().dshPlus.patchSet.entries) {
      if (entry.target.kind !== 'dsh-source') continue
      const patchFile = join(root, 'packages/bundle/plus', entry.file)
      expect(existsSync(patchFile)).toBe(true)
      const declaredWorkspaces = new Set((entry.target.packages ?? []).map(name => byName.get(name)))
      const content = readFileSync(patchFile, 'utf8')
      for (const match of content.matchAll(/diff --git a\/([^\s]+)/gu)) {
        const workspace = match[1] === undefined ? undefined : workspaceOfPath(match[1])
        if (workspace !== undefined && !declaredWorkspaces.has(workspace)) {
          undeclared.push(entry.id + ' -> ' + workspace)
        }
      }
    }
    expect(undeclared).toEqual([])
    expect([...(PATCHED_WORKSPACES as string[])].sort()).toEqual(workspacesThePatchesModify())
  })

  it('is referenced by an override for every patched workspace', () => {
    // Repackaging a workspace produces @sparkelf/dsh-*; nothing installs it until the
    // distribution's overrides name it. A workspace present here but absent there ships a
    // package no consumer receives, which is how three source patches reached the source
    // checkout and never reached a registry installation.
    const distribution = JSON.parse(
      readFileSync(join(root, 'packages/bundle/plus/package.json'), 'utf8'),
    ) as {
      dshPlus: {
        patchSet: { entries: Array<{ target: { kind: string; packages?: string[]; republish?: boolean } }> }
      }
    }
    // The redirect is derived from the patch set, so the republished workspace has to appear
    // among the packages a source patch names. The workspace's own name is the key.
    const overridden = new Set(
      distribution.dshPlus.patchSet.entries
        .filter(entry => entry.target.kind === 'dsh-source' && entry.target.republish !== false)
        .flatMap(entry => entry.target.packages ?? []),
    )
    // The packaged name is the workspace's own manifest name, not a path join: apps/web
    // publishes as @deepseek-ai/dsh-web-frontend and packages/bundle/web-app as
    // @deepseek-ai/dsh-web-app. Reading the manifest is what keeps this check honest.
    const missing = [...(PATCHED_WORKSPACES as string[])].filter((workspace) => {
      const manifest = JSON.parse(readFileSync(join(root, workspace, 'package.json'), 'utf8')) as { name?: string }
      const name = manifest.name
      if (name === undefined) return true
      const spec = overridden.has(name)
      return !spec
    })
    expect(missing).toEqual([])
  })
})

describe('STRIPPED_FIELDS', () => {
  it('keeps the manifest fields that register a package', () => {
    // \`dsh.client\` is a browser module's registration. Dropping it published twenty
    // packages that installed cleanly and never loaded, so the model selector and the
    // settings panels did not appear while every other check passed.
    expect(STRIPPED_FIELDS).not.toContain('dsh')
    for (const field of ['devDependencies', 'scripts', 'private']) {
      expect(STRIPPED_FIELDS).toContain(field)
    }
  })
})

describe('republish TYPERT ownership', () => {
  it('new-base loader refuses a manifest whose owning package differs from the exporter', async () => {
    const { validateTypertManifest } = await import('../../packages/typert/loader/src/index.ts')
    // The republished package exports under @sparkelf; a manifest still naming the official
    // scope is the defect that broke the RPC gateway. The loader must refuse it.
    expect(() => validateTypertManifest('@sparkelf/dsh-demo', { package: '@deepseek-ai/dsh-demo', face: 'host', schemas: [] }))
      .toThrow(/must be owned by the package that exports it/u)
    // A manifest renamed onto the republished scope registers.
    // A manifest renamed onto the republished scope passes the ownership check (it may fail
    // later structural validations, but never the ownership refusal the defect caused).
    expect(() => validateTypertManifest('@sparkelf/dsh-demo', { package: '@sparkelf/dsh-demo', face: 'host', schemas: [], model: { services: [], events: [], objects: [] } })).not.toThrow(/must be owned by the package that exports it/u)
  })
  it('rewriteTypertOwnership renames the manifest package onto the republished scope', () => {
    const dir = mkdtempSync(join(tmpdir(), 'typert-own-'))
    try {
      mkdirSync(join(dir, 'lib'), { recursive: true })
      writeFileSync(join(dir, 'lib', 'typert.host.js'), "export const m = {\n  package: '@deepseek-ai/dsh-demo',\n  face: 'host',\n}\n")
      writeFileSync(join(dir, 'lib', 'typert.remote-client.js'), "export const m = {\n  package: '@deepseek-ai/dsh-demo',\n}\n")
      rewriteTypertOwnership(dir, '@deepseek-ai/dsh-demo', '@sparkelf/dsh-demo')
      expect(readFileSync(join(dir, 'lib', 'typert.host.js'), 'utf8')).toContain("package: '@sparkelf/dsh-demo'")
      expect(readFileSync(join(dir, 'lib', 'typert.remote-client.js'), 'utf8')).toContain("package: '@sparkelf/dsh-demo'")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
