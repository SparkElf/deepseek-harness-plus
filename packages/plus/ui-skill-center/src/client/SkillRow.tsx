/**
 * One skill market row: a semantic file icon, the name and summary, the model
 * invocation switch, a shared badge only once the plaza approves an eligible
 * skill, and an overflow menu holding the publish/unshare (non-bundled),
 * detail, and danger delete actions. The row surface keeps only the switch
 * and the menu trigger; the row body opens the skill's inner detail page
 * (owned by the panel), not a dialog.
 *
 * Design-referenced from LobeHub's skill market (installed row → overflow menu
 * with danger uninstall) with original components, glyphs, and copy.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/SkillRow
 */
import { useCallback, useState, type ReactNode } from 'react'
import {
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
import { canSubmit, plazaEligible, type PlazaShare } from './plaza.ts'
import type { SkillCenterLocaleKey } from './locales.ts'

/** The row's render inputs. */
export interface SkillRowProps {
  skill: SkillEntry
  category: SkillCategory
  /** The source group this row renders under; travels back with the detail open. */
  groupKey: string
  t: (key: SkillCenterLocaleKey) => string
  share: PlazaShare
  shareBusy: boolean
  shareDisabled: boolean
  onToggle: (skill: SkillEntry, enabled: boolean) => void
  onDelete: (skill: SkillEntry) => void
  onShare: (skill: SkillEntry) => void
  onUnshare: (skill: SkillEntry, id: number) => void
  onOpenDetail: (skill: SkillEntry, groupKey: string) => void
}

/**
 * Render one skill row.
 * @param props - the entry, its category, the API client and viewing context, the share state, and the actions.
 * @returns the row.
 */
export function SkillRow({
  skill, category, groupKey, t, share, shareBusy, shareDisabled, onToggle, onDelete, onShare, onUnshare, onOpenDetail,
}: SkillRowProps): ReactNode {
  const [menuOpen, setMenuOpen] = useState(false)
  const closeMenu = useCallback(() => { setMenuOpen(false) }, [])
  const toggleMenu = useCallback(() => { setMenuOpen(value => !value) }, [])
  const openDetail = useCallback(() => { onOpenDetail(skill, groupKey) }, [onOpenDetail, skill, groupKey])
  const shareSelect = useCallback(() => { setMenuOpen(false); onShare(skill) }, [onShare, skill])
  const detailSelect = useCallback(() => { setMenuOpen(false); onOpenDetail(skill, groupKey) }, [onOpenDetail, skill, groupKey])
  const unshareSelect = useCallback(() => {
    setMenuOpen(false)
    if (share.record !== undefined) onUnshare(skill, share.record.id)
  }, [onUnshare, skill, share.record])
  const deleteSelect = useCallback(() => { setMenuOpen(false); onDelete(skill) }, [onDelete, skill])
  // A project skill can come from a workspace other than the one being viewed, so its
  // origin is shown rather than left to look like it belongs to the workspace on screen.
  const foreign = skill.isActiveWorkspace === false && skill.workspaceName !== undefined
  const deletable = skill.path !== undefined && skill.linked !== true
  const eligible = plazaEligible(skill)
  return (
    <li className={foreign ? css.row + ' ' + css.rowForeign : css.row} data-skill-name={skill.name} data-plaza-status={share.status} data-category={category}>
      <button type="button" className={css.rowMain} onClick={openDetail}>
        <SkillFileIcon name={skill.name} category={category} description={skill.description} size={40} artwork={skill.icon} />
        <span className={css.rowBody}>
          <span className={css.rowTitleRow}>
            <span className={css.rowTitle}>{skill.i18n?.title ?? skill.name}</span>
            {skill.workspaceName === undefined ? null : <span className={css.workspaceBadge}>{skill.workspaceName}</span>}
            {eligible && share.status === 'approved' ? (
              <span className={css.plazaBadge + ' ' + css.plazaBadgeApproved} data-plaza-status={share.status} data-plaza-shared>
                {t('plaza.sharedTag')}
              </span>
            ) : null}
          </span>
          <span className={css.rowSummary}>{skill.summary || skill.description}</span>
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
        <Menu
          open={menuOpen}
          onClose={closeMenu}
          align="end"
          portal
          anchor={(
            <button
              type="button"
              className={css.iconButton}
              aria-label={t('action.more')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={toggleMenu}
            >
              <IconEllipsisOutlineRegular size={16} />
            </button>
          )}
        >
          {eligible && canSubmit(share.status) ? (
            <MenuItemButton
              icon={<IconShareOutlineRegular size={14} />}
              disabled={shareBusy || shareDisabled}
              onSelect={shareSelect}
            >
              {share.status === 'rejected' ? t('plaza.resubmit') : t('plaza.share')}
            </MenuItemButton>
          ) : null}
          {eligible && share.sharedByMe && share.record !== undefined ? (
            <MenuItemButton
              icon={<IconShareOutlineRegular size={14} />}
              disabled={shareBusy}
              onSelect={unshareSelect}
            >
              {t('plaza.unshare')}
            </MenuItemButton>
          ) : null}
          <MenuItemButton icon={<IconEyeOutlineRegular size={14} />} onSelect={detailSelect}>
            {t('action.showDetail')}
          </MenuItemButton>
          {!eligible ? (
            <MenuItemButton
              danger
              separatorBefore
              icon={<IconTrashOutlineRegular size={14} />}
              disabled
              disabledReason={t('delete.builtinBlocked')}
              onSelect={deleteSelect}
            >
              {t('action.delete')}
            </MenuItemButton>
          ) : deletable ? (
            <MenuItemButton danger separatorBefore icon={<IconTrashOutlineRegular size={14} />} onSelect={deleteSelect}>
              {t('action.delete')}
            </MenuItemButton>
          ) : null}
        </Menu>
      </div>
    </li>
  )
}
