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

const selfProfileSchema = z.object({
  address: z.string().default(''),
  replyStyle: z.string().default(''),
  verbosity: z.string().default(''),
  taboos: z.string().default(''),
  habits: z.string().default(''),
  notes: z.string().default(''),
}).strict()

/** The empty self-profile every bot starts from. */
export const EMPTY_SELF_PROFILE: z.infer<typeof selfProfileSchema> = {
  address: '', replyStyle: '', verbosity: '', taboos: '', habits: '', notes: '',
}

const policySchema = z.object({
  mode: z.enum(['all', 'allow', 'deny']).default('all'),
  list: z.array(z.string()).default([]),
}).strict()

const kbScopeSchema = z.object({
  mode: z.enum(['all', 'include', 'exclude']).default('all'),
  paths: z.array(z.string()).default([]),
}).strict()

/** One stored bot record. New optional fields default so older rows stay readable. */
const botFields = z.object({
  id: botIdSchema,
  name: z.string().min(1),
  avatar: z.string().min(1),
  preset: presetSchema,
  selfProfile: selfProfileSchema.default(EMPTY_SELF_PROFILE),
  summary: z.string().default(''),
  /** Retired routing blurb; tolerated on older rows only, folded into `summary` then stripped. */
  retrievalSummary: z.string().optional(),
  kbScope: kbScopeSchema.default({ mode: 'all', paths: [] }),
  skillPolicy: policySchema.default({ mode: 'all', list: [] }),
  toolPolicy: policySchema.default({ mode: 'all', list: [] }),
  createdAt: z.number().int().nonnegative(),
  builtin: z.boolean().default(false),
  /** Hidden bots bind sessions (avatar/preset) but stay out of the management list. */
  hidden: z.boolean().default(false),
  templateId: z.string().optional(),
})

/** One bot entity: a single `summary` blurb; the retired field is stripped on read. */
export type Bot = Omit<z.infer<typeof botFields>, 'retrievalSummary'>

/**
 * Single-source blurb: `summary` serves display and retrieval. Older rows carry
 * a retired `retrievalSummary`; this transform folds it into an empty `summary`
 * then strips it, so the entity has one blurb field.
 */
export const botSchema = botFields.transform((value): Bot => {
  const { retrievalSummary, ...rest } = value
  if (retrievalSummary === undefined) return rest
  return { ...rest, summary: rest.summary === '' ? retrievalSummary : rest.summary }
})

/**
 * Durable identity of the built-in assistant's dedicated pinned session.
 * `sessionId` empty means the session has not been created yet; `greetedAt`
 * records the one greeting delivery so a restart never greets again.
 */
const superSessionSchema = z.object({
  sessionId: z.string().default(''),
  greetedAt: z.string().default(''),
  createdAt: z.string().default(''),
  updatedAt: z.string().default(''),
})

/** The stored marker of the dedicated super-assistant session. */
export type SuperSessionMarker = z.infer<typeof superSessionSchema>

/** Global value served before the dedicated session exists. */
export const EMPTY_SUPER_SESSION: SuperSessionMarker = { sessionId: '', greetedAt: '', createdAt: '', updatedAt: '' }

/**
 * The authoritative `agents` domain: one `bots` table plus the super-session
 * marker singleton, whole-unit layout. The global slot is additive at version 1:
 * a unit stored without it reads the initial value, and older readers preserve
 * the stored global on their next write.
 */
export const agentsDomain = defineDomain({
  name: 'agents',
  version: 1,
  global: { schema: superSessionSchema, initial: EMPTY_SUPER_SESSION },
  tables: { bots: domainTable<BotId, Bot>(botSchema) },
})
