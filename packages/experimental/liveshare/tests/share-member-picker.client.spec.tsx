// @vitest-environment jsdom
/** Member picker: searchable directory multi-select with chips, and the manual-entry fallback. */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type {} from '../src/client/index.ts'
import { ShareMemberPicker, type ShareMemberPickerProps } from '../src/client/ShareMemberPicker.tsx'
import { en } from '../src/client/locales.ts'
import type { MemberDirectoryEntry } from '../src/share-api-types.ts'
import type { OwnerShares } from '../src/client/owner-shares.ts'
import { accepted, DOUBLE_RELAY, ownerSharesDouble, refused } from './owner-shares-double.client.ts'

afterEach(cleanup)

const translate: ShareMemberPickerProps['t'] = (key, params) => {
  let result = (en as Readonly<Record<string, string>>)[key] ?? key
  for (const [name, value] of Object.entries(params ?? {})) result = result.replace(`{${name}}`, String(value))
  return result
}

const DIRECTORY: readonly MemberDirectoryEntry[] = [
  { id: 'alice', displayName: 'Alice Zhang', username: 'alice.z', department: 'Engineering' },
  { id: 'bob', displayName: 'Bob Li', username: 'bob.li', department: 'Design' },
  { id: 'carol', displayName: 'Carol Wang', username: 'carol.w', department: null },
]

/** The create form's ownership pattern: the selection lives above the picker. */
function Harness({ shares, relayAddress = 'https://relay.example.test', disabled = false }: {
  readonly shares: OwnerShares
  readonly relayAddress?: string
  readonly disabled?: boolean
}) {
  const [selected, setSelected] = useState<readonly string[]>([])
  return (
    <ShareMemberPicker
      shares={shares}
      relayAddress={relayAddress}
      selected={selected}
      disabled={disabled}
      onChange={setSelected}
      t={translate}
    />
  )
}

async function show(members: Parameters<typeof ownerSharesDouble>[0] = {}, disabled = false) {
  const host = ownerSharesDouble(members)
  await act(async () => { render(<Harness shares={host.shares} disabled={disabled} />) })
  return host
}

const searchField = () => screen.getByRole('textbox', { name: 'Search members' })
const manualField = () => screen.getByRole('textbox', { name: 'Add members manually' })

