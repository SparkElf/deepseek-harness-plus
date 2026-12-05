/**
 * The knowledge tree reads: edition caliber, internal-name exclusion, and the
 * display helpers the chips use. Fetch is stubbed at the global boundary the
 * client actually calls.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KbReadClient, displayPath, flattenTree, loadKbTree, type KbTreeNode } from '../src/client/kbTree.ts'

afterEach(() => { vi.unstubAllGlobals() })

/** Stub the knowledge-base routes with one level map and edition flag. */
function stubKb(levels: Record<string, { name: string; relPath: string; isDir: boolean }[]>, backendConfigured: boolean): void {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const path = new URL(url).pathname
    const body = JSON.parse(init?.body ?? '{}') as Record<string, unknown>
    const reply = (payload: unknown): { ok: boolean; json: () => Promise<unknown> } => ({ ok: true, json: async () => payload })
    if (path.endsWith('/knowledge-base/api/config')) return reply({ backendConfigured })
    if (path.endsWith('/knowledge-base/api/status')) return reply({ caller: { userId: 'local' } })
    if (path.endsWith('/knowledge-base/api/list')) return reply({ entries: levels[String(body.path ?? '')] ?? [], permissionsResolved: true })
    throw new Error(`unexpected fetch ${path}`)
  }))
}

const node = (path: string, isDir: boolean, children: KbTreeNode[] = []): KbTreeNode => ({
  path, name: path.split('/').pop() as string, isDir, children,
})

describe('loadKbTree', () => {
  it('personal edition loads the owner children as the top level and skips internal folders', async () => {
    stubKb({
      'personal/local': [
        { name: '演示', relPath: 'personal/local/演示', isDir: true },
        { name: '知识图谱', relPath: 'personal/local/知识图谱', isDir: true },
        { name: '_trash', relPath: 'personal/local/_trash', isDir: true },
      ],
      'personal/local/演示': [{ name: 'a.md', relPath: 'personal/local/演示/a.md', isDir: false }],
    }, false)
    const tree = await loadKbTree(new KbReadClient())
    expect(tree.ownerRoot).toBe('personal/local')
    expect(tree.roots.map(row => row.path)).toEqual(['personal/local/演示'])
    expect(tree.roots[0]?.children.map(row => row.path)).toEqual(['personal/local/演示/a.md'])
  })

  it('team edition loads the buckets from the mount root', async () => {
    stubKb({
      '': [
        { name: 'global', relPath: 'global', isDir: true },
        { name: 'personal', relPath: 'personal', isDir: true },
      ],
      global: [{ name: '制度', relPath: 'global/制度', isDir: true }],
      'global/制度': [],
      personal: [],
    }, true)
    const tree = await loadKbTree(new KbReadClient())
    expect(tree.ownerRoot).toBeUndefined()
    expect(tree.roots.map(row => row.path)).toEqual(['global', 'personal'])
  })

  it('rejects an unresolved permission answer instead of showing an empty tree', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = new URL(url).pathname
      if (path.endsWith('/knowledge-base/api/config')) return { ok: true, json: async () => ({ backendConfigured: true }) }
      return { ok: true, json: async () => ({ entries: [], permissionsResolved: false }) }
    }))
    await expect(loadKbTree(new KbReadClient())).rejects.toThrow('knowledge permissions are unresolved')
  })
})

describe('tree display helpers', () => {
  it('flattens parents before children', () => {
    const roots = [node('personal/local/演示', true, [node('personal/local/演示/a.md', false)])]
    expect(flattenTree(roots).map(entry => entry.path)).toEqual(['personal/local/演示', 'personal/local/演示/a.md'])
  })

  it('drops the owner prefix for personal display and keeps team paths', () => {
    expect(displayPath('personal/local/演示/a.md', 'personal/local')).toBe('演示/a.md')
    expect(displayPath('global/制度', undefined)).toBe('global/制度')
  })
})
