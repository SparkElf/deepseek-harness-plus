/** The settings row registers while the Host serves the proactive namespace and withdraws on unload. */
import { Context } from '@deepseek-ai/cordis'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import type { SettingsRowInjected } from '../src/client/SettingsRow.tsx'

/** A Settings form for the switch row and a forms service whose Host serves every namespace. */
function settingsForms(served = true) {
  const form = { getSnapshot: vi.fn(), subscribe: vi.fn(), set: vi.fn(async () => true) }
  const service = {
    get: vi.fn(() => form),
    whileServed: vi.fn((namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) =>
      served ? register(new Set(namespaces)) : () => {}),
  }
  return { form, service }
}

/** Mount the client plugin over the real slot registry and locale runtime. */
async function mount(served = true) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  await ctx.plugin(SlotRegistry)
  const slots = ctx.slots
  slots.register({ name: 'root', children: {
    'settings.general.item': { kind: 'list', scope: 'root' },
  } }, (_props: { renderSlot?: unknown }) => null)
  ctx.provide('locale', new LocaleRuntime(ctx))
  const { form, service: configForms } = settingsForms(served)
  ctx.provide('configForms', configForms)
  const fiber = await ctx.plugin({ inject, apply })
  return { ctx, slots, form, configForms, fiber }
}

it('adds the master switch to General settings while the Host serves proactive, and removes it on unload', async () => {
  const { slots, form, configForms, fiber } = await mount()
  expect(configForms.get).toHaveBeenCalledWith('proactive')
  expect(configForms.whileServed).toHaveBeenCalledWith(['proactive'], expect.any(Function))
  const entry = slots.entries('settings.general.item')[0]!
  expect(entry.options).toMatchObject({ id: 'proactive-toggle', order: 20 })
  const resolve = entry.inject as (() => SettingsRowInjected) & NonNullable<typeof entry.inject>
  const injected = resolve()
  expect(injected.hooks.proactiveSettings).toBe(form)
  expect(await injected.setEnabled(false)).toBe(true)
  expect(form.set).toHaveBeenCalledWith('enabled', false)
  await fiber.dispose()
  expect(slots.entries('settings.general.item')).toHaveLength(0)
})

it('registers no row while the Host does not serve the proactive namespace', async () => {
  const { slots } = await mount(false)
  expect(slots.entries('settings.general.item')).toHaveLength(0)
})
