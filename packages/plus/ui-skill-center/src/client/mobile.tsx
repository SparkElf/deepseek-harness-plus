/**
 * Package-local mobile framework for the skill center: a responsive tab bar
 * that sits inline on desktop and becomes a fixed bottom bar with safe-area
 * clearance on narrow screens, a safe-area inset wrapper, and a burger-triggered
 * filter drawer. Self-written; the shared promotion to ui-primitives and the
 * agent-market application are coordinated follow-ups.
 *
 * @module @sparkelf/dsh-client-ui-skill-center/client/mobile
 */
import type { ReactNode } from 'react'
import { IconSlidersTwoOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './SkillCenterPage.module.css'

/** One tab bar entry. */
export interface TabBarItem {
  value: string
  label: string
  count: number
}

/**
 * The skill center's tab navigation: one `tablist` in the DOM, styled as inline
 * pills on desktop and as a fixed bottom bar on narrow screens, so the tab count
 * and roles stay identical across breakpoints.
 * @param props - the entries, the active value, the select handler, and the accessible label.
 * @returns the tab bar.
 */
export function TabBar({ items, active, onSelect, label }: {
  items: readonly TabBarItem[]
  active: string
  onSelect(value: string): void
  label: string
}): ReactNode {
  return (
    <div className={css.tabs} role="tablist" aria-label={label}>
      {items.map(row => (
        <button
          key={row.value}
          type="button"
          role="tab"
          id={'skill-center-tab-' + row.value}
          aria-selected={active === row.value}
          aria-controls={'skill-center-panel-' + row.value}
          className={active === row.value ? css.tab + ' ' + css.tabActive : css.tab}
          data-tab={row.value}
          onClick={() => { onSelect(row.value) }}
        >
          <span className={css.tabLabel}>{row.label}</span>
          {row.count === 0 ? null : <span className={css.tabCount}>{row.count}</span>}
        </button>
      ))}
    </div>
  )
}

/**
 * Wrap content with the device safe-area insets so a fixed bar or page edge
 * clears the notch and home indicator.
 * @param props - the content and an optional extra class.
 * @returns the inset wrapper.
 */
export function SafeArea({ children, className }: { children: ReactNode; className?: string | undefined }): ReactNode {
  return <div className={className === undefined ? css.safeArea : css.safeArea + ' ' + className}>{children}</div>
}

/**
 * A burger-triggered filter drawer: the trigger shows only on narrow screens,
 * where the panel becomes a slide-in drawer over a scrim; on desktop the panel
 * stays inline and the trigger and scrim are hidden.
 * @param props - open state, toggle handler, accessible label, and the filter content.
 * @returns the filter wrapper.
 */
export function Burger({ open, onToggle, label, children }: {
  open: boolean
  onToggle(): void
  label: string
  children: ReactNode
}): ReactNode {
  return (
    <div className={css.filterWrap}>
      <button
        type="button"
        className={css.burger}
        aria-expanded={open}
        aria-label={label}
        onClick={onToggle}
      >
        <IconSlidersTwoOutlineRegular size={16} />
        <span>{label}</span>
      </button>
      <div className={open ? css.filterPanel + ' ' + css.filterPanelOpen : css.filterPanel} data-filter-panel>
        {children}
      </div>
      {open ? <div className={css.filterScrim} data-filter-scrim onClick={onToggle} /> : null}
    </div>
  )
}
