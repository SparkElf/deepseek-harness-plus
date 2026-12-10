import type { UserConfig } from 'tsdown'

const config: UserConfig = {
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: true,
  clean: true,
  // The shell contract is private and never published; bundle it so the
  // published entry stays self-contained.
  noExternal: ['@sparkelf/dsh-mobile-shell-contract'],
}

export default config
