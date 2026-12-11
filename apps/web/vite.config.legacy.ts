/**
 * chrome60 fallback build of the same apps/web source: esbuild lowers syntax
 * to chrome60, @vitejs/plugin-legacy adds core-js polyfills and SystemJS
 * wrappers for dynamic import, and the top-level-await preview/bootstrap
 * entry stays excluded. The output serves old devices through the desktop
 * plugin's legacy asset route; the phone page's feature probe is the single
 * owner of the modern/legacy choice.
 */

import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import legacy from '@vitejs/plugin-legacy'
import baseConfig from './vite.config.ts'

const src = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url))

const basePlugins = (baseConfig.plugins ?? []) as Plugin[]

export default defineConfig({
  ...baseConfig,
  plugins: [
    // The preview page splices the bootstrap entry; that entry holds its page
    // at top-level await, which no chrome60 polyfill can lower.
    ...basePlugins.filter(plugin => plugin.name !== 'dsh-emit-preview-page'),
    legacy({
      targets: ['chrome >= 60'],
      // plugin-legacy re-derives build.target from modernTargets; keeping both
      // at chrome60 preserves the esbuild syntax gate (top-level await fails).
      modernTargets: ['chrome >= 60'],
      // dist-legacy serves only probe-failed devices, so every consumer takes
      // the SystemJS path — including chrome61/62, which parse module scripts
      // but lack dynamic import. One system output also keeps index.html for
      // the product-isolation gate (plugin-legacy deletes assets only when a
      // modern output exists).
      renderModernChunks: false,
      // The design's initial polyfill list rides the polyfill chunk explicitly:
      // usage-based detection only sees this build's graph, while the client
      // module system loads further bundles at runtime against the same globals.
      additionalLegacyPolyfills: [
        src('./src/legacy-polyfills.js'),
        'core-js/modules/es.array.at.js',
        'core-js/modules/es.string.replace-all.js',
        'core-js/modules/es.object.has-own.js',
        'core-js/modules/es.promise.any.js',
        'core-js/modules/es.promise.finally.js',
        'core-js/modules/web.structured-clone.js',
        'core-js/modules/es.global-this.js',
        'core-js/modules/web.queue-microtask.js',
        'abortcontroller-polyfill/dist/polyfill-patch-fetch.js',
      ],
    }),
  ],
  build: {
    ...baseConfig.build,
    target: 'chrome60',
    outDir: 'dist-legacy',
    sourcemap: false,
    rollupOptions: {
      ...baseConfig.build?.rollupOptions,
      input: { index: src('./index.html') },
    },
  },
})
