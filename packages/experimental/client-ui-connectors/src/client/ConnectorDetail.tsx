/**
 * One connector's own page on the Connectors tab: its brand icon, name and description, the action that connects it
 * (Install while missing, the enable switch and the plugin page once installed), and an information card.
 */
import type { ReactNode } from 'react'
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { Translate } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { PluginTabProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { Connector } from './connectors.ts'
import type { ConnectorsFace, ConnectorStatus } from './connectors-store.ts'
import type { ConnectorsLocaleKey } from './locales.ts'
import css from './ConnectorsTab.module.css'

/**
 * Render the connector's page. The Plugins page draws the back row above it, as it does for every page a tab opens.
 * @param props - the connector, its Host state, the install version source, the dictionary, and the page's actions.
 * @returns the page's content.
 */
export function ConnectorDetail({ connector, status, busy, version, t, install, openPackage, setEnabled, icon }: {
  readonly connector: Connector
  readonly status: ConnectorStatus | undefined
  readonly busy: boolean
  readonly version: string | undefined
  readonly t: Translate<ConnectorsLocaleKey>
  readonly install: PluginTabProps['install']
  readonly openPackage: PluginTabProps['openPackage']
  readonly setEnabled: ConnectorsFace['setEnabled']
  readonly icon: string
}): ReactNode {
  const title = t(`${connector.id}.title`)
  const installed = status === 'installed' || status === 'enabled'
  const installVersion = connector.installVersion ?? version
  return (
    <div className={css.detail} data-connector-detail={connector.id}>
      <div className={css.detailHead}>
        <span className={css.detailIcon} aria-hidden="true"><img src={icon} width={56} height={56} alt="" /></span>
        <div className={css.detailIdentity}>
          <h3 className={css.detailTitle}>{title}</h3>
          <p className={css.detailDesc}>{t(`${connector.id}.description`)}</p>
        </div>
        <div className={css.detailActions}>
          {installed
            ? (
              <>
                <Switch checked={status === 'enabled'} label={title} disabled={busy}
                  onChange={(enabled) => { setEnabled(connector.packageName, enabled) }} />
                <Button variant="outline" size="sm" aria-label={t('detail.configureTitle', { name: title })}
                  onClick={() => { openPackage(connector.packageName) }}>
                  {t('detail.configure')}
                </Button>
              </>
            )
            : installVersion === undefined
              ? null
              : (
                <Button variant="primary" size="sm" aria-label={t('installTitle', { name: title })}
                  onClick={() => { install({ spec: `${connector.packageName}@${installVersion}`, title, version: installVersion }) }}>
                  {t('install')}
                </Button>
              )}
        </div>
      </div>
      <h4 className={css.infoHeading}>{t('detail.info')}</h4>
      <section className={css.infoCard} data-connector-info>
        <dl className={css.infoList}>
          <div className={css.infoRow}>
            <dt>{t('detail.package')}</dt>
            <dd><code>{connector.packageName}</code></dd>
          </div>
          <div className={css.infoRow}>
            <dt>{t('detail.version')}</dt>
            <dd>{installVersion ?? t('detail.unknownVersion')}</dd>
          </div>
          <div className={css.infoRow}>
            <dt>{t('detail.status')}</dt>
            <dd>{t(status === 'enabled' ? 'detail.enabled' : status === 'installed' ? 'detail.installed' : 'detail.missing')}</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}
