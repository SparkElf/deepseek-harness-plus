/**
 * Exclusive computer use through an installed Cua Driver MCP executable.
 * The MCP client owns discovery, execution, image admission, and reconnection.
 * @module
 */

import type { Context, Fiber } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ComputerUseProviderName } from '@deepseek-ai/dsh-computer-use/types'
import * as McpClient from '@deepseek-ai/dsh-mcp-client'
import type {} from '@deepseek-ai/dsh-computer-use'

/** Cordis plugin identity for the installed Cua Driver provider. */
export const name = 'experimental-computer-use-cua-driver-mcp'

/** The shared reservation and tool registry must exist before connection. */
export const inject = ['computerUse', 'tools']

/** Installed executable and MCP connection overrides. */
export interface Config {
  /** Executable path or PATH command; defaults to `cua-driver`. */
  command: string
  /** Arguments passed without a shell; defaults to `['mcp']`. */
  args: string[]
  /** Per-call timeout in milliseconds; omission uses the MCP client's default. */
  toolCallTimeoutMs?: number
  /**
   * `on-demand` leaves the driver's tools out of every tool list until an agent
   * loads them with `mcp__cua-driver-mcp__load_tools`; omission uses the MCP
   * client's `eager` default.
   */
  toolLoading?: 'eager' | 'on-demand'
  /**
   * Maximum characters of each tool summary in an on-demand server's prompt
   * catalog; omission uses the MCP client's default.
   */
  catalogDescriptionMaxLength?: number
  /** Reconnection overrides; defaults to the MCP client's policy. */
  reconnect: McpClient.ReconnectConfig
  /**
   * Glob patterns matched against the driver's raw tool names; matching tools
   * never reach the model. Defaults to `['browser_*']`: web-page automation is
   * not this provider's role, while non-browser GUI tools stay available.
   */
  excludeTools: string[]
}

/** Validate executable options; the MCP client resolves connection defaults. */
export const Config: z<Partial<Config>, Config> = z.object({
  command: z.string().pattern(/[^\s]/u).default('cua-driver'),
  args: z.array(String).default(['mcp']),
  toolCallTimeoutMs: z.number().min(1),
  toolLoading: z.union(['eager', 'on-demand']),
  catalogDescriptionMaxLength: z.natural().min(4),
  reconnect: z.object({
    enabled: z.boolean(),
    initialDelayMs: z.number().min(1),
    maxDelayMs: z.number().min(1),
    maxAttempts: z.number().min(1).step(1),
  }),
  excludeTools: z.array(String).default(['browser_*']),
})

/**
 * Reserve computer use and activate the installed Cua Driver's MCP tools.
 * Initial connection or discovery failure rejects activation and rolls back.
 * Disposal retains the reservation until the MCP child has finished teardown.
 * @param ctx - context providing computer use and the tool registry.
 * @param config - validated executable options and optional connection overrides.
 * @returns initial MCP tool-discovery completion.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const connection = McpClient.Config({
    command: config.command,
    args: config.args,
    ...config.toolCallTimeoutMs === undefined ? {} : { toolCallTimeoutMs: config.toolCallTimeoutMs },
    ...config.toolLoading === undefined ? {} : { toolLoading: config.toolLoading },
    ...config.catalogDescriptionMaxLength === undefined ? {} : { catalogDescriptionMaxLength: config.catalogDescriptionMaxLength },
    reconnect: config.reconnect,
    excludeTools: config.excludeTools,
    transport: 'stdio',
    serverName: 'cua-driver-mcp',
    failOnStartupError: true,
  })
  // One effect orders child shutdown before release; separate fiber effects
  // unload concurrently and could otherwise admit another live driver.
  let child!: Fiber
  ctx.effect(function* () {
    yield ctx.computerUse.register(brandString<ComputerUseProviderName>('cua-driver-mcp'))
    child = ctx.plugin(McpClient, connection)
    yield child.dispose
  }, 'computer-use-cua-driver-mcp.connection')
  await child.await()
}
