import { defineConfig } from 'vitest/config'
import { ciResultsReporters } from './scripts/ci-results/vitest-reporter.ts'
import { standardDecoratorPlugin, vitestExecArgv } from './vitest.shared.ts'

/**
 * CI performance gate. Node CPU cases use compiled plain-Node workers under
 * `benchmarks/.dsh-build/`; browser cases drive built Client artifacts through
 * the shared shipped-composition Web scaffold.
 * Files run one at a time so a measurement never shares the CPU with another
 * benchmark.
 */
export default defineConfig({
  plugins: [standardDecoratorPlugin()],
  resolve: { tsconfigPaths: true },
  test: {
    ...ciResultsReporters('bench'),
    execArgv: vitestExecArgv,
    setupFiles: ['./scripts/test-proxy-environment.ts', './benchmarks/support/attach-measurements.ts'],
    // Clears recorded timings before the run and renders benchmarks/.dsh-report/report.html after it.
    globalSetup: ['./benchmarks/support/scaling-report.ts'],
    include: [
      'benchmarks/**/*.bench.ts',
      'benchmarks/**/*.bench.client.ts',
    ],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 600_000,
    hookTimeout: 120_000,
    disableConsoleIntercept: true,
  },
})
