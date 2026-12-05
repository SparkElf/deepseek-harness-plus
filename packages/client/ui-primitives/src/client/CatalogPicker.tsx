/**
 * A searchable, checkable catalog: a search field over a scrollable list of
 * rows (semantic icon, name, description, checkbox) plus selected chips with
 * per-item removal and clear. Shared by the skill center and the bot scope
 * selector so every name list reads and behaves the same. Search follows the
 * client search rule through TextSearchIndex: the name fuzzily, the description
 * as a substring.
 *
 * Cordis-free: every label arrives as a prop; the primitive owns no copy.
 *
 * @module @deepseek-ai/dsh-client-ui-primitives/client/CatalogPicker
 */
import { useMemo, useState, type ReactNode } from 'react'
import { TextSearchIndex, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import { Checkbox } from './Checkbox.tsx'
import { IconCloseOutlineRegular } from './icons/index.tsx'
import { IconSearchOutlineRegular } from './icons/index.tsx'
import { Input } from './Input.tsx'
import css from './CatalogPicker.module.css'

/** One selectable catalog row. */
export interface CatalogItem {
  /** Stable identity; the selection list stores these. */
  id: string
  /** Displayed name; matched fuzzily by search. */
  title: string
  /** Optional routing description; matched as a substring and shown under the name. */
  description?: string | undefined
  /** Optional semantic icon node rendered at the row head. */
  icon?: ReactNode | undefined
}

/** Props of the catalog picker; all copy is caller-owned. */
export interface CatalogPickerProps {
  /** The full offered list in display order. */
  items: readonly CatalogItem[]
  /** The selected item ids. */
  selected: readonly string[]
  /** Request a selection change for one item. */
  onToggle: (id: string, checked: boolean) => void
  /** Clear the whole selection. */
  onClear: () => void
  /** Search field placeholder and accessible name. */
  searchLabel: string
  /** Row group accessible name. */
  listLabel: string
  /** Shown when a search matches nothing. */
  noMatches: string
  /** Chip remove accessible-name prefix. */
  removeLabel: string
  /** Clear button text. */
  clearLabel: string
}

/** Search keys: the name fuzzily, the description as a substring. */
function itemKeys(item: CatalogItem): SearchKeys {
  return { fuzzy: [item.title], substring: [item.description] }
}

/**
 * Render the searchable checkable catalog with selection chips.
 * @param props - the offered items, selection, callbacks, and caller-owned copy.
 * @returns the search field, the row list, and the selected chips.
 */
export function CatalogPicker({
  items, selected, onToggle, onClear, searchLabel, listLabel, noMatches, removeLabel, clearLabel,
}: CatalogPickerProps): ReactNode {
  const [query, setQuery] = useState('')
  const index = useMemo(() => new TextSearchIndex(items, itemKeys), [items])
  const matches = useMemo(() => index.search(query), [index, query])
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const titleOf = useMemo(() => new Map(items.map(item => [item.id, item.title])), [items])
  return (
    <div className={css.root} data-catalog-picker>
      <Input
        className={css.search as string}
        type="search"
        icon={<IconSearchOutlineRegular size={16} />}
        value={query}
        placeholder={searchLabel}
        aria-label={searchLabel}
        onChange={(event) => { setQuery(event.currentTarget.value) }}
      />
      {matches.length === 0
        ? <p className={css.empty}>{noMatches}</p>
        : (
          <div className={css.list} role="group" aria-label={listLabel}>
            {matches.map(item => (
              <div key={item.id} className={css.row} data-catalog-item={item.id}>
                {item.icon !== undefined && <span className={css.rowIcon}>{item.icon}</span>}
                <span className={css.rowBody}>
                  <Checkbox
                    checked={selectedSet.has(item.id)}
                    onChange={(checked) => { onToggle(item.id, checked) }}
                    label={item.title}
                  />
                  {item.description !== undefined && item.description !== '' && (
                    <span className={css.rowDescription}>{item.description}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      {selected.length > 0 && (
        <div className={css.chips} data-catalog-chips>
          {selected.map(id => (
            <span key={id} className={css.chip}>
              {titleOf.get(id) ?? id}
              <button
                type="button"
                className={css.chipRemove}
                aria-label={`${removeLabel} ${titleOf.get(id) ?? id}`}
                onClick={() => { onToggle(id, false) }}
              >
                <IconCloseOutlineRegular size={12} />
              </button>
            </span>
          ))}
          <button type="button" className={css.clear} onClick={onClear}>{clearLabel}</button>
        </div>
      )}
    </div>
  )
}
