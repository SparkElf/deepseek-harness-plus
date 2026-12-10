/** CSS Modules class-map declaration (tsdown compiles .module.css at build). */
declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

/** Plain CSS side-effect imports (`import './layout.css'`, `import '@xterm/xterm/css/xterm.css'`)
 * carry no bindings; tsdown bundles them. The class-map pattern above stays the more specific
 * match for `.module.css`. */
declare module '*.css' {}
