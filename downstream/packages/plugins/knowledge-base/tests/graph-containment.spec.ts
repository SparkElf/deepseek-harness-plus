import { mkdtemp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createKnowledgeGraphTools, type KnowledgeGraphToolHost } from '../src/graphTools.ts'
import { loadGraph, type GraphManifest } from '../src/graphModel.ts'
import { exportGraphJson } from '../src/graphStore.ts'
import { projectGraphJsonScope } from '../src/graphJsonProjection.ts'
import type { KnowledgeGraphNode } from '../src/graphTypes.ts'
import {
  SCENE_TREE_MAX_DEPTH,
  containmentAncestors,
  containmentTree,
  isContainmentEdgeType,
  validateContainmentEdge,
} from '../src/graphContainment.ts'

const roots: string[] = []
const fakeExec = {} as never
async function tempRoot(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'kb-graph-containment-'))
  roots.push(directory)
  return directory
}
afterEach(async () => {
  await Promise.all(roots.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

const edge = (id: string, from: string, to: string, type = 'has_subscene') => ({ id, from, to, type })

describe('containment tree invariants (pure validator)', () => {
  it('reserves has_subscene and passes free-form relation types through', () => {
    expect(isContainmentEdgeType('has_subscene')).toBe(true)
    expect(isContainmentEdgeType('has_member')).toBe(false)
    expect(isContainmentEdgeType('related_to')).toBe(false)
    // A non-containment type is never tree-validated, even if it loops.
    expect(validateContainmentEdge([edge('e1', 'a', 'b', 'related_to')], edge('e2', 'b', 'a', 'related_to'))).toEqual({ ok: true, warnings: [] })
  })

  it('refuses a self-loop', () => {
    const result = validateContainmentEdge([], edge('e1', 'a', 'a'))
    expect(result).toMatchObject({ ok: false, code: 'self-loop' })
  })

  it('refuses a cycle (child becoming its own ancestor)', () => {
    const existing = [edge('e1', 'root', 'child'), edge('e2', 'child', 'grand')]
    expect(validateContainmentEdge(existing, edge('e3', 'grand', 'root'))).toMatchObject({ ok: false, code: 'cycle' })
    expect(validateContainmentEdge(existing, edge('e3', 'child', 'root'))).toMatchObject({ ok: false, code: 'cycle' })
    // A root → grand "shortcut" would give grand a second parent: refused too.
    expect(validateContainmentEdge(existing, edge('e3', 'root', 'grand'))).toMatchObject({ ok: false, code: 'multiple-parents' })
  })

  it('refuses multiple parents within the containment family', () => {
    const existing = [edge('e1', 'root-a', 'child')]
    expect(validateContainmentEdge(existing, edge('e2', 'root-b', 'child'))).toMatchObject({ ok: false, code: 'multiple-parents' })
    // Re-adding the same parent under a new edge id is a duplicate containment edge.
    expect(validateContainmentEdge(existing, edge('e2', 'root-a', 'child'))).toMatchObject({ ok: false, code: 'multiple-parents' })
    // A different child under the same parent is fine.
    expect(validateContainmentEdge(existing, edge('e2', 'root-a', 'other'))).toMatchObject({ ok: true })
    // A non-containment edge to the same child does not count as a parent.
    expect(validateContainmentEdge([edge('e1', 'root-a', 'child', 'related_to')], edge('e2', 'root-b', 'child'))).toMatchObject({ ok: true })
  })

  it('excludes the candidate edge id so kg_set can re-validate a type change', () => {
    const existing = [edge('e1', 'root', 'child'), edge('e2', 'child', 'grand')]
    // Changing e2 to a different type re-validates without fighting itself.
    expect(validateContainmentEdge(existing, { ...edge('e2', 'child', 'grand'), type: 'related_to' })).toEqual({ ok: true, warnings: [] })
    // Turning e1 into root→grand while e2 (child→grand) exists: grand already has parent child.
    expect(validateContainmentEdge(existing, edge('e1', 'root', 'grand'))).toMatchObject({ ok: false, code: 'multiple-parents' })
  })

  it('warns (never refuses) beyond the soft depth guard', () => {
    // Chain n0→n1→…→n7 already spans the guard; n7→n8 exceeds it.
    const chain = Array.from({ length: SCENE_TREE_MAX_DEPTH - 1 }, (_, index) => edge(`e${String(index)}`, `n${String(index)}`, `n${String(index + 1)}`))
    const result = validateContainmentEdge(chain, edge('deep', `n${String(SCENE_TREE_MAX_DEPTH - 1)}`, `n${String(SCENE_TREE_MAX_DEPTH)}`))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.warnings).toHaveLength(1)
      expect(result.warnings[0]).toContain('soft guard')
    }
    // At the guard exactly: no warning.
    const shortChain = chain.slice(0, SCENE_TREE_MAX_DEPTH - 2)
    expect(validateContainmentEdge(shortChain, edge('ok', `n${String(SCENE_TREE_MAX_DEPTH - 2)}`, `n${String(SCENE_TREE_MAX_DEPTH - 1)}`))).toEqual({ ok: true, warnings: [] })
  })

  it('projects parent/children and walks ancestors cycle-safely', () => {
    const tree = containmentTree([edge('e1', 'root', 'child'), edge('e2', 'child', 'grand'), edge('e3', 'root', 'other')])
    expect(tree.parentOf.get('child')).toBe('root')
    expect(tree.childrenOf.get('root')).toEqual(['child', 'other'])
    expect(containmentAncestors(tree, 'grand')).toEqual(['child', 'root'])
    // Legacy cyclic data must not hang the walk.
    const cyclic = containmentTree([edge('e1', 'a', 'b'), edge('e2', 'b', 'a')])
    expect(containmentAncestors(cyclic, 'a').length).toBeLessThanOrEqual(2)
  })
})

// ---------------------------------------------------------------------------
// kg_add / kg_set integration: the write surface enforces the same invariants
// ---------------------------------------------------------------------------

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, content, 'utf8')
}

