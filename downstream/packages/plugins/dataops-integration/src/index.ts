/**
 * Standalone DataOps (Wanxiang) connector for DSH. The plugin owns the DataOps
 * OAuth lifecycle and the single delegated DataOps JWT principal, registers the
 * DataOps MCP server with the shared MCP manager (which owns the child
 * transport through a credential-template bearer header), and shows the
 * account on the official Plugins / Connectors pages through the connector
 * account registry. It ships no settings card of its own.
 */
import { randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import { credentialRef, type CredentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account'
import z from '@deepseek-ai/schemastery'
import { COPY, DataOpsAccount, NOTICES, present } from './account.ts'

/** Cordis plugin name. */
export const name = 'dataops-integration'
/** Host services required by the integration. */
export const inject = ['credentials', 'webServer', 'mcpManager']

const INTEGRATION_PATH = '/integrations/dataops'
const CALLBACK_PATH = `${INTEGRATION_PATH}/callback`
const PACKAGE_NAME = '@sparkelf/dsh-dataops-integration'

/** Configuration for one standalone DataOps connection. */
export interface Config {
  /** Unified DataOps browser and API origin. */
  baseUrl: string
  /** Local namespace for discovered DataOps MCP tools. */
  serverName: string
  /** Credential reference that stores the delegated access token. */
  credentialRef: string
  /** Target identity credential for this DSH home. */
  targetCredentialRef: string
  /** Explicit DSH browser origin for non-loopback deployments. */
  callbackOrigin?: string
  /** Per-tool call timeout forwarded to the managed MCP server. */
  toolCallTimeoutMs: number
}

/** Schemastery parser for standalone DataOps configuration. */
export const Config: z<Config> = z.object({
  baseUrl: z.string().default('http://127.0.0.1:3000'),
  serverName: z.string().default('dataops'),
  credentialRef: z.string().role('credential-ref').default('DATAOPS_MCP_TOKEN'),
  targetCredentialRef: z.string().role('credential-ref').default('DATAOPS_DSH_TARGET'),
  callbackOrigin: z.string(),
  toolCallTimeoutMs: z.number().min(1).default(60_000),
})

function normalizeOrigin(value: string, field: 'baseUrl' | 'callbackOrigin'): string {
  if (!URL.canParse(value)) throw new Error(`dataops-integration: ${field} must be an absolute browser origin`)
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol)
    || url.username !== ''
    || url.password !== ''
    || url.pathname !== '/'
    || url.search !== ''
    || url.hash !== '') {
    throw new Error(`dataops-integration: ${field} must be an HTTP or HTTPS origin without path, query, credentials, or fragment`)
  }
  return url.origin
}

/** The static page the OAuth callback shows; the registry follows the operation result over the Host stream. */
function callbackPage(response: ServerResponse, outcome: 'succeeded' | 'cancelled' | 'failed'): void {
  const message = outcome === 'succeeded'
    ? 'Authorization complete. You can return to DSH. 授权完成，请回到 DSH。'
    : outcome === 'cancelled'
      ? 'Authorization cancelled. You can return to DSH. 授权已取消，请回到 DSH。'
      : 'Authorization failed. Return to DSH and try again. 授权失败，请回到 DSH 重试。'
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
  })
  response.end(`<!doctype html><html><head><meta charset="utf-8"><title>DataOps</title></head><body><p>${message}</p></body></html>`)
}

/**
 * Register the managed DataOps MCP server, the connector account, and the OAuth callback route.
 * @param ctx - Cordis context with credentials, the web server, and the MCP manager.
 * @param config - DataOps origin and local credential configuration.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const baseUrl = normalizeOrigin(config.baseUrl, 'baseUrl')
  const callbackOrigin = config.callbackOrigin === undefined
    ? undefined
    : normalizeOrigin(config.callbackOrigin, 'callbackOrigin')
  const accessRef: CredentialRef = credentialRef(config.credentialRef)
  const targetRefKey: CredentialRef = credentialRef(config.targetCredentialRef)

  // A standalone target uses a writable credential; sign-out rotates it, an administrator-injected read-only target stays.
  const targetState = await ctx.credentials.describe(targetRefKey)
  if (!targetState.configured) {
    if (!targetState.writable) {
      throw new Error('dataops-integration: targetCredentialRef must be configured or use a writable source')
    }
    await ctx.credentials.set(targetRefKey, randomBytes(32).toString('base64url'))
  }
  const resolvedTarget = await ctx.credentials.resolve(targetRefKey)
  if (resolvedTarget === undefined) throw new Error('dataops-integration: target credential could not be resolved')

  const account = new DataOpsAccount(ctx, {
    serverName: config.serverName,
    accessRef,
    targetRefKey,
    targetWritable: targetState.writable,
    baseUrl,
    callbackOrigin,
    callbackPath: CALLBACK_PATH,
  }, resolvedTarget.value)
  ctx.effect(() => () => { account.dispose() }, 'dataops-integration: account lifecycle')

  // The shared manager owns the DataOps MCP child; it mounts once the delegated credential resolves and unmounts
  // when sign-out clears it. The bearer header reads the current credential value, keeping one DataOps JWT principal.
  ctx.mcpManager.register(config.serverName, {
    transport: 'streamable-http',
    url: `${baseUrl}/api/ai/data-query/mcp`,
    headers: { Authorization: `Bearer \${credential:${config.credentialRef}}` },
    toolCallTimeoutMs: config.toolCallTimeoutMs,
    toolLoading: 'eager',
  })

  ctx.inject(['connectorAccounts'], (scope) => {
    scope.effect(() => scope.connectorAccounts.register({
      key: PACKAGE_NAME,
      packageName: PACKAGE_NAME,
      source: account,
      operations: [
        { kind: 'connect', notice: NOTICES.connected },
        { kind: 'sign-out', notice: NOTICES.signedOut },
        { kind: 'retry' },
      ],
      copy: COPY,
      present,
    }), 'dataops-integration: connector account')
  })

  // The DataOps authorize redirect returns here; the account exchanges the code and stores the credential.
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: CALLBACK_PATH,
    handler: async (request: IncomingMessage, response: ServerResponse) => {
      if (request.method !== 'GET') {
        response.writeHead(405, { allow: 'GET' })
        response.end()
        return
      }
      const callback = new URL(request.url ?? CALLBACK_PATH, 'http://127.0.0.1')
      const stateValue = callback.searchParams.get('state') ?? ''
      const outcome = await account.exchangeAuthorization(
        stateValue,
        callback.searchParams.get('code'),
        callback.searchParams.get('error') !== null,
      )
      callbackPage(response, outcome)
    },
  }), 'dataops-integration: callback route')
}