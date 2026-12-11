import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    alias: {
      '@sparkelf/dsh-mobile-shell-contract': fileURLToPath(new URL('../../../../mobile/bridge-contract/src/index.ts', import.meta.url)),
    },
  },
  test: { include: ['src/**/*.spec.ts'], environment: 'node' },
})
