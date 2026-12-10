/**
 * Evaluate a CSS `calc()` arithmetic expression (numbers, `+ - * /`, parentheses)
 * without `eval`. Computed custom properties keep `calc()` verbatim, and jsdom's
 * CSSOM rejects a color whose alpha still carries `calc()`, so the resolver
 * folds the arithmetic itself before probing the computed color.
 * @param expr - the inside of a `calc(...)`, innermost parentheses first.
 * @returns the numeric result, or null when the expression is not pure arithmetic.
 */
function evalCalcArithmetic(expr: string): number | null {
  const tokens = expr.match(/\d*\.?\d+|[+\-*/()]/g)
  if (tokens === null) return null
  let pos = 0
  const factor = (): number | null => {
    const token = tokens[pos]
    if (token === '(') {
      pos++
      const value = expression()
      if (tokens[pos] !== ')') return null
      pos++
      return value
    }
    if (token === '-') { pos++; const value = factor(); return value === null ? null : -value }
    if (token === undefined || !/^\d*\.?\d+$/.test(token)) return null
    pos++
    return Number(token)
  }
  const term = (): number | null => {
    let value = factor()
    while (value !== null && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++]
      const right = factor()
      if (right === null) return null
      value = op === '*' ? value * right : value / right
    }
    return value
  }
  const expression = (): number | null => {
    let value = term()
    while (value !== null && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++]
      const right = term()
      if (right === null) return null
      value = op === '+' ? value + right : value - right
    }
    return value
  }
  const result = expression()
  return pos === tokens.length && result !== null && Number.isFinite(result) ? result : null
}

/** Fold every innermost `calc(...)` in a color value to its numeric result. */
function resolveCalc(value: string): string {
  let previous: string
  do {
    previous = value
    value = value.replace(/calc\(([^()]*)\)/g, (whole, expr: string) => {
      const result = evalCalcArithmetic(expr)
      return result === null ? whole : String(result)
    })
  } while (value !== previous)
  return value
}

/** Resolve host CSS colors before passing them to Mermaid's limited parser. */
export function readMermaidThemeColor(name: string, fallback: string, target?: HTMLElement): string {
  if (typeof document === 'undefined' || document.body === null) return fallback
  const source = target ?? document.body
  const owner = source.ownerDocument
  const view = owner.defaultView!
  const value = resolveCalc(view.getComputedStyle(source).getPropertyValue(name).trim())
  if (value === '') return fallback

  // Computed custom properties still contain calc(), unlike computed color.
  // A real color property also resolves currentColor and inherited variables.
  const probe = owner.createElement('span')
  probe.style.setProperty('color', value, 'important')
  if (probe.style.color === '') return fallback
  probe.style.setProperty('display', 'none', 'important')
  source.appendChild(probe)
  let color: string
  try {
    color = view.getComputedStyle(probe).color
  } finally {
    probe.remove()
  }
  if (/^rgba?\([\d.,\s]+\)$/i.test(color)) return color

  // Modern colors such as oklch() and color-mix() may remain in those formats
  // after style resolution. Canvas converts them to the sRGB Mermaid accepts.
  const canvas = owner.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d')
  if (context === null) return fallback
  context.fillStyle = '#010203'
  const initialFillStyle = context.fillStyle
  context.fillStyle = color
  if (context.fillStyle === initialFillStyle) return fallback
  try {
    context.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
    return `rgba(${r}, ${g}, ${b}, ${a! / 255})`
  } catch {
    return fallback
  }
}
