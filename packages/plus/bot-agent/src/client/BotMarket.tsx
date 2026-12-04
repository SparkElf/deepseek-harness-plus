/**
 * Agent marketplace: discover built-in template bots and copy one into the
 * user's own agents. Design-referenced from LobeHub (featured horizontal row,
 * category groups with a preview cap, filter pills, debounced search, and the
 * add state machine) with original components, glyphs, and copy.
 *
 * Search follows the client search rule through TextSearchIndex: name matches
 * fuzzily across every language, summary and retrieval text match as substrings.
 * A category facet or a non-empty query collapses the grouped browse into one
 * complete list. Adding copies the template through the host create route and
 * records its template id, so the card then reads as added.
 *
 * @module @sparkelf/dsh-bot-agent/client/BotMarket
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Button,
  IconCheckOutlineRegular,
  IconChevronRightOutlineRegular,
  IconCloseOutlineRegular,
  IconPlusOutlineRegular,
  IconSearchOutlineRegular,
  Input,
  Modal,
  Pill,
  StateDot,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import { TextSearchIndex, localizedValues, type SearchKeys } from '@deepseek-ai/dsh-util-text-search'
import type { BotWire } from '../api.ts'
import { BotAvatar } from './BotAvatar.tsx'
import { HueTile } from './HueTile.tsx'
import { BOT_TEMPLATES, CATEGORY_META, type BotTemplate, type TemplateCategory, type TemplateText } from './templates.ts'
import type { BotLocaleKey } from './locales.ts'
import css from './BotMarket.module.css'

/** Props of the marketplace surface. */
export interface BotMarketProps {
  t: (key: BotLocaleKey) => string
  /** Resolve a bilingual template string to the active locale. */
  resolveText: (text: TemplateText) => string
  /** The user's bots, used to mark a template already copied. */
  bots: BotWire[]
  /** Copy a template into a new bot; resolves the draft and refreshes the store. */
  addTemplate: (template: BotTemplate) => Promise<BotWire>
  /** Open an already-added bot in the My Agents detail form. */
  onOpenBot: (id: string) => void
}

/** Locale key naming each category. */
const CATEGORY_LABEL: Record<TemplateCategory, BotLocaleKey> = {
  coding: 'categoryCoding',
  design: 'categoryDesign',
  research: 'categoryResearch',
  product: 'categoryProduct',
  operations: 'categoryOperations',
  writing: 'categoryWriting',
}

/** Category groups ordered by descending template count; empty categories drop out. */
const GROUPS: readonly { category: TemplateCategory; templates: readonly BotTemplate[] }[] =
  (Object.keys(CATEGORY_META) as TemplateCategory[])
    .map(category => ({ category, templates: BOT_TEMPLATES.filter(template => template.category === category) }))
    .filter(group => group.templates.length > 0)
    .sort((a, b) => b.templates.length - a.templates.length)

/** Search keys: name fuzzily across languages, summary and retrieval text as substrings. */
function templateKeys(template: BotTemplate): SearchKeys {
  return {
    fuzzy: [template.id, ...localizedValues(template.name)],
    substring: [...localizedValues(template.summary), ...localizedValues(template.retrievalSummary)],
  }
}

/** Group preview cap (2×3) and complete-list cap, per the design reference. */
const PREVIEW_LIMIT = 6
const FLAT_LIMIT = 24
/** Keystroke settle delay before the query applies. */
const DEBOUNCE_MS = 250

/** The add control: a "+" button, a busy spinner, or an added badge. */
function AddControl({ added, adding, t, onAdd }: {
  added: boolean
  adding: boolean
  t: (key: BotLocaleKey) => string
  onAdd: () => void
}): ReactNode {
  if (added) {
    return <span className={css.addedTag}><IconCheckOutlineRegular size={12} />{t('added')}</span>
  }
  return (
    <Button size="sm" variant="outline" className={css.addButton} disabled={adding} aria-label={t('add')} onClick={onAdd}>
      {adding ? <StateDot state="ongoing" /> : <IconPlusOutlineRegular size={14} />}
    </Button>
  )
}

/** One template card: avatar, name, summary, and the add control; the body opens the preview. */
function TemplateCard({ template, resolveText, added, adding, t, onAdd, onPreview }: {
  template: BotTemplate
  resolveText: (text: TemplateText) => string
  added: boolean
  adding: boolean
  t: (key: BotLocaleKey) => string
  onAdd: () => void
  onPreview: () => void
}): ReactNode {
  return (
    <div className={css.card}>
      <button type="button" className={css.cardMain} onClick={onPreview}>
        <BotAvatar avatar={template.avatar} size={40} />
        <span className={css.cardBody}>
          <span className={css.cardName}>{resolveText(template.name)}</span>
          <span className={css.cardSummary}>{resolveText(template.summary)}</span>
        </span>
      </button>
      <AddControl added={added} adding={adding} t={t} onAdd={onAdd} />
    </div>
  )
}

/**
 * Render the marketplace.
 * @param props - copy resolver, locale text resolver, the user's bots, and the add/open callbacks.
 * @returns the featured row and category groups, or one complete list when filtering.
 */
