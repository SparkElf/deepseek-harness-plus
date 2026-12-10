/** Build the isomorphic ESM entry consumed by the bridge plugins and the phone page. */

import type { UserConfig } from 'tsdown'

export default {
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'neutral',
  target: 'es2022',
  fixedExtension: false,
  dts: false,
  clean: false,
} satisfies UserConfig
