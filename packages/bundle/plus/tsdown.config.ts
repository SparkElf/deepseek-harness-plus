import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['lib/types/index.js', 'lib/types/apply.js', 'lib/types/bin.js'],
  dts: false,
  // Remove the previous bundle outputs before each build so a renamed or dropped
  // entry cannot leave a stale lib/*.js behind for the pack gate to ship. The
  // entries themselves are the tsc-emitted lib/types/*.js, so `clean: true`
  // (which wipes the whole outDir) would delete its own inputs; the globs target
  // only the top-level bundle outputs and preserve lib/types.
  clean: ['lib/*.js', 'lib/*.map'],
  fixedExtension: false,
  external: [/^[^./]/],
  format: 'esm',
  outDir: 'lib',
})
