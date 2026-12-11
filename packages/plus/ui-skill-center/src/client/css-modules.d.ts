/** CSS Modules resolve to a class-name map at build time. */
declare module '*.module.css' {
  const classes: Record<string, string>
  export default classes
}

/** Package SVG assets resolve to their served asset-route URL at build time. */
declare module '*.svg' {
  const src: string
  export default src
}
