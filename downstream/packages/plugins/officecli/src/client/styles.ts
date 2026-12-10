/**
 * Inline styles for the Office data-report settings section.
 *
 * The section is one toggle with a hint and a status line; inline style objects
 * keep the client bundle free of a CSS pipeline, matching the document-recognition
 * section's approach.
 *
 * @module @sparkelf/dsh-officecli/client/styles
 */

import type * as React from 'react'

/** The section frame. */
export const section: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '12px',
  padding: '4px 0',
}

/** Section heading. */
export const heading: React.CSSProperties = {
  fontSize: '15px',
  fontWeight: 600,
  margin: 0,
}

/** One control row: switch beside its label. */
export const row: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '10px',
}

/** The toggle's visible label. */
export const label: React.CSSProperties = {
  fontSize: '13px',
  fontWeight: 500,
}

/** Secondary explanatory text. */
export const detail: React.CSSProperties = {
  fontSize: '12px',
  lineHeight: 1.7,
  opacity: 0.72,
  margin: 0,
}

/** Failure text. */
export const errorDetail: React.CSSProperties = {
  ...detail,
  color: 'var(--dsh-color-danger, #DC2626)',
  opacity: 1,
}

/** Success status text. */
export const statusDetail: React.CSSProperties = {
  ...detail,
  opacity: 0.9,
}
