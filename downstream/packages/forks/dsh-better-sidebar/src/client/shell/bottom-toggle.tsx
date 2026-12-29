/**
 * The bottom workbench's expand/collapse control, contributed to the Session
 * header's More menu (`contextMenus` target `sessionHeader`).
 *
 * The header itself stays quiet: the inline utility seat is intentionally no
 * longer registered, so the bottom workbench is opened from the same overflow
 * menu as the other secondary header actions. The blank-session DockFallback
 * still owns its visible entry while no header exists.
 */
import type { Context } from '../../shared/context-types.ts'
import type { SidebarStore } from './state.ts'
import { toggleBottomPanel } from './state.ts'
import { t } from '../locales/index.ts'
import { IconPanelBottomOutline16 } from './icons.tsx'

interface HeaderMenuAction {
  id: string
  label: string
  icon: { key: string }
  run: () => void
}

interface HeaderMenuContext {
  effect(setup: () => () => void, label?: string): () => void
  slots: {
    inject(name: string, setup: () => () => void): () => void
    register(options: Record<string, unknown>, component: unknown): () => void
  }
  contextMenus: {
    register(contribution: {
      id: string
      target: 'sessionHeader'
      order?: number
      observe?: () => readonly unknown[]
      resolve: (target: { sessionId: string }) => readonly HeaderMenuAction[]
    }): () => void
  }
}

/** Register the More-menu entry; returns the disposer. */
export function registerBottomToggle(ctx: Context, store: SidebarStore): () => void {
  const menuFiber = ctx.inject(['contextMenus'], (rawMenuCtx) => {
    const menuCtx = rawMenuCtx as unknown as HeaderMenuContext
    menuCtx.slots.inject('contextMenu.icon', () => menuCtx.slots.register({
      name: 'contextMenu.icon',
      key: 'dsh-better-sidebar:bottom',
    }, IconPanelBottomOutline16))
    menuCtx.effect(() => menuCtx.contextMenus.register({
      id: 'dsh-better-sidebar:bottom-toggle',
      target: 'sessionHeader',
      order: 15,
      observe: () => [store, ctx.locale],
      resolve: () => {
        const open = store.getSnapshot().state?.bottomOpen === true
        return [{
          id: 'toggle',
          label: open ? t('collapseBottomPanel') : t('expandBottomPanel'),
          icon: { key: 'dsh-better-sidebar:bottom' },
          run: () => { store.reduce(toggleBottomPanel) },
        }]
      },
    }), 'dsh-better-sidebar: bottom-workbench More menu')
  })
  return () => { void menuFiber.dispose() }
}