describe('ShareMemberPicker directory mode', () => {
  it('lists every member with its department and selects through the checkboxes', async () => {
    await show({ members: async () => accepted({ members: DIRECTORY }) })

    expect(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toBeDefined()
    expect(screen.getByRole('checkbox', { name: 'Carol Wang' })).toBeDefined()
    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })) })
    expect(screen.getByText('{count} members selected'.replace('{count}', '1'))).toBeDefined()
    expect(screen.getByRole('button', { name: 'Remove Alice Zhang' })).toBeDefined()
  })

  it('filters by name, username, and department, case-insensitively', async () => {
    await show({ members: async () => accepted({ members: DIRECTORY }) })

    await act(async () => { fireEvent.change(searchField(), { target: { value: 'ENGINEERING' } }) })
    expect(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toBeDefined()
    expect(screen.queryByRole('checkbox', { name: 'Bob Li (Design)' })).toBeNull()

    await act(async () => { fireEvent.change(searchField(), { target: { value: 'bob.li' } }) })
    expect(screen.getByRole('checkbox', { name: 'Bob Li (Design)' })).toBeDefined()
    expect(screen.queryByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toBeNull()

    await act(async () => { fireEvent.change(searchField(), { target: { value: 'carol' } }) })
    expect(screen.getByRole('checkbox', { name: 'Carol Wang' })).toBeDefined()
  })

  it('states an empty result and keeps the selection as chips across queries', async () => {
    await show({ members: async () => accepted({ members: DIRECTORY }) })

    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Bob Li (Design)' })) })
    await act(async () => { fireEvent.change(searchField(), { target: { value: 'nobody-matches' } }) })
    expect(screen.getByText('No matching members')).toBeDefined()
    // The picked member stays visible and removable while the list shows no match.
    expect(screen.getByRole('button', { name: 'Remove Bob Li' })).toBeDefined()

    await act(async () => { fireEvent.change(searchField(), { target: { value: '' } }) })
    expect(screen.getByRole('checkbox', { name: 'Bob Li (Design)' })).toHaveProperty('checked', true)
  })

  it('removes a picked member through its chip', async () => {
    await show({ members: async () => accepted({ members: DIRECTORY }) })

    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove Alice Zhang' })) })
    expect(screen.queryByRole('button', { name: 'Remove Alice Zhang' })).toBeNull()
    expect(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toHaveProperty('checked', false)
  })

  it('keeps every control unavailable while the form is disabled', async () => {
    await show({ members: async () => accepted({ members: DIRECTORY }) }, true)

    expect(searchField()).toHaveProperty('disabled', true)
    expect(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toHaveProperty('disabled', true)
  })

  it('shows the loading treatment until the directory answers', async () => {
    type DirectoryAnswer = ReturnType<typeof accepted<{ members: readonly MemberDirectoryEntry[] }>>
    let settle: (value: DirectoryAnswer) => void = () => {}
    const pending = new Promise<DirectoryAnswer>((resolve) => { settle = resolve })
    const host = ownerSharesDouble({ members: () => pending })
    await act(async () => { render(<Harness shares={host.shares} />) })

    expect(screen.getByRole('status').textContent).toBe('Loading member directory…')
    expect(screen.queryByRole('textbox', { name: 'Search members' })).toBeNull()

    await act(async () => { settle(accepted({ members: DIRECTORY })) })
    expect(screen.getByRole('textbox', { name: 'Search members' })).toBeDefined()
  })
})

describe('ShareMemberPicker manual mode', () => {
  it('offers typed entry when the directory is unavailable', async () => {
    await show({ members: async () => refused('liveshareShares/audit-unavailable', { relay: DOUBLE_RELAY }) })

    expect(screen.getByText(en['dialog.membersManualHint'])).toBeDefined()
    await act(async () => {
      fireEvent.change(manualField(), { target: { value: ' teammate-1 ' } })
      fireEvent.keyDown(manualField(), { key: 'Enter' })
    })
    // The typed subject is trimmed and kept as a removable chip.
    expect(screen.getByRole('button', { name: 'Remove teammate-1' })).toBeDefined()
    expect(manualField()).toHaveProperty('value', '')
  })

  it('offers typed entry when the directory answers empty', async () => {
    await show({ members: async () => accepted({ members: [] }) })

    expect(screen.getByText(en['dialog.membersManualHint'])).toBeDefined()
    expect(screen.queryByRole('textbox', { name: 'Search members' })).toBeNull()
  })

  it('ignores blank and duplicate entries', async () => {
    await show({ members: async () => accepted({ members: [] }) })

    await act(async () => {
      fireEvent.change(manualField(), { target: { value: 'teammate-1' } })
      fireEvent.keyDown(manualField(), { key: 'Enter' })
    })
    await act(async () => {
      fireEvent.change(manualField(), { target: { value: 'teammate-1' } })
      fireEvent.keyDown(manualField(), { key: 'Enter' })
    })
    await act(async () => {
      fireEvent.change(manualField(), { target: { value: '   ' } })
      fireEvent.keyDown(manualField(), { key: 'Enter' })
    })
    expect(screen.getAllByRole('button', { name: 'Remove teammate-1' })).toHaveLength(1)
    expect(screen.getByText('{count} members selected'.replace('{count}', '1'))).toBeDefined()
  })

  it('removes a typed member through its chip', async () => {
    await show({ members: async () => accepted({ members: [] }) })

    await act(async () => {
      fireEvent.change(manualField(), { target: { value: 'teammate-1' } })
      fireEvent.keyDown(manualField(), { key: 'Enter' })
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Remove teammate-1' })) })
    expect(screen.queryByRole('button', { name: 'Remove teammate-1' })).toBeNull()
  })

  it('reads the directory again when the address in force changes', async () => {
    // Before any address is saved the directory read refuses; saving one must not leave the
    // picker stuck in manual entry while the Relay can now answer members.
    let address = ''
    const host = ownerSharesDouble({
      members: async () => address === ''
        ? refused('liveshareShares/relay-url-required', {})
        : accepted({ members: DIRECTORY }),
    })
    const { rerender } = render(<Harness shares={host.shares} relayAddress="" />)
    await act(async () => {})
    expect(screen.getByText(en['dialog.membersManualHint'])).toBeDefined()

    address = 'https://relay.example.test'
    await act(async () => { rerender(<Harness shares={host.shares} relayAddress={address} />) })
    expect(screen.getByRole('textbox', { name: 'Search members' })).toBeDefined()
    expect(screen.getByRole('checkbox', { name: 'Alice Zhang (Engineering)' })).toBeDefined()
  })
})
