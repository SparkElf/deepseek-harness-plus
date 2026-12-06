/**
 * One skill's detail as an inner page of the skill panel (not a dialog): a back
 * action, a header with the semantic icon, name, and status badge, then two
 * columns. The left column previews the selected package file — SKILL.md by
 * default, rendered as Markdown. The right column carries one action row — the
 * enable/disable toggle plus, for non-bundled skills, the share action — above
 * the compact facts card and the package's real file tree, whose rows switch
 * the preview. Design-referenced from LobeHub's marketplace detail page.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillDetail
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  DetailDocument,
  detailDocumentState,
  useDetailDocumentLabels,
  BackLink,
  FileTypeIcon,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconFolderCloseRegular,
  IconFolderOpenRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'
import { SkillFileIcon } from './SkillFileIcon.tsx'
import type { SkillCategory } from './categories.ts'
import { type SkillApi, type SkillEntry, type SkillFilesPayload } from './api.ts'
import { canSubmit, plazaEligible, type PlazaShare } from './plaza.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** The detail page's read of the package file list. */
type FilesRead =
  | { status: 'loading' }
  | { status: 'ready'; payload: SkillFilesPayload }
  | { status: 'error'; message: string }

/** The detail page's read of the selected file's content. */
type BodyRead =
  | { status: 'loading' }
  | { status: 'ready'; markdown: string; truncated: boolean; binary: boolean }
  | { status: 'error'; message: string }

/** One node of the package file tree: a file with its size, or a folder with children. */
interface TreeNode {
  name: string
  path: string
  size?: number
  children?: TreeNode[]
}

/** Props of the skill detail inner page. */
export interface SkillDetailProps {
  skill: SkillEntry
  category: SkillCategory
  api: SkillApi
  cwd: string | undefined
  t: (key: SkillCenterLocaleKey, params?: Record<string, unknown>) => string
  share: PlazaShare
  shareBusy: boolean
  shareDisabled: boolean
  onBack: () => void
  onToggle: (skill: SkillEntry, enabled: boolean) => void
  onShare: (skill: SkillEntry) => void
  onUnshare: (skill: SkillEntry, id: number) => void
}

/**
 * Build the folder tree from the package's flat relative paths. Files sort
 * before folders at every level, each alphabetically, as the reference lists them.
 * @param files - the package's files, as the files route served them.
 * @returns the tree's root nodes.
 */
function buildTree(files: readonly { path: string; size: number }[]): TreeNode[] {
  const root: TreeNode[] = []
  for (const file of files) {
    const segments = file.path.split('/')
    let level = root
    let prefix = ''
    segments.forEach((segment, index) => {
      prefix = prefix === '' ? segment : prefix + '/' + segment
      const last = index === segments.length - 1
      let node = level.find(candidate => candidate.name === segment)
      if (node === undefined) {
        node = last ? { name: segment, path: prefix, size: file.size } : { name: segment, path: prefix, children: [] }
        level.push(node)
      }
      if (!last) level = node.children as TreeNode[]
    })
  }
  const sort = (nodes: TreeNode[]): void => {
    nodes.sort((a, b) => (a.children === undefined ? 0 : 1) - (b.children === undefined ? 0 : 1) || a.name.localeCompare(b.name))
    for (const node of nodes) if (node.children !== undefined) sort(node.children)
  }
  sort(root)
  return root
}

/** Props of one tree level. */
interface TreeRowsProps {
  nodes: readonly TreeNode[]
  depth: number
  /** Accessible name for the root tree; nested groups inherit their treeitem's name. */
  label: string
  selected: string | null
  collapsed: ReadonlySet<string>
  onSelect: (path: string) => void
  onToggle: (path: string) => void
}

/**
 * Render one level of the package file tree; folders toggle their children and
 * files select the preview. Module-level so the rows keep a stable identity.
 * @param props - the level's nodes, indent depth, selection, and callbacks.
 * @returns the tree level.
 */
