/**
 * The names of the bookkeeping files this plugin writes into a caller's view.
 *
 * A standalone module rather than a constant exported from `views.ts`: the client
 * needs these names to exclude them from the file tree, and `views.ts` imports
 * `node:fs/promises`, which the client bundle refuses. Keeping the list here means the
 * browser bundle stays free of Node builtins while the list still has one home.
 *
 * The Host derives its side from this same list -- see `VIEW_METADATA_NAMES` in
 * `views.ts`, which is checked against the `*PathFor` helpers at module load so a
 * renamed file cannot silently drop out of the set.
 *
 * Only file names that live in the VIEW directory belong in `VIEW_METADATA_FILENAMES`.
 * `.kb-pending` is absent from it on purpose: it sits under the authoritative root and
 * is never linked into a view. The DIRECTORY list below is a different contract: a
 * personal deployment browses the authoritative root itself, so plugin-owned stores
 * there reach the tree unless they are excluded too.
 *
 * @module @sparkelf/dsh-knowledge-base/viewMetadata
 */

import { KNOWLEDGE_GRAPH_FOLDER, KNOWLEDGE_GRAPH_META_FOLDER, KNOWLEDGE_GRAPH_TRASH_FOLDER } from './graphTypes.ts'

/** File names the explorer must not list, in a stable order. */
export const VIEW_METADATA_FILENAMES = [
  '.kb-audit.jsonl',
  '.kb-settings.json',
  '.kb-tree-state.json',
  '.kb-favorites.json',
  '.kb-trash.json',
  '.pinned.json',
  '.view-mode.json',
] as const

/**
 * 迁移备份目录名前缀：`migrateToPerEntry` 每次改写前把旧汇总文件备份到
 * `<memoryRoot>/.migrate-backup-<stamp>/`。备份是回滚凭据而非文档，排除规则
 * 用前缀 glob 覆盖任意深度。Host 侧目录命名的唯一来源是 memoryStore 的
 * `migrateBackupRel`，它用本前缀拼名，改名不会让排除规则静默失效。
 */
export const MEMORY_MIGRATE_BACKUP_PREFIX = '.migrate-backup-'

/**
 * 目录名：插件自有的内部存储，不是读者的文档目录，知识树默认不列出。
 *
 * 模板、记忆、摘要索引、图谱存储与待审写入都由各自的 Host 模块读写，读者在
 * 「知识库」树里看到它们只会把内部结构误认为文档。个人版的浏览根就是权威根，
 * 这些目录会直接出现在树上，因此排除规则必须覆盖任意深度（星号前缀 glob）。
 * 名字与 Host 侧常量的一致性由 tests/tree-row-display.spec.ts 对照漂移检查。
 */
export const VIEW_INTERNAL_DIRS = [
  '.kb-templates',
  '.memory',
  '.overview',
  '.graphs',
  KNOWLEDGE_GRAPH_META_FOLDER,
  '.kb-pending',
  // 图谱迁移把清空后的旧图谱壳收进 `.archive/graphs/`；归档根整体不是文档目录。
  '.archive',
  // kg_del 的回收站：图谱域内部状态，不是读者的文档文件夹。
  KNOWLEDGE_GRAPH_TRASH_FOLDER,
  // 个人记忆根的 Git 版本控制目录：仓库状态，不是文档。
  '.git',
] as const

/**
 * 知识树一次性应用的全部排除模式：视图状态文件、内部存储目录、图谱域文件夹。
 *
 * 图谱文件夹由图谱页签拥有（`KNOWLEDGE_GRAPH_FOLDER`），不是文档目录；
 * 三者合在这一处，客户端不再手抄第二份名单。
 */
export const KNOWLEDGE_TREE_EXCLUDES: readonly string[] = [
  ...VIEW_METADATA_FILENAMES.map(name => `**/${name}`),
  ...VIEW_INTERNAL_DIRS.map(name => `**/${name}`),
  `**/${KNOWLEDGE_GRAPH_FOLDER}`,
  `**/${MEMORY_MIGRATE_BACKUP_PREFIX}*`,
  // 仓库状态文件：Host 列表本就隐藏点条目，explorer 侧补齐同一口径。
  '**/.gitignore',
]
