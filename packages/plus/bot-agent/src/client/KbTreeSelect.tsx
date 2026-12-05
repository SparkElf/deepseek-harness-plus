/**
 * The knowledge-scope file tree selector: search over the loaded tree, a
 * checkbox per folder or file, selected-path chips with removal and clear.
 * Checking a folder selects its prefix (everything beneath it, including files
 * added later); a row already covered by a selected ancestor reads checked and
 * refuses edits until the ancestor is unselected.
 *
 * @module @sparkelf/dsh-bot-agent/client/KbTreeSelect
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  Checkbox,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  IconSearchOutlineRegular,
  Input,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import type { BotKbScopeWire } from '../api.ts'
import { addSelection, coveredBy, removeSelection } from '../paths.ts'
import { KbReadClient, displayPath, flattenTree, loadKbTree, type KbTreeNode } from './kbTree.ts'
import type { BotLocaleKey } from './locales.ts'
import css from './KbTreeSelect.module.css'

/** The selector's read of the knowledge tree. */
type TreeState =
  | { status: 'loading' }
  | { status: 'ready'; roots: KbTreeNode[]; ownerRoot: string | undefined }
  | { status: 'error' }

/** Search keys: the row name fuzzily, the stored path as a substring. */
function nodeKeys(node: KbTreeNode): SearchKeys {
  return { fuzzy: [node.name], substring: [node.path] }
}

/** Every ancestor path of one stored path, nearest first. */
function ancestorsOf(path: string): string[] {
  const segments = path.split('/')
  const ancestors: string[] = []
  for (let length = segments.length - 1; length > 0; length -= 1) {
    ancestors.push(segments.slice(0, length).join('/'))
  }
  return ancestors
}

/** Team-edition audience labels for the three bucket rows. */
const BUCKET_KEYS: Readonly<Record<string, BotLocaleKey>> = {
  global: 'kbBucketGlobal',
  department: 'kbBucketDepartment',
  personal: 'kbBucketPersonal',
}

/**
 * Render the checkable knowledge tree with search and selection chips.
 * @param props - the stored scope, its change callback, and the locale resolver.
 * @returns the search field, the tree or its load state, and the chips.
 */
export function KbTreeSelect({ value, onChange, t }: {
  value: BotKbScopeWire
  onChange: (next: BotKbScopeWire) => void
  t: (key: BotLocaleKey) => string
}): ReactNode {
  const [tree, setTree] = useState<TreeState>({ status: 'loading' })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setTree({ status: 'loading' })
    void loadKbTree(new KbReadClient())
      .then((loaded) => { if (!cancelled) setTree({ status: 'ready', roots: loaded.roots, ownerRoot: loaded.ownerRoot }) })
      .catch(() => { if (!cancelled) setTree({ status: 'error' }) })
    return () => { cancelled = true }
  }, [attempt])

  const nodes = useMemo(() => (tree.status === 'ready' ? flattenTree(tree.roots) : []), [tree])
  const index = useMemo(() => new TextSearchIndex(nodes, nodeKeys), [nodes])
  const matches = useMemo(() => index.search(query), [index, query])

  // A query keeps every match and its ancestor chain; the chain stays expanded
  // so a hit deep in the tree is visible without manual toggling.
  const visible = useMemo(() => {
    if (query.trim() === '') return undefined
    const paths = new Set<string>()
    for (const node of matches) {
      paths.add(node.path)
      for (const ancestor of ancestorsOf(node.path)) paths.add(ancestor)
    }
    return paths
  }, [query, matches])

  const toggleExpand = useCallback((path: string): void => {
    setExpanded((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const select = (path: string, checked: boolean): void => {
    onChange({ mode: value.mode, paths: checked ? addSelection(value.paths, path) : removeSelection(value.paths, path) })
  }

  const renderRows = (rows: readonly KbTreeNode[], depth: number): ReactNode => rows.map((node) => {
    if (visible !== undefined && !visible.has(node.path)) return null
    const exact = value.paths.includes(node.path)
    const covered = coveredBy(node.path, value.paths)
    const open = visible !== undefined || expanded.has(node.path)
    const bucketKey = depth === 0 && tree.status === 'ready' && tree.ownerRoot === undefined ? BUCKET_KEYS[node.path] : undefined
    const label = bucketKey === undefined ? node.name : t(bucketKey)
    return (
      <div key={node.path}>
        <div className={css.row} style={{ paddingInlineStart: `${String(depth * 18)}px` }}>
          {node.isDir
            ? (
              <button
                type="button"
                className={css.toggle}
                aria-label={label}
                aria-expanded={open}
                onClick={() => { toggleExpand(node.path) }}
              >
                {open ? <IconChevronDownOutlineRegular size={14} /> : <IconChevronRightOutlineRegular size={14} />}
              </button>
            )
            : <span className={css.toggleSpacer} />}
          <Checkbox
            checked={exact || covered}
            disabled={covered && !exact}
            title={covered && !exact ? t('kbCovered') : undefined}
            label={label}
            onChange={(checked) => { select(node.path, checked) }}
          />
        </div>
        {node.isDir && open && renderRows(node.children, depth + 1)}
      </div>
    )
  })

  return (
    <div className={css.root} data-kb-tree>
      <Input
        className={css.search as string}
        type="search"
        icon={<IconSearchOutlineRegular size={16} />}
        value={query}
        placeholder={t('scopeSearchKb')}
        aria-label={t('scopeSearchKb')}
        onChange={(event) => { setQuery(event.currentTarget.value) }}
      />
      <p className={css.hint}>{t('kbTreeHint')}</p>
      {tree.status === 'loading'
        ? <p className={css.hint} data-kb-state="loading">{t('kbLoading')}</p>
        : tree.status === 'error'
          ? (
            <div className={css.state}>
              <span role="alert">{t('kbError')}</span>
              <Button size="sm" onClick={() => { setAttempt(current => current + 1) }}>{t('retry')}</Button>
            </div>
          )
          : tree.roots.length === 0
            ? <p className={css.hint}>{t('kbEmpty')}</p>
            : visible !== undefined && matches.length === 0
              ? <p className={css.hint}>{t('scopeNoMatches')}</p>
              : <div className={css.tree} role="group" aria-label={t('scopeKb')}>{renderRows(tree.roots, 0)}</div>}
      {value.paths.length > 0 && (
        <div className={css.chips} data-kb-chips>
          {value.paths.map(path => (
            <span key={path} className={css.chip}>
              {displayPath(path, tree.status === 'ready' ? tree.ownerRoot : undefined)}
              <button
                type="button"
                className={css.chipRemove}
                aria-label={`${t('scopeRemove')} ${path}`}
                onClick={() => { select(path, false) }}
              >
                <IconCloseOutlineRegular size={12} />
              </button>
            </span>
          ))}
          <button type="button" className={css.clear} onClick={() => { onChange({ mode: value.mode, paths: [] }) }}>
            {t('scopeClear')}
          </button>
        </div>
      )}
    </div>
  )
}
