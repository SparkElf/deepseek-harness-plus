import clsx from 'clsx'
import { useRef } from 'react'
import type { CSSProperties } from 'react'
import css from './StateDot.module.css'
import { useOngoingLoaderClock } from './useOngoingLoaderClock.ts'
import { IconCheckOutlineRegular } from './icons/index.tsx'

/**
 * State semantic: green done / amber user-attention / blue running ring /
 * red error / neutral-grey idle for a tracked subject with nothing in progress.
 */
export type StateDotState = 'done' | 'warning' | 'ongoing' | 'error' | 'idle'

<<<<<<< origin/master
/** Outer 3x3 matrix cells (2px pixels on a 10px grid), clockwise from top-left. */
const MATRIX_CELLS: readonly (readonly [number, number])[] = [
  [0, 0], [4, 0], [8, 0], [8, 4], [8, 8], [4, 8], [0, 8], [0, 4],
]
=======
/**
 * Render the ongoing loader: a static track behind one arc that turns once per
 * 1.5 seconds while both of its ends breathe.
 *
 * The three animations are compositor-driven CSS transforms. OngoingLoaderClock
 * gives each visible loader the same frame-aligned negative animation-delay,
 * so loaders that appear at different moments rotate in phase.
 * @param props.edge - outer diameter in px.
 * @param props.className - extra class for layout placement.
 * @returns the loader, which is `aria-hidden`.
 */
function OngoingLoader({ edge, className }: { edge: number; className?: string | undefined }) {
  const root = useRef<HTMLSpanElement>(null)

  useOngoingLoaderClock(root)

  // The loader's stroke and its inset keep the spinner SVG's 24-unit
  // proportions, where the stroke is 2 and the ring's outer edge 10.5.
  const spinnerStyle = {
    width: edge,
    height: edge,
    '--dsh-state-dot-stroke': `${edge / 12}px`,
    '--dsh-state-dot-inset': `${edge / 16}px`,
  } as CSSProperties
  return (
    <span
      ref={root}
      className={clsx(css.spinner, className)}
      data-state="ongoing"
      style={spinnerStyle}
      aria-hidden="true"
    >
      <span className={css.spinnerTrack} />
      <span className={css.spinnerRotor}>
        <span className={css.spinnerClip} data-side="left"><span className={css.spinnerArc} /></span>
        <span className={css.spinnerClip} data-side="right"><span className={css.spinnerArc} /></span>
      </span>
    </span>
  )
}
>>>>>>> dsh-v0.2.3-alpha.4

/**
 * Render a state dot.
 * @param props.state - which of `done`, `warning`, `ongoing`, `error`, or `idle` to show.
 * @param props.size - outer diameter in px; defaults to 14 for ongoing and 10 for solid states.
 * @param props.className - extra class for layout placement.
 * @param props.appearance - compact dot by default; step uses a filled check or hollow pending circle.
 * @returns the dot element (aria-hidden; pair with text for accessibility).
 */
export function StateDot({ state, size, className, appearance = 'dot' }: {
  state: StateDotState
  size?: number | undefined
  className?: string | undefined
  appearance?: 'dot' | 'step'
}) {
  const edge = size ?? (state === 'ongoing' ? 14 : 10)
<<<<<<< origin/master
  if (state === 'ongoing') {
    return (
      <svg
        className={clsx(css.matrix, className)}
        data-state="ongoing"
        width={edge}
        height={edge}
        viewBox="0 0 10 10"
        shapeRendering="crispEdges"
        aria-hidden="true"
      >
        {MATRIX_CELLS.map(([x, y], index) => (
          <rect
            key={`${x}-${y}`}
            className={css.cell}
            x={x}
            y={y}
            width="2"
            height="2"
            /* Negative delay phases the chase so every cell animates from mount. */
            style={{ animationDelay: `${(index - MATRIX_CELLS.length) * 125}ms` }}
          />
        ))}
      </svg>
    )
  }
=======
  if (state === 'ongoing') return <OngoingLoader edge={edge} className={className} />
>>>>>>> dsh-v0.2.3-alpha.4
  return (
    <span
      className={clsx(appearance === 'step' ? css.step : css.dot, className)}
      data-state={state}
      style={{ width: edge, height: edge }}
      aria-hidden="true"
    >{appearance === 'step' && state === 'done' && <IconCheckOutlineRegular size={edge - 2} />}</span>
  )
}
