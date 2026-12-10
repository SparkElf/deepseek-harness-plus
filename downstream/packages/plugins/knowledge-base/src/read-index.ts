/**
 * Read-only knowledge-index chain for external consumers (the DataOps knowledge
 * MCP service).
 *
 * Every export is the SAME authoritative implementation the plugin's own tools
 * and HTTP routes use: FTS/BM25 search, outline read, chunk provenance and the
 * citation token formatter from `ftsIndex`, the pure path/listing/ancestor
 * helpers from `readChain`, and the view-coordinate projection from `views`.
 * Nothing here writes, and nothing here decides permission: the consumer asks
 * DataOps' resource-permission service through its own `canRead` seam, exactly
 * as the Host's `canReadPath` does.
 *
 * @module @sparkelf/dsh-knowledge-base/read-index
 */

export {
  DEFAULT_INDEX_DIR,
  findChunkId,
  indexPathFor,
  isIndexableTextPath,
  outlineFilePath,
  readChunkProvenance,
  readDocumentOutline,
  searchIndex,
  citationTokenForChunk,
  type DocumentOutlineRecord,
  type FtsCallerScope,
  type FtsChunkBox,
  type FtsRelatedSection,
  type FtsSearchHit,
  type FtsSearchResult,
  type VectorSearchInput,
} from './ftsIndex.ts'
export {
  KB_ROOT_RESOURCE_ID,
  checkLocalPath,
  knowledgeAncestorsFor,
  listDirectory,
  modifiedAt,
  normalizePersonalWritePath,
  type KnowledgeEntry,
  type LocalPathRefusal,
} from './readChain.ts'
export {
  localizedScopeForPath,
  resolveScopeAlias,
  scopeAliasFor,
  scopeFromAlias,
  type CanonicalScope,
  type ScopeLocale,
} from './scopeAliases.ts'
export {
  bucketOf,
  departmentPrefixMatches,
  expectedViewPathFor,
  isContainedRelPath,
  usableDepartmentPath,
  type ViewOptions,
} from './views.ts'
export { KB_RESOURCE_TYPE } from './protocol.ts'
export type { OutlineKeyFact, OutlineSection, OutlineTocEntry } from './outlineText.ts'
