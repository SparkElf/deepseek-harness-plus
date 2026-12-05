// @vitest-environment jsdom
/** The shared semantic icon: name/description/category resolution and render. */
import { cleanup, render } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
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
