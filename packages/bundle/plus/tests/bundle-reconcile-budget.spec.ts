import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

const jsTag = { tag: 'tag:yaml.org,2002:js', resolve: (value: string) => String(value) }
const patch = parse(
  readFileSync(fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)), 'utf8'),
  { customTags: [jsTag] },
) as Array<{ id?: string; config?: Record<string, unknown> }>

describe('bundle profile defaults: session-query graceful reconcile', () => {
  it('ships reconcileBudgetMs so every edition opts into graceful search without a home layer', () => {
    // Edition containers (team/intranet-team/police) carry no $DSH_HOME/cordis.patch.yml home
    // layer; the bundle default is the only place that reaches them, so the budget must live here.
    const row = patch.find(entry => entry.id === 'session-query-sqlite')
    expect(row).toBeDefined()
    expect(row!.config!.reconcileBudgetMs).toBe(25000)
  })
})
