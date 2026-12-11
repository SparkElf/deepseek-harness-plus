// @vitest-environment jsdom
/** The shared semantic icon: name/description/category resolution and render. */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { SKILL_LOGO_ARTWORK } from '../src/client/semantic-file-icon-artwork.ts'
import { SemanticFileIcon, semanticFileKind } from '../src/client/SemanticFileIcon.tsx'

afterEach(cleanup)

it('resolves the kind by name needles first', () => {
  expect(semanticFileKind('excel')).toBe('excel')
  expect(semanticFileKind('word-form')).toBe('form')
  expect(semanticFileKind('kb_file_write')).toBe('book')
  expect(semanticFileKind('quant_sma')).toBe('chart')
  expect(semanticFileKind('bash')).toBe('shell')
})

it('falls back to description needles then category', () => {
  expect(semanticFileKind('unknown', undefined, 'a spreadsheet helper')).toBe('excel')
  expect(semanticFileKind('unknown', 'coding')).toBe('code')
  expect(semanticFileKind('unknown', 'security')).toBe('shield')
  expect(semanticFileKind('unknown')).toBe('markdown')
})

it('renders a document kind through the file artwork', () => {
  const { container } = render(<SemanticFileIcon name="excel" size={32} />)
  expect(container.querySelector('[data-semantic-file-icon="excel"]')).toBeTruthy()
})

it('renders a logo kind as an inline gradient svg', () => {
  const { container } = render(<SemanticFileIcon name="memory" size={32} label="记忆" />)
  const mark = container.querySelector('[data-semantic-file-icon="memory"]')
  expect(mark?.getAttribute('aria-label')).toBe('记忆')
  expect(mark?.querySelector('svg')).toBeTruthy()
})

it('renders the code kind with the indigo hue class', () => {
  const { container } = render(<SemanticFileIcon name="coding-helper" category="coding" size={32} />)
  expect(container.querySelector('[data-semantic-file-icon="code"]')).toBeTruthy()
})

describe('semantic logo tight content viewBoxes', () => {
  /** Frozen canvas-measured content bounds (strokes included); the body touches the viewBox edges. */
  const EXPECTED: Record<string, string> = {
    book: '14 18.75 100 87.25',
    memory: '4 3 16 18',
    plugin: '7 2 10 19.5',
    chart: '3.3 7.5 17.4 13.7',
    layout: '5 3 14 18',
    component: '5 3 14 18',
    form: '5 3 14 18',
    search: '3.8 3.8 17.5 17.5',
    shield: '4 2.5 16 19',
    git: '3.4 3.4 16.6 17.2',
    docker: '0 3.25 24 17.5',
    python: '5.5 6.25 111.25 112.75',
    shell: '1.5 0 21 24',
    cloud: '2.25 3.5 20.75 14.5',
    design: '4 5 15 15',
    office: '5 5 14 14',
  }

  it('crops every kind viewBox to its content bounds', () => {
    for (const [kind, art] of Object.entries(SKILL_LOGO_ARTWORK)) {
      expect(art.viewBox, kind).toBe(EXPECTED[kind])
    }
  })
})