function nodeDocument(id: string, title: string): string {
  return ['---', `id: ${id}`, 'type: topic', `title: ${title}`, 'authority: advisory',
    'internalizable: true', 'origin: human', 'reviewStatus: draft', 'tags: []', 'sourceRefs: []', '---', '正文'].join('\n')
}

function memManifest(nodes: string[], edges: Array<{ id: string; from: string; to: string; type: string }>): GraphManifest {
  return {
    schemaVersion: 1,
    id: 'mem',
    name: '场景树图谱',
    scope: 'personal:u1',
    version: 2,
    status: 'draft',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    tags: [],
    visibility: 'private',
    nodes: nodes.map(id => ({ id, path: `scenes/${id}.md` })),
    edges,
  }
}

async function writeMemGraph(root: string, nodes: string[], edges: Array<{ id: string; from: string; to: string; type: string }>): Promise<string> {
  const scope = join(root, 'personal', 'u1')
  await write(join(scope, '.graphs', 'mem', 'graph.json'), JSON.stringify(memManifest(nodes, edges), null, 2) + '\n')
  for (const id of nodes) await write(join(scope, 'scenes', `${id}.md`), nodeDocument(id, id))
  return scope
}

function makeHost(root: string) {
  const toActual = (relPath: string): string => {
    const clean = relPath.replace(/^\/+/u, '')
    if (clean === 'personal' || clean.startsWith('personal/')) {
      const rest = clean.slice('personal'.length).replace(/^\//u, '')
      if (rest === 'u1' || rest.startsWith('u1/')) return join(root, clean)
      return join(root, 'personal', 'u1', rest)
    }
    return join(root, clean)
  }
  const host: KnowledgeGraphToolHost = {
    listGraphs: async () => {
      const scope = join(root, 'personal', 'u1')
      const entries = await readdir(join(scope, '.graphs'), { withFileTypes: true }).catch(() => [])
      const graphs: KnowledgeGraphNode[] = []
      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith('.')) continue
        try {
          const loaded = await loadGraph(scope, entry.name)
          graphs.push(...projectGraphJsonScope({ key: 'personal', viewBase: 'personal', actualBase: 'personal/u1', graphs: [loaded] }))
        } catch { /* not a readable graph */ }
      }
      return graphs
    },
    readText: async viewPath => readFile(toActual(viewPath), 'utf8'),
    resolveCaller: async () => ({ userId: 'u1', label: '测试用户' }),
    canWrite: async () => true,
    statEntry: async (relPath) => {
      try {
        const info = await stat(toActual(relPath))
        return info.isDirectory() ? { kind: 'directory' } : { kind: 'file', size: info.size }
      } catch {
        return undefined
      }
    },
    actualPathOf: async (viewRelPath) => toActual(viewRelPath),
    createEntry: async (relPath, createOptions) => {
      const full = toActual(relPath)
      if (createOptions.directory) {
        await mkdir(full, { recursive: true })
        return { relPath, kind: 'directory' }
      }
      await mkdir(dirname(full), { recursive: true })
      await writeFile(full, createOptions.content ?? '', { encoding: 'utf8', flag: 'wx' })
      return { relPath, kind: 'file' }
    },
    overwriteFile: async (relPath, content) => { await writeFile(toActual(relPath), content, 'utf8') },
    moveEntry: async (from, to) => {
      const source = toActual(from)
      const destination = toActual(to)
      let taken = true
      try { await stat(destination) } catch (error) {
        if ((error as { code?: string }).code === 'ENOENT') taken = false
        else throw error
      }
      if (taken) throw new Error('destination already exists: ' + to)
      await mkdir(dirname(destination), { recursive: true })
      await rename(source, destination)
      return { from, to }
    },
    refreshView: async () => ({}),
    viewDir: userId => join(root, 'state', userId),
    appendAudit: async () => {},
  }
  return host
}

const execute = async (host: KnowledgeGraphToolHost, name: string, args: Record<string, unknown>) => {
  const definition = createKnowledgeGraphTools(host).find(tool => tool.name === name)
  if (definition === undefined) throw new Error(`missing tool ${name}`)
  return definition.execute(args, fakeExec) as Promise<Record<string, any>>
}