export function BotMarket({ t, resolveText, bots, addTemplate, onOpenBot }: BotMarketProps): ReactNode {
  const [input, setInput] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<TemplateCategory | 'all'>('all')
  const [addingId, setAddingId] = useState<string | null>(null)
  const [preview, setPreview] = useState<BotTemplate | null>(null)
  const [error, setError] = useState<string | null>(null)

  // Debounce the query so filtering settles after the keystroke burst.
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(input) }, DEBOUNCE_MS)
    return () => { clearTimeout(timer) }
  }, [input])

  const index = useMemo(() => new TextSearchIndex(BOT_TEMPLATES, templateKeys), [])
  const matches = useMemo(() => index.search(query), [index, query])
  const addedIds = useMemo(() => new Set(bots.flatMap(bot => bot.templateId === undefined ? [] : [bot.templateId])), [bots])
  const visible = category === 'all' ? matches : matches.filter(template => template.category === category)
  const flat = query.trim() !== '' || category !== 'all'
  const featured = BOT_TEMPLATES.filter(template => template.featured)

  const add = (template: BotTemplate): void => {
    if (addingId !== null) return
    setAddingId(template.id)
    setError(null)
    void addTemplate(template)
      .catch((caught: unknown) => {
        console.error('[dsh-bot-agent] template add failed', caught)
        setError(t('addFailed'))
      })
      .finally(() => { setAddingId(null) })
  }

  const card = (template: BotTemplate): ReactNode => (
    <TemplateCard
      key={template.id}
      template={template}
      resolveText={resolveText}
      added={addedIds.has(template.id)}
      adding={addingId === template.id}
      t={t}
      onAdd={() => { add(template) }}
      onPreview={() => { setPreview(template) }}
    />
  )

  const previewBot = preview === null ? undefined : bots.find(bot => bot.templateId === preview.id)

  return (
    <div className={css.market}>
      <div className={css.toolbar}>
        <Input
          className={css.search as string}
          type="search"
          icon={<IconSearchOutlineRegular size={16} />}
          value={input}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          onChange={(event) => { setInput(event.currentTarget.value) }}
        />
        {input !== '' && (
          <button type="button" className={css.searchClear} aria-label={t('searchClear')} onClick={() => { setInput('') }}>
            <IconCloseOutlineRegular size={14} />
          </button>
        )}
      </div>

      <div className={css.pills}>
        <Pill active={category === 'all'} onClick={() => { setCategory('all') }}>{t('filterAll')}</Pill>
        {GROUPS.map(group => (
          <Pill key={group.category} active={category === group.category} onClick={() => { setCategory(group.category) }}>
            {t(CATEGORY_LABEL[group.category])}
          </Pill>
        ))}
      </div>

      {error !== null && <p className={css.error} role="alert">{error}</p>}

      {flat
        ? (
          <div className={css.section}>
            {visible.length === 0
              ? <div className={css.state}>{t('marketEmpty')}</div>
              : <div className={css.grid}>{visible.slice(0, FLAT_LIMIT).map(card)}</div>}
          </div>
        )
        : (
          <>
            <section className={css.section}>
              <h2 className={css.sectionTitle}>{t('featured')}</h2>
              <div className={css.featuredRow}>{featured.map(card)}</div>
            </section>
            {GROUPS.map(group => (
              <section className={css.section} key={group.category}>
                <div className={css.groupHeader}>
                  <span className={css.groupTitle}>{t(CATEGORY_LABEL[group.category])}</span>
                  <span className={css.groupCount}>{group.templates.length}</span>
                  <button type="button" className={css.viewAll} onClick={() => { setCategory(group.category) }}>
                    {t('viewAll')}<IconChevronRightOutlineRegular size={14} />
                  </button>
                </div>
                <div className={css.grid}>{group.templates.slice(0, PREVIEW_LIMIT).map(card)}</div>
              </section>
            ))}
          </>
        )}

      <Modal
        open={preview !== null}
        onClose={() => { setPreview(null) }}
        title={preview === null ? '' : resolveText(preview.name)}
        closeLabel={t('close')}
        footer={preview === null ? undefined : previewBot !== undefined
          ? (
            <Button variant="primary" onClick={() => { onOpenBot(previewBot.id); setPreview(null) }}>
              {t('openInMine')}
            </Button>
          )
          : (
            <Button variant="primary" disabled={addingId === preview.id} onClick={() => { add(preview) }}>
              {addingId === preview.id ? t('adding') : t('add')}
            </Button>
          )}
      >
        {preview !== null && (
          <div className={css.preview}>
            <div className={css.previewHead}>
              <BotAvatar avatar={preview.avatar} size={48} />
              <div className={css.previewHeading}>
                <span className={css.previewName}>{resolveText(preview.name)}</span>
                <span className={css.previewCategory}>
                  <HueTile hue={CATEGORY_META[preview.category].hue} glyph={CATEGORY_META[preview.category].glyph} size={16} />
                  {t(CATEGORY_LABEL[preview.category])}
                </span>
              </div>
            </div>
            <p className={css.previewSummary}>{resolveText(preview.summary)}</p>
            <div className={css.previewSection}>{t('presetSection')}</div>
            <PreviewField label={t('fieldIdentity')} value={resolveText(preview.preset.identity)} />
            <PreviewField label={t('fieldDuties')} value={resolveText(preview.preset.duties)} />
            <PreviewField label={t('fieldWorkStyle')} value={resolveText(preview.preset.workStyle)} />
            <PreviewField label={t('fieldReplyStyle')} value={resolveText(preview.preset.replyStyle)} />
            <div className={css.previewSection}>{t('retrievalSection')}</div>
            <PreviewField label={t('fieldRetrievalSummary')} value={resolveText(preview.retrievalSummary)} />
          </div>
        )}
      </Modal>
    </div>
  )
}

/** One read-only labelled field in the template preview. */
function PreviewField({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className={css.previewField}>
      <span className={css.previewLabel}>{label}</span>
      <span className={css.previewValue}>{value}</span>
    </div>
  )
}
