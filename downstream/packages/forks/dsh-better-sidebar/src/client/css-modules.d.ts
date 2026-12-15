/** CSS Modules class-map declaration (tsdown compiles .module.css at build). */
/** Plain stylesheet side-effect imports (e.g. xterm's css) are bundled by tsdown too. */
declare module '*.css'

declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}
