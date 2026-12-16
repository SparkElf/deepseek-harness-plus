/**
 * SQLite-backed implementation of the memory metadata authority seam.
 *
 * md 降噪后，元信息+结构化内容的权威是知识索引库的 `kb_memory_meta`（entry_json）。
 * 本类把 {@link MemoryMetaSeam} 的「相对记忆根路径」映射成索引相对全路径与 owner，
 * 委托 ftsIndex 的权威读写函数（共用进程内索引锁 + busy 重试）。Host 按用户构造并
 * 注入 MemoryStore / 读取面；缺省不注入时 MemoryStore 保持旧 frontmatter 文件布局。
 *
 * @module @sparkelf/dsh-knowledge-base/memory-meta-store
 */
import { join, relative, sep } from 'node:path'
import {
  getMemoryEntryMeta,
  listMemoryEntryMeta,
  listMemoryDisplayMeta,
  putMemoryEntryMeta,
  removeMemoryEntryMeta,
} from './ftsIndex.ts'
import type { MemoryMetaSeam } from './memoryStore.ts'
import type { AnyMemoryEntry } from './memoryTypes.ts'

export interface SqliteMemoryMetaOptions {
  /** 知识索引库路径（kb_memory_meta 所在）。 */
  indexPath: string
  /** 记忆 owner（个人 scope 的用户 id）。 */
  ownerId: string
  /** 知识实际根（actualRoot），用于把记忆根相对路径映射成索引相对全路径。 */
  actualRoot: string
  /** 该用户的个人记忆根（`<actualRoot>/personal/<uid>/个人记忆图谱`）。 */
  memoryRoot: string
}

export class SqliteMemoryMetaStore implements MemoryMetaSeam {
  private readonly options: SqliteMemoryMetaOptions

  constructor(options: SqliteMemoryMetaOptions) {
    this.options = options
  }

  /** 记忆根相对路径 → 索引相对全路径（`/` 分隔，与 kb_docs.path 一致）。 */
  private fullRelPath(rootRelPath: string): string {
    const absolute = join(this.options.memoryRoot, ...rootRelPath.split('/'))
    return relative(this.options.actualRoot, absolute).split(sep).join('/')
  }

  async getEntry(id: string): Promise<AnyMemoryEntry | undefined> {
    return getMemoryEntryMeta(this.options.indexPath, id)
  }

  async listEntries(): Promise<Map<string, AnyMemoryEntry>> {
    const rootRel = relative(this.options.actualRoot, this.options.memoryRoot).split(sep).join('/')
    return listMemoryEntryMeta(
      this.options.indexPath,
      this.options.ownerId,
      rootRel === '' ? undefined : `${rootRel}/`,
    )
  }

  /**
   * 展示投影（标题 + 一句话摘要），按记忆根相对路径键控。
   * 图谱写入层的 displayMeta seam 用它把 kb_memory_meta 的 display_title/摘要
   * 填进 manifest 节点显示缓存；索引相对全路径在此映射回记忆根相对路径。
   */
  async listDisplayByRootRelPath(): Promise<Map<string, { title: string; summary: string }>> {
    const byIndexPath = await listMemoryDisplayMeta(this.options.indexPath, this.options.ownerId)
    const byRootRel = new Map<string, { title: string; summary: string }>()
    for (const [indexPath, display] of byIndexPath) {
      const absolute = join(this.options.actualRoot, ...indexPath.split('/'))
      const rel = relative(this.options.memoryRoot, absolute).split(sep).join('/')
      if (rel === '' || rel.startsWith('..')) continue
      byRootRel.set(rel, display)
    }
    return byRootRel
  }

  async putEntry(entry: AnyMemoryEntry, rootRelPath: string): Promise<void> {
    await putMemoryEntryMeta({
      indexPath: this.options.indexPath,
      entry,
      ownerId: this.options.ownerId,
      relPath: this.fullRelPath(rootRelPath),
    })
  }

  async removeEntry(id: string): Promise<void> {
    await removeMemoryEntryMeta(this.options.indexPath, id)
  }
}