async function manifestOf(scope: string): Promise<Record<string, any>> {
  const exported = await exportGraphJson(join(scope, '.graphs', 'mem'))
  if (exported !== undefined) return JSON.parse(exported)
  return JSON.parse(await readFile(join(scope, '.graphs', 'mem', 'graph.json'), 'utf8'))
}

describe('kg_add/kg_set enforce containment invariants at write time', () => {
  it('adds a has_subscene edge (draft then confirm) and keeps the manifest valid', async () => {
    const root = await tempRoot()
    const scope = await writeMemGraph(root, ['scene-root', 'scene-child'], [])
    const host = makeHost(root)
    const draft = await execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'sub-1',
      from: 'scene-root', to: 'scene-child', type: 'has_subscene',
    })
    expect(draft).toMatchObject({ ok: true, draft: true, kind: 'edge', type: 'has_subscene' })
    expect((await manifestOf(scope)).edges).toHaveLength(0)
    const result = await execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'sub-1',
      from: 'scene-root', to: 'scene-child', type: 'has_subscene', confirm: true,
    })
    expect(result).toMatchObject({ ok: true, kind: 'edge', id: 'sub-1' })
    const manifest = await manifestOf(scope)
    expect(manifest.edges).toContainEqual(expect.objectContaining({ id: 'sub-1', from: 'scene-root', to: 'scene-child', type: 'has_subscene' }))
    expect(validateGraphIssues(await loadGraph(scope, 'mem'))).toEqual([])
  })

  it('refuses self-loop, cycle and multiple parents without touching the manifest', async () => {
    const root = await tempRoot()
    const scope = await writeMemGraph(root, ['scene-a', 'scene-b', 'scene-c'], [
      { id: 'sub-1', from: 'scene-a', to: 'scene-b', type: 'has_subscene' },
    ])
    const host = makeHost(root)
    const before = await manifestOf(scope)
    // Self-loop (the generic from===to guard fires first).
    await expect(execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'bad-1', from: 'scene-a', to: 'scene-a', type: 'has_subscene', confirm: true,
    })).rejects.toThrow(/different nodes|itself/i)
    // Cycle: b→a would close the loop a→b→a.
    await expect(execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'bad-2', from: 'scene-b', to: 'scene-a', type: 'has_subscene', confirm: true,
    })).rejects.toThrow(/cycle/i)
    // Multiple parents: c already… b has parent a; a second parent for b is refused.
    await expect(execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'bad-3', from: 'scene-c', to: 'scene-b', type: 'has_subscene', confirm: true,
    })).rejects.toThrow(/single parent/i)
    expect(await manifestOf(scope)).toEqual(before)
  })

  it('returns a depth warning (soft guard) without refusing the write', async () => {
    const root = await tempRoot()
    const nodes = Array.from({ length: SCENE_TREE_MAX_DEPTH + 1 }, (_, index) => `n${String(index)}`)
    // Existing chain n0→…→n7 spans the guard exactly (8 nodes); n8 is unlinked.
    const chain = nodes.slice(0, SCENE_TREE_MAX_DEPTH - 1).map((id, index) => ({ id: `e${String(index)}`, from: id, to: nodes[index + 1]!, type: 'has_subscene' }))
    const scope = await writeMemGraph(root, nodes, chain)
    const host = makeHost(root)
    // The chain already spans the guard; extending it one more level warns.
    const result = await execute(host, 'kg_add', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'deep', from: nodes[nodes.length - 2]!, to: nodes[nodes.length - 1]!, type: 'has_subscene', confirm: true,
    })
    expect(result.ok).toBe(true)
    expect(result.warnings?.[0]).toContain('soft guard')
    expect((await manifestOf(scope)).edges.some((item: { id: string }) => item.id === 'deep')).toBe(true)
  })

  it('kg_set re-validates a type change into the containment family', async () => {
    const root = await tempRoot()
    const scope = await writeMemGraph(root, ['scene-a', 'scene-b'], [
      { id: 'sub-1', from: 'scene-a', to: 'scene-b', type: 'has_subscene' },
      { id: 'rel-1', from: 'scene-b', to: 'scene-a', type: 'related_to' },
    ])
    const host = makeHost(root)
    // Turning rel-1 into has_subscene would create a cycle and a second parent.
    await expect(execute(host, 'kg_set', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'rel-1', type: 'has_subscene', confirm: true,
    })).rejects.toThrow(/cycle|single parent/i)
    expect((await manifestOf(scope)).edges.find((item: { id: string }) => item.id === 'rel-1').type).toBe('related_to')
    // A legal type change (dropping containment) passes.
    const ok = await execute(host, 'kg_set', {
      graph: 'personal/.graphs/mem', kind: 'edge', id: 'sub-1', type: 'related_to', confirm: true,
    })
    expect(ok).toMatchObject({ ok: true, after: { type: 'related_to' } })
  })
})

function validateGraphIssues(loaded: { issues: Array<{ severity: string }> }): string[] {
  return loaded.issues.filter(issue => issue.severity === 'error').map(issue => JSON.stringify(issue))
}
