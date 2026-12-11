import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The aliased primitives source is TSX inside node_modules; without an explicit
  // automatic runtime esbuild falls back to the classic transform and the source
  // throws "React is not defined". Own sources already use react-jsx.
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: [
      { find: /^react$/, replacement: resolve(__dirname, 'node_modules/react/index.js') },
      { find: /^react\/jsx-runtime$/, replacement: resolve(__dirname, 'node_modules/react/jsx-runtime.js') },
      { find: /^react\/jsx-dev-runtime$/, replacement: resolve(__dirname, 'node_modules/react/jsx-dev-runtime.js') },
      { find: /^react-dom$/, replacement: resolve(__dirname, 'node_modules/react-dom/index.js') },
      { find: /^react-dom\/client$/, replacement: resolve(__dirname, 'node_modules/react-dom/client.js') },
      // The primitives package root is a Host-only stub (`apply`) and the built
      // `/client` face is a host-loader chunk (`window.__ModuleLoader__.load`),
      // neither importable by a test process. Point both specifiers at the shipped
      // client source so jsdom renders the real primitives. The browser build still
      // requires the package id.
      { find: /^@deepseek-ai\/dsh-client-ui-primitives(\/client)?$/, replacement: resolve(__dirname, 'node_modules/@deepseek-ai/dsh-client-ui-primitives/src/client/index.ts') },
    ],
  },
  test: {
    environment: 'jsdom',
    // Measured on an M-series laptop under full-suite parallelism: heavy DOM
    // tests (fence bursts, the gallery render, the map type-check) take 5–11s
    // there while finishing in ~1s alone. The 5s default made local runs fail
    // where CI passes, which quietly devalues local verification. Individual
    // hangs are still caught — just 15s later.
    testTimeout: 30_000,
    setupFiles: ['tests/setup.ts'],
    include: ['tests/**/*.spec.{ts,tsx}'],
    server: {
      deps: { inline: ['@deepseek-ai/dsh-client-ui-primitives'] },
    },
  },
})
