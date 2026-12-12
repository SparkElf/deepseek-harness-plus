/** The icon and feature previews the tab packs for each connector are the files that connector's own package publishes. */
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { CONNECTORS } from '../src/client/connectors.ts'

const packed = (path: string): Buffer => readFileSync(new URL(`../src/client/assets/${path}`, import.meta.url))
const packedExists = (path: string): boolean => existsSync(new URL(`../src/client/assets/${path}`, import.meta.url))
/** Official connector bundles live beside this package; the Plus connectors live in the downstream plugin tree. */
const published = (id: string, path: string): Buffer => {
  const downstream: Readonly<Record<string, string>> = {
    'dataops': 'dataops-integration', 'mobile-bridge': 'mobile-bridge', 'wechat': 'wechat',
  }
  const url = downstream[id] !== undefined
    ? new URL(`../../../../downstream/packages/plugins/${downstream[id]}/${path}`, import.meta.url)
    : new URL(`../../../connector/${id}/${path}`, import.meta.url)
  return readFileSync(url)
}

it.each(CONNECTORS.map(connector => connector.id))('packs the icon and any feature previews of %s byte for byte', (id) => {
  expect(packed(`${id}.svg`).equals(published(id, 'icon.svg'))).toBe(true)
  // A connector whose bundle ships no preview art has no packed preview to compare.
  if (!packedExists(`previews/${id}.svg`)) return
  expect(packed(`previews/${id}.svg`).equals(published(id, 'docs/preview.svg'))).toBe(true)
  expect(packed(`previews/${id}.zh.svg`).equals(published(id, 'docs/preview.zh.svg'))).toBe(true)
})
