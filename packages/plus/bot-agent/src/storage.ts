/**
 * Durable bot entities over the storage-domain `agents` domain.
 *
 * One `bots` table holds every agent configuration record. The schema is the
 * single authority for a record's layout: the domain validates every stored row
 * at the durable read boundary, and the same inference types the Host handle.
 * @module @sparkelf/dsh-bot-agent/storage
 */
import { z } from 'zod'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'

/** Opaque bot identity; also the id of the agent preset the bot composes. */
export type BotId = Branded<'bot-id'>

const botIdSchema = z.string().min(1).transform(brandString<BotId>)

const presetSchema = z.object({
  identity: z.string().default(''),
  duties: z.string().default(''),
  workStyle: z.string().default(''),
  replyStyle: z.string().default(''),
}).strict()

const policySchema = z.object({
  mode: z.enum(['all', 'allow', 'deny']).default('all'),
  list: z.array(z.string()).default([]),
}).strict()

const kbScopeSchema = z.object({
  mode: z.enum(['all', 'include', 'exclude']).default('all'),
  paths: z.array(z.string()).default([]),
}).strict()

/** One stored bot record. New optional fields default so older rows stay readable. */
export const botSchema = z.object({
  id: botIdSchema,
  name: z.string().min(1),
  avatar: z.string().min(1),
  preset: presetSchema,
  retrievalSummary: z.string().default(''),
  kbScope: kbScopeSchema.default({ mode: 'all', paths: [] }),
  skillPolicy: policySchema.default({ mode: 'all', list: [] }),
  toolPolicy: policySchema.default({ mode: 'all', list: [] }),
  createdAt: z.number().int().nonnegative(),
  builtin: z.boolean().default(false),
  templateId: z.string().optional(),
}).strict()

/** One bot entity, typed by its storage schema. */
export type Bot = z.infer<typeof botSchema>

/** The authoritative `agents` domain: one `bots` table, whole-unit layout. */
export const agentsDomain = defineDomain({
  name: 'agents',
  version: 1,
  tables: { bots: domainTable<BotId, Bot>(botSchema) },
})
