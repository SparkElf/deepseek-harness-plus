#!/usr/bin/env node
import 'tsx/esm'

const { runCli } = await import('../core/cli.ts')

const exitCode = await runCli(process.argv.slice(2))
if (typeof exitCode === 'number' && exitCode !== 0) {
  process.exitCode = codeOrZero(exitCode)
}

function codeOrZero(value) {
  return Number.isInteger(value) ? value : 1
}
