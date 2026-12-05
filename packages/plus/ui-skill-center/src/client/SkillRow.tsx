/**
 * One skill market row: a semantic file icon, the name and summary, the model
 * invocation switch, a visible publish CTA, and an overflow menu holding the
 * detail, unshare, and danger delete actions. The row body opens the skill's
 * inner detail page (owned by the panel), not a dialog.
 *
 * Design-referenced from LobeHub's skill market (installed row → overflow menu
 * with danger uninstall) with original components, glyphs, and copy.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillRow
 */
import { useState, type ReactNode } from 'react'
import {
  Button,
  IconEllipsisOutlineRegular,
  IconEyeOutlineRegular,
  IconShareOutlineRegular,
  IconTrashOutlineRegular,
  Menu,
  MenuItemButton,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'
import { SkillFileIcon } from './SkillFileIcon.tsx'
import type { SkillCategory } from './categories.ts'
import type { SkillEntry } from './api.ts'
import { canSubmit, type PlazaShare } from './plaza.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** The row's render inputs. */
export interface SkillRowProps {
  skill: SkillEntry
  category: SkillCategory
  t: (key: SkillCenterLocaleKey) => string
  share: PlazaShare
  shareBusy: boolean
  shareDisabled: boolean
  onToggle: (skill: SkillEntry, enabled: boolean) => void
  onDelete: (skill: SkillEntry) => void
  onShare: (skill: SkillEntry) => void
  onUnshare: (skill: SkillEntry, id: number) => void
  onOpenDetail: (skill: SkillEntry) => void
}

/**
 * Render one skill row.
 * @param props - the entry, its category, the API client and viewing context, the share state, and the actions.
 * @returns the row.
 */
export function SkillRow({
  skill, category, t, share, shareBusy, shareDisabled, onToggle, onDelete, onShare, onUnshare, onOpenDetail,
}: SkillRowProps): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  // A project skill can come from a workspace other than the one being viewed, so its
  // origin is shown rather than left to look like it belongs to the workspace on screen.
  const foreign = skill.isActiveWorkspace === false && skill.workspaceName !== undefined
  const shareLabel = share.status === 'approved' ? t('plaza.statusApproved')
    : share.status === 'pending' ? t('plaza.statusPending')
      : share.status === 'rejected' ? t('plaza.statusRejected') : t('plaza.statusLocal')
  const deletable = skill.path !== undefined && skill.linked !== true
  return (
    <li className={foreign ? css.row + ' ' + css.rowForeign : css.row} data-skill-name={skill.name} data-plaza-status={share.status} data-category={category}>
      <button type="button" className={css.rowMain} onClick={() => { onOpenDetail(skill) }}>
        <SkillFileIcon name={skill.name} category={category} description={skill.description} size={40} />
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
          <MenuItemButton icon={<IconEyeOutlineRegular size={14} />} onSelect={() => { setMenuOpen(false); onOpenDetail(skill) }}>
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
    </li>
  )
}
