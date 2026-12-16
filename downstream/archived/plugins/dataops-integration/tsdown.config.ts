/** Build the Host ESM entry. The connector ships no browser half: its account UI is the official connector account registry. */
import type { UserConfig } from 'tsdown'

const node: UserConfig = {
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
}

export default [node] satisfies UserConfig[]