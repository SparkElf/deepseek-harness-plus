// @vitest-environment jsdom
/**
 * What the knowledge tree prints instead of disk names.
 *
 * The borrowed explorer renders every row by its on-disk name and folds singleton
 * chains into one row (`personal/local`). The display layer owns the translation:
 * buckets say their audience, the root says the reader's name for the knowledge base,
 * and the personal owner segment disappears the way the team view already hides it.
 * These pin the pure rule and the DOM paint that applies it, plus the single source
 * of the exclusion list that keeps internal stores out of the tree entirely.
 */
import { describe, expect, it } from 'vitest'
import { paintTreeRows, treeRowDisplayOf, type TreeRowCopy } from '../src/client/treeRowDisplay.ts'
import { departmentPathLabels } from '../src/client/departmentFolders.ts'
import { KNOWLEDGE_TREE_EXCLUDES, VIEW_INTERNAL_DIRS, VIEW_METADATA_FILENAMES } from '../src/viewMetadata.ts'
import { MEMORY_MIGRATE_BACKUP_PREFIX } from '../src/viewMetadata.ts'
import { GRAPH_ARCHIVE_FOLDER, GRAPH_STORE_FOLDER } from '../src/graphMigration.ts'
import { KNOWLEDGE_GRAPH_FOLDER, KNOWLEDGE_GRAPH_META_FOLDER, KNOWLEDGE_GRAPH_TRASH_FOLDER } from '../src/graphTypes.ts'
import { migrateBackupRel } from '../src/memoryStore.ts'
import { pendingDirFor } from '../src/views.ts'

/** The personal edition's copy: zh audience names and the `local` owner segment. */
const COPY: TreeRowCopy = {
  rootLabel: '知识库',
  hideRoot: false,
  bucketLabels: { global: '全局', department: '部门', personal: '个人' },
  chainLabels: departmentPathLabels(['nanning-psb'], ['南宁市公安局']),
  ownerRelPath: 'personal/local',
  personalEdition: false,
}

/** The same copy with the personal-edition flattening on. */
const PERSONAL: TreeRowCopy = { ...COPY, personalEdition: true }

describe('which label a tree row prints', () => {
  it('says the audience for the three bucket rows', () => {
    expect(treeRowDisplayOf('global', 'global', COPY)).toEqual({ label: '全局', hidden: false })
    expect(treeRowDisplayOf('department', 'department', COPY)).toEqual({ label: '部门', hidden: false })
    expect(treeRowDisplayOf('personal', 'personal', COPY)).toEqual({ label: '个人', hidden: false })
  })

  it('prints the folded personal/owner chain as the bucket alone', () => {
    // The reported screenshot row: `personal/local` folded into one line. The owner
    // segment is internal structure, so the row says 「个人」 and nothing else.
    expect(treeRowDisplayOf('personal/local', 'personal/local', COPY)).toEqual({ label: '个人', hidden: false })
  })

  it('hides the owner row once the chain is expanded', () => {
    // Expanded, the bucket row already says 「个人」; the owner row underneath would
    // repeat the audience or expose the id, so it is hidden rather than labelled.
    expect(treeRowDisplayOf('personal/local', 'local', COPY)).toEqual({ label: undefined, hidden: true })
    expect(treeRowDisplayOf('personal', 'personal', COPY)).toEqual({ label: '个人', hidden: false })
  })

  it('keeps the reader-visible segment of a folded non-owner chain', () => {
    // `global/制度` folds too, but 制度 is a folder the reader named: translating the
    // bucket must not swallow it.
    expect(treeRowDisplayOf('global/制度', 'global/制度', COPY)).toEqual({ label: '全局/制度', hidden: false })
    expect(treeRowDisplayOf('department/nanning-psb', 'department/nanning-psb', COPY))
      .toEqual({ label: '部门/南宁市公安局', hidden: false })
  })

  it('leaves documents and reader-named folders printing their own name', () => {
    expect(treeRowDisplayOf('global/制度/a.md', 'a.md', COPY)).toEqual({ label: 'a.md', hidden: false })
    expect(treeRowDisplayOf('personal/local/2026', '2026', COPY)).toEqual({ label: '2026', hidden: false })
  })

  it('labels the root row, or hides it for a picker that draws its own', () => {
    expect(treeRowDisplayOf('', 'actual', COPY)).toEqual({ label: '知识库', hidden: false })
    expect(treeRowDisplayOf('', 'actual', { ...COPY, hideRoot: true })).toEqual({ label: undefined, hidden: true })
  })

  it('keeps a same-named folder when there is no owner segment to hide', () => {
    // The team view synthesizes `personal` without the owner segment: a folder under
    // it is the reader's own, even if its name happens to equal the caller id.
    const team: TreeRowCopy = { ...COPY, ownerRelPath: undefined }
    expect(treeRowDisplayOf('personal/local', 'personal/local', team)).toEqual({ label: '个人/local', hidden: false })
    expect(treeRowDisplayOf('personal/local', 'local', team)).toEqual({ label: 'local', hidden: false })
  })
})

