// @vitest-environment jsdom
/** Per-member invitation status: latest state per member, revoke for admitted, re-invite for ended. */

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type {} from '../src/client/index.ts'
import { ShareInvitePanel, type ShareInvitePanelProps } from '../src/client/ShareInvitePanel.tsx'
import { en } from '../src/client/locales.ts'
import type { OwnerShareList, ShareAccess, ShareInviteView } from '../src/share-api-types.ts'
import { accepted, ownerSharesDouble, requestOf } from './owner-shares-double.client.ts'

afterEach(cleanup)

const translate: ShareInvitePanelProps['t'] = (key, params) => {
  let result = (en as Readonly<Record<string, string>>)[key] ?? key
  for (const [name, value] of Object.entries(params ?? {})) result = result.replace(`{${name}}`, String(value))
  return result
}

const invite = (overrides: Partial<ShareInviteView> & { subjectId: string }): ShareInviteView => ({
  inviteId: `invite-${overrides.subjectId}`,
  shareId: 'share-1',
  displayName: overrides.subjectId,
  status: 'pending',
  version: 1,
  createdAt: '2026-12-05T00:00:00Z',
  ...overrides,
})

const ACL: ShareAccess = {
  mode: 'selected',
  selected: [
    { providerId: 'dataops', tenantId: 'tenant-a', subjectId: 'alice', identityKey: 'dataops:tenant-a:alice' },
    { providerId: 'dataops', tenantId: 'tenant-a', subjectId: 'bob', identityKey: 'dataops:tenant-a:bob' },
  ],
  deploymentAllowedSubjectIds: [],
  shareAllowedSubjectIds: ['alice', 'bob'],
  broadenedByDeploymentSubjects: false,
  identityKeyAcl: true,
}

async function show(invites: readonly ShareInviteView[], overrides: Parameters<typeof ownerSharesDouble>[0] = {}) {
  const host = ownerSharesDouble({
    list: async () => accepted<OwnerShareList>({ shares: [{
      shareId: 'share-1', sessionId: 'session-1', sessionIds: ['session-1'], sessionTitle: 'Source', link: 'https://relay.test/?shareId=share-1',
      createdAt: '2026-12-05T00:00:00Z', online: true, access: ACL,
      allowsFork: true, sessionMode: 'view', viewerPlugins: [],
    }] }),
    invites: async () => accepted({ invites }),
    ...overrides,
  })
  await act(async () => {
    render(<ShareInvitePanel shares={host.shares} shareId="share-1" t={translate} />)
  })
  return host
}

describe('ShareInvitePanel', () => {
  it('shows each member latest status with revoke for admitted and re-invite for ended', async () => {
    await show([
      invite({ subjectId: 'alice', displayName: 'Alice', status: 'pending' }),
      invite({ subjectId: 'bob', displayName: 'Bob', status: 'rejected' }),
    ])
    expect(screen.getByText('Alice')).toBeTruthy()
    expect(screen.getByText('Bob')).toBeTruthy()
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.getByText('Declined')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Re-invite' })).toBeTruthy()
  })

  it('keeps only the highest-version invitation per member', async () => {
    await show([
      invite({ subjectId: 'alice', displayName: 'Alice', status: 'rejected', version: 1 }),
      invite({ subjectId: 'alice', displayName: 'Alice', status: 'pending', version: 2, inviteId: 'invite-alice-2' }),
    ])
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.queryByText('Declined')).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Revoke' })).toHaveLength(1)
  })

  it('revokes an admitted member by removing it from the ACL', async () => {
    const host = await show([invite({ subjectId: 'alice', status: 'forked' }), invite({ subjectId: 'bob', status: 'pending' })])
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Revoke' })[0]!) })
    const request = requestOf(host.calls, 'updateAccess')
    expect(request).toMatchObject({ shareId: 'share-1', accessMode: 'selected', allowedSubjectIds: ['bob'] })
  })

  it('re-invites a member whose latest invitation ended', async () => {
    const host = await show([invite({ subjectId: 'bob', status: 'revoked' })])
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Re-invite' })) })
    expect(requestOf(host.calls, 'reinvite')).toMatchObject({ shareId: 'share-1', subjectId: 'bob' })
  })

  it('renders nothing until a share exists', async () => {
    const host = ownerSharesDouble()
    await act(async () => {
      render(<ShareInvitePanel shares={host.shares} shareId={undefined} t={translate} />)
    })
    expect(screen.queryByText('Member invitations')).toBeNull()
  })
})
