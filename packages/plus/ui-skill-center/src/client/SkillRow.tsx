/**
 * One skill market row: a category hue tile, the name and summary, the model
 * invocation switch, a visible publish CTA, and an overflow menu holding the
 * detail, unshare, and danger delete actions. The row body opens the detail
 * dialog, which states the skill's facts and shows its own SKILL.md.
 *
 * Design-referenced from LobeHub's skill market (installed row → overflow menu
 * with danger uninstall) with original components, glyphs, and copy.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillRow
 */
import { useEffect, useState, type ReactNode } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconEllipsisOutlineRegular,
  IconEyeOutlineRegular,
  IconShareOutlineRegular,
  IconTrashOutlineRegular,
  Menu,
  MenuItemButton,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'
import { HueTile } from './HueTile.tsx'
import { SkillAvatar } from './SkillAvatar.tsx'
import { CATEGORY_META, type SkillCategory } from './categories.ts'
import type { SkillApi, SkillEntry } from './api.ts'
import { canSubmit, type PlazaShare } from './plaza.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** How the detail dialog is currently showing one skill's body. */
type BodyState =
  | { kind: 'loading' }
  | { kind: 'ready'; content: string }
  | { kind: 'failed'; message: string }

/** The row's render inputs. */
export interface SkillRowProps {
  skill: SkillEntry
  category: SkillCategory
  api: SkillApi
  cwd: string | undefined
  t(key: SkillCenterLocaleKey): string
  share: PlazaShare
  shareBusy: boolean
  shareDisabled: boolean
  onToggle(skill: SkillEntry, enabled: boolean): void
  onDelete(skill: SkillEntry): void
  onShare(skill: SkillEntry): void
  onUnshare(skill: SkillEntry, id: number): void
}

/**
 * Render one skill row and its detail dialog.
 * @param props - the entry, its category, the API client and viewing context, the share state, and the actions.
 * @returns the row.
 */