function TreeRows({ nodes, depth, label, selected, collapsed, onSelect, onToggle }: TreeRowsProps): ReactNode {
  return (
    <ul className={css.tree} role={depth === 0 ? 'tree' : 'group'} aria-label={depth === 0 ? label : undefined}>
      {nodes.map((node) => {
        const children = node.children
        const folder = children !== undefined
        const open = folder && !collapsed.has(node.path)
        return (
          <li key={node.path} role="treeitem" aria-expanded={folder ? open : undefined} aria-selected={folder ? undefined : node.path === selected}>
            <button
              type="button"
              className={css.treeRow + (node.path === selected ? ' ' + css.treeSelected : '')}
              style={{ paddingInlineStart: 8 + depth * 16 }}
              data-tree-path={node.path}
              onClick={() => { if (folder) onToggle(node.path); else onSelect(node.path) }}
            >
              {folder
                ? (
                  <>
                    {open ? <IconChevronDownOutlineRegular size={12} aria-hidden="true" /> : <IconChevronRightOutlineRegular size={12} aria-hidden="true" />}
                    {open ? <IconFolderOpenRegular size={16} aria-hidden="true" /> : <IconFolderCloseRegular size={16} aria-hidden="true" />}
                  </>
                )
                : <FileTypeIcon path={node.path} size={16} />}
              <span className={css.treeName}>{node.name}</span>
            </button>
            {folder && open ? (
              <TreeRows
                nodes={children} depth={depth + 1} label={label} selected={selected}
                collapsed={collapsed} onSelect={onSelect} onToggle={onToggle}
              />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Render the skill detail inner page.
 * @param props - the skill, its category, the API client, viewing context, share state, and actions.
 * @returns the detail page.
 */
export function SkillDetail({
  skill, category, api, cwd, t, share, shareBusy, shareDisabled, onBack, onToggle, onShare, onUnshare,
}: SkillDetailProps): ReactNode {
  const [files, setFiles] = useState<FilesRead>({ status: 'loading' })
  const [selected, setSelected] = useState<string | null>(null)
  const [read, setRead] = useState<BodyRead>({ status: 'loading' })
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    setFiles({ status: 'loading' })
    setSelected(null)
    void api.files(skill.name, skill.path, cwd)
      .then((payload) => {
        if (cancelled) return
        setFiles({ status: 'ready', payload })
        setSelected(payload.main)
      })
      .catch((error: unknown) => {
        if (!cancelled) setFiles({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
  }, [api, skill.name, skill.path, cwd])

  useEffect(() => {
    if (selected === null) return
    let cancelled = false
    setRead({ status: 'loading' })
    void api.file(skill.name, selected, skill.path, cwd)
      .then((payload) => {
        if (!cancelled) setRead({ status: 'ready', markdown: payload.content, truncated: payload.truncated, binary: payload.binary })
      })
      .catch((error: unknown) => {
        if (!cancelled) setRead({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
  }, [api, skill.name, skill.path, cwd, selected])

  const reload = useCallback((): void => {
    if (selected === null) return
    setRead({ status: 'loading' })
    void api.file(skill.name, selected, skill.path, cwd)
      .then((payload) => { setRead({ status: 'ready', markdown: payload.content, truncated: payload.truncated, binary: payload.binary }) })
      .catch((error: unknown) => { setRead({ status: 'error', message: error instanceof Error ? error.message : String(error) }) })
  }, [api, skill.name, skill.path, cwd, selected])
  const toggleClick = useCallback(() => { onToggle(skill, !skill.modelInvocable) }, [onToggle, skill])
  const shareClick = useCallback(() => { onShare(skill) }, [onShare, skill])
  const unshareClick = useCallback(() => {
    if (share.record !== undefined) onUnshare(skill, share.record.id)
  }, [onUnshare, skill, share.record])
  const treeToggle = useCallback((path: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }, [])

  const labels = useDetailDocumentLabels({
    title: selected ?? t('detail.content'), loading: t('content.loading'), retry: t('detail.retry'),
    copy: t('detail.copy'), copied: t('detail.copied'), codeBlock: t('detail.codeBlock'),
    wrap: t('detail.wrap'), unwrap: t('detail.unwrap'), footnotes: t('detail.footnotes'),
  })

  const tree = useMemo(() => files.status === 'ready' ? buildTree(files.payload.files) : [], [files])

  const shareLabel = share.status === 'approved' ? t('plaza.statusApproved')
    : share.status === 'pending' ? t('plaza.statusPending')
      : share.status === 'rejected' ? t('plaza.statusRejected') : t('plaza.statusLocal')
  const facts: { key: SkillCenterLocaleKey; value: string }[] = []
  if (skill.whenToUse !== undefined) facts.push({ key: 'detail.whenToUse', value: skill.whenToUse })
  facts.push({ key: 'detail.category', value: t(('category.' + category) as SkillCenterLocaleKey) })
  facts.push({ key: 'detail.source', value: skill.level })
  if (skill.provider !== undefined) facts.push({ key: 'detail.provider', value: skill.provider })
  if (skill.path !== undefined) facts.push({ key: 'detail.path', value: skill.path })

  const isMarkdown = selected !== null && selected.toLowerCase().endsWith('.md')

  return (
    <div className={css.detailPage} data-skill-detail={skill.name}>
      <BackLink label={t('detail.back')} onClick={onBack} />

      <div className={css.detailPageHead}>
        <SkillFileIcon name={skill.name} category={category} description={skill.description} size={56} />
        <div className={css.detailPageHeading}>
          <div className={css.detailPageName}>
            {skill.i18n?.title ?? skill.name}
            <span className={css.plazaBadge + ' ' + (share.status === 'approved' ? css.plazaBadgeApproved : share.status === 'rejected' ? css.plazaBadgeRejected : share.status === 'pending' ? css.plazaBadgePending : css.plazaBadgeLocal)}>
              {shareLabel}
            </span>
          </div>
          <div className={css.detailPageSummary}>{skill.summary || skill.description}</div>
          <div className={css.detailPageSource}>{t('detail.source')}: {skill.level}{skill.provider === undefined ? '' : ' · ' + skill.provider}</div>
        </div>
      </div>

      <div className={css.detailColumns}>
        <div className={css.detailMain}>
          <section className={css.previewCard} aria-label={t('detail.preview')}>
            <header className={css.previewHead}>
              <FileTypeIcon path={selected ?? 'SKILL.md'} size={16} />
              <span className={css.previewName}>{selected ?? t('detail.content')}</span>
            </header>
            <div className={css.previewBody}>
              {isMarkdown
                ? (
                  <DetailDocument state={detailDocumentState(read)} labels={labels} onRetry={reload} />
                )
                : read.status === 'loading'
                  ? <p className={css.bodyStatus}>{t('content.loading')}</p>
                  : read.status === 'error'
                    ? <p className={css.bodyStatus + ' ' + css.statusError}>{read.message} <Button size="sm" onClick={reload}>{t('detail.retry')}</Button></p>
                    : read.binary
                      ? <p className={css.bodyStatus}>{t('detail.fileBinary')}</p>
                      : (
                        <>
                          {read.truncated ? <p className={css.bodyStatus}>{t('detail.fileTruncated')}</p> : null}
                          <pre className={css.bodyPre}>{read.markdown}</pre>
                        </>
                      )}
            </div>
          </section>
        </div>

        <aside className={css.detailSide}>
          <div className={css.sideActionRow}>
            <Button
              variant={skill.modelInvocable ? 'outline' : 'primary'}
              className={css.enableButton}
              aria-pressed={skill.modelInvocable}
              onClick={toggleClick}
            >
              {skill.modelInvocable ? t('detail.disable') : t('detail.enable')}
            </Button>
            {!plazaEligible(skill) ? null : canSubmit(share.status) ? (
              <Button variant="outline" disabled={shareBusy || shareDisabled} onClick={shareClick}>
                {share.status === 'rejected' ? t('plaza.resubmit') : t('plaza.share')}
              </Button>
            ) : share.sharedByMe && share.record !== undefined ? (
              <Button variant="outline" disabled={shareBusy} onClick={unshareClick}>{t('plaza.unshare')}</Button>
            ) : null}
          </div>

          <section className={css.sideCard + ' ' + css.sideInfoCard} aria-label={t('detail.info')}>
            <h2 className={css.sideHeading}>{t('detail.info')}</h2>
            <dl className={css.sideFacts}>
              {facts.map(item => (
                <div className={css.sideFact} key={item.key}>
                  <dt className={css.sideFactLabel}>{t(item.key)}</dt>
                  <dd className={css.sideFactValue}>{item.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={css.sideCard} aria-label={t('detail.fileTreeLabel')}>
            <h2 className={css.sideHeading}>{t('detail.fileTree')}</h2>
            {files.status === 'loading'
              ? <p className={css.bodyStatus}>{t('detail.filesLoading')}</p>
              : files.status === 'error'
                ? <p className={css.bodyStatus + ' ' + css.statusError}>{t('detail.filesError')}: {files.message}</p>
                : (
                  <>
                    <TreeRows
                      nodes={tree}
                      depth={0}
                      label={t('detail.fileTreeLabel')}
                      selected={selected}
                      collapsed={collapsed}
                      onSelect={setSelected}
                      onToggle={treeToggle}
                    />
                    {files.payload.truncated ? <p className={css.bodyStatus}>{t('detail.treeTruncated')}</p> : null}
                  </>
                )}
          </section>
        </aside>
      </div>
    </div>
  )
}
