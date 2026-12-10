// Classic-resolution shim: consumers whose TypeScript `moduleResolution` is
// `node` (no `exports` support) resolve `@sparkelf/dsh-knowledge-base/read-index`
// to this file. Modern resolvers use the package `exports` map and reach
// `lib/read-index.js` directly; both paths are the same bundle.
export * from './lib/read-index.js'