export function SkillRow({
  skill, category, api, cwd, t, share, shareBusy, shareDisabled, onToggle, onDelete, onShare, onUnshare,
}: SkillRowProps): ReactNode {
  const [open, setOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [body, setBody] = useState<BodyState>({ kind: 'loading' })
  // The body is read when the dialog opens rather than with the list: the listing spans
  // every workspace a session names, and pulling every skill's Markdown would cost a read
  // per row for text most rows never show.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setBody({ kind: 'loading' })
    void api.content(skill.name, skill.path, cwd)
      .then((payload) => { if (!cancelled) setBody({ kind: 'ready', content: payload.content }) })
      .catch((error: unknown) => {
        if (!cancelled) setBody({ kind: 'failed', message: error instanceof Error ? error.message : String(error) })
      })
    return () => { cancelled = true }
  }, [open, api, skill.name, skill.path, cwd])
  // A project skill can come from a workspace other than the one being viewed, so its
  // origin is shown rather than left to look like it belongs to the workspace on screen.
  const foreign = skill.isActiveWorkspace === false && skill.workspaceName !== undefined
  const meta = CATEGORY_META[category]
  const shareLabel = share.status === 'approved' ? t('plaza.statusApproved')
    : share.status === 'pending' ? t('plaza.statusPending')
      : share.status === 'rejected' ? t('plaza.statusRejected') : t('plaza.statusLocal')
  const deletable = skill.path !== undefined && skill.linked !== true
  const details: { key: SkillCenterLocaleKey; value: string }[] = []
  if (skill.whenToUse !== undefined) details.push({ key: 'detail.whenToUse', value: skill.whenToUse })
  details.push({ key: 'detail.category', value: t(('category.' + category) as SkillCenterLocaleKey) })
  details.push({ key: 'detail.source', value: skill.level })
  if (skill.provider !== undefined) details.push({ key: 'detail.provider', value: skill.provider })
  if (skill.path !== undefined) details.push({ key: 'detail.path', value: skill.path })
  return (
    <li className={foreign ? css.row + ' ' + css.rowForeign : css.row} data-skill-name={skill.name} data-plaza-status={share.status} data-category={category}>
      <button type="button" className={css.rowMain} onClick={() => { setOpen(true) }}>
        <SkillAvatar seed={skill.name} size={40} />
        <span className={css.rowBody}>
          <span className={css.rowTitleRow}>
            <span className={css.rowTitle}>{skill.i18n?.title ?? skill.name}</span>
            {skill.workspaceName === undefined ? null : <span className={css.workspaceBadge}>{skill.workspaceName}</span>}
            <span
              className={css.plazaBadge + ' ' + (share.status === 'approved' ? css.plazaBadgeApproved : share.status === 'rejected' ? css.plazaBadgeRejected : share.status === 'pending' ? css.plazaBadgePending : css.plazaBadgeLocal)}
              data-plaza-status={share.status}
            >
              {shareLabel}
            </span>
            {share.status === 'approved' ? <span className={css.plazaSharedTag} data-plaza-shared>{t('plaza.sharedTag')}</span> : null}
          </span>
          <span className={css.rowSummary}>{skill.i18n?.summary ?? skill.description}</span>
          {share.status === 'rejected' && share.record?.reviewNote !== undefined ? (
            <span className={css.plazaReason}>{t('plaza.reason')}: {share.record.reviewNote}</span>
          ) : null}
        </span>
      </button>
      <div className={css.rowEnd}>
        <button
          type="button"
          className={skill.modelInvocable ? css.switch + ' ' + css.switchOn : css.switch}
          aria-label={skill.modelInvocable ? t('skill.disabled') : t('skill.enabled')}
          aria-pressed={skill.modelInvocable}
          onClick={() => { onToggle(skill, !skill.modelInvocable) }}
        />
        {canSubmit(share.status) ? (
          <Button variant="primary" size="sm" className={css.rowCta} disabled={shareBusy || shareDisabled} onClick={() => { onShare(skill) }}>
            {share.status === 'rejected' ? t('plaza.resubmit') : t('plaza.share')}
          </Button>
        ) : null}
        <Menu
          open={menuOpen}
          onClose={() => { setMenuOpen(false) }}
          align="end"
          portal
          anchor={(
            <button
              type="button"
              className={css.iconButton}
              aria-label={t('action.more')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => { setMenuOpen(value => !value) }}
            >
              <IconEllipsisOutlineRegular size={16} />
            </button>
          )}
        >
          <MenuItemButton icon={<IconEyeOutlineRegular size={14} />} onSelect={() => { setMenuOpen(false); setOpen(true) }}>
            {t('action.showDetail')}
          </MenuItemButton>
          {share.sharedByMe && share.record !== undefined ? (
            <MenuItemButton
              icon={<IconShareOutlineRegular size={14} />}
              disabled={shareBusy}
              onSelect={() => { setMenuOpen(false); if (share.record !== undefined) onUnshare(skill, share.record.id) }}
            >
              {t('plaza.unshare')}
            </MenuItemButton>
          ) : null}
          {deletable ? (
            <MenuItemButton danger icon={<IconTrashOutlineRegular size={14} />} onSelect={() => { setMenuOpen(false); onDelete(skill) }}>
              {t('action.delete')}
            </MenuItemButton>
          ) : null}
        </Menu>
      </div>
      <Modal
        open={open}
        onClose={() => { setOpen(false) }}
        title={skill.name}
        closeLabel={t('action.close')}
        className={css.dialog as string}
        footer={(
          <Button variant="outline" onClick={() => { setOpen(false) }}>{t('action.close')}</Button>
        )}
      >
        <div className={css.detailHead}>
          <SkillAvatar seed={skill.name} size={56} />
          <div className={css.detailHeading}>
            <div className={css.detailName}>{skill.i18n?.title ?? skill.name}</div>
            <div className={css.detailMeta}>
              <span className={css.installedPill}><IconCheckOutlineRegular size={12} />{t('detail.installed')}</span>
              <span className={css.categoryTag}>
                <HueTile hue={meta.hue} sat={meta.sat} glyph={meta.glyph} size={16} />
                {t(('category.' + category) as SkillCenterLocaleKey)}
              </span>
            </div>
          </div>
        </div>
        <div className={css.cardMarks}>
          <span className={skill.modelInvocable ? css.mark + ' ' + css.markOn : css.mark + ' ' + css.markOff}>
            {t('skill.modelInvocable')}
          </span>
          <span className={skill.userInvocable ? css.mark + ' ' + css.markOn : css.mark + ' ' + css.markOff}>
            {t('skill.userInvocable')}
          </span>
          {skill.linked === true ? <span className={css.mark + ' ' + css.markDanger}>{t('skill.linked')}</span> : null}
        </div>
        <dl className={css.detail}>
          {details.map(item => (
            <div className={css.detailRow} key={item.key}>
              <dt className={css.detailLabel}>{t(item.key)}</dt>
              <dd className={css.detailValue}>{item.value}</dd>
            </div>
          ))}
        </dl>
        {/* What the dialog is opened for: the skill's own Markdown, as the file
            holds it. Plain text, so nothing in a skill body can restyle the panel. */}
        <section className={css.body}>
          <h3 className={css.bodyLabel}>{t('detail.content')}</h3>
          {body.kind === 'loading' ? <p className={css.bodyStatus}>{t('content.loading')}</p> : null}
          {body.kind === 'failed' ? (
            <p className={css.bodyError}>{t('content.failed')}: {body.message}</p>
          ) : null}
          {body.kind === 'ready' ? (
            <pre className={css.bodyPre} data-skill-body={skill.name}>{body.content}</pre>
          ) : null}
        </section>
      </Modal>
    </li>
  )
}
