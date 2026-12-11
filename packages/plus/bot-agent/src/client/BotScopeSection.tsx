/**
 * The detail's editable scope card: one block per stored policy — tools and
 * skills as a mode switch over the shared searchable catalog (semantic icon,
 * name, description, checkbox), the knowledge scope as a mode switch over a
 * checkable file tree. The parent owns the draft values; saving writes them to
 * the bot entity, and enforcement applies them to new sessions. The name
 * universes come from the composition route's empty (universe) read; a failed
 * read offers a retry.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotScopeSection
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Button, CatalogPicker, SegmentedControl, SemanticFileIcon, type CatalogItem } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { BotCatalogEntryWire, BotKbScopeWire, BotPolicyWire } from '../api.ts'
import { BotApi } from './api.ts'
import { KbTreeSelect } from './KbTreeSelect.tsx'
import type { BotLocaleKey } from './locales.ts'
import css from './BotScopeSection.module.css'

/** The section's read of the deployment name universes. */
type Universes =
  | { status: 'loading' }
  | { status: 'ready'; tools: BotCatalogEntryWire[]; skills: BotCatalogEntryWire[] }
  | { status: 'error' }

/** One tool/skill policy editor: mode switch over the shared searchable catalog. */
function PolicyEditor({ id, title, value, entries, read, onChange, onRetry, searchLabel, t }: {
  id: string
  title: string
  value: BotPolicyWire
  entries: BotCatalogEntryWire[]
  read: Universes['status']
  onChange: (next: BotPolicyWire) => void
  onRetry: () => void
  searchLabel: string
  t: (key: BotLocaleKey) => string
}): ReactNode {
  const items: CatalogItem[] = entries.map(entry => ({
    id: entry.name,
    title: entry.name,
    description: entry.description,
    icon: <SemanticFileIcon name={entry.name} description={entry.description} size={32} />,
  }))
  const toggle = (name: string, checked: boolean): void => {
    const list = checked ? [...value.list, name] : value.list.filter(entry => entry !== name)
    onChange({ mode: value.mode, list })
  }
  return (
    <div className={css.block} data-policy={id}>
      <div className={css.head}>
        <span className={css.title}>{title}</span>
        <SegmentedControl<BotPolicyWire['mode']>
          id={id}
          value={value.mode}
          label={title}
          options={[
            { value: 'all', label: t('compositionAll') },
            { value: 'allow', label: t('compositionAllow') },
            { value: 'deny', label: t('compositionDeny') },
          ]}
          onChange={(mode) => { onChange({ mode, list: value.list }) }}
        />
      </div>
      {value.mode === 'all'
        ? <p className={css.hint}>{t('policyAllHint')}</p>
        : read === 'loading'
          ? <p className={css.hint}>{t('loading')}</p>
          : read === 'error'
            ? (
              <div className={css.state}>
                <span role="alert">{t('error')}</span>
                <Button size="sm" onClick={onRetry}>{t('retry')}</Button>
              </div>
            )
            : (
              <>
                <p className={css.hint}>{value.mode === 'allow' ? t('policyAllowHint') : t('policyDenyHint')}</p>
                <CatalogPicker
                  items={items}
                  selected={value.list}
                  onToggle={toggle}
                  onClear={() => { onChange({ mode: value.mode, list: [] }) }}
                  searchLabel={searchLabel}
                  listLabel={title}
                  noMatches={t('scopeNoMatches')}
                  removeLabel={t('scopeRemove')}
                  clearLabel={t('scopeClear')}
                />
              </>
            )}
    </div>
  )
}

/** The knowledge-scope editor: mode switch plus the checkable file tree when narrowed. */
function KbEditor({ value, onChange, t }: {
  value: BotKbScopeWire
  onChange: (next: BotKbScopeWire) => void
  t: (key: BotLocaleKey) => string
}): ReactNode {
  return (
    <div className={css.block} data-policy="bot-scope-kb">
      <div className={css.head}>
        <span className={css.title}>{t('scopeKb')}</span>
        <SegmentedControl<BotKbScopeWire['mode']>
          id="bot-scope-kb"
          value={value.mode}
          label={t('scopeKb')}
          options={[
            { value: 'all', label: t('compositionAll') },
            { value: 'include', label: t('kbInclude') },
            { value: 'exclude', label: t('kbExclude') },
          ]}
          onChange={(mode) => { onChange({ mode, paths: value.paths }) }}
        />
      </div>
      {value.mode === 'all'
        ? <p className={css.hint}>{t('policyAllHint')}</p>
        : <KbTreeSelect value={value} onChange={onChange} t={t} />}
    </div>
  )
}

/**
 * Render the editable scope card.
 * @param props - the three draft policies, their change callbacks, and the locale resolver.
 * @returns the heading and the three policy editors.
 */
export function BotScopeSection({ kbScope, skillPolicy, toolPolicy, onKbScope, onSkillPolicy, onToolPolicy, t }: {
  kbScope: BotKbScopeWire
  skillPolicy: BotPolicyWire
  toolPolicy: BotPolicyWire
  onKbScope: (next: BotKbScopeWire) => void
  onSkillPolicy: (next: BotPolicyWire) => void
  onToolPolicy: (next: BotPolicyWire) => void
  t: (key: BotLocaleKey) => string
}): ReactNode {
  const [universes, setUniverses] = useState<Universes>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let cancelled = false
    setUniverses({ status: 'loading' })
    const api = new BotApi()
    void api.composition({})
      .then((composition) => {
        if (!cancelled) setUniverses({ status: 'ready', tools: composition.toolUniverse, skills: composition.skillUniverse })
      })
      .catch(() => { if (!cancelled) setUniverses({ status: 'error' }) })
    return () => { cancelled = true }
  }, [attempt])

  const entries = universes.status === 'ready' ? universes : { tools: [], skills: [] }
  const retry = (): void => { setAttempt(current => current + 1) }
  return (
    <>
      <div className={css.section}>{t('scopeSection')}</div>
      <section className={css.card} data-bot-scope>
        <PolicyEditor id="bot-scope-tools" title={t('compositionTools')} value={toolPolicy} entries={entries.tools} read={universes.status} onChange={onToolPolicy} onRetry={retry} searchLabel={t('scopeSearchTools')} t={t} />
        <PolicyEditor id="bot-scope-skills" title={t('compositionSkills')} value={skillPolicy} entries={entries.skills} read={universes.status} onChange={onSkillPolicy} onRetry={retry} searchLabel={t('scopeSearchSkills')} t={t} />
        <KbEditor value={kbScope} onChange={onKbScope} t={t} />
      </section>
    </>
  )
}