describe('the personal edition prints only the owner content, flush at the top', () => {
  it('hides the root row and every shared-bucket row', () => {
    expect(treeRowDisplayOf('', 'actual', PERSONAL)).toEqual({ label: undefined, hidden: true })
    expect(treeRowDisplayOf('global', 'global', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('department', 'department', PERSONAL).hidden).toBe(true)
    // A folded chain under a shared bucket vanishes whole: dropping only the bucket
    // segment would print someone else's folder at the top level.
    expect(treeRowDisplayOf('global/制度', 'global/制度', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('global/制度/a.md', 'a.md', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('department/nanning-psb', 'department/nanning-psb', PERSONAL).hidden).toBe(true)
  })

  it('hides the bucket, the owner segment and the folded owner chain', () => {
    expect(treeRowDisplayOf('personal', 'personal', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('personal/local', 'personal/local', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('personal/local', 'local', PERSONAL).hidden).toBe(true)
    // Another owner and root-level strays are not this reader's content either.
    expect(treeRowDisplayOf('personal/other', 'other', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('personal/other/a.md', 'a.md', PERSONAL).hidden).toBe(true)
    expect(treeRowDisplayOf('hello.txt', 'hello.txt', PERSONAL).hidden).toBe(true)
  })

  it('prints the owner children at depth zero with their disk names', () => {
    expect(treeRowDisplayOf('personal/local/个人记忆图谱', '个人记忆图谱', PERSONAL))
      .toEqual({ label: '个人记忆图谱', hidden: false, depth: 0 })
    expect(treeRowDisplayOf('personal/local/a.md', 'a.md', PERSONAL))
      .toEqual({ label: 'a.md', hidden: false, depth: 0 })
    expect(treeRowDisplayOf('personal/local/个人记忆图谱/fact', 'fact', PERSONAL))
      .toEqual({ label: 'fact', hidden: false, depth: 1 })
    expect(treeRowDisplayOf('personal/local/个人记忆图谱/fact/mem-1.md', 'mem-1.md', PERSONAL))
      .toEqual({ label: 'mem-1.md', hidden: false, depth: 2 })
  })

  it('keeps the reader-visible tail of a chain that crosses the owner boundary', () => {
    // With exactly one folder under the owner, the chain folds through it:
    // `personal/local/个人记忆图谱`. The prefix is dropped, the tail prints at the
    // top, and the chain's children stay one level below it.
    expect(treeRowDisplayOf('personal/local/个人记忆图谱', 'personal/local/个人记忆图谱', PERSONAL))
      .toEqual({ label: '个人记忆图谱', hidden: false, depth: 0 })
    expect(treeRowDisplayOf('personal/local/个人记忆图谱/fact', 'fact', PERSONAL))
      .toEqual({ label: 'fact', hidden: false, depth: 1 })
    // A folded chain wholly below the owner keeps both segments and the head's depth.
    expect(treeRowDisplayOf('personal/local/演示/投资管理', '演示/投资管理', PERSONAL))
      .toEqual({ label: '演示/投资管理', hidden: false, depth: 0 })
  })

  it('falls back to the team rule until the owner is known', () => {
    const unresolved: TreeRowCopy = { ...PERSONAL, ownerRelPath: undefined }
    expect(treeRowDisplayOf('', 'actual', unresolved)).toEqual({ label: '知识库', hidden: false })
    expect(treeRowDisplayOf('global', 'global', unresolved)).toEqual({ label: '全局', hidden: false })
  })
})

/** One explorer-shaped row: `title` carries the path, the name span carries the chain. */
function explorerRow(path: string, name: string): HTMLElement {
  const row = document.createElement('div')
  row.setAttribute('role', 'button')
  row.setAttribute('title', path)
  row.className = 'hash_explorerDir_hash'
  const span = document.createElement('span')
  span.className = 'hash_explorerName_hash'
  span.textContent = name
  row.appendChild(span)
  return row
}

function nameOf(row: Element): string {
  return row.querySelector('[class*="explorerName"]')?.textContent ?? ''
}

/** One explorer-shaped row with the indent the explorer itself painted. */
function indentedRow(path: string, name: string, depth: number): HTMLElement {
  const row = explorerRow(path, name)
  row.style.paddingLeft = `${String(depth * 22 + 6)}px`
  return row
}

/** The explorer's RootRow: title + name span, but NO role attribute. */
function explorerRootRow(path: string, name: string): HTMLElement {
  const row = document.createElement('div')
  row.setAttribute('title', path)
  row.className = 'hash_explorerRow_hash'
  const span = document.createElement('span')
  span.className = 'hash_explorerName_hash'
  span.textContent = name
  row.appendChild(span)
  return row
}

describe('painting the rows the explorer rendered', () => {
  it('translates buckets, folded chains and the root in one pass', () => {
    const host = document.createElement('div')
    const root = explorerRootRow('/kb', 'actual')
    const global = explorerRow('/kb/global', 'global')
    const folded = explorerRow('/kb/personal/local', 'personal/local')
    const chain = explorerRow('/kb/global/制度', 'global/制度')
    const file = explorerRow('/kb/hello.txt', 'hello.txt')
    host.append(root, global, folded, chain, file)

    paintTreeRows(host, { root: '/kb', copy: COPY })

    expect(nameOf(root)).toBe('知识库')
    expect(nameOf(global)).toBe('全局')
    expect(nameOf(folded)).toBe('个人')
    expect(nameOf(chain)).toBe('全局/制度')
    expect(nameOf(file)).toBe('hello.txt')
  })

  it('hides the expanded owner row and restores it when the rule goes away', () => {
    const host = document.createElement('div')
    const bucket = explorerRow('/kb/personal', 'personal')
    const owner = explorerRow('/kb/personal/local', 'local')
    host.append(bucket, owner)

    paintTreeRows(host, { root: '/kb', copy: COPY })
    expect(nameOf(bucket)).toBe('个人')
    expect(owner.style.display).toBe('none')

    // A caller without a known id (team view) has no owner segment to hide.
    paintTreeRows(host, { root: '/kb', copy: { ...COPY, ownerRelPath: undefined } })
    expect(owner.style.display).toBe('')
    expect(nameOf(owner)).toBe('local')
  })

  it('does not mutate the DOM on a repeat pass, so the observer cannot self-excite', () => {
    const host = document.createElement('div')
    host.append(explorerRow('/kb/personal/local', 'personal/local'))
    paintTreeRows(host, { root: '/kb', copy: COPY })

    let mutations = 0
    const observer = new MutationObserver(records => { mutations += records.length })
    observer.observe(host, { childList: true, subtree: true })
    paintTreeRows(host, { root: '/kb', copy: COPY })
    observer.disconnect()

    expect(mutations).toBe(0)
    expect(nameOf(host.firstElementChild as Element)).toBe('个人')
  })

  it('paints the role-less explorer root row, not only role=button rows', () => {
    // RootRow carries no role; a role-only selector left the root printing `actual`.
    const host = document.createElement('div')
    host.append(explorerRootRow('/kb', 'actual'))
    paintTreeRows(host, { root: '/kb', copy: COPY })
    expect(nameOf(host.firstElementChild as Element)).toBe('知识库')
  })

  it('re-applies the label after the explorer re-renders the raw chain name', () => {
    const host = document.createElement('div')
    const folded = explorerRow('/kb/personal/local', 'personal/local')
    host.append(folded)
    paintTreeRows(host, { root: '/kb', copy: COPY })

    // React reconciliation resets the span to the disk chain on expansion churn.
    const span = folded.querySelector('[class*="explorerName"]') as HTMLElement
    span.textContent = 'personal/local'
    paintTreeRows(host, { root: '/kb', copy: COPY })
    expect(nameOf(folded)).toBe('个人')

    // A rename changes the raw chain: the paint must read the NEW names, not the cache.
    span.textContent = 'personal/local/2026'
    folded.setAttribute('title', '/kb/personal/local/2026')
    paintTreeRows(host, { root: '/kb', copy: COPY })
    expect(nameOf(folded)).toBe('个人/2026')
  })

  it('skips rows that name no path under the knowledge root', () => {
    const host = document.createElement('div')
    const untitled = document.createElement('div')
    untitled.setAttribute('role', 'button')
    const span = document.createElement('span')
    span.className = 'hash_explorerName_hash'
    span.textContent = 'workspace'
    untitled.appendChild(span)
    const outside = explorerRow('/elsewhere/global', 'global')
    host.append(untitled, outside)

    paintTreeRows(host, { root: '/kb', copy: COPY })

    expect(nameOf(untitled)).toBe('workspace')
    expect(nameOf(outside)).toBe('global')
  })
})

describe('painting the personal edition tree', () => {
  /**
   * The explorer's DOM shape: a chain directory and its child level share one
   * wrapper div; the root level hangs directly under the body beside RootRow.
   */
  function personalHost(): { host: HTMLElement; body: HTMLElement } {
    const host = document.createElement('div')
    const body = document.createElement('div')
    body.className = 'hash_explorerBody_hash'
    host.append(body)
    const root = explorerRootRow('/kb', 'actual')
    const global = indentedRow('/kb/global', 'global', 1)
    // The folded owner chain: DirRow + its child level in one wrapper.
    const ownerWrap = document.createElement('div')
    const owner = indentedRow('/kb/personal/local', 'personal/local', 1)
    const memory = indentedRow('/kb/personal/local/个人记忆图谱', '个人记忆图谱', 2)
    const memoryWrap = document.createElement('div')
    const fact = indentedRow('/kb/personal/local/个人记忆图谱/fact', 'fact', 3)
    memoryWrap.append(memory, fact)
    ownerWrap.append(owner, memoryWrap)
    body.append(root, global, ownerWrap)
    return { host, body }
  }

  it('hides the structure rows and repaints the owner children flush at the top', () => {
    const { host, body } = personalHost()
    paintTreeRows(host, { root: '/kb', copy: PERSONAL })

    const rows = [...body.querySelectorAll('[role="button"], [class*="explorerRow"]')] as HTMLElement[]
    const [root, global, owner, memory, fact] = rows
    expect(root!.style.display).toBe('none')
    expect(global!.style.display).toBe('none')
    expect(owner!.style.display).toBe('none')
    expect(memory!.style.display).toBe('')
    expect(nameOf(memory!)).toBe('个人记忆图谱')
    expect(memory!.style.paddingLeft).toBe('6px')
    expect(fact!.style.display).toBe('')
    expect(fact!.style.paddingLeft).toBe('28px')
  })

  it('indents the untitled rows of a level like its named rows', () => {
    const { host, body } = personalHost()
    // A loading row inside the owner level, and an inline creator inside 个人记忆图谱.
    const ownerWrap = body.children[2] as HTMLElement
    const loading = document.createElement('div')
    loading.className = 'hash_explorerRow_hash'
    loading.style.paddingLeft = '50px'
    loading.textContent = 'loading'
    ownerWrap.append(loading)
    const memoryWrap = ownerWrap.children[1] as HTMLElement
    const creator = document.createElement('div')
    creator.className = 'hash_explorerRow_hash hash_explorerRenaming_hash'
    creator.style.paddingLeft = '72px'
    memoryWrap.append(creator)
    // A root-level creator belongs to a level the personal tree does not show.
    const rootCreator = document.createElement('div')
    rootCreator.className = 'hash_explorerRow_hash hash_explorerRenaming_hash'
    body.append(rootCreator)

    paintTreeRows(host, { root: '/kb', copy: PERSONAL })

    expect(loading.style.display).toBe('')
    expect(loading.style.paddingLeft).toBe('6px')
    expect(creator.style.display).toBe('')
    expect(creator.style.paddingLeft).toBe('28px')
    expect(rootCreator.style.display).toBe('none')
  })

  it('does not mutate the DOM on a repeat pass in the personal edition', () => {
    const { host } = personalHost()
    paintTreeRows(host, { root: '/kb', copy: PERSONAL })
    let mutations = 0
    const observer = new MutationObserver(records => { mutations += records.length })
    observer.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    paintTreeRows(host, { root: '/kb', copy: PERSONAL })
    observer.disconnect()
    expect(mutations).toBe(0)
  })

  it('leaves the team tree indent alone', () => {
    const { host, body } = personalHost()
    paintTreeRows(host, { root: '/kb', copy: COPY })
    const memory = body.querySelector('[title="/kb/personal/local/个人记忆图谱"]') as HTMLElement
    expect(memory.style.paddingLeft).toBe('50px')
    expect(memory.style.display).toBe('')
  })
})

describe('the exclusion list has one source', () => {
  it('covers every view state file and every internal store directory', () => {
    for (const name of VIEW_METADATA_FILENAMES) {
      expect(KNOWLEDGE_TREE_EXCLUDES).toContain(`**/${name}`)
    }
    for (const name of VIEW_INTERNAL_DIRS) {
      expect(KNOWLEDGE_TREE_EXCLUDES).toContain(`**/${name}`)
    }
    expect(KNOWLEDGE_TREE_EXCLUDES).toContain(`**/${KNOWLEDGE_GRAPH_FOLDER}`)
  })

  it('names the stores the Host actually writes, so a rename cannot drift silently', () => {
    // The graph store and the graph meta folder are exported by their owners; the
    // pending directory is derived from the Host helper that creates it.
    expect(VIEW_INTERNAL_DIRS).toContain(GRAPH_STORE_FOLDER)
    expect(VIEW_INTERNAL_DIRS).toContain(KNOWLEDGE_GRAPH_META_FOLDER)
    expect(VIEW_INTERNAL_DIRS).toContain(pendingDirFor('/actual').split('/').pop())
    // The three stores the personal-edition screenshot exposed as document folders.
    expect(VIEW_INTERNAL_DIRS).toContain('.kb-templates')
    expect(VIEW_INTERNAL_DIRS).toContain('.memory')
    expect(VIEW_INTERNAL_DIRS).toContain('.overview')
  })

  it('hides repo, archive and trash state at any depth', () => {
    // The second personal-edition screenshot: `.archive/graphs/工作轨迹`, `.git`
    // and the graph trash are plumbing, never document folders.
    expect(VIEW_INTERNAL_DIRS).toContain('.git')
    expect(VIEW_INTERNAL_DIRS).toContain(GRAPH_ARCHIVE_FOLDER.split('/')[0])
    expect(VIEW_INTERNAL_DIRS).toContain(KNOWLEDGE_GRAPH_TRASH_FOLDER)
  })

  it('excludes every migration backup directory by prefix, wherever it sits', () => {
    const pattern = `**/${MEMORY_MIGRATE_BACKUP_PREFIX}*`
    expect(KNOWLEDGE_TREE_EXCLUDES).toContain(pattern)
    // The explorer compiles `**/` to a suffix probe and `*` to one segment, so a
    // backup name the Host produces must match the pattern's last-segment form.
    const body = pattern.slice('**/'.length)
    const regex = new RegExp('^' + body.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$')
    const backup = migrateBackupRel('2026-12-03T04-20-13-276Z')
    expect(backup.startsWith(MEMORY_MIGRATE_BACKUP_PREFIX)).toBe(true)
    expect(regex.test(backup)).toBe(true)
  })

  it('hides the repo ignore file the Host listing already hides', () => {
    expect(KNOWLEDGE_TREE_EXCLUDES).toContain('**/.gitignore')
  })
})
