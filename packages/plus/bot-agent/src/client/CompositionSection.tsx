/**
 * The detail's read-only tools/skills card: each policy's mode beside the names
 * it enables and excludes, as plain text chips. Reads the host composition
 * route for a stored bot or a marketplace template.
 *
 * @module @sparkelf/dsh-bot-agent/client/CompositionSection
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { BotCompositionWire, BotPolicyViewWire } from '../api.ts'
import { BotApi } from './api.ts'
import type { BotLocaleKey } from './locales.ts'
import css from './BotMarket.module.css'

/** The section's read of the composition route. */
type Read =
  | { status: 'loading' }
  | { status: 'ready'; composition: BotCompositionWire }
  | { status: 'error' }

/** One policy block: mode, enabled chips, and the excluded names when the policy narrows. */
function PolicyBlock({ title, view, t }: {
  title: string
  view: BotPolicyViewWire
  t: (key: BotLocaleKey) => string
}): ReactNode {
  const mode = view.mode === 'all' ? t('compositionAll') : view.mode === 'allow' ? t('compositionAllow') : t('compositionDeny')
  return (
    <div className={css.compBlock}>
      <div className={css.compHead}>
        <span className={css.compTitle}>{title}</span>
        <span className={css.compMode}>{mode}</span>
      </div>
      <div className={css.compTags}>
        {view.enabled.length === 0
          ? <span className={css.compNone}>{t('compositionNone')}</span>
          : view.enabled.map(name => <span key={name} className={css.compTag}>{name}</span>)}
      </div>
      {view.excluded.length > 0 && (
        <div className={css.compExcluded}>
          <span className={css.compExcludedLabel}>{t('compositionExcluded')}</span>
          <div className={css.compTags}>
            {view.excluded.map(name => <span key={name} className={css.compTagOff}>{name}</span>)}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Render the tools/skills information card.
 * @param props.botId - the stored bot whose policies display; omitted for a template preview.
 * @param props.templateId - the marketplace template whose default surface displays.
 * @param props.t - the locale resolver.
 * @returns the heading and card, loading or failed reads included.
 */
export function CompositionSection({ botId, templateId, t }: {
  botId?: string | undefined
  templateId?: string | undefined
  t: (key: BotLocaleKey) => string
}): ReactNode {
  const [read, setRead] = useState<Read>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    setRead({ status: 'loading' })
    const api = new BotApi()
    void api.composition({
      ...botId === undefined ? {} : { id: botId },
      ...templateId === undefined ? {} : { templateId },
    })
      .then((composition) => { if (!cancelled) setRead({ status: 'ready', composition }) })
      .catch(() => { if (!cancelled) setRead({ status: 'error' }) })
    return () => { cancelled = true }
  }, [botId, templateId])

  return (
    <>
      <h2 className={css.detailInfoHeading}>{t('compositionSection')}</h2>
      <section className={css.detailInfoCard} data-bot-composition>
        {read.status === 'loading'
          ? <p className={css.compNone}>{t('loading')}</p>
          : read.status === 'error'
            ? <p className={css.compNone} role="alert">{t('error')}</p>
            : (
              <>
                <PolicyBlock title={t('compositionTools')} view={read.composition.tools} t={t} />
                <PolicyBlock title={t('compositionSkills')} view={read.composition.skills} t={t} />
              </>
            )}
      </section>
    </>
  )
}